import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { USDC_MINT } from '@finscope/chain';
import { buildClaimTransaction, transactionId } from '@finscope/chain/solana';
import { decodeTransferCheckedInstruction } from '@solana/spl-token';
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { REWARD_CHAIN, SOCIAL_RECHECK, type ClaimOutcome } from '../src/modules/rewards/ports/rewards-ports.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';
import { defaultNickname } from '../src/modules/identity/domain/nickname.js';

const MINT = USDC_MINT.devnet;
let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'rw');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

/**
 * Stands in for Solana. Claim transactions are built with the real builder (so they decode and sign like real ones);
 * the test decides the treasury balance, the block height and which issued transactions landed or failed.
 */
const chain = {
  treasury: Keypair.generate(),
  balance: 0n,
  down: false,
  height: 1_000,
  issued: [] as { winner: string; amount: bigint; memo: string; treasurySignature: string; transaction: string; lastValidBlockHeight: number }[],
  /** treasury signature → the landed transaction's signature */
  landed: new Map<string, string>(),
  failed: new Set<string>(),
  submitted: [] as string[],
  /** when true, a submitted transaction lands at once */
  landOnSubmit: true,
  configured: () => true,
  info: () => ({ cluster: 'devnet', mint: MINT, treasury: chain.treasury.publicKey.toBase58() }),
  treasuryBalance: async () => {
    if (chain.down) throw new Error('rpc down');
    return chain.balance;
  },
  finalizedHeight: async () => {
    if (chain.down) throw new Error('rpc down');
    return chain.height;
  },
  issueClaim: async ({ winner, amount, memo }: { winner: string; amount: bigint; memo: string }) => {
    if (chain.down) throw new Error('rpc down');
    const built = buildClaimTransaction({
      treasury: chain.treasury, winner: new PublicKey(winner), mint: new PublicKey(MINT), decimals: 6, amount, memo,
      recentBlockhash: bs58.encode(Buffer.from(crypto.getRandomValues(new Uint8Array(32)))),
    });
    const out = { transaction: built.base64, treasurySignature: built.treasurySignature, lastValidBlockHeight: chain.height + 150 };
    chain.issued.push({ winner, amount, memo, ...out });
    return out;
  },
  claimOutcome: async ({ treasurySignature }: { treasurySignature: string }): Promise<ClaimOutcome> => {
    if (chain.down) throw new Error('rpc down');
    const landed = chain.landed.get(treasurySignature);
    if (landed) return { state: 'landed', signature: landed };
    return chain.failed.has(treasurySignature) ? { state: 'failed' } : { state: 'unknown' };
  },
  submit: async (transaction: string) => {
    const bytes = Buffer.from(transaction, 'base64');
    const tx = VersionedTransaction.deserialize(bytes);
    const id = transactionId(bytes)!;
    chain.submitted.push(id);
    const treasuryIndex = tx.message.staticAccountKeys.findIndex((k) => k.equals(chain.treasury.publicKey));
    if (chain.landOnSubmit) chain.landed.set(bs58.encode(tx.signatures[treasuryIndex]!), id);
    return id;
  },
};
/** Stands in for Telegram and X at payout time: everyone passes unless listed. */
const social = { failing: new Set<number>(), unavailable: false };
const socialRecheck = { recheck: async (_c: number, userId: number) => (social.unavailable ? 'unavailable' : social.failing.has(userId) ? 'failed' : 'ok') };

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), {}, [
    [REWARD_CHAIN, chain],
    [SOCIAL_RECHECK, socialRecheck],
  ]);
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());
beforeEach(() => {
  chain.down = false;
  chain.landOnSubmit = true;
});

/** Eligibility by account (the analysis panel's way), independent of the wallet address format. */
const byAccount = (people: { user: { id: number } }[]) =>
  people.map((p) => ({ userId: p.user.id, tierPosition: 0 })) as unknown as { address: string; tierPosition: number }[];

/** A closed campaign with `n` players, `winners` places at `reward` each; everyone has played. */
async function finishedCampaign(n: number, winners: number, reward = '12.5') {
  const people = await Promise.all(Array.from({ length: n }, () => flow.participant()));
  await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
  const { id, published } = await flow.createAndPublish(admin.accessToken, {
    tiers: [{ name: 'Gold', rewardPerUser: reward, maxWinners: winners }],
    eligible: byAccount(people),
  });
  expect(published.statusCode, published.body).toBe(200);
  for (const p of people) await flow.api('POST', `/campaigns/${id}/join`, p.token);
  // finish one after another so the finish order (and so who wins) is known
  const results = [];
  for (const p of people) results.push((await flow.play(p.token, id)).json());
  await flow.api('POST', `/admin/campaigns/${id}/close`, admin.accessToken);
  return { id, people, results };
}

/** Everything funded so far stays owed until claimed: start each funding from what the treasury must hold. */
async function fund(id: number) {
  const view = (await flow.api('GET', `/admin/campaigns/${id}/payout`, admin.accessToken)).json();
  chain.balance = BigInt(view.requiredUnits);
  const funded = (await flow.api('POST', `/admin/campaigns/${id}/payout/fund-check`, admin.accessToken)).json();
  expect(funded.status, JSON.stringify(funded)).toBe('funded');
  return funded;
}

/** A funded campaign whose first winner's payout wallet is a keypair the test holds (so it can sign as the winner). */
async function claimableCampaign(winners = 1) {
  const c = await finishedCampaign(winners + 1, winners);
  const keys = Array.from({ length: winners }, () => Keypair.generate());
  for (let i = 0; i < winners; i++) {
    await pool.query('update core.entitlements set address = $1 where campaign_id = $2 and user_id = $3', [keys[i]!.publicKey.toBase58(), c.id, c.people[i]!.user.id]);
  }
  await flow.api('POST', `/admin/campaigns/${c.id}/payout/prepare`, admin.accessToken);
  await fund(c.id);
  return { ...c, keys, winner: c.people[0]!, key: keys[0]! };
}

const claim = (id: number, token: string) => flow.api('POST', `/campaigns/${id}/claim`, token);

describe('earnings and leaderboard', () => {
  it('records a win as a pending entitlement with the amount (USDC units) and the base58 address frozen', async () => {
    const { id, people, results } = await finishedCampaign(4, 2);
    expect(results.map((r) => r.outcome)).toEqual(['won', 'won', 'full', 'full']);

    const mine = (await flow.api('GET', '/earnings', people[0]!.token)).json();
    expect(mine).toMatchObject({ total: '12.5', totalUnits: '12500000', claimable: '0' });
    expect(mine.items).toEqual([expect.objectContaining({ campaignId: id, amount: '12.5', status: 'pending', claimTx: null })]);
    const loser = (await flow.api('GET', '/earnings', people[3]!.token)).json();
    expect(loser).toMatchObject({ total: '0', items: [] });

    const { rows } = await pool.query('select address, amount_units::text as units from core.entitlements where campaign_id = $1 order by slot_no', [id]);
    // case kept: base58 is case-sensitive
    expect(rows).toEqual([
      { address: people[0]!.account.address, units: '12500000' },
      { address: people[1]!.account.address, units: '12500000' },
    ]);
  });

  it('ranks people by what they have won, anonymous unless they chose a nickname, and tells each their own rank', async () => {
    await pool.query('truncate core.entitlements, core.distributions');
    const first = await finishedCampaign(3, 1, '30');
    const second = await finishedCampaign(2, 1, '5');
    const top = (await flow.api('GET', '/leaderboard', first.people[0]!.token)).json();
    expect(top.top[0]).toEqual({ rank: 1, label: defaultNickname(first.people[0]!.user.id), earned: '30' });
    expect(top.top[1]!.earned).toBe('5');
    await flow.api('PATCH', '/me', first.people[0]!.token, { nickname: 'Kripto Kedi' });
    const named = (await flow.api('GET', '/leaderboard', first.people[0]!.token)).json();
    expect(named.top[0]).toEqual({ rank: 1, label: 'Kripto Kedi', earned: '30' });
    expect(top.me).toEqual({ rank: 1, earned: '30' });
    const other = (await flow.api('GET', '/leaderboard', second.people[0]!.token)).json();
    expect(other.me).toEqual({ rank: 2, earned: '5' });
    const nobody = (await flow.api('GET', '/leaderboard', first.people[2]!.token)).json();
    expect(nobody.me).toBeNull();
  });
});

describe('payout pipeline', () => {
  it('removes a winner and gives the place to the next finisher', async () => {
    const { id, people } = await finishedCampaign(4, 2);
    const out = await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'bot şüphesi' });
    expect(out.json()).toEqual({ promoted: people[2]!.user.id });
    const winners = (await flow.api('GET', `/admin/campaigns/${id}/winners`, admin.accessToken)).json().winners;
    const active = winners.filter((w: { status: string }) => w.status === 'won').map((w: { userId: number }) => w.userId).sort();
    expect(active).toEqual([people[1]!.user.id, people[2]!.user.id].sort());
    expect((await flow.api('GET', '/earnings', people[0]!.token)).json().items[0].status).toBe('void');
    expect((await flow.api('GET', '/earnings', people[2]!.token)).json().total).toBe('12.5');
    expect((await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[3]!.user.id, reason: 'zaten kaybetti' })).json()).toEqual({ code: 'not_a_winner' });
  });

  it('freezes the winners, opens claims only once the treasury holds the total, and lets the winner claim with their own wallet', async () => {
    const { id, people } = await finishedCampaign(3, 2);
    const winnerKey = Keypair.generate();
    await pool.query('update core.entitlements set address = $1 where campaign_id = $2 and user_id = $3', [winnerKey.publicKey.toBase58(), id, people[0]!.user.id]);
    expect((await claim(id, people[0]!.token)).json()).toEqual({ code: 'not_claimable_yet' });

    const treasury = chain.treasury.publicKey.toBase58();
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    expect(prepared).toMatchObject({ status: 'prepared', winners: 2, excluded: 0, total: '25', totalUnits: '25000000', cluster: 'devnet', mint: MINT, treasury, claimed: 0 });
    // what the treasury must hold: what earlier funded payouts still owe, plus these 25
    expect(BigInt(prepared.requiredUnits) >= 25_000_000n).toBe(true);
    // after preparing, winners can no longer change
    expect((await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'geç kalındı' })).json()).toEqual({ code: 'payout_locked' });
    expect((await claim(id, people[0]!.token)).json()).toEqual({ code: 'not_claimable_yet' });

    // the treasury is short: refused, with what is missing
    chain.balance = BigInt(prepared.requiredUnits) - 1n;
    const short = (await flow.api('POST', `/admin/campaigns/${id}/payout/fund-check`, admin.accessToken)).json();
    expect(short).toMatchObject({ code: 'treasury_underfunded', details: { missing: '0.000001' } });
    // the chain cannot answer: refused, not guessed
    chain.down = true;
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/fund-check`, admin.accessToken)).json()).toEqual({ code: 'chain_unavailable' });
    chain.down = false;
    chain.balance += 1n;
    const funded = (await flow.api('POST', `/admin/campaigns/${id}/payout/fund-check`, admin.accessToken)).json();
    expect(funded).toMatchObject({ status: 'funded', balance: (Number(chain.balance) / 1e6).toString() });
    expect(funded.fundedAt).not.toBeNull();
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json()).toEqual({ code: 'payout_funded' });
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/fund-check`, admin.accessToken)).json()).toEqual({ code: 'payout_funded' });

    expect((await flow.api('GET', '/earnings', people[0]!.token)).json()).toMatchObject({ claimable: '12.5', items: [expect.objectContaining({ status: 'claimable' })] });
    // someone who did not win has nothing to claim
    expect((await claim(id, people[2]!.token)).json()).toEqual({ code: 'no_reward' });

    const issued = (await claim(id, people[0]!.token)).json();
    expect(issued).toMatchObject({ status: 'issued', campaignId: id, account: winnerKey.publicKey.toBase58(), mint: MINT, cluster: 'devnet', amountUnits: '12500000', amount: '12.5', claimTx: null });
    const tx = VersionedTransaction.deserialize(Buffer.from(issued.transaction, 'base64'));
    expect(tx.message.staticAccountKeys[0]!.equals(winnerKey.publicKey)).toBe(true); // the winner pays the fee
    const keys = tx.message.staticAccountKeys;
    const transfer = tx.message.compiledInstructions[1]!;
    const decoded = decodeTransferCheckedInstruction({
      programId: keys[transfer.programIdIndex]!, data: Buffer.from(transfer.data),
      keys: transfer.accountKeyIndexes.map((i) => ({ pubkey: keys[i]!, isSigner: tx.message.isAccountSigner(i), isWritable: tx.message.isAccountWritable(i) })),
    });
    expect(decoded.data.amount).toBe(12_500_000n);
    const { rows: [row] } = await pool.query('select id::int from core.entitlements where campaign_id = $1 and user_id = $2', [id, people[0]!.user.id]);
    expect(Buffer.from(tx.message.compiledInstructions[2]!.data).toString()).toBe(`finorbit:claim:${id}:${row.id}`);

    // the winner's wallet signs; the app hands the signed transaction back and the server sends it
    tx.sign([winnerKey]);
    const confirmed = (await flow.api('POST', `/campaigns/${id}/claim/confirm`, people[0]!.token, { transaction: Buffer.from(tx.serialize()).toString('base64') })).json();
    const signature = bs58.encode(tx.signatures[0]!);
    expect(confirmed).toEqual({ status: 'claimed', claimTx: signature });
    expect(chain.submitted.at(-1)).toBe(signature);

    const after = (await flow.api('GET', '/earnings', people[0]!.token)).json();
    expect(after).toMatchObject({ claimable: '0', items: [expect.objectContaining({ status: 'claimed', claimTx: signature })] });
    const winners = (await flow.api('GET', `/admin/campaigns/${id}/winners`, admin.accessToken)).json().winners as { userId: number; claimed: boolean; claimTx: string | null }[];
    expect(winners.find((w) => w.userId === people[0]!.user.id)).toMatchObject({ claimed: true, claimTx: signature });
    expect(winners.filter((w) => w.claimed)).toHaveLength(1);
    // asking again gives the landed claim, never a second transaction
    const again = (await claim(id, people[0]!.token)).json();
    expect(again).toMatchObject({ status: 'claimed', transaction: null, claimTx: signature });
    expect((await flow.api('GET', `/admin/campaigns/${id}/payout`, admin.accessToken)).json()).toMatchObject({ claimed: 1, claimedUnits: '12500000' });
  });

  it('refuses a transaction that is not the one issued for this reward', async () => {
    const { id, winner, key } = await claimableCampaign();
    await claim(id, winner.token);
    const forged = buildClaimTransaction({
      treasury: chain.treasury, winner: key.publicKey, mint: new PublicKey(MINT), decimals: 6, amount: 99_000_000n, memo: 'x',
      recentBlockhash: bs58.encode(Buffer.alloc(32, 1)),
    }).transaction;
    forged.sign([key]);
    expect((await flow.api('POST', `/campaigns/${id}/claim/confirm`, winner.token, { transaction: Buffer.from(forged.serialize()).toString('base64') })).json()).toEqual({ code: 'not_this_claim' });
  });

  it('confirms a claim the wallet sent itself, from its reported signature', async () => {
    const { id, winner } = await claimableCampaign();
    const issued = (await claim(id, winner.token)).json();
    const last = chain.issued.at(-1)!;
    expect(last.transaction).toBe(issued.transaction);
    const pending = (await flow.api('POST', `/campaigns/${id}/claim/confirm`, winner.token, { signature: bs58.encode(Buffer.alloc(64, 3)) })).json();
    expect(pending).toEqual({ status: 'pending', claimTx: null });
    const sig = bs58.encode(Buffer.alloc(64, 4));
    chain.landed.set(last.treasurySignature, sig);
    expect((await flow.api('POST', `/campaigns/${id}/claim/confirm`, winner.token, { signature: sig })).json()).toEqual({ status: 'claimed', claimTx: sig });
  });

  it('refuses to prepare before the campaign is closed, and leaves out winners whose social check has not passed', async () => {
    const people = await Promise.all([flow.participant(), flow.participant()]);
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    const { id } = await flow.createAndPublish(admin.accessToken, { eligible: byAccount(people) });
    for (const p of people) { await flow.api('POST', `/campaigns/${id}/join`, p.token); await flow.play(p.token, id); }
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json()).toEqual({ code: 'campaign_not_closed' });
    await flow.api('POST', `/admin/campaigns/${id}/close`, admin.accessToken);
    await pool.query("update core.entitlements set social_status = 'pending' where campaign_id = $1 and user_id = $2", [id, people[1]!.user.id]);
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    expect(prepared).toMatchObject({ winners: 1, excluded: 1 });
  });

  it('passes over a runner-up who cannot be paid, so emptying your wallets does not block a removal', async () => {
    const { id, people } = await finishedCampaign(4, 1);
    await flow.api('DELETE', `/wallets/${people[1]!.account.address}`, people[1]!.token);
    const out = await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'hile' });
    expect(out.json()).toEqual({ promoted: people[2]!.user.id });
  });

  it('gives a place freed while the campaign is open to the next person who finishes', async () => {
    const people = await Promise.all(Array.from({ length: 2 }, () => flow.participant()));
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    const { id } = await flow.createAndPublish(admin.accessToken, {
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 1 }],
      eligible: byAccount(people),
    });
    for (const p of people) await flow.api('POST', `/campaigns/${id}/join`, p.token);
    expect((await flow.play(people[0]!.token, id)).json()).toMatchObject({ outcome: 'won', slotNo: 1 });
    expect((await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'bot' })).json()).toEqual({ promoted: null });
    expect((await flow.play(people[1]!.token, id)).json()).toMatchObject({ outcome: 'won', slotNo: 1 });
  });

  it('leaves banned winners out of the payout, and winners who left the channel after verifying', async () => {
    const { id, people } = await finishedCampaign(4, 3);
    await flow.api('POST', `/admin/users/${people[0]!.user.id}/status`, admin.accessToken, { status: 'banned' });
    await pool.query("update core.entitlements set social_status = 'verified' where campaign_id = $1", [id]);
    social.failing.add(people[1]!.user.id);
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    social.failing.clear();
    expect(prepared).toMatchObject({ total: '12.5', winners: 1, excluded: 2 });
    const { rows } = await pool.query('select user_id::int as u, social_status as s, in_payout as p from core.entitlements where campaign_id = $1 order by slot_no', [id]);
    expect(rows).toEqual([{ u: people[0]!.user.id, s: 'verified', p: false }, { u: people[1]!.user.id, s: 'failed', p: false }, { u: people[2]!.user.id, s: 'verified', p: true }]);
    social.unavailable = true;
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json()).toEqual({ code: 'social_check_unavailable' });
    social.unavailable = false;
  });

  it('applies steps added after the wins to those winners, and frees them when the last step goes', async () => {
    const { id } = await finishedCampaign(2, 2);
    const status = async () => (await pool.query('select distinct social_status as s from core.entitlements where campaign_id = $1', [id])).rows.map((r) => r.s);
    expect(await status()).toEqual(['not_required']);
    const added = (await flow.api('POST', `/admin/campaigns/${id}/requirements`, admin.accessToken, { kind: 'telegram_join', target: 'finscope' })).json();
    expect(await status()).toEqual(['pending']);
    await flow.api('DELETE', `/admin/campaigns/${id}/requirements/${added.id}`, admin.accessToken);
    expect(await status()).toEqual(['not_required']);
  });

  it('does not let two campaigns count the same treasury funds', async () => {
    const a = await finishedCampaign(2, 1, '7');
    const b = await finishedCampaign(2, 1, '7');
    await flow.api('POST', `/admin/campaigns/${a.id}/payout/prepare`, admin.accessToken);
    await flow.api('POST', `/admin/campaigns/${b.id}/payout/prepare`, admin.accessToken);
    await fund(a.id);
    // the balance that funded A does not fund B as well
    const refused = (await flow.api('POST', `/admin/campaigns/${b.id}/payout/fund-check`, admin.accessToken)).json();
    expect(refused).toMatchObject({ code: 'treasury_underfunded', details: { missing: '7' } });
    // once A's winner has claimed (the balance went down by 7, A owes nothing) the same balance plus 7 covers B
    await pool.query('update core.entitlements set claimed_at = now() where campaign_id = $1', [a.id]);
    // (in reality 7 left the treasury with the claim and the admin sent 7 more: the balance is the same number)
    expect((await flow.api('POST', `/admin/campaigns/${b.id}/payout/fund-check`, admin.accessToken)).json().status).toBe('funded');
  });

  it('pays two winners who share a payout address separately, each their own amount', async () => {
    const { id, people } = await finishedCampaign(2, 2);
    const shared = Keypair.generate().publicKey.toBase58();
    await pool.query('update core.entitlements set address = $1 where campaign_id = $2', [shared, id]);
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    expect(prepared).toMatchObject({ total: '25', winners: 2 });
    await fund(id);
    const one = (await claim(id, people[0]!.token)).json();
    const two = (await claim(id, people[1]!.token)).json();
    expect(one.amount).toBe('12.5');
    expect(two.amount).toBe('12.5');
    expect(one.transaction).not.toBe(two.transaction);
  });
});

describe('double-pay guard', () => {
  it('hands out the same transaction while it can still land, even to concurrent requests', async () => {
    const { id, winner } = await claimableCampaign();
    const before = chain.issued.length;
    const [a, b] = await Promise.all([claim(id, winner.token), claim(id, winner.token)]);
    expect(a.json().transaction).toBe(b.json().transaction);
    const c = (await claim(id, winner.token)).json();
    expect(c.transaction).toBe(a.json().transaction);
    expect(chain.issued.length).toBe(before + 1);
    // still valid at exactly its last block height
    chain.height = c.lastValidBlockHeight;
    expect((await claim(id, winner.token)).json().transaction).toBe(c.transaction);
    expect(chain.issued.length).toBe(before + 1);
  });

  it('issues a new transaction only after the old one expired without landing', async () => {
    const { id, winner } = await claimableCampaign();
    const first = (await claim(id, winner.token)).json();
    chain.height = first.lastValidBlockHeight + 1;
    const second = (await claim(id, winner.token)).json();
    expect(second.status).toBe('issued');
    expect(second.transaction).not.toBe(first.transaction);
    expect(second.lastValidBlockHeight).toBeGreaterThan(first.lastValidBlockHeight);
    // the stored one is the new one
    const { rows: [row] } = await pool.query('select claim_issued_sig as s, claim_valid_height::int as h from core.entitlements where campaign_id = $1 and user_id = $2', [id, winner.user.id]);
    expect(row).toEqual({ s: chain.issued.at(-1)!.treasurySignature, h: second.lastValidBlockHeight });
  });

  it('marks it claimed instead of issuing again when the expired transaction did land', async () => {
    const { id, winner } = await claimableCampaign();
    const first = (await claim(id, winner.token)).json();
    const issuedCount = chain.issued.length;
    chain.landed.set(chain.issued.at(-1)!.treasurySignature, bs58.encode(Buffer.alloc(64, 9)));
    chain.height = first.lastValidBlockHeight + 50;
    const after = (await claim(id, winner.token)).json();
    expect(after).toMatchObject({ status: 'claimed', transaction: null, claimTx: bs58.encode(Buffer.alloc(64, 9)) });
    expect(chain.issued.length).toBe(issuedCount);
    expect((await flow.api('GET', '/earnings', winner.token)).json().items[0].status).toBe('claimed');
  });

  it('replaces a transaction that ran and failed (it can never succeed) without waiting for expiry', async () => {
    const { id, winner } = await claimableCampaign();
    const first = (await claim(id, winner.token)).json();
    chain.failed.add(chain.issued.at(-1)!.treasurySignature);
    const second = (await claim(id, winner.token)).json();
    expect(second.transaction).not.toBe(first.transaction);
  });

  it('refuses rather than guesses when the chain cannot answer', async () => {
    const { id, winner } = await claimableCampaign();
    const first = (await claim(id, winner.token)).json();
    chain.height = first.lastValidBlockHeight + 1;
    chain.down = true;
    const count = chain.issued.length;
    expect((await claim(id, winner.token)).json()).toEqual({ code: 'chain_unavailable' });
    expect(chain.issued.length).toBe(count);
    // the earnings page still loads
    const earnings = await flow.api('GET', '/earnings', winner.token);
    expect(earnings.statusCode).toBe(200);
    expect(earnings.json().items[0].status).toBe('claimable');
  });

  it('refuses a payout wallet that is not a Solana wallet, and a claim after the deadline', async () => {
    const { id, winner } = await claimableCampaign();
    await pool.query("update core.entitlements set address = '0x1111111111111111111111111111111111111111' where campaign_id = $1 and user_id = $2", [id, winner.user.id]);
    expect((await claim(id, winner.token)).json()).toEqual({ code: 'payout_wallet_not_solana' });
    await pool.query("update core.distributions set deadline = now() - interval '1 minute' where campaign_id = $1", [id]);
    expect((await claim(id, winner.token)).json()).toEqual({ code: 'claim_deadline_passed' });
  });
});

describe('Solana Action (Blink)', () => {
  const origin = { origin: 'https://dial.to' };

  it('describes the claim, open only once funded, with the Actions headers and open CORS', async () => {
    const { id } = await finishedCampaign(2, 1);
    const closed = await app.inject({ method: 'GET', url: `/actions/claim/${id}`, headers: origin });
    expect(closed.statusCode).toBe(200);
    expect(closed.headers['access-control-allow-origin']).toBe('*');
    expect(closed.headers['x-action-version']).toBe('2.4');
    expect(closed.headers['x-blockchain-ids']).toBe('solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1');
    expect(closed.json()).toMatchObject({ type: 'action', disabled: true, label: expect.any(String), icon: expect.stringMatching(/^https:\/\//) });

    await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken);
    await fund(id);
    const open = (await app.inject({ method: 'GET', url: `/actions/claim/${id}`, headers: origin })).json();
    expect(open.disabled).toBeUndefined();
    expect(open.links.actions).toEqual([{ type: 'transaction', label: expect.any(String), href: `https://api.finorbit.app/actions/claim/${id}` }]);

    const preflight = await app.inject({ method: 'OPTIONS', url: `/actions/claim/${id}`, headers: { ...origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
    expect(preflight.headers['access-control-allow-origin']).toBe('*');
    expect(String(preflight.headers['access-control-allow-methods'])).toContain('POST');

    const json = await app.inject({ method: 'GET', url: '/actions.json', headers: origin });
    expect(json.headers['access-control-allow-origin']).toBe('*');
    expect(json.json()).toEqual({ rules: [{ pathPattern: '/actions/**', apiPath: '/actions/**' }] });
    // the app's own routes keep the strict origin list
    const app2 = await app.inject({ method: 'GET', url: '/earnings', headers: origin });
    expect(app2.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('gives the winner wallet the same claim transaction as the app, and nobody else anything', async () => {
    const { id, winner, key } = await claimableCampaign();
    const post = await app.inject({ method: 'POST', url: `/actions/claim/${id}`, headers: origin, payload: { account: key.publicKey.toBase58() } });
    expect(post.statusCode).toBe(200);
    expect(post.headers['access-control-allow-origin']).toBe('*');
    const body = post.json();
    expect(body).toMatchObject({ type: 'transaction', message: expect.stringContaining('12.5 USDC') });
    // same double-pay rules: the app gets the very same transaction
    expect((await claim(id, winner.token)).json().transaction).toBe(body.transaction);

    const stranger = await app.inject({ method: 'POST', url: `/actions/claim/${id}`, headers: origin, payload: { account: Keypair.generate().publicKey.toBase58() } });
    expect(stranger.statusCode).toBe(404);
    expect(stranger.json()).toEqual({ message: expect.stringContaining('no reward') });
    const junk = await app.inject({ method: 'POST', url: `/actions/claim/${id}`, headers: origin, payload: { account: 'nope' } });
    expect(junk.statusCode).toBe(422);
    expect(junk.json().message).toBeTruthy();

    // once claimed the Blink says so
    chain.landed.set(chain.issued.at(-1)!.treasurySignature, bs58.encode(Buffer.alloc(64, 5)));
    const done = await app.inject({ method: 'POST', url: `/actions/claim/${id}`, headers: origin, payload: { account: key.publicKey.toBase58() } });
    expect(done.statusCode).toBe(409);
    expect(done.json().message).toContain('already claimed');
  });
});

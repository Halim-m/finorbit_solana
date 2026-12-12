import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { StandardMerkleTree } from '@openzeppelin/merkle-tree';
import { buildPayoutTree, payoutProofs } from '@finscope/chain';
import { decodeFunctionData } from 'viem';
import { distributorAbi } from '@finscope/chain';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { DISTRIBUTION_CHAIN, SOCIAL_RECHECK } from '../src/modules/rewards/ports/rewards-ports.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';
import { defaultNickname } from '../src/modules/identity/domain/nickname.js';

const DISTRIBUTOR = '0x2222222222222222222222222222222222222222';
let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'rw');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

/** Stands in for the chain: by default the Safe funded exactly the stored tree; a test can tamper with it. */
const chain = {
  txOk: true,
  tamper: null as null | ((d: { token: string; root: string; total: bigint; deadline: number }) => typeof d | null),
  configured: () => true,
  succeeded: async () => chain.txOk,
  /** `<distribution id>:<address>` of the claims made on-chain */
  claims: new Set<string>(),
  claimed: async ({ id, account }: { id: bigint; account: string }) =>
    chain.claims.has(`${id}:${account.toLowerCase()}`) ? { claimed: true, txHash: `0x${'cd'.repeat(32)}` } : { claimed: false, txHash: null },
  read: async ({ id }: { id: bigint }) => {
    const { rows } = await pool.query('select token, root, total_units::text as total, floor(extract(epoch from deadline))::bigint as deadline from core.distributions where campaign_id = $1', [Number(id)]);
    if (!rows[0]) return null;
    const funded = { token: rows[0].token, root: rows[0].root, total: BigInt(rows[0].total), deadline: Number(rows[0].deadline) };
    return chain.tamper ? chain.tamper(funded) : funded;
  },
};
/** Stands in for Telegram and X at payout time: everyone passes unless listed. */
const social = { failing: new Set<number>(), unavailable: false };
const socialRecheck = { recheck: async (_c: number, userId: number) => (social.unavailable ? 'unavailable' : social.failing.has(userId) ? 'failed' : 'ok') };

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { DISTRIBUTOR_ADDRESS: DISTRIBUTOR, REWARD_CHAIN_ID: '97' }, [
    [DISTRIBUTION_CHAIN, chain],
    [SOCIAL_RECHECK, socialRecheck],
  ]);
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

/** A closed campaign with `n` players, `winners` places at `reward` each; everyone has played. */
async function finishedCampaign(n: number, winners: number, reward = '12.5') {
  const people = await Promise.all(Array.from({ length: n }, () => flow.participant()));
  await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
  const { id, published } = await flow.createAndPublish(admin.accessToken, {
    tiers: [{ name: 'Gold', rewardPerUser: reward, maxWinners: winners }],
    eligible: people.map((p) => ({ address: p.account.address, tierPosition: 0 })),
  });
  expect(published.statusCode).toBe(200);
  for (const p of people) await flow.api('POST', `/campaigns/${id}/join`, p.token);
  // finish one after another so the finish order (and so who wins) is known
  const results = [];
  for (const p of people) results.push((await flow.play(p.token, id)).json());
  await flow.api('POST', `/admin/campaigns/${id}/close`, admin.accessToken);
  return { id, people, results };
}

describe('earnings and leaderboard', () => {
  it('records a win as a pending entitlement with the amount and address frozen', async () => {
    const { id, people, results } = await finishedCampaign(4, 2);
    expect(results.map((r) => r.outcome)).toEqual(['won', 'won', 'full', 'full']);

    const mine = (await flow.api('GET', '/earnings', people[0]!.token)).json();
    expect(mine).toMatchObject({ total: '12.5', totalUnits: '12500000000000000000', claimable: '0' });
    expect(mine.items).toEqual([expect.objectContaining({ campaignId: id, amount: '12.5', status: 'pending' })]);
    const loser = (await flow.api('GET', '/earnings', people[3]!.token)).json();
    expect(loser).toMatchObject({ total: '0', items: [] });

    const { rows } = await pool.query('select address, amount_units::text as units from core.entitlements where campaign_id = $1 order by slot_no', [id]);
    expect(rows).toEqual([
      { address: people[0]!.account.address.toLowerCase(), units: '12500000000000000000' },
      { address: people[1]!.account.address.toLowerCase(), units: '12500000000000000000' },
    ]);
  });

  it('ranks people by what they have won, anonymous unless they chose a nickname, and tells each their own rank', async () => {
    await pool.query('truncate core.entitlements, core.distributions');
    const first = await finishedCampaign(3, 1, '30');
    const second = await finishedCampaign(2, 1, '5');
    const top = (await flow.api('GET', '/leaderboard', first.people[0]!.token)).json();
    // the default nickname until they choose one: nothing of the wallet address on a public board
    expect(top.top[0]).toEqual({ rank: 1, label: defaultNickname(first.people[0]!.user.id), earned: '30' });
    expect(top.top[1]!.earned).toBe('5');
    // a nickname replaces the address on the board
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
    // the person who lost the place sees nothing owed
    expect((await flow.api('GET', '/earnings', people[0]!.token)).json().items[0].status).toBe('void');
    expect((await flow.api('GET', '/earnings', people[2]!.token)).json().total).toBe('12.5');
    expect((await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[3]!.user.id, reason: 'zaten kaybetti' })).json()).toEqual({ code: 'not_a_winner' });
  });

  it('prepares the Merkle tree, hands the Safe a funding batch, and lets winners claim only once it is funded', async () => {
    const { id, people } = await finishedCampaign(3, 2);
    const early = await flow.api('GET', `/campaigns/${id}/claim`, people[0]!.token);
    expect(early.json()).toEqual({ code: 'not_claimable_yet' });

    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    expect(prepared).toMatchObject({ status: 'prepared', winners: 2, excluded: 0, total: '25', totalUnits: '25000000000000000000', chainId: 97, contract: DISTRIBUTOR });

    // the root is the one an independent build over the same payouts gives
    const expected = buildPayoutTree(BigInt(id), [people[0]!, people[1]!].map((p) => ({ address: p.account.address.toLowerCase() as `0x${string}`, amount: 12_500_000_000_000_000_000n })));
    expect(prepared.root).toBe(expected.root);

    // approve + create, exactly what the Safe owners sign
    const batch = prepared.safeBatch;
    expect(batch.transactions).toHaveLength(2);
    const create = decodeFunctionData({ abi: distributorAbi, data: batch.transactions[1].data });
    expect(create.functionName).toBe('create');
    expect(create.args![0]).toBe(BigInt(id));
    expect(create.args![2]).toBe(prepared.root);
    expect(create.args![3]).toBe(25_000_000_000_000_000_000n);

    // after preparing, winners can no longer change
    expect((await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'geç kalındı' })).json()).toEqual({ code: 'payout_locked' });

    expect((await flow.api('GET', `/campaigns/${id}/claim`, people[0]!.token)).json()).toEqual({ code: 'not_claimable_yet' });
    const funded = (await flow.api('POST', `/admin/campaigns/${id}/payout/funded`, admin.accessToken, { txHash: `0x${'ab'.repeat(32)}` })).json();
    expect(funded.status, JSON.stringify(funded)).toBe('funded');
    expect(funded.safeBatch).toBeNull();
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json()).toEqual({ code: 'payout_funded' });

    const claim = (await flow.api('GET', `/campaigns/${id}/claim`, people[0]!.token)).json();
    expect(claim).toMatchObject({ chainId: 97, contract: DISTRIBUTOR, distributionId: String(id), account: people[0]!.account.address.toLowerCase(), amountUnits: '12500000000000000000', claimed: false });
    // the proof is valid against the on-chain root
    expect(StandardMerkleTree.verify(prepared.root, ['uint256', 'address', 'uint256'], [BigInt(id), claim.account, BigInt(claim.amountUnits)], claim.proof)).toBe(true);
    expect(payoutProofs(expected)).toHaveLength(2);
    // someone who did not win has nothing to claim
    expect((await flow.api('GET', `/campaigns/${id}/claim`, people[2]!.token)).json()).toEqual({ code: 'no_reward' });
    const earnings = (await flow.api('GET', '/earnings', people[0]!.token)).json();
    expect(earnings).toMatchObject({ claimable: '12.5', items: [expect.objectContaining({ status: 'claimable' })] });
    // the winner claims from the contract with their own wallet: the next look learns it from the chain
    chain.claims.add(`${id}:${people[0]!.account.address.toLowerCase()}`);
    const after = (await flow.api('GET', '/earnings', people[0]!.token)).json();
    expect(after).toMatchObject({ claimable: '0', items: [expect.objectContaining({ status: 'claimed' })] });
    const winners = (await flow.api('GET', `/admin/campaigns/${id}/winners`, admin.accessToken)).json().winners as { userId: number; claimed: boolean }[];
    expect(winners.find((w) => w.userId === people[0]!.user.id)?.claimed).toBe(true);
    expect(winners.filter((w) => w.claimed)).toHaveLength(1);
    const { rows } = await pool.query('select claim_tx from core.entitlements where campaign_id = $1 and user_id = $2', [id, people[0]!.user.id]);
    expect(rows[0].claim_tx).toBe(`0x${'cd'.repeat(32)}`);
  });

  it('refuses to prepare before the campaign is closed, and leaves out winners whose social check has not passed', async () => {
    const people = await Promise.all([flow.participant(), flow.participant()]);
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    const { id } = await flow.createAndPublish(admin.accessToken, { eligible: people.map((p) => ({ address: p.account.address, tierPosition: 0 })) });
    for (const p of people) { await flow.api('POST', `/campaigns/${id}/join`, p.token); await flow.play(p.token, id); }
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json()).toEqual({ code: 'campaign_not_closed' });
    await flow.api('POST', `/admin/campaigns/${id}/close`, admin.accessToken);
    await pool.query("update core.entitlements set social_status = 'pending' where campaign_id = $1 and user_id = $2", [id, people[1]!.user.id]);
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    expect(prepared).toMatchObject({ winners: 1, excluded: 1 });
  });

  it('refuses a funding the chain does not show: an unconfirmed transaction or a different tree', async () => {
    const { id } = await finishedCampaign(2, 1);
    await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken);
    const tx = `0x${'cd'.repeat(32)}`;
    chain.txOk = false;
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/funded`, admin.accessToken, { txHash: tx })).json()).toEqual({ code: 'funding_tx_not_confirmed' });
    chain.txOk = true;
    chain.tamper = (d) => ({ ...d, root: `0x${'00'.repeat(32)}` });
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/funded`, admin.accessToken, { txHash: tx })).json().code).toBe('funding_mismatch');
    chain.tamper = () => null;
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/funded`, admin.accessToken, { txHash: tx })).json().code).toBe('funding_mismatch');
    chain.tamper = null;
    expect((await flow.api('POST', `/admin/campaigns/${id}/payout/funded`, admin.accessToken, { txHash: tx })).json().status).toBe('funded');
  });

  it('passes over a runner-up who cannot be paid, so emptying your wallets does not block a removal', async () => {
    const { id, people } = await finishedCampaign(4, 1);
    // the first runner-up removes every wallet: no payout address
    await flow.api('DELETE', `/wallets/${people[1]!.account.address}`, people[1]!.token);
    const out = await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'hile' });
    expect(out.json()).toEqual({ promoted: people[2]!.user.id });
  });

  it('gives a place freed while the campaign is open to the next person who finishes', async () => {
    const people = await Promise.all(Array.from({ length: 2 }, () => flow.participant()));
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    const { id } = await flow.createAndPublish(admin.accessToken, {
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 1 }],
      eligible: people.map((p) => ({ address: p.account.address, tierPosition: 0 })),
    });
    for (const p of people) await flow.api('POST', `/campaigns/${id}/join`, p.token);
    expect((await flow.play(people[0]!.token, id)).json()).toMatchObject({ outcome: 'won', slotNo: 1 });
    expect((await flow.api('POST', `/admin/campaigns/${id}/disqualify`, admin.accessToken, { userId: people[0]!.user.id, reason: 'bot' })).json()).toEqual({ promoted: null });
    expect((await flow.play(people[1]!.token, id)).json()).toMatchObject({ outcome: 'won', slotNo: 1 });
  });

  it('leaves banned winners out of the tree, and winners who left the channel after verifying', async () => {
    const { id, people } = await finishedCampaign(4, 3);
    await flow.api('POST', `/admin/users/${people[0]!.user.id}/status`, admin.accessToken, { status: 'banned' });
    await pool.query("update core.entitlements set social_status = 'verified' where campaign_id = $1", [id]);
    social.failing.add(people[1]!.user.id);
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    social.failing.clear();
    expect(prepared.total).toBe('12.5');
    const { rows } = await pool.query('select user_id::int as u, social_status as s, proof is not null as p from core.entitlements where campaign_id = $1 order by slot_no', [id]);
    expect(rows).toEqual([{ u: people[0]!.user.id, s: 'verified', p: false }, { u: people[1]!.user.id, s: 'failed', p: false }, { u: people[2]!.user.id, s: 'verified', p: true }]);
    // when Telegram or X cannot answer, nothing is prepared on a guess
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

  it('pays two winners who share a payout address in one leaf, the amounts added up', async () => {
    const { id, people } = await finishedCampaign(2, 2);
    const shared = people[0]!.account.address.toLowerCase();
    await pool.query('update core.entitlements set address = $1 where campaign_id = $2', [shared, id]);
    const prepared = (await flow.api('POST', `/admin/campaigns/${id}/payout/prepare`, admin.accessToken)).json();
    expect(prepared.total).toBe('25');
    const { rows } = await pool.query('select proof from core.entitlements where campaign_id = $1', [id]);
    expect(rows[0].proof).toEqual(rows[1].proof);
    expect(StandardMerkleTree.verify(prepared.root, ['uint256', 'address', 'uint256'], [BigInt(id), shared, 25n * 10n ** 18n], rows[0].proof)).toBe(true);
  });
});

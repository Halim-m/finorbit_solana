/**
 * End-to-end smoke test against a running API (prototype only: it signs in with DEV_LOGIN_SECRET).
 * Creates an intro campaign and a quiz with N winner places, runs many people through it at once and checks
 * that exactly N win. Cleans up after itself by closing both campaigns.
 *
 *   API_URL=https://api.finorbit.app DEV_LOGIN_SECRET=... ADMIN_EMAIL=you@example.com \
 *     node --experimental-strip-types apps/api/scripts/smoke.ts [players=20] [winners=5]
 */
import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';

/** A throwaway Solana wallet: the base58 public key is the address, signatures go back base58 as the apps send them. */
function newWallet() {
  const secret = ed25519.utils.randomPrivateKey();
  return {
    address: bs58.encode(ed25519.getPublicKey(secret)),
    signMessage: (message: string) => bs58.encode(ed25519.sign(new TextEncoder().encode(message), secret)),
  };
}

const API = process.env['API_URL'] ?? 'http://localhost:8000';
const SECRET = process.env['DEV_LOGIN_SECRET'] ?? '';
const ADMIN_EMAIL = process.env['ADMIN_EMAIL'] ?? '';
const PLAYERS = Number(process.argv[2] ?? 20);
const WINNERS = Number(process.argv[3] ?? 5);
if (!SECRET || !ADMIN_EMAIL) throw new Error('set DEV_LOGIN_SECRET and ADMIN_EMAIL');

const run = Date.now().toString(36);
let ip = 0;
async function call<T = any>(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      // a distinct client address per call, so the per-address sign-in limit does not stop a load run
      ...(API.startsWith('http://localhost') ? { 'x-forwarded-for': `10.9.${Math.floor(++ip / 250)}.${ip % 250}` } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : null) as T };
}
function must<T>(res: { status: number; json: T }, what: string): T {
  if (res.status >= 300) throw new Error(`${what}: HTTP ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
}
const ok = (cond: boolean, what: string) => {
  console.log(`${cond ? '✓' : '✗'} ${what}`);
  if (!cond) process.exitCode = 1;
};
const text = (s: string) => ({ tr: `${s} (tr)`, en: `${s} (en)` });
const QUESTIONS = [0, 1, 2].map((i) => ({
  prompt: text(`Smoke ${run} q${i}`),
  options: [text(`a${i}`), text(`b${i}`), text(`c${i}`), text(`d${i}`)],
  correctIndex: i + 1,
}));

const login = async (email: string) =>
  must(await call('POST', '/auth/dev', undefined, { secret: SECRET, email }), `login ${email}`).accessToken as string;

async function play(token: string, campaignId: number) {
  for (;;) {
    const q = must(await call('GET', `/campaigns/${campaignId}/question`, token), 'question');
    const index = QUESTIONS.findIndex((k) => k.prompt.tr === q.prompt.tr);
    const right = QUESTIONS[index]!.options[QUESTIONS[index]!.correctIndex]!.tr;
    const option = q.options.findIndex((o: { tr: string }) => o.tr === right);
    const res = must(
      await call('POST', `/campaigns/${campaignId}/answers`, token, { questionId: q.id, option, idemKey: `${run}-${Math.random().toString(36).slice(2)}` }),
      'answer',
    );
    if (res.finished) return res as { outcome: string; slotNo: number | null };
  }
}

const health = await call('GET', '/healthz');
ok(health.status === 200 && health.json.database === 'up', `healthz ${JSON.stringify(health.json)}`);

const admin = await login(ADMIN_EMAIL);
const adminList = await call('GET', '/admin/campaigns', admin);
ok(adminList.status === 200, 'admin API reachable for the allowlisted email');
if (adminList.status !== 200) process.exit(1);

// people: dev login, prove a wallet by signature
const players = await Promise.all(
  Array.from({ length: PLAYERS }, async (_, i) => {
    const token = await login(`smoke-${run}-${i}@example.com`);
    const account = newWallet();
    const challenge = must(await call('POST', '/wallets/nonce', token, { address: account.address }), 'nonce');
    must(await call('POST', '/wallets/verify', token, { nonce: challenge.nonce, signature: account.signMessage(challenge.message) }), 'verify');
    return { token, account };
  }),
);
ok(players.length === PLAYERS, `${PLAYERS} players signed in and proved a wallet`);

const created: number[] = [];
try {
  const intro = must(
    await call('PUT', '/admin/campaigns/0', admin, { title: text(`Smoke intro ${run}`), isOnboarding: true, penaltySeconds: 30, tiers: [], questions: QUESTIONS }),
    'create intro',
  );
  created.push(intro.id);
  must(await call('POST', `/admin/campaigns/${intro.id}/publish`, admin), 'publish intro');

  const list = must(await call('GET', '/campaigns', players[0]!.token), 'list');
  ok(list.onboardingRequired && list.campaigns.length === 1, 'a new account sees only the intro campaign');
  await Promise.all(players.map(async (p) => {
    must(await call('POST', `/campaigns/${intro.id}/join`, p.token), 'join intro');
    await play(p.token, intro.id);
  }));
  const me = must(await call('GET', '/me', players[0]!.token), 'me');
  ok(me.onboarded === true, 'solving the intro activates the account');

  const quiz = must(
    await call('PUT', '/admin/campaigns/0', admin, {
      title: text(`Smoke quiz ${run}`), isOnboarding: false, penaltySeconds: 30, questions: QUESTIONS,
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: WINNERS }],
      opensAt: new Date(Date.now() - 60_000).toISOString(),
      closesAt: new Date(Date.now() + 3_600_000).toISOString(),
    }),
    'create quiz',
  );
  created.push(quiz.id);
  must(await call('PUT', `/admin/campaigns/${quiz.id}/eligibility`, admin, { entries: players.map((p) => ({ address: p.account.address, tierPosition: 0 })) }), 'eligibility');
  must(await call('POST', `/admin/campaigns/${quiz.id}/publish`, admin), 'publish quiz');

  const outsider = await login(`smoke-${run}-outsider@example.com`);
  const refused = await call('POST', `/campaigns/${quiz.id}/join`, outsider);
  ok(refused.status === 404 || refused.status === 403, `outsider refused (${refused.status} ${refused.json?.code})`);

  await Promise.all(players.map((p) => call('POST', `/campaigns/${quiz.id}/join`, p.token)));
  const started = Date.now();
  const results = await Promise.all(players.map((p) => play(p.token, quiz.id)));
  const won = results.filter((r) => r.outcome === 'won');
  console.log(`  ${PLAYERS} finishers in ${Date.now() - started} ms`);
  ok(won.length === WINNERS, `exactly ${WINNERS} winners (got ${won.length})`);
  ok(JSON.stringify(won.map((w) => w.slotNo).sort((a, b) => a! - b!)) === JSON.stringify(Array.from({ length: WINNERS }, (_, i) => i + 1)), 'winner places 1..N are each taken once');
  const live = must(await call('GET', `/campaigns/${quiz.id}/live`, players[0]!.token), 'live');
  ok(live.tiers[0].filled === WINNERS, `live count says ${live.tiers[0].filled}/${WINNERS}`);
} finally {
  for (const id of created) await call('POST', `/admin/campaigns/${id}/close`, admin);
  // its accounts go too, so test runs do not pile up as users
  for (const p of players) await call('DELETE', '/me', p.token);
}
if (process.exitCode) console.log('SMOKE FAILED');
else console.log('SMOKE OK');

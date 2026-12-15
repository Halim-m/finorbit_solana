// Sample data for a fresh local install (docker compose runs it once the API is up; `node scripts/seed-demo.mjs`
// works too). It creates three live holding campaigns with "Create from CoinGecko" and finishes the intro quiz for the
// shared demo account, so the app shows campaigns right after "Look around with a demo account".
// It only talks to the public HTTP API, like the admin console does, and does nothing when campaigns already exist.
//
//   API_URL=http://localhost:8000 ADMIN_PASSWORD=... node scripts/seed-demo.mjs [coinId-or-mint ...]

const API = process.env.API_URL ?? 'http://localhost:8000';
const PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const TOKENS = process.argv.slice(2).length ? process.argv.slice(2) : ['bonk', 'jupiter-exchange-solana', 'dogwifcoin'];

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return json;
}

const en = (text) => (typeof text === 'string' ? text : text?.en);

/** Plays a quiz to the end with the right answers (the admin view has them; options are shuffled per person). */
async function playQuiz(admin, player, id) {
  const questions = (await call('GET', `/admin/campaigns/${id}`, admin)).questions;
  await call('POST', `/campaigns/${id}/join`, player);
  for (let i = 0; i < 60; i++) {
    const q = await call('GET', `/campaigns/${id}/question`, player);
    const src = questions.find((x) => en(x.prompt) === en(q.prompt));
    if (!src) throw new Error(`question not found: ${en(q.prompt)}`);
    const right = en(src.options[src.correctIndex]);
    const option = q.options.findIndex((o) => en(o) === right);
    const result = await call('POST', `/campaigns/${id}/answers`, player, { questionId: q.id, option, idemKey: crypto.randomUUID() });
    if (result.finished) return result;
  }
  throw new Error('the quiz did not finish');
}

if (PASSWORD.length < 16) {
  console.log('seed: ADMIN_PASSWORD is not set (16+ characters), skipping the sample campaigns.');
  process.exit(0);
}

const admin = (await call('POST', '/auth/admin', undefined, { password: PASSWORD })).accessToken;
const existing = (await call('GET', '/admin/campaigns', admin)).campaigns;
const intro = existing.find((c) => c.isOnboarding);

if (existing.some((c) => !c.isOnboarding)) {
  console.log('seed: campaigns already exist, nothing to do.');
} else {
  const now = Date.now();
  for (const token of TOKENS) {
    const draft = await call('POST', '/admin/campaigns/from-coingecko', admin, token.length > 30 ? { mint: token } : { coinId: token });
    const body = {
      title: draft.title,
      blurb: draft.blurb,
      sponsor: draft.sponsor ?? undefined,
      coverUrl: draft.coverUrl ?? undefined,
      videoUrl: draft.videoUrl ?? undefined,
      tokenAddress: draft.tokenAddress ?? undefined,
      eligibility: draft.eligibility,
      content: draft.content,
      questions: draft.questions.map(({ prompt, options, correctIndex }) => ({ prompt, options, correctIndex })),
      penaltySeconds: 30,
      opensAt: new Date(now - 60_000).toISOString(),
      closesAt: new Date(now + 7 * 86_400_000).toISOString(),
      claimDeadline: new Date(now + 30 * 86_400_000).toISOString(),
      // holding tiers: hold $10+ of the token for the bigger reward, anyone with a Solana wallet for the smaller one
      tiers: [
        { name: 'Holders', rewardPerUser: '5', maxWinners: 50, minHoldingUsd: '10' },
        { name: 'Newcomers', rewardPerUser: '1', maxWinners: 100, minHoldingUsd: '0' },
      ],
    };
    for (const key of Object.keys(body)) if (body[key] === undefined || body[key] === null) delete body[key];
    await call('PUT', `/admin/campaigns/${draft.id}`, admin, body);
    await call('POST', `/admin/campaigns/${draft.id}/publish`, admin);
    console.log(`seed: published "${en(draft.title)}" with ${body.questions.length} questions generated from CoinGecko data`);
  }
}

// the shared demo account skips the intro quiz, so it lands on the campaign list
try {
  const demo = (await call('POST', '/auth/demo')).accessToken;
  const me = await call('GET', '/me', demo);
  if (!me.onboarded && intro) {
    await playQuiz(admin, demo, intro.id);
    console.log('seed: the demo account finished the intro quiz');
  }
} catch (error) {
  console.log(`seed: demo account not prepared (${error.message})`);
}

console.log(`seed: done. Web app http://localhost:3000 · console http://localhost:8000/console/`);

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { BALANCE_READER } from '../src/modules/tasks/index.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'tk');
let admin: Awaited<ReturnType<typeof flow.newUser>>;
// what the chain says each address holds, in whole tokens (18 decimals)
const chain = new Map<string, bigint>();
const reader = { balanceOf: async (_c: number, _t: string, owner: string) => ({ amount: (chain.get(owner.toLowerCase()) ?? 0n) * 10n ** 18n, decimals: 18 }) };

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { SIWE_CHAIN_ID: '56' }, [[BALANCE_READER, reader]]);
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const TOKEN = '0x1111111111111111111111111111111111111111';
const task = (extra: object = {}) => ({
  title: { tr: 'NOVA tut', en: 'Hold NOVA' }, body: { tr: '10 gün tut', en: 'Hold for 10 days' }, tokenAddress: TOKEN, chainId: 56,
  minAmount: '50', holdDays: 10, bonus: '20', enabled: true, ...extra,
});

/** A published campaign the person won a place in. */
async function winnerOf() {
  const who = await flow.participant();
  await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
  const { id } = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: who.account.address, tierPosition: 0 }] });
  const tier = (await pool.query('select id from core.campaign_tiers where campaign_id = $1', [id])).rows[0].id;
  await pool.query(
    `insert into core.entitlements (campaign_id, user_id, tier_id, slot_no, amount_units, address, status) values ($1, $2, $3, 1, 10, $4, 'won')`,
    [id, who.user.id, tier, who.account.address.toLowerCase()],
  );
  return { ...who, campaignId: id as number };
}

describe('extra tasks', () => {
  it('lets the team define a task, a winner start it, and the nightly check complete it and tell them', async () => {
    const w = await winnerOf();
    const made = await flow.api('PUT', `/admin/campaigns/${w.campaignId}/tasks/0`, admin.accessToken, task());
    expect(made.statusCode, made.body).toBe(200);
    const taskId = made.json().id as number;
    expect(made.json()).toMatchObject({ minAmount: '50', bonus: '20', holding: 0 });

    const before = (await flow.api('GET', '/tasks', w.token)).json().tasks;
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ id: taskId, status: 'available', daysHeld: 0 });

    // not enough in the wallet yet
    chain.set(w.account.address.toLowerCase(), 10n);
    expect((await flow.api('POST', `/campaigns/${w.campaignId}/tasks/${taskId}/start`, w.token)).json()).toEqual({ code: 'insufficient_balance' });
    chain.set(w.account.address.toLowerCase(), 80n);
    const started = await flow.api('POST', `/campaigns/${w.campaignId}/tasks/${taskId}/start`, w.token);
    expect(started.statusCode, started.body).toBe(200);
    expect(started.json()).toMatchObject({ status: 'holding', daysHeld: 0 });
    expect((await flow.api('POST', `/campaigns/${w.campaignId}/tasks/${taskId}/start`, w.token)).json()).toEqual({ code: 'task_already_started' });

    // still holding after a day
    expect((await flow.api('POST', '/admin/tasks/check', admin.accessToken)).json()).toMatchObject({ completed: 0, broken: 0 });
    // ten days pass
    await pool.query(`update core.task_progress set started_at = now() - interval '11 days' where task_id = $1`, [taskId]);
    expect((await flow.api('POST', '/admin/tasks/check', admin.accessToken)).json()).toMatchObject({ completed: 1, broken: 0 });
    expect((await flow.api('GET', '/tasks', w.token)).json().tasks[0]).toMatchObject({ status: 'completed', daysHeld: 10, paid: false });
    expect((await flow.api('GET', '/notifications', w.token)).json().notifications[0]).toMatchObject({ kind: 'task_completed' });

    // the bonus is paid by hand and recorded
    const owed = (await flow.api('GET', '/admin/tasks/payouts', admin.accessToken)).json().payouts.find((p: { taskId: number }) => p.taskId === taskId);
    expect(owed).toMatchObject({ bonus: '20', paidTx: null, userId: w.user.id });
    const tx = `0x${'cd'.repeat(32)}`;
    expect((await flow.api('POST', `/admin/tasks/${taskId}/paid/${w.user.id}`, admin.accessToken, { txHash: tx })).statusCode).toBe(204);
    expect((await flow.api('GET', '/tasks', w.token)).json().tasks[0].paid).toBe(true);
    // paying twice is refused instead of overwriting the first record
    expect((await flow.api('POST', `/admin/tasks/${taskId}/paid/${w.user.id}`, admin.accessToken, { txHash: `0x${'ef'.repeat(32)}` })).json()).toEqual({ code: 'already_paid' });

    // a task someone started cannot be deleted; the account's progress goes with the account
    expect((await flow.api('DELETE', `/admin/campaigns/${w.campaignId}/tasks/${taskId}`, admin.accessToken)).statusCode).toBe(409);
    expect((await flow.api('DELETE', '/me', w.token)).statusCode).toBe(204);
    expect((await pool.query('select count(*)::int as n from core.task_progress where user_id = $1', [w.user.id])).rows[0].n).toBe(0);
  });

  it('breaks the task when the balance drops, and lets a person look at their own progress', async () => {
    const w = await winnerOf();
    const taskId = (await flow.api('PUT', `/admin/campaigns/${w.campaignId}/tasks/0`, admin.accessToken, task())).json().id as number;
    chain.set(w.account.address.toLowerCase(), 60n);
    await flow.api('POST', `/campaigns/${w.campaignId}/tasks/${taskId}/start`, w.token);
    chain.set(w.account.address.toLowerCase(), 5n);
    const checked = await flow.api('POST', `/campaigns/${w.campaignId}/tasks/${taskId}/check`, w.token);
    expect(checked.json()).toMatchObject({ status: 'broken' });
    expect((await flow.api('GET', '/notifications', w.token)).json().notifications[0]).toMatchObject({ kind: 'task_broken' });
  });

  it('is only for winners, and only admins define tasks', async () => {
    const w = await winnerOf();
    const taskId = (await flow.api('PUT', `/admin/campaigns/${w.campaignId}/tasks/0`, admin.accessToken, task())).json().id as number;
    const other = await flow.participant();
    expect((await flow.api('GET', '/tasks', other.token)).json().tasks).toEqual([]);
    expect((await flow.api('POST', `/campaigns/${w.campaignId}/tasks/${taskId}/start`, other.token)).json()).toEqual({ code: 'not_a_winner' });
    expect((await flow.api('PUT', `/admin/campaigns/${w.campaignId}/tasks/0`, other.token, task())).statusCode).toBe(403);
    expect((await flow.api('PUT', `/admin/campaigns/${w.campaignId}/tasks/0`, admin.accessToken, task({ holdDays: 0 }))).statusCode).toBe(422);
    expect((await flow.api('PUT', `/admin/campaigns/${w.campaignId}/tasks/0`, admin.accessToken, task({ tokenAddress: '0x12' }))).statusCode).toBe(422);
  });

  it('counts one wallet for one person per task, and only payable winners earn the bonus', async () => {
    const first = await winnerOf();
    const taskId = (await flow.api('PUT', `/admin/campaigns/${first.campaignId}/tasks/0`, admin.accessToken, task())).json().id as number;
    chain.set(first.account.address.toLowerCase(), 80n);
    expect((await flow.api('POST', `/campaigns/${first.campaignId}/tasks/${taskId}/start`, first.token)).statusCode).toBe(200);

    // a second winner of the same campaign, holding nothing of their own, is handed the first one's wallet
    const second = await flow.participant();
    const tier = (await pool.query('select id from core.campaign_tiers where campaign_id = $1', [first.campaignId])).rows[0].id;
    await pool.query(`insert into core.entitlements (campaign_id, user_id, tier_id, slot_no, amount_units, address, status) values ($1, $2, $3, 2, 10, $4, 'won')`, [first.campaignId, second.user.id, tier, second.account.address.toLowerCase()]);
    await pool.query('update core.wallet_proofs set user_id = $1 where user_id = $2', [second.user.id, first.user.id]);
    expect((await flow.api('POST', `/campaigns/${first.campaignId}/tasks/${taskId}/start`, second.token)).json()).toEqual({ code: 'insufficient_balance' });

    // the first winner completes, then is removed: the bonus leaves the list
    await pool.query(`update core.task_progress set started_at = now() - interval '11 days' where task_id = $1`, [taskId]);
    await flow.api('POST', '/admin/tasks/check', admin.accessToken);
    const owed = async () => (await flow.api('GET', '/admin/tasks/payouts', admin.accessToken)).json().payouts.filter((p: { taskId: number }) => p.taskId === taskId);
    expect(await owed()).toHaveLength(1);
    await pool.query("update core.entitlements set status = 'void' where campaign_id = $1 and user_id = $2", [first.campaignId, first.user.id]);
    expect(await owed()).toHaveLength(0);

    // a winner whose reward steps are still pending cannot start
    await pool.query("update core.entitlements set social_status = 'pending' where user_id = $1", [second.user.id]);
    chain.set(second.account.address.toLowerCase(), 80n);
    expect((await flow.api('POST', `/campaigns/${first.campaignId}/tasks/${taskId}/start`, second.token)).json()).toEqual({ code: 'not_a_winner' });
  });
});

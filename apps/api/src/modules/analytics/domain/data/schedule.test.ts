import { describe, expect, it } from 'vitest';
import { LOG_MAX_CHARS, RunLog, dailySetting, nextDailyAt } from './schedule.js';

describe('nightly schedule and run log', () => {
  it('finds the next HH:MM UTC, today or tomorrow; off is never', () => {
    expect(nextDailyAt('03:10', new Date('2026-12-12T01:00:00Z'))?.toISOString()).toBe('2026-12-12T03:10:00.000Z');
    expect(nextDailyAt('03:10', new Date('2026-12-12T03:10:00Z'))?.toISOString()).toBe('2026-12-13T03:10:00.000Z');
    expect(nextDailyAt('23:59', new Date('2026-12-31T23:59:30Z'))?.toISOString()).toBe('2027-01-01T23:59:00.000Z');
    expect(nextDailyAt('off', new Date())).toBeNull();
    expect(dailySetting('test', '03:10')).toBe('off');
    expect(dailySetting('production', '03:10')).toBe('03:10');
  });

  it('keeps the log to about 20 KB, dropping the oldest lines and saying so', () => {
    const log = new RunLog();
    const at = new Date('2026-12-12T03:10:05Z');
    log.add('first   line', at);
    expect(log.text()).toBe('03:10:05 first line');
    for (let i = 0; i < 1_000; i++) log.add(`line ${i} ${'x'.repeat(80)}`, at);
    const text = log.text();
    expect(text.length).toBeLessThanOrEqual(LOG_MAX_CHARS + 50);
    expect(text.startsWith('… ')).toBe(true);
    expect(text).toContain('line 999');
    expect(text).not.toContain('first line');
  });
});

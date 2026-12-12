/** The nightly run's clock: `HH:MM` UTC from ANALYTICS_DAILY_AT, or `off`. */

/** The next time the nightly run is due after `now`; null when it is off. */
export function nextDailyAt(setting: string, now: Date): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(setting);
  if (!match) return null;
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Number(match[1]), Number(match[2])));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** Tests never run the schedule, whatever the setting. */
export function dailySetting(appEnv: string, setting: string): string {
  return appEnv === 'test' ? 'off' : setting;
}

/** A job's log, kept to about 20 KB: the oldest lines go first, and the log says so. */
export const LOG_MAX_CHARS = 20_000;
export const LOG_LINE_MAX = 500;

export class RunLog {
  private lines: string[] = [];
  private size = 0;
  private dropped = 0;

  add(line: string, at: Date): void {
    const text = `${at.toISOString().slice(11, 19)} ${line.replace(/\s+/g, ' ').trim()}`.slice(0, LOG_LINE_MAX);
    this.lines.push(text);
    this.size += text.length + 1;
    while (this.size > LOG_MAX_CHARS && this.lines.length > 1) {
      this.size -= this.lines.shift()!.length + 1;
      this.dropped += 1;
    }
  }

  text(): string {
    const head = this.dropped ? [`… ${this.dropped} earlier lines dropped`] : [];
    return [...head, ...this.lines].join('\n');
  }
}

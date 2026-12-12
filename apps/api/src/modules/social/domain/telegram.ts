type TelegramUser = { username?: unknown; first_name?: unknown; last_name?: unknown };

/**
 * How a Telegram account is shown to its owner: "@username", else its first and last name. The input comes from
 * Telegram's own update or getChat, but it is checked anyway (the webhook body is not schema-validated).
 */
export function telegramLabel(user: TelegramUser | null | undefined): string | null {
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const username = text(user?.username);
  if (/^\w{3,40}$/.test(username)) return `@${username}`;
  const name = `${text(user?.first_name)} ${text(user?.last_name)}`.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  return name ? name.slice(0, 64) : null;
}

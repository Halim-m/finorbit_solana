/** 3 to 24 letters, digits, spaces, dots, dashes or underscores; never something that reads as a wallet address. */
const NICKNAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,22}[\p{L}\p{N}]$/u;
// (the mascot was called Skop before: those older default names are still default names)
const DEFAULT_SHAPE = /^(orbi|skop)-\d{7}$/i;

/**
 * The name an account has until its owner picks one: "Orbi-" and seven digits scrambled from the id, so no two accounts
 * share one and the number says nothing about how many accounts exist. The database sets it on insert
 * (core.default_nickname, migration 0029); both must stay the same.
 */
export function defaultNickname(userId: number): string {
  return `Orbi-${String((BigInt(userId) * 7919993n) % 10000000n).padStart(7, '0')}`;
}

/**
 * The nickname to store for what the person typed: theirs when valid, their default when they cleared it, null when it
 * is not allowed (too short or long, odd characters, looks like a wallet, or someone else's default name).
 */
export function nicknameFor(userId: number, typed: string | null): string | null {
  const nickname = typed === null ? '' : typed.trim().replace(/\s+/g, ' ');
  if (!nickname) return defaultNickname(userId);
  if (!NICKNAME.test(nickname) || /^0x[0-9a-f]{6,}/i.test(nickname)) return null;
  if (DEFAULT_SHAPE.test(nickname) && nickname.toLowerCase() !== defaultNickname(userId).toLowerCase()) return null;
  return nickname;
}

/** A name of the default shape: the account never picked one of its own. */
export const isDefaultNickname = (nickname: string): boolean => DEFAULT_SHAPE.test(nickname);

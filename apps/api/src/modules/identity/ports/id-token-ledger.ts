/** Remembers which ID tokens (Google, Apple) were already used, so each signs in once. */
export interface IdTokenLedger {
  /**
   * True the first time this token is seen, and for a few seconds after (one sign-in sent twice at once by a double
   * tap); false later, when it can only be a copy.
   */
  useOnce(tokenHash: string, keepUntil: Date): Promise<boolean>;
}

export const ID_TOKEN_LEDGER = Symbol('IdTokenLedger');

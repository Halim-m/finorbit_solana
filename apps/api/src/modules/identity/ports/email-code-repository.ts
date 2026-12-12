export interface StoredEmailCode {
  id: number;
  email: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
}

export interface EmailCodeRepository {
  insert(input: { email: string; codeHash: string; expiresAt: Date }): Promise<void>;
  /** When each code asked for since `since` was made, oldest first. */
  createdSince(email: string, since: Date): Promise<Date[]>;
  /** Wrong guesses on codes made since `since`, with when the oldest such code was made. */
  failuresSince(email: string, since: Date): Promise<{ count: number; oldest: Date | null }>;
  /** The newest code that is unused, locked for the check. */
  latestOpenForUpdate(email: string): Promise<StoredEmailCode | null>;
  addAttempt(id: number): Promise<void>;
  markUsed(id: number, at: Date): Promise<void>;
}

export const EMAIL_CODE_REPOSITORY = Symbol('EmailCodeRepository');

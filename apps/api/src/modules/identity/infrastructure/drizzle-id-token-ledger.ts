import { Injectable } from '@nestjs/common';
import { eq, lt } from 'drizzle-orm';

/** Copies of one sign-in sent within this window (a double tap) are the same sign-in, not a replay. */
const SAME_SIGN_IN_MS = 10_000;
import { DbContext } from '../../../shared/db/transaction-context.js';
import type { IdTokenLedger } from '../ports/id-token-ledger.js';
import { usedIdTokens } from './identity.schema.js';

@Injectable()
export class DrizzleIdTokenLedger implements IdTokenLedger {
  constructor(private readonly context: DbContext) {}

  async useOnce(tokenHash: string, keepUntil: Date): Promise<boolean> {
    const db = this.context.current();
    // tokens past their life cannot be replayed anyway; dropping them keeps the table small
    await db.delete(usedIdTokens).where(lt(usedIdTokens.keepUntil, new Date()));
    const inserted = await db.insert(usedIdTokens).values({ tokenHash, keepUntil }).onConflictDoNothing().returning({ h: usedIdTokens.tokenHash });
    if (inserted.length > 0) return true;
    const [row] = await db.select({ usedAt: usedIdTokens.usedAt }).from(usedIdTokens).where(eq(usedIdTokens.tokenHash, tokenHash));
    return !!row && Date.now() - row.usedAt.getTime() < SAME_SIGN_IN_MS;
  }
}

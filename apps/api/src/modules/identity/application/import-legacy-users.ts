import { Inject, Injectable } from '@nestjs/common';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { normalizeEmail } from '../domain/email-code.js';

export interface LegacyImportResult {
  received: number;
  invalid: number;
  /** Already in the app, by email (a legacy row or someone who signed up with it). */
  existing: number;
  /** New legacy accounts; 0 on a dry run, where `wouldAdd` says how many there would be. */
  added: number;
  wouldAdd: number;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Brings people from the old system in as unclaimed accounts keyed by email; whoever proves that email
 * later (a code, Google, Apple) takes the account over. Safe to run again: known emails are skipped.
 */
@Injectable()
export class ImportLegacyUsers {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  async execute(input: { users: { email: string; name?: string | null | undefined }[]; dryRun: boolean }): Promise<LegacyImportResult> {
    const seen = new Map<string, string | null>();
    let invalid = 0;
    for (const u of input.users) {
      const email = normalizeEmail(u.email);
      if (!EMAIL.test(email)) invalid += 1;
      else if (!seen.has(email)) seen.set(email, u.name?.trim() || null);
    }
    const rows = [...seen].map(([email, name]) => ({ email, name }));
    const known = await this.users.existingEmails(rows.map((r) => r.email));
    const fresh = rows.filter((r) => !known.has(r.email));
    const added = input.dryRun ? 0 : await this.users.importLegacy(fresh);
    return { received: input.users.length, invalid, existing: rows.length - fresh.length, added, wouldAdd: fresh.length };
  }

  /** The account each (normalised) email belongs to now; emails without one are absent. */
  accountsByEmail(emails: string[]): Promise<Map<string, number>> {
    return this.users.idsByEmail([...new Set(emails.map(normalizeEmail))]);
  }
}

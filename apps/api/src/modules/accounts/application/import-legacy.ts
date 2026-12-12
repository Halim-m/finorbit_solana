import { Injectable } from '@nestjs/common';
import { ImportLegacyUsers, type LegacyImportResult } from '../../identity/index.js';
import { LegacyWallets, type LegacyWalletResult } from '../../wallets/index.js';

export interface LegacyImportReport extends LegacyImportResult {
  wallets: LegacyWalletResult & {
    received: number;
    invalid: number;
    /** Listed under two different emails: nobody gets it, a person has to look. */
    conflicting: number;
  };
}

interface Person {
  email: string;
  name?: string | null | undefined;
  wallets: string[];
}

/**
 * The old system's people become app accounts together with their wallets. Signing in with the email (a code,
 * Google, Apple) or with any of those wallets opens the same account. Safe to run again.
 */
@Injectable()
export class ImportLegacy {
  constructor(
    private readonly users: ImportLegacyUsers,
    private readonly wallets: LegacyWallets,
  ) {}

  async execute(input: { users: Person[]; dryRun: boolean }): Promise<LegacyImportReport> {
    const people = await this.users.execute(input);

    // one wallet, one person: an address listed for two emails is held back
    const emailOf = new Map<string, string | null>();
    let received = 0;
    let invalid = 0;
    for (const person of input.users) {
      const email = person.email.trim().toLowerCase();
      for (const raw of person.wallets) {
        received += 1;
        if (!LegacyWallets.isAddress(raw.trim())) { invalid += 1; continue; }
        const address = raw.trim(); // base58 is case-sensitive
        const before = emailOf.get(address);
        emailOf.set(address, before === undefined || before === email ? email : null);
      }
    }
    const conflicting = [...emailOf.values()].filter((e) => e === null).length;
    const accounts = await this.users.accountsByEmail([...emailOf.values()].filter((e): e is string => e !== null));
    const links = [...emailOf]
      .filter((entry): entry is [string, string] => entry[1] !== null)
      .map(([address, email]) => ({ address, userId: accounts.get(email) ?? null }))
      // on a real run every valid email has an account by now; one that does not was invalid and is skipped
      .filter((l) => input.dryRun || l.userId !== null);
    const linked = await this.wallets.link(links, input.dryRun);
    return { ...people, wallets: { received, invalid, conflicting, ...linked } };
  }
}

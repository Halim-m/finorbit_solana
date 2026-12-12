import { Injectable } from '@nestjs/common';
import { AccountMergeSupport } from '../../identity/index.js';
import { Requirements } from '../../social/index.js';
import { WalletDirectory } from '../../wallets/index.js';
import type { AccountStatus, PayoutAddresses, SocialRecheck } from '../ports/rewards-ports.js';

@Injectable()
export class WalletsPayoutAddresses implements PayoutAddresses {
  constructor(private readonly wallets: WalletDirectory) {}

  payoutAddressOf(userId: number): Promise<string | null> {
    return this.wallets.payoutAddressOf(userId);
  }
}

@Injectable()
export class IdentityAccountStatus implements AccountStatus {
  constructor(private readonly accounts: AccountMergeSupport) {}

  isActive(userId: number): Promise<boolean> {
    return this.accounts.isActive(userId);
  }
}

@Injectable()
export class SocialRequirementsRecheck implements SocialRecheck {
  constructor(private readonly requirements: Requirements) {}

  recheck(campaignId: number, userId: number) {
    return this.requirements.recheck(campaignId, userId);
  }
}

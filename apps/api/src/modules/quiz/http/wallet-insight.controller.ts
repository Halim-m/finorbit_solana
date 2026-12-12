import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { isWalletAddress } from '@finscope/chain';
import type { WalletAnalysis } from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { AdminGuard, JuryCanRead } from '../../identity/index.js';
import { WalletInsight } from '../application/wallet-insight.js';

@Controller('admin/wallets')
@UseGuards(AdminGuard)
export class WalletInsightController {
  constructor(private readonly insight: WalletInsight) {}

  @Get(':address/analysis')
  @JuryCanRead()
  @RateLimit({ bucket: 'wallet-analysis', limit: 30, windowSeconds: 60, by: 'user', scope: 'local' })
  analysis(@Param('address') address: string): Promise<WalletAnalysis> {
    if (!isWalletAddress(address)) throw new DomainError('invalid', 'invalid_wallet');
    return this.insight.execute(address);
  }
}

import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import {
  NonceBody,
  PayoutBody,
  VerifyBody,
  type NonceResponse,
  type WalletList,
} from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { CreateNonce } from '../application/create-nonce.js';
import { ListWallets } from '../application/list-wallets.js';
import { SetPayout } from '../application/set-payout.js';
import { UnlinkWallet } from '../application/unlink-wallet.js';
import { VerifyWallet } from '../application/verify-wallet.js';

@Controller('wallets')
@UseGuards(AuthGuard)
export class WalletsController {
  constructor(
    private readonly createNonce: CreateNonce,
    private readonly verifyWallet: VerifyWallet,
    private readonly listWallets: ListWallets,
    private readonly setPayout: SetPayout,
    private readonly unlinkWallet: UnlinkWallet,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<WalletList> {
    return this.listWallets.execute(user.id);
  }

  @Post('nonce')
  @HttpCode(200)
  @RateLimit({ bucket: 'nonce', limit: 10, windowSeconds: 60, by: 'user' })
  nonce(@CurrentUser() user: AuthUser, @Body(new ZodPipe(NonceBody)) body: { address: string }): Promise<NonceResponse> {
    return this.createNonce.execute(user.id, body.address);
  }

  @Post('verify')
  @HttpCode(200)
  @RateLimit({ bucket: 'verify', limit: 10, windowSeconds: 60, by: 'user' })
  verify(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(VerifyBody)) body: { nonce: string; signature: string },
  ): Promise<WalletList> {
    return this.verifyWallet.execute(user.id, body.nonce, body.signature);
  }

  @Put('payout')
  payout(@CurrentUser() user: AuthUser, @Body(new ZodPipe(PayoutBody)) body: { address: string }): Promise<WalletList> {
    return this.setPayout.execute(user.id, body.address);
  }

  @Delete(':address')
  @HttpCode(204)
  async unlink(@CurrentUser() user: AuthUser, @Param('address') address: string): Promise<void> {
    await this.unlinkWallet.execute(user.id, address);
  }
}

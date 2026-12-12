import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { NonceResponse } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { NONCE_TTL_MS, normalizeAddress } from '../domain/wallet.js';
import {
  WALLET_SIGNATURE_VERIFIER,
  type WalletSignatureVerifier,
} from '../ports/wallet-signature-verifier.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';

@Injectable()
export class CreateNonce {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(WALLET_SIGNATURE_VERIFIER) private readonly signatures: WalletSignatureVerifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: number | null, rawAddress: string): Promise<NonceResponse> {
    const address = normalizeAddress(rawAddress);
    const issuedAt = new Date(Math.floor(this.clock.now().getTime() / 1000) * 1000);
    const expiresAt = new Date(issuedAt.getTime() + NONCE_TTL_MS);
    const nonce = randomBytes(12).toString('hex');
    const message = this.signatures.challenge({ address, nonce, issuedAt, expiresAt });
    await this.wallets.insertNonce({ nonce, userId, address, message, expiresAt, usedAt: null });
    return { nonce, message, expiresAt: expiresAt.toISOString() };
  }
}

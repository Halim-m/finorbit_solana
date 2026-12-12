import { LegacyWallets } from './application/legacy-wallets.js';
import { WalletOwnership } from './application/wallet-ownership.js';
import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { CreateNonce } from './application/create-nonce.js';
import { EraseWalletData } from './application/erase-wallet-data.js';
import { ListWallets } from './application/list-wallets.js';
import { SetPayout } from './application/set-payout.js';
import { WalletDirectory } from './application/wallet-directory.js';
import { UnlinkWallet } from './application/unlink-wallet.js';
import { WalletSignIn } from './application/wallet-sign-in.js';
import { VerifyWallet } from './application/verify-wallet.js';
import { WalletAuthController } from './http/wallet-auth.controller.js';
import { WalletsController } from './http/wallets.controller.js';
import { DrizzleWalletRepository } from './infrastructure/drizzle-wallet-repository.js';
import { SolanaWalletSignatures } from './infrastructure/solana-wallet-signatures.js';
import { WALLET_REPOSITORY } from './ports/wallet-repository.js';
import { WALLET_SIGNATURE_VERIFIER } from './ports/wallet-signature-verifier.js';

@Module({
  imports: [IdentityModule],
  controllers: [WalletsController, WalletAuthController],
  exports: [WalletDirectory, WalletOwnership, LegacyWallets],
  providers: [
    CreateNonce,
    VerifyWallet,
    WalletSignIn,
    ListWallets,
    SetPayout,
    UnlinkWallet,
    EraseWalletData,
    WalletDirectory,
    WalletOwnership,
    LegacyWallets,
    { provide: WALLET_REPOSITORY, useClass: DrizzleWalletRepository },
    { provide: WALLET_SIGNATURE_VERIFIER, useClass: SolanaWalletSignatures },
  ],
})
export class WalletsModule {}

import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { WalletsModule } from '../wallets/index.js';
import { ImportLegacy } from './application/import-legacy.js';
import { MergeAccounts } from './application/merge-accounts.js';
import { LegacyImportController } from './http/legacy-import.controller.js';
import { MergeController } from './http/merge.controller.js';

/** Cross-module account work: merging two accounts of one person, bringing the old system's people in. */
@Module({
  imports: [IdentityModule, WalletsModule],
  controllers: [MergeController, LegacyImportController],
  providers: [MergeAccounts, ImportLegacy],
})
export class AccountsModule {}

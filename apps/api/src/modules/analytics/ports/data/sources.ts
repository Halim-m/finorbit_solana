/** An app account as the analytics mirrors it: nickname and proven Solana wallets (maybe none). */
export interface AppAccount {
  userId: number;
  nickname: string | null;
  addresses: string[];
}

/** The app's accounts, from the module that owns them (never their tables). */
export interface AppAccountsSource {
  list(): Promise<AppAccount[]>;
}

/** Live campaigns and the token each is about (discovery tracks their top holders and traders). */
export interface LiveCampaignsSource {
  live(): Promise<{ id: number; mint: string | null }[]>;
}

export const APP_ACCOUNTS = Symbol('AppAccountsSource');
export const LIVE_CAMPAIGNS = Symbol('LiveCampaignsSource');

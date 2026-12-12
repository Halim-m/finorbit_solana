import { ActiveWallets, AdminCampaign, AdminCampaignList, AdminWhoami, CampaignInput, WalletAnalysis, HolderList, PayoutView, SessionResponse, TokenAnalysis, TokenPair, WinnersResponse, type EligibilityInput, type FromCoinGeckoBody } from '@finscope/contracts';
import type { z } from 'zod';

// The refresh token lives in an HttpOnly cookie on the API (this console is served by the API itself, /console/), out
// of reach of page scripts. The access token stays in memory; sessionStorage only remembers that a session exists, so
// a reload knows to renew it from the cookie.
const KEY = 'finscope.console.session';
let accessToken: string | null = null;

function hasSession(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function keep(session: { accessToken: string } | null) {
  accessToken = session?.accessToken ?? null;
  try {
    if (session) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch {
    /* private mode: the session lasts until the tab closes */
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(code);
  }
}

export const signedIn = () => accessToken !== null || hasSession();
export async function signOut(): Promise<void> {
  keep(null);
  // the server revokes the session and clears the cookie; best effort
  await send('POST', '/auth/logout', {}, false).catch(() => undefined);
}

/** Where the API is: the console lives at <API>/console/, so whatever precedes it ("" or e.g. "/api" behind a proxy). */
const API_BASE = typeof location === 'undefined' ? '' : location.pathname.replace(/\/console(\/.*)?$/, '');

async function send(method: string, path: string, body?: unknown, authed = true): Promise<Response> {
  const cookie = path.startsWith('/auth/');
  return fetch(API_BASE + path, {
    method,
    credentials: 'same-origin',
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { 'x-session-transport': 'cookie' } : {}),
      ...(authed && accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    if (!hasSession() && !accessToken) return false;
    const res = await send('POST', '/auth/refresh', {}, false);
    if (!res.ok) {
      keep(null);
      return false;
    }
    keep(TokenPair.parse(await res.json()));
    return true;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function request<S extends z.ZodType>(method: string, path: string, schema: S, body?: unknown): Promise<z.infer<S>> {
  if (!accessToken) await refresh();
  let res = await send(method, path, body);
  if (res.status === 401 && (await refresh())) res = await send(method, path, body);
  if (!res.ok) {
    const error = (await res.json().catch(() => ({ code: `http_${res.status}` }))) as { code: string; details?: unknown };
    throw new ApiError(res.status, error.code, error.details);
  }
  return schema.parse(await res.json());
}

export async function signInDev(email: string, secret: string): Promise<void> {
  const res = await send('POST', '/auth/dev', { email, secret }, false);
  if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { code?: string }).code ?? `http_${res.status}`);
  keep(SessionResponse.parse(await res.json()));
}

export async function signInAdmin(password: string): Promise<void> {
  const res = await send('POST', '/auth/admin', { password }, false);
  if (!res.ok) {
    const code = ((await res.json().catch(() => ({}))) as { code?: string }).code;
    throw new ApiError(res.status, code ?? `http_${res.status}`);
  }
  keep(SessionResponse.parse(await res.json()));
}

export async function signInGoogle(idToken: string): Promise<void> {
  const res = await send('POST', '/auth/google', { idToken }, false);
  if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { code?: string }).code ?? `http_${res.status}`);
  keep(SessionResponse.parse(await res.json()));
}

export const listCampaigns = () => request('GET', '/admin/campaigns', AdminCampaignList);
export const getCampaign = (id: number) => request('GET', `/admin/campaigns/${id}`, AdminCampaign);
export const saveCampaign = (id: number, input: CampaignInput) => request('PUT', `/admin/campaigns/${id}`, AdminCampaign, input);
export const setEligibility = (id: number, input: EligibilityInput) => request('PUT', `/admin/campaigns/${id}/eligibility`, AdminCampaign, input);
export const publishCampaign = (id: number) => request('POST', `/admin/campaigns/${id}/publish`, AdminCampaign);
export const closeCampaign = (id: number) => request('POST', `/admin/campaigns/${id}/close`, AdminCampaign);
export const campaignFromCoinGecko = (body: FromCoinGeckoBody) => request('POST', '/admin/campaigns/from-coingecko', AdminCampaign, body);
export const topHolders = (mint: string) => request('GET', `/admin/market/holders/${mint}`, HolderList);
export const previewFromCoinGecko = (body: FromCoinGeckoBody) => request('POST', '/admin/campaigns/from-coingecko/preview', CampaignInput, body);
/** A CoinGecko coin id or a Solana mint: market card, health checks and top holders. */
export const analyzeToken = (query: string) => request('GET', `/admin/market/analysis/${encodeURIComponent(query)}`, TokenAnalysis);
/** A Solana wallet through CoinGecko: holdings, PnL, trades, profile and the live campaigns it could join. */
export const analyzeWallet = (address: string) => request('GET', `/admin/wallets/${encodeURIComponent(address)}/analysis`, WalletAnalysis);
/** Twenty wallets trading Solana's trending pools right now. */
export const activeWallets = () => request('GET', '/admin/market/active-wallets', ActiveWallets);
/** A full admin, or the jury's read-only account. */
export const whoami = () => request('GET', '/admin/whoami', AdminWhoami);

// payout: freeze the winners, fund the treasury, check the balance on chain
export const getPayout = (id: number) => request('GET', `/admin/campaigns/${id}/payout`, PayoutView);
export const getWinners = (id: number) => request('GET', `/admin/campaigns/${id}/winners`, WinnersResponse);
export const preparePayout = (id: number) => request('POST', `/admin/campaigns/${id}/payout/prepare`, PayoutView);
export const checkFunding = (id: number) => request('POST', `/admin/campaigns/${id}/payout/fund-check`, PayoutView);

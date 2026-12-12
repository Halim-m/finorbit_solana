import {
  ActiveWallets, AdminCampaign, AdminCampaignList, AdminSupportList, AdminTask, AdminTaskList, AdminWhoami, AnalyticsCatalog, AnalyticsOverview,
  AudiencePreview, BoardList, BoardView, CampaignInput, DataPage, ExplainResult, HolderList, JobList, JobRun, PayoutView, PeopleGroupResult,
  PeopleQueryResult, PersonActivity, PersonDetail, RuleFormatResult, RuleNlResult, RuleParseResult, Segment, SegmentList, SessionResponse,
  SupportItem, TaskCheckSummary, TaskPayoutList, TokenAnalysis, TokenPair, TrackResult, WalletAnalysis, WinnersResponse,
  type AudiencePreviewBody, type BoardInput, type EligibilityInput, type FromCoinGeckoBody, type PeopleGroupBody, type PeopleQueryBody,
  type RuleGroup, type SegmentInput, type SupportReplyBody, type TaskInput, type TokenPatch, type TrackBody,
} from '@finscope/contracts';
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

/** A call whose answer has no schema in the contracts (the older reporting endpoints) or no body (204). */
async function requestRaw<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!accessToken) await refresh();
  let res = await send(method, path, body);
  if (res.status === 401 && (await refresh())) res = await send(method, path, body);
  if (!res.ok) {
    const error = (await res.json().catch(() => ({ code: `http_${res.status}` }))) as { code: string; details?: unknown };
    throw new ApiError(res.status, error.code, error.details);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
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

export const disqualify = (id: number, userId: number, reason: string) => request('POST', `/admin/campaigns/${id}/disqualify`, WinnersResponse, { userId, reason });

// ---------- analytics (docs/analytics.md): the jury may call every read below; the writes are admin only ----------

type In<T extends z.ZodType> = z.input<T>;
const q = (params: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : '';
};

export const getCatalog = () => request('GET', '/admin/analytics/catalog', AnalyticsCatalog);
export const parseRuleText = (text: string) => request('POST', '/admin/analytics/rule/parse', RuleParseResult, { text });
export const formatRule = (rule: RuleGroup) => request('POST', '/admin/analytics/rule/format', RuleFormatResult, { rule });
export const ruleFromEnglish = (text: string) => request('POST', '/admin/analytics/rule/nl', RuleNlResult, { text });

export const queryPeople = (body: In<typeof PeopleQueryBody>) => request('POST', '/admin/analytics/people/query', PeopleQueryResult, body);
export const groupPeople = (body: In<typeof PeopleGroupBody>) => request('POST', '/admin/analytics/people/group', PeopleGroupResult, body);
export const getPerson = (id: number) => request('GET', `/admin/analytics/people/${id}`, PersonDetail);
export const getPersonActivity = (id: number, page: number, type?: 'swap' | 'transfer') =>
  request('GET', `/admin/analytics/people/${id}/activity${q({ page, type })}`, PersonActivity);
export const explainPerson = (id: number, rule: RuleGroup) => request('POST', `/admin/analytics/people/${id}/explain`, ExplainResult, { rule });
export const trackPeople = (body: In<typeof TrackBody>) => request('POST', '/admin/analytics/people/track', TrackResult, body);

export const listSegments = () => request('GET', '/admin/analytics/segments', SegmentList);
export const saveSegment = (id: number, input: SegmentInput) => request('PUT', `/admin/analytics/segments/${id}`, Segment, input);
/** Not in the contracts yet (assumed REST twin of the PUT). */
export const deleteSegment = (id: number) => requestRaw<void>('DELETE', `/admin/analytics/segments/${id}`);

/** id 0: tiers of a campaign that is not saved yet. */
export const previewAudience = (id: number, body: In<typeof AudiencePreviewBody>) => request('POST', `/admin/campaigns/${id}/audience/preview`, AudiencePreview, body);

export const getOverview = () => request('GET', '/admin/analytics/overview', AnalyticsOverview);
export const listJobs = () => request('GET', '/admin/analytics/jobs', JobList);
export const runJob = (key: string) => request('POST', `/admin/analytics/jobs/${encodeURIComponent(key)}/run`, JobRun);
export const browseData = (name: string, page: number, search: string) => request('GET', `/admin/analytics/data/${name}${q({ page, q: search })}`, DataPage);
/** The answer is not read (the contract says DataPage; the page refetches what it shows). */
export const patchToken = (mint: string, body: In<typeof TokenPatch>) => requestRaw<unknown>('PATCH', `/admin/analytics/tokens/${encodeURIComponent(mint)}`, body);

// ---------- product reports (apps/api insights: no contract schema, shapes as the SQL returns them) ----------

export interface PlatformStats {
  totals: { users: number; onboarded: number; new_7d: number; with_wallet: number; wallets: number; participations: number; wins: number; finished: number };
  funnel: { step: string; count: number }[];
  signups: { day: string; count: number }[];
  campaigns: Record<string, number>;
  recent: { id: number; email: string | null; createdAt: string; onboarded: boolean; wallets: number }[];
  topEarners: { address: string; earned: string }[];
  totalOwed: string;
}
export interface CampaignTracking {
  campaign: { id: number; title: { tr?: string; en?: string } | string; status: string; isOnboarding: boolean; opensAt: string | null; closesAt: string | null };
  eligibleWallets: number;
  tiers: { name: string; maxWinners: number; filled: number; eligible: number }[];
  funnel: { joined: number; started: number; finished: number; won: number; missed: number; disqualified: number; flagged: number; wrong_answers: number };
  wrongAnswers: { wrong: number; count: number }[];
  finishTimeline: { minute: number; count: number }[];
  participants: { userId: number; email?: string | null; tier: string | null; outcome: string | null; slotNo: number | null; wrong: number; completedAt: string | null; flags: string[] | null; address: string | null }[];
}
export interface AppUser { id: number; status: string; created_at: string; onboarded_at: string | null; email: string | null; providers: string | null; wallets: number; participations: number; wins: number }

export const getPlatformStats = () => requestRaw<PlatformStats>('GET', '/admin/stats');
export const getTracking = (id: number) => requestRaw<CampaignTracking>('GET', `/admin/campaigns/${id}/tracking`);
export const listAppUsers = (search: string, page: number) => requestRaw<{ total: number; page: number; size: number; users: AppUser[] }>('GET', `/admin/users${q({ q: search, page })}`);
export const setUserStatus = (id: number, status: 'active' | 'banned') => requestRaw<{ ok: boolean }>('POST', `/admin/users/${id}/status`, { status });

export const listBoards = () => request('GET', '/admin/leaderboards', BoardList);
export const saveBoard = (id: number, input: In<typeof BoardInput>) => request('PUT', `/admin/leaderboards/${id}`, BoardView, input);
export const deleteBoard = (id: number) => requestRaw<void>('DELETE', `/admin/leaderboards/${id}`);

export const listTasks = (campaignId: number) => request('GET', `/admin/campaigns/${campaignId}/tasks`, AdminTaskList);
export const saveTask = (campaignId: number, taskId: number, input: In<typeof TaskInput>) => request('PUT', `/admin/campaigns/${campaignId}/tasks/${taskId}`, AdminTask, input);
export const deleteTask = (campaignId: number, taskId: number) => requestRaw<void>('DELETE', `/admin/campaigns/${campaignId}/tasks/${taskId}`);
export const checkTasks = () => request('POST', '/admin/tasks/check', TaskCheckSummary);
export const listTaskPayouts = () => request('GET', '/admin/tasks/payouts', TaskPayoutList);
export const markTaskPaid = (taskId: number, userId: number, txHash: string) => requestRaw<void>('POST', `/admin/tasks/${taskId}/paid/${userId}`, { txHash });

export const listSupport = (status: string) => request('GET', `/admin/support${q({ status })}`, AdminSupportList);
export const replySupport = (id: number, body: SupportReplyBody) => request('POST', `/admin/support/${id}`, SupportItem, body);

import type { View } from './hooks';

// The view in the URL hash, so the browser's back button and reloads work: "#/people", "#/person/12", "#/campaign/5".
// A rule or a draft travels in memory only; after a reload People restores its own rule from the session.

export function toHash(v: View): string {
  switch (v.kind) {
    case 'person': return `#/person/${v.id}`;
    case 'edit': return v.id ? `#/campaign/${v.id}` : '#/campaign/new';
    case 'preview': return '#/campaign/preview';
    case 'payout': return `#/payout/${v.id}`;
    case 'tracking': return v.id ? `#/tracking/${v.id}` : '#/tracking';
    case 'data': return v.tab ? `#/data/${v.tab}` : '#/data';
    case 'list': return '#/campaigns';
    case 'analysis': return '#/token-analysis';
    case 'wallets': return '#/wallet-analysis';
    default: return `#/${v.kind}`;
  }
}

const SIMPLE: Record<string, View> = {
  overview: { kind: 'overview' }, people: { kind: 'people' }, segments: { kind: 'segments' }, campaigns: { kind: 'list' },
  'token-analysis': { kind: 'analysis' }, 'wallet-analysis': { kind: 'wallets' }, tracking: { kind: 'tracking' }, boards: { kind: 'boards' },
  tasks: { kind: 'tasks' }, users: { kind: 'users' }, support: { kind: 'support' }, data: { kind: 'data' }, system: { kind: 'system' },
};

/** The view a hash names; anything unknown (or a view that needs memory, like a preview) opens the overview. */
export function fromHash(hash: string): View {
  const [, page = '', arg = ''] = hash.replace(/^#/, '').split('/');
  const id = Number(arg);
  const n = Number.isInteger(id) && id > 0 ? id : null;
  if (page === 'person' && n) return { kind: 'person', id: n };
  if (page === 'campaign' && n) return { kind: 'edit', id: n };
  if (page === 'campaign' && arg === 'new') return { kind: 'edit', id: 0 };
  if (page === 'payout' && n) return { kind: 'payout', id: n, title: `Campaign #${n}` };
  if (page === 'tracking' && n) return { kind: 'tracking', id: n };
  if (page === 'data' && arg) return { kind: 'data', tab: arg };
  return SIMPLE[page] ?? { kind: 'overview' };
}

/** The navigation entry a view belongs to (a person is under People, a campaign under Campaigns). */
export function section(v: View): string {
  switch (v.kind) {
    case 'person': return 'people';
    case 'edit': case 'preview': case 'payout': return 'list';
    default: return v.kind;
  }
}

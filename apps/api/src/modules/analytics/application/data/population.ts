import { Inject, Injectable } from '@nestjs/common';
import { isSolanaAddress } from '@finscope/chain';
import type { z } from 'zod';
import type { TrackBody, TrackResult } from '@finscope/contracts';
import { MarketService, ONCHAIN_DATA, type OnchainData } from '../../../market/index.js';
import {
  MAJORS, label, personLikeHolders, personLikeTraders, roundRobin, type Candidate,
} from '../../domain/data/discovery.js';
import { ANALYTICS_STORE, type AnalyticsStore } from '../../ports/data/analytics-store.js';
import { LIVE_CAMPAIGNS, type LiveCampaignsSource } from '../../ports/data/sources.js';
import { errorText } from './job-runner.js';
import { shortAddress } from './each.js';

const PER_TOKEN = 15;
const HOLDERS_ASKED = 40;
const TRADERS_ASKED = 50;
/** checking wallets for bot-like trading costs a call each: active traders are a part of a top-up, never all of it */
const MAX_ACTIVE = 40;

interface Focus {
  symbol: string;
  mint: string;
}

/** Who the tracked population is made of, and how it grows (the `discover` job and the console's "track"). */
@Injectable()
export class Population {
  constructor(
    private readonly market: MarketService,
    @Inject(ONCHAIN_DATA) private readonly onchain: OnchainData,
    @Inject(LIVE_CAMPAIGNS) private readonly campaigns: LiveCampaignsSource,
    @Inject(ANALYTICS_STORE) private readonly store: AnalyticsStore,
  ) {}

  /** The live campaigns' tokens first, then the majors. */
  async focusTokens(): Promise<Focus[]> {
    const majors = new Set(MAJORS.map((m) => m.mint));
    const live = [...new Set((await this.campaigns.live().catch(() => [])).map((c) => c.mint).filter((m): m is string => !!m && !majors.has(m)))];
    return [...(await this.named(live)), ...MAJORS];
  }

  private async named(mints: string[]): Promise<Focus[]> {
    if (!mints.length) return [];
    const symbols = new Map((await this.onchain.tokensMulti(mints).catch(() => [])).map((t) => [t.mint, t.symbol]));
    return mints.map((mint) => ({ mint, symbol: symbols.get(mint) || shortAddress(mint) }));
  }

  async activeTraders(limit: number): Promise<Candidate[]> {
    const wallets = await this.market.activeTraders(limit, { maxChecks: limit * 2 });
    return wallets.map((w) => ({ address: w.address, source: 'active_trader', label: label(w.symbol, 'active_trader') }));
  }

  async topHolders(token: Focus, limit: number): Promise<Candidate[]> {
    return personLikeHolders(await this.onchain.topHolders(token.mint, HOLDERS_ASKED))
      .slice(0, limit)
      .map((h) => ({ address: h.address, source: 'top_holder', label: label(token.symbol, 'top_holder') }));
  }

  async topTraders(token: Focus, limit: number): Promise<Candidate[]> {
    return personLikeTraders(await this.onchain.topTraders(token.mint, TRADERS_ASKED))
      .slice(0, limit)
      .map((t) => ({ address: t.address, source: 'top_trader', label: label(token.symbol, 'top_trader') }));
  }

  /** Up to `need` new people from every source in turn; a source that fails is logged and left out. */
  async discover(need: number, log: (line: string) => void): Promise<Candidate[]> {
    const safe = async (what: string, find: () => Promise<Candidate[]>) => {
      try {
        return await find();
      } catch (e) {
        log(`${what}: ${errorText(e)}`);
        return [];
      }
    };
    const lists: Candidate[][] = [await safe('active traders', () => this.activeTraders(Math.min(MAX_ACTIVE, Math.ceil(need / 2))))];
    for (const token of await this.focusTokens()) {
      lists.push(await safe(`${token.symbol} top traders`, () => this.topTraders(token, PER_TOKEN)));
      lists.push(await safe(`${token.symbol} top holders`, () => this.topHolders(token, PER_TOKEN)));
    }
    const known = await this.store.knownAddresses([...new Set(lists.flat().map((c) => c.address))]);
    return roundRobin(lists, need, known);
  }

  /** The console's "track": addresses by hand, or wallets from one of CoinGecko's sources. */
  async track(body: z.infer<typeof TrackBody>): Promise<z.infer<typeof TrackResult>> {
    let candidates: Candidate[];
    let invalid = 0;
    if ('addresses' in body) {
      const valid = [...new Set(body.addresses.map((a) => a.trim()))].filter((a) => isSolanaAddress(a));
      invalid = body.addresses.length - valid.length;
      candidates = valid.map((address) => ({ address, source: 'manual', label: body.label?.trim() || 'Added by hand' }));
    } else {
      const tokens = body.mint ? await this.named([body.mint]) : await this.focusTokens();
      const lists: Candidate[][] = [];
      if (body.source === 'active_traders') lists.push(await this.activeTraders(body.limit));
      for (const token of body.source === 'active_traders' ? [] : tokens) {
        lists.push(body.source === 'top_holders' ? await this.topHolders(token, body.limit) : await this.topTraders(token, body.limit));
      }
      candidates = roundRobin(lists, body.limit);
    }
    const known = await this.store.knownAddresses(candidates.map((c) => c.address));
    const added = await this.store.addTracked(candidates.filter((c) => !known.has(c.address)));
    return { added, skipped: invalid + candidates.length - added };
  }
}

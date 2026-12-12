import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { AnalyticsOverview, DataPage, PersonActivity, PersonDetail, TokenPatch, TrackBody, TrackResult } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { DomainError } from '../../../../shared/kernel/domain-error.js';
import { isTokenCategory } from '../../domain/categories.js';
import { swapSummary, transferSummary } from '../../domain/data/activity.js';
import { SCORE_INFO } from '../../domain/data/scores.js';
import { ANALYTICS_READER, DATA_TABLES, type AnalyticsReader, type DataTable } from '../../ports/data/analytics-reader.js';
import { LIVE_CAMPAIGNS, type LiveCampaignsSource } from '../../ports/data/sources.js';
import { Population } from './population.js';

/** The console's analytics reads (overview, data browser, people) and its few writes (token edit, track). */
@Injectable()
export class AnalyticsConsole {
  constructor(
    @Inject(ANALYTICS_READER) private readonly reader: AnalyticsReader,
    @Inject(LIVE_CAMPAIGNS) private readonly campaigns: LiveCampaignsSource,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly population: Population,
  ) {}

  async overview(): Promise<AnalyticsOverview> {
    const [overview, live] = await Promise.all([this.reader.overview(this.clock.now()), this.campaigns.live().catch(() => [])]);
    return { ...overview, counts: { ...overview.counts, campaigns: live.length } };
  }

  data(name: string, page: number, q: string | undefined): Promise<DataPage> {
    if (!(DATA_TABLES as readonly string[]).includes(name)) throw new DomainError('not_found', 'table_not_found');
    return this.reader.dataPage(name as DataTable, page, q?.trim() || null);
  }

  /** A hand correction wins over CoinGecko from then on (its source becomes 'manual'). */
  async patchToken(mint: string, body: z.infer<typeof TokenPatch>): Promise<DataPage> {
    const patch: { category?: string | null; isSpam?: boolean } = {};
    if (body.category !== undefined) {
      if (body.category !== null && !isTokenCategory(body.category)) throw new DomainError('invalid', 'invalid_category');
      patch.category = body.category;
    }
    if (body.isSpam !== undefined && body.isSpam !== null) patch.isSpam = body.isSpam;
    if (!(await this.reader.patchToken(mint, patch))) throw new DomainError('not_found', 'token_not_found');
    return this.reader.tokenPage(mint);
  }

  async person(id: number): Promise<PersonDetail> {
    const detail = await this.reader.personDetail(id, this.clock.now());
    if (!detail) throw new DomainError('not_found', 'person_not_found');
    const scores = SCORE_INFO.map((s) => ({ key: s.key, label: s.label, desc: s.desc, value: Number(detail.metrics[s.key] ?? 0) || 0 }));
    return { ...detail, scores };
  }

  async activity(id: number, page: number, type: 'swap' | 'transfer' | null): Promise<PersonActivity> {
    if (!(await this.reader.person(id))) throw new DomainError('not_found', 'person_not_found');
    const { total, rows } = await this.reader.activity(id, page, type);
    return {
      total,
      rows: rows.map((r) => ({
        type: r.type,
        at: r.at.toISOString(),
        wallet: r.wallet,
        txHash: r.txHash,
        summary: r.type === 'swap'
          ? swapSummary({ fromAmount: r.fromAmount ?? '0', toAmount: r.toAmount ?? '0', fromMint: r.fromMint ?? '', toMint: r.toMint ?? '', fromSymbol: r.fromSymbol, toSymbol: r.toSymbol })
          : transferSummary({ direction: r.direction ?? 'in', amount: r.amount ?? '0', mint: r.mint ?? '', symbol: r.symbol, counterparty: r.counterparty }),
        valueUsd: r.valueUsd,
        protocol: r.protocol,
      })),
    };
  }

  track(body: z.infer<typeof TrackBody>): Promise<z.infer<typeof TrackResult>> {
    return this.population.track(body);
  }
}

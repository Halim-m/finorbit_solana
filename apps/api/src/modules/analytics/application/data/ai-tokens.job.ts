import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { DomainError } from '../../../../shared/kernel/domain-error.js';
import { ONCHAIN_DATA, type OnchainData } from '../../../market/index.js';
import { TOKEN_CATEGORIES, isTokenCategory } from '../../domain/categories.js';
import { ANALYTICS_STORE, type AnalyticsStore } from '../../ports/data/analytics-store.js';
import { CHAT_MODEL, type ChatModel } from '../../ports/chat-model.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';
import { errorText } from './job-runner.js';

const LIMIT = 200;
const BATCH = 20;

const MEANING: Record<string, string> = {
  stablecoin: 'pegged to a fiat currency (USD, EUR)',
  lst: 'a liquid staking receipt (mSOL, jitoSOL, other staked SOL)',
  meme: 'meme coins: community, joke, animal, celebrity or pump.fun tokens',
  ai: 'AI agents, AI platforms and AI-themed tokens',
  gaming: 'games, GameFi and metaverse tokens',
  rwa: 'tokenized real-world assets (stocks, gold, treasuries, real estate)',
  depin: 'decentralized physical infrastructure (wireless, compute, sensors, hardware networks)',
  nft: 'NFT marketplaces, collections and NFT-related tokens',
  defi: 'DEXes, lending, perpetuals, yield and other DeFi protocol tokens',
  infrastructure: 'oracles, bridges, wallets, developer, data and privacy infrastructure',
  l1: 'the native coin of a layer-1 blockchain (or a wrapped one)',
};

export const AI_SYSTEM_PROMPT = [
  'You label Solana tokens for a marketing analytics tool.',
  'For each token pick exactly one category key from this list, or null when none fits or you are not sure:',
  ...TOKEN_CATEGORIES.map((c) => `- ${c.key}: ${MEANING[c.key] ?? c.label}`),
  'Judge from the name, symbol and description only. Never invent a key that is not in the list.',
  'Answer with one JSON object: {"labels":[{"mint":"<mint as given>","category":"<key>" or null}]}, one entry per token.',
].join('\n');

/** Tokens CoinGecko leaves without a category (and not spam): DeepSeek picks one of our keys, or none. */
@Injectable()
export class AiTokensJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'ai-tokens';
  readonly title = 'Label tokens with AI';
  readonly about = 'Tokens CoinGecko leaves uncategorised (spam left out) get one of our categories from DeepSeek, by name, symbol and CoinGecko description (marked "ai"). Skipped when DEEPSEEK_API_KEY is not set.';

  constructor(
    private readonly registry: JobRegistry,
    @Inject(ANALYTICS_STORE) private readonly store: AnalyticsStore,
    @Inject(ONCHAIN_DATA) private readonly onchain: OnchainData,
    @Inject(CHAT_MODEL) private readonly chat: ChatModel,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const tokens = await this.store.tokensForAi(LIMIT);
    const stats = { asked: 0, labelled: 0, none: 0, failedBatches: 0 };
    ctx.stats['ai'] = stats;
    if (!tokens.length) {
      ctx.log('no uncategorised tokens to label');
      return;
    }
    for (let i = 0; i < tokens.length && !ctx.cancelled; i += BATCH) {
      const batch = tokens.slice(i, i + BATCH);
      const input = await Promise.all(batch.map(async (t) => {
        const info = await this.onchain.tokenInfo(t.mint).catch(() => null);
        const coin = t.coinId ? await this.onchain.coin(t.coinId).catch(() => null) : null;
        const description = (coin?.description.en || info?.description || '').replace(/\s+/g, ' ').trim().slice(0, 400);
        return { mint: t.mint, symbol: t.symbol, name: t.name, description };
      }));
      let answer: unknown;
      try {
        answer = await this.chat.json(AI_SYSTEM_PROMPT, JSON.stringify({ tokens: input }), { timeoutMs: 45_000, retries: 1 });
      } catch (e) {
        if (e instanceof DomainError && e.code === 'ai_unavailable') {
          ctx.stats['skipped'] = 'ai_unavailable';
          ctx.log(i === 0 ? 'DeepSeek is not configured (DEEPSEEK_API_KEY) or not answering: AI labels skipped' : 'DeepSeek stopped answering: the rest waits for the next run');
          return;
        }
        stats.failedBatches += 1;
        ctx.log(`batch failed: ${errorText(e)}`);
        continue;
      }
      const asked = new Set(batch.map((t) => t.mint));
      const labels = Array.isArray((answer as { labels?: unknown })?.labels) ? (answer as { labels: unknown[] }).labels : [];
      const rows = new Map<string, string | null>();
      for (const item of labels) {
        const { mint, category } = (item ?? {}) as { mint?: unknown; category?: unknown };
        if (typeof mint !== 'string' || !asked.has(mint) || rows.has(mint)) continue;
        rows.set(mint, isTokenCategory(category) ? category : null);
      }
      await this.store.setAiCategories([...rows].map(([mint, category]) => ({ mint, category })));
      stats.asked += batch.length;
      stats.labelled += [...rows.values()].filter(Boolean).length;
      stats.none += [...rows.values()].filter((c) => !c).length;
    }
    ctx.log(`${stats.asked} tokens asked: ${stats.labelled} labelled, ${stats.none} fit none of our categories`);
  }
}

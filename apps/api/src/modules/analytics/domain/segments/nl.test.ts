import { describe, expect, it } from 'vitest';
import { BY_KEY, CATEGORY_KEYS, KINDS, METRICS, OPS, SIZE_BANDS, SOURCES, TX_TYPES } from './catalog.js';
import { closeMatches } from './close-matches.js';
import { type ChatJson, systemPrompt, translate } from './nl.js';
import { RuleError } from './rule.js';

/** The model's text must survive our own parser and vocabulary. */
const VOCABULARY = {
  category: CATEGORY_KEYS,
  txtype: TX_TYPES,
  protocol: ['raydium', 'orca', 'meteora-dlmm', 'pumpswap'],
  size_band: SIZE_BANDS,
  top_category: CATEGORY_KEYS,
  top_protocol: ['raydium', 'orca', 'meteora-dlmm', 'pumpswap'],
  kind: KINDS,
  source: SOURCES,
};
const TODAY = '2026-12-12';

class FakeLLM implements ChatJson {
  readonly calls: { system: string; user: string; options: unknown }[] = [];
  private readonly answers: unknown[];

  constructor(...answers: unknown[]) {
    this.answers = answers;
  }

  async json(system: string, user: string, options?: unknown) {
    this.calls.push({ system, user, options });
    return this.answers.shift();
  }
}

describe('plain English -> rule', () => {
  it('turns a valid query into an editable rule, with the model told about time and tries', async () => {
    const llm = new FakeLLM({
      query: 'volume_usd_365d>10k and category[meme].distinct_tokens_bought >= 5',
      assumptions: ['volume means the last 365 days'],
    });
    const t = await translate(llm, '  10k volume last year, 5 different meme coins  ', VOCABULARY, { today: TODAY });
    expect(t.text).toBe('volume_usd_365d > 10000 AND category[meme].distinct_tokens_bought >= 5');
    expect(t.rule.rules.map((c) => ('metric' in c ? c.metric : null))).toEqual(['volume_usd_365d', 'category.distinct_tokens_bought']);
    expect(t.notes).toEqual(['Assumed: volume means the last 365 days']);
    expect(llm.calls[0]!.user).toBe('request: 10k volume last year, 5 different meme coins');
    expect(llm.calls[0]!.options).toMatchObject({ timeoutMs: 45_000, retries: 1 });
  });

  it('repairs near-miss names itself and says so', async () => {
    const llm = new FakeLLM({ query: 'category[Memes].bought_usd > 100 AND protocol[raydum].tx_count > 0 AND size_band = Whales AND tx_cnt > 3' });
    const t = await translate(llm, 'meme buyers on raydium', VOCABULARY, { today: TODAY });
    expect(t.text).toBe('category[meme].bought_usd > 100 AND protocol[raydium].tx_count > 0 AND size_band = whale AND tx_count > 3');
    expect(t.notes).toEqual([
      "Read category 'Memes' as 'meme'.",
      "Read DEX 'raydum' as 'raydium'.",
      "Read size_band 'Whales' as 'whale'.",
      "Read field 'tx_cnt' as 'tx_count'.",
    ]);
    expect(llm.calls).toHaveLength(1);
  });

  it('sends an invented value back once with the error', async () => {
    const llm = new FakeLLM(
      { query: 'category[yapay-zeka].bought_usd > 100 AND protocol[jupiter].tx_count > 0' },
      { query: 'category[ai].bought_usd > 100 AND protocol[orca].tx_count > 0', unsupported: ['Jupiter is an aggregator, not a DEX in the data'] },
    );
    const t = await translate(llm, 'ai buyers using jupiter', VOCABULARY, { today: TODAY });
    expect(t.text).toBe('category[ai].bought_usd > 100 AND protocol[orca].tx_count > 0');
    expect(t.notes).toEqual(['Left out: Jupiter is an aggregator, not a DEX in the data']);
    const repair = llm.calls[1]!.user;
    expect(repair).toContain("unknown category 'yapay-zeka'");
    expect(repair).toContain('Your previous query was rejected');
  });

  it('rejects an unknown metric twice, then reports', async () => {
    const llm = new FakeLLM({ query: 'followers > 10' }, { query: 'twitter_followers > 10' });
    await expect(translate(llm, 'people with many followers', VOCABULARY, { today: TODAY })).rejects.toThrow(/did not produce a valid rule/);
    expect(llm.calls).toHaveLength(2);
  });

  it('explains why nothing was expressible', async () => {
    const llm = new FakeLLM({ query: '', unsupported: ['there is no Twitter data'] });
    await expect(translate(llm, 'famous on twitter', VOCABULARY, { today: TODAY })).rejects.toThrow('there is no Twitter data');
  });

  it('never calls the model for an empty request', async () => {
    const llm = new FakeLLM();
    await expect(translate(llm, '   ', VOCABULARY, { today: TODAY })).rejects.toThrow(RuleError);
    expect(llm.calls).toEqual([]);
  });

  it('takes the time syntax, checked against each field', async () => {
    const llm = new FakeLLM({
      query: 'WITHIN 30d (category[ai].bought_usd > 100 AND txtype[swap].tx_count >= 5) AND FIRST category[meme].buy_count >= 1 WITHIN 14d',
    });
    const t = await translate(llm, 'x', VOCABULARY, { today: TODAY });
    expect(t.text).toBe('WITHIN 30d (category[ai].bought_usd > 100 AND txtype[swap].tx_count >= 5) AND FIRST category[meme].buy_count >= 1 WITHIN 14d');
    const repaired = new FakeLLM({ query: 'portfolio_usd >= 100 WITHIN 30d' }, { query: 'category[lst].held_usd >= 500 ASOF 2026-01-31' });
    expect((await translate(repaired, 'x', VOCABULARY, { today: TODAY })).text).toBe('category[lst].held_usd >= 500 ASOF 2026-01-31');
    expect(repaired.calls[1]!.user).toContain('takes no time window');
  });

  it('gives the model the mints of known tokens, so a token can be asked about by name', () => {
    const prompt = systemPrompt({ ...VOCABULARY, tokens: [{ symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' }] }, TODAY);
    expect(prompt).toContain('use its mint from this list');
    expect(prompt).toContain('  JUP, Jupiter: JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');
  });

  it('lists every field and value in the prompt, with the time marks, the DEXes and today', () => {
    const prompt = systemPrompt(VOCABULARY, TODAY);
    for (const m of METRICS) {
      const name = m.family ? `${m.family}[<${m.family}>].${m.column}` : m.key;
      expect(prompt).toContain(`- ${name} (`);
    }
    expect(prompt).toContain('raydium, orca, meteora-dlmm, pumpswap');
    expect(prompt).toContain('Today is 2026-12-12');
    expect(prompt).toMatch(/- category\[<category>\]\.buy_count \(count: whole number\): Buys — .*\[window, first\]/);
    expect(prompt).toMatch(/- portfolio_usd \(usd: .*\[asof\]/);
    expect(prompt).toContain('- <category>: stablecoin, lst, meme, ai,');
  });
});

describe('catalog', () => {
  it('has exactly the metrics of the design, each with an operator set and English text', () => {
    const scalars = METRICS.filter((m) => !m.family).map((m) => m.key);
    expect(scalars).toEqual([
      'portfolio_usd', 'buying_power_usd', 'dry_powder_usd', 'size_band', 'holdings_stablecoin_usd', 'holdings_staking_usd',
      'holdings_longtail_usd', 'holdings_idle_usd', 'distinct_tokens_held', 'total_volume_usd', 'volume_usd_365d', 'tx_count',
      'active_months', 'wallet_age_days', 'inactive_days', 'first_seen', 'last_seen', 'max_trades_per_day', 'realized_pnl_usd',
      'unrealized_pnl_usd', 'net_pnl_usd', 'tokens_traded', 'win_rate_pct', 'wallet_count', 'top_category', 'top_protocol', 'kind',
      'source', 'usd_coverage_pct', 'score_holder', 'score_trader', 'score_recency', 'score_defi_native', 'score_degen',
      'score_airdrop_farmer', 'score_low_value_activity', 'score_bot',
    ]);
    const families = (f: string) => METRICS.filter((m) => m.family === f).map((m) => m.column);
    expect(families('category')).toEqual([
      'distinct_tokens_bought', 'distinct_tokens_held', 'distinct_tokens_traded', 'bought_usd', 'sold_usd', 'net_invested_usd',
      'held_usd', 'buy_count', 'sell_count', 'inflow_usd', 'outflow_usd', 'transfer_count',
    ]);
    expect(families('token')).toEqual(['held_usd', 'bought_usd', 'sold_usd', 'buy_count', 'sell_count', 'realized_pnl_usd']);
    expect(families('txtype')).toEqual(['tx_count', 'volume_usd', 'tx_count_365d', 'volume_usd_365d']);
    expect(families('protocol')).toEqual(families('txtype'));
    for (const m of METRICS) {
      expect(OPS[m.type].length).toBeGreaterThan(0);
      expect(m.label).toMatch(/^[\x20-\x7E·−–→]+$/);
    }
    const flags = (key: string) => {
      const m = BY_KEY.get(key)!;
      return [m.windowed, m.firstable, m.asOf];
    };
    expect(flags('tx_count')).toEqual([true, true, false]);
    expect(flags('portfolio_usd')).toEqual([false, false, true]);
    expect(flags('category.held_usd')).toEqual([false, false, true]);
    expect(flags('token.buy_count')).toEqual([true, true, false]);
    expect(flags('token.realized_pnl_usd')).toEqual([false, false, false]);
    expect(flags('protocol.tx_count_365d')).toEqual([false, false, false]);
    expect(BY_KEY.get('size_band')!.values).toEqual(['shrimp', 'fish', 'dolphin', 'whale']);
    expect(BY_KEY.get('source')!.values).toEqual(['app', 'active_trader', 'top_holder', 'top_trader', 'manual']);
  });
});

describe('close matches (difflib.get_close_matches)', () => {
  it('suggests what Python suggests', () => {
    expect(closeMatches('raydum', ['raydium', 'orca', 'meteora-dlmm'], 3, 0.5)).toEqual(['raydium']);
    expect(closeMatches('ab', ['ba', 'ab ', 'b a', 'aab'], 3, 0.5)).toEqual(['ab ', 'aab', 'ba']);
    expect(closeMatches('stable', ['stablecoin', 'table', 'stables', 'sable'], 3, 0.5)).toEqual(['stables', 'table', 'sable']);
    expect(closeMatches('appel', ['ape', 'apple', 'peach', 'puppy'])).toEqual(['apple', 'ape']);
    expect(closeMatches('kraken', ['shrimp', 'fish', 'dolphin', 'whale'], 3, 0.5)).toEqual([]);
  });
});

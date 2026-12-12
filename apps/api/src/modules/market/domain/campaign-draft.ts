import type { CampaignInput } from '@finscope/contracts';
import { byLiquidity, type CoinInfo, type Holder, type OnchainToken, type OnchainTokenInfo, type Pool } from './market.js';

/**
 * A draft campaign built from CoinGecko data alone: intro text, a "Key facts" section and multiple-choice questions
 * whose answers are computed from the same data. Deterministic (no LLM, no clock beyond `now`, no randomness beyond a
 * seed taken from the mint), so the same data always gives the same quiz. Anything that can drift during a campaign
 * (pool depth, rank, holders) is asked as a range, and framed as "when this campaign was created", which the Key facts
 * section states, so an answer never turns false while the campaign runs.
 */
export interface DraftSource {
  mint: string;
  coin: CoinInfo | null;
  token: OnchainToken;
  info: OnchainTokenInfo | null;
  pools: Pool[];
  holders: Holder[];
  now: Date;
}

type L = { tr: string; en: string };
type Question = CampaignInput['questions'][number];

const l = (tr: string, en: string): L => ({ tr, en });
const same = (s: string): L => ({ tr: s, en: s });
const MAX_QUESTIONS = 8;
const SNAP = l('Bu kampanya hazırlanırken CoinGecko verilerine göre', 'Per CoinGecko data when this campaign was created');

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// categories that say where a coin is listed or traded, not what it is
const GENERIC_CATEGORY = /ecosystem|index|portfolio|made in|holdings|alleged|launchpad|^gmci|top 100|binance|coinbase|alpha|bridged|wrapped/i;
const CATEGORY_POOL = [
  'Decentralized Finance (DeFi)', 'Gaming (GameFi)', 'Artificial Intelligence (AI)', 'Real World Assets (RWA)',
  'Decentralized Exchange (DEX)', 'Stablecoins', 'Liquid Staking', 'NFT', 'Oracle', 'Payment Solutions', 'Layer 1 (L1)',
  'Privacy Coins', 'Meme', 'DePIN', 'Lending/Borrowing Protocols', 'Pump Fun', 'Governance',
];
const SOLANA_DEXES = ['Raydium', 'Orca', 'Meteora', 'PumpSwap', 'Lifinity', 'Phoenix', 'OpenBook', 'FluxBeam', 'Saber', 'Invariant'];
const CHAINS = ['Ethereum', 'BNB Chain', 'Base', 'Tron', 'Avalanche', 'Arbitrum'];
const TICKERS = ['SOL', 'JUP', 'WIF', 'BONK', 'RAY', 'PYTH', 'JTO', 'POPCAT', 'ORCA', 'MEW', 'PENGU', 'TRUMP'];

interface Bucket { label: L; test: (v: number) => boolean }
const RANK_BUCKETS: Bucket[] = [
  { label: l('İlk 10', 'Top 10'), test: (v) => v <= 10 },
  { label: same('11–50'), test: (v) => v > 10 && v <= 50 },
  { label: same('51–100'), test: (v) => v > 50 && v <= 100 },
  { label: same('101–250'), test: (v) => v > 100 && v <= 250 },
  { label: same('251–500'), test: (v) => v > 250 && v <= 500 },
  { label: same('501–1000'), test: (v) => v > 500 && v <= 1000 },
  { label: l('1000’in ötesi', 'Beyond 1000'), test: (v) => v > 1000 },
];
const SHARE_BUCKETS: Bucket[] = [
  { label: l('%10’dan az', 'Less than 10%'), test: (v) => v < 10 },
  { label: l('%10–25', '10–25%'), test: (v) => v >= 10 && v < 25 },
  { label: l('%25–50', '25–50%'), test: (v) => v >= 25 && v < 50 },
  { label: l('%50–75', '50–75%'), test: (v) => v >= 50 && v < 75 },
  { label: l('%75 veya fazlası', '75% or more'), test: (v) => v >= 75 },
];
const HOLDER_BUCKETS: Bucket[] = [
  { label: l('1.000’den az', 'Fewer than 1,000'), test: (v) => v < 1_000 },
  { label: same('1,000–10,000'), test: (v) => v >= 1_000 && v < 10_000 },
  { label: same('10,000–100,000'), test: (v) => v >= 10_000 && v < 100_000 },
  { label: same('100,000–1,000,000'), test: (v) => v >= 100_000 && v < 1_000_000 },
  { label: l('1.000.000’dan fazla', 'More than 1,000,000'), test: (v) => v >= 1_000_000 },
];
// Turkish number formatting uses dots for thousands
for (const b of HOLDER_BUCKETS) if (b.label.tr === b.label.en) b.label = { tr: b.label.en.replace(/,/g, '.'), en: b.label.en };

/** A small deterministic generator seeded by the mint (FNV-1a + mulberry32). */
function seeded(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
const overlaps = (a: string, b: string) => {
  const wa = new Set(words(a));
  return a.toLowerCase() === b.toLowerCase() || words(b).some((w) => wa.has(w));
};

/** `count` picks from `pool`, in a seeded order. */
function pick<T>(pool: T[], count: number, rand: () => number): T[] {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, count);
}

/** The answer among its distractors at a seeded position (the app shuffles per person anyway). */
function choice(prompt: L, answer: L, distractors: L[], rand: () => number): Question | null {
  const unique = distractors.filter((d, i) => d.en !== answer.en && d.tr !== answer.tr && distractors.findIndex((x) => x.en === d.en) === i);
  if (unique.length < 2) return null;
  const options = unique.slice(0, 3);
  const at = Math.floor(rand() * (options.length + 1));
  options.splice(at, 0, answer);
  return { prompt, options, correctIndex: at };
}

/** Ranges keep their natural order: the answer's range and its neighbours. */
function bucketQuestion(prompt: L, buckets: Bucket[], value: number): Question | null {
  const index = buckets.findIndex((b) => b.test(value));
  if (index < 0) return null;
  const size = Math.min(4, buckets.length);
  const start = Math.max(0, Math.min(index - 1, buckets.length - size));
  const window = buckets.slice(start, start + size);
  return { prompt, options: window.map((b) => b.label), correctIndex: index - start };
}

const monthLabel = (d: Date): L => l(`${MONTHS_TR[d.getUTCMonth()]} ${d.getUTCFullYear()}`, `${MONTHS_EN[d.getUTCMonth()]} ${d.getUTCFullYear()}`);
const dayLabel = (d: Date): L =>
  l(`${d.getUTCDate()} ${MONTHS_TR[d.getUTCMonth()]} ${d.getUTCFullYear()}`, `${d.getUTCDate()} ${MONTHS_EN[d.getUTCMonth()]} ${d.getUTCFullYear()}`);

/** Years (or, for something under a year old, months) around a date; never in the future. */
function whenQuestion(prompt: L, date: Date, now: Date): Question | null {
  const ageDays = (now.getTime() - date.getTime()) / 86_400_000;
  if (ageDays < 0) return null;
  if (ageDays >= 365) {
    const year = date.getUTCFullYear();
    const years = [year - 2, year - 1, year, year + 1, year - 3].filter((y) => y <= now.getUTCFullYear()).slice(0, 4).sort((a, b) => a - b);
    return { prompt, options: years.map((y) => same(String(y))), correctIndex: years.indexOf(year) };
  }
  const months = [0, 1, 2, 3].map((back) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1)));
  const later = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  // one month after the answer when it is already over, so the answer is not always the latest option
  if (later.getTime() <= now.getTime()) months.splice(3, 1, later);
  months.sort((a, b) => a.getTime() - b.getTime());
  return { prompt, options: months.map(monthLabel), correctIndex: months.findIndex((m) => m.getUTCFullYear() === date.getUTCFullYear() && m.getUTCMonth() === date.getUTCMonth()) };
}

export function formatUsd(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toPrecision(3)}`;
}

/** Plain text from CoinGecko's description (it may carry HTML links), cut at a sentence end. */
export function plainText(html: string, max: number): string {
  const text = html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, max - 1).trimEnd()}…`;
}

function primaryCategory(categories: string[]): string | null {
  return categories.find((c) => !GENERIC_CATEGORY.test(c)) ?? null;
}

function launchDate(source: DraftSource): { date: Date; fromPools: boolean } | null {
  if (source.coin?.genesisDate) {
    const d = new Date(`${source.coin.genesisDate}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) return { date: d, fromPools: false };
  }
  const created = source.pools.map((p) => (p.createdAt ? new Date(p.createdAt) : null)).filter((d): d is Date => d !== null && !Number.isNaN(d.getTime()));
  if (created.length === 0) return null;
  return { date: new Date(Math.min(...created.map((d) => d.getTime()))), fromPools: true };
}

function top10Share(source: DraftSource): number | null {
  if (source.info?.top10Pct != null) return source.info.top10Pct;
  const top = source.holders.slice(0, 10).map((h) => h.percentage);
  return top.length === 10 && top.every((p) => p !== null) ? top.reduce((a, b) => a! + b!, 0)! : null;
}

/** Native to Solana: a coin CoinGecko homes on Solana, or a token that only exists on Solana. */
function nativeToSolana(source: DraftSource): boolean {
  return source.coin ? source.coin.assetPlatformId === 'solana' : true;
}

export interface Draft {
  input: CampaignInput;
  /** The facts the questions were computed from, for the report and the tests. */
  facts: Record<string, string | number | null>;
}

export function buildCampaignDraft(source: DraftSource): Draft {
  const { coin, token, info, mint, now } = source;
  const rand = seeded(mint);
  const name = (coin?.name ?? token.name).trim().slice(0, 100);
  const symbol = (coin?.symbol ?? token.symbol).trim().toUpperCase().slice(0, 20);
  const categories = coin?.categories.length ? coin.categories : info?.categories ?? [];
  const category = primaryCategory(categories);
  const launch = launchDate(source);
  const pools = byLiquidity(source.pools);
  const deepest = pools[0] ?? null;
  const rank = coin?.marketCapRank ?? null;
  const top10 = top10Share(source);
  const holdersCount = info?.holdersCount ?? null;
  const native = nativeToSolana(source);
  const athDate = coin?.athDate ? new Date(coin.athDate) : null;
  const marketCap = coin?.marketCapUsd ?? token.marketCapUsd ?? null;
  const fdv = coin?.fdvUsd ?? token.fdvUsd ?? null;

  const questions: Question[] = [];
  const add = (q: Question | null) => {
    if (q && questions.length < MAX_QUESTIONS) questions.push(q);
  };

  if (category) {
    const taken = [...categories, category];
    const distractors = CATEGORY_POOL.filter((c) => !taken.some((t) => overlaps(t, c)));
    add(choice(
      l(`CoinGecko ${name} tokenını hangi kategoride listeliyor?`, `Which category does CoinGecko list ${name} under?`),
      same(category), pick(distractors, 3, rand).map(same), rand,
    ));
  }
  if (launch) {
    add(whenQuestion(
      launch.fromPools
        ? l(`CoinGecko’nun izlediği ${name} havuzlarından en eskisi ne zaman açıldı?`, `When was the oldest ${name} pool tracked by CoinGecko created?`)
        : l(`${name} ne zaman piyasaya çıktı?`, `When did ${name} launch?`),
      launch.date, now,
    ));
  }
  if (deepest) {
    const used = new Set(pools.map((p) => p.dex.toLowerCase()));
    const others = SOLANA_DEXES.filter((d) => !overlaps(d, deepest.dex));
    const preferred = [...others.filter((d) => !used.has(d.toLowerCase())), ...others.filter((d) => used.has(d.toLowerCase()))];
    add(choice(
      l(`${SNAP.tr}, ${name} için en derin likidite havuzu hangi DEX’teydi?`, `${SNAP.en}, which DEX had ${name}’s deepest liquidity pool?`),
      same(deepest.dex), [...pick(preferred.slice(0, 6), 3, rand)].map(same), rand,
    ));
  }
  if (rank !== null) {
    add(bucketQuestion(
      l(`${SNAP.tr}, ${name} piyasa değeri sıralamasında hangi aralıktaydı?`, `${SNAP.en}, which range was ${name}’s market cap rank in?`),
      RANK_BUCKETS, rank,
    ));
  }
  if (top10 !== null) {
    add(bucketQuestion(
      l(`${SNAP.tr}, en büyük 10 adres ${symbol} arzının ne kadarını tutuyordu?`, `${SNAP.en}, what share of ${symbol}’s supply did the 10 largest holders hold?`),
      SHARE_BUCKETS, top10,
    ));
  }
  if (holdersCount !== null) {
    add(bucketQuestion(
      l(`${SNAP.tr}, ${symbol} kaç adreste tutuluyordu?`, `${SNAP.en}, how many addresses held ${symbol}?`),
      HOLDER_BUCKETS, holdersCount,
    ));
  }
  if (native) {
    add(choice(
      l(`${name} hangi blokzincirin yerel tokenı?`, `Which blockchain is ${name} native to?`),
      same('Solana'), pick(CHAINS, 3, rand).map(same), rand,
    ));
  }
  if (athDate && !Number.isNaN(athDate.getTime())) {
    add(whenQuestion(
      l(`${SNAP.tr}, ${name} tüm zamanların en yüksek fiyatını ne zaman gördü?`, `${SNAP.en}, when did ${name} set its all-time high price?`),
      athDate, now,
    ));
  }
  add(choice(
    l(`${name} tokenının sembolü nedir?`, `What is ${name}’s ticker symbol?`),
    same(symbol), pick(TICKERS.filter((t) => t !== symbol), 3, rand).map(same), rand,
  ));

  // ----------------------------------------------------------- intro
  const about = plainText(coin?.description.en || info?.description || '', 1900)
    || `${name} (${symbol}) is a token on Solana.`;
  const aboutTr = plainText(coin?.description.tr || '', 1900) || about;
  const factsEn: string[] = [];
  const factsTr: string[] = [];
  const fact = (tr: string, en: string) => {
    factsTr.push(`• ${tr}`);
    factsEn.push(`• ${en}`);
  };
  fact(`Token: ${name} (${symbol}), Solana mint ${mint}`, `Token: ${name} (${symbol}), Solana mint ${mint}`);
  if (native) fact('Yerel blokzinciri: Solana', 'Native chain: Solana');
  if (category) fact(`CoinGecko kategorisi: ${category}`, `CoinGecko category: ${category}`);
  if (launch) {
    if (launch.fromPools) fact(`İzlenen en eski havuz: ${dayLabel(launch.date).tr}`, `Oldest tracked pool: ${dayLabel(launch.date).en}`);
    else fact(`Çıkış tarihi: ${dayLabel(launch.date).tr}`, `Launched: ${dayLabel(launch.date).en}`);
  }
  if (rank !== null) fact(`Piyasa değeri sırası: #${rank}`, `Market cap rank: #${rank}`);
  if (marketCap) fact(`Piyasa değeri: ${formatUsd(marketCap)}`, `Market cap: ${formatUsd(marketCap)}`);
  else if (fdv) fact(`Tam seyreltilmiş değer (FDV): ${formatUsd(fdv)}`, `Fully diluted valuation: ${formatUsd(fdv)}`);
  if (coin?.athUsd && athDate) fact(`Tüm zamanların en yükseği: ${formatUsd(coin.athUsd)} (${dayLabel(athDate).tr})`, `All-time high: ${formatUsd(coin.athUsd)} (${dayLabel(athDate).en})`);
  if (deepest) {
    const depth = deepest.liquidityUsd ? ` (${formatUsd(deepest.liquidityUsd)})` : '';
    fact(`En derin havuz: ${deepest.name}, ${deepest.dex}${depth}`, `Deepest pool: ${deepest.name} on ${deepest.dex}${depth}`);
  }
  if (holdersCount !== null) fact(`Tutan adres sayısı: ${holdersCount.toLocaleString('tr-TR')}`, `Holders: ${holdersCount.toLocaleString('en-US')}`);
  if (top10 !== null) fact(`En büyük 10 adresin payı: %${top10.toFixed(1)}`, `Top 10 holders hold ${top10.toFixed(1)}% of supply`);
  fact(`Kaynak: CoinGecko, ${dayLabel(now).tr}`, `Source: CoinGecko, ${dayLabel(now).en}`);

  const image = coin?.imageUrl ?? token.imageUrl ?? info?.imageUrl ?? null;
  const coverUrl = image && /^https:\/\//.test(image) ? image : undefined;
  const blurbEn = `${name} (${symbol}) on Solana: read the essentials, then answer ${questions.length} questions built from CoinGecko data.`;
  const blurbTr = `${name} (${symbol}), Solana: temel bilgileri oku, ardından CoinGecko verisinden hazırlanan ${questions.length} soruyu cevapla.`;

  const input: CampaignInput = {
    title: l(`${name} (${symbol}) bilgi yarışması`, `${name} (${symbol}) quiz`),
    blurb: l(blurbTr, blurbEn),
    sponsor: name.slice(0, 120),
    isOnboarding: false,
    penaltySeconds: 30,
    ...(coverUrl ? { coverUrl } : {}),
    tokenAddress: mint,
    // the project's quiz is for its holders: a starting point the admin edits before publishing
    eligibility: 'holding',
    tiers: [{ name: 'Holders', rewardPerUser: '5', maxWinners: 100, minHoldingUsd: '10' }],
    content: [
      { title: l(`${name} hakkında`, `About ${name}`), body: l(aboutTr, about), ...(coverUrl ? { imageUrl: coverUrl } : {}) },
      { title: l('Temel bilgiler', 'Key facts'), body: l(factsTr.join('\n'), factsEn.join('\n')) },
    ],
    questions,
  };
  return {
    input,
    facts: {
      name, symbol, category, launch: launch?.date.toISOString().slice(0, 10) ?? null, launchFromPools: launch?.fromPools ? 1 : 0,
      deepestDex: deepest?.dex ?? null, rank, top10, holdersCount, native: native ? 'solana' : null,
      athDate: coin?.athDate ?? null,
    },
  };
}

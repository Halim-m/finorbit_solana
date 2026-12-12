import type { HealthCheck, TokenHealth } from '@finscope/contracts';
import { formatUsd } from './campaign-draft.js';
import { byLiquidity, type CoinInfo, type OnchainToken, type OnchainTokenInfo, type Pool } from './market.js';

/**
 * A token's health card from CoinGecko onchain data alone: fixed rules, no LLM, the same data always gives the same
 * card. Each check is good, watch or risk; the overall risk counts them. It describes the market, it does not advise.
 */
export interface HealthSource {
  mint: string;
  coin: CoinInfo | null;
  token: OnchainToken;
  info: OnchainTokenInfo | null;
  pools: Pool[];
  now: Date;
}

type L = { tr: string; en: string };
const l = (tr: string, en: string): L => ({ tr, en });
const pct = (v: number, digits = 1): L => l(`%${v.toFixed(digits).replace('.', ',')}`, `${v.toFixed(digits)}%`);
const signed = (v: number): L => {
  const p = pct(Math.abs(v));
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  return l(`${sign}${p.tr}`, `${sign}${p.en}`);
};
const count = (n: number): L => l(Math.round(n).toLocaleString('tr-TR'), Math.round(n).toLocaleString('en-US'));
const day = (d: Date) => d.toISOString().slice(0, 10);
const DAY_MS = 86_400_000;

function check(id: HealthCheck['id'], level: HealthCheck['level'], title: L, detail: L): HealthCheck {
  return { id, level, title, detail };
}

function authorities(info: OnchainTokenInfo | null): HealthCheck | null {
  if (!info || (info.mintAuthority === null && info.freezeAuthority === null)) return null;
  const { mintAuthority: mint, freezeAuthority: freeze } = info;
  if (!mint && !freeze) {
    return check('authorities', 'good', l('Sözleşme yetkileri kapalı', 'Contract authorities revoked'),
      l('Kimse yeni token basamaz ya da sahiplerin cüzdanlarını donduramaz.', 'No one can mint more tokens or freeze holders’ accounts.'));
  }
  if (mint) {
    return check('authorities', 'risk', l('Basım yetkisi açık', 'Mint authority active'), freeze
      ? l('Arz istenildiği an artırılabilir ve sahiplerin hesapları dondurulabilir.', 'The supply can be increased at any time and holders’ accounts can be frozen.')
      : l('Arz istenildiği an artırılabilir: yeni token basılması fiyatı sulandırır.', 'The supply can be increased at any time: new tokens dilute every holder.'));
  }
  return check('authorities', 'watch', l('Dondurma yetkisi açık', 'Freeze authority active'),
    l('Arz sabit, ama çıkaran taraf sahiplerin token hesaplarını dondurabilir.', 'The supply is fixed, but the issuer can freeze holders’ token accounts.'));
}

function honeypot(info: OnchainTokenInfo | null): HealthCheck | null {
  if (!info || info.honeypot === null) return null;
  return info.honeypot
    ? check('honeypot', 'risk', l('Bal küpü (honeypot) şüphesi', 'Possible honeypot'),
      l('GeckoTerminal bu tokenı olası bal küpü olarak işaretliyor: alım çalışıp satış çalışmayabilir.', 'GeckoTerminal flags this token as a possible honeypot: buying may work while selling fails.'))
    : check('honeypot', 'good', l('Bal küpü işareti yok', 'Not a honeypot'),
      l('GeckoTerminal satışın engellendiğine dair bir işaret görmüyor.', 'GeckoTerminal sees no sign that selling is blocked.'));
}

function concentration(info: OnchainTokenInfo | null): HealthCheck | null {
  const top10 = info?.top10Pct;
  if (top10 == null) return null;
  const holders = info?.holdersCount;
  const share = pct(top10);
  const total = holders != null ? count(holders) : null;
  const detail = l(
    `En büyük 10 cüzdan arzın ${share.tr} kadarını tutuyor${total ? ` (toplam ${total.tr} sahip)` : ''}. Havuzlar ve borsalar da bunların arasında.`,
    `The 10 biggest wallets hold ${share.en} of the supply${total ? ` (${total.en} holders in all)` : ''}. Pools and exchanges count among them.`,
  );
  if (top10 <= 30) return check('concentration', 'good', l('Sahiplik dağınık', 'Holdings spread out'), detail);
  if (top10 <= 60) return check('concentration', 'watch', l('Sahiplik kısmen yoğun', 'Holdings fairly concentrated'), detail);
  return check('concentration', 'risk', l('Sahiplik çok yoğun', 'Holdings highly concentrated'), detail);
}

function developer(info: OnchainTokenInfo | null): HealthCheck | null {
  const held = info?.developerHoldingPct;
  if (held == null) return null;
  const detail = l(`Tokenı oluşturan cüzdan arzın ${pct(held).tr} kadarını tutuyor.`, `The wallet that deployed the token holds ${pct(held).en} of the supply.`);
  if (held > 20) return check('developer', 'risk', l('Kurucu cüzdanı çok tutuyor', 'Deployer holds a lot'), detail);
  if (held > 5) return check('developer', 'watch', l('Kurucu cüzdanı pay tutuyor', 'Deployer holds a stake'), detail);
  return check('developer', 'good', l('Kurucu cüzdanı az tutuyor', 'Deployer holds little'), detail);
}

function liquidity(token: OnchainToken, pools: Pool[]): HealthCheck | null {
  const sorted = byLiquidity(pools);
  const top = sorted[0];
  const total = token.liquidityUsd ?? (pools.length ? pools.reduce((s, p) => s + (p.liquidityUsd ?? 0), 0) : null);
  if (total == null) return null;
  const deepest = top?.liquidityUsd != null ? l(` (en derini ${top.dex}'da ${formatUsd(top.liquidityUsd)})`, ` (deepest: ${formatUsd(top.liquidityUsd)} on ${top.dex})`) : l('', '');
  const detail = l(`Solana havuzlarında ${formatUsd(total)} likidite${deepest.tr}.`, `${formatUsd(total)} of liquidity in Solana pools${deepest.en}.`);
  if (total >= 1_000_000) return check('liquidity', 'good', l('Derin likidite', 'Deep liquidity'), detail);
  if (total >= 100_000) return check('liquidity', 'watch', l('Orta likidite', 'Moderate liquidity'), detail);
  return check('liquidity', 'risk', l('Sığ likidite', 'Thin liquidity'), detail);
}

function age(pools: Pool[], now: Date): HealthCheck | null {
  const created = pools.map((p) => (p.createdAt ? new Date(p.createdAt) : null)).filter((d): d is Date => d !== null && !Number.isNaN(d.getTime()));
  if (created.length === 0) return null;
  const first = new Date(Math.min(...created.map((d) => d.getTime())));
  const days = Math.max(0, Math.floor((now.getTime() - first.getTime()) / DAY_MS));
  const detail = l(`İlk havuz ${day(first)} tarihinde açıldı (${count(days).tr} gün önce).`, `The first pool opened on ${day(first)} (${count(days).en} days ago).`);
  if (days >= 180) return check('age', 'good', l('Oturmuş piyasa', 'Established market'), detail);
  if (days >= 30) return check('age', 'watch', l('Genç piyasa', 'Young market'), detail);
  return check('age', 'risk', l('Yepyeni piyasa', 'Brand-new market'), detail);
}

function activity(pools: Pool[]): HealthCheck | null {
  const traded = byLiquidity(pools).slice(0, 5).map((p) => p.trades24h).filter((t): t is NonNullable<Pool['trades24h']> => t !== null);
  if (traded.length === 0) return null;
  const sum = traded.reduce((s, t) => ({ buys: s.buys + t.buys, sells: s.sells + t.sells, buyers: s.buyers + t.buyers, sellers: s.sellers + t.sellers }), { buys: 0, sells: 0, buyers: 0, sellers: 0 });
  const trades = sum.buys + sum.sells;
  const buyShare = trades ? (sum.buys / trades) * 100 : 0;
  const detail = l(
    `Son 24 saatte en derin havuzlarda ${count(sum.buys).tr} alım, ${count(sum.sells).tr} satış (alımların payı ${pct(buyShare, 0).tr}); ${count(sum.buyers).tr} alıcı, ${count(sum.sellers).tr} satıcı.`,
    `Last 24h in the deepest pools: ${count(sum.buys).en} buys and ${count(sum.sells).en} sells (${pct(buyShare, 0).en} buys) by ${count(sum.buyers).en} buyers and ${count(sum.sellers).en} sellers.`,
  );
  if (trades < 50) return check('activity', 'watch', l('Az işlem', 'Little trading'), detail);
  if (buyShare < 30) return check('activity', 'watch', l('Satış baskısı', 'Selling pressure'), detail);
  return check('activity', 'good', l('Canlı işlem', 'Active trading'), detail);
}

function turnover(coin: CoinInfo | null, token: OnchainToken): HealthCheck | null {
  const volume = coin?.volume24hUsd ?? token.volume24hUsd;
  const depth = token.liquidityUsd;
  if (volume == null || !depth) return null;
  const ratio = volume / depth;
  const times = l(ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(2).replace('.', ','), ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(2));
  const detail = l(`24 saatlik hacim (${formatUsd(volume)}) likiditenin ${times.tr} katı.`, `24h volume (${formatUsd(volume)}) is ${times.en}× the liquidity.`);
  if (ratio > 10) {
    return check('turnover', 'watch', l('Hacim likiditenin çok üstünde', 'Volume far above liquidity'),
      l(`${detail.tr} Bu kadar hızlı el değiştirme bot ya da yapay hacim işareti olabilir.`, `${detail.en} Churn this fast can mean bots or wash trading.`));
  }
  if (ratio < 0.01) return check('turnover', 'watch', l('Neredeyse işlem görmüyor', 'Barely traded'), detail);
  return check('turnover', 'good', l('Hacim likiditeyle uyumlu', 'Volume in line with liquidity'), detail);
}

function volatility(coin: CoinInfo | null, pools: Pool[]): HealthCheck | null {
  const day1 = coin?.change24hPct ?? byLiquidity(pools)[0]?.change24hPct ?? null;
  if (day1 == null) return null;
  const parts: [L, number | null][] = [[l('24 sa', '24h'), day1], [l('7 gün', '7d'), coin?.change7dPct ?? null], [l('30 gün', '30d'), coin?.change30dPct ?? null]];
  const shown = parts.filter((p): p is [L, number] => p[1] !== null);
  const detail = l(`Fiyat değişimi: ${shown.map(([k, v]) => `${k.tr} ${signed(v).tr}`).join(', ')}.`, `Price change: ${shown.map(([k, v]) => `${k.en} ${signed(v).en}`).join(', ')}.`);
  const swing = Math.abs(day1);
  if (swing >= 50) return check('volatility', 'risk', l('Aşırı fiyat oynaklığı', 'Extreme price swing'), detail);
  if (swing >= 15) return check('volatility', 'watch', l('Oynak fiyat', 'Volatile price'), detail);
  return check('volatility', 'good', l('Fiyat sakin', 'Calm price'), detail);
}

function drawdown(coin: CoinInfo | null): HealthCheck | null {
  if (coin?.athChangePct == null || coin.athUsd == null) return null;
  const when = coin.athDate ? ` (${coin.athDate.slice(0, 10)})` : '';
  const detail = l(
    `Tüm zamanların zirvesi ${formatUsd(coin.athUsd)}${when}; fiyat bunun ${pct(Math.abs(coin.athChangePct)).tr} altında.`,
    `All-time high ${formatUsd(coin.athUsd)}${when}; the price is ${pct(Math.abs(coin.athChangePct)).en} below it.`,
  );
  return coin.athChangePct <= -80
    ? check('drawdown', 'watch', l('Zirvenin çok altında', 'Far below its peak'), detail)
    : check('drawdown', 'good', l('Zirveye göre', 'Versus its peak'), detail);
}

function supply(coin: CoinInfo | null): HealthCheck | null {
  const cap = coin?.maxSupply ?? coin?.totalSupply ?? null;
  if (!coin?.circulatingSupply || !cap) return null;
  const share = Math.min(100, (coin.circulatingSupply / cap) * 100);
  const of = coin.maxSupply ? l('en yüksek arzın', 'of the maximum supply') : l('toplam arzın', 'of the total supply');
  if (share < 50) {
    return check('supply', 'watch', l('Arzın çoğu henüz dolaşımda değil', 'Most of the supply not yet circulating'),
      l(`Dolaşımda ${of.tr} ${pct(share).tr} kadarı var; kilit açılımları satış baskısı getirebilir.`, `${pct(share).en} ${of.en} circulates; unlocks can add selling pressure.`));
  }
  return check('supply', 'good', l('Arzın çoğu dolaşımda', 'Most of the supply circulates'), l(`Dolaşımda ${of.tr} ${pct(share).tr} kadarı var.`, `${pct(share).en} ${of.en} circulates.`));
}

/** The card, without CoinGecko's attribution (the service adds it). */
export function assessTokenHealth(source: HealthSource): Omit<TokenHealth, 'source' | 'attributionUrl' | 'updatedAt'> {
  const { coin, token, info, pools, now } = source;
  const checks = [
    authorities(info), honeypot(info), concentration(info), developer(info), liquidity(token, pools), age(pools, now),
    activity(pools), turnover(coin, token), volatility(coin, pools), drawdown(coin), supply(coin),
  ].filter((c): c is HealthCheck => c !== null);
  const risks = checks.filter((c) => c.level === 'risk');
  const watches = checks.filter((c) => c.level === 'watch').length;
  // a mint authority or a honeypot flag alone is enough to call it high risk
  const critical = risks.some((c) => c.id === 'authorities' || c.id === 'honeypot');
  const risk = critical || risks.length >= 2 ? 'high' : risks.length === 1 || watches >= 3 ? 'medium' : 'low';
  return {
    mint: source.mint,
    name: coin?.name ?? token.name,
    symbol: (coin?.symbol ?? token.symbol).toUpperCase(),
    risk,
    gtScore: info?.gtScore ?? null,
    gtScoreDetails: info?.gtScoreDetails ?? null,
    gtVerified: info?.gtVerified ?? false,
    holdersCount: info?.holdersCount ?? null,
    top10Pct: info?.top10Pct ?? null,
    checks,
  };
}

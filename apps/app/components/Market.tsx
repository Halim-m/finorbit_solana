"use client";

import { ApiError, useCampaignMarket, useSession, useTrending } from "@finscope/app-core";
import { EligibilityCheck, type CampaignSummary, type TrendingToken } from "@finscope/contracts";
import { useState } from "react";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";

const CG_URL = "https://www.coingecko.com/?utm_source=finorbit&utm_medium=referral";

/** "$1.23M", "$0.00000189": short for big numbers, enough significant digits for tiny prices. */
export function fmtUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `$${(value / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (abs === 0) return "$0";
  return `$${value.toPrecision(3).replace(/0+$/, "")}`;
}

const fmtPct = (v: number | null) => (v === null ? "–" : `${v > 0 ? "+" : ""}${Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)}%`);
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");

function Sparkline({ points, label }: { points: number[]; label: string }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const d = points.map((p, i) => `${((i / (points.length - 1)) * 120).toFixed(2)},${(30 - ((p - min) / span) * 28).toFixed(2)}`).join(" ");
  const up = points[points.length - 1]! >= points[0]!;
  return (
    <svg viewBox="0 0 120 32" preserveAspectRatio="none" role="img" aria-label={label} style={{ width: "100%", height: 44, display: "block" }}>
      <polyline points={d} fill="none" stroke={up ? "var(--green)" : "var(--red)"} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Attribution() {
  const { t } = useApp();
  return <a href={CG_URL} target="_blank" rel="noopener noreferrer" className="muted" style={{ fontSize: 12, textDecoration: "underline" }}>{t("cgAttribution")}</a>;
}

/** The campaign token's market: price, 24h change, size and depth, a week of prices. */
export function MarketCard({ campaignId }: { campaignId: number }) {
  const { t } = useApp();
  const q = useCampaignMarket(campaignId);
  if (q.isError) {
    // a campaign without a token simply has no card
    if (q.error instanceof ApiError && q.error.status === 404) return null;
    return <div className="card flat" style={{ padding: "14px 16px" }}><span className="muted" style={{ fontSize: 13 }}>{t("marketUnavailable")}</span></div>;
  }
  const m = q.data;
  if (!m) return <div className="skel" style={{ minHeight: 120 }} />;
  const up = (m.change24hPct ?? 0) >= 0;
  return (
    <div className="card flat" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="row between">
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
          {m.imageUrl && <img src={m.imageUrl} alt="" width={28} height={28} style={{ borderRadius: 8, border: "2px solid var(--bd)" }} />}
          <div style={{ minWidth: 0 }}><b>{m.symbol}</b> <span className="lbl">{t("market")}</span></div>
        </div>
        {m.change24hPct !== null && <span className={`tag ${up ? "g" : "r"}`}>{fmtPct(m.change24hPct)} · {t("change24h")}</span>}
      </div>
      <div className="mono" style={{ fontSize: 26 }}>{fmtUsd(m.priceUsd)}</div>
      <Sparkline points={m.sparkline7d} label={`${m.symbol} ${t("days7")}`} />
      <div>
        <div className="kv"><span className="lbl">{m.marketCapUsd ? t("marketCap") : t("fdv")}</span><b className="mono">{fmtUsd(m.marketCapUsd ?? m.fdvUsd)}</b></div>
        <div className="kv"><span className="lbl">{t("volume24h")}</span><b className="mono">{fmtUsd(m.volume24hUsd)}</b></div>
        {m.topPool && <div className="kv"><span className="lbl">{t("liquidity")}</span><b className="mono">{fmtUsd(m.topPool.liquidityUsd)} <span className="muted" style={{ fontSize: 12 }}>· {m.topPool.dex}</span></b></div>}
      </div>
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <Attribution />
        {m.links.coingecko && <a href={m.links.coingecko} target="_blank" rel="noopener noreferrer" className="muted" style={{ fontSize: 12 }}>↗ {m.symbol}</a>}
      </div>
    </div>
  );
}

/** What a holding campaign asks for, and a fresh look at what the person holds. */
export function HoldingPanel({ summary, symbol }: { summary: CampaignSummary; symbol: string }) {
  const { t } = useApp();
  const { client } = useSession();
  const [check, setCheck] = useState<EligibilityCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const holding = summary.eligibility.holding;
  if (summary.eligibility.rule !== "holding" || !holding) return null;
  const min = holding.tiers[0];

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setCheck(await client.request("GET", `/campaigns/${summary.id}/eligibility/check`, { schema: EligibilityCheck }));
    } catch (e) {
      setError(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  const joinedWith = summary.eligibility.tier?.name ?? check?.joinedTier ?? null;
  return (
    <div className="card flat" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="lbl">{t("holdRequirement")}</div>
      {min && <b>{Number(min.minHoldingUsd) > 0 ? fill(t("holdLine"), { min: fmtUsd(Number(min.minHoldingUsd)), sym: symbol }) : fill(t("holdAny"), { sym: symbol })}</b>}
      {holding.tiers.length > 1 && holding.tiers.map((tier) => (
        <div key={tier.name} className="kv" style={{ padding: "6px 0" }}><span>{tier.name}</span><span className="mono" style={{ fontSize: 13 }}>{fill(t("holdTierRow"), { min: fmtUsd(Number(tier.minHoldingUsd)), reward: String(Number(tier.rewardPerUser)) })}</span></div>
      ))}
      {joinedWith && <span className="tag g">✓ {fill(t("holdJoinedWith"), { tier: joinedWith })}</span>}
      {check && (
        <div className={`notice ${check.tier ? "ok" : ""}`} style={{ flexDirection: "column", gap: 4 }}>
          <span className="lbl">{t("holdValue")}</span>
          <b className="mono" style={{ fontSize: 20 }}>{fmtUsd(Number(check.snapshot.valueUsd))}</b>
          <span className="muted" style={{ fontSize: 12 }}>{Number(check.snapshot.amount).toLocaleString("en-US", { maximumFractionDigits: 4 })} {symbol} · {fmtUsd(Number(check.snapshot.priceUsd))}</span>
          <span style={{ fontSize: 13.5 }}>{check.tier ? fill(t("holdQualifies"), { tier: check.tier.name }) : t("holdNotEnough")}</span>
        </div>
      )}
      {error && <div className="err" role="alert" style={{ fontSize: 13 }}>{error}</div>}
      <button className="btn sm" onClick={run} disabled={busy}>{t("checkHoldings")}</button>
      <p className="muted" style={{ fontSize: 12 }}>{t("holdNote")}</p>
      <Attribution />
    </div>
  );
}

function TrendingItem({ token }: { token: TrendingToken }) {
  const up = (token.change24hPct ?? 0) >= 0;
  return (
    <a href={`https://www.geckoterminal.com/solana/pools/${token.poolAddress}`} target="_blank" rel="noopener noreferrer"
      className="card flat" style={{ padding: "12px 14px", minWidth: 190, flex: "none", display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        {token.imageUrl ? <img src={token.imageUrl} alt="" width={24} height={24} style={{ borderRadius: 7, border: "2px solid var(--bd)" }} /> : <span className="coin" style={{ width: 24, height: 24, borderRadius: 7, background: "var(--yellow-soft)" }} />}
        <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 120 }}>{token.symbol}</b>
        {token.change24hPct !== null && <span className="mono" style={{ marginLeft: "auto", fontSize: 12, color: up ? "var(--green)" : "var(--red)" }}>{fmtPct(token.change24hPct)}</span>}
      </div>
      <span className="mono" style={{ fontSize: 15 }}>{fmtUsd(token.priceUsd)}</span>
      <span className="muted" style={{ fontSize: 11.5 }}>Vol {fmtUsd(token.volume24hUsd)} · Liq {fmtUsd(token.liquidityUsd)}{token.dex ? ` · ${token.dex}` : ""}</span>
    </a>
  );
}

/** A horizontal strip of long-tail Solana tokens trading now. Hidden when CoinGecko cannot answer. */
export function TrendingStrip() {
  const { t } = useApp();
  const q = useTrending();
  if (q.isError || (q.data && q.data.tokens.length === 0)) return null;
  return (
    <section style={{ marginBottom: 22 }}>
      <div className="row between" style={{ marginBottom: 10, flexWrap: "wrap", gap: 6 }}>
        <div><h2>{t("trendingTitle")}</h2><p className="muted" style={{ fontSize: 13, marginTop: 2 }}>{t("trendingSub")}</p></div>
        <Attribution />
      </div>
      <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 6 }}>
        {q.data ? q.data.tokens.map((token) => <TrendingItem key={token.mint} token={token} />) : [0, 1, 2].map((i) => <div key={i} className="skel" style={{ minHeight: 92, minWidth: 190 }} />)}
      </div>
    </section>
  );
}

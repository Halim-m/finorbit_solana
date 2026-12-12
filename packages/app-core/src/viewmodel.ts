import type { CampaignSummary, LiveView } from "@finscope/contracts";
import type { Campaign } from "./data";
import type { Lang } from "./i18n";

/** Stable colour and glyph per campaign, so a card looks the same every time it is shown. */
const COLORS = ["#6d5cff", "#f0883e", "#30a46c", "#e5484d", "#3e8ef0", "#c05cff"];
const GLYPHS = ["◆", "●", "▲", "■", "✦", "⬢"];

/**
 * The shape the screens were designed around, filled from the API. Durations the server sent are counted
 * down on the phone's own clock, so a wrong device clock cannot open or close anything early.
 */
export function toCampaign(summary: CampaignSummary, live: LiveView | undefined, lang: Lang): Campaign {
  // a holding campaign before joining shows its entry tier: what holding the minimum earns
  const tier = summary.eligibility.tier ?? summary.eligibility.holding?.tiers[0] ?? null;
  const total = tier?.maxWinners ?? 0;
  const filled = live?.tiers.find((t) => t.name === tier?.name)?.filled ?? 0;
  const status: Campaign["status"] =
    summary.phase === "open" ? "active" : summary.phase === "upcoming" ? "upcoming" : "ended";
  return {
    id: String(summary.id),
    name: summary.title[lang],
    ticker: "",
    cat: summary.isOnboarding ? (lang === "tr" ? "Tanıtım" : "Intro") : (lang === "tr" ? "Kampanya" : "Campaign"),
    glyph: GLYPHS[summary.id % GLYPHS.length]!,
    color: COLORS[summary.id % COLORS.length]!,
    reward: tier ? Number(tier.rewardPerUser) : 0,
    segment: tier?.name ?? "",
    slotsTotal: total,
    slotsLeft: Math.max(0, total - filled),
    status,
    eligible: summary.eligibility.eligible,
    ...(summary.closesInMs !== null && status === "active" ? { endsInSec: Math.ceil(summary.closesInMs / 1000) } : {}),
    ...(summary.opensInMs !== null && status === "upcoming" ? { startsInSec: Math.ceil(summary.opensInMs / 1000) } : {}),
    ...(summary.outcome === "won" ? { result: "won" as const } : summary.outcome === "full" ? { result: "missed" as const } : {}),
    blurb: summary.blurb?.[lang] ?? "",
    desc: [],
    questions: [],
  };
}

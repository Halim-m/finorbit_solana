import { describe, expect, it } from "vitest";
import type { CampaignSummary } from "@finscope/contracts";
import { toCampaign } from "./viewmodel";

const base: CampaignSummary = {
  id: 7, title: { tr: "Başlık", en: "Title" }, blurb: { tr: "Özet", en: "Blurb" }, coverUrl: null, videoUrl: null,
  isOnboarding: false, phase: "open", opensInMs: 0, closesInMs: 90_500,
  eligibility: { eligible: true, tier: { name: "Gold", rewardPerUser: "25.500000", maxWinners: 10 }, rule: "list", holding: null },
  joined: false, outcome: null,
};

describe("toCampaign", () => {
  it("fills the design's shape from the API in the chosen language", () => {
    const c = toCampaign(base, { phase: "open", opensInMs: null, closesInMs: 90_500, tiers: [{ name: "Gold", maxWinners: 10, filled: 7 }] }, "tr");
    expect(c).toMatchObject({ id: "7", name: "Başlık", blurb: "Özet", reward: 25.5, segment: "Gold", slotsTotal: 10, slotsLeft: 3, status: "active", eligible: true, endsInSec: 91 });
    expect(toCampaign(base, undefined, "en").name).toBe("Title");
  });

  it("maps phases and outcomes", () => {
    expect(toCampaign({ ...base, phase: "upcoming", opensInMs: 5_000, closesInMs: 9_000 }, undefined, "tr")).toMatchObject({ status: "upcoming", startsInSec: 5 });
    expect(toCampaign({ ...base, phase: "closed", outcome: "won" }, undefined, "tr")).toMatchObject({ status: "ended", result: "won" });
    expect(toCampaign({ ...base, phase: "closed", outcome: "full" }, undefined, "tr").result).toBe("missed");
  });

  it("shows people outside the frozen list as not eligible, with no places to fight for", () => {
    const c = toCampaign({ ...base, eligibility: { eligible: false, tier: null, rule: "list", holding: null } }, undefined, "tr");
    expect(c).toMatchObject({ eligible: false, slotsTotal: 0, slotsLeft: 0, reward: 0 });
  });

  it("gives the same glyph and colour every time", () => {
    expect(toCampaign(base, undefined, "tr").glyph).toBe(toCampaign(base, undefined, "en").glyph);
  });
});

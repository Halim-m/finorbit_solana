"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { Reveal } from "@/components/site/Reveal";
import { Orbi } from "@/components/site/SiteOrbi";

const mkIcon = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function Mechanic() {
  const { t } = useApp();
  return (
    <section id="mechanic" style={{ background: "var(--card-2)" }}>
      <div className="wrap">
        <div className="mech">
          <Reveal>
            <span className="eyebrow">{t("theRules")}</span>
            <h2
              style={{
                margin: "12px 0 26px",
                fontSize: 42,
                letterSpacing: "-.03em",
                fontWeight: 900,
                lineHeight: 1.04,
              }}
            >
              {t("mechTitle")}
            </h2>
            <div className="mech-list">
              <div className="mech-item">
                <div className="mk" style={{ background: "var(--green)", color: "#fff" }}>
                  <svg {...mkIcon}>
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </div>
                <div>
                  <h4>{t("m1h")}</h4>
                  <p>{t("m1p")}</p>
                </div>
              </div>
              <div className="mech-item">
                <div className="mk" style={{ background: "var(--red)", color: "#fff" }}>
                  <svg {...mkIcon}>
                    <rect x="5" y="11" width="14" height="9" rx="2" />
                    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                  </svg>
                </div>
                <div>
                  <h4>{t("m2h")}</h4>
                  <p>{t("m2p")}</p>
                </div>
              </div>
              <div className="mech-item">
                <div className="mk" style={{ background: "var(--yellow)", color: "var(--on-yellow)" }}>
                  <svg {...mkIcon}>
                    <path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3Z" />
                  </svg>
                </div>
                <div>
                  <h4>{t("m3h")}</h4>
                  <p>{t("m3p")}</p>
                </div>
              </div>
            </div>
          </Reveal>
          <Reveal className="mech-card card">
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
              <Orbi variant="worried" />
            </div>
            <div className="lock-demo">
              <div className="pill fomo" style={{ marginBottom: 12 }}>
                {t("wrongPenalty")}
              </div>
              <div className="ring">0:27</div>
              <p
                className="muted"
                style={{
                  marginTop: 8,
                  fontSize: 13.5,
                  fontWeight: 700,
                  color: "var(--red-ink)",
                }}
              >
                {t("inputLocked")}
              </p>
            </div>
            <div className="mech-counter">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--yellow)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              <span className="l">{t("othersClaim")}</span>
              <span className="n mono">3 → 2</span>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

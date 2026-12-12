"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { T } from "@/components/site/T";
import { Orbi } from "@/components/site/SiteOrbi";
import { APP_HREF } from "@/components/site/site-context";
import { useReducedMotion } from "@/components/Orbi";

// A dotted ring round the phone with a small moon going round it (behind the phone on the far side).
const RING = "M572 150A272 86 0 1 1 28 150A272 86 0 1 1 572 150";
function HeroOrbit() {
  const still = useReducedMotion();
  return (
    <svg className="hero-orbit" viewBox="0 0 600 300" aria-hidden>
      <g transform="rotate(-14 300 150)">
        <path d={RING} fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="2 11" strokeLinecap="round" />
        <circle r="9" cx={still ? 520 : 0} cy={still ? 205 : 0} fill="var(--yellow)" stroke="var(--ink)" strokeWidth="2.5">
          {!still && <animateMotion dur="14s" repeatCount="indefinite" path={RING} />}
        </circle>
      </g>
    </svg>
  );
}

export function Hero() {
  const { t } = useApp();

  return (
    <div className="hero">
      <div className="wrap hero-in">
        <div>
          <span className="eyebrow">{t("heroEyebrow")}</span>
          <T k="heroTitle" as="h1" />
          <p className="sub">{t("heroSub")}</p>
          <div className="hero-cta">
            <a className="btn lg" href={APP_HREF}>
              {t("connectWallet")}
            </a>
            <a className="btn ghost lg" href="#how">
              {t("navHow")}
            </a>
          </div>
        </div>
        <div className="hero-art">
          <HeroOrbit />
          <div className="phone">
            <div className="island" />
            <div className="scr">
              <div className="scr-top" />
              <div className="s-head">
                <div className="r">
                  <Orbi variant="mock" />
                  <div style={{ textAlign: "left", flex: 1, marginLeft: 8 }}>
                    <div className="lbl9">{t("reward")}</div>
                    <div className="mono" style={{ fontSize: 17, fontWeight: 700 }}>
                      $100
                    </div>
                  </div>
                  <div className="s-counter">
                    <span className="n mono">3</span>
                    <span className="l">{t("slotsLeftMock")}</span>
                  </div>
                </div>
                <div className="prog">
                  <i />
                </div>
                <div className="lbl9">{t("q2of5")}</div>
              </div>
              <div className="s-body">
                <h3>{t("mockQ")}</h3>
                <div className="opt">
                  <span className="k">A</span>
                  <span>{t("mockA")}</span>
                </div>
                <div className="opt sel">
                  <span className="k">B</span>
                  <span>{t("mockB")}</span>
                </div>
                <div className="opt">
                  <span className="k">C</span>
                  <span>{t("mockC")}</span>
                </div>
              </div>
              <div className="s-foot">
                <div className="s-cta">{t("submitAnswer")}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

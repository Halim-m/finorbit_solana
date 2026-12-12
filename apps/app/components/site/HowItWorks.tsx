"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { Reveal } from "@/components/site/Reveal";

const iconProps = {
  width: 26,
  height: 26,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function HowItWorks() {
  const { t } = useApp();
  return (
    <section id="how">
      <div className="wrap">
        <Reveal className="sec-head">
          <span className="eyebrow">{t("navHow")}</span>
          <h2>{t("howTitle")}</h2>
          <p>{t("howSub")}</p>
        </Reveal>
        <div className="steps">
          <Reveal className="step card" index={0}>
            <div className="no">01</div>
            <div className="ic">
              <svg {...iconProps}>
                <path d="M3 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8Z" />
                <path d="M3 9h14M16 13h2" />
              </svg>
            </div>
            <h3>{t("step1h")}</h3>
            <p>{t("step1p")}</p>
          </Reveal>
          <Reveal className="step card" index={1}>
            <div className="no">02</div>
            <div className="ic">
              <svg {...iconProps}>
                <path d="M4 5h16v12H4z" />
                <path d="M8 21h8M12 17v4" />
                <path d="M9 11l2 2 4-4" />
              </svg>
            </div>
            <h3>{t("step2h")}</h3>
            <p>{t("step2p")}</p>
          </Reveal>
          <Reveal className="step card" index={2}>
            <div className="no">03</div>
            <div className="ic">
              <svg {...iconProps}>
                <path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3Z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
            </div>
            <h3>{t("step3h")}</h3>
            <p>{t("step3p")}</p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

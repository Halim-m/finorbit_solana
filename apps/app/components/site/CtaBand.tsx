"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { Reveal } from "@/components/site/Reveal";
import { APP_HREF } from "@/components/site/site-context";

export function CtaBand() {
  const { t } = useApp();
  return (
    <section style={{ paddingTop: 0 }}>
      <div className="wrap">
        <Reveal className="cta-band">
          <h2>{t("ctaTitle")}</h2>
          <p>{t("ctaSub")}</p>
          <a className="btn lg" href={APP_HREF}>
            {t("connectWallet")}
          </a>
        </Reveal>
      </div>
    </section>
  );
}

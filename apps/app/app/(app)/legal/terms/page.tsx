"use client";

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { useApp } from "@/lib/app-context";

export default function Page() {
  const { t, lang } = useApp();
  return (
    <>
      <header className="top"><Link className="brand" href="/"><Logo />{t("appName")}</Link></header>
      <main className="wrap prose" style={{ maxWidth: 760 }}>
        <h1>{lang === "tr" ? 'Kullanım Koşulları' : 'Terms of Use'}</h1>
        <div className="note" style={{ margin: "16px 0" }}>{t("legalDraft")}</div>
        <h2>{lang === "tr" ? 'Hizmet' : 'The service'}</h2>
        <p>{lang === "tr" ? 'Finorbit, kripto projeleri hakkında bilgi verip sorularla ödül dağıtan bir uygulamadır. Yatırım tavsiyesi değildir.' : 'Finorbit shares information about crypto projects and distributes rewards for answering questions. It is not investment advice.'}</p>
        <h2>{lang === "tr" ? 'Hesap' : 'Your account'}</h2>
        <p>{lang === "tr" ? 'Bir kişi bir hesap açabilir. Birden fazla hesapla kota almaya çalışmak, otomatik araç kullanmak ya da başkasının hesabını kullanmak yasaktır; bu hesaplar kapatılır ve ödüller iptal edilir.' : "One person may hold one account. Trying to take quota with several accounts, using automation or using someone else's account is forbidden; such accounts are closed and rewards void."}</p>
        <h2>{lang === "tr" ? 'Ödüller' : 'Rewards'}</h2>
        <p>{lang === "tr" ? 'Ödüller yarışma kurallarındaki şartlara göre dağıtılır ve doğrulanmış cüzdanına gönderilir. Çekim için ağ ücreti (gaz) sana aittir.' : 'Rewards are distributed under the contest rules and sent to your verified wallet. The network fee (gas) for withdrawing is yours.'}</p>
        <h2>{lang === "tr" ? 'Sorumluluk' : 'Liability'}</h2>
        <p>{lang === "tr" ? 'Kripto varlıklar değer kaybedebilir. Cüzdanının güvenliğinden sen sorumlusun.' : 'Crypto assets can lose value. You are responsible for the security of your wallet.'}</p>
        <p className="muted" style={{ marginTop: 28 }}>{t("footerNote")}</p>
      </main>
    </>
  );
}

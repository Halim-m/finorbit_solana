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
        <h1>{lang === "tr" ? 'Yarışma Kuralları' : 'Contest Rules'}</h1>
        <div className="note" style={{ margin: "16px 0" }}>{t("legalDraft")}</div>
        <h2>{lang === "tr" ? 'Katılım' : 'Eligibility'}</h2>
        <p>{lang === "tr" ? 'Her kampanya belirli bir segmente açıktır; uygunluk, cüzdan geçmişine göre kampanya başlamadan dondurulur. 18 yaşından küçükler katılamaz.' : 'Each campaign is open to a segment; eligibility is frozen from wallet history before the campaign starts. People under 18 cannot take part.'}</p>
        <h2>{lang === "tr" ? 'Kazanma' : 'Winning'}</h2>
        <p>{lang === "tr" ? 'Soruların hepsini doğru cevaplayıp kotada yer bulan kazanır. Yanlış cevap kısa bir bekleme süresi getirir. Kota dolunca kampanya kapanır.' : 'Whoever answers every question correctly and gets a place in the quota wins. A wrong answer adds a short wait. The campaign closes when the quota is full.'}</p>
        <h2>{lang === "tr" ? 'Eleme' : 'Disqualification'}</h2>
        <p>{lang === "tr" ? 'Hızlı cevap gibi şüpheli davranışlar incelenir; kural ihlali olan katılımcılar elenir ve yerine sıradaki geçer.' : 'Suspicious behaviour such as implausibly fast answers is reviewed; rule-breakers are disqualified and the next in line takes the place.'}</p>
        <h2>{lang === "tr" ? 'Ödeme' : 'Payout'}</h2>
        <p>{lang === "tr" ? 'Kazananlar kampanya kapandıktan sonra, çekim süresi içinde ödüllerini kendi cüzdanlarıyla çeker. Süre içinde çekilmeyen ödül iade edilir.' : 'Winners withdraw their rewards with their own wallet within the claim period after the campaign closes. Rewards not withdrawn in time are returned.'}</p>
        <h2>{lang === "tr" ? 'Kısıtlı bölgeler' : 'Restricted regions'}</h2>
        <p>{lang === "tr" ? 'Yasaların izin vermediği bölgelerden katılım kabul edilmez. (Liste hukuki görüşle netleştirilecek.)' : 'Entries from regions where the law does not allow it are not accepted. (The list will be set with legal advice.)'}</p>
        <p className="muted" style={{ marginTop: 28 }}>{t("footerNote")}</p>
      </main>
    </>
  );
}

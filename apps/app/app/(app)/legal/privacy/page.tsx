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
        <h1>{lang === "tr" ? 'Gizlilik Politikası' : 'Privacy Policy'}</h1>
        <div className="note" style={{ margin: "16px 0" }}>{t("legalDraft")}</div>
        <h2>{lang === "tr" ? 'Topladığımız veriler' : 'What we collect'}</h2>
        <p>{lang === "tr" ? 'E-posta adresin (e-posta ile giriş yaptıysan), doğruladığın cüzdan adreslerin, kampanya katılım ve sonuçların, takma adın ve tercih ettiğin dil.' : 'Your email address (if you sign in by email), the wallet addresses you verify, your campaign entries and results, your nickname and your chosen language.'}</p>
        <h2>{lang === "tr" ? 'Cüzdan verisi' : 'Wallet data'}</h2>
        <p>{lang === "tr" ? 'Doğrulanmış cüzdanının herkese açık zincir verisini, sana uygun kampanyaları belirlemek için analiz ederiz. Özel anahtarını ya da seed kelimelerini asla istemeyiz.' : 'We analyse the public on-chain data of your verified wallet to decide which campaigns suit you. We never ask for your private key or seed phrase.'}</p>
        <h2>{lang === "tr" ? 'Saklama ve silme' : 'Retention and deletion'}</h2>
        <p>{lang === "tr" ? 'Hesabını Hesap sayfasından silebilirsin; kimliğini belirleyen veriler silinir, sonuçların bütünlüğü için anonim kayıt kalabilir.' : 'You can delete your account from the Account page; identifying data is removed and an anonymous record may remain for the integrity of results.'}</p>
        <h2>{lang === "tr" ? 'Üçüncü taraflar' : 'Third parties'}</h2>
        <p>{lang === "tr" ? 'E-posta kodları bir e-posta sağlayıcısı üzerinden gönderilir. Bot korumasını açtığımızda Cloudflare Turnstile yüklenir.' : 'Email codes are sent through an email provider. When bot protection is on, Cloudflare Turnstile is loaded.'}</p>
        <h2>{lang === "tr" ? 'İletişim' : 'Contact'}</h2>
        <p>{lang === "tr" ? 'Haklarını kullanmak için bize yaz: halimmalcok@gmail.com (taslak adres).' : 'To exercise your rights, write to us: halimmalcok@gmail.com (draft address).'}</p>
        <p className="muted" style={{ marginTop: 28 }}>{t("footerNote")}</p>
      </main>
    </>
  );
}

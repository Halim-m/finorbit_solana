import type { Metadata } from "next";
import { Landing } from "../components/site/Landing";

// the one page worth a search listing (the rest of the app stays noindex)
export const metadata: Metadata = {
  title: "Finorbit — Öğren. Kripto kazan.",
  description: "Cüzdanını bağla, kısa bir tanıtım izle, gerçek bir proje hakkında birkaç soruyu yanıtla — ve sabit ödülünü kap.",
  robots: { index: true, follow: true },
};

export default function Home() {
  return <Landing />;
}

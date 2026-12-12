export type Lang = "tr" | "en";

export type Dict = Record<string, Record<Lang, string>>;

// Translation dictionary — ported verbatim from the Finorbit Web design.
// `\n` markers force a line break inside counter labels (e.g. "of 10\nslots left").
export const DICT: Dict = {
  navHow: { tr: "Nasıl çalışır", en: "How it works" },
  navRewards: { tr: "Ödüller", en: "Rewards" },
  launchApp: { tr: "Uygulamayı aç", en: "Launch app" },
  heroEyebrow: { tr: "Quiz-to-earn · Solana'da USDC ödül", en: "Quiz-to-earn · USDC rewards on Solana" },
  heroTitle: {
    tr: 'Projeleri öğren.<br><span class="hl">Kripto kazan.</span>',
    en: 'Learn about projects.<br><span class="hl">Earn crypto</span> for it.',
  },
  heroSub: {
    tr: "Tuttuğun tokenın projesini tanı: CoinGecko verisiyle hazırlanmış kısa tanıtımı oku, birkaç soruyu yanıtla, USDC ödülünü kendi Solana cüzdanına çek. Doğru bilen önce kazanır.",
    en: "Get to know the projects behind the tokens you hold: read a short brief built on CoinGecko data, answer a few questions and claim USDC to your own Solana wallet. First to get them right, gets paid.",
  },
  connectWallet: { tr: "Yörüngeye gir", en: "Enter the orbit" },
  reward: { tr: "ödül", en: "reward" },
  slotsLeftMock: { tr: "/ 10\nslot kaldı", en: "of 10\nslots left" },
  q2of5: { tr: "Soru 2/5", en: "Question 2 of 5" },
  mockQ: {
    tr: "Nova Protocol likiditeyi nasıl düzenler?",
    en: "How is liquidity organised on Nova Protocol?",
  },
  mockA: { tr: "Zincir başına izole havuzlar", en: "Isolated per-chain silos" },
  mockB: { tr: "Paylaşılan bir takas katmanı", en: "A shared settlement layer" },
  mockC: { tr: "Zincir dışı emir defterleri", en: "Off-chain order books" },
  submitAnswer: { tr: "Cevabı gönder", en: "Submit answer" },
  howTitle: { tr: "İlk ödülüne üç adım.", en: "Three steps to your first reward." },
  howSub: {
    tr: "Parola yok, saklama yok. Ödülün doğrudan kendi cüzdanına gider.",
    en: "No password, no custody. Your reward goes straight to your own wallet.",
  },
  step1h: { tr: "Gir", en: "Sign in" },
  step1p: {
    tr: "E-postana gelen kodla ya da Solana cüzdanınla (Phantom, Solflare, Backpack) gir. Anahtarlarına hiçbir zaman dokunmayız.",
    en: "Sign in with a code sent to your email, or with your Solana wallet (Phantom, Solflare, Backpack). We never touch your keys.",
  },
  step2h: { tr: "Öğren", en: "Learn" },
  step2p: {
    tr: "Projenin kısa tanıtımını oku, sonra nasıl çalıştığına dair birkaç soruyu yanıtla. Her seferinde tek soru.",
    en: "Read the project's short brief, then answer a few questions about how it actually works. One question at a time.",
  },
  step3h: { tr: "Kazan", en: "Earn" },
  step3p: {
    tr: "Doğru yanıtla, sınırlı slotlardan birini güvene al. Sabit ödülün anında cüzdanına ayrılır.",
    en: "Answer correctly to secure one of a limited number of slots. Your fixed reward is reserved instantly to your wallet.",
  },
  theRules: { tr: "Kurallar", en: "The rules" },
  mechTitle: { tr: "Doğru yanıtla, slot senin.", en: "Answer right, and the slot is yours." },
  m1h: { tr: "Sabit ödül, sınırlı slot", en: "Fixed reward, limited slots" },
  m1p: {
    tr: "Her kampanya, projenin tokenını tutan sınırlı sayıda cüzdana sabit bir miktar öder; tuttuğun değeri Solana'dan okuyup CoinGecko fiyatıyla hesaplarız. Şans yok — hız ve doğruluk karar verir.",
    en: "Every campaign pays a set amount to a capped number of wallets holding the project's token; we read your holdings on Solana and price them with CoinGecko. No randomness — speed and accuracy decide.",
  },
  m2h: { tr: "Yanlış cevap? 30 saniye ceza", en: "Wrong answer? 30-second penalty" },
  m2p: {
    tr: "Yanlış cevap girişini 30 saniye kilitler. İşin püf noktası: sen beklerken slotlar dolmaya devam eder.",
    en: "A wrong answer locks your input for 30 seconds. The catch: slots keep filling while you wait.",
  },
  m3h: { tr: "Anında ayrılır", en: "Reserved instantly" },
  m3p: {
    tr: "Kota dolmadan bütün soruları geç, ödülün cüzdanına kilitlenir — istediğin zaman çek, ağ ücretini kendin öde.",
    en: "Clear every question before the quota fills and your reward is locked to your wallet — claim it whenever.",
  },
  wrongPenalty: { tr: "Yanlış cevap · ceza", en: "Wrong answer · penalty" },
  inputLocked: {
    tr: "Giriş kilitli — 0 olunca tekrar dene",
    en: "Input locked — retry when it hits zero",
  },
  othersClaim: {
    tr: "sen beklerken başkaları kapabilir —",
    en: "others can still claim while you wait —",
  },
  ctaTitle: { tr: "Cüzdanın öğrenmeyi bekliyor.", en: "Your wallet is waiting to learn." },
  ctaSub: {
    tr: "Gir, yanıtla, kazan. Yeni kampanyalar açıldıkça ilk sen haberdar ol.",
    en: "Sign in, answer, earn. Be the first to know when new campaigns open.",
  },
  footBlurb: {
    tr: "Gerçek projeleri öğren, anladığın için kripto kazan. Saklamasız, ödüller Solana'da USDC.",
    en: "Learn about real projects and earn crypto for understanding them. Non-custodial, rewards in USDC on Solana.",
  },
  footProduct: { tr: "Ürün", en: "Product" },
  footLegal: { tr: "Yasal", en: "Legal" },
  footTerms: { tr: "Şartlar", en: "Terms" },
  footPrivacy: { tr: "Gizlilik", en: "Privacy" },
  footRules: { tr: "Yarışma kuralları", en: "Contest rules" },
  footData: { tr: "Piyasa verisi: CoinGecko", en: "Data provided by CoinGecko" },
  footTrust: {
    tr: "Saklamasız · Parolasız · Solana'da USDC",
    en: "Non-custodial · Passwordless · USDC on Solana",
  },
};

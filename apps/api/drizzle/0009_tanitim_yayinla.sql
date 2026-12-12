-- Giriş anketi (düzeltme): yayınlanmış giriş kampanyası yoksa oluşturur. 0008 yalnızca hiç giriş kampanyası yokken çalışıyordu; taslak ya da kapalı biri varsa atlamıştı.
DO $$
DECLARE cid bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM "core"."campaigns" WHERE is_onboarding AND status = 'published') THEN RETURN; END IF;

  INSERT INTO "core"."campaigns" (title, blurb, is_onboarding, status, penalty_seconds)
  VALUES (
    '{"tr":"Finorbit''e hoş geldin","en":"Welcome to Finorbit"}',
    '{"tr":"Kısa tanıtımı oku, 5 soruyu cevapla; hesabın açılsın.","en":"Read the short intro, answer 5 questions, and your account opens."}',
    true, 'draft', 10
  ) RETURNING id INTO cid;

  INSERT INTO "core"."campaign_content" (campaign_id, position, title, body) VALUES
  (cid, 0, '{"tr":"Finorbit nedir?","en":"What is Finorbit?"}',
   '{"tr":"Finorbit, kripto projelerini tanıyıp doğru bilgiyle ödül kazandığın bir uygulama.\n\nProjeler kendilerini anlatır, sen kısa sorularla ne kadar anladığını gösterirsin.","en":"Finorbit is an app where you learn about crypto projects and earn rewards for knowing them.\n\nProjects explain themselves; short questions show how much you understood."}'),
  (cid, 1, '{"tr":"Kampanyalar","en":"Campaigns"}',
   '{"tr":"Her kampanya bir projeye aittir: kısa bir tanıtım, birkaç soru ve belirli sayıda ödül yeri.\n\nKampanyalar herkese açık olmayabilir; cüzdanının geçmişine göre sana uygun olanlar listelenir.","en":"Each campaign belongs to one project: a short intro, a few questions and a fixed number of reward places.\n\nNot every campaign is open to everyone; the ones that fit your wallet history are listed for you."}'),
  (cid, 2, '{"tr":"Sorular ve kota","en":"Questions and quota"}',
   '{"tr":"Soruları sırayla cevaplarsın. Hepsini doğru bitiren ilk kişiler ödül yerlerini alır; kota dolunca kampanya senin için kapanır.\n\nYanlış cevap seni kısa süre kilitler, sonra aynı soruyu tekrar denersin. Beklerken yerler dolabilir.","en":"You answer questions in order. The first people to finish them all correctly take the reward places; once the quota is full the campaign closes for you.\n\nA wrong answer locks you for a short while, then you retry the same question. Places can fill while you wait."}'),
  (cid, 3, '{"tr":"Cüzdan ve ödeme","en":"Wallet and payout"}',
   '{"tr":"Ödül almak için cüzdanını imzayla kanıtlarsın; Finorbit cüzdanının anahtarını hiçbir zaman görmez.\n\nKazancını Cüzdan sayfasından çekersin. İşlemi kendi cüzdanın imzalar, ağ ücreti için az miktarda SOL gerekir.","en":"To receive rewards you prove your wallet with a signature; Finorbit never sees your wallet keys.\n\nYou withdraw earnings from the Wallet page. Your own wallet signs the transaction and a little SOL is needed for the network fee."}'),
  (cid, 4, '{"tr":"Güvenli kal","en":"Stay safe"}',
   '{"tr":"Finorbit senden hiçbir zaman gizli kelimelerini (seed phrase) ya da özel anahtarını istemez. Birisi isterse dolandırıcıdır.\n\nŞimdi öğrendiklerini 5 kısa soruyla pekiştirelim.","en":"Finorbit will never ask for your seed phrase or private key. Anyone who does is a scammer.\n\nNow let''s lock in what you learned with 5 short questions."}');

  INSERT INTO "core"."campaign_questions" (campaign_id, position, prompt, options, correct_index) VALUES
  (cid, 0, '{"tr":"Finorbit''te ödül kazanmak için ne yaparsın?","en":"How do you earn rewards on Finorbit?"}',
   '[{"tr":"Kısa soruları doğru cevaplarsın","en":"Answer short questions correctly"},{"tr":"Cüzdanının özel anahtarını paylaşırsın","en":"Share your wallet private key"},{"tr":"Her gün para yatırırsın","en":"Deposit money every day"},{"tr":"Arkadaşlarını davet edersin","en":"Invite friends"}]', 0),
  (cid, 1, '{"tr":"Bir kampanyada ödül yerleri nasıl dağıtılır?","en":"How are reward places in a campaign handed out?"}',
   '[{"tr":"Kura ile","en":"By lottery"},{"tr":"Soruları doğru bitiren ilk kişilere, kota dolana kadar","en":"To the first people to finish correctly, until the quota is full"},{"tr":"Sadece en çok paraya sahip olanlara","en":"Only to those with the most money"},{"tr":"Herkese eşit bölünür","en":"Split equally among everyone"}]', 1),
  (cid, 2, '{"tr":"Yanlış cevap verirsen ne olur?","en":"What happens if you answer wrong?"}',
   '[{"tr":"Hesabın silinir","en":"Your account is deleted"},{"tr":"Kampanyadan hemen atılırsın","en":"You are removed from the campaign at once"},{"tr":"Kısa süre kilitlenir, sonra aynı soruyu tekrar denersin","en":"You are locked briefly, then retry the same question"},{"tr":"Hiçbir şey olmaz","en":"Nothing happens"}]', 2),
  (cid, 3, '{"tr":"Kazancını çekerken işlemi kim imzalar?","en":"Who signs the transaction when you withdraw?"}',
   '[{"tr":"Finorbit ekibi","en":"The Finorbit team"},{"tr":"Sen, kendi cüzdanınla","en":"You, with your own wallet"},{"tr":"Bir banka","en":"A bank"},{"tr":"Başka bir kullanıcı","en":"Another user"}]', 1),
  (cid, 4, '{"tr":"Finorbit senden gizli kelimelerini (seed phrase) isterse ne yaparsın?","en":"What do you do if Finorbit asks for your seed phrase?"}',
   '[{"tr":"Paylaşırım, güvenilir bir uygulama","en":"Share it, it is a trusted app"},{"tr":"Sadece yarısını paylaşırım","en":"Share only half"},{"tr":"Paylaşmam; Finorbit bunu hiçbir zaman istemez","en":"Never; Finorbit never asks for it"},{"tr":"Destek ekibine e-postayla gönderirim","en":"Email it to support"}]', 2);

  UPDATE "core"."campaigns" SET status = 'published', published_at = now() WHERE id = cid;
END $$;

-- İlk liderlik tablosu: en çok kazananlar (ödül kayıtlarından okunur). Diğer tablolar panelden eklenir.
INSERT INTO "core"."leaderboards" ("key", "title", "kind", "enabled", "position")
VALUES ('earned', '{"tr":"En çok kazananlar","en":"Top earners"}', 'earned', true, 0)
ON CONFLICT ("key") DO NOTHING;

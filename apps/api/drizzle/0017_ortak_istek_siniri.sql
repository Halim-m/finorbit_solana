-- İstek sınırı sayaçları: API'nin bütün kopyaları aynı sayacı görür. UNLOGGED: kalıcı olması gerekmez, yazması ucuz.
CREATE UNLOGGED TABLE IF NOT EXISTS "core"."rate_limits" (
	"key" text NOT NULL,
	"window_start" bigint NOT NULL,
	"hits" integer NOT NULL,
	PRIMARY KEY ("key", "window_start")
);

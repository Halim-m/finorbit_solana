-- The mascot is called Orbi now (it was Skop): default nicknames read "Orbi-" and the same seven digits.
-- Must match defaultNickname() in src/modules/identity/domain/nickname.ts.
CREATE OR REPLACE FUNCTION core.default_nickname(id bigint) RETURNS text
  LANGUAGE sql IMMUTABLE AS $$ SELECT 'Orbi-' || lpad(((id * 7919993) % 10000000)::text, 7, '0') $$;
--> statement-breakpoint
-- Accounts that still carry their old default get the new one (unless someone already chose that name by hand).
UPDATE core.users u SET nickname = core.default_nickname(u.id)
  WHERE lower(u.nickname) = lower('Skop-' || lpad(((u.id * 7919993) % 10000000)::text, 7, '0'))
    AND NOT EXISTS (SELECT 1 FROM core.users o WHERE o.id <> u.id AND lower(o.nickname) = lower(core.default_nickname(u.id)));

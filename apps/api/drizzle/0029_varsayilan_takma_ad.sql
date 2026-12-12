-- Every account has a nickname from the start: "Skop-" and seven digits, a scramble of the account id (one id, one
-- name; it does not reveal how many accounts there are). People can change it; clearing theirs brings this back.
-- Must match defaultNickname() in src/modules/identity/domain/nickname.ts.
CREATE OR REPLACE FUNCTION core.default_nickname(id bigint) RETURNS text
  LANGUAGE sql IMMUTABLE AS $$ SELECT 'Skop-' || lpad(((id * 7919993) % 10000000)::text, 7, '0') $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION core.users_default_nickname() RETURNS trigger
  LANGUAGE plpgsql AS $$ BEGIN
    -- (a name someone chose by hand before defaults existed could equal it: then the account starts without one)
    IF NEW.nickname IS NULL AND NEW.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM core.users o WHERE lower(o.nickname) = lower(core.default_nickname(NEW.id))) THEN
      NEW.nickname := core.default_nickname(NEW.id);
    END IF;
    RETURN NEW;
  END $$;
--> statement-breakpoint
CREATE TRIGGER users_default_nickname BEFORE INSERT ON core.users FOR EACH ROW EXECUTE FUNCTION core.users_default_nickname();
--> statement-breakpoint
UPDATE core.users u SET nickname = core.default_nickname(u.id) WHERE u.nickname IS NULL AND u.status = 'active'
  AND NOT EXISTS (SELECT 1 FROM core.users o WHERE lower(o.nickname) = lower(core.default_nickname(u.id)));

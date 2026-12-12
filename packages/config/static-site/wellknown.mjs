// robots.txt and /.well-known/security.txt for a static export. security.txt must carry an Expires date, so it
// is written at build time (a year ahead): every deploy renews it. Usage: node wellknown.mjs <out> <allow|deny>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out = "out", robots = "deny"] = process.argv.slice(2);
const contact = process.env.SECURITY_CONTACT ?? "mailto:halimmalcok@gmail.com";
const expires = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10) + "T00:00:00.000Z";
mkdirSync(join(out, ".well-known"), { recursive: true });
writeFileSync(join(out, ".well-known", "security.txt"), `Contact: ${contact}\nExpires: ${expires}\nPreferred-Languages: tr, en\n`);
writeFileSync(join(out, "robots.txt"), robots === "allow" ? "User-agent: *\nAllow: /\n" : "User-agent: *\nDisallow: /\n");
console.log(`wellknown: robots=${robots}, security.txt ${expires}`);

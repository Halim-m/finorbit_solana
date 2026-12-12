import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineHashes, policy, withCsp } from "./csp.mjs";

const page = `<!DOCTYPE html><html><head><meta charSet="utf-8"/><script>var a=1</script><script src="/_next/x.js" async=""></script></head><body><script id="_R_">push(2)</script></body></html>`;
const sha = (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const opts = { connect: ["https://api.example.com"] };

test("hashes exactly the inline scripts, not the ones loaded by src", () => {
  assert.deepEqual(inlineHashes(page), [sha("var a=1"), sha("push(2)")]);
});

test("the script policy has no unsafe-inline and keeps the rest tight", () => {
  const p = policy(page, opts);
  const scriptSrc = p.split("; ").find((d) => d.startsWith("script-src"));
  assert.ok(!scriptSrc.includes("unsafe-inline"));
  assert.ok(scriptSrc.includes(sha("var a=1")) && scriptSrc.includes("https://challenges.cloudflare.com"));
  for (const d of ["object-src 'none'", "base-uri 'self'", "worker-src 'self'", "manifest-src 'self'", "upgrade-insecure-requests", "connect-src 'self' https://api.example.com"]) {
    assert.ok(p.includes(d), d);
  }
});

test("the meta goes into <head> before any script, once", () => {
  const out = withCsp(page, opts);
  assert.ok(out.indexOf('http-equiv="Content-Security-Policy"') < out.indexOf("<script"));
  assert.equal(withCsp(out, opts), out);
});

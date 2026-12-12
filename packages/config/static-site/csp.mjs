// Content-Security-Policy for a statically exported Next site (the app and the landing site), without
// 'unsafe-inline' for scripts.
//
// The sites are plain files behind Caddy, so there is no server to mint a nonce per request (Next's middleware
// does not run in an export). Instead, after `next build` every exported page gets a <meta> CSP listing the
// SHA-256 of exactly the inline scripts that page carries (the theme snippet, Next's bootstrap and RSC
// payload). Any other inline script, including one injected through a bug, does not run.
//
// What a <meta> CSP cannot say (frame-ancestors) stays in the Caddy header; the browser enforces both.
// No dependencies: node:crypto and node:fs only. Usage: node csp.mjs <out> [connect origins...]

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const INLINE = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
const MARK = 'http-equiv="Content-Security-Policy"';

export function inlineHashes(html) {
  const hashes = new Set();
  for (const m of html.matchAll(INLINE)) {
    if (m[1].length) hashes.add(`'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  }
  return [...hashes];
}

export function policy(html, { connect = [] } = {}) {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...inlineHashes(html), "https://challenges.cloudflare.com"].join(" "),
    // React sets style attributes; a style cannot run code, so styles may be inline
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "media-src 'self' https:",
    "font-src 'self' data:",
    ["connect-src 'self'", ...connect].join(" "),
    "frame-src https://challenges.cloudflare.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
}

/** The page with its CSP <meta> as the first thing in <head>, before any script can run. */
export function withCsp(html, options) {
  if (html.includes(MARK)) return html;
  const meta = `<meta ${MARK} content="${policy(html, options)}"/>`;
  const head = html.match(/<head[^>]*>/i);
  if (!head) throw new Error("no <head> in an exported page");
  const at = head.index + head[0].length;
  return html.slice(0, at) + meta + html.slice(at);
}

function* htmlFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* htmlFiles(path);
    else if (name.endsWith(".html")) yield path;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [out = "out", ...connect] = process.argv.slice(2);
  const origins = connect.map((u) => new URL(u).origin);
  let pages = 0;
  for (const file of htmlFiles(out)) {
    writeFileSync(file, withCsp(readFileSync(file, "utf8"), { connect: origins }));
    pages += 1;
  }
  if (pages === 0) throw new Error(`no pages under ${out}`);
  console.log(`csp: ${pages} sayfaya hash'li CSP eklendi`);
}

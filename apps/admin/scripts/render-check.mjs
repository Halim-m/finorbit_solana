// After a build: run the bundle in a DOM and make sure something renders. A bundle that builds but throws on
// start (two copies of React, a missing browser API) shows users a blank page, and nothing else would catch it.
import { readdirSync, readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const dist = new URL('../dist/assets/', import.meta.url);
const file = readdirSync(dist).find((f) => f.endsWith('.js'));
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (e) => errors.push(e.message));
const dom = new JSDOM('<!doctype html><div id="root"></div>', {
  url: 'https://example.test/console/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
});
dom.window.addEventListener('error', (e) => errors.push(e.message));
dom.window.eval(readFileSync(new URL(file, dist), 'utf8'));
await new Promise((r) => setTimeout(r, 500));
const html = dom.window.document.getElementById('root').innerHTML;
if (errors.length || !html.includes('Finorbit yönetim')) {
  console.error('console renders blank or throws:', errors[0] ?? '(empty root)');
  process.exit(1);
}
console.log('render check ok');

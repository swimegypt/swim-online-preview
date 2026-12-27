// Builds js/coach-kb.js from content/academy-guide.md.
//
// The guide is the only source the coach answers from, and every answer shows
// the page it came from and that page's own "last updated" date. Those two
// numbers are read out of the markdown here, never typed into the screens:
// change the guide, run this, and the answers follow.
//
//   node tools/build-coach-kb.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'content', 'academy-guide.md');
const out = join(here, '..', 'js', 'coach-kb.js');
const raw = readFileSync(src, 'utf8');

const fm = /^---\n([\s\S]*?)\n---\n/.exec(raw);
if (!fm) throw new Error('academy-guide.md has no frontmatter');
const meta = {};
for (const line of fm[1].split('\n')) {
  const m = /^([a-z_]+):\s*(.*)$/.exec(line.trim());
  if (m) meta[m[1]] = m[2].trim();
}
const body = raw.slice(fm[0].length);

const clean = (s) => s
  .replace(/\*\*/g, '')
  .replace(/`/g, '')
  .replace(/^\s*[-*]\s+/gm, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const pages = [];
const parts = body.split(/^## /m).slice(1);
for (const part of parts) {
  const head = /^([^\n]+)\n/.exec(part);
  if (!head) continue;
  const hm = /^صفحة\s+(\d+)\s*[—-]\s*(.+)$/.exec(head[1].trim());
  if (!hm) continue;
  const n = Number(hm[1]);
  const title = hm[2].trim();
  const text = clean(part.slice(head[0].length))
    // the stamp is metadata: it is shown under the answer, not read out as part of it
    .replace(/^\*?\*?الصفحة:\s*\d+\s*\|\s*آخر تحديث:\s*\d{4}-\d{2}-\d{2}\*?\*?\s*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // the page's own stamp; a page without one falls back to the guide's date
  const stamp = /آخر تحديث[:\s]*\**\s*(\d{4}-\d{2}-\d{2})/.exec(text);
  pages.push({
    n,
    title,
    updated: stamp ? stamp[1] : (meta.last_updated || ''),
    stamp: stamp ? 'page' : 'guide',
    text,
  });
}

if (!pages.length) throw new Error('no pages found');
pages.sort((a, b) => a.n - b.n);

const kb = {
  doc: 'دليل الأكاديمية — AQUANEX',
  version: meta.version || '',
  updated: meta.last_updated || '',
  pages,
};
writeFileSync(out, `// generated from content/academy-guide.md by tools/build-coach-kb.mjs — do not edit by hand
window.COACH_KB = ${JSON.stringify(kb, null, 1)};
`);
console.log(`wrote ${out}: ${pages.length} pages, version ${kb.version}, ${kb.updated}`);
for (const p of pages) console.log(`  page ${p.n} — ${p.title} — ${p.updated} (${p.stamp}) ${p.text.length} chars`);

// Builds js/coach-kb.js and js/coach-kb-en.js from the two guide files.
//
// The guide is the only source the coach answers from, and every answer shows
// the page it came from and that page's own "last updated" date. Those two
// numbers are read out of the markdown here, never typed into the screens:
// change the guide, run this, and the answers follow.
//
// The English guide is a translation of the Arabic one, page for page, so a
// question asked in either language is answered from the same ten pages.
//
//   node tools/build-coach-kb.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

const LANGS = [
  {
    lang: 'ar',
    src: join(root, 'content', 'academy-guide.md'),
    out: join(root, 'js', 'coach-kb.js'),
    global: 'COACH_KB',
    heading: /^صفحة\s+(\d+)\s*[—-]\s*(.+)$/,
    stamp: /^\*?\*?الصفحة:\s*\d+\s*\|\s*آخر تحديث:\s*\d{4}-\d{2}-\d{2}\*?\*?\s*$/m,
    updated: /آخر تحديث[:\s]*\**\s*(\d{4}-\d{2}-\d{2})/,
  },
  {
    lang: 'en',
    src: join(root, 'content', 'academy-guide-en.md'),
    out: join(root, 'js', 'coach-kb-en.js'),
    global: 'COACH_KB_EN',
    heading: /^Page\s+(\d+)\s*[—-]\s*(.+)$/i,
    stamp: /^\*?\*?Page:\s*\d+\s*\|\s*Last updated:\s*\d{4}-\d{2}-\d{2}\*?\*?\s*$/im,
    updated: /last updated[:\s]*\**\s*(\d{4}-\d{2}-\d{2})/i,
  },
];

const clean = (s) => s
  .replace(/\*\*/g, '')
  .replace(/`/g, '')
  .replace(/^\s*[-*]\s+/gm, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

function build(cfg) {
  const raw = readFileSync(cfg.src, 'utf8');
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  if (!fm) throw new Error(`${cfg.src} has no frontmatter`);
  const meta = {};
  for (const line of fm[1].split('\n')) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(line.trim());
    if (m) meta[m[1]] = m[2].trim();
  }
  const body = raw.slice(fm[0].length);
  const title = (/^#\s+(.+)$/m.exec(body) || [, ''])[1].trim();

  const pages = [];
  const parts = body.split(/^## /m).slice(1);
  for (const part of parts) {
    const head = /^([^\n]+)\n/.exec(part);
    if (!head) continue;
    const hm = cfg.heading.exec(head[1].trim());
    if (!hm) continue;
    const n = Number(hm[1]);
    const pageTitle = hm[2].trim();
    const text = clean(part.slice(head[0].length))
      // the stamp is metadata: it is shown under the answer, not read out as part of it
      .replace(cfg.stamp, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    // the page's own stamp; a page without one falls back to the guide's date
    const stamp = cfg.updated.exec(text);
    pages.push({
      n,
      title: pageTitle,
      updated: stamp ? stamp[1] : (meta.last_updated || ''),
      stamp: stamp ? 'page' : 'guide',
      text,
    });
  }
  if (!pages.length) throw new Error(`no pages found in ${cfg.src}`);
  pages.sort((a, b) => a.n - b.n);

  const kb = {
    doc: title || 'AQUANEX',
    version: meta.version || '',
    updated: meta.last_updated || '',
    lang: cfg.lang,
    pages,
  };
  writeFileSync(cfg.out, `// generated from ${cfg.src.split('/').pop()} by tools/build-coach-kb.mjs — do not edit by hand
window.${cfg.global} = ${JSON.stringify(kb, null, 1)};
`);
  console.log(`wrote ${cfg.out}: ${pages.length} pages, version ${kb.version}, ${kb.updated}, lang ${cfg.lang}`);
  for (const p of pages) console.log(`  page ${p.n} — ${p.title} — ${p.updated} (${p.stamp}) ${p.text.length} chars`);
}

LANGS.forEach(build);

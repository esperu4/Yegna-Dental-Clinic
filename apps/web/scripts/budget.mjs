/**
 * Per-page budget (PRD §15, hard): JavaScript only as one module island of at most 15 KB gzipped
 * (inline or bundled, counted together), and at most 150 KB transferred per page,
 * counted as the gzip size of the HTML plus every local stylesheet, script, font and image it
 * loads. Also checks each page's SEO basics: one <h1>, title, description, canonical, hreflang.
 * Runs on `dist/` after `astro build`; exits 1 on any failure.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(import.meta.dirname, '..', 'dist');
const BUDGET = 150 * 1024;
const JS_BUDGET = 15 * 1024;
let jsMax = 0;

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const gz = (path) => gzipSync(readFileSync(path)).byteLength;
const failures = [];
const pages = walk(DIST).filter((p) => p.endsWith('.html'));
if (pages.length === 0) failures.push('no pages in dist/ (run astro build first)');

for (const page of pages) {
  const name = `/${relative(DIST, page).replaceAll('\\', '/')}`;
  const html = readFileSync(page, 'utf8');
  const assets = new Set(
    [...html.matchAll(/(?:href|src)="(\/[^"#?]+\.(?:css|js|mjs|woff2?|svg|png|webp|avif|jpg))"/g)].map(
      (m) => m[1],
    ),
  );
  // Fonts a stylesheet loads count too (woff2 is already compressed: its own size). A browser
  // fetches a font only for characters on the page (unicode-range): Ethiopic faces on Amharic
  // pages, the Latin display face on English ones, the Latin text face everywhere (digits).
  // The "አማርኛ" link on English pages is set in the system font for that reason (site.css).
  const lang = /<html lang="(\w+)"/.exec(html)?.[1];
  const needed = (font) =>
    /ethiopic/.test(font) ? lang === 'am' : /display/.test(font) ? lang === 'en' : true;
  for (const css of [...assets].filter((a) => a.endsWith('.css'))) {
    for (const m of readFileSync(join(DIST, css), 'utf8').matchAll(/url\((\/fonts\/[^)]+\.woff2)\)/g))
      if (needed(m[1])) assets.add(m[1]);
  }
  let total = gz(page);
  for (const asset of assets) {
    total += asset.endsWith('.woff2') ? statSync(join(DIST, asset)).size : gz(join(DIST, asset));
  }

  // The island: inline module scripts plus the script files the page loads (JSON-LD is data).
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(
    (m) => !/type="application\/ld\+json"/.test(m[1]),
  );
  const js =
    inline.reduce((sum, m) => sum + gzipSync(m[2]).byteLength, 0) +
    [...assets].filter((a) => /\.m?js$/.test(a)).reduce((sum, a) => sum + gz(join(DIST, a)), 0);
  if (inline.some((m) => !/type="module"/.test(m[1])))
    failures.push(`${name}: a classic <script>; the island must be a module`);
  if (js > JS_BUDGET) failures.push(`${name}: ${(js / 1024).toFixed(1)} KB of JavaScript > 15 KB`);
  jsMax = Math.max(jsMax, js);
  if (total > BUDGET) failures.push(`${name}: ${(total / 1024).toFixed(1)} KB > 150 KB`);

  if (!name.endsWith('/404.html')) {
    if ((html.match(/<h1\b/g) ?? []).length !== 1) failures.push(`${name}: needs exactly one <h1>`);
    for (const [label, re] of [
      ['title', /<title>[^<]+<\/title>/],
      ['description', /<meta name="description" content="[^"]+"/],
      ['canonical', /<link rel="canonical"/],
      ['hreflang am', /hreflang="am"/],
      ['hreflang en', /hreflang="en"/],
      ['hreflang x-default', /hreflang="x-default"/],
      ['Dentist JSON-LD', /"@type":"Dentist"/],
    ]) {
      if (!re.test(html)) failures.push(`${name}: missing ${label}`);
    }
  }
  console.log(`${name.padEnd(28)} ${(total / 1024).toFixed(1).padStart(6)} KB`);
}

for (const f of ['sitemap.xml', 'robots.txt']) {
  try {
    statSync(join(DIST, f));
  } catch {
    failures.push(`missing /${f}`);
  }
}

if (failures.length) {
  for (const f of failures) console.error(`✗ ${f}`);
  process.exit(1);
}
console.log(`✓ ${pages.length} pages within budget, JavaScript ≤ ${(jsMax / 1024).toFixed(1)} KB a page`);

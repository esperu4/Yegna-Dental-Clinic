/**
 * Self-hosted, subset fonts (PRD §15), within 150 KB a page: Noto Sans Ethiopic, and the two friendly
 * Latin faces of the 2026-12-25 redesign (Fredoka for headings, Nunito for text; src/fonts).
 * After `astro build`, collects every character the pages show and cuts each variable font down to
 * those glyphs, keeping the weight axis, into `dist/fonts/`. The full Ethiopic font is
 * ~330 KB; the subset is a small fraction of it. Text added later is covered by the next build.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import subsetFont from 'subset-font';

const DIST = join(import.meta.dirname, '..', 'dist');
const require = createRequire(import.meta.url);
const fontFile = (pkg, file) => join(dirname(require.resolve(`${pkg}/package.json`)), 'files', file);

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const decode = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');

let text = '';
for (const page of walk(DIST).filter((p) => p.endsWith('.html'))) {
  const html = readFileSync(page, 'utf8')
    // JSON-LD is not shown; the module island is kept, as it writes text (weekday and month names).
    .replace(/<script type="application\/ld\+json"[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<head>[\s\S]*?<\/head>/, '');
  text += decode(html.replace(/<[^>]+>/g, ' '));
}
const chars = [...new Set(text)];
const ethiopic = chars.filter((c) => /[\u1200-\u139f\u2d80-\u2ddf\uab00-\uab2f]/u.test(c)).join('');
// Latin: what the pages use, plus basic punctuation and digits so small edits still render.
const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const latin = [
  ...new Set(ascii + chars.filter((c) => /[\u00a0-\u024f\u2010-\u2027\u20ac]/u.test(c)).join('')),
].join('');

mkdirSync(join(DIST, 'fonts'), { recursive: true });
const own = (file) => join(import.meta.dirname, '..', 'src', 'fonts', file);
const noto = fontFile(
  '@fontsource-variable/noto-sans-ethiopic',
  'noto-sans-ethiopic-ethiopic-wght-normal.woff2',
);
/** English pages show only these Amharic words: the driver's address and the language link. */
const { CLINIC } = await import('@yegna/shared');
const jobs = [
  ['ethiopic.woff2', noto, ethiopic + ' ፡።፣፤', [400, 700]],
  ['address.woff2', noto, [...new Set(CLINIC.address.am + 'አማርኛ')].join(''), [400, 700]],
  ['fredoka.woff2', own('fredoka.woff2'), latin, [500, 600]],
  ['nunito.woff2', own('nunito.woff2'), latin, [500, 700]],
];
for (const [name, source, glyphs, [min, max]] of jobs) {
  const out = await subsetFont(readFileSync(source), glyphs, {
    targetFormat: 'woff2',
    variationAxes: { wght: { min, max, default: min } },
  });
  writeFileSync(join(DIST, 'fonts', name), out);
  console.log(
    `fonts/${name.padEnd(14)} ${(out.byteLength / 1024).toFixed(1).padStart(6)} KB (${[...glyphs].length} characters)`,
  );
}

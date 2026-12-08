#!/usr/bin/env node
// announce-engine: faculty announcements -> documents -> rows -> events -> data.json
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchBinary } from '../src/http.js';
import { listPosts, mediaForPost } from '../src/sources/wordpress.js';
import { classifyKind, eventsFromText, dedupe, KIND_LABEL } from '../src/extract.js';
import { describeDocument } from '../src/documents.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(await fs.readFile(path.join(here, '../src/sources/faculties.json'), 'utf8'));

const arg = (name, def = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};

const USAGE = `announce-engine — faculty announcements into a data.json

  node bin/cli.js --source <id> [options]

  --source <id>            faculty id from src/sources/faculties.json
  --out <dir>              output directory (default ./out)
  --cache <dir>            page cache directory (default .cache, kept one hour)
  --max-docs <n>           documents read per post (default 10)
  --max-rows <n>           table rows kept per document (default 60)
  --max-announcements <n>  announcements kept (default 24)
  --events prose|table|off how dates are read (default prose)
  -h, --help               show this text

Needs poppler-utils (pdftotext, pdftoppm) and tesseract-ocr with Arabic.`;

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

// Reading documents is the whole point of the run, so a missing tool is said
// now, before any page is fetched, instead of failing halfway through.
for (const [bin, hint] of [['pdftotext', 'poppler-utils'], ['tesseract', 'tesseract-ocr + tesseract-ocr-ara']]) {
  try {
    execFileSync(bin, ['-v'], { stdio: 'ignore' });
  } catch {
    console.error(`[engine] ${bin} is missing. Install ${hint} first.`);
    process.exit(1);
  }
}

const sourceId = arg('source', registry[0].id);
const outDir = arg('out', './out');
const filesDir = path.join(outDir, 'files');
const cacheDir = arg('cache', '.cache');
const maxDocs = Number(arg('max-docs', '10'));
const maxRows = Number(arg('max-rows', '60'));
const maxAnnouncements = Number(arg('max-announcements', '24'));
const eventMode = arg('events', 'prose'); // prose | table | off

const faculty = registry.find((f) => f.id === sourceId);
if (!faculty) { console.error(`unknown source: ${sourceId}`); process.exit(1); }

const SKIP_DOC = /استمارة|خصوصية|لائحة|اللوائح|تحويل|كشف-طبي|مصروفات/i;
const SCHEDULE_HINT = /جدول|امتحان|اختبار|محاضر|لجان/;

function yearOf(text = '') {
  const m = text.match(/(20\d{2})\s*[/\-]\s*(20\d{2})/);
  if (m) return Number(m[2]);
  const m2 = text.match(/20\d{2}/);
  return m2 ? Number(m2[0]) : null;
}

const slug = (s, i) =>
  `${String(i + 1).padStart(2, '0')}-${s.replace(/[^\w\u0621-\u064a-]+/g, '-').slice(0, 40).replace(/-+$/, '')}`;

console.log(`[engine] source=${faculty.id} site=${faculty.site}`);
const posts = await listPosts(faculty.site, { ...faculty.options, cacheDir });
console.log(`[engine] posts: ${posts.length}`);

const filter = faculty.keywordFilter ? new RegExp(faculty.keywordFilter) : null;
const kindRank = (t) => (t === 'exams' ? 0 : t === 'lectures' ? 1 : t === 'committees' ? 2 : 3);
posts.sort((a, b) => {
  const ka = kindRank(classifyKind(a.title, a.text)), kb = kindRank(classifyKind(b.title, b.text));
  return ka - kb || (b.publishedAt || '').localeCompare(a.publishedAt || '');
});
// A single malformed percent-escape in a source URL used to abort the whole run.
function safeDecode(url) {
  try { return decodeURIComponent(String(url || '')); } catch { return String(url || ''); }
}

const announcements = [];
let docsUsed = 0;

for (const post of posts) {
  if (announcements.length >= maxAnnouncements) break;
  const kind = classifyKind(post.title, post.text);
  const relevant = !filter || filter.test(post.title);
  if (!relevant && kind === 'general' && post.documents.length === 0) continue;

  let docs = post.documents.filter((d) => !SKIP_DOC.test(safeDecode(d.url)));
  if (!docs.length && SCHEDULE_HINT.test(post.title)) {
    const media = await mediaForPost(faculty.site, post.id, { cacheDir });
    const usable = media.filter((d) => !SKIP_DOC.test(safeDecode(d.url)));
    // A post with a pile of images is a photo gallery, not a schedule.
    docs = usable.length > 4 ? usable.filter((d) => d.type === 'pdf') : usable;
  }
  docs = docs.sort((a, b) => (a.type === 'pdf' ? 0 : 1) - (b.type === 'pdf' ? 0 : 1)).slice(0, 2);

  const year = yearOf(post.title + ' ' + post.text);
  const documents = [];

  for (const doc of docs) {
    if (docsUsed >= maxDocs) break;
    const ext = doc.type === 'pdf' ? '.pdf' : (path.extname(new URL(doc.url).pathname) || '.jpg');
    const name = slug(post.title, announcements.length) + '-' + (documents.length + 1) + ext;
    const local = path.join(filesDir, name);
    try {
      await fetchBinary(doc.url, local, { cacheDir });
      const info = await describeDocument(local, { maxPages: 3 });
      docsUsed++;
      documents.push({
        url: doc.url,
        local: `files/${name}`,
        type: info.kind,
        pages: info.pages,
        ocr: info.ocr,
        rows: info.hasText ? info.rows.slice(0, maxRows) : [],
        events: dedupe([...(eventMode === 'table' ? (info.examEvents || []) : []), ...(eventMode === 'off' ? [] : eventsFromText(info.text, { year }))]).slice(0, 60),
      });
      console.log(`  doc ${name} pages=${info.pages} text=${info.hasText} rows=${info.hasText ? info.rows.length : 0}`);
    } catch (e) {
      console.log(`  ! doc failed ${doc.url}: ${e.message}`);
    }
  }

  announcements.push({
    id: post.id,
    title: post.title,
    publishedAt: post.publishedAt,
    url: post.url,
    kind,
    kindLabel: KIND_LABEL[kind],
    summary: post.summary,
    events: dedupe(eventsFromText(post.text, { year })),
    documents,
  });
}

const rank = (x) => (x.kind === 'exams' ? 0 : x.kind === 'lectures' ? 1 : x.kind === 'committees' ? 2 : 3);
announcements.sort((a, b) => rank(a) - rank(b) || (b.publishedAt || '').localeCompare(a.publishedAt || ''));

const allEvents = announcements.reduce(
  (n, a) => n + a.events.length + a.documents.reduce((m, d) => m + d.events.length, 0), 0);

const payload = {
  generatedAt: new Date().toISOString(),
  faculty: { id: faculty.id, name: faculty.name, short: faculty.short, site: faculty.site },
  counts: {
    announcements: announcements.length,
    documents: announcements.reduce((n, a) => n + a.documents.length, 0),
    events: allEvents,
  },
  announcements,
};

await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(path.join(outDir, 'data.json'), JSON.stringify(payload, null, 1), 'utf8');
console.log(`[engine] wrote ${outDir}/data.json announcements=${payload.counts.announcements} docs=${payload.counts.documents} events=${payload.counts.events}`);

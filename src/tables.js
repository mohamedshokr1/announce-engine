// Table recovery from positioned words: timetable grids (day x hour) and
// labelled tables (subject / day / date / time / hall).
import { dayOf, hourRange, norm } from './ar.js';

const TOL_Y = 5;

export function rowsByY(words, tol = TOL_Y) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(r.y - w.y) <= tol);
    if (row) { row.words.push(w); row.y = (row.y * row.words.length + w.y) / (row.words.length + 1); }
    else rows.push({ y: w.y, words: [w] });
  }
  return rows.sort((a, b) => a.y - b.y);
}

export function lineText(words) {
  return [...words].sort((a, b) => b.x - a.x).map((w) => w.text).join(' ');
}

// Rebuild a line as characters carrying x positions, so regex hits get a centre.
function charMap(words) {
  const sorted = [...words].sort((a, b) => b.x - a.x);
  let text = '';
  const xs = [];
  for (const w of sorted) {
    if (text) { text += ' '; xs.push(w.x); }
    for (const ch of w.text) { text += ch; xs.push(w.x); }
  }
  return { text, xs };
}

const HOUR = /(\d{1,2})(?::\d{2})?\s*[-–—]\s*(\d{1,2})(?::\d{2})?/g;

function headerColumns(row) {
  const { text, xs } = charMap(row.words);
  const cols = [];
  for (const m of text.matchAll(HOUR)) {
    const range = hourRange(m[0]);
    if (!range) continue;
    const centre = xs[m.index + Math.floor(m[0].length / 2)] ?? xs[m.index];
    cols.push({ ...range, x: centre });
  }
  cols.sort((a, b) => a.x - b.x);
  return cols;
}

const ROOM = /(فصل|مدرج|معمل|قاعه|قاعة|لجنه|لجنة)\s*([0-9]{1,3}|[أ-ي])?/;
const CODE = /\(\s*(\d{2,3})\s*([\u0621-\u064a]?)\s*\)/;
const DOCTOR = /(?:^|\s)(?:أ\.?\s*د\.?|ا\.?\s*د\.?|د\.?)\s*([\u0621-\u064a]+(?:\s+[\u0621-\u064a]+){0,2})/;

function parseCell(lines) {
  const raw = lines.join(' · ');
  const room = raw.match(ROOM);
  const code = raw.match(CODE);
  const doc = raw.match(DOCTOR);
  let subject = raw;
  if (code) subject = raw.slice(0, raw.indexOf(code[0])).trim() || raw;
  subject = subject.replace(ROOM, '').replace(DOCTOR, '').replace(/[·\s]+/g, ' ').trim();
  return {
    subject: subject || raw,
    code: code ? `${code[1]}${code[2] || ''}` : null,
    room: room ? `${room[1]} ${room[2] || ''}`.trim() : null,
    doctor: doc ? doc[1].trim() : null,
    raw,
  };
}

export function parseTimetable(words, { pageHeight = 0 } = {}) {
  const rows = rowsByY(words);
  const headerIdx = rows.findIndex((r) => headerColumns(r).length >= 3);
  if (headerIdx < 0) return null;
  const cols = headerColumns(rows[headerIdx]);
  const headerY = rows[headerIdx].y;

  const dayRows = [];
  for (const r of rows) {
    if (r.y <= headerY + 2) continue;
    const dayWord = r.words.find((w) => dayOf(w.text) !== null && norm(w.text).length <= 9);
    if (dayWord) dayRows.push({ y: r.y, day: dayOf(dayWord.text), labelX: dayWord.x });
  }
  if (!dayRows.length) return null;

  const rightEdge = Math.max(...dayRows.map((d) => d.labelX));
  const bounds = dayRows.map((d, i) => ({
    ...d,
    from: i === 0 ? headerY + 2 : d.y - 6,
    to: i + 1 < dayRows.length ? dayRows[i + 1].y - 6 : (pageHeight || d.y + 200),
  }));

  const cellWidth = cols.length > 1 ? Math.abs(cols[1].x - cols[0].x) : 60;
  const cells = new Map();
  for (const w of words) {
    if (w.y <= headerY + 2) continue;
    if (w.x > rightEdge - 4 && dayOf(w.text) !== null) continue;
    const band = bounds.find((b) => w.y >= b.from && w.y < b.to);
    if (!band) continue;
    let best = null;
    for (let i = 0; i < cols.length; i++) {
      const d = Math.abs(w.x - cols[i].x);
      if (d <= cellWidth * 0.62 && (!best || d < best.d)) best = { i, d };
    }
    if (!best) continue;
    const key = `${band.day}|${best.i}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(w);
  }

  const events = [];
  for (const [key, ws] of cells) {
    const [day, colIdx] = key.split('|').map(Number);
    const col = cols[colIdx];
    const lines = rowsByY(ws).map((r) => lineText(r.words)).filter(Boolean);
    if (!lines.length) continue;
    const cell = parseCell(lines);
    events.push({ day, start: col.start, end: col.end, ...cell });
  }
  return { columns: cols, events };
}

const LABELS = [
  ['subject', /الماده|المقرر|الدرس|اسم المقرر/],
  ['day', /^اليوم$|اليوم/],
  ['date', /التاريخ|تاريخ/],
  ['time', /الساعه|الزمن|التوقيت/],
  ['hall', /اللجنه|القاعه|المكان/],
  ['section', /السكشن|الشعبه|المجموعه|الفرقه|البرنامج/],
];

function bands(words, gap = 9) {
  const sorted = [...words].sort((a, b) => a.y - b.y);
  const out = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.y - last.to <= gap) { last.words.push(w); last.to = Math.max(last.to, w.y); }
    else out.push({ from: w.y, to: w.y, words: [w] });
  }
  return out;
}

// Tables whose first row names its columns (subject / day / date / time / hall).
export function parseLabelledTable(words) {
  const rows = rowsByY(words);
  let header = null, cols = null;
  for (const r of rows) {
    const found = [];
    for (const w of r.words) {
      const t = norm(w.text);
      const hit = LABELS.find(([, re]) => re.test(t));
      if (hit) found.push({ name: hit[0], x: w.x });
    }
    const names = new Set(found.map((f) => f.name));
    if (names.size >= 3) { header = r; cols = found; break; }
  }
  if (!header || !cols) return null;

  // Keep one column per name, at the mean x of its labels.
  const merged = [];
  for (const c of cols) {
    const existing = merged.find((m) => m.name === c.name);
    if (existing) existing.xs.push(c.x);
    else merged.push({ name: c.name, xs: [c.x] });
  }
  const columns = merged.map((m) => ({ name: m.name, x: m.xs.reduce((a, b) => a + b, 0) / m.xs.length }))
    .sort((a, b) => a.x - b.x);

  const body = words.filter((w) => w.y > header.y + 6);
  const out = [];
  for (const band of bands(body, 9)) {
    const rec = {};
    for (const w of band.words) {
      let best = null;
      for (const c of columns) {
        const d = Math.abs(w.x - c.x);
        if (!best || d < best.d) best = { c, d };
      }
      if (!best) continue;
      rec[best.c.name] = rec[best.c.name] ? `${rec[best.c.name]} ${w.text}` : w.text;
    }
    if (Object.keys(rec).length >= 2) out.push(rec);
  }
  return { columns: columns.map((c) => c.name), rows: out };
}

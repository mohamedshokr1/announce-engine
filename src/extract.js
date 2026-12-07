// Turn announcement prose and table lines into candidate events.
import { clean, cleanKeepSpaces, dateFromText, dayOf, dayName, foldDigits, norm, timeFromText } from './ar.js';

const KIND_RULES = [
  ['exams', /امتحان|امتحانات|جدول امتحان|اختبار|تخلفات|دور (يناير|مايو|اكتوبر|أكتوبر)/],
  ['lectures', /محاضر|جدول محاضرات|توزيع المحاضرات|جدول الدراسه|الجدول الدراسي/],
  ['committees', /لجان|لجنة|لجنه|مراقب|كنترول/],
];

export function classifyKind(title = '', text = '') {
  const t = norm(title) + ' ' + norm(text).slice(0, 400);
  for (const [kind, re] of KIND_RULES) if (re.test(t)) return kind;
  return 'general';
}

export const KIND_LABEL = {
  exams: 'جداول الامتحانات',
  lectures: 'المحاضرات',
  committees: 'اللجان',
  general: 'إعلانات عامة',
};

// A sentence like "امتحان مادة الجيولوجيا يوم الأحد الموافق 22/1/2026 الساعة 9 صباحاً بلجنة 4"
const TIME_WORDS = /(?:الساعة|الساعه)\s*([\d٠-٩]{1,2})(?::([\d٠-٩]{2}))?\s*(صباحا|صباحاً|مساء|مساءً)?/;

export function eventsFromText(text, { year = null } = {}) {
  const lines = String(text).split('\n').map((l) => clean(l)).filter(Boolean);
  const out = [];
  for (const line of lines) {
    const date = dateFromText(line, year);
    const time = timeFromText(line);
    const dayHit = [...line.matchAll(/السبت|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة/g)][0];
    if (!date && !time) continue;
    if (!dayHit && !date) continue;
    const subject = subjectFromLine(line);
    if (!subject) continue;
    out.push({
      subject,
      day: dayHit ? dayName(dayOf(dayHit[0])) : date ? dayName(new Date(date + 'T00:00:00').getDay()) : null,
      date,
      start: time,
      end: null,
      hall: hallFromLine(line),
      section: sectionFromLine(line),
      confidence: date && time ? 'medium' : 'low',
      source: 'text',
    });
  }
  return dedupe(out);
}

function subjectFromLine(line) {
  const m = line.match(/(?:مادة|مقرر|امتحان)\s+([^,،.:؛]{3,60})/);
  if (m) return m[1].replace(/\s+(يوم|الموافق|الساعة|الساعه).*$/, '').trim();
  const code = line.match(/([\u0621-\u064a][\u0621-\u064a\s]{2,40})\s*\(\s*(\d{2,3})\s*([\u0621-\u064a]?)\s*\)/);
  if (code) return `${code[1].trim()} (${code[2]}${code[3] || ''})`;
  return null;
}

function hallFromLine(line) {
  const m = line.match(/(?:لجنة|لجنه|قاعة|قاعه|مدرج|معمل|فصل)\s*([\d\u0660-\u0669]{1,3}|[أ-ي])?/);
  return m ? `${m[1] ? m[0] : m[0]}`.trim() : null;
}

function sectionFromLine(line) {
  const m = line.match(/(?:الفرقة|فرقة|سكشن|شعبة|شعبه|مجموعة|مجموعه)\s*([\u0621-\u064a\d]+(?:\s[\u0621-\u064a]+)?)/);
  return m ? m[0].trim() : null;
}

export function dedupe(events) {
  const seen = new Set();
  return events.filter((e) => {
    const k = [e.subject, e.date, e.start, e.hall].join('|');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Split a fixed-width table line into cells (pdftotext -layout keeps alignment).
export function layoutRows(text) {
  const rows = [];
  for (const raw of String(text).split('\n')) {
    const line = clean(raw);
    if (!line || line.length < 4) continue;
    const cells = line.split(/\s{3,}/).map((c) => c.trim()).filter(Boolean);
    rows.push(cells);
  }
  return rows;
}

// Exam schedules laid out as "day / subjects / date" rows: each date line closes
// the row above it. Column headers give the section names.
const DAY_ONLY = /^(السبت|الاحد|الأحد|الاثنين|الإثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعه|الجمعة|السيت)\s*$/;

function cells(line) {
  return line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
}

const HOUR_WORDS = { التاسعه: 9, العاشره: 10, الحاديه: 11, الثانيه: 12, الواحده: 1 };

export function examRowsFromLayout(text) {
  const lines = String(text).split('\n').map((l) => cleanKeepSpaces(l).trim()).filter((l) => l.length > 2);
  const out = { sections: null, halls: null, start: null, rows: [] };
  const HEADERISH = /جامعة|كليه العلوم|كلية العلوم|عميد|وكيل|شئون|ملاحظه|ملاحظة|الشعبه|الشعبة|الاماكن|الأماكن|الفرقه|الفرقة|طالب\)|طلاب/;
  let buffer = [];
  let lastDay = null;
  for (const line of lines) {
    const n = norm(line);
    if (/الشعبه|الشعبة/.test(line)) { out.sections = cells(line).filter((c) => !/الشعبه|الشعبة/.test(c)); continue; }
    if (/الاماكن|الأماكن/.test(line)) { out.halls = cells(line).filter((c) => !/الاماكن|الأماكن/.test(c)); continue; }
    const tw = n.match(/الساعه\s*(التاسعه|العاشره|الحاديه|الثانيه|الواحده)/);
    if (tw) { out.start = String(HOUR_WORDS[tw[1]] ?? 9).padStart(2, '0') + ':00'; continue; }
    if (DAY_ONLY.test(line)) { lastDay = line; continue; }
    let m = line.match(/(\d{4})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,2})/);
    let date = null;
    if (m && +m[2] >= 1 && +m[2] <= 12) date = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    else {
      m = line.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/);
      if (m && +m[2] >= 1 && +m[2] <= 12) date = `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    }
    if (date) {
      const rowCells = buffer.flatMap(cells).filter((c) => /[\u0621-\u064a]/.test(c));
      if (rowCells.length) out.rows.push({ date, day: lastDay, cells: rowCells });
      buffer = [];
      lastDay = null;
      continue;
    }
    if (!HEADERISH.test(line)) buffer.push(line);
  }
  return out;
}

export function eventsFromExamRows(parsed) {
  const events = [];
  for (const row of parsed.rows) {
    row.cells.forEach((cell, i) => {
      const code = cell.match(/\(\s*(\d{2,3})\s*([\u0621-\u064a]?)\s*\)/);
      if (cell.length < 6) return;
      if (/شعبه|شعبة|طالب|مدرج|فصل|الاماكن|الأماكن|جامعة|كلية|الفرقه|الفرقة|دور |عميد|وكيل/.test(cell)) return;
      events.push({
        subject: cell,
        day: row.day,
        date: row.date,
        start: parsed.start,
        end: null,
        hall: parsed.halls?.[i] ?? null,
        section: parsed.sections?.[i] ?? null,
        code: code ? `${code[1]}${code[2] || ''}` : null,
        confidence: 'medium',
        source: 'table',
      });
    });
  }
  return dedupe(events);
}

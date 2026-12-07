// Arabic text helpers: normalization, digit folding, day/time parsing.

const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\u061c]/g;

export function clean(s = '') {
  // NFKC folds Arabic presentation forms (ﻗﺴﻢ) back to base letters (قسم).
  return s.normalize('NFKC').replace(BIDI, '').replace(TASHKEEL, '').replace(/\s+/g, ' ').trim();
}

export function cleanKeepSpaces(s = '') {
  return s.normalize('NFKC').replace(BIDI, '').replace(TASHKEEL, '').replace(/[ \t]+$/gm, '');
}

export function foldDigits(s = '') {
  return s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
          .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function foldAlef(s = '') {
  return s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
}

export function norm(s = '') {
  return foldAlef(foldDigits(clean(s)));
}

// Reverse a visually-ordered word back to logical order, keeping numeric runs
// (which PDFs store in reading order) intact.
const NUMRUN = /[0-9\u0660-\u0669\u06f0-\u06f9][0-9\u0660-\u0669\u06f0-\u06f9\-\/:.]*/g;
export function reverseVisual(s = '') {
  const units = [];
  let i = 0;
  while (i < s.length) {
    NUMRUN.lastIndex = i;
    const m = NUMRUN.exec(s);
    if (m && m.index === i) { units.push(m[0]); i += m[0].length; }
    else { units.push(s[i]); i += 1; }
  }
  return units.reverse().join('');
}

// Words pulled out of PDFs that stored glyphs in visual order come out
// character-reversed. Detect that once per document instead of per word.
const COMMON = [
  'قسم','كلية','جامعة','جدول','اليوم','الزمن','المقرر','الفرقة','المادة','الساعة','الامتحان',
  'امتحانات','محاضرات','التاريخ','اللجنة','القاعة','الشعبة','المجموعة','الاسبوع','ايام','الساعات',
  'شئون','الطالب','الطلاب','مكتب','الفصل','الدراسي','العام','الجامعي','دور','ملاحظة','اعلان','هام',
  'استاذ','المعيد','رئيس','عميد','الكلية','وكيل','التعليم','مدرج','فصل','معمل','علوم','العلوم','شعبة',
];

// Some PDFs store Arabic glyphs in visual order, so every word comes out
// character-reversed. Decide once per document: real Arabic is full of words
// starting with the article "ال" and ending in "ة"; reversed text puts those
// markers at the other end.
export function looksReversed(sampleText = '') {
  const words = sampleText.split(/\s+/).map((w) => w.replace(/[^\u0621-\u064a]/g, '')).filter((w) => w.length > 2);
  let fwd = 0, rev = 0;
  for (const w of words) {
    if (w.startsWith('ال')) fwd += 2;
    if (w.endsWith('ة')) fwd += 1;
    if (w.endsWith('لا')) rev += 2;
    if (w.startsWith('ة')) rev += 1;
  }
  return rev > fwd;
}

export const DAYS = [
  { idx: 6, names: ['السبت', 'سبت'] },
  { idx: 0, names: ['الاحد', 'احد'] },
  { idx: 1, names: ['الاثنين', 'الاتنين', 'اثنين'] },
  { idx: 2, names: ['الثلاثاء', 'ثلاثاء'] },
  { idx: 3, names: ['الاربعاء', 'اربعاء'] },
  { idx: 4, names: ['الخميس', 'خميس'] },
  { idx: 5, names: ['الجمعه', 'جمعه'] },
];

export function dayOf(token = '') {
  const t = norm(token).replace(/[^\u0621-\u064a]/g, '');
  if (!t) return null;
  for (const d of DAYS) {
    if (d.names.some((n) => t === n || t.startsWith(n))) return d.idx;
  }
  return null;
}

export function dayName(idx) {
  return ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][idx] ?? '';
}

// "9-10" / "9 - 10" / "9:00-10:00" -> {start:"09:00", end:"10:00"}
export function hourRange(text) {
  const m = foldDigits(text).match(/(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?/);
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[3]);
  if (!(start >= 1 && start <= 12) || !(end >= 1 && end <= 12)) return null;
  return { start: to24(start), end: to24(end) };
}

function to24(h) {
  // Faculty timetables run from morning to late afternoon; 1-7 means 13:00-19:00.
  const hour = h >= 1 && h <= 7 ? h + 12 : h;
  return String(hour).padStart(2, '0') + ':00';
}

const WORDS_NUM = {
  الاولي: 1, الاولى: 1, اولي: 1, الثانيه: 2, الثانيه2: 2, الثالثه: 3, الرابعه: 4, الخامسه: 5,
};
export function yearNumber(text = '') {
  const t = norm(text);
  const m = t.match(/الفرقه\s*(الاولي|الاولى|اولي|الثانيه|الثالثه|الرابعه|الخامسه)/);
  if (m) return WORDS_NUM[m[1]] ?? null;
  const d = t.match(/الفرقه\s*(\d)/);
  return d ? Number(d[1]) : null;
}

export function dateFromText(text = '', fallbackYear = null) {
  const t = foldDigits(text);
  let m = t.match(/(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})/);
  if (m) {
    const [, d, mo, y] = m.map(Number);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return iso(y, mo, d);
  }
  m = t.match(/(\d{4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  if (fallbackYear) {
    m = t.match(/(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?!\s*[/\-.]\s*\d)/);
    if (m) return iso(fallbackYear, Number(m[2]), Number(m[1]));
  }
  return null;
}

function iso(y, mo, d) {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function timeFromText(text = '') {
  const t = foldDigits(text);
  let m = t.match(/(?:الساعه|الساعة)\s*(\d{1,2})(?::(\d{2}))?\s*(صباحا|صباحاً|مساء|مساءً)?/);
  if (m) {
    let h = Number(m[1]);
    if (/مساء/.test(m[3] || '') && h < 12) h += 12;
    if (/صباح/.test(m[3] || '') && h === 12) h = 0;
    return String(h).padStart(2, '0') + ':' + (m[2] || '00');
  }
  m = t.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m) return String(Number(m[1])).padStart(2, '0') + ':' + m[2];
  return null;
}

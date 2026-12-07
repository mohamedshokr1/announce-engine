// Thin wrappers over poppler-utils + tesseract. No npm dependencies.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clean, foldDigits, looksReversed, reverseVisual } from './ar.js';

const run = promisify(execFile);

async function has(bin) {
  try { await run(bin, ['-v'], { timeout: 10000 }); return true; } catch { return false; }
}

export const caps = {
  pdftotext: await has('pdftotext'),
  pdftoppm: await has('pdftoppm'),
  tesseract: await has('tesseract'),
};

export async function pageCount(file) {
  const { stdout } = await run('pdfinfo', [file], { maxBuffer: 1 << 20 });
  const m = stdout.match(/Pages:\s+(\d+)/);
  return m ? Number(m[1]) : 0;
}

export async function pageText(file, page) {
  const { stdout } = await run('pdftotext', ['-f', String(page), '-l', String(page), '-layout', file, '-'], { maxBuffer: 1 << 24 });
  return stdout;
}

// Words with coordinates. pdfwords are reversed when the PDF stores visual-order glyphs.
export async function pageWords(file, page) {
  const { stdout } = await run('pdftotext', ['-f', String(page), '-l', String(page), '-bbox-layout', file, '-'], { maxBuffer: 1 << 24 });
  const raw = [...stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/word>/g)]
    .map((m) => ({
      x0: Number(m[1]), y0: Number(m[2]), x1: Number(m[3]), y1: Number(m[4]),
      text: m[5].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'),
    }));
  const sample = raw.map((w) => w.text).join(' ');
  const reversed = looksReversed(sample);
  const words = raw.map((w) => ({
    ...w,
    text: clean(reversed ? reverseVisual(w.text) : w.text),
    x: (w.x0 + w.x1) / 2,
    y: (w.y0 + w.y1) / 2,
  })).filter((w) => w.text.length);
  return { words, reversed };
}

export async function renderPage(file, page, dpi = 300) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ae-'));
  const prefix = path.join(dir, 'p');
  await run('pdftoppm', ['-f', String(page), '-l', String(page), '-r', String(dpi), '-gray', '-png', file, prefix], { timeout: 120000 });
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.png')).sort();
  return path.join(dir, files[0]);
}

export async function ocr(imagePath, langs = 'ara+eng') {
  const { stdout } = await run('tesseract', [imagePath, 'stdout', '-l', langs, '--psm', '6'], {
    timeout: 180000, maxBuffer: 1 << 24,
  });
  return stdout.split('\n').map((l) => clean(foldDigits(l))).filter(Boolean);
}

export async function ocrPdf(file, { pages = null, dpi = 300, langs = 'ara+eng' } = {}) {
  const total = await pageCount(file);
  const list = pages ?? Array.from({ length: total }, (_, i) => i + 1);
  const out = [];
  for (const p of list) {
    const png = await renderPage(file, p, dpi);
    out.push({ page: p, lines: await ocr(png, langs) });
  }
  return out;
}

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';
import { pageCount, pageText, caps, ocrPdf } from './pdf.js';
import { layoutRows, examRowsFromLayout, eventsFromExamRows } from './extract.js';

const run = promisify(execFile);

export async function describeDocument(file, { ocr = true, maxPages = 4 } = {}) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pdf') {
    const pages = await pageCount(file);
    let text = '';
    if (caps.pdftotext) {
      for (let p = 1; p <= Math.min(pages, maxPages); p++) text += (await pageText(file, p)) + '\n\f\n';
    }
    const hasText = text.replace(/[\s\f]/g, '').length > 40;
    let rows = layoutRows(text);
    let ocrLines = [];
    if (!hasText && ocr && caps.tesseract && caps.pdftoppm) {
      const out = await ocrPdf(file, { pages: [1, 2].slice(0, Math.min(2, pages)) });
      ocrLines = out.flatMap((o) => o.lines);
      rows = ocrLines.map((l) => [l]);
    }
    const parsed = hasText ? examRowsFromLayout(text) : null;
    return {
      kind: 'pdf', pages, hasText,
      text: hasText ? text : ocrLines.join('\n'),
      rows,
      ocr: !hasText,
      examEvents: parsed ? eventsFromExamRows(parsed) : [],
    };
  }
  if (/\.(jpe?g|png)$/i.test(ext)) {
    let lines = [];
    if (ocr && caps.tesseract) {
      try {
        const { stdout } = await run('tesseract', [file, 'stdout', '-l', 'ara+eng', '--psm', '6'], { timeout: 180000, maxBuffer: 1 << 24 });
        lines = stdout.split('\n').map((l) => l.trim()).filter(Boolean);
      } catch { lines = []; }
    }
    return { kind: 'image', pages: 1, hasText: false, text: lines.join('\n'), rows: lines.map((l) => [l]), ocr: true };
  }
  return { kind: 'other', pages: 0, hasText: false, text: '', rows: [], ocr: false };
}

export async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }

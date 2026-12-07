import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36';

export async function fetchText(url, { cacheDir = '.cache', tries = 3 } = {}) {
  const key = crypto.createHash('sha1').update(url).digest('hex');
  const file = path.join(cacheDir, key + '.txt');
  try { return await fs.readFile(file, 'utf8'); } catch {}
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'ar,en' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      await fs.mkdir(cacheDir, { recursive: true });
      await fs.writeFile(file, text);
      return text;
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 800 * (i + 1))); }
  }
  throw last;
}

export async function fetchBinary(url, dest, { cacheDir = '.cache' } = {}) {
  try { const st = await fs.stat(dest); if (st.size > 1000) return dest; } catch {}
  const key = crypto.createHash('sha1').update(url).digest('hex');
  const cached = path.join(cacheDir, key + '.bin');
  try {
    const buf = await fs.readFile(cached);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buf);
    return dest;
  } catch {}
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(cached, buf);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buf);
  return dest;
}

// WordPress REST adapter: works for any faculty site running WP with the API open.
import { fetchText } from '../http.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#039': "'", nbsp: ' ' };

export function decode(html = '') {
  return html
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z#0-9]+);/gi, (m, k) => ENT[k] ?? m);
}

export function stripTags(html = '') {
  return decode(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function docLinks(html = '', base = '') {
  const out = new Map();
  for (const m of html.matchAll(/href="([^"]+\.(?:pdf|jpe?g|png))"/gi)) {
    const url = new URL(decode(m[1]), base).toString();
    const type = /\.pdf$/i.test(url) ? 'pdf' : 'image';
    out.set(url, type);
  }
  return [...out].map(([url, type]) => ({ url, type }));
}

export async function listPosts(base, { perPage = 60, pages = 1, search = null, cacheDir = '.cache' } = {}) {
  const posts = [];
  for (let p = 1; p <= pages; p++) {
    const q = new URL('/wp-json/wp/v2/posts', base);
    q.searchParams.set('per_page', String(perPage));
    q.searchParams.set('page', String(p));
    q.searchParams.set('_fields', 'id,date,link,title,content,excerpt');
    if (search) q.searchParams.set('search', search);
    const text = await fetchText(q.toString(), { cacheDir });
    const batch = JSON.parse(text);
    if (!Array.isArray(batch) || !batch.length) break;
    posts.push(...batch);
  }
  return posts.map((p) => ({
    id: `wp-${p.id}`,
    title: stripTags(p.title?.rendered || ''),
    publishedAt: (p.date || '').slice(0, 10),
    url: p.link,
    text: stripTags(p.content?.rendered || ''),
    summary: stripTags(p.excerpt?.rendered || '').slice(0, 240),
    documents: docLinks(p.content?.rendered || '', base),
  }));
}

export async function mediaForPost(base, postId, { cacheDir = '.cache' } = {}) {
  const q = new URL('/wp-json/wp/v2/media', base);
  q.searchParams.set('parent', String(String(postId).replace('wp-', '')));
  q.searchParams.set('per_page', '20');
  q.searchParams.set('_fields', 'id,source_url,mime_type');
  try {
    const batch = JSON.parse(await fetchText(q.toString(), { cacheDir }));
    return (Array.isArray(batch) ? batch : [])
      .filter((m) => /\.(pdf|jpe?g|png)$/i.test(m.source_url || ''))
      .map((m) => ({ url: m.source_url, type: /\.pdf$/i.test(m.source_url) ? 'pdf' : 'image' }));
  } catch { return []; }
}

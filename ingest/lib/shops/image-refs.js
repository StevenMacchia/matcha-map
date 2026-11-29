// Which logo and photo files a shop or pop-up brand has, read from data/shop-images.json (written by ingest/shops-images.js).
// A reference is returned only when the file exists on disk, so a card never points at a missing picture, and never for a shop
// or brand on data/shop-images-blocked.json (a takedown). Used by ingest/lib/site-shops.js, tools and the runner itself.
//
//   shopImageRefs(root) -> { shops: Map(id -> refs), brands: Map(handle -> refs) }
//   refs: { logo?: "<sha12>.logo.webp", photo?: "<sha12>.webp", thumb?: "t/<sha12>.webp",
//           credit: { page_url, host, fetched_at } }   (the credit is for the photo, else the logo)
import fs from "node:fs";
import path from "node:path";

export const IMG_DIR = "site/img/shops";
export const DATA = "data/shop-images.json";
export const BLOCKED = "data/shop-images-blocked.json";

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
export const readDoc = (root = ".") => readJson(path.join(root, DATA), null) || { pages: {}, shops: {}, brands: {}, defaults: {} };
export const readBlocked = (root = ".") => readJson(path.join(root, BLOCKED), null) || { shops: {}, brands: {}, hosts: {} };

function refsFor(page, root) {
  if (!page) return null;
  const dir = path.join(root, IMG_DIR), has = (f) => !!f && fs.existsSync(path.join(dir, f));
  const o = {};
  if (page.logo && has(page.logo.file)) o.logo = page.logo.file;
  if (page.photo && has(page.photo.file)) {
    o.photo = page.photo.file;
    if (page.photo.thumb && has(page.photo.thumb)) o.thumb = page.photo.thumb;
  }
  if (!o.logo && !o.photo) return null;
  const src = o.photo ? page.photo : page.logo;
  o.credit = { page_url: src.page_url, host: page.host, fetched_at: String(src.fetched_at || "").slice(0, 10) };
  return o;
}

export function shopImageRefs(root = ".") {
  const doc = readDoc(root), blocked = readBlocked(root);
  const out = { shops: new Map(), brands: new Map() };
  const hostBlocked = (page) => !!(page && blocked.hosts && blocked.hosts[page.host]);
  for (const [id, url] of Object.entries(doc.shops || {})) {
    if (blocked.shops && blocked.shops[id]) continue;
    const page = (doc.pages || {})[url];
    if (hostBlocked(page)) continue;
    const r = refsFor(page, root);
    if (r) out.shops.set(id, r);
  }
  for (const [handle, url] of Object.entries(doc.brands || {})) {
    if (blocked.brands && blocked.brands[handle]) continue;
    const page = (doc.pages || {})[url];
    if (hostBlocked(page)) continue;
    const r = refsFor(page, root);
    if (r) out.brands.set(handle, r);
  }
  return out;
}

// Every file name a page entry points at (for pruning).
export function filesOf(page) {
  const f = [];
  if (page && page.logo && page.logo.file) f.push(page.logo.file);
  if (page && page.photo) { if (page.photo.file) f.push(page.photo.file); if (page.photo.thumb) f.push(page.photo.thumb); }
  return f;
}

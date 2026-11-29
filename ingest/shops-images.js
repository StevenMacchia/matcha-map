// npm run shops:images: a logo and a photo for each US shop and pop-up brand from its OWN website (docs/IMAGES.md).
// Per distinct page address: one GET of the home page (robots.txt respected, one request per host at a time with a gap, a per-run cap),
// pick a logo and a photo (ingest/lib/shops/images.js), download each, redraw it as WebP with the headless Chrome the other image
// tools use, and keep it by content: site/img/shops/<sha12>.webp (photo, 560 px), <sha12>.logo.webp (logo, 192 px), t/<sha12>.webp
// (photo thumb, 160 px). Originals are never written. Every asset is recorded in data/shop-images.json with its source address,
// page, fetch date, size and sha; a takedown list (data/shop-images-blocked.json) is honoured. Then the slim shop files are rebuilt
// (they carry `images` only for files that exist).
//
//   npm run shops:images -- [--kind shops|brands|all] [--state CA,NY] [--limit 150] [--minutes 0] [--gap 3000] [--workers 4]
//                           [--dry] [--force] [--root <dir>] [--no-site]
//   --dry    prints what would be fetched (counts by state, the first addresses) and touches nothing.
//   --force  ignores the 30-day skip.   --retry-errors  reads again, now, the pages whose last read failed (a 429 or a timeout).
// A page read fewer than 30 days ago is skipped (3 days when the read failed).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createFetcher, UA } from "./lib/fetch.js";
import { readSiteShops, buildSiteShops } from "./lib/site-shops.js";
import { isUS } from "./lib/country.js";
import { applyOwnPictures } from "./lib/enrich/brands.js";
import {
  candidates, rejectUrl, judge, sniff, svgOk, shaOf, sha12, brandOf, hostOf, ownSite, isFresh, sharedShas, logoLike, squareSmall, MAX_TRY,
} from "./lib/shops/images.js";
import { IMG_DIR, DATA, BLOCKED, readDoc, readBlocked, shopImageRefs, filesOf } from "./lib/shops/image-refs.js";

export const LIMIT = 150;
export const MAX_PAGE_BYTES = 1.5 * 1024 * 1024;
export const MAX_IMG_BYTES = 8 * 1024 * 1024;
const SIZES = { photo: { maxW: 560, quality: 0.78, flatten: true }, logo: { maxW: 192, quality: 0.82, flatten: false }, thumb: { maxW: 200, quality: 0.7, flatten: true } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date();

// ---- who to look at ----------------------------------------------------------------------------------------------
// -> [{ page, kind: "shop"|"brand", ids: [...], state }] ordered: states by shop count (largest first), then the pages that serve most rows.
export function workList({ root = ".", kind = "shops", states = null } = {}) {
  const pages = new Map();
  const put = (page, k, id, state) => {
    let e = pages.get(page);
    if (!e) pages.set(page, (e = { page, kind: k, ids: [], state: "_", states: {} }));
    e.ids.push(id);
    e.states[state || "_"] = (e.states[state || "_"] || 0) + 1;
  };
  if (kind === "shops" || kind === "all") {
    for (const s of readSiteShops(root).shops) {
      if (!isUS(s) || !s.website || !ownSite(s.website)) continue;
      const page = cleanPage(s.website);
      if (page) put(page, "shop", s.id, s.state);
    }
  }
  if (kind === "brands" || kind === "all") {
    let b = [];
    try { b = JSON.parse(fs.readFileSync(path.join(root, "site", "data", "brands.json"), "utf8")).brands || []; } catch { /* none */ }
    for (const x of b) {
      if (!x.handle || !x.website || !ownSite(x.website)) continue;
      const page = cleanPage(x.website);
      if (page) put(page, "brand", x.handle, x.home_state);
    }
  }
  // a chain's page serves shops in many states: it belongs to the state where it serves most, and is read in any batch that names one of its states
  for (const e of pages.values()) e.state = Object.entries(e.states).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  const perState = new Map();
  for (const e of pages.values()) if (e.kind === "shop") for (const [st, n] of Object.entries(e.states)) perState.set(st, (perState.get(st) || 0) + n);
  let list = [...pages.values()];
  if (states) list = list.filter((e) => e.kind === "shop" && states.some((st) => e.states[st]));
  return list.sort((a, b) => (a.kind === "brand") - (b.kind === "brand") || (perState.get(b.state) || 0) - (perState.get(a.state) || 0) || a.state.localeCompare(b.state) || b.ids.length - a.ids.length || a.page.localeCompare(b.page));
}
// The page address one site is read at: https, no fragment, no tracking query.
export function cleanPage(u) {
  try {
    const x = new URL(String(u).trim());
    if (!/^https?:$/.test(x.protocol)) return "";
    x.hash = "";
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|y_source)/i.test(k)) x.searchParams.delete(k);
    return x.href;
  } catch { return ""; }
}

// ---- one request per host at a time, with a gap ------------------------------------------------------------------
export function hostQueue(gapMs) {
  const tail = new Map(), last = new Map();
  return (host, fn) => {
    const prev = tail.get(host) || Promise.resolve();
    const run = prev.then(async () => {
      const wait = (last.get(host) || 0) + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      try { return await fn(); } finally { last.set(host, Date.now()); }
    });
    tail.set(host, run.catch(() => {}));
    return run;
  };
}

// ---- network -----------------------------------------------------------------------------------------------------
async function readBody(res, cap, truncate = false) {
  const chunks = []; let n = 0;
  for await (const ch of res.body) {
    n += ch.length;
    if (n > cap) { if (truncate) { chunks.push(ch); break; } throw new Error("too big"); }
    chunks.push(ch);
  }
  return Buffer.concat(chunks);
}
async function getPage(url, ctx) {
  if (ctx.fetcher && ctx.fetcher.allowed && !(await ctx.fetcher.allowed(url))) return { robots: true };
  const host = hostOf(url);
  return ctx.queue(host, async () => {
    const res = await ctx.fetchFn(url, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { error: "HTTP " + res.status };
    const type = String(res.headers.get("content-type") || "");
    if (type && !/html|xml/i.test(type)) return { error: "not a web page" };
    const buf = await readBody(res, MAX_PAGE_BYTES, true); // the tags are in the first part of a big page
    return { html: buf.toString("utf8"), final: res.url || url };
  });
}
async function getImage(url, ctx) {
  let cur = url;
  for (let hop = 0; hop <= 3; hop++) {
    const bad = rejectUrl(cur);
    if (bad && hop > 0) throw new Error(bad);
    if (ctx.fetcher && ctx.fetcher.allowed && !(await ctx.fetcher.allowed(cur))) throw new Error("blocked by robots.txt");
    const res = await ctx.queue(hostOf(cur), () => ctx.fetchFn(cur, { headers: { "User-Agent": UA, Accept: "image/webp,image/png,image/jpeg,image/svg+xml,*/*;q=0.5" }, redirect: "manual", signal: AbortSignal.timeout(20000) }));
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { cur = new URL(res.headers.get("location"), cur).href; continue; }
    if (!res.ok) throw new Error("HTTP " + res.status);
    if (Number(res.headers.get("content-length") || 0) > MAX_IMG_BYTES) throw new Error("over 8 MB");
    return { buf: await readBody(res, MAX_IMG_BYTES), final: cur };
  }
  throw new Error("too many redirects");
}

// ---- one page ----------------------------------------------------------------------------------------------------
// -> the entry for data/shop-images.json. ctx: { root, fetchFn, fetcher, queue, encoder() -> Promise<{webp}>, doc, stats, at }
export async function readPage(pageUrl, ctx) {
  const at = ctx.at().toISOString();
  const entry = { host: hostOf(pageUrl), brand: brandOf(pageUrl), fetched_at: at, status: "ok", logo: null, photo: null, rejected: [] };
  const reject = (kind, url, reason) => { entry.rejected.push({ kind, url, reason }); ctx.stats.rejected[reason] = (ctx.stats.rejected[reason] || 0) + 1; };
  let page;
  try { page = await getPage(pageUrl, ctx); } catch (e) { entry.status = "error: " + String(e.message || e).slice(0, 80); ctx.stats.errors++; return entry; }
  if (page.robots) { entry.status = "robots"; ctx.stats.robots++; return entry; }
  if (page.error) { entry.status = "error: " + page.error; ctx.stats.errors++; return entry; }
  if (!ownSite(page.final)) { entry.status = "social"; ctx.stats.social++; return entry; }
  const { logos, photos } = candidates(page.html, page.final);
  for (const kind of ["logo", "photo"]) {
    const list = kind === "logo" ? logos : photos;
    let tried = 0, suspect = null;
    for (const c of list) {
      const bad = rejectUrl(c.url, kind);
      if (bad) { reject(kind, c.url, bad); continue; }
      if (tried++ >= MAX_TRY) break;
      const got = await tryAsset(kind, c, pageUrl, entry, ctx).catch((e) => ({ reason: String(e.message || e).slice(0, 60) }));
      if (got.asset) { entry[kind] = got.asset; break; }
      // a square or nearly square picture under 800 px wide is the shape of a logo: another candidate goes first, this one only if none does
      if (got.suspect) { suspect = suspect || { c, pre: got.suspect }; continue; }
      reject(kind, c.url, got.reason);
    }
    if (kind === "photo" && !entry.photo && suspect) {
      const got = await tryAsset(kind, suspect.c, pageUrl, entry, ctx, suspect.pre).catch((e) => ({ reason: String(e.message || e).slice(0, 60) }));
      if (got.asset) entry.photo = got.asset; else reject(kind, suspect.c.url, got.reason);
    }
  }
  if (!entry.logo && !entry.photo) entry.status = "no-assets";
  return entry;
}

// pre: { buf } of a picture already downloaded and set aside as a suspect (square and small), tried again when nothing else passed.
async function tryAsset(kind, cand, pageUrl, entry, ctx, pre = null) {
  if (kind === "photo" && !pre && entry.logo && entry.logo.source_url === cand.url) return { reason: "photo is the logo" };
  const { buf } = pre || await getImage(cand.url, ctx);
  const head = sniff(buf);
  if (!head) return { reason: "not a picture" };
  if (head.ext === "svg") { if (kind !== "logo") return { reason: "svg" }; const bad = svgOk(buf); if (bad) return { reason: bad }; }
  const why = judge(kind, { ...head, bytes: buf.length });
  if (why) return { reason: why };
  const sha = shaOf(buf), key = kind + ":" + sha;
  if (ctx.doc.defaults && ctx.doc.defaults[key]) return { reason: "same picture under different brands" };
  if (kind === "photo" && entry.logo && entry.logo.sha === sha) return { reason: "photo is the logo" };
  if (kind === "photo" && !pre && squareSmall(head)) return { suspect: { buf }, reason: "near-square and small" };
  const dir = path.join(ctx.root, IMG_DIR), name = sha12(sha) + (kind === "logo" ? ".logo.webp" : ".webp"), thumb = kind === "photo" ? "t/" + sha12(sha) + ".webp" : null;
  const have = fs.existsSync(path.join(dir, name)) && (!thumb || fs.existsSync(path.join(dir, thumb)));
  let width, height, bytes;
  if (have) {
    const h = sniff(fs.readFileSync(path.join(dir, name))) || {};
    if (kind === "photo") { const look = await (await ctx.encoder()).look(fs.readFileSync(path.join(dir, name)), "webp"); if (logoLike(look)) return { reason: "looks like a logo" }; }
    width = h.width; height = h.height; bytes = fs.statSync(path.join(dir, name)).size;
    ctx.stats.reused++;
  } else {
    const enc = await ctx.encoder();
    const out = await enc.webp(buf, head.ext, { ...SIZES[kind], hint: head });
    if (!out) return { reason: "could not redraw" };
    if (out.flat != null && out.flat < (kind === "photo" ? 6 : 1.5)) return { reason: "flat colour" };
    if (kind === "photo" && logoLike(out.sample)) return { reason: "looks like a logo" };
    fs.mkdirSync(path.join(dir, "t"), { recursive: true });
    fs.writeFileSync(path.join(dir, name), out.buf);
    width = out.width; height = out.height; bytes = out.buf.length; ctx.stats.bytes += bytes; ctx.stats.files++;
    if (thumb) {
      const t = await enc.webp(buf, head.ext, SIZES.thumb);
      if (t) { fs.writeFileSync(path.join(dir, thumb), t.buf); ctx.stats.bytes += t.buf.length; ctx.stats.files++; }
    }
  }
  return { asset: { source_url: cand.url, page_url: pageUrl, fetched_at: ctx.at().toISOString(), kind, via: cand.via, width, height, src_width: head.width || null, src_height: head.height || null, bytes, sha, file: name, ...(thumb && fs.existsSync(path.join(dir, thumb)) ? { thumb } : {}) } };
}

// ---- cross-brand duplicates ---------------------------------------------------------------------------------------
// A picture that two or more brands (sites) use is a platform default or stock art: it is dropped everywhere and remembered, so it is
// never taken again. Returns the number of assets removed.
export function reconcile(doc) {
  const shared = sharedShas(doc.pages);
  if (!shared.size) return 0;
  doc.defaults = doc.defaults || {};
  let n = 0;
  for (const [k, brands] of shared) doc.defaults[k] = brands;
  for (const p of Object.values(doc.pages)) {
    for (const kind of ["logo", "photo"]) {
      const a = p[kind];
      if (a && doc.defaults[kind + ":" + a.sha]) { p.rejected.push({ kind, url: a.source_url, reason: "same picture under different brands" }); p[kind] = null; n++; }
    }
    if (!p.logo && !p.photo && p.status === "ok") p.status = "no-assets";
  }
  return n;
}
// Remove files no live reference needs (a takedown, a dropped duplicate, a replaced picture). -> files removed.
export function pruneFiles(root) {
  const dir = path.join(root, IMG_DIR);
  if (!fs.existsSync(dir)) return 0;
  const keep = new Set();
  const refs = shopImageRefs(root);
  for (const m of [refs.shops, refs.brands]) for (const r of m.values()) for (const k of ["logo", "photo", "thumb"]) if (r[k]) keep.add(r[k]);
  let n = 0;
  for (const sub of ["", "t"]) {
    const d = path.join(dir, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      if (!/\.webp$/.test(f)) continue;
      if (!keep.has(sub ? sub + "/" + f : f)) { fs.unlinkSync(path.join(d, f)); n++; }
    }
  }
  return n;
}

// The brand cards read picture_local from site/data/brands.json: set it (or clear it) from what is kept now, leaving the rest of the file as it is.
export function patchBrands(root = ".") {
  const f = path.join(root, "site", "data", "brands.json");
  if (!fs.existsSync(f)) return 0;
  const data = JSON.parse(fs.readFileSync(f, "utf8"));
  const before = JSON.stringify(data);
  applyOwnPictures(data, root);
  if (JSON.stringify(data) === before) return 0;
  fs.writeFileSync(f, JSON.stringify(data) + "\n");
  return (data.brands || []).filter((b) => b.picture_local).length;
}

// ---- the photo pick again, on the files already kept (no network) -----------------------------------------------------
// A photo that is really a logo (docs/IMAGES.md): the same source address or sha as the page's logo, a look of few colours or wide uniform
// edge bands (logoLike), or a near-square picture the file shows was under 560 px wide. Each is set aside (the logo stays), the page is flagged
// `retry` so the next run reads it again and takes the next candidate, and the files nothing needs are pruned. A near-square photo stored at
// exactly 560 px may have come from a source of 560 to 800 px: it is not demoted, only flagged for that re-read. -> counts.
export async function recheckPhotos({ root = ".", dry = false, encoder = null } = {}) {
  const doc = readDoc(root), dir = path.join(root, IMG_DIR);
  const st = {};
  try { for (const s of readSiteShops(root).shops) st[s.id] = s.state || "_"; } catch { /* no shops file */ }
  const stateOf = new Map();
  for (const [id, url] of Object.entries(doc.shops || {})) { const k = st[id] || "_"; (stateOf.get(url) || stateOf.set(url, new Map()).get(url)).set(k, ((stateOf.get(url).get(k)) || 0) + 1); }
  const out = { photos: 0, demoted: 0, byReason: {}, undetermined: 0, byState: {}, shopsLosingPhoto: 0, pages: [] };
  const enc = encoder || await (await import("../tools/shrink-images.js")).openShrinker();
  try {
    for (const [url, p] of Object.entries(doc.pages)) {
      const a = p.photo;
      if (!a) continue;
      out.photos++;
      if (a.src_width) continue; // picked by the current rules (the source size is recorded since the logo check): nothing to redo
      let why = null;
      if (p.logo && (p.logo.source_url === a.source_url || p.logo.sha === a.sha)) why = "photo is the logo";
      if (!why && a.width && a.height && a.width < 560 && squareSmall({ width: a.width, height: a.height })) why = "near-square and small";
      if (!why) {
        const f = path.join(dir, a.file);
        if (fs.existsSync(f) && logoLike(await enc.look(fs.readFileSync(f), "webp"))) why = "looks like a logo";
      }
      if (!why) {
        if (a.width === 560 && a.height && squareSmall({ width: a.width, height: a.height }) && !a.src_width) { out.undetermined++; if (!dry) p.retry = true; }
        continue;
      }
      out.demoted++; out.byReason[why] = (out.byReason[why] || 0) + 1;
      const shops = stateOf.get(url) || new Map();
      for (const [k, n] of shops) { out.byState[k] = out.byState[k] || { pages: 0, shops: 0 }; out.byState[k].pages++; out.byState[k].shops += n; out.shopsLosingPhoto += n; }
      out.pages.push(url);
      if (dry) continue;
      (p.rejected = p.rejected || []).push({ kind: "photo", url: a.source_url, reason: why });
      p.photo = null; p.retry = true;
      if (!p.logo && p.status === "ok") p.status = "no-assets";
    }
  } finally { if (!encoder && enc.close) await enc.close(); }
  if (!dry) {
    fs.writeFileSync(path.join(root, DATA), JSON.stringify(doc, null, 1) + "\n");
    out.pruned = pruneFiles(root);
  }
  return out;
}

// ---- the run -----------------------------------------------------------------------------------------------------
export async function run(o = {}) {
  const root = o.root || ".", limit = o.limit ?? LIMIT, nowMs = (o.now || now)().getTime();
  const doc = readDoc(root), blocked = readBlocked(root);
  const stats = { pages: 0, fetched: 0, skippedFresh: 0, skippedBlocked: 0, shops: 0, robots: 0, errors: 0, social: 0, logos: 0, photos: 0, reused: 0, files: 0, bytes: 0, rejected: {}, droppedDuplicates: 0, pruned: 0, held: 0 };
  const list = workList({ root, kind: o.kind || "shops", states: o.states || null });
  stats.pages = list.length;
  const todo = [];
  for (const e of list) {
    if (blocked.hosts && blocked.hosts[hostOf(e.page)]) { stats.skippedBlocked++; continue; }
    const prev = doc.pages[e.page];
    if (!o.force && !(o.retryErrors && prev && /^error/.test(prev.status || "")) && isFresh(prev, nowMs)) { stats.skippedFresh++; continue; }
    todo.push(e);
  }
  todo.sort((x, y) => !!(doc.pages[y.page] && doc.pages[y.page].retry) - !!(doc.pages[x.page] && doc.pages[x.page].retry)); // pages flagged retry first (stable for the rest)
  const run = todo.slice(0, limit);
  const byState = {};
  for (const e of run) for (const [st, n] of Object.entries(e.states)) { const k = e.kind === "brand" ? "brands" : st; (byState[k] = byState[k] || { pages: 0, shops: 0 }); byState[k].pages++; byState[k].shops += n; }
  stats.wouldFetch = run.length; stats.byState = byState; stats.waiting = todo.length - run.length;
  if (o.dry) { stats.sample = run.slice(0, 12).map((e) => `${e.state} ${e.page} (${e.ids.length} ${e.kind === "brand" ? "brand" : "shop"}${e.ids.length === 1 ? "" : "s"})`); return stats; }

  const fetcher = o.fetcher || createFetcher({ cacheDir: path.join(root, ".cache") });
  let enc = null;
  const ctx = {
    root, doc, stats, fetcher, fetchFn: o.fetchFn || fetch, queue: hostQueue(o.gap ?? 3000), at: o.at || now,
    encoder: async () => enc || (enc = o.encoder || await (await import("../tools/shrink-images.js")).openShrinker()),
  };
  const deadline = o.minutes ? nowMs + o.minutes * 60000 : Infinity;
  let next = 0;
  async function worker() {
    while (next < run.length && Date.now() < deadline) {
      const e = run[next++];
      const entry = await readPage(e.page, ctx);
      doc.pages[e.page] = entry; stats.fetched++;
      for (const id of e.ids) (e.kind === "brand" ? (doc.brands = doc.brands || {}) : (doc.shops = doc.shops || {}))[id] = e.page;
      stats.shops += e.ids.length;
      if (o.onPage) o.onPage(e, entry);
    }
  }
  try { await Promise.all(Array.from({ length: Math.max(1, o.workers ?? 4) }, worker)); }
  finally { if (enc && !o.encoder && enc.close) await enc.close(); }
  stats.droppedDuplicates = reconcile(doc);
  doc.generated = ctx.at().toISOString();
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.writeFileSync(path.join(root, DATA), JSON.stringify(doc, null, 1) + "\n");
  stats.pruned = pruneFiles(root);
  for (const e of run) { const p = doc.pages[e.page]; if (p && p.logo) stats.logos += e.ids.length; if (p && p.photo) stats.photos += e.ids.length; }
  if (!o.noSite) {
    buildSiteShops(root);
    patchBrands(root);
  }
  return stats;
}

// ---- command line ------------------------------------------------------------------------------------------------
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), flag = (n) => a.includes(n), opt = (n, d = null) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
  const o = {
    root: opt("--root", "."), kind: opt("--kind", "shops"), states: opt("--state") ? opt("--state").split(",").map((s) => s.trim().toUpperCase()) : null,
    limit: +opt("--limit", LIMIT), minutes: +opt("--minutes", 0), gap: +opt("--gap", 3000), workers: +opt("--workers", 4),
    dry: flag("--dry"), force: flag("--force"), retryErrors: flag("--retry-errors"), noSite: flag("--no-site"),
  };
  if (flag("--recheck-photos")) {
    const r = await recheckPhotos({ root: o.root, dry: o.dry });
    if (!o.dry) { buildSiteShops(o.root); patchBrands(o.root); }
    console.log(JSON.stringify({ ...r, pages: undefined, sample: r.pages.slice(0, 8) }, null, 1));
    process.exit(0);
  }
  const r = await run(o);
  console.log(JSON.stringify(r, null, 1));
  if (!o.dry) console.log(`images: ${r.fetched} pages read, ${r.shops} shops and brands covered, ${r.logos} logos, ${r.photos} photos, ${r.files} files, ${(r.bytes / 1048576).toFixed(2)} MB added`);
  process.exit(0); // an idle socket or the redraw Chrome must not keep a batch alive after its summary
}

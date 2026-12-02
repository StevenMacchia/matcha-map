// node tools/city-crops.js [--top 300] [--max 150] [--conc 3] [--url https://matchamap.app] [--only nc/raleigh,il/chicago] [--force] [--dry]
// One crop of the live map per city for the city page's hero (direction A, Editorial, 2026-12): the real map with its pins, not a
// drawing. tools/view-shot.js opens the map at the city (?at=lat,lng,zoom), the MAP_ONLY expression hides everything but the map, and
// the shot is 540x675 CSS pixels at 2x (1080x1350, labels sharp on a phone) saved as WebP under site/city-crops/<st>/<slug>.webp.
//
// Which pins: the live map with its "Also show cafés with matcha on the menu" switch on (the owner, 2026-12-01: "I like the view that
// shows cafés with matcha, but they CAN'T be chain cafés"). The map itself leaves chain cafés out (shop rows with chain: true,
// tools/mark-chains.js), and a pop-up that fails validated(event) (ingest/lib/validated.js) is hidden on the shot. The frame fits what
// the city page lists (verified shops that are not chains, tools/gen-pages.js; validated pop-ups) within 14 km (26 km when fewer than
// three are that close). A city that lists none of them gets no crop (a crop it had is removed) and keeps the drawn map, so the hero
// never shows a map of places the page says are not there (Boise, 2026-12-01).
//
// Cache: data/city-crops.json keeps, per city, a hash of its pin set and view. A run retakes only the cities whose hash moved or whose
// file is missing, the most populous first, at most --max a run (the nightly cap). Cities outside --top, or never taken, keep the
// drawn map. Without --url it serves site/ itself, so the shot shows the app and data being deployed. Map data (c) OpenStreetMap
// contributors, tiles from OpenFreeMap, as on the live map.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { publishedNow } from "../ingest/lib/classday.js";
import { readSiteShops } from "../ingest/lib/site-shops.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MIN_MARKERS = 3;
export const VIEW = { w: 540, h: 675, scale: 2 }; // CSS pixels and device scale: a 1080x1350 image
export const MANIFEST = "data/city-crops.json";
export const cropFile = (st, slug) => `city-crops/${st}/${slug}.webp`;
export const keyOf = (c) => `${c.state.toLowerCase()}/${c.slug}`;

// The hero posts' map-only view (tools/social/hero/build.mjs on social/posting-kit): every sibling of the map's container is hidden,
// the map fills the window, controls go, and the shot waits for the tiles. `hide` adds a stylesheet that hides those markers
// (a constructed sheet: the app's CSP allows no inline <style>). Then every marker that shows a picture other than our own drawings
// (/art/, /icons/, an .svg) is hidden too: a pin's photo can come from Instagram, Yelp or another site, and none of those may be
// copied into a picture we host. Drawn pins stay, and so does a shop's own-site picture under /img/shops/.
// /img/shops/ is a shop's own picture from its own site, hosted here and shown on the page with its credit (docs/IMAGES.md).
export const DRAWN = /^(\/(art|icons|city-assets|img\/shops)\/|data:image\/svg|\/[^?#:]*\.svg([?#]|$))/;
export const mapOnly = (hide) => `(async()=>{const sv=document.getElementById("show-serves");if(sv&&!sv.checked){sv.checked=true;sv.dispatchEvent(new Event("change",{bubbles:true}))}const hide=${JSON.stringify(hide)};if(hide.length){const sh=new CSSStyleSheet();sh.replaceSync(hide.map(k=>'.maplibregl-marker[data-key="'+k+'"]').join(",")+"{visibility:hidden!important}");document.adoptedStyleSheets=[...document.adoptedStyleSheets,sh]}const m=window.__matcha.map,c=m.getContainer();let e=c;while(e&&e!==document.body){[...(e.parentElement?e.parentElement.children:[])].forEach(s=>{if(s!==e)s.style.setProperty("visibility","hidden","important")});e=e.parentElement}c.style.cssText+=";position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;z-index:99999!important";document.querySelectorAll(".maplibregl-ctrl").forEach(x=>x.style.display="none");m.resize();await new Promise(r=>setTimeout(r,4500));const drawn=${DRAWN.toString()},own=u=>drawn.test(String(u||"").replace(location.origin,""));let pics=0;document.querySelectorAll(".maplibregl-marker").forEach(k=>{const bad=[...k.querySelectorAll("img")].some(i=>!own(i.getAttribute("src")||i.getAttribute("data-pic")))||[...k.querySelectorAll("*")].some(x=>{const b=getComputedStyle(x).backgroundImage;return b&&b!=="none"&&/url\\(/.test(b)&&!own((/url\\("?([^")]+)/.exec(b)||[])[1])});if(bad){k.style.setProperty("visibility","hidden","important");pics++}});await new Promise(r=>setTimeout(r,300));return {z:m.getZoom(),pics,n:[...document.querySelectorAll(".maplibregl-marker")].filter(x=>getComputedStyle(x).visibility!=="hidden").length}})()`;

const kmBetween = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos((b.lat * Math.PI) / 180));
// Web Mercator with 512 px tiles (MapLibre), in world units (0 to 1).
const mx = (g) => (g + 180) / 360, my = (a) => { const s = Math.sin((a * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const unY = (v) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI;
// The view: centred on the city itself (its name sits mid-picture), zoomed so 85% of its pins fit inside a margin; a far pin or two
// may fall off the edge rather than shrink the town to a dot. A town with fewer than six pins is centred on its pins instead, with a
// wider margin and no closer than zoom 13, so one shop sits in the middle of its streets, not on the edge of an empty map.
// Between zoom 10 and 14.5.
export function fitZoom(pts, c, { w, h } = VIEW, margin = 0.12) {
  let top = 14.5;
  if (pts.length && pts.length < 6) {
    c = { lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length };
    margin = 0.3; top = 13;
  }
  const cx = mx(c.lng), cy = my(c.lat);
  const need = pts.map((p) => Math.log2(Math.min((w * (0.5 - margin)) / (512 * Math.max(Math.abs(mx(p.lng) - cx), 1e-9)), (h * (0.5 - margin)) / (512 * Math.max(Math.abs(my(p.lat) - cy), 1e-9))))).sort((a, b) => a - b);
  const z = need.length ? need[Math.min(need.length - 1, Math.floor(need.length * 0.15))] : 13;
  return { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), z: +Math.max(10, Math.min(top, z)).toFixed(2) };
}
// The part of the world the shot shows, with a little slack for markers drawn half over the edge.
export function viewBounds(at, { w, h } = VIEW, slack = 40) {
  const ws = 512 * 2 ** at.z, cx = mx(at.lng), cy = my(at.lat), hx = (w / 2 + slack) / ws, hy = (h / 2 + slack) / ws;
  return { w: (cx - hx) * 360 - 180, e: (cx + hx) * 360 - 180, n: unY(cy - hy), s: unY(cy + hy) };
}
// The city's pins and view, and the hash that says when the shot is out of date: every shop and upcoming pop-up the frame takes in.
export function planCity(c, shops, events) {
  const all = [...shops.filter((s) => !s.chain).map((s) => ({ k: "s:" + s.id, lat: s.lat, lng: s.lng, ok: s.ok })), ...events.map((e) => ({ k: "e:" + e.id, lat: e.lat, lng: e.lng, ok: e.ok }))].filter((p) => isFinite(p.lat) && isFinite(p.lng));
  const near = (r) => all.filter((p) => kmBetween(p, c) <= r && p.ok !== false);
  let pts = near(14); if (pts.length < 3) pts = near(26);
  if (!pts.length) return null;
  const at = fitZoom(pts, c), b = viewBounds(at), inView = all.filter((p) => p.lng >= b.w && p.lng <= b.e && p.lat >= b.s && p.lat <= b.n);
  const gone = (p) => p.ok === false && p.k.startsWith("e:"); // only unvalidated pop-ups leave the shot (see the header)
  const shown = inView.filter((p) => !gone(p)), hide = inView.filter(gone).map((p) => p.k).sort();
  const pins = shown.map((p) => `${p.k}@${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).sort();
  const hash = crypto.createHash("sha1").update(JSON.stringify({ at, VIEW, pins, hide })).digest("hex").slice(0, 10);
  return { key: keyOf(c), at, hide, pins: pins.length, hash };
}
export function loadInputs(root = ROOT, now = Date.now()) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
  const cj = read("data/cities.json"), cities = (Array.isArray(cj) ? cj : cj.cities).filter((c) => c.slug && c.state && isFinite(c.lat));
  // every field of every shop (the slim site/data/shops.json carries no "verified"), as tools/gen-pages.js reads them
  const shops = (readSiteShops(root).shops || []).filter((s) => isFinite(s.lat) && isFinite(s.lng)).map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, ok: !!s.verified && !(s.chain && s.tier !== "shop"), chain: !!s.chain && s.tier !== "shop" }));
  const events = (read("site/data/events.json").events || []).filter((e) => e.status !== "past" && isFinite(e.lat) && isFinite(e.lng) && !e.approx && Date.parse(e.end || e.start) >= now - 864e5).map((e) => ({ id: e.id, lat: e.lat, lng: e.lng, ok: publishedNow(e, now) }));
  return { cities, shops, events };
}
const readManifest = (root = ROOT) => { try { return JSON.parse(fs.readFileSync(path.join(root, MANIFEST), "utf8")); } catch { return {}; } };
// The cities to take this run: the --top most populous, the ones whose hash moved or file is missing, at most --max.
// out.stale: cities in the manifest that now have nothing listed to show; their crop goes.
export function due({ cities, shops, events }, manifest, { top = 300, max = 150, only = null, force = false, root = ROOT } = {}) {
  // the most populous --top, and every city that already has a crop (taken by hand with --only, such as the Triangle towns), so a
  // crop is never left to go stale; --only takes just those cities
  const ranked = [...cities].sort((a, b) => (b.pop || 0) - (a.pop || 0)), head = new Set(ranked.slice(0, top));
  const pool = only ? cities.filter((c) => only.includes(keyOf(c))) : ranked.filter((c) => head.has(c) || manifest[keyOf(c)]);
  const out = [];
  out.stale = [];
  for (const c of pool) {
    const p = planCity(c, shops, events);
    if (!p) { if (manifest[keyOf(c)]) out.stale.push(keyOf(c)); continue; }
    const m = manifest[p.key], file = path.join(root, "site", cropFile(c.state.toLowerCase(), c.slug));
    if (!force && m && m.hash === p.hash && fs.existsSync(file)) continue;
    out.push({ c, ...p });
    if (out.length >= max) break;
  }
  return out;
}

function serveSite(root) {
  const SITE = path.join(root, "site"), T = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
      const f = path.join(SITE, p);
      if (!f.startsWith(SITE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": T[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
    }).listen(0, "127.0.0.1", () => resolve({ base: `http://127.0.0.1:${s.address().port}`, stop: () => s.close() }));
  });
}
const run = (args) => new Promise((res) => { const p = spawn(process.execPath, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }); let o = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (o += d)); p.on("exit", (code) => res({ code, out: o })); });

export async function take(job, base, { quality = 32, tmp } = {}) {
  const png = path.join(tmp, job.key.replace("/", "-") + ".png");
  const r = await run(["tools/view-shot.js", "--at", `${job.at.lat},${job.at.lng},${job.at.z}`, "--size", `${VIEW.w}x${VIEW.h}`, "--scale", String(VIEW.scale), "--url", base, "--wait", "25000", "--eval", mapOnly(job.hide), "--out", png]);
  const seen = /"n":(\d+)/.exec(r.out), pics = /"pics":(\d+)/.exec(r.out);
  if (r.code !== 0 || !fs.existsSync(png) || !seen) return { ok: false, why: r.out.trim().split("\n").pop() };
  // a map with one pin on it reads as empty: the shot must show at least MIN_MARKERS markers (all of them when the frame holds fewer
  // pins), or the page keeps the drawn map of what it lists (the live map can show fewer than the page lists: clusters, filters)
  if (+seen[1] < Math.min(MIN_MARKERS, job.pins)) { fs.rmSync(png, { force: true }); return { ok: false, why: `only ${seen[1]} marker(s) on the live map` }; }
  const sharp = createRequire(path.join(ROOT, "package.json"))("sharp");
  const [st, slug] = job.key.split("/"), out = path.join(ROOT, "site", cropFile(st, slug));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await sharp(png).webp({ quality, effort: 6 }).toFile(out);
  fs.rmSync(png, { force: true });
  return { ok: true, bytes: fs.statSync(out).size, markers: +seen[1], pics: pics ? +pics[1] : 0 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const top = +arg("--top", 300), max = +arg("--max", 150), conc = +arg("--conc", 3), only = arg("--only") ? arg("--only").split(",") : null;
  const manifest = readManifest(), jobs = due(loadInputs(), manifest, { top, max, only, force: process.argv.includes("--force") });
  console.log(`city crops: ${jobs.length} to take (top ${top}, at most ${max} a run), ${jobs.stale.length} to remove`);
  if (process.argv.includes("--dry")) { for (const j of jobs) console.log(j.key, j.at, `${j.pins} pins, ${j.hide.length} hidden`, j.hash); process.exit(0); }
  const own = arg("--url") ? null : await serveSite(ROOT), base = arg("--url") || own.base;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mm-crops-"));
  const drop = (k) => { delete manifest[k]; fs.rmSync(path.join(ROOT, "site", cropFile(...k.split("/"))), { force: true }); };
  const save = () => { const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b))); fs.writeFileSync(path.join(ROOT, MANIFEST), JSON.stringify(sorted, null, 0).replace(/},"/g, '},\n"') + "\n"); };
  for (const k of jobs.stale) { drop(k); console.log(`gone ${k}: nothing the page lists is left to show`); }
  if (jobs.stale.length) save();
  let i = 0, ok = 0, bytes = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const j = jobs[i++];
      const r = await take(j, base, { tmp });
      if (r.ok) { ok++; bytes += r.bytes; manifest[j.key] = { hash: j.hash, at: [j.at.lat, j.at.lng, j.at.z], markers: r.markers, bytes: r.bytes, taken: new Date().toISOString().slice(0, 10) }; save(); }
      else if (manifest[j.key]) { drop(j.key); save(); } // an out-of-date crop is not kept: the page falls back to the drawn map
      console.log(`${r.ok ? "ok  " : "FAIL"} ${j.key} z${j.at.z} ${j.pins} pins${j.hide.length ? `, ${j.hide.length} hidden` : ""}${r.ok ? `, ${r.markers} markers (${r.pics} with photos hidden), ${(r.bytes / 1024).toFixed(1)} KB` : `: ${r.why}`}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, conc) }, worker));
  if (own) own.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`city crops: ${ok} of ${jobs.length} taken, ${(bytes / 1024 / Math.max(ok, 1)).toFixed(1)} KB average`);
}

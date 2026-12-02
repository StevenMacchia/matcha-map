// npm run menus:ocr: menus a brand or shop publishes only as a picture on its own site, read by local OCR (ingest/lib/ocr.js) -> data/menus-ocr.json.
// docs/OCR-MENUS.md has the rules and the numbers.
//
// For every website of a brand (site/data/brands.json), a shop (data/shops.json) or a source (data/sources.json) whose host has no menu yet:
//   1. the home page, and the first same-site link that says "menu" (else /menu), through the project fetcher (robots.txt, one request a
//      second a host);
//   2. a menu page whose text prints fewer than three prices is a picture menu: its pictures (menu-named first, at most PER_SITE, 500 px
//      wide or more) are read in memory, never saved;
//   3. the best reading is kept with kind "ocr", the picture's address and the date read. A menu that passes judgeMenu is "shown"; one whose
//      lines read under 88% is "review" (held for a person, not shown); the rest are counted only.
// The shown ones are merged into data/menus.json and site/data/menus.json under the menus read as text and by eye (never over them); npm run
// menus keeps them on its next run.
//   node ingest/menus-ocr.js [--limit N] [--only host] [--hosts a,b] [--recheck] [--dry] [--workers 3] [--concurrency 12] [--pause ms]
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { createFetcher } from "./lib/fetch.js";
import { createOcr, getImage, bestImageUrl, menuFromReading, judgeMenu, MENU_PASSES, ocrAvailable, NOUN_END } from "./lib/ocr.js";

export const OUT = "data/menus-ocr.json";
export const PER_SITE = 3;
export const MIN_WIDTH = 500;
const SOCIAL = /(^|\.)(instagram|facebook|tiktok|linktr\.ee|linktree|beacons\.ai|yelp|google|goo\.gl|bit\.ly|square\.site|toasttab|doordash|ubereats|grubhub|eventbrite|squareup|clover|order\.online|wixsite)\b/i;
export const hostOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : "https://" + u).host.toLowerCase().replace(/^www\./, ""); } catch { return null; } };
const abs = (u, base) => { try { return new URL(String(u).replace(/&amp;/g, "&").trim(), base).href; } catch { return null; } };

// Text lines of a page (scripts and styles out).
export const pageLines = (html) => String(html || "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, " ").replace(/<\/(p|div|li|h\d|tr|section|span)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);

// The menu page link on a home page: same site, text or address says menu, not a PDF or an ordering platform.
export function menuLink(html, base) {
  const host = hostOf(base);
  for (const m of String(html || "").matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    const href = abs(m[1], base), text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!href || hostOf(href) !== host || /\.pdf(\?|$)/i.test(href)) continue;
    if (/\bmenus?\b/i.test(text) || /\/(?:[\w-]*-)?menus?(?:[-/]|$|\?)/i.test(new URL(href).pathname)) return href;
  }
  return null;
}

// The pictures of a page, menu-named first: img src, data-src, data-image, the widest srcset entry, Wix media and linked pictures.
export function pageImages(html, base) {
  const out = new Map();
  const add = (u, hint = "") => {
    const a = abs(u, base);
    if (!a || !/^https?:/.test(a) || /^data:/.test(u) || /\.(svg|gif)(\?|$)/i.test(a) || /logo|icon|favicon|sprite|badge|avatar|pixel|spacer|placeholder|loading|arrow|social|instagram|facebook|tiktok|yelp|map-?pin/i.test(a)) return;
    const k = a.replace(/[?#].*$/, "").replace(/\/v1\/(?:fill|fit|crop)\/[^/]+\/[^/]+$/, "");
    if (!out.has(k)) out.set(k, { url: a, menu: /menu|drink|price|board|matcha|latte|bever|order/i.test(decodeURIComponent(a) + " " + hint) });
  };
  for (const m of String(html || "").matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0], alt = /alt=["']([^"']*)/i.exec(t)?.[1] || "";
    const ss = /srcset=["']([^"']+)/i.exec(t)?.[1];
    const widest = ss ? ss.split(",").map((x) => x.trim().split(/\s+/)).sort((a, b) => (parseInt(b[1]) || 0) - (parseInt(a[1]) || 0))[0]?.[0] : null;
    const u = /data-src=["']([^"']+)/i.exec(t)?.[1] || /data-image=["']([^"']+)/i.exec(t)?.[1] || widest || /\ssrc=["']([^"']+)/i.exec(t)?.[1];
    if (u) add(u, alt);
  }
  for (const m of String(html || "").matchAll(/https:\/\/static\.wixstatic\.com\/media\/[A-Za-z0-9_~.-]+\.(?:jpe?g|png|webp)/gi)) add(m[0]);
  for (const m of String(html || "").matchAll(/<a\b[^>]*href=["']([^"']+\.(?:jpe?g|png|webp))["']/gi)) add(m[1], "linked");
  return [...out.values()].sort((a, b) => b.menu - a.menu);
}

// The bar for showing a menu read from a site picture, over judgeMenu: two in five items priced, or four names or more that end in a drink
// or food word. A picture of an event listing ("Tea Lounge Taco Truck Throw") is not a menu even when it names tea.
export function shownOk(items) {
  const priced = items.filter((x) => x.price).length, named = items.filter((x) => NOUN_END.test(String(x.name).trim())).length;
  return items.length >= 3 && (priced / items.length >= 0.4 || named >= 4);
}

// One site -> { status: "shown" | "review" | "none", why, menu? }.
export async function readSiteMenu(site, { fetcher, ocr, sharp = null, now = new Date().toISOString().slice(0, 10), perSite = PER_SITE } = {}) {
  const home = /^https?:/i.test(site) ? site : `https://${site}`;
  let h;
  try { h = await fetcher.get(home); } catch (e) { return { status: "none", why: `home: ${String(e.cause?.code || e.message).slice(0, 30)}` }; }
  if (!h.ok) return { status: "none", why: h.blocked ? "robots" : `home: http ${h.status}` };
  const link = menuLink(h.text, home) || null;
  let page = home, p = h;
  if (link) {
    try { p = await fetcher.get(link); page = link; } catch { p = { ok: false }; }
    if (!p.ok) return { status: "none", why: "menu page not readable" };
  } else {
    const guess = new URL("/menu", home).href;
    try { const g = await fetcher.get(guess); if (g.ok && !/404|not found/i.test(pageLines(g.text).slice(0, 30).join(" "))) { p = g; page = guess; } } catch { /* the home page stands */ }
    if (page === home) return { status: "none", why: "no menu page" };
  }
  return menuFromPage(page, p.text, { fetcher, ocr, sharp, now, perSite });
}

// A menu page (its address and HTML) -> the best menu its pictures give, as readSiteMenu returns it. Used for a site's own menu page and for
// the menu a link-in-bio page or a finder page points at.
export async function menuFromPage(page, html, { fetcher, ocr, sharp = null, now = new Date().toISOString().slice(0, 10), perSite = PER_SITE } = {}) {
  const lines = pageLines(html);
  if (lines.filter((l) => /\$\s?\d/.test(l)).length >= 3) return { status: "none", why: "menu is text" };
  // A link straight to a picture ("Menu" on a link-in-bio page pointing at a .jpg): that picture alone.
  const imgs = /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(page) && !html ? [{ url: page, menu: true }] : pageImages(html, page);
  if (!imgs.length) return { status: "none", why: "no pictures on the menu page" };
  let best = null;
  let tried = 0;
  for (const im of imgs) {
    if (tried >= perSite) break;
    const url = bestImageUrl(im.url);
    const g = await getImage(url, { fetcher });
    if (!g.ok) continue;
    if (sharp) { try { const m = await sharp(g.bytes).metadata(); if ((m.width || 0) < MIN_WIDTH || (m.height || 0) < 300) continue; } catch { continue; } }
    tried++;
    let r;
    try { r = await ocr.read(g.bytes, { passes: MENU_PASSES, until: (x) => judgeMenu(menuFromReading(x)).ok }); } catch { continue; }
    const m = menuFromReading(r), j = judgeMenu(m);
    const ok = j.ok && shownOk(m.items);
    const cand = { status: ok ? "shown" : j.review || j.ok ? "review" : "none", why: j.why || (j.ok && !ok ? "few prices and few drink names" : ""), menu: { kind: "ocr", source_url: page, image_url: url, read: now, conf: m.conf, items: m.items, ...(m.currency !== "$" ? { currency: m.currency } : {}) } };
    const rank = (c) => (c.status === "shown" ? 2e6 : c.status === "review" ? 1e6 : 0) + c.menu.items.length;
    if (!best || rank(cand) > rank(best)) best = cand;
    if (j.ok) break;
  }
  if (!best) return { status: "none", why: tried ? "pictures read, no menu" : "no picture 500 px wide or more" };
  if (best.status === "none") return { status: "none", why: `pictures read: ${best.why}` };
  return best;
}

// The site list: every brand, shop and source website, by host, social and ordering hosts out.
export function siteList({ brands = [], shops = [], sources = [] } = {}) {
  const out = new Map();
  for (const [kind, rows] of [["brand", brands], ["shop", shops], ["source", sources]]) for (const r of rows) {
    const h = r.website && hostOf(r.website);
    if (!h || SOCIAL.test(h)) continue;
    if (!out.has(h)) out.set(h, { host: h, url: /^https?:/i.test(r.website) ? r.website : `https://${r.website}`, kinds: new Set() });
    out.get(h).kinds.add(kind);
  }
  return [...out.values()];
}

// What a menus.json entry carries for a shown OCR menu (the card prints items, the credit "From <host>, read <date>" and this note).
export const OCR_NOTE = "Read from the menu picture on their site; prices can change";
export function storeEntry(m) {
  return { kind: "ocr", source_url: m.source_url, image_url: m.image_url, read: m.read, note: OCR_NOTE, items: m.items.slice(0, 80).map((x) => ({ name: x.name, price: x.price || null, note: x.note || null })) };
}
// Shown OCR menus under the menus read as text or by eye: never over them.
export function mergeOcr(menus, ocrSites) {
  const out = { ...menus };
  for (const [h, s] of Object.entries(ocrSites || {})) if (s.status === "shown" && shownOk(s.items || []) && !(out[h] && out[h].kind !== "ocr")) out[h] = storeEntry(s);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const flag = (n) => args.includes(n);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  if (!ocrAvailable()) { console.error("tesseract.js is not installed: run npm install"); process.exit(1); }
  const { createRequire } = await import("node:module");
  let sharp = null; try { sharp = createRequire(import.meta.url)("sharp"); } catch { sharp = null; }
  const read = (f, k) => { try { const j = JSON.parse(fs.readFileSync(f, "utf8")); return k ? j[k] || j : j; } catch { return []; } };
  // The menus read as text or by eye; OCR entries from an earlier run are rebuilt from data/menus-ocr.json below.
  const menus = Object.fromEntries(Object.entries(read("data/menus.json").menus || {}).filter(([, x]) => x.kind !== "ocr"));
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { sites: {}, checked: {} };
  let list = siteList({ brands: read("site/data/brands.json", "brands"), shops: read("data/shops.json", "shops"), sources: read("data/sources.json", "sources") });
  if (opt("--only")) list = list.filter((s) => s.host === opt("--only"));
  if (opt("--hosts")) { const set = new Set(opt("--hosts").split(",")); list = list.filter((s) => set.has(s.host)); }
  list = list.filter((s) => !(menus[s.host] && menus[s.host].kind !== "ocr")); // a menu read as text or by eye already
  if (!flag("--recheck")) list = list.filter((s) => !prev.checked?.[s.host]);
  if (opt("--limit")) list = list.slice(0, +opt("--limit"));
  const fetcher = createFetcher({ cacheDir: opt("--cache", ".cache") });
  const workers = +opt("--workers", 3), conc = +opt("--concurrency", 12), pause = +opt("--pause", 0);
  const ocrs = await Promise.all(Array.from({ length: workers }, () => createOcr()));
  const free = [...ocrs];
  const take = async () => { while (!free.length) await new Promise((r) => setTimeout(r, 50)); return free.pop(); };
  const result = { sites: { ...prev.sites }, checked: { ...prev.checked } };
  const tally = {};
  let done = 0;
  const save = () => {
    const out = { _about: "Menus read by local OCR from the menu picture on a brand's or shop's own site (ingest/menus-ocr.js, docs/OCR-MENUS.md). sites: shown (merged into data/menus.json) and review (held for a person: lines read under 88%). checked: every host read, with the outcome, so a rerun skips it (--recheck reads them again).", generated: new Date().toISOString(), sites: result.sites, checked: result.checked };
    if (!flag("--dry")) fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
  };
  const q = [...list];
  console.log(`${list.length} sites to read (${ocrs.length} readers)`);
  await Promise.all(Array.from({ length: conc }, async () => {
    while (q.length) {
      const s = q.shift();
      if (pause) await new Promise((r) => setTimeout(r, pause)); // hosts on one platform share its rate limit (HTTP 429 at 16 at once)
      // The OCR reader is taken only while a picture is read: page fetches run alongside.
      const proxy = { read: async (b, o) => { const w = await take(); try { return await w.read(b, o); } finally { free.push(w); } } };
      let r;
      try { r = await readSiteMenu(s.url, { fetcher, ocr: proxy, sharp }); } catch (e) { r = { status: "none", why: `failed: ${String(e.message).slice(0, 40)}` }; }
      const key = r.status === "none" ? r.why.replace(/\d+/g, "N").slice(0, 48) : r.status;
      tally[key] = (tally[key] || 0) + 1;
      result.checked[s.host] = `${new Date().toISOString().slice(0, 10)} ${r.status}${r.why ? ": " + r.why : ""}`;
      if (r.status !== "none") result.sites[s.host] = { status: r.status, ...(r.why ? { why: r.why } : {}), kinds: [...s.kinds], ...r.menu };
      else delete result.sites[s.host];
      if (++done % 100 === 0) { console.log(done, JSON.stringify(tally)); save(); }
    }
  }));
  for (const o of ocrs) await o.close();
  // An entry kept as shown by an earlier, looser bar is held for a person now.
  for (const s of Object.values(result.sites)) if (s.status === "shown" && !shownOk(s.items || [])) { s.status = "review"; s.why = "few prices and few drink names"; }
  save();
  const shown = Object.entries(result.sites).filter(([, s]) => s.status === "shown");
  console.log("done", done, JSON.stringify(tally));
  console.log(`shown ${shown.length}, review ${Object.values(result.sites).filter((s) => s.status === "review").length}`);
  if (!flag("--dry") && !flag("--no-merge")) {
    const merged = mergeOcr(menus, result.sites);
    const generated = new Date().toISOString();
    fs.writeFileSync("data/menus.json", JSON.stringify({ generated, menus: merged }, null, 1) + "\n");
    fs.writeFileSync("site/data/menus.json", JSON.stringify({ generated, menus: merged }) + "\n");
    console.log(`data/menus.json and site/data/menus.json: ${Object.keys(merged).length} hosts (${Object.values(merged).filter((m) => m.kind === "ocr").length} by OCR)`);
  }
  process.exit(0);
}

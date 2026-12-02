// npm run menus:events: menus for the brands with upcoming events, and what the finder pages' flyers print (ocr-menus lane, round 3).
// docs/OCR-MENUS.md has the rules and the numbers.
//
// 1. Brands: every brand with an upcoming event and no menu yet. Its own site is read as in ingest/menus-ocr.js (when that run has not read
//    it already); a link-in-bio page (Linktree, Beacons, lnk.bio, ...) is read for a link that says "menu", and that page or picture is read.
//    A finder flyer (step 2) that prints a whole menu also counts. Menus go to data/menus-ocr.json under the brand's website host (the card
//    finds a menu by that host), with `via`, and are merged into data/menus.json and site/data/menus.json like the others.
// 2. Events: every upcoming event listed by ma.to or Eventbrite. The finder's picture (the event's image, and the pictures on its finder
//    page, through the project fetcher) is read in memory: the dates it prints (checked as in ingest/lib/ocr.js datesFromReading, and
//    compared with the event's date) and the drinks it prints (eventMenuFromReading, the event schema's menu shape). Written to
//    data/menus-events.json by event id, with the picture's address as evidence; the event writer (ingest/lib/write.js, validation-gate)
//    applies `menu` to an event whose menu is empty.
//   node ingest/menus-events.js [--events data/events.json] [--today YYYY-MM-DD] [--dry] [--workers 2] [--only-events] [--only-brands]
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { createFetcher } from "./lib/fetch.js";
import { createOcr, getImage, bestImageUrl, menuFromReading, judgeMenu, datesFromReading, eventMenuFromReading, FLYER_PASSES, ocrAvailable } from "./lib/ocr.js";
import { refDate } from "./lib/extract.js";
import { readSiteMenu, menuFromPage, pageImages, hostOf, mergeOcr, shownOk, OUT as OCR_OUT } from "./menus-ocr.js";

export const OUT = "data/menus-events.json";
export const LINK_IN_BIO = /(^|\.)(linktr\.ee|beacons\.ai|lnk\.bio|linkin\.bio|taplink\.cc|bio\.site|solo\.to|campsite\.bio|linkpop\.com|hoo\.be|komi\.io|stan\.store|msha\.ke|carrd\.co|tap\.bio|later\.com)$/i;
const FINDER = /^https?:\/\/(?:www\.)?(ma\.to|eventbrite\.[a-z.]+)\//i;
export const isFinder = (u) => FINDER.test(String(u || ""));
const ymd = (d) => `${d.y}-${String(d.mo).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;

// The event's day, as YYYY-MM-DD in its own zone (start is an ISO time with the zone's offset, or a plain date).
export const eventDay = (e) => String(e.start || "").slice(0, 10);
export const upcoming = (e, today) => (e.end || e.start || "").slice(0, 10) >= today && e.status !== "past";

// A link-in-bio page -> the address of its menu (an anchor or a Linktree-style {"title": "...menu...", "url": "..."} entry), or null.
export function bioMenuLink(html, base) {
  for (const m of String(html || "").matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const t = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (/\bmenus?\b/i.test(t) && !/\.pdf(\?|$)/i.test(m[1])) { try { return new URL(m[1].replace(/&amp;/g, "&"), base).href; } catch { /* next */ } }
  }
  for (const m of String(html || "").matchAll(/"title"\s*:\s*"([^"]{0,120})"\s*,[^{}]{0,400}?"url"\s*:\s*"(https?:[^"]+)"/g)) if (/\bmenus?\b/i.test(m[1]) && !/\.pdf(\?|$)/i.test(m[2])) return m[2].replace(/\\u002F/g, "/");
  return null;
}

// The pictures a finder page shows for the event: og:image first, then the page's pictures on the finder's own image hosts.
export function finderImages(html, base) {
  const out = [];
  const og = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i.exec(html || "")?.[1] || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html || "")?.[1];
  if (og) out.push(og.replace(/&amp;/g, "&"));
  for (const im of pageImages(html, base)) if (/mato\.s3|evbuc\.com|evbstatic/i.test(im.url) && !/logo|avatar|organizer|profile/i.test(im.url)) out.push(im.url);
  return [...new Set(out)];
}

// Brand -> website, from the source row, the brand row (by handle) or the event's own links.
export function brandSite(e, { sourcesById, brandsByHandle }) {
  const src = sourcesById.get(e.source_id) || null;
  const handle = String(e.handle || src?.instagram || "").toLowerCase();
  return src?.website || brandsByHandle.get(handle)?.website || e.links?.website || null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const flag = (n) => args.includes(n);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  if (!ocrAvailable()) { console.error("tesseract.js is not installed: run npm install"); process.exit(1); }
  const { createRequire } = await import("node:module");
  let sharp = null; try { sharp = createRequire(import.meta.url)("sharp"); } catch { sharp = null; }
  const today = opt("--today", new Date().toISOString().slice(0, 10)), now = today;
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
  const evj = readJson(opt("--events", "data/events.json"), { events: [] });
  const events = (evj.events || evj).filter((e) => upcoming(e, today));
  const srcj = readJson("data/sources.json", []), sources = Array.isArray(srcj) ? srcj : srcj.sources;
  const brj = readJson("site/data/brands.json", {}), brands = Array.isArray(brj.brands || brj) ? brj.brands || brj : Object.values(brj.brands || brj);
  const sourcesById = new Map(sources.map((s) => [s.id, s])), brandsByHandle = new Map(brands.map((b) => [String(b.handle || "").toLowerCase(), b]));
  const menusAll = readJson("data/menus.json", { menus: {} }).menus || {};
  const ocrStore = readJson(OCR_OUT, { sites: {}, checked: {} });
  const fetcher = createFetcher({ cacheDir: opt("--cache", ".cache") });
  const ocr = await createOcr();
  const stats = { brands: 0, brandSites: 0, siteRead: 0, bioRead: 0, brandShown: 0, brandReview: 0, events: 0, flyersRead: 0, dated: 0, dateAgrees: 0, dateDiffers: 0, eventMenus: 0, newEventMenus: 0 };

  // ---- 2. finder flyers (first: a flyer's whole menu can serve the brand in step 1) ----
  const evOut = {}, finderMenus = new Map(); // brand host -> {menu, page}
  if (!flag("--only-brands")) {
    for (const e of events) {
      const pages = [...new Set([e.source_url, ...(e.evidence || [])].filter(isFinder))];
      if (!pages.length) continue;
      stats.events++;
      const pics = [e.image?.url, e.image_url].filter((u) => u && /^https?:/.test(u) && !/cdninstagram|fbcdn|facebook/.test(u));
      for (const p of pages) { try { const r = await fetcher.get(p); if (r.ok) pics.push(...finderImages(r.text, p)); } catch { /* the event's own picture stands */ } }
      const ref = refDate(e.first_seen || `${today}T12:00:00Z`, e.tz || "America/New_York");
      let best = null;
      for (const u of [...new Set(pics)].slice(0, 3)) {
        const g = await getImage(bestImageUrl(u), { fetcher, robots: !/mato\.s3|evbuc\.com/.test(u) });
        if (!g.ok) continue;
        let r; try { r = await ocr.read(g.bytes, { passes: FLYER_PASSES, until: (x) => datesFromReading(x, ref).length > 0 && eventMenuFromReading(x).length > 0 }); } catch { continue; }
        stats.flyersRead++;
        const dates = [...new Set(datesFromReading(r, ref).flatMap((d) => d.dates.map(ymd)))];
        const menu = eventMenuFromReading(r);
        const full = menuFromReading(r);
        const cand = { image_url: u, page: pages[0], dates, menu, full: judgeMenu(full).ok && shownOk(full.items) ? full : null };
        const score = (c) => c.menu.length * 10 + c.dates.length;
        if (!best || score(cand) > score(best)) best = cand;
      }
      if (!best || (!best.dates.length && !best.menu.length && !best.full)) continue;
      const day = eventDay(e);
      const agrees = best.dates.length ? best.dates.some((d) => d === day || d.slice(5) === day.slice(5)) : null;
      if (best.dates.length) { stats.dated++; if (agrees) stats.dateAgrees++; else stats.dateDiffers++; }
      if (best.menu.length) { stats.eventMenus++; if (!(e.menu || []).length) stats.newEventMenus++; }
      evOut[e.id] = { title: e.title, brand: e.brand, start: e.start, source_url: best.page, image_url: best.image_url, read: now,
        ...(best.dates.length ? { dates: best.dates, date_agrees: agrees } : {}),
        ...(best.menu.length ? { menu: best.menu, menu_evidence: [best.image_url, best.page], event_menu_empty: !(e.menu || []).length } : {}) };
      const site = brandSite(e, { sourcesById, brandsByHandle }), h = site && hostOf(site);
      if (best.full && h && !LINK_IN_BIO.test(h)) finderMenus.set(h, { full: best.full, page: best.page, image: best.image_url });
      console.log("event", e.id, e.brand, day, best.dates.join(",") || "-", agrees === false ? "DIFFERS" : "", best.menu.length ? "menu: " + best.menu.join(", ") : "");
    }
  }

  // ---- 1. brand menus ----
  const sites = { ...(ocrStore.sites || {}) }, checked = { ...(ocrStore.checked || {}) };
  if (!flag("--only-events")) {
    const seen = new Set();
    for (const e of events) {
      const key = e.source_id || e.brand;
      if (seen.has(key)) continue;
      seen.add(key);
      const site = brandSite(e, { sourcesById, brandsByHandle });
      const h = site && hostOf(site);
      stats.brands++;
      if (!h) continue;
      if (menusAll[h] || sites[h]?.status === "shown") continue; // has a menu
      stats.brandSites++;
      let r = null, via = null;
      if (LINK_IN_BIO.test(h)) {
        stats.bioRead++;
        try {
          const b = await fetcher.get(site);
          const link = b.ok ? bioMenuLink(b.text, site) : null;
          if (link) {
            const isPic = /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(link);
            const p = isPic ? { ok: true, text: "" } : await fetcher.get(link);
            if (p.ok) { r = await menuFromPage(link, p.text, { fetcher, ocr, sharp, now }); via = "link-in-bio"; }
          }
        } catch { r = null; }
      } else if (!checked[h]) {
        stats.siteRead++;
        try { r = await readSiteMenu(site, { fetcher, ocr, sharp, now }); via = "own site"; } catch { r = null; }
        checked[h] = `${today} ${r?.status || "none"}${r?.why ? ": " + r.why : ""}`;
      }
      if ((!r || r.status === "none") && finderMenus.has(h)) {
        const f = finderMenus.get(h);
        r = { status: "shown", menu: { kind: "ocr", source_url: f.page, image_url: f.image, read: now, conf: f.full.conf, items: f.full.items } };
        via = "finder flyer";
      }
      if (r && r.status !== "none") {
        sites[h] = { status: r.status, ...(r.why ? { why: r.why } : {}), kinds: ["brand"], via, ...r.menu };
        if (r.status === "shown") stats.brandShown++; else stats.brandReview++;
        console.log("brand", e.brand, h, via, r.status, (r.menu?.items || []).slice(0, 6).map((x) => x.name).join(" | "));
      }
    }
  }
  await ocr.close();
  console.log(JSON.stringify(stats));
  if (!flag("--dry")) {
    if (!flag("--only-brands")) fs.writeFileSync(OUT, JSON.stringify({ _about: "What the finder pages' pictures (ma.to, Eventbrite) of upcoming events print, read by local OCR (ingest/menus-events.js, docs/OCR-MENUS.md). By event id: dates (the explicit dates the picture prints, checked) and date_agrees (one of them is the event's day); menu (the drinks it prints, in the event schema's menu shape) with menu_evidence (the picture and the finder page). event_menu_empty: the event had no menu when this was read; the event writer applies menu only then.", generated: new Date().toISOString(), today, events: evOut }, null, 1) + "\n");
    if (!flag("--only-events")) {
      fs.writeFileSync(OCR_OUT, JSON.stringify({ ...ocrStore, generated: new Date().toISOString(), sites, checked }, null, 1) + "\n");
      const base = Object.fromEntries(Object.entries(menusAll).filter(([, x]) => x.kind !== "ocr"));
      const merged = mergeOcr(base, sites), generated = new Date().toISOString();
      fs.writeFileSync("data/menus.json", JSON.stringify({ generated, menus: merged }, null, 1) + "\n");
      fs.writeFileSync("site/data/menus.json", JSON.stringify({ generated, menus: merged }) + "\n");
      console.log(`menus: ${Object.keys(merged).length} hosts (${Object.values(merged).filter((x) => x.kind === "ocr").length} by OCR)`);
    }
  }
  process.exit(0);
}

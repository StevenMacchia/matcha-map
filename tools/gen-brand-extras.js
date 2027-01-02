// npm run brand-extras: per brand, a small script at site/brand/<handle>/extra.js with the upcoming dates, the distinct
// drinks (with art paths), the price range and a one-line story. site/brand-extras.js renders it on the brand page.
// Only brands whose page exists (site/brand/<handle>/index.html) and that have something to show get one; any other brand
// page is written without the block that asks for it, so no file is published just to say "nothing" (tools/file-room.js).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isUpcoming, handleSlug, eventHandle, dayKey, dayLabel, timeText, isApprox } from "./gen-pages.js";
import { drinkLookup, drinkSlug, drinkName } from "../site/search.js";
import { validated } from "../ingest/lib/validated.js";
import { pagedNow, isClass } from "../ingest/lib/classday.js"; // what the pages publish: every event, an unvalidated one marked unconfirmed, a class only on its day (owner 2026-12-03; data/KINDS.md)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// "$7", "$6-9", "from $5" -> numbers; "free" -> 0. Returns { min, max, text } or null.
export function priceRange(prices) {
  const nums = [];
  for (const p of prices) {
    const t = String(p || "");
    if (/^\s*free\s*$/i.test(t)) { nums.push(0); continue; }
    for (const m of t.matchAll(/\$\s*(\d+(?:\.\d{1,2})?)/g)) nums.push(Number(m[1]));
    const tail = /\$\s*\d+(?:\.\d+)?\s*[-–]\s*(\d+(?:\.\d+)?)/.exec(t);
    if (tail) nums.push(Number(tail[1]));
  }
  if (!nums.length) return null;
  const min = Math.min(...nums), max = Math.max(...nums);
  const f = (n) => (n === 0 ? "Free" : "$" + (Number.isInteger(n) ? n : n.toFixed(2)));
  return { min, max, text: min === max ? f(min) : `${f(min)} to ${f(max)}` };
}

// The brand's own dates list (site/dates/show/, docs/REVENUE.md): the rows a brand puts on its own website, so stricter than the brand
// page. Only validated dates, and a class ahead of its day too (a shop wants its classes booked). `end` lets the list drop a date the
// minute it is over, without waiting for the next publish. Free keeps SCHED_FREE rows (the list shows five of them); Plus keeps them all.
export const SCHED_FREE = 15, SCHED_PLUS = 60;
export function plusOf(plus, slug, nowMs) {
  const p = plus && plus.brands && plus.brands[slug];
  if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(p.until || "") || Date.parse(p.until + "T23:59:59Z") < nowMs) return null;
  return { color: /^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : null };
}
export function schedule(events, { nowMs, plus = null }) {
  const end = (e) => (e.end && !isNaN(Date.parse(e.end)) ? Date.parse(e.end) : Date.parse(e.start) + (e.all_day ? 864e5 : 3 * 36e5)); // as isUpcoming()
  const rows = events.filter((e) => validated(e) && isUpcoming(e, nowMs)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return {
    name: rows.length ? rows[0].brand : null,
    total: rows.length,
    plus,
    rows: rows.slice(0, plus ? SCHED_PLUS : SCHED_FREE).map((e) => ({
      id: e.id, day: dayLabel(dayKey(Date.parse(e.start), e.tz)), time: timeText(e, e.tz), end: new Date(end(e)).toISOString(),
      what: isClass(e) ? String(e.title || "Class").replace(/\s*\(class\)\s*$/i, "").slice(0, 90) : "",
      place: [isApprox(e) ? "" : e.venue, e.city, e.state].filter(Boolean).join(", "),
    })),
  };
}

// Every brand with a page and a confirmed date ahead, in one file (site/data/brand-dates.json): one file because the site is near its file limit.
export function buildDates({ events, sources = [], plus = null, now = new Date(), hasPage = () => true }) {
  const nowMs = +new Date(now), srcById = new Map(sources.map((s) => [s.id, s])), by = new Map();
  for (const e of events) {
    const slug = eventHandle(e, srcById);
    if (slug) by.set(slug, [...(by.get(slug) || []), e]);
  }
  const brands = {};
  for (const [slug, list] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const p = plusOf(plus, slug, nowMs), d = schedule(list, { nowMs, plus: p });
    if ((d.total || p) && hasPage(slug)) brands[slug] = d;
  }
  // a paying brand with no date on file still shows no Matcha Map line
  for (const slug of Object.keys((plus && plus.brands) || {})) {
    const p = plusOf(plus, slug, nowMs);
    if (p && !brands[slug] && hasPage(slug)) brands[slug] = schedule([], { nowMs, plus: p });
  }
  return { v: 1, brands };
}

export function buildExtras({ events, sources = [], brands = [], art = null, now = new Date(), hasPage = () => true }) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const lookup = drinkLookup(art);
  const bio = new Map((brands || []).filter((b) => b.bio).map((b) => [String(b.handle).toLowerCase(), b.bio]));
  const by = new Map();
  for (const e of events) {
    const slug = eventHandle(e, srcById);
    if (!slug) continue;
    if (!by.has(slug)) by.set(slug, []);
    by.get(slug).push(e);
  }
  const out = new Map();
  for (const [slug, list] of by) {
    if (!hasPage(slug)) continue;
    const ups = list.filter((e) => isUpcoming(e, nowMs)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const drinks = new Map(), prices = [];
    for (const e of list) {
      if (e.price) prices.push(e.price);
      for (const m of e.menu || []) {
        const s = drinkSlug(m, lookup);
        if (!s || drinks.has(s)) continue;
        const has = !!(art && art.drinks && art.drinks[s]);
        drinks.set(s, { slug: s, name: has ? drinkName(s, art) : m, art: has ? `/art/drinks/${s}.svg` : null });
      }
    }
    const src = [...srcById.values()].find((s) => handleSlug(s.instagram, s.id) === slug);
    const story = String(bio.get(slug) || (src && src.kind_note) || "").replace(/\s+/g, " ").trim().slice(0, 240);
    if (!ups.length && !drinks.size && !story) continue;
    out.set(slug, {
      v: 1, brand: slug,
      upcoming: ups.slice(0, 12).map((e) => ({
        id: e.id, day: dayLabel(dayKey(Date.parse(e.start), e.tz)), time: timeText(e, e.tz),
        place: isApprox(e) || !e.venue ? [e.city, e.state].filter(Boolean).join(", ") : [e.venue, e.city].filter(Boolean).join(", "),
        url: `/e/${e.id}/`, map: `/?event=${e.id}`,
      })),
      drinks: [...drinks.values()].slice(0, 16),
      price: priceRange(prices),
      story,
    });
  }
  return out;
}

const EXTRAS_MARK = 'id="brand-extras"';
const EXTRAS_RE = /<div id="brand-extras"[^>]*><\/div><script src="\/brand-extras\.js" defer><\/script>\r?\n/;
// A brand page without the block that loads its extras. An indexable page keeps the block (and gets an empty extra.js): the SEO
// gate's rule 2 hashes those pages as gen-pages.js wrote them. There were 4 such pages on 2027-01-02, against 2,275 noindex ones.
export const withoutExtras = (html) => (/<meta name="robots" content="[^"]*noindex/i.test(html) ? html.replace(EXTRAS_RE, "") : html);

export function run({ root = ROOT, now = new Date() } = {}) {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
  const site = path.join(root, "site");
  const ev = read("site/data/events.json");
  const art = fs.existsSync(path.join(site, "art", "index.json")) ? read("site/art/index.json") : null;
  const brands = fs.existsSync(path.join(site, "data", "brands.json")) ? read("site/data/brands.json").brands : [];
  const plus = fs.existsSync(path.join(root, "data", "plus.json")) ? read("data/plus.json") : null;
  const dates = buildDates({ events: ev.events, sources: read("data/sources.json"), plus, now, hasPage: (slug) => fs.existsSync(path.join(site, "brand", slug, "index.html")) });
  fs.writeFileSync(path.join(site, "data", "brand-dates.json"), JSON.stringify(dates));
  const out = buildExtras({ events: pagedNow(ev.events, now), sources: read("data/sources.json"), brands, art, now,
    hasPage: (slug) => fs.existsSync(path.join(site, "brand", slug, "index.html")) });
  // extra.js is a script because the page CSP has no connect-src: it calls mmBrandExtra(<the object>).
  const bdir = path.join(site, "brand");
  if (fs.existsSync(bdir)) {
    for (const d of fs.readdirSync(bdir)) {
      const page = path.join(bdir, d, "index.html");
      if (!fs.existsSync(page)) continue;
      const x = out.get(d), js = path.join(bdir, d, "extra.js");
      fs.rmSync(path.join(bdir, d, "extra.json"), { force: true }); // written until 2027-01-02; nothing read it
      if (x) { fs.writeFileSync(js, `mmBrandExtra(${JSON.stringify(x)});\n`); continue; }
      const html = fs.readFileSync(page, "utf8"), cut = withoutExtras(html);
      if (cut === html && html.includes(EXTRAS_MARK)) fs.writeFileSync(js, "mmBrandExtra(null);\n");
      else { fs.rmSync(js, { force: true }); if (cut !== html) fs.writeFileSync(page, cut); }
    }
  }
  return { count: out.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`brand extras: ${run().count} fragments`);
}

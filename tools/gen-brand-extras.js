// npm run brand-extras: per brand, a small JSON fragment at site/brand/<handle>/extra.json with the upcoming dates, the
// distinct drinks (with art paths), the price range and a one-line story. site/brand-extras.js renders it on the brand page.
// Only brands whose page exists (site/brand/<handle>/index.html) and that have something to show get a fragment.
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

export function buildExtras({ events, allEvents = events, plus = null, sources = [], brands = [], art = null, now = new Date(), hasPage = () => true }) {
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
  const sched = new Map(); // from every event, the classes the pages still hold back included
  for (const e of allEvents) {
    const slug = eventHandle(e, srcById);
    if (slug) sched.set(slug, [...(sched.get(slug) || []), e]);
  }
  const out = new Map();
  for (const slug of new Set([...by.keys(), ...sched.keys()])) {
    const list = by.get(slug) || [];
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
    const dates = schedule(sched.get(slug) || [], { nowMs, plus: plusOf(plus, slug, nowMs) });
    if (!ups.length && !drinks.size && !story && !dates.total) continue;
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
      ...(dates.total || dates.plus ? { dates } : {}),
    });
  }
  return out;
}

export function run({ root = ROOT, now = new Date() } = {}) {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
  const site = path.join(root, "site");
  const ev = read("site/data/events.json");
  const art = fs.existsSync(path.join(site, "art", "index.json")) ? read("site/art/index.json") : null;
  const brands = fs.existsSync(path.join(site, "data", "brands.json")) ? read("site/data/brands.json").brands : [];
  const plus = fs.existsSync(path.join(root, "data", "plus.json")) ? read("data/plus.json") : null;
  const out = buildExtras({ events: pagedNow(ev.events, now), allEvents: ev.events, plus, sources: read("data/sources.json"), brands, art, now,
    hasPage: (slug) => fs.existsSync(path.join(site, "brand", slug, "index.html")) });
  // Every brand page asks for extra.js (a script, because the page CSP has no connect-src): a brand with extras gets
  // extra.json plus extra.js calling mmBrandExtra(<that object>); any other brand page gets a stub so the request never 404s.
  const bdir = path.join(site, "brand");
  if (fs.existsSync(bdir)) {
    for (const d of fs.readdirSync(bdir)) {
      if (!fs.existsSync(path.join(bdir, d, "index.html"))) continue;
      const x = out.get(d), js = path.join(bdir, d, "extra.js"), json = path.join(bdir, d, "extra.json");
      if (x) {
        fs.writeFileSync(json, JSON.stringify(x));
        const { dates, ...page } = x; // the brand page draws its own dates; only the dates list reads `dates`, from extra.json
        const empty = !page.upcoming.length && !page.drinks.length && !page.story;
        fs.writeFileSync(js, `mmBrandExtra(${empty ? "null" : JSON.stringify(page)});\n`);
      }
      else { if (fs.existsSync(json)) fs.rmSync(json); fs.writeFileSync(js, "mmBrandExtra(null);\n"); }
    }
  }
  return { count: out.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`brand extras: ${run().count} fragments`);
}

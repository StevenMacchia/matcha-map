// Eventbrite public pages: the matcha search page of each US city, then the event pages.
//
// Public structure (read 2026-11-22):
//   robots.txt     https://www.eventbrite.com/robots.txt, "User-agent: *": Disallows /api/v3/destination/events/, /directory/,
//                  /checkout-external*, login pages and any URL whose query has i*, x*, id*, calendar*. /d/ and /e/ and /o/
//                  are allowed, and so is the sitemap. We never add a query string, so the query rules never apply.
//   city search    https://www.eventbrite.com/d/<state>--<city>/matcha/  (e.g. /d/ny--new-york/matcha/, /d/ca--los-angeles/matcha/)
//                  Server-rendered. One JSON-LD ItemList of 20 schema.org Events (name, description, startDate as a DATE only,
//                  image, url, location{name, address{streetAddress, addressLocality, addressRegion, postalCode}, geo}).
//                  The search is fuzzy (it returns food tours and tea ceremonies too), so the matcha word list decides.
//   event page     https://www.eventbrite.com/e/<slug>-tickets-<id>: JSON-LD Event (type EducationEvent, FoodEvent ...) with
//                  startDate and endDate WITH time and offset, location, organizer{name,url /o/<slug>-<id>}, offers, image.
//   organizer page https://www.eventbrite.com/o/<slug>-<id> embeds __NEXT_DATA__ with the organizer's upcomingEvents; read by
//                  ingest/adapters/eventbrite.js for sources whose schedule_url is an organizer page.
// One page per city, then the event pages of the matcha hits (soonest first) while the fetch budget lasts. A hit whose event page
// cannot be read is kept from the listing as an all-day event.
import { ldEvents, ldToRaw, siteBudget, gate, finish, skipped, CAP, hasMatcha, placeSlug, planFor } from "./common.js";
import { cityOf } from "../cities.js";
import { UA } from "../fetch.js";
import zlib from "node:zlib";
import { pacedPages } from "../../adapters/eventbrite.js";
import fs from "node:fs";

export const name = "eventbrite";
export const host = "www.eventbrite.com";

// A city entry (or a listed city's name) -> its search page: /d/<state>--<slug>/matcha/.
export const cityUrl = (city) => { const c = cityOf(city); return `https://${host}/d/${c.state.toLowerCase()}--${placeSlug(c)}/matcha/`; };

// City search html -> [{url, title, ld}] for the Events whose name or description has a matcha word.
export function parseListing(html) {
  return ldEvents(html).filter((ld) => ld.url && hasMatcha(ld.name, ld.description)).map((ld) => ({ url: ld.url, title: ld.name, ld }));
}

// Event page html -> RawItem or null.
export function parseEventPage(html, url, cityHint = null) {
  const ld = ldEvents(html).find((x) => x.url === url) || ldEvents(html)[0];
  return ld ? ldToRaw(ld, url, { cityHint }) : null;
}

// Eventbrite's own sitemap (robots.txt names it; "Allow" for everyone) lists the search pages people use: the ones for "matcha"
// at places the city list may not hold (Gilroy, Norman, Castroville). -> [{city, state, url}] for /d/<st>--<place>/matcha/ only.
const SEED_FILE = ".cache/eventbrite-matcha-places.json";
export function seedsFromSitemap(xml) {
  const out = [], seen = new Set();
  for (const m of String(xml).matchAll(/<loc>(https:\/\/www\.eventbrite\.com\/d\/([a-z]{2})--([a-z0-9-]+?)(?:--[a-z0-9-]+)?\/matcha\/)<\/loc>/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ url: m[1], state: m[2].toUpperCase(), city: m[3].split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") });
  }
  return out;
}
export async function loadSeeds({ now = new Date(), file = SEED_FILE, get = (u) => fetch(u, { headers: { "user-agent": UA } }) } = {}) {
  try { const c = JSON.parse(fs.readFileSync(file, "utf8")); if (Date.parse(c.at) > now.getTime() - 7 * 86400000) return c.places; } catch { /* no cache */ }
  const places = [];
  try {
    const idx = await (await get(`https://${host}/sitemap_xml/sitemap_index.xml`)).text();
    const shards = [...idx.matchAll(/<loc>([^<]+top_search_pages[^<]+)<\/loc>/g)].map((m) => m[1]);
    for (const u of shards) {
      const r = await get(u);
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      let t; try { t = zlib.gunzipSync(buf).toString(); } catch { t = buf.toString(); }
      places.push(...seedsFromSitemap(t));
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    fs.mkdirSync(".cache", { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ at: now.toISOString(), places }));
  } catch { /* the sitemap is a bonus; the city walk goes on without it */ }
  return places;
}

export async function discover(ctx) {
  const { fetcher, sources = [], cap = CAP } = ctx;
  const b = siteBudget(fetcher, name, cap);
  const g = await gate(b, host);
  if (!g.ok) return skipped(g.reason);
  const plan = planFor(name, ctx);
  const pending = new Map(); // url -> {ld, city}
  let listings = 0;
  // Seeds: sitemap matcha pages not already a city of the batch (every run, state-wide; about 30 pages, cached a week).
  const seeds = ctx.only?.length || ctx.cities || process.env.EVENTBRITE_SEEDS === "0" || fetcher.noFetch ? [] : await loadSeeds({ now: ctx.now || new Date() });
  const have = new Set(plan.batch.map((c) => cityUrl(c)));
  let seeded = 0;
  for (const sd of seeds) {
    if (have.has(sd.url) || b.st.stopped || b.left() <= 20) continue;
    const r = await b.get(sd.url);
    if (!r.ok) continue;
    seeded++; listings++;
    for (const h of parseListing(r.text)) if (!pending.has(h.url)) pending.set(h.url, { ld: h.ld, city: { city: sd.city, state: sd.state } });
  }
  for (const city of plan.batch) {
    if (b.st.stopped || b.left() <= 20) break;
    const r = await b.get(cityUrl(city));
    if (r.skipped) break;
    if (!r.ok) { plan.done(city, r.status === 404 ? "404" : "error"); continue; }
    listings++;
    const hits = parseListing(r.text);
    plan.done(city, hits.length ? "ok" : "empty");
    for (const h of hits) if (!pending.has(h.url)) pending.set(h.url, { ld: h.ld, city: { city: city.name, state: city.state } });
  }
  const cur = plan.finish();
  const rows = [...pending.entries()].sort((a, z) => String(a[1].ld.startDate).localeCompare(String(z[1].ld.startDate)));
  const raws = [];
  let eventPages = 0, waiting = 0;
  // Event pages are paced (pacedPages in ingest/adapters/eventbrite.js: one every 4 s after a network read, at most 40 a run, none after a
  // 429): read at one a second, Eventbrite answered 429 after 42 fetches and 28 events went onto the map all-day from the date-only listing
  // (audit cause 16, 2026-12-01). A hit whose page is not read this run is kept from the listing (all-day) only when it is within 3 days;
  // a later one waits for a run that reads its page, soonest first.
  const pages = pacedPages({ get: (u) => b.get(u) });
  const soon = (ctx.now || new Date()).getTime() + 3 * 86400000;
  for (const [url, p] of rows) {
    let raw = null, read = false;
    if (!b.st.stopped && b.left() > 0) {
      const r = await pages.get(url);
      if (r.ok) { eventPages++; read = true; raw = parseEventPage(r.text, url, p.city); }
      // a recurring event's page can show another date of the series (Metanoia Toolbox: listed Dec 15, page Dec 22): the page counts
      // only for the listing's day; otherwise the listing's date stands (all-day), since no later read will match either
      const day = String(p.ld.startDate || "").slice(0, 10);
      if (raw && /^\d{4}-\d{2}-\d{2}$/.test(day) && String(raw.hints.start || "").slice(0, 10) !== day) raw = null;
    }
    if (!raw) {
      if (!read && Date.parse(String(p.ld.startDate || "").slice(0, 10)) > soon) { waiting++; continue; }
      raw = ldToRaw(p.ld, url, { cityHint: p.city });
    }
    if (raw) raws.push(raw);
  }
  const out = finish(name, raws, sources);
  return { ...out, stats: { cities: plan.batch.length, seeded, cursor: cur.cursor, skippedCities: cur.skipped, listings, hits: rows.length, eventPages, waiting, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover };

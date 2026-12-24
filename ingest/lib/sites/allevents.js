// Allevents.in: the matcha page of each US city (an aggregator that also carries events announced on Instagram and Facebook).
//
// Public structure (read 2026-11-22):
//   robots.txt     https://allevents.in/robots.txt. "User-agent: *" disallows /manage/*, /go.php, a few /api/ templates, URLs with
//                  ?ref= tracking values and event paths of 2013 to 2021; Crawl-delay only for named SEO bots (not us). City and
//                  category pages are allowed.
//   city page      https://allevents.in/<city-slug>/matcha  (e.g. /new-york/matcha, /los-angeles/matcha). Server-rendered. Three
//                  JSON-LD blocks: an FAQPage ("What matcha Events are happening in New York Today ... X is happening on Sun 22 Nov
//                  2026 from 11:00 AM onwards at KINKA"), an array of about 13 schema.org Events (name, startDate as a DATE only,
//                  image, url, location{name, address{streetAddress, addressLocality, addressRegion}, geo}, organizer[], offers), and
//                  a BreadcrumbList. The search is fuzzy; the matcha word list decides.
//   event page     https://allevents.in/<city>/<slug>/<id>. Fetched only for a matcha event whose city-page entry ends on a later day than
//                  it starts: "From 2 Jan 2027 + 2 more" is one row in the city page, and the event page prints every date as a slot
//                  button, data-slot-label="Sat, 09 Jan, 2027 at 10:00 AM" (read 2026-12-24: Yu-Yubu's tasting, three Saturdays,
//                  of which only the first was stored). At most MAX_DATE_PAGES a run.
// Allevents lists many events that originate elsewhere (Eventbrite, Instagram), so confidence is capped at "likely" and
// duplicates of an event another site already has are dropped by title and day (see sites/index.js).
import { decode } from "../html.js";
import { zonedIso, tzFor } from "../tz.js";
import { ldEvents, ldToRaw, titleKey, siteBudget, gate, finish, skipped, CAP, CITY_STATE, planFor, hasMatcha } from "./common.js";
import { cityOf } from "../cities.js";

export const name = "allevents";
export const host = "allevents.in";

// A city entry (or a listed city's name) -> its page. The biggest city of a name, from 150,000 people, lives at /<slug>/matcha (as
// /new-york/matcha); every other city needs its state: /columbus-ga/matcha (read 2026-11-22; /columbus-oh/matcha redirects to /columbus/matcha).
export const cityUrl = (city) => {
  const c = cityOf(city);
  const bare = c.state === "DC" || (c.pop >= 150000 && CITY_STATE[c.name] === c.state);
  return `https://${host}/${c.state === "DC" ? "washington" : bare ? c.slug : `${c.slug}-${c.state.toLowerCase()}`}/matcha`;
};

export const MAX_DATE_PAGES = 40;
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// FAQ answers -> Map("title|yyyy-mm-dd" -> {h, mi}) for lines like "X is happening on Sun 22 Nov 2026 from 11:00 AM onwards at Y".
export function faqTimes(html) {
  const out = new Map();
  for (const x of ldEventsFaq(html)) {
    for (const m of x.matchAll(/(?:^|\s)- (.+?) is happening on \w{3} (\d{1,2}) (\w{3}) (\d{4}) from (\d{1,2}):(\d{2}) (AM|PM)/g)) {
      const mo = MON[m[3].toLowerCase()];
      if (!mo) continue;
      let h = +m[5] % 12; if (m[7] === "PM") h += 12;
      out.set(`${titleKey(decode(m[1]))}|${m[4]}-${String(mo).padStart(2, "0")}-${String(+m[2]).padStart(2, "0")}`, { h, mi: +m[6] });
    }
  }
  return out;
}

function* ldEventsFaq(html) {
  for (const m of String(html).matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    for (const x of Array.isArray(j) ? j : [j]) {
      if (x["@type"] !== "FAQPage") continue;
      for (const q of x.mainEntity || []) { const t = q.acceptedAnswer?.text; if (t) yield String(t).replace(/\s+/g, " "); }
    }
  }
}

// City page html -> [RawItem] (US, matcha filtered later by finish()). Times from the FAQ lines when they name the event.
export function parseCityPage(html, cityHint) {
  const times = faqTimes(html);
  const out = [];
  for (const ld of ldEvents(html)) {
    if (!ld.url || !/^https:\/\/allevents\.in\//.test(ld.url)) continue;
    const raw = ldToRaw({ ...ld, name: decode(ld.name || ""), description: decode(ld.description || "") }, ld.url, { cityHint });
    if (!raw) continue;
    raw.spansDays = String(ld.endDate || "").slice(0, 10) > String(ld.startDate).slice(0, 10);
    const day = String(ld.startDate).slice(0, 10);
    const t = times.get(`${titleKey(raw.hints.title)}|${day}`);
    if (t && raw.hints.all_day) {
      const [y, mo, d] = day.split("-").map(Number);
      raw.hints.start = zonedIso(tzFor({ city: raw.hints.city, state: raw.hints.state }) || "America/New_York", y, mo, d, t.h, t.mi);
      raw.hints.all_day = false;
    }
    out.push(raw);
  }
  return out;
}

// Event page html -> [{y, mo, d, h, mi}] for every date it prints as a slot, in order, once each.
export function slotDates(html) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/data-slot-label="\s*\w{3},\s*(\d{1,2})\s+(\w{3})[a-z]*,?\s+(\d{4})\s+at\s+(\d{1,2}):(\d{2})\s*(AM|PM)/gi)) {
    const mo = MON[m[2].toLowerCase()], h = (+m[4] % 12) + (/pm/i.test(m[6]) ? 12 : 0), key = `${m[3]}-${mo}-${+m[1]} ${h}:${m[5]}`;
    if (!mo || seen.has(key)) continue;
    seen.add(key);
    out.push({ y: +m[3], mo, d: +m[1], h, mi: +m[5] });
  }
  return out;
}

// One raw event + the event page's slots -> one raw event per printed date. The page says when each date starts, never when it ends.
// No slots: the event as it was.
export function perDate(raw, html) {
  const slots = slotDates(html);
  if (!slots.length) return [raw];
  const tz = tzFor({ city: raw.hints.city, state: raw.hints.state }) || "America/New_York";
  return slots.map((t) => ({ ...raw, hints: { ...raw.hints, start: zonedIso(tz, t.y, t.mo, t.d, t.h, t.mi), end: null, all_day: false } }));
}

export async function discover(ctx) {
  const { fetcher, sources = [], cap = CAP } = ctx;
  const b = siteBudget(fetcher, name, cap);
  const g = await gate(b, host);
  if (!g.ok) return skipped(g.reason);
  const plan = planFor(name, ctx);
  const seen = new Set(), raws = [];
  let pages = 0;
  for (const city of plan.batch) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(cityUrl(city));
    if (r.skipped) break;
    if (!r.ok) { plan.done(city, r.status === 404 ? "404" : "error"); continue; }
    pages++;
    const found = parseCityPage(r.text, { city: city.name, state: city.state });
    plan.done(city, found.some((x) => hasMatcha(x.text, x.description, x.hints?.title)) ? "ok" : "empty");
    for (const raw of found) if (!seen.has(raw.source_url)) { seen.add(raw.source_url); raws.push(raw); }
  }
  const all = [];
  let datePages = 0;
  for (const raw of raws) {
    const { spansDays, ...plain } = raw;
    if (!spansDays || datePages >= MAX_DATE_PAGES || b.st.stopped || !hasMatcha(raw.text, raw.description, raw.hints?.title)) { all.push(plain); continue; }
    datePages++;
    const r = await b.get(raw.source_url);
    all.push(...(r.ok ? perDate(plain, r.text) : [plain]));
  }
  const cur = plan.finish();
  const out = finish(name, all, sources);
  return { ...out, stats: { cities: plan.batch.length, cursor: cur.cursor, skippedCities: cur.skipped, cityPages: pages, datePages, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover };

// Recurring pop-ups as series: weekly market stalls, "every Saturday" stands, standing residencies.
// A record in data/series.json holds the rule and an end; each run turns it into dated occurrences (events flagged with `series`),
// so the map shows the pop-up on every day it is there. See docs/SERIES.md for the rules.
import fs from "node:fs";
import { promote, normStart } from "./review.js";
import { eventId } from "./write.js";
import { brunchy, PSEUDO_ID } from "./quality.js";
import { HOLD, isValidated } from "./validate.js";
import { STATES, tzFor } from "./tz.js";
import { findTime } from "./extract.js";
import { htmlToLines } from "./html.js";
import { notPopup } from "./quality.js";

export const SERIES_PATH = "data/series.json";
export const HORIZON_DAYS = 42;      // six weeks ahead by default
export const CONFIRM_MAX_DAYS = 28;  // an open-ended series is only extended while a source confirmed it this recently
const DAY = 86400000;
const WD = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const WD3 = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function readOverrides(path = "data/overrides.json") {
  try { return JSON.parse(fs.readFileSync(path, "utf8")); } catch { return {}; }
}

// A series is blocked (no dates are projected, its held future dates go) when data/overrides.json drops it by `series:<id>` or by
// `brand:<brand>` (case and punctuation ignored), or when it is a brunch or bar listing from an event site that only borrows matcha
// for its title: the same rule the writer applies to those listings (ingest/lib/quality.js).
const slug = (b) => String(b || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export function seriesBlocked(s, overrides = {}) {
  if (overrides["series:" + s.id]?.drop === true) return true;
  for (const [k, v] of Object.entries(overrides)) if (k.startsWith("brand:") && v?.drop === true && slug(k.slice(6)) === slug(s.brand)) return true;
  const matchaBrand = /matcha|\btea\b|\bcha\b|cha$/i.test(String(s.brand || ""));
  const eventSite = PSEUDO_ID.test(String(s.source_id || "")) || /(^|\.)(eventbrite|allevents|meetup)\./i.test(String(s.source_url || ""));
  return eventSite && !matchaBrand && brunchy(`${s.title} ${s.description || ""}`);
}

export function readSeries(path = SERIES_PATH) {
  try { return JSON.parse(fs.readFileSync(path, "utf8")).series || []; } catch { return []; }
}

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d) => Date.parse(`${d}T12:00:00Z`);
const addDays = (d, n) => ymd(dayMs(d) + n * DAY);
const weekdayOf = (d) => new Date(dayMs(d)).getUTCDay();
export const localToday = (now, tz) => new Date(now).toLocaleDateString("en-CA", { timeZone: tz || "UTC" });

export const ruleText = (s) => `weekly on ${[...s.weekdays].sort((a, b) => a - b).map((w) => WD[w]).join(", ")}`;

// The last date the series is shown on. A declared `until` always ends it; an open-ended series (extend: true) runs HORIZON_DAYS
// past today while `confirmed` is recent; everything else is not projected, only the dates a source listed (inside from..until).
export function limitOf(s, today) {
  const horizon = addDays(today, s.horizon_days || HORIZON_DAYS);
  if (s.ended) return s.ended < today ? addDays(today, -1) : s.ended;
  if (s.until) return s.until < horizon || !s.extend ? s.until : horizon;
  if (s.extend && s.confirmed && (dayMs(today) - dayMs(s.confirmed)) / DAY <= CONFIRM_MAX_DAYS) return horizon;
  return null; // open-ended and not confirmed lately: no new dates; the ones already held run out
}

// Dates of one series from today (or `from`) to its limit, by weekday, minus `skip`.
export function occurrences(s, today) {
  const limit = limitOf(s, today);
  if (!limit) return [];
  const out = [];
  for (let d = s.from && s.from > today ? s.from : today; d <= limit; d = addDays(d, 1)) {
    // A row the page reader wrote (auto) says nothing about holidays: no date is made for Christmas or New Year's Day.
    if (s.auto && /-(?:12-25|01-01)$/.test(d)) continue;
    if (s.weekdays.includes(weekdayOf(d)) && !(s.skip || []).includes(d)) out.push(d);
  }
  return out;
}

const dateOnlyTime = (t) => (/^\d{2}:\d{2}$/.test(t || "") ? t : null);

// Review-shaped items (what ingest/lib/review.js promotes) for every occurrence of one series. Confidence is the series' own (default "likely").
export function seriesItemsOf(s, now = new Date(), overrides = readOverrides()) {
  if (s.active === false || seriesBlocked(s, overrides)) return [];
  const today = localToday(now, s.tz);
  return occurrences(s, today).map((d) => {
    const t0 = dateOnlyTime(s.start_time), t1 = dateOnlyTime(s.end_time);
    return {
      brand: s.brand, handle: s.handle || null, source_id: s.source_id, title: s.title, tz: s.tz,
      start: t0 ? d + "T" + t0 : d, end: t0 && t1 ? d + "T" + t1 : null, all_day: !t0,
      venue: s.venue || "", address: s.address || "", city: s.city, state: s.state, zip: s.zip || null,
      lat: s.lat ?? null, lng: s.lng ?? null, source_url: s.source_url, evidence: s.evidence || [s.source_url],
      description: s.description || null, menu: s.menu || [], price: s.price || null, hours: s.hours || null, pay: s.pay || null,
      image_url: s.image_url || null, posts: s.posts || null, kind: s.kind || null,
      confidence: s.confidence || "likely", extracted_by: "manual", via: "series", // a date projected from the rule, not a fresh post (ingest/lib/validated.js)
      // A date made from the weekly rule is never validated by itself (docs/VALIDATION.md): it publishes only by merging into an event a
      // source printed for that day (seriesCandidates flags it), otherwise it is held.
      hold: HOLD.series,
      notes: "series " + s.id + ": " + ruleText(s) + (s.until ? ", until " + s.until : "") + "; " + (s.rule_source || "source states the rule"),
    };
  });
}

// Series -> pipeline candidates (through the review promote rules, so an occurrence that is an event already held merges into it
// and keeps its id), each carrying `series`. A held event on one of the series' dates is flagged even when nothing new is added.
export function seriesCandidates(list, existing, { sources = [], now = new Date(), overrides = readOverrides() } = {}) {
  // A date counts as listed (not projected) only when the held event on it is validated by a source of its own (docs/VALIDATION.md):
  // before 2026-12-01 a projected date, once written, was "held" on the next run and flagged listed.
  const held = new Set(existing.filter((e) => isValidated(e)).map((e) => e.id));
  const out = [];
  const stats = { series: 0, flagged: 0, added: 0, dropped: {} };
  for (const s of list) {
    const items = seriesItemsOf(s, now, overrides);
    if (!items.length) continue;
    stats.series++;
    const r = promote(items, existing, { sources, now });
    for (const [k, n] of Object.entries(r.stats.dropped)) stats.dropped[k] = (stats.dropped[k] || 0) + n;
    const today = localToday(now, s.tz);
    for (const c of r.candidates) {
      const projected = !held.has(c.id);
      c.series = { id: s.id, rule: ruleText(s), weekdays: [...s.weekdays].sort((a, b) => a - b), until: limitOf(s, today), source_url: s.source_url, projected };
      projected ? stats.added++ : stats.flagged++;
      out.push(c);
    }
  }
  return { candidates: out, stats };
}

// Held events that belong to a series that has since ended, been removed, or no longer lists that date: future occurrences go.
// Past ones stay (the writer expires them on its own clock).
export function endedOccurrences(existing, list, now = new Date(), overrides = readOverrides()) {
  const byId = new Map(list.map((s) => [s.id, s]));
  const gone = new Set();
  for (const e of existing) {
    if (!e.series || !e.series.id) continue;
    const s = byId.get(e.series.id);
    const tz = (s && s.tz) || e.tz;
    const today = localToday(now, tz);
    const day = String(e.start).slice(0, 10);
    if (day < today) continue;
    if (s && seriesBlocked(s, overrides)) { gone.add(e.id); continue; }
    if (!s || s.active === false) { if (e.series.projected) gone.add(e.id); continue; }
    const limit = limitOf(s, today);
    const listed = s.weekdays.includes(weekdayOf(day)) && !(s.skip || []).includes(day) && (!s.from || day >= s.from);
    if (!listed || (limit && day > limit) || (!limit && e.series.projected && day > (e.series.until || today))) gone.add(e.id);
  }
  return gone;
}

// A series the data suggests but nobody has recorded: three or more held dates of one source and place on the same weekday, a week
// apart, or text with a weekly phrase. For the human who writes data/series.json; nothing here creates events.
const RECURRING = /\bweekly\b|\b(?:every|each)\s+(?:other\s+|single\s+)?(?:sun|mon|tue|wed|thu|fri|sat)|\b(?:sun|mon|tues|wednes|thurs|fri|satur)days?\b/i;
export function detectSeries(events, list = [], today = ymd(Date.now())) {
  const known = new Set(list.map((s) => `${s.source_id}|${String(s.venue || "").toLowerCase()}`));
  const groups = new Map();
  for (const e of events) {
    if ((e.end || e.start).slice(0, 10) < today || e.status === "cancelled") continue;
    const k = `${e.source_id}|${String(e.venue || e.address || "").toLowerCase()}`;
    if (!String(e.venue || e.address || "").trim() || known.has(k)) continue;
    (groups.get(k) || groups.set(k, []).get(k)).push(e);
  }
  const out = [];
  for (const [k, v] of groups) {
    const days = [...new Set(v.map((e) => e.start.slice(0, 10)))].sort();
    const byWd = new Map();
    for (const d of days) (byWd.get(weekdayOf(d)) || byWd.set(weekdayOf(d), []).get(weekdayOf(d))).push(d);
    const weekly = [...byWd.entries()].filter(([, ds]) => ds.length >= 3 && ds.slice(1).every((d, i) => (dayMs(d) - dayMs(ds[i])) % (7 * DAY) === 0));
    const text = v.some((e) => RECURRING.test(`${e.title} ${e.description || ""} ${e.hours || ""}`));
    if (!weekly.length && !(text && days.length >= 2)) continue;
    const f = v[0];
    out.push({ key: k, brand: f.brand, venue: f.venue, city: `${f.city}, ${f.state}`, dates: days.length, weekdays: (weekly.length ? weekly.map(([w]) => w) : [...byWd.keys()]).map((w) => WD3[w]).join("/"), phrase: text, source_url: f.source_url });
  }
  return out.sort((a, b) => b.dates - a.dates);
}

// A page recheck: a series with recheck {url, pattern} is confirmed again today when the page still shows the pattern.
export async function recheckSeries(list, fetcher, now = new Date()) {
  const log = [];
  for (const s of list) {
    if (!s.recheck || s.active === false) continue;
    try {
      const r = await fetcher.get(s.recheck.url);
      // An auto row is read again the way it was found: the same weekday at the same place, not a pattern in the markup.
      const shows = () => (s.recheck.weekly ? standsOnPage(htmlToLines(r.text), { id: s.source_id, brand: s.brand, home_city: s.city, home_state: s.state }).some((x) => sameStand(s, x)) : new RegExp(s.recheck.pattern, "i").test(r.text));
      if (r.ok && shows()) { s.confirmed = localToday(now, s.tz); log.push(`${s.id}: confirmed`); }
      else log.push(`${s.id}: page ${r.ok ? "no longer shows the rule" : "not readable"} (confirmed ${s.confirmed})`);
    } catch (e) { log.push(`${s.id}: ${e.message}`); }
  }
  return log;
}

export function writeSeries(list, path = SERIES_PATH) {
  fs.writeFileSync(path, JSON.stringify({ about: "Recurring pop-ups. Rules in docs/SERIES.md; ingest expands them into dated events flagged with `series`.", series: list }, null, 1) + "\n");
}

// ---- places printed on a page ---------------------------------------------------------------------------------------------------------
// "Modera Germantown, 1420 Adams St, Nashville, TN 37208" -> {venue, address, city, state, zip}, or null when the text prints no street
// with its city and state. The street needs no suffix here ("245 El Camino Real, Tustin, CA 92780"): the city and state prove it.
const FULL_ADDR = /(?<![\d:.$])(\d{1,5}\s+(?!(?:am|pm|a\.m|p\.m|to|at|and|oz|\d+)\b)[A-Za-z0-9][^,|;•]{2,60}?),\s*(?:((?:Suite|Ste|Unit|Bldg|Floor|#)[^,]{1,14}),\s*)?([A-Z][A-Za-z.' -]{2,30}),\s*([A-Z]{2})\b(?:\s+(\d{5}))?/;
export function placeLine(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  const m = FULL_ADDR.exec(t);
  if (!m || !STATES.includes(m[4])) return null;
  const venue = t.slice(0, m.index).replace(/^\s*(?:location|address|where|place|venue)\s*:?\s*/i, "").replace(/[\s,:@|–—-]+$/, "").trim();
  return { venue: venue || null, address: [m[1], m[2]].filter(Boolean).join(" "), city: m[3].trim(), state: m[4], zip: m[5] || null };
}

// ---- weekly stands printed on a brand's own page (docs/LANES.md E1) --------------------------------------------------------------------
// "Hours: Every Saturday 9am-1pm" under "Yorba Linda Farmers Market" with its street is a series, not an event: no date is printed. The
// bridge writes a row of data/series.json (auto: true); nothing here makes an event. Its dates go through the same expansion and the same
// publish gate as a hand row: a projected date is held (HOLD.series) until a source prints that day.
const WD_SHORT = "(?:sun|mon|tue(?:s)?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)";
const WD_PLURAL = "(?:sun|mon|tues|wednes|thurs|fri|satur)days";
const WD_ANY = `${WD_SHORT}(?:days?)?\\b\\.?`;
const WEEKLY = new RegExp(`(?:\\b(?:every|each)\\s+(?:single\\s+)?${WD_ANY}|\\bweekly\\s+(?:on\\s+)?${WD_ANY}|\\b${WD_PLURAL}\\b)(?:\\s*(?:,|&|\\+|and)\\s*(?:every\\s+)?${WD_ANY})*`, "gi");
const LISTED = new RegExp(`^\\s*(${WD_SHORT}days?)\\s*[-\u2013\u2014:|]\\s*(?=[A-Z])`, "i"); // "Sunday - Texas Farmers' Market at Mueller 2006 Philomena St, ..."
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
// Not every week: the nth of a month, every other, a season, some of them, off for now; and store hours over a run of days.
const NOT_WEEKLY = new RegExp(`\\b(?:1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth|last)\\b[^.]{0,24}\\b${WD_ANY}|\\b(?:every other|alternat\\w+|bi-?weekly|biweekly|monthly|of (?:the|each|every) month|select|some|most|seasonal\\w*|winter|summer|spring|autumn|closed|paused|cancel+ed|ended|except|no longer|check (?:our|their|the|instagram|ig)\\b|used to)\\b|\\b${MONTH}\\b\\.?(?:\\s*\\d|\\s*(?:-|\u2013|\u2014|to|through)\\s*${MONTH}|\\s*$)|\\b${WD_SHORT}(?:day)?s?\\.?\\s*(?:-|\u2013|\u2014|to|through|thru)\\s*${WD_SHORT}(?:day)?s?\\b`, "i");
const CLOCK = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.?|p\.m\.?)|\bnoon\b/i;
const PLACE_WORD = /\b(?:markets?|marketplace|market hall|food hall|mall|galleria|plaza|park|square|garden|gardens|brewery|brewing|bakery|roasters|bookstore|books|studio|gallery|museum|library|hotel|church|swap meet|flea|night market|smorgasburg)\b/i;
const HEADING_LINE = /^(?:find us|where to find us|locations?|visit(?: us)?|markets?|(?:upcoming |weekly )?(?:events?|pop[\s-]?ups?|schedule|markets?)|come (?:say hi|see us|find us)\b.*|catch us|hours|address|when|where|menu|home|about(?: us)?|contact(?: us)?|shop)\s*[:!]?$/i;
const pad2 = (n) => String(n).padStart(2, "0");

// weeklyRule("SATURDAYS 9AM - 1PM") -> {weekdays: [6], start_time: "09:00", end_time: "13:00", rest}, or null when the text prints no
// every-week rule. rest is the text without the rule and the clock. Two rules in one line are one too many to pair with a place.
// listed: also "Sunday - <place>" (a line of a markets list).
export function weeklyRule(text, { listed = false } = {}) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 300 || NOT_WEEKLY.test(t)) return null;
  let hits = [...t.matchAll(WEEKLY)].map((m) => m[0]);
  if (!hits.length && listed) { const m = LISTED.exec(t); if (m) hits = [m[0]]; }
  if (hits.length !== 1) return null;
  const weekdays = [...new Set([...hits[0].matchAll(new RegExp(`\\b(${WD_SHORT})(?:days?)?\\b`, "gi"))].map((m) => WD3.indexOf(m[1].slice(0, 3).toLowerCase())))].filter((n) => n >= 0).sort((a, b) => a - b);
  if (!weekdays.length || weekdays.length > 3) return null; // four days a week or more is a shop's hours
  const outside = t.replace(hits[0], " ");
  const clock = CLOCK.test(outside) ? findTime(outside) : null;
  const hm = (x) => (x ? `${pad2(x.h)}:${pad2(x.mi)}` : null);
  const rest = outside.replace(/\b(?:from\s+|at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.?|p\.m\.?)?\s*(?:-|\u2013|\u2014|to|until|till)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.?|p\.m\.?)/gi, " ").replace(/\b(?:from\s+|at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.?|p\.m\.?)/gi, " ")
    .replace(/^\s*(?:hours|when|time|schedule)\s*:?/i, " ").replace(/\s+/g, " ").replace(/^[\s,:;|.@\u2013\u2014-]+|[\s,:;|\u2013\u2014-]+$/g, "").trim();
  return { weekdays, start_time: clock ? hm(clock.start) : null, end_time: clock ? hm(clock.end) : null, rest };
}

// A street alone on a line ("540 St Albans Dr"), without a city.
const STREET = /(?<![\d:.$])(\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][\w.' -]{1,40}\b(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pkwy|Parkway|Hwy|Highway|Ct|Court|Pl|Place|Sq|Square))\b\.?(?=\s*(?:[,|)(]|$))/;
const place1 = (l) => { const p = placeLine(l); if (p) return p; const m = STREET.exec(String(l || "")); return m ? { venue: String(l).slice(0, m.index).replace(/^\s*(?:location|address|where)\s*:?\s*/i, "").replace(/[\s,:@|-]+$/, "").trim() || null, address: m[1], city: null, state: null, zip: null } : null; };
// "OLD TOWN TUSTIN FARMERS MARKET" -> "Old Town Tustin Farmers Market"; a name in mixed case is kept as printed.
const venueName = (v) => { const s = String(v || "").replace(/^(?:at|@|the site of)\s+/i, "").replace(/\s+/g, " ").replace(/[\s,:|.\u2013\u2014-]+$/, "").trim(); return s === s.toUpperCase() && /\s/.test(s) ? s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s; };
const isName = (v) => !!v && v.length >= 3 && v.length <= 80 && /^[A-Z0-9@]/.test(v) && !HEADING_LINE.test(v) && !/[?!]$|https?:|\$\d/.test(v) && v.split(/\s+/).length <= 12;

// The weekly stands a page prints: [{weekdays, start_time, end_time, venue, address, city, state, zip, quote}]. A stand needs its rule and
// its place side by side on the page: on one line, or the venue on the line before and the street within three lines after (never past
// another rule). inBlock: the lines stand under an events heading or on a find-us page; elsewhere the street with its city and a venue
// that names a kind of place are both asked for, so a shop's own opening hours are not a stand.
export function standsOnPage(lines, source = {}, { inBlock = false } = {}) {
  const L = lines.map((l) => String(l).replace(/\s+/g, " ").trim());
  const ruleAt = L.map((l) => weeklyRule(l, { listed: inBlock || !!placeLine(l) }));
  // Another day's line: a rule, or a weekday with a clock or in the plural ("3RD THURSDAYS 5PM"). A name may hold a weekday ("FRIDAY NIGHT MUNCHIES").
  const daysAt = (j) => !!ruleAt[j] || new RegExp(`\\b${WD_PLURAL}\\b`, "i").test(L[j] || "") || (CLOCK.test(L[j] || "") && new RegExp(`\\b${WD_ANY}`, "i").test(L[j]));
  const out = [];
  ruleAt.forEach((r, i) => {
    if (!r) return;
    let at = place1(r.rest), used = at ? L[i] : null, venue = at ? at.venue : isName(r.rest) && (/^(?:at|@)\s/i.test(r.rest) || PLACE_WORD.test(r.rest)) ? r.rest : null;
    if (!venue && !at && /^(?:at|@)\s+[A-Z]/.test(r.rest) && isName(r.rest.replace(/^(?:at|@)\s+/, ""))) venue = r.rest;
    const before = i > 0 && !daysAt(i - 1) ? L[i - 1] : "";
    let nameLine = before;
    if (!at && before && place1(before)) { // venue, street, rule
      if (i + 1 < L.length && place1(L[i + 1]) && !daysAt(i + 1)) return; // a street on each side: which one is it?
      at = place1(before); used = before; nameLine = i > 1 && !daysAt(i - 2) ? L[i - 2] : "";
    }
    for (let j = i + 1; !at && j <= i + 3 && j < L.length && !daysAt(j); j++) { at = place1(L[j]); if (at) used = L[j]; }
    if (!venue && isName(nameLine) && !place1(nameLine)) venue = nameLine;
    if (!venue && at?.venue) venue = at.venue;
    venue = venueName(venue);
    if (!isName(venue)) venue = "";
    const city = at?.city || source.home_city || null, state = at?.state || source.home_state || null;
    if (!city || !state) return;
    if (inBlock ? !(at || PLACE_WORD.test(venue)) : !(at?.city && PLACE_WORD.test(venue))) return;
    if (source.kind === "cafe" && !PLACE_WORD.test(venue)) return;
    const quote = [...new Set([venue && nameLine && venueName(nameLine) === venue ? nameLine : "", L[i], used || ""])].filter(Boolean).join(" ");
    if (notPopup({ title: `${venue} ${L[i]}`, description: "" })) return;
    out.push({ weekdays: r.weekdays, start_time: r.start_time, end_time: r.end_time, venue, address: at?.address || "", city, state, zip: at?.zip || null, quote });
  });
  const uniq = out.filter((x, i) => out.findIndex((y) => standKey(y) === standKey(x)) === i);
  // One day, two places and no hours to tell them apart ("Saturday - Barton Creek ...", "Saturday - ... at Bell": they alternate): neither.
  const clash = (x) => uniq.some((y) => y !== x && y.weekdays.some((d) => x.weekdays.includes(d)) && (!x.start_time || !y.start_time));
  // One street with four days or more is a shop.
  const days = (a) => new Set(uniq.filter((x) => x.address === a).flatMap((x) => x.weekdays)).size;
  return uniq.filter((x) => !clash(x) && !(x.address && days(x.address) >= 4));
}

const words = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const dash = (s) => words(s).replace(/ /g, "-");
const standKey = (x) => `${x.weekdays.join("")}|${words(x.address) || words(x.venue)}`;
// Is this stand the series row? A shared weekday at the same street or venue.
export function sameStand(row, stand) {
  if (!stand.weekdays.some((d) => (row.weekdays || []).includes(d))) return false;
  const a = words(row.address).split(" ").slice(0, 3).join(" "), b = words(stand.address).split(" ").slice(0, 3).join(" ");
  const v = words(row.venue), w = words(stand.venue);
  return (!!a && a === b) || (!!v && !!w && (v === w || v.includes(w) || w.includes(v)));
}

// One stand -> a row of data/series.json. pageUrl is the page that prints it.
export function seriesRow(stand, source, pageUrl, now = new Date()) {
  const tz = tzFor({ city: stand.city, state: stand.state }) || tzFor({ city: source.home_city, state: source.home_state }) || "America/New_York";
  const today = localToday(now, tz), url = String(pageUrl).split("#")[0];
  return {
    id: `${dash(source.id).slice(0, 40)}-${dash(stand.venue || stand.address).slice(0, 40)}-${stand.weekdays.map((d) => WD3[d]).join("-")}`.replace(/-+/g, "-"),
    brand: source.brand, source_id: source.id, handle: source.instagram || null,
    title: `${source.brand} at ${stand.venue || stand.address}`, active: true, auto: true,
    weekdays: stand.weekdays, start_time: stand.start_time, end_time: stand.end_time, tz,
    from: null, until: null, skip: [], extend: true, horizon_days: HORIZON_DAYS, confirmed: today, confidence: "likely",
    venue: stand.venue, address: stand.address, city: stand.city, state: stand.state, zip: stand.zip, lat: null, lng: null,
    source_url: url, validated_from: url, evidence: [url],
    menu: stand.menu || [],
    rule_source: `the brand's own page prints "${stand.quote.slice(0, 200)}" (read ${today})`,
    recheck: { url, weekly: true },
  };
}

// Rows found today into the list (changed in place): a stand on file is confirmed again, a new one is added. A row a person ended
// (active: false, ended) stays ended, and a row whose brand or id is dropped by hand is not added. -> {added: [row], confirmed: [id]}.
export function mergeStands(list, rows, overrides = readOverrides()) {
  const added = [], confirmed = [];
  for (const r of rows) {
    const hit = list.find((s) => s.id === r.id || ((s.source_id === r.source_id || slug(s.brand) === slug(r.brand)) && sameStand(s, r)));
    if (hit) {
      if (hit.active === false || hit.ended) continue;
      if (!hit.confirmed || r.confirmed > hit.confirmed) { hit.confirmed = r.confirmed; confirmed.push(hit.id); }
      continue;
    }
    if (seriesBlocked(r, overrides)) continue;
    list.push(r); added.push(r);
  }
  return { added, confirmed };
}

export { normStart, eventId };

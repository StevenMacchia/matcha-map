// What a pop-up flyer prints, field by field (ocr-yield lane, 2026-12-05). Steven, 2026-12-05: "do your best with OCR on the instagram posts
// that you see these on to give more info / names / times / locations etc."
//
// Input: the readings of one post's pictures (ingest/lib/ocr.js createOcr().read, one per picture, carousel children included), read in
// memory from the media URL the Graph API returned; the picture itself is never kept. Output: the fields below, each with the row that
// printed it, so an event can say where every field came from. Nothing is looked up on the web and nothing is invented: a field is set
// only when the flyer prints it in rows read at LINE_CONF or better (decoration dropped word by word, ocr.js cleanRow), and a brand only
// when what the flyer prints matches the posting account or an account we already know (sources, the watch list, the roster, the site's
// brands).
//
// flyerFields(readings, ctx) -> {
//   rows:     [{text, conf}] the trusted rows in reading order (the text the extractor and a person can read)
//   dates:    [{day: "YYYY-MM-DD", row, weekday, relative?, posted?}]  explicit dates (ocr.js datesFromReading: month and day or 12/6, the
//             printed weekday must agree), lists and ranges included; a date in a deadline row ("valid through 12/4", "closed Dec 24") is
//             not an event day; a relative word ("THIS SATURDAY", "TOMORROW") only when neither the flyer nor the caption prints a date and
//             the post's own timestamp fixes the week (posted = the post's day; the quote says so)
//   times:    [{start: {h, mi}, end, row, inferred, day?}]  a time or a range; "11-3" with no am/pm only on a flyer that prints a date, read
//             as 11am-3pm by the hours pop-ups keep (inferred: true)
//   venue:    {name, row, how}  how: "@" (a "@ Venue" row), "at", "location", "above the street" (the name line over a street line), "host"
//             (a known host's name or handle, data/hosts.json)
//   address:  {address, city, state, zip, row}   city:  {city, state, row}
//   brand:    {name, handle, how}  how: "posting account", "posting account, printed on the flyer", "handle on the flyer", "name on the flyer"
//   handles:  [@handles printed on the flyer, read at 85 or better or known]   collaborators: the ones that are not the brand or the venue
//   notes:    ["while supplies last", "cash only", "free entry", "RSVP"]       menu: drink and food names (lower case, at most 8)
//   multi:    true when the flyer is a schedule (two dates or more and two places or more): the extractor pairs each date with its place
//   extract:  the rows handed to the extractor with the caption (dates and times; the whole flyer for a schedule)
//   notEvent: a reason when the flyer is a sale, a promo, a gift card or a closure, not a pop-up (its dates are not used)
// }
import fs from "node:fs";
import { findDates, findTime, parseAddress, menuFromText, payFromText, refDate } from "./extract.js";
import { STATES } from "./tz.js";
import { findCity } from "./cities.js";
import { usableRows, datesFromReading, eventMenuFromReading, fixDigits, LINE_CONF } from "./ocr.js";

const ymd = (d) => `${d.y}-${String(d.mo).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
export const titleCase = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/(,\s*|\s)([A-Z][a-z])\b(?=\.?\s*(?:\d{5}|,|$))/g, (m, a, st) => (STATES.includes(st.toUpperCase()) ? a + st.toUpperCase() : m)) : s);
const letters = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export const nameKey = (n) => String(n || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// ---- what we already know ---------------------------------------------------------------------------------------------------------------------
// The accounts a flyer's brand or handle may be matched to: data/sources.json, data/watchlist.json, data/roster.json, site/data/brands.json,
// and the hosts (data/hosts.json). Loaded once; a test passes its own.
let INDEX = null;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
export function knownIndex({ sources, watch, roster, brands, hosts } = {}) {
  const handles = new Map(); // handle (lower case) -> {handle, name, from}
  const names = new Map(); // nameKey (8+ letters, 2+ words) -> handle
  const add = (handle, name, from) => {
    const h = String(handle || "").replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9._]{2,30}$/.test(h)) return;
    if (!handles.has(h)) handles.set(h, { handle: h, name: name || null, from });
    const k = nameKey(name);
    if (k && k.replace(/[^a-z]/g, "").length >= 8 && /\s/.test(k) && !names.has(k)) names.set(k, h);
  };
  for (const s of sources || []) add(s.instagram, s.brand, "sources");
  for (const a of watch || []) add(a.handle, a.name, "watch list");
  for (const a of roster || []) add(a.handle, a.name, "roster");
  for (const b of brands || []) add(b.handle, b.name, "brands");
  const hostBy = new Map();
  for (const h of hosts || []) { if (h.handle) hostBy.set(String(h.handle).toLowerCase(), h); }
  const hostNames = (hosts || []).filter((h) => h.name && letters(h.name).length >= 6).map((h) => ({ key: nameKey(h.name), host: h }));
  return { handles, names, hostBy, hostNames };
}
export function loadIndex() {
  if (INDEX) return INDEX;
  const src = readJson("data/sources.json");
  const wl = readJson("data/watchlist.json");
  const ro = readJson("data/roster.json");
  const br = readJson("site/data/brands.json");
  const ho = readJson("data/hosts.json");
  INDEX = knownIndex({ sources: Array.isArray(src) ? src : src?.sources || [], watch: wl?.accounts || [], roster: ro?.accounts || [], brands: br?.brands || [], hosts: ho?.hosts || [] });
  return INDEX;
}

// ---- dates ------------------------------------------------------------------------------------------------------------------------------------
// A row that names a deadline or a closure, not a day to come out: "valid through 12/4", "order by Dec 3", "closed Dec 24 & 25".
const DEADLINE = /\b(?:valid|through|thru|until|till|ends?|ending|expires?|deadline|order by|orders? (?:close|due)|pre-?orders?|closed|closing|no pop-?ups?)\b/i;
// A flyer that is a sale, a promo, a gift card or a closure: its dates are not a pop-up's.
const NOT_EVENT = /\bgift cards?\b|\bpromo(?:tion)?\b|\bbuy \d+,? get \d+\b|\bbogo\b|\b\d{1,2}\s?% off\b|\bgiveaway\b|\bflash sale\b|\bpre-?orders?\b|\bwe (?:are|will be|'ll be) closed\b|\bclosed (?:on|for)\b|\bholiday hours\b|\bopening hours\b|\bupdated (?:opening )?hours\b|\bvendor call\b|\bcall for vendors\b|\bvendors? wanted\b|\bapply to (?:vend|be a vendor)\b|\binterested\? (?:email|dm|apply)\b/i;
const EVENT_WORD = /pop[\s-]?ups?\b|\bmarket\b|\bfest(?:ival)?\b|\bvendors?\b|\bbooth\b|\bcome (?:by|see|find)\b|\bjoin us\b|\bsee you\b|\bworkshop\b|\btasting\b|\bclass\b|\bevent\b/i;
const RELATIVE_ROW = /\b(?:this|next)\s+(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b|\btomorrow\b|\btonight\b|\btoday\b/i;
const DOW_FULL = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function flyerDates(readings, rows, { ref, caption, published_at, tz, maxAheadDays = 150 }) {
  const out = [], seen = new Set();
  const rowOf = new Map();
  for (const r of readings) for (const d of datesFromReading(r, ref)) {
    if (DEADLINE.test(d.row.split(/\d/)[0]) || /\b(?:valid|through|thru|until|deadline|closed|order by)\b/i.test(d.row)) continue;
    for (const x of d.dates) {
      // A year-less date far ahead is last season's (the extractor's stale-page guard); a printed year two away is a misread (ocr.js).
      const ahead = (Date.UTC(x.y, x.mo - 1, x.d) - Date.UTC(ref.y, ref.mo - 1, ref.d)) / 864e5;
      if (x.inferred && ahead > maxAheadDays) continue;
      const day = ymd(x);
      if (seen.has(day)) continue;
      seen.add(day);
      const o = { day, row: d.row, weekday: !!d.weekday };
      if (x.range) o.range = true;
      out.push(o);
      rowOf.set(day, d.row);
    }
  }
  // A date row that prints no weekday, next to a row that prints only a weekday and a time ("SAT 11AM-5PM" over "DEC12 LACKAWANNA STATION"):
  // the date must fall on that weekday, or on the other neighbour's (a misread "DEC 13" read "DEC 15" beside "SUN 11AM-5PM" is dropped).
  const WD = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|s|nes|rs|urday|sday|nesday)?\.?\b/gi;
  const DOWS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const hasDate = (t) => /\d{1,2}\/\d{1,2}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i.test(t);
  for (let k = out.length - 1; k >= 0; k--) {
    const d = out[k];
    if (d.weekday || d.relative) continue;
    const i = rows.findIndex((r) => r.text === d.row);
    if (i < 0) continue;
    const near = [rows[i - 1], rows[i + 1]].filter((r) => r && !hasDate(r.text) && WD.test(r.text));
    WD.lastIndex = 0;
    if (!near.length) continue;
    const days = near.flatMap((r) => [...r.text.matchAll(WD)].map((m) => DOWS[m[1].toLowerCase()]));
    const [y, mo, dd] = d.day.split("-").map(Number);
    if (!days.includes(new Date(Date.UTC(y, mo - 1, dd)).getUTCDay())) out.splice(k, 1);
  }
  if (out.length || !published_at) return out;
  // Relative words on the flyer: only when the caption prints no date either, the word says which week ("this", "next", "tomorrow",
  // "tonight", "today"; a bare weekday on a flyer is often opening hours), and the post's own day fixes it. The quote says so.
  if (findDates(String(caption || ""), ref).some((g) => ["md", "dm", "num"].includes(g.kind))) return out;
  const posted = refDate(published_at, tz);
  for (const r of rows) {
    if (!RELATIVE_ROW.test(r.text) || DEADLINE.test(r.text)) continue;
    const m = RELATIVE_ROW.exec(r.text);
    const g = findDates(m[0], posted).find((x) => ["rel", "weekday"].includes(x.kind));
    if (!g) continue;
    const d = g.dates[0];
    const ahead = (Date.UTC(d.y, d.mo - 1, d.d) - Date.UTC(posted.y, posted.mo - 1, posted.d)) / 864e5;
    if (ahead < 0 || ahead > 7) continue;
    const day = ymd(d);
    if (seen.has(day)) continue;
    seen.add(day);
    out.push({ day, row: r.text, weekday: false, relative: true, posted: ymd(posted), quote: `${m[0]} (posted ${ymd(posted)})` });
  }
  return out;
}

// ---- times ------------------------------------------------------------------------------------------------------------------------------------
const MER_FIX = (s) => String(s || "")
  .replace(/(\d)\s*([AaPp])\b(?!\.?\s*[Mm]\b)/g, (m, d, ap) => `${d}${ap.toLowerCase()}m`) // "11A - 3P" -> "11am - 3pm"
  .replace(/(\d)\s*([AaPp])\.\s*([Mm])\.?/g, (m, d, ap) => `${d}${ap.toLowerCase()}m`);
const HAS_MER = /\d\s*(?:am|pm)\b|\bnoon\b|\bmidnight\b/i;
const BARE_RANGE = /(?<![\d/$.:])(\d{1,2})(?::(\d{2}))?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?(?![\d/%.]|\s*(?:am|pm|%|oz|lbs?|ml|g\b|yrs?|years?))/i;
// "11-3" with no am/pm: a pop-up's hours. Start 7 to 11 is morning, 12 is noon, 1 to 6 is afternoon; the end is the first hour after the start.
export function inferRange(h1, m1, h2, m2) {
  if (!(h1 >= 1 && h1 <= 12 && h2 >= 1 && h2 <= 12)) return null;
  const s = (h1 >= 7 && h1 <= 11 ? h1 : h1 === 12 ? 12 : h1 + 12);
  const start = { h: s, mi: m1 || 0 };
  const cands = [h2 === 12 ? 12 : h2, h2 === 12 ? 24 : h2 + 12].map((h) => ({ h, mi: m2 || 0 }));
  const end = cands.find((e) => e.h * 60 + e.mi > s * 60 + start.mi && e.h * 60 + e.mi - (s * 60 + start.mi) <= 12 * 60);
  if (!end) return null;
  return { start, end: end.h === 24 ? { h: 0, mi: end.mi } : end };
}
function flyerTimes(rows, { dated }) {
  const out = [];
  for (const r of rows) {
    const t = MER_FIX(fixDigits(r.text));
    if (/\$\s?\d/.test(t) && !HAS_MER.test(t)) continue; // prices
    if (HAS_MER.test(t)) {
      const f = findTime(t);
      if (f) { out.push({ start: f.start, end: f.end, row: r.text, inferred: false, soldOut: !!f.untilSoldOut }); continue; }
    }
    if (!dated) continue;
    // a bare range only on a flyer that prints a date, never inside the date itself ("12/6-7", "Dec 5-6")
    const noDate = t.replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:\s*[-–&]\s*\d{1,2})?/gi, " ").replace(/\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:\s*[-–]\s*\d{1,2})?/g, " ");
    const m = BARE_RANGE.exec(noDate);
    if (!m) continue;
    const x = inferRange(+m[1], +m[2] || 0, +m[3], +m[4] || 0);
    if (x) out.push({ ...x, row: r.text, inferred: true });
  }
  return out;
}
const fmt = ({ h, mi }) => `${h % 12 || 12}${mi ? `:${String(mi).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
export const timeText = (t) => (t ? (t.end ? `${fmt(t.start)}–${fmt(t.end)}` : `from ${fmt(t.start)}`) : null);

// ---- places -----------------------------------------------------------------------------------------------------------------------------------
const GRID = /\b\d{1,5}\s?[NSEW]\.?\s+\d{1,5}\s?[NSEW]\b/;
const CITY_ST = /^\s*([A-Z][A-Za-z.'-]+(?:\s[A-Z][A-Za-z.'-]+){0,3}),?\s+([A-Z]{2})\b\.?(?:\s+(\d{5}))?/;
const VENUE_LEAD = /^\s*(?:@\s+|at\s+(?:the\s+)?|location\s*[:\-]\s*|where\s*[:?\-]\s*|venue\s*[:\-]\s*|📍\s*)([A-Za-z][\w'’&.\-]*(?:\s+[A-Za-z0-9&][\w'’&.\-]*){0,5})/i;
// (whole words: "HOMEFLOUR MARKET" is not "home", "Allston Hall" is not "all")
const NOT_VENUE = /^(?:\d|(?:noon|midnight|night|the door|your|our|my|home|work|least|most|all|any|once|first|last|this|next|today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|mon|tue|wed|thu|fri|sat|sun|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|pop|matcha|menu|the menu|link|dm|rsvp|info|details|ig|instagram|you|we|us|them)\b)/i;
const DATEISH = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\d{1,2}\/\d{1,2}|\b\d{1,2}\s*(?:am|pm)\b|\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*day\b/i;
const NAME_WORD = /^[\p{L}&'’.-]+$/u;
function nameLike(s) {
  const t = String(s || "").trim();
  if (t.length < 4 || t.length > 48 || DATEISH.test(t) || /\d/.test(t) || /@|#|https?:|www\./i.test(t)) return false;
  const ws = t.split(/\s+/);
  if (ws.length > 6 || !ws.every((w) => NAME_WORD.test(w))) return false;
  if (ws.filter((w) => /^[\p{Lu}]/u.test(w)).length < Math.ceil(ws.length / 2)) return false;
  return letters(t).length >= 4;
}
// A place noun ending a line names a venue; a line that starts with an event word names the event ("WINTER MARKET", "HOLIDAY POP-UP MARKET").
const OWN_LINE_VENUE = /\b(?:market|cafe|café|coffee|coffeehouse|roasters?|bakery|hall|park|plaza|studio|gallery|library|brewery|brewing|taproom|winery|hotel|center|centre|collective|house|room|lounge|bar|station|shop|farms?|garden|gardens|museum|church|school|commons|yard|depot|mall|bookstore|books|boutique|apartments|arcade)$/i;
const EVENT_NAME = /^(?:the\s+)?(?:holiday|winter|summer|spring|fall|autumn|christmas|xmas|night|pop-?up|weekend|monthly|weekly|artisan|craft|makers?|farmers|flea|matcha|vendor|community|local|small business|black-?owned|asian|aapi|lunar|valentine'?s?|grand opening|opening|annual|\d)/i;
function flyerPlace(rows, { index, own }) {
  const text = rows.map((r) => fixDigits(r.text).replace(/\b(\d{1,5})([NSEW])\s+(?=[A-Z])/g, "$1 $2 ").replace(/\s+/g, " ").trim());
  let address = null, city = null, venue = null;
  const addrs = [];
  for (let i = 0; i < text.length; i++) {
    const row = titleCase(text[i]);
    const a = parseAddress(row);
    const g = !a && GRID.test(text[i]);
    if (!a && !g) continue;
    // the city line under the street joins it ("240 E. Orangewood Ave.," / "Anaheim, CA 92802")
    const next = text[i + 1] && CITY_ST.exec(titleCase(text[i + 1]));
    const line = next && STATES.includes(next[2]) && !(a && a.city) ? `${text[i].replace(/[,\s]+$/, "")}, ${text[i + 1]}` : text[i];
    const b = parseAddress(titleCase(line)) || a;
    const m = !b && CITY_ST.exec(titleCase(line.replace(GRID, "").replace(/^[\s.,]+/, "")));
    const o = b ? { address: b.address, city: b.city || null, state: b.state || null, zip: b.zip || null, row: line, i }
      : { address: GRID.exec(text[i])[0], city: m && STATES.includes(m[2]) ? m[1] : null, state: m && STATES.includes(m[2]) ? m[2] : null, zip: m?.[3] || null, row: line, i };
    addrs.push(o);
  }
  if (addrs.length) address = addrs[0];
  for (const row of text) {
    const m = CITY_ST.exec(titleCase(row));
    if (m && STATES.includes(m[2]) && !parseAddress(titleCase(row)) && row.replace(m[0], "").replace(/[^\p{L}]/gu, "").length < 6) { city = { city: m[1], state: m[2], row }; break; }
  }
  if (!city && address?.city) city = { city: address.city, state: address.state, row: address.row };
  // The venue: a lead word ("@ Venue", "at the Venue", "Location: Venue", a pin), a known host's name or handle, or the name line over the
  // street line. Never the brand's own name, a city, a date or a time.
  const ownKeys = new Set((own || []).map(letters).filter(Boolean));
  const okVenue = (v) => v && !NOT_VENUE.test(v) && letters(v).length >= 4 && !ownKeys.has(letters(v)) && !(city && letters(v) === letters(city.city));
  for (const row of text) {
    const m = VENUE_LEAD.exec(row);
    if (m) {
      const v = m[1].replace(/\s+(?:on|from|at|in)\s.*$/i, "").replace(/[.,;:!]+$/, "").trim();
      if (okVenue(v) && !DATEISH.test(v)) { venue = { name: titleCase(v), row, how: /^\s*@/.test(row) ? "@" : /^\s*at\s/i.test(row) ? "at" : "location" }; break; }
    }
  }
  if (!venue && index) {
    // A known host: its handle printed ("@durhamcentralpark") or its full name.
    for (const row of text) {
      for (const h of row.matchAll(/@([A-Za-z0-9._]{3,30})/g)) { const host = index.hostBy.get(h[1].toLowerCase().replace(/\.$/, "")); if (host) { venue = { name: host.name, row, how: "host", address: host.address || null, city: host.city || null, state: host.state || null }; break; } }
      if (venue) break;
      const k = ` ${nameKey(row)} `;
      const hit = index.hostNames.find((x) => x.key && k.includes(` ${x.key} `));
      if (hit) { venue = { name: hit.host.name, row, how: "host", address: hit.host.address || null, city: hit.host.city || null, state: hit.host.state || null }; break; }
    }
  }
  if (!venue && address && address.i > 0) {
    const above = text[address.i - 1];
    if (nameLike(above) && okVenue(above) && !EVENT_NAME.test(above) && !/\b(?:edition|fest(?:ival)?|night|market day|series|presents?)$/i.test(above) && !CITY_ST.test(titleCase(above))) venue = { name: titleCase(above), row: above, how: "above the street" };
  }
  if (!venue) {
    for (const row of text) {
      if (!OWN_LINE_VENUE.test(row) || EVENT_NAME.test(row) || !nameLike(row) || !okVenue(row) || row.split(/\s+/).length < 2 || CITY_ST.test(titleCase(row))) continue;
      venue = { name: titleCase(row), row, how: "own line" };
      break;
    }
  }
  if (address) delete address.i;
  if (venue) venue.name = tidyVenue(venue.name);
  return { venue, address, city, places: new Set(addrs.map((a) => letters(a.address))).size };
}
// A name printed twice side by side ("Kuns Park Kuns Park", two day columns) is the name once; a trailing "pop-up" is the event, not the place.
export function tidyVenue(s) {
  let t = String(s || "").replace(/\s+(?:pop-?ups?|popup)$/i, "").trim();
  const w = t.split(/\s+/);
  if (w.length % 2 === 0 && w.length >= 2 && w.slice(0, w.length / 2).join(" ").toLowerCase() === w.slice(w.length / 2).join(" ").toLowerCase()) t = w.slice(0, w.length / 2).join(" ");
  return t;
}

// A schedule row prints the day and the place together ("DEC 05 SEPHORA", "12/12  KINGFISHER CAFE", "SAT 12/5 @ THE YARD"): what is left of
// the row once the date, the weekday, the time and the separators are taken out is that day's venue, when it reads as a name.
// -> {day: {name, row}}
const DATE_BITS = new RegExp(`\\b${"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"}\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?(?:\\s*[-–&+]\\s*\\d{1,2}(?:st|nd|rd|th)?)?(?:,?\\s*20\\d\\d)?|\\b\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?(?:\\s*[-–]\\s*\\d{1,2})?|\\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?(?=\\s|,|$)|\\b\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?\\s*[-–]\\s*\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)\\b|\\b\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)\\b`, "gi");
function dateVenues(dates, { own, city }) {
  const out = {};
  const ownKeys = new Set((own || []).map(letters).filter(Boolean));
  for (const d of dates) {
    if (d.relative || out[d.day]) continue;
    const rest = fixDigits(d.row).replace(DATE_BITS, " ").replace(/^[\s|•·,:;@–—-]+|[\s|•·,:;–—-]+$/g, "").replace(/^(?:at|@)\s+/i, "").replace(/\s+/g, " ").trim();
    if (!rest || !nameLike(rest) || NOT_VENUE.test(rest) || ownKeys.has(letters(rest)) || (city && letters(rest) === letters(city.city))) continue;
    if (/\b(?:pop-?ups?|market|schedule|events?|menu|matcha|cafe|coffee)\b/i.test(rest) && rest.split(/\s+/).length === 1) continue; // a heading word alone
    // one word only after the date ("DEC 05 SEPHORA"), never a weekday the reader clipped ("RIDAY, DECEMBER 12")
    if (rest.split(/\s+/).length === 1) {
      DATE_BITS.lastIndex = 0;
      const m = DATE_BITS.exec(fixDigits(d.row));
      if (!m || fixDigits(d.row).toLowerCase().indexOf(rest.toLowerCase()) < m.index || /^[a-z]?(?:onday|uesday|ednesday|hursday|riday|aturday|unday)$/i.test(rest)) continue;
    }
    const name = tidyVenue(titleCase(rest));
    if (letters(name).length >= 4) out[d.day] = { name, row: d.row };
  }
  return out;
}

// A schedule set in blocks, often two columns of them: the place's name, its street under it, the day and hours under that. Read across, the
// columns mix ("573 2nd St, Encinitas 937 S Coast Hwy 101"), so each day line looks up its own column by position. Mochi's Matcha,
// 2026-12-29: all four January dates were pinned at one address in Carlsbad, NM; the flyer prints Encinitas, San Diego and Carlsbad, CA.
// Only days flyerDates accepted count, and only with a street over them. -> {day: {venue, address, city, state, time, row}}, {} under two stops.
const STOP_TAIL = /\s+(?:grand opening|opening|pop-?ups?)$/i;
function flyerStops(readings, dates, { ref, own }) {
  const days = new Set(dates.filter((d) => !d.relative).map((d) => d.day));
  const ownKeys = new Set((own || []).map(letters).filter(Boolean));
  const stops = [];
  for (const r of readings) {
    const lines = (r.lines || []).filter((l) => l.box && l.conf >= LINE_CONF);
    const over = (l) => {
      const h = l.box.y1 - l.box.y0;
      return lines.filter((o) => o !== l && Math.abs(o.box.x0 - l.box.x0) <= h && o.box.y1 <= l.box.y0 + h * 0.3 && l.box.y0 - o.box.y1 <= h * 1.6).sort((a, b) => b.box.y1 - a.box.y1)[0] || null;
    };
    for (const l of lines) {
      const text = fixDigits(l.text);
      const got = [...new Set(findDates(text, ref).filter((g) => ["md", "dm", "num"].includes(g.kind)).flatMap((g) => g.dates.map(ymd)))].filter((d) => days.has(d));
      if (!got.length) continue;
      const street = over(l), a = street && parseAddress(titleCase(fixDigits(street.text)));
      if (!a) continue;
      const top = over(street), name = top ? titleCase(top.text).replace(STOP_TAIL, "").trim() : "";
      const venue = name && nameLike(name) && !NOT_VENUE.test(name) && !ownKeys.has(letters(name)) ? tidyVenue(name) : null;
      const tail = /,\s*([A-Z][A-Za-z.' -]{2,28})$/.exec(titleCase(street.text).trim())?.[1]?.trim() || null; // "573 2nd St, Encinitas"
      const c = a.city ? null : tail && findCity(tail);
      const t = findTime(MER_FIX(text));
      stops.push({ days: got, venue, address: a.address, city: a.city || (tail && !/\d/.test(tail) ? tail : null), state: a.state || c?.state || null, time: t ? { start: t.start, end: t.end || null } : null, row: `${top && venue ? `${top.text} | ` : ""}${street.text} | ${l.text}` });
    }
  }
  if (new Set(stops.map((s) => letters(s.address))).size < 2) return {};
  // A stop that prints no state takes the one the others agree on, and a town its own name ends in ("Always Hungry Carlsbad").
  const states = [...new Set(stops.map((s) => s.state).filter(Boolean))];
  const out = {}, twice = new Set();
  for (const s of stops) {
    if (!s.state && states.length === 1) s.state = states[0];
    if (!s.city && s.state && s.venue) { const w = s.venue.split(" "); for (const n of [2, 1]) { const c = w.length > n && findCity(w.slice(-n).join(" "), s.state); if (c) { s.city = c.name; break; } } }
    const { days: ds, ...o } = s;
    for (const d of ds) { if (out[d]) twice.add(d); else out[d] = o; }
  }
  for (const d of twice) delete out[d]; // two places on one day: the extractor's own reading stands
  return out;
}

// ---- brand, handles, notes ------------------------------------------------------------------------------------------------------------------
const HANDLE = /(?<![\w.])@([A-Za-z0-9._]{3,30})/g;
function flyerHandles(rows, index) {
  const out = [];
  for (const r of rows) {
    const words = (r.lines || []).flatMap((l) => l.words || []);
    for (const m of r.text.matchAll(HANDLE)) {
      const h = m[1].replace(/\.+$/, "").toLowerCase();
      const w = words.find((x) => String(x.text).toLowerCase().includes(h));
      const known = index?.handles.has(h);
      if (known || !w || w.conf >= 85) if (!out.includes(h)) out.push(h);
    }
  }
  return out;
}
function flyerBrand(rows, handles, { account, index }) {
  const all = ` ${nameKey(rows.map((r) => r.text).join(" "))} `;
  const flat = letters(rows.map((r) => r.text).join(" "));
  if (account?.handle) {
    const h = String(account.handle).toLowerCase();
    const printed = handles.includes(h) || (letters(h).length >= 5 && flat.includes(letters(h))) || (letters(account.name).length >= 5 && flat.includes(letters(account.name)));
    return { name: account.name || account.handle, handle: account.handle, how: printed ? "posting account, printed on the flyer" : "posting account" };
  }
  if (!index) return null;
  for (const h of handles) { const k = index.handles.get(h); if (k && !index.hostBy.has(h)) return { name: k.name || h, handle: h, how: `handle on the flyer (${k.from})` }; }
  for (const [k, h] of index.names) if (all.includes(` ${k} `) && !index.hostBy.has(h)) { const x = index.handles.get(h); return { name: x?.name || h, handle: h, how: `name on the flyer (${x?.from || "known"})` }; }
  return null;
}
const NOTES = [
  ["while supplies last", /\bwhile supplies last\b|\buntil (?:we )?sell out\b|\b(?:until|till|til) sold out\b|\buntil we run out\b/i],
  ["first come, first served", /\bfirst come,? first serve/i],
  ["free entry", /\bfree (?:entry|admission|event|to attend)\b/i],
  ["RSVP", /\brsvp\b/i],
  ["limited spots", /\blimited (?:spots|seats|seating|tickets)\b/i],
];
function flyerNotes(text) {
  const out = NOTES.filter(([, re]) => re.test(text)).map(([n]) => n);
  const pay = payFromText(text);
  if (pay && /only/.test(pay)) out.push(pay);
  return out;
}

// ---- all fields -------------------------------------------------------------------------------------------------------------------------------
// readings: one per picture. ctx: {ref (the post's day, {y,mo,d}), caption, published_at, tz, account: {handle, name} (the posting account,
// null for a hashtag sighting), index (knownIndex; loadIndex() by default)}.
export function flyerFields(readings, { ref, caption = "", published_at = null, tz = "America/New_York", account = null, index = undefined } = {}) {
  const idx = index === undefined ? loadIndex() : index;
  const rs = (readings || []).filter(Boolean);
  const rows = [];
  for (const r of rs) for (const u of usableRows(r, LINE_CONF)) if (/\p{L}{2}|\d/u.test(u.text)) rows.push({ text: fixDigits(u.text), conf: u.conf, lines: u.lines });
  // date rows another pass read whole join the rows (ocr.js trustedText does the same)
  const text = rows.map((r) => r.text).join("\n");
  const allText = `${text}\n${caption}`;
  const notEvent = NOT_EVENT.test(text) && !EVENT_WORD.test(text) ? (NOT_EVENT.exec(text)[0]) : null;
  let dates = notEvent ? [] : flyerDates(rs, rows, { ref, caption, published_at, tz });
  for (const d of dates) if (!rows.some((r) => r.text === d.row) && !d.relative) rows.push({ text: d.row, conf: LINE_CONF, lines: [] });
  const times = flyerTimes(rows, { dated: dates.length > 0 || findDates(String(caption), ref).some((g) => ["md", "dm", "num"].includes(g.kind)) });
  const handles = flyerHandles(rows, idx);
  const brand = flyerBrand(rows, handles, { account, index: idx });
  const place = flyerPlace(rows, { index: idx, own: [brand?.name, brand?.handle, account?.name, account?.handle] });
  const hostHandle = place.venue?.how === "host" ? [...idx?.hostBy?.entries() || []].find(([, h]) => h.name === place.venue.name)?.[0] : null;
  const collaborators = handles.filter((h) => h !== String(brand?.handle || "").toLowerCase() && h !== hostHandle);
  const menuSet = new Set();
  for (const r of rs) for (const n of eventMenuFromReading(r)) menuSet.add(n);
  if (menuSet.size < 3) for (const n of menuFromText(text)) menuSet.add(String(n).toLowerCase());
  const menu = [...menuSet].filter((n) => n && n.length <= 40).slice(0, 8);
  const notes = flyerNotes(text);
  const byDay = dateVenues(dates, { own: [brand?.name, brand?.handle, account?.name, account?.handle], city: place.city });
  const stops = flyerStops(rs, dates, { ref, own: [brand?.name, brand?.handle, account?.name, account?.handle] });
  const multi = dates.length >= 2 && (place.places >= 2 || new Set(Object.values(byDay).map((v) => letters(v.name))).size >= 2);
  // The rows the extractor reads with the caption: the date and time rows (a flyer's other words would hand it junk venues), the whole flyer
  // for a schedule so each date finds its own place.
  const dateRows = new Set(dates.map((d) => d.row));
  const timeRows = new Set(times.map((t) => t.row));
  const extract = multi ? rows.map((r) => r.text).join("\n") : rows.filter((r) => dateRows.has(r.text) || timeRows.has(r.text)).map((r) => r.text).join("\n");
  return { rows: rows.map((r) => ({ text: r.text, conf: r.conf })), text, dates, times, venue: place.venue, address: place.address, city: place.city, places: place.places, dateVenues: byDay, stops, brand, handles, collaborators, notes, menu, multi, extract, notEvent, allText: allText.length };
}

// The time a flyer prints for one day: a time on that day's own row or the row under it, else the flyer's only time. -> time or null.
export function timeForDay(f, day) {
  if (!f?.times?.length) return null;
  const d = (f.dates || []).find((x) => x.day === day);
  if (d) {
    const i = (f.rows || []).findIndex((r) => r.text === d.row);
    const own = f.times.find((t) => t.row === d.row) || (i >= 0 && f.rows[i + 1] && !(f.dates || []).some((x) => x.row === f.rows[i + 1].text) ? f.times.find((t) => t.row === f.rows[i + 1].text) : null);
    if (own) return own;
  }
  const distinct = new Set(f.times.map((t) => timeText(t)));
  return distinct.size === 1 ? f.times[0] : null;
}

// The fields in the shape kept on a raw item (raw.ocr_fields) and in the local sample: plain JSON, rows cut to 120 characters.
export function compactFields(f) {
  if (!f) return null;
  const cut = (s) => String(s || "").slice(0, 120);
  return {
    dates: f.dates.map((d) => ({ ...d, row: cut(d.row) })),
    times: f.times.map((t) => ({ start: t.start, end: t.end || null, row: cut(t.row), inferred: !!t.inferred, ...(t.soldOut ? { soldOut: true } : {}) })),
    venue: f.venue ? { ...f.venue, row: cut(f.venue.row) } : null,
    dateVenues: Object.fromEntries(Object.entries(f.dateVenues || {}).slice(0, 12).map(([k, v]) => [k, { name: v.name, row: cut(v.row) }])),
    ...(Object.keys(f.stops || {}).length ? { stops: Object.fromEntries(Object.entries(f.stops).slice(0, 12).map(([k, v]) => [k, { ...v, row: cut(v.row) }])) } : {}),
    address: f.address ? { ...f.address, row: cut(f.address.row) } : null,
    city: f.city ? { ...f.city, row: cut(f.city.row) } : null,
    brand: f.brand, handles: f.handles.slice(0, 8), collaborators: f.collaborators.slice(0, 6), notes: f.notes, menu: f.menu, multi: f.multi,
    rows: f.rows.slice(0, 40).map((r) => ({ text: cut(r.text), conf: r.conf })), extract: String(f.extract || "").slice(0, 1200), notEvent: f.notEvent || null,
  };
}

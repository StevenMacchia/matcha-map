// Shared by `npm run ingest` and `npm run watch`: RawItems -> candidates, then dedupe, geocode, merge, write.
import fs from "node:fs";
import { endedOccurrences, readSeries } from "./series.js";
import { extract, richFields, parseAddress, findTime } from "./extract.js";
import { STATES } from "./tz.js";
import { downloadImages, pruneImages } from "./images.js";
import { improve } from "./llm.js";
import { validationFor, gateEvents } from "./validate.js";
import { SITE_ORDER } from "./sites/common.js";
import { matoKind, isMatoSource, isPseudoId, eventId, mergeEvents, readEvents, writeEvents, endMs, KEEP_PAST_DAYS, holdForReview, readOverridesFile } from "./write.js";
import { readerOf, readerOfRaw } from "./validated.js";
import { textSignal } from "./popup-signal.js"; // signal: "text" when the candidate's own text prints a strong matcha word, or the whole caption does and made one candidate; keepEvent reads it (docs/VALIDATION.md)
import { timeForDay, timeText } from "./flyer.js";
import { zonedIso, tzFor } from "./tz.js";
import { findCity } from "./cities.js";
import { dropCoveredBios } from "./bio.js";

const CONF = ["unsure", "likely", "confirmed"];

// raw.ocr_place (one line as the picture prints it) -> extract() place hints {address, city, state} | {venue} | {city, state}, or null.
export function ocrPlaceHints(line) {
  const t = String(line || "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const tail = (rest) => { const m = /^\s*,?\s*([A-Z][A-Za-z.'-]*(?:\s[A-Z][A-Za-z.'-]*){0,3}),?\s+([A-Z]{2})\b/.exec(rest); return m && STATES.includes(m[2]) ? { city: m[1], state: m[2] } : {}; };
  const a = parseAddress(t);
  if (a) return { address: a.address, ...(a.city && a.state ? { city: a.city, state: a.state } : {}) };
  const grid = /^(\d{1,5}\s+[NSEW]\.?\s+\d{1,5}\s+[NSEW]\b\.?)(.*)$/.exec(t); // a Utah-style grid address, "125 W 7200 S"
  if (grid) return { address: grid[1], ...tail(grid[2]) };
  const v = /^(?:@|at\s+|location\s*:\s*|where\s*:\s*)(.+)$/i.exec(t);
  if (v) { const venue = (t.startsWith("@") ? "@" : "") + v[1].replace(/[.,;:!]+$/, "").trim(); return venue.replace(/^@/, "") && !/^\d{1,2}(?::\d\d)?\s*(?:am|pm)?\b/i.test(venue) ? { venue } : null; } // never a time ("at 5pm")
  const cs = /^([A-Z][A-Za-z .'-]+),\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/.exec(t);
  if (cs && STATES.includes(cs[2])) return { city: cs[1].trim(), state: cs[2] };
  return null;
}

// The place a flyer prints (raw.ocr_fields, ingest/lib/flyer.js), as extract() place hints: its venue (a lead word, a known host, the name
// line over the street), its street and its city. null when it prints none, and for a schedule (several dates and places: the extractor pairs
// each date with its own place from the flyer's rows). withVenue: false leaves the venue to the caption.
export function flyerHints(f, { withVenue = true } = {}) {
  if (!f || typeof f !== "object" || f.multi) return null;
  const o = {};
  if (withVenue && f.venue?.name) o.venue = f.venue.name;
  const street = f.address?.address || (f.venue?.how === "host" ? f.venue.address : null);
  if (street) o.address = street;
  const city = f.address?.city ? f.address : f.city?.city ? f.city : f.venue?.how === "host" && f.venue.city ? f.venue : null;
  if (city?.city && STATES.includes(city.state)) { o.city = city.city; o.state = city.state; }
  return Object.keys(o).length ? o : null;
}
const sameName = (a, b) => String(a || "").toLowerCase().replace(/[^a-z0-9]/g, "") === String(b || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Where each field of an event read with a flyer came from (event.read_from, ocr-yield lane): the date (flyer or caption, with the
// flyer's printed row), the time (flyer, caption, or none), the place (flyer street, flyer venue, flyer city, a known host on the flyer, or
// the caption) and the brand (the posting account, printed on the flyer or not).
function flyerReadFrom(c, raw0, f, { timeFromFlyer, placeFromFlyer }) {
  const day = String(c.start).slice(0, 10);
  const onFlyer = raw0.validation === "ocr" && Array.isArray(raw0.ocr?.dates) && raw0.ocr.dates.includes(day);
  const place = placeFromFlyer ? (c.address && f.address ? "flyer street" : f.venue?.how === "host" ? "flyer host" : c.venue && (f.venue || f.dateVenues?.[day]) ? "flyer venue" : "flyer city")
    : c.address ? "address" : c.venue ? "caption venue" : c.cityInferred ? "home" : "city";
  return { ...(c.read_from || {}), date: c.date_from || null, date_on: onFlyer ? "flyer" : "caption", time: timeFromFlyer ? "flyer" : c.timed ? (findTime(String(raw0.text || "")) ? "caption" : "flyer") : null, place, ...(f.brand?.how ? { brand: String(f.brand.how).slice(0, 80) } : {}) };
}
// The flyer's extra detail for the event (event.flyer): notes ("while supplies last", "cash only", "RSVP"), collaborator handles, and the
// rows that printed the date, the time and the place (at most 6), so the card and the event page can show more and a person can check.
function flyerDetail(f, day) {
  const d = (f.dates || []).find((x) => x.day === day);
  const t = timeForDay(f, day);
  const rows = [...new Set([d?.row, t?.row, f.venue?.row, f.address?.row, f.city?.row].filter(Boolean))].slice(0, 6).map((r) => String(r).slice(0, 120));
  const o = {};
  if (f.notes?.length) o.notes = f.notes.slice(0, 4);
  if (f.collaborators?.length) o.collaborators = f.collaborators.slice(0, 6);
  if (rows.length) o.rows = rows;
  return Object.keys(o).length ? o : null;
}

// raw.ocr_menu in the event menu's shape, or [] (anything else is ignored).
export const ocrMenuOf = (raw) => (Array.isArray(raw?.ocr_menu) ? [...new Set(raw.ocr_menu.filter((x) => typeof x === "string").map((x) => x.trim().toLowerCase()).filter((x) => x && x.length <= 40))].slice(0, 8) : []);

// One RawItem -> geocode-ready candidates for a source.
export async function itemToCandidates(raw0, source, now, handle) {
  // A post whose picture was read (ocr-menus lane, ingest/lib/ocr.js: raw.validation "ocr", raw.ocr_text the trusted lines of the
  // picture) is read with its caption and those lines together; validate.js marks a date "ocr" only when raw.ocr.dates holds its day.
  // Since 2026-12-05 the rows handed over are the flyer's date and time rows (raw.ocr_fields.extract; the whole flyer for a schedule), so the
  // flyer's other words cannot become a venue; raw.ocr_text (all trusted rows) when an older item has no fields.
  const fl = raw0.ocr_fields && typeof raw0.ocr_fields === "object" ? raw0.ocr_fields : null;
  const flyerText = raw0.validation === "ocr" ? (fl ? fl.extract || raw0.ocr_text : raw0.ocr_text) : null;
  let raw = flyerText ? { ...raw0, text: [raw0.text, flyerText].filter(Boolean).join("\n") } : raw0;
  let cands = extract(raw, { source, now });
  // A venue the extractor found only in the flyer's date and time rows ("Riday" out of a misread "FRIDAY, DECEMBER 4") is not a place: the
  // flyer's venue comes from its own reader (flyer.js), the caption's from the caption.
  if (flyerText && fl && !fl.multi) {
    const cap = String(raw0.text || "").toLowerCase();
    cands = cands.map((c) => (c.venue && !cap.includes(String(c.venue).toLowerCase().replace(/^@/, "")) && !(fl.venue && sameName(c.venue, fl.venue.name)) ? { ...c, venue: "", title: String(c.title || "").replace(/ at .*$/, "") } : c));
  }
  // The place the post's picture prints (raw.ocr_place, ocr-menus lane: the trusted line with a street, a grid address, "City, ST 12345"
  // or an @/at/location: venue), used only when the caption read gives no venue and no street: it becomes the place hint and the text is
  // read again. A hashtag post dated by its caption or picture then has its printed place (validate.js).
  // (ocr-yield lane) The flyer's fields (raw.ocr_fields) come first: venue, street and city, each from its own row; raw.ocr_place for an
  // item read before them. When the caption names a venue but no street, the flyer's street and city join it if the flyer names no other venue.
  const noPlace = cands.length && cands.every((c) => !String(c.venue || "").trim() && !String(c.address || "").trim());
  const noStreet = cands.length && !noPlace && cands.every((c) => !String(c.address || "").trim()) && (!fl?.venue || cands.some((c) => sameName(c.venue, fl.venue.name)));
  const ocrHints = noPlace ? (fl ? flyerHints(fl) : raw0.ocr_place ? ocrPlaceHints(raw0.ocr_place) : null) : noStreet ? flyerHints(fl, { withVenue: false }) : null;
  const placeFromFlyer = !!ocrHints;
  if (ocrHints) { raw = { ...raw, hints: { ...(raw.hints || {}), ...ocrHints } }; cands = extract(raw, { source, now }); }
  // A schedule row's own venue ("DEC 05 SEPHORA"): the day's place when the extractor read none for it.
  const dayVenue = new Set();
  if (fl?.dateVenues) cands = cands.map((c) => {
    const v = fl.dateVenues[String(c.start).slice(0, 10)];
    if (!v || String(c.venue || "").trim() || String(c.address || "").trim()) return c;
    dayVenue.add(c.start);
    const t = String(c.title || "");
    return { ...c, venue: v.name, title: / pop-up$/.test(t) ? `${t} at ${v.name}`.slice(0, 120) : t };
  });
  // A schedule flyer's own block for the day (flyer.js flyerStops: name, street, day in one column) is that day's place and hours, over
  // whatever the text read across the columns gave. No state printed anywhere: the caption's place keeps its state.
  if (fl?.stops) cands = cands.map((c) => {
    const day = String(c.start).slice(0, 10), s = fl.stops[day];
    if (!s) return c;
    const state = s.state || c.state, city = s.city || (findCity(c.city, state) ? c.city : "");
    if (!state || !city) return c;
    const tz = tzFor({ state, city }) || c.tz, [y, mo, d] = day.split("-").map(Number);
    const hm = (iso) => { const m = /T(\d\d):(\d\d)/.exec(String(iso || "")); return m ? { h: +m[1], mi: +m[2] } : null; };
    const from = s.time?.start || (c.all_day ? { h: 0, mi: 0 } : hm(c.start)), to = s.time ? s.time.end : c.all_day ? null : hm(c.end);
    const start = zonedIso(tz, y, mo, d, from.h, from.mi), end = to ? zonedIso(tz, y, mo, d, to.h, to.mi) : null;
    dayVenue.add(start);
    return { ...c, venue: s.venue || "", address: s.address, city, state, zip: null, lat: null, lng: null, cityInferred: false, tz, start, end: end && end > start ? end : null, ...(s.time ? { all_day: false, timed: true } : {}), title: `${String(c.title || "").replace(/ at .*$/, "")}${s.venue ? ` at ${s.venue}` : ""}`.slice(0, 120) };
  });
  // The time the flyer prints, for a day the extractor read with no time (a caption that names the day, a flyer that prints the hours on
  // another row): that day's own time row, else the flyer's only time.
  const timed = new Set();
  if (fl) cands = cands.map((c) => {
    if (!c.all_day || c.date_from === "hint") return c;
    const day = String(c.start).slice(0, 10);
    const t = timeForDay(fl, day);
    if (!t?.start) return c;
    const [y, mo, d] = day.split("-").map(Number);
    const end = t.end ? zonedIso(c.tz, y, mo, d, t.end.h, t.end.mi) : null;
    const start = zonedIso(c.tz, y, mo, d, t.start.h, t.start.mi);
    timed.add(start);
    return { ...c, start, end: end && end > start ? end : null, all_day: false, timed: true };
  });
  const ruleDays = new Set(cands.map((c) => String(c.start).slice(0, 10)));
  cands = await improve(cands, raw, { now });
  // validated_by (ingest/lib/validate.js, docs/VALIDATION.md): what prints this date, or the reason it is held for a person.
  // A day the model added that the rules did not read is held.
  cands = cands.map((c) => {
    const d = ruleDays.has(String(c.start).slice(0, 10)) ? c : { ...c, date_from: "model", range: false };
    return { ...d, ...validationFor(raw0, source, d) }; // the item as posted: its caption alone, the picture text in raw0.ocr_text
  });
  const rich = richFields(raw0, source); // card fields from the caption as posted (the OCR lane hands menus over separately)
  const mato = isMatoSource(source.id, source);
  // Rule readings of the text win; a quote-checked model reading (llm.js) fills what they left empty.
  // The menu: the caption's own list first, then the drinks the post's picture prints (raw.ocr_menu, ocr-menus lane: lower case, at most
  // 8 names of at most 40 characters, set only when the picture's drinks passed its checks), then a model reading.
  const ocrMenu = ocrMenuOf(raw0);
  // Hours: the caption's; else, when the flyer says "while supplies last", the event's own time with that note ("11am–3pm, while supplies
  // last"; the card shows hours in place of the bare time). Pay: the caption's, else the flyer's ("cash only").
  const clockOf = (iso) => { const m = /T(\d\d):(\d\d)/.exec(String(iso || "")); return m ? timeText({ start: { h: +m[1], mi: +m[2] } }).replace(/^from /, "") : null; };
  const flyerHours = (c) => {
    if (!fl || !(fl.notes || []).includes("while supplies last")) return null;
    const span = c.all_day ? null : c.end ? `${clockOf(c.start)}–${clockOf(c.end)}` : `from ${clockOf(c.start)}`;
    return [span, "while supplies last"].filter(Boolean).join(", ").slice(0, 60);
  };
  const flyerPay = fl ? (fl.notes || []).find((n) => /^(?:cash|card) only$/.test(n)) || null : null;
  const filled = (c) => ({ price: rich.price || c.price || null, pay: rich.pay || c.pay || flyerPay || null, hours: rich.hours || c.hours || flyerHours(c) || null, menu: rich.menu.length ? rich.menu : ocrMenu.length ? ocrMenu : c.llm_menu || [] });
  // via: the reader of this reading (ingest/lib/validated.js), from the raw item when it knows (Graph media, a paste), else from the fields.
  const viaRaw = readerOfRaw(raw, source);
  return cands.map((c) => {
    const o = { ...c, ...rich, ...filled(c), ...(mato ? { kind: matoKind(c.title), category: "matcha" } : { kind: source.kind || "popup", category: source.category || "matcha" }), brand: source.brand, image_url: raw.media_type ? raw.image_url || null : null, source_id: source.id, handle: raw.handle || handle || null, signal: textSignal(c, [raw.text, raw.description, raw.tags, raw.hints?.title], { single: cands.length === 1 }) };
    o.via = viaRaw || readerOf(o);
    if (fl) { o.read_from = flyerReadFrom(o, raw0, fl, { timeFromFlyer: timed.has(o.start), placeFromFlyer: placeFromFlyer || dayVenue.has(o.start) }); const fd = flyerDetail(fl, String(o.start).slice(0, 10)); if (fd) o.flyer = fd; }
    return o;
  });
}

// processItems(items, source, {now, handle}) -> { candidates, popupAt }.
// popupAt = newest published_at among items that produced a dated candidate (or null).
export async function processItems(items, source, { now = new Date(), handle = null } = {}) {
  const candidates = [];
  let popupAt = null;
  for (const raw of items) {
    const cs = await itemToCandidates(raw, source, now, handle);
    if (!cs.length) continue;
    candidates.push(...cs);
    if (raw.published_at && (!popupAt || Date.parse(raw.published_at) > Date.parse(popupAt))) popupAt = new Date(raw.published_at).toISOString();
  }
  return { candidates, popupAt };
}

// Dedupe by id (best confidence wins) and drop long-past ones.
export function dedupeCandidates(candidates, now) {
  const byId = new Map();
  for (const c of candidates) {
    c.id = eventId(c);
    if (now.getTime() - endMs(c) > KEEP_PAST_DAYS * 86400000) continue;
    const p = byId.get(c.id);
    if (!p || CONF.indexOf(c.confidence) > CONF.indexOf(p.confidence)) byId.set(c.id, c);
  }
  return [...byId.values()];
}

// An event first found on MATO (or another event site) under <site>:<slug> is replaced when the same venue is later read as a
// real source (same handle, same day, same place): the old record would otherwise show twice. A pseudo-source event is also
// dropped when a better-ranked site (see SITE_ORDER) reads the same title on the same day.
export function dropSuperseded(existing, final) {
  const slot = (e) => `${String(e.handle || "").toLowerCase()}|${String(e.start).slice(0, 10)}|${String(e.venue || e.address || "").toLowerCase().trim()}`;
  const sameSlot = new Set(final.filter((c) => !isPseudoId(c.source_id) && c.handle).map(slot));
  const rank = (id) => { const i = SITE_ORDER.indexOf(String(id).split(":")[0]); return isPseudoId(id) ? i : -1; };
  const norm = (t) => String(t || "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();
  const best = new Map();
  for (const c of final) { if (!norm(c.title)) continue; const k = `${norm(c.title)}|${String(c.start).slice(0, 10)}`; best.set(k, Math.min(best.get(k) ?? 99, rank(c.source_id))); }
  return existing.filter((e) => {
    if (!isPseudoId(e.source_id)) return true;
    if (sameSlot.has(slot(e))) return false;
    if (!norm(e.title)) return true;
    const b = best.get(`${norm(e.title)}|${String(e.start).slice(0, 10)}`);
    return !(b !== undefined && b < rank(e.source_id));
  });
}

// Geocode, merge with data/events.json, and (unless dry) write. Returns {merged, final}.
export async function finalize(candidates, { now, geocoder, fetcher = null, liveSourceIds = [], dry = false, sourceIds = null }) {
  const final = [];
  // A discovery site's find (ingest/lib/discover.js tags it _site) was read by that site, whatever source it was filed under.
  for (const c of candidates) if (c._site) c.via = c._site;
  // keepCoords: a review item that came with its own pin (a sweep worker read it off the venue page) is not geocoded again.
  for (const c of dedupeCandidates(candidates, now)) final.push(c.keepCoords && c.lat != null ? c : await geocoder.geocode(c));
  if (!dry) geocoder.save();
  const held = dropSuperseded(readEvents(), final);
  const gone = endedOccurrences(held, readSeries(), now);
  // A day a bio named (ingest/lib/bio.js) gives way to a post or page of the same account that names it, whichever was read first.
  const kept = gone.size ? held.filter((e) => !gone.has(e.id)) : held;
  const existing = dropCoveredBios(kept, final);
  final.splice(0, final.length, ...dropCoveredBios(final, [...final, ...kept]));
  let decay = {};
  try { decay = JSON.parse(fs.readFileSync("data/decay.json", "utf8")); } catch { /* first run */ }
  const merged = mergeEvents(existing, final, { now, liveSourceIds, decay, sourceIds });
  // The publish gate (ingest/lib/validate.js): every event it keeps goes on, an unvalidated one with its hold reason (validated: false,
  // unconfirmed on the pages, off the map's pins; owner, 2026-12-03); an upcoming one held for the first time also goes to the review folder.
  const gate = gateEvents(merged.events, { now, overrides: readOverridesFile() });
  merged.events = gate.publish;
  merged.held = gate.held;
  merged.stats.held = gate.held.length;
  merged.stats.unconfirmed = gate.publish.filter((e) => e.hold).length;
  merged.stats.heldWhy = gate.held.reduce((m, h) => ({ ...m, [h.reason]: (m[h.reason] || 0) + 1 }), {});
  if (!dry) holdForReview(gate.held, { now });
  if (!dry) {
    if (fetcher) {
      merged.images = await downloadImages(merged.events, { fetcher });
      pruneImages(merged.events);
    }
    writeEvents(merged.events, { now });
    fs.writeFileSync("data/decay.json", JSON.stringify(merged.decay, null, 2) + "\n");
  }
  return { merged, final };
}

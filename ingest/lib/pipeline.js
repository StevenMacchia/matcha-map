// Shared by `npm run ingest` and `npm run watch`: RawItems -> candidates, then dedupe, geocode, merge, write.
import fs from "node:fs";
import { endedOccurrences, readSeries } from "./series.js";
import { extract, richFields, parseAddress } from "./extract.js";
import { STATES } from "./tz.js";
import { downloadImages, pruneImages } from "./images.js";
import { improve } from "./llm.js";
import { validationFor, gateEvents } from "./validate.js";
import { SITE_ORDER } from "./sites/common.js";
import { matoKind, isMatoSource, isPseudoId, eventId, mergeEvents, readEvents, writeEvents, endMs, KEEP_PAST_DAYS, holdForReview, readOverridesFile } from "./write.js";
import { readerOf, readerOfRaw } from "./validated.js";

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

// raw.ocr_menu in the event menu's shape, or [] (anything else is ignored).
export const ocrMenuOf = (raw) => (Array.isArray(raw?.ocr_menu) ? [...new Set(raw.ocr_menu.filter((x) => typeof x === "string").map((x) => x.trim().toLowerCase()).filter((x) => x && x.length <= 40))].slice(0, 8) : []);

// One RawItem -> geocode-ready candidates for a source.
export async function itemToCandidates(raw0, source, now, handle) {
  // A post whose picture was read (ocr-menus lane, ingest/lib/ocr.js: raw.validation "ocr", raw.ocr_text the trusted lines of the
  // picture) is read with its caption and those lines together; validate.js marks a date "ocr" only when raw.ocr.dates holds its day.
  let raw = raw0.validation === "ocr" && raw0.ocr_text ? { ...raw0, text: [raw0.text, raw0.ocr_text].filter(Boolean).join("\n") } : raw0;
  let cands = extract(raw, { source, now });
  // The place the post's picture prints (raw.ocr_place, ocr-menus lane: the trusted line with a street, a grid address, "City, ST 12345"
  // or an @/at/location: venue), used only when the caption read gives no venue and no street: it becomes the place hint and the text is
  // read again. A hashtag post dated by its caption or picture then has its printed place (validate.js).
  const ocrHints = raw0.ocr_place && cands.length && cands.every((c) => !String(c.venue || "").trim() && !String(c.address || "").trim()) ? ocrPlaceHints(raw0.ocr_place) : null;
  if (ocrHints) { raw = { ...raw, hints: { ...(raw.hints || {}), ...ocrHints } }; cands = extract(raw, { source, now }); }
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
  const filled = (c) => ({ price: rich.price || c.price || null, pay: rich.pay || c.pay || null, hours: rich.hours || c.hours || null, menu: rich.menu.length ? rich.menu : ocrMenu.length ? ocrMenu : c.llm_menu || [] });
  // via: the reader of this reading (ingest/lib/validated.js), from the raw item when it knows (Graph media, a paste), else from the fields.
  const viaRaw = readerOfRaw(raw, source);
  return cands.map((c) => { const o = { ...c, ...rich, ...filled(c), ...(mato ? { kind: matoKind(c.title), category: "matcha" } : { kind: source.kind || "popup", category: source.category || "matcha" }), brand: source.brand, image_url: raw.media_type ? raw.image_url || null : null, source_id: source.id, handle: raw.handle || handle || null }; o.via = viaRaw || readerOf(o); return o; });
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
  const existing = gone.size ? held.filter((e) => !gone.has(e.id)) : held;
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

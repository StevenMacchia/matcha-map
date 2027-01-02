// The review folder (data/review/). Every candidate any crawler finds is written to data/review/<yyyy-mm-dd>.json as
// {generated, items:[...]}: an event-shaped record (the event.schema fields it has) plus evidence (URLs), hours, pay and notes.
// Hand-written files (data/review/sweep-<group>.json from coverage sweeps) use the same item shape. `npm run ingest` reads every
// file here and promotes the items at confidence confirmed or likely that pass the quality rules; an item that is the same event as
// one already in events.json (same brand, same start day, and the same venue or within 300 m) is merged into it, richer value kept.
// Unsure items stay in their file for a human (`npm run review` lists them).
import { listingOnly } from "./validated.js";
import fs from "node:fs";
import path from "node:path";
import { eventId, NETWORKING } from "./write.js";
import { judge, CLASS_KIND } from "./quality.js";
import { kmBetween } from "./geocode.js";
import { tzFor, zonedIso, STATES } from "./tz.js";
import { slugify } from "./sites/common.js";
import { isValidated, validationOf, makeValidation, handValidation, neverListed, FINDER_SITES } from "./validate.js";

const readOverridesQuiet = (p = "data/overrides.json") => { try { return JSON.parse(fs.readFileSync(p, "utf8")) || {}; } catch { return {}; } };

export const REVIEW_DIR = "data/review";
export const KEEP_DAYS = 14; // dated run files older than this are removed; sweep files are never touched
export const SAME_KM = 0.3;
export const PROMOTE = new Set(["confirmed", "likely"]);
const CONF = ["unsure", "likely", "confirmed"];

export const ITEM_FIELDS = ["brand", "handle", "title", "start", "end", "tz", "all_day", "venue", "address", "city", "state", "zip", "lat", "lng", "approx", "source_id", "kind", "source_url", "posts", "menu", "price", "description", "image_url", "confidence", "extracted_by", "via", "evidence", "hours", "pay", "notes", "validated_by", "validated_from", "validated_quote", "source_text", "hold"];

const isUrl = (u) => /^https?:\/\//.test(u || "");
export const arr = (x) => (Array.isArray(x) ? x : x === undefined || x === null || x === "" ? [] : [x]);
const empty = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

// A pipeline candidate -> review item. site: the crawler that found it.
export function toItem(c, site = null) {
  const o = {};
  for (const k of ITEM_FIELDS) if (!empty(c[k])) o[k] = c[k];
  if (o.posts && Object.values(o.posts).every((v) => !v)) delete o.posts;
  o.evidence = [...new Set([c.source_url, ...arr(c.evidence)].filter(isUrl))];
  if (site) o.via = site; // the reader (ingest/lib/validated.js) travels with the item to promotion
  const why = [site && `found by ${site}`, c.cityInferred && "city inferred from the source", c.approx && "pin at the city centre", c.llm_brand && `model read brand: ${c.llm_brand}`, c.drop && `dropped: ${c.drop}`].filter(Boolean);
  if (why.length) o.notes = [o.notes, ...why].filter(Boolean).join("; ");
  return o;
}

const itemKey = (i) => `${i.source_id || slugify(i.brand)}|${String(i.start || "").slice(0, 10)}|${String(i.venue || i.address || "").toLowerCase().trim()}`;

// Write (or update) today's run file. Same key replaces, new keys are appended. Dated files older than KEEP_DAYS are pruned.
export function writeReview(items, { now = new Date(), dir = REVIEW_DIR } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const day = new Date(now).toISOString().slice(0, 10);
  const file = path.join(dir, `${day}.json`);
  let old = [];
  try { old = JSON.parse(fs.readFileSync(file, "utf8")).items || []; } catch { /* first run today */ }
  const byKey = new Map(old.map((i) => [itemKey(i), i]));
  for (const i of items) byKey.set(itemKey(i), i);
  const all = [...byKey.values()].sort((a, b) => String(a.start).localeCompare(String(b.start)) || String(a.brand).localeCompare(String(b.brand)));
  fs.writeFileSync(file, JSON.stringify({ generated: new Date(now).toISOString(), items: all }, null, 2) + "\n");
  for (const f of fs.readdirSync(dir)) {
    const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(f);
    if (m && Date.parse(m[1]) < new Date(now).getTime() - KEEP_DAYS * 86400000) fs.rmSync(path.join(dir, f));
  }
  return { file, count: all.length };
}

// Every item of every .json file in the folder, each tagged with its file name (_file). A broken file is skipped, not fatal.
export function readReview(dir = REVIEW_DIR) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    for (const i of Array.isArray(j) ? j : j?.items || []) if (i && typeof i === "object") out.push({ ...i, _file: f });
  }
  return out;
}

// "2026-12-06", "2026-12-06T11:00", "2026-12-06T11:00:00-08:00" -> {start, all_day} in the venue's zone, or null.
export function normStart(s, tz) {
  const t = String(s || "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  if (!m) return null;
  if (m[6]) return Number.isNaN(Date.parse(t)) ? null : { start: t, all_day: false };
  const [y, mo, d] = m.slice(1, 4).map(Number);
  const timed = m[4] !== undefined;
  return { start: zonedIso(tz, y, mo, d, timed ? +m[4] : 0, timed ? +m[5] : 0), all_day: !timed };
}

const normBrand = (b) => String(b || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const normVenue = (v) => String(v || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
const hasLL = (e) => typeof e.lat === "number" && typeof e.lng === "number" && !e.approx;
// Same event: same brand (or handle), same start day, and the same venue or within 300 m (city-centre pins do not count).
export function sameEvent(a, b) {
  const brand = (normBrand(a.brand) && normBrand(a.brand) === normBrand(b.brand)) || (a.handle && b.handle && String(a.handle).toLowerCase() === String(b.handle).toLowerCase());
  if (!brand || String(a.start).slice(0, 10) !== String(b.start).slice(0, 10)) return false;
  const va = normVenue(a.venue || a.address), vb = normVenue(b.venue || b.address);
  if (va && va === vb) return true;
  return hasLL(a) && hasLL(b) && kmBetween(a, b) <= SAME_KM;
}

// The richer of two values: a longer string, arrays unioned, objects merged key by key, else the non-empty one; `a` wins ties.
export function richer(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) return [...new Set([...arr(a), ...arr(b)])];
  if (a && typeof a === "object" && b && typeof b === "object") return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, a[k] ?? b[k] ?? null]));
  if (typeof a === "string" && typeof b === "string") return b.trim().length > a.trim().length ? b : a;
  return empty(a) ? b ?? null : a;
}

// Merge a found item into an event already held. The id inputs (source, start day, venue or address) stay the existing ones,
// so the merged record keeps its id; everything else takes the richer value.
export function mergeInto(e, c) {
  const o = { ...e };
  for (const k of ["title", "end", "zip", "handle", "posts", "menu", "price", "description", "image_url", "evidence", "hours", "pay", "links"]) o[k] = richer(e[k], c[k]);
  if (e.venue && !e.address && c.address) o.address = c.address; // the id reads the venue first, so adding a street keeps it
  if (!hasLL(e) && hasLL(c)) Object.assign(o, { lat: c.lat, lng: c.lng, approx: false, geocode_source: c.geocode_source || "manual", keepCoords: true });
  if (e.all_day && c.all_day === false && String(c.start).slice(0, 10) === String(e.start).slice(0, 10)) { o.start = c.start; o.all_day = false; }
  o.menu = (o.menu || []).slice(0, 8);
  o.confidence = CONF[Math.max(CONF.indexOf(e.confidence), CONF.indexOf(c.confidence))];
  if (!isValidated(e) && isValidated(c)) Object.assign(o, validationOf(c)); // the found item's page prints this date
  return o;
}

// What validates a review item (docs/VALIDATION.md): its validation fields, or {}. An item that carries them keeps them; one with a hold
// (a series projection, a candidate the gate held) has none. A hand-written file (sweep-*, a wave file: any file that is not a dated
// run file) is a manual entry with its cited URL. A run-file item the crawler found on an event site ("found by mato") is a finder
// listing. Anything else has none.
export function itemValidation(i, source_url) {
  if (isValidated(i)) return validationOf(i);
  if (i.hold || i.validated_by !== undefined || !isUrl(source_url)) return {};
  const file = String(i._file || "");
  if (file && !/^\d{4}-\d{2}-\d{2}\.json$/.test(file)) return makeValidation("manual", source_url);
  const site = /\bfound by ([a-z]+)/.exec(String(i.notes || ""))?.[1];
  if (site && FINDER_SITES.has(site)) return makeValidation("finder", source_url);
  return {};
}

// The source an item belongs to: its source_id, else the source whose Instagram handle it names, else review:<brand slug>.
function sourceFor(i, sources) {
  if (i.source_id) return sources.find((s) => s.id === i.source_id) || { id: i.source_id };
  const h = String(i.handle || "").replace(/^@/, "").toLowerCase();
  return (h && sources.find((s) => String(s.instagram || "").toLowerCase() === h)) || { id: `review:${slugify(i.brand) || "event"}` };
}

// A review item -> a pipeline candidate, or {drop: reason}. Missing fields are tolerated; brand, state, date and a URL are needed.
export function toCandidate(i, sources = []) {
  if (!String(i.brand || "").trim()) return { drop: "no brand" };
  const state = String(i.state || "").toUpperCase();
  if (!STATES.includes(state)) return { drop: "no state" };
  const tz = i.tz || tzFor({ city: i.city, state }) || "America/New_York";
  const when = normStart(i.start, tz);
  if (!when) return { drop: "no date" };
  const source_url = isUrl(i.source_url) ? i.source_url : arr(i.evidence).find(isUrl);
  if (!source_url) return { drop: "no source url" };
  const src = sourceFor(i, sources);
  const ll = typeof i.lat === "number" && typeof i.lng === "number";
  const brand = String(i.brand).trim();
  const c = {
    brand, source_id: src.id, kind: i.kind || src.kind || "popup", category: i.category || src.category || "matcha",
    handle: i.handle ? String(i.handle).replace(/^@/, "") : src.instagram || null, source_url,
    title: i.title || `${brand} pop-up${i.venue ? ` at ${i.venue}` : ""}`, start: when.start, end: i.end ? normStart(i.end, tz)?.start || null : null, tz,
    all_day: typeof i.all_day === "boolean" ? i.all_day : when.all_day, venue: i.venue || "", address: i.address || "", city: i.city || "", state, zip: i.zip || null,
    lat: ll ? i.lat : null, lng: ll ? i.lng : null, geocode_source: ll ? i.geocode_source || "manual" : null, approx: !!i.approx,
    confidence: CONF.includes(i.confidence) ? i.confidence : "unsure", extracted_by: ["rule", "llm", "manual", "sweep"].includes(i.extracted_by) ? i.extracted_by : "manual",
    via: i.via || (/(?:^|; )found by ([\w-]+)/.exec(String(i.notes || "")) || [])[1] || "manual", // the reader (ingest/lib/validated.js): the crawler that wrote the item, else a hand item
    posts: i.posts || null, menu: arr(i.menu).length ? arr(i.menu).map((m) => String(m).toLowerCase().slice(0, 40)).slice(0, 8) : [], price: i.price || null,
    description: i.description ? String(i.description).slice(0, 200) : null, image_url: i.image_url || null,
    evidence: [...new Set([source_url, ...arr(i.evidence)].filter(isUrl))], hours: i.hours || null, pay: i.pay || null,
    keepCoords: ll, ...itemValidation(i, source_url), source_text: i.source_text ? String(i.source_text).slice(0, 320) : null,
  };
  if (!isValidated(c)) c.hold = i.hold || "no validator for this item (a crawler find with no event finder behind it)";
  if (c.end && Date.parse(c.end) < Date.parse(c.start)) c.end = null;
  return c;
}

// items (readReview) + events held -> {candidates (for finalize), stats}. Nothing is written here.
// Notes that say a worker guessed something (a sample date of a weekly residency, a placeholder time): never promoted.
export const HEDGED = /placeholder|inferred|assum|sample date|not checked|holiday risk/i;
export const effectiveConfidence = (i) => (HEDGED.test(String(i.notes || "")) ? "unsure" : i.confidence);
export const isSweep = (i) => /^sweep-/.test(String(i._file || ""));

// The gate's hold of 2026-12-01 for a finder or hand-entered class, fitness session or social event ("a class, fitness session or social
// event, not a pop-up (<word>)"). Since 2026-12-02 such an event is kept as kind "class" (data/KINDS.md: shown on its own day only), so
// the hold no longer stands: an item that carries it comes back as a class, and its own validation decides, as for any item.
export const OLD_CLASS_HOLD = /^a class, fitness session or social event, not a pop-up\b/;
export const oldClassHold = (i) => OLD_CLASS_HOLD.test(String((i && i.hold) || ""));

// A held item's event id, from its notes ("held: <reason> (id <id>)").
export const heldId = (i) => /\(id ([0-9a-f]{12})\)/.exec(String(i.notes || ""))?.[1] || null;

export function promote(items, existing = [], { sources = [], now = new Date(), overrides = readOverridesQuiet(), settled = readSettled() } = {}) {
  const stats = { read: items.length, unsure: 0, hedged: 0, promoted: 0, unconfirmed: 0, merged: 0, duplicates: 0, past: 0, held: 0, dropped: {} };
  const drop = (r) => { stats.dropped[r] = (stats.dropped[r] || 0) + 1; };
  const out = [];
  for (const i of items) {
    if (!PROMOTE.has(effectiveConfidence(i))) { stats.unsure++; if (PROMOTE.has(i.confidence)) stats.hedged++; continue; }
    // A run-file item the crawler itself set aside (another site has the same event, see discover.js) is kept for the record only.
    const held = /\bdropped: ([^;]+)/.exec(String(i.notes || ""));
    if (held) { drop(held[1].trim()); continue; }
    const c = toCandidate(i, sources);
    if (c.drop) { drop(c.drop); continue; }
    // A held item a person validated by hand (data/overrides.json, keyed by the id in its notes) is released with that validation.
    const hand = c.hold && heldId(i) ? handValidation(overrides[heldId(i)]) : null;
    if (hand) { delete c.hold; Object.assign(c, hand); stats.released = (stats.released || 0) + 1; }
    if (isSweep(i)) { c.extracted_by = "sweep"; c.via = "sweep"; }
    if (Date.parse(c.end || c.start) < new Date(now).getTime() - 86400000) { stats.past++; continue; }
    const q = judge(c);
    if (!q.keep) { drop(q.reason); continue; }
    if (q.kind || oldClassHold(i) || /kind:\s*class/i.test(String(i.notes || ""))) c.kind = CLASS_KIND; // a class, shown on its day only (data/KINDS.md)
    const twin = out.find((o) => sameEvent(o, c));
    if (twin) { Object.assign(twin, mergeInto(twin, c)); stats.duplicates++; continue; }
    const e = existing.find((x) => sameEvent(x, c));
    if (e) { out.push({ ...mergeInto(e, c), id: e.id }); stats.merged++; continue; }
    // Not validated (docs/VALIDATION.md). Owner, 2026-12-03: a confirmed or likely item that passed the quality rules is a real event
    // and goes on the pages unconfirmed (it carries its hold; write.js gateEvents keeps it, validated: false, off the map's pins). One
    // a person settled (data/review/settled.json), one held as not open to the public and a projected series date stay here.
    // A row settled "unconfirmed" (a person read it: a real event whose date or place no page prints) is off the queue and still listed.
    if (c.hold && (neverListed(c) || (isSettled(i, settled, now) && settledRow(i, settled)?.verdict !== "unconfirmed"))) { stats.held++; continue; }
    if (c.hold) stats.unconfirmed++;
    c.id = eventId(c);
    out.push(c);
    stats.promoted++;
  }
  return { candidates: out, stats };
}

// Items a person has settled live in data/review/settled.json (a run file is rewritten, so notes on its items do not survive), keyed by
// the page URL plus the event day; an item whose notes start "dropped:" or say "checked <date>" is settled too (docs/LANES.md).
export const settledKey = (i) => `${[i.source_url, ...arr(i.evidence)].find((u) => u && !/instagram\.com|tiktok\.com/.test(u)) || i.source_url || arr(i.evidence)[0] || ""}|${String(i.start || "").slice(0, 10)}`;
export function readSettled(dir = REVIEW_DIR) {
  // A row may name a brand: one newsletter issue lists many brands on the same page and day, so `brand` settles just that one.
  try { return new Map((JSON.parse(fs.readFileSync(path.join(dir, "settled.json"), "utf8")).settled || []).map((s) => [`${s.url}|${s.day}${s.brand ? "|" + String(s.brand).toLowerCase() : ""}`, s])); } catch { return new Map(); }
}
// The settled.json row for an item (its brand's row first), or null. verdict: promoted | unconfirmed | dropped | past. "unconfirmed"
// (2026-12-05): a real event a person read whose date or place no page prints; it leaves the queue and promote() still lists it,
// validated: false with its hold, where any other settled verdict keeps a held item off the pages.
export const settledRow = (i, settled = new Map()) => settled.get(`${settledKey(i)}|${String(i.brand || "").toLowerCase()}`) || settled.get(settledKey(i)) || null;
export function isSettled(i, settled = new Map(), now = new Date()) {
  const n = String(i.notes || "");
  if (NETWORKING.test(String(i.title || ""))) return true; // rule: the Matcha + Meetup networking series is not a pop-up (docs/LANES.md)
  if (settled.has(settledKey(i)) || settled.has(`${settledKey(i)}|${String(i.brand || "").toLowerCase()}`) || /\bdropped: /.test(n)) return true;
  const c = /\bchecked (20\d\d-\d\d-\d\d)/.exec(n); // opened within the last 14 days: not reopened
  return !!c && new Date(now).getTime() - Date.parse(c[1]) < 14 * 86400000;
}

// Unsure and held items as a plain-text table for a human: the ones nobody has settled yet.
// opts (2026-12-05), for the live queue (ingest/review.js, test/settled.test.js); the unit tests leave them out:
//   now     a row whose day ended is no one's call any more (what settled.json's hand-written "past" verdict said, item by item)
//   events  data/events.json: a row the pipeline already published as a validated event (same page and day) is done
// and the same item read on several days sits in several daily files: it is one row.
//
// A row only a listing site backs (Popabout, popupped: listingOnly) is not a question for a person: the rule already answers it. It is
// not confirmed and has no pin until the brand or the venue prints the date (2026-12-31), and every new listing used to land here again.
// It stays in the queue when it cites any other page, since that page can confirm it. `listing` counts the rows left out, so
// npm run review still says how many there are.
export const byListingRule = (i) => { const u = [i.source_url, ...arr(i.evidence)].filter(Boolean); return u.length > 0 && u.every(listingOnly); };
// A row whose event a person took off the map (data/overrides.json drop: true, by the id in its notes) is answered too: dropping an
// event put its held item back in this queue, since it was no longer "already a validated event" (2027-01-02: six rows of one post).
export function unsureTable(items, settled = readSettled(), { now = null, events = [], overrides = {} } = {}) {
  const dayOf = (x) => String(x.start || "").slice(0, 10);
  const done = new Set();
  for (const e of events) if (e && e.validated !== false && e.validated_by) for (const u of new Set([e.source_url, ...arr(e.evidence)])) if (u) done.add(`${u}|${dayOf(e)}`);
  const published = (i) => [i.source_url, ...arr(i.evidence)].some((u) => u && done.has(`${u}|${dayOf(i)}`));
  const dropped = (i) => overrides[heldId(i)]?.drop === true;
  const ended = (i) => now != null && Date.parse(i.start) + 86400000 < new Date(now).getTime();
  const once = new Set(), first = (i) => { const k = `${i.source_url}|${dayOf(i)}|${String(i.brand || "").toLowerCase()}`; return once.has(k) ? false : !!once.add(k); };
  // a held item (the publish gate's: not validated) is a person's call too, whatever its confidence
  // an old class hold is not a person's call any more when the item is validated (promote takes it as a class)
  const open = items.filter((i) => (!PROMOTE.has(effectiveConfidence(i)) || (i.hold && !(oldClassHold(i) && isValidated(i)))) && !isSettled(i, settled) && !ended(i) && !published(i) && !dropped(i)).sort((a, b) => String(a.start).localeCompare(String(b.start))).filter(first);
  const rows = open.filter((i) => !byListingRule(i));
  const cut = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " "); return (t.length > n ? t.slice(0, n - 1) + "…" : t).padEnd(n); };
  const lines = [`${cut("date", 16)} ${cut("brand", 22)} ${cut("title", 34)} ${cut("where", 28)} ${cut("file", 18)} evidence`];
  for (const i of rows) {
    const where = [i.venue, [i.city, i.state].filter(Boolean).join(", ")].filter(Boolean).join(" / ");
    lines.push(`${cut(String(i.start || "").slice(0, 16).replace("T", " "), 16)} ${cut(i.brand, 22)} ${cut(i.title, 34)} ${cut(where, 28)} ${cut(i._file, 18)} ${arr(i.evidence)[0] || i.source_url || ""}`);
  }
  return { rows, text: lines.join("\n"), listing: open.length - rows.length };
}

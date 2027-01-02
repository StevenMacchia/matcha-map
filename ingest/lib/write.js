// Merge candidates into events.json: ids, first/last seen, status, decay, expiry, write.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SOCIAL_POST, postsFrom, postTimeOf, cutVenueFragment } from "./extract.js";
import { hasMatcha } from "../adapters/mato.js";
import { SITE_ORDER } from "./sites/common.js";
import { PLACEHOLDER_VENUE, tidyCity } from "./names.js";
import { judge, hasSignal, CLASS_KIND, notPopup, PRIVATE } from "./quality.js";
import { displayName } from "./names.js";
import { findCity } from "./cities.js";
import { mergeDuplicateEvents } from "./dedupe.js";
import { normCountry, countryOf } from "./country.js";
import { STATES as US_STATES, zonedIso } from "./tz.js";
import { isValidated, validationOf, withValidation, VFIELDS, legacyValidation, spreadPosts, gateEvents, descriptionDates } from "./validate.js";
import { toItem, writeReview } from "./review.js";
import { readerOf, markValidated, MENTION, refusedSite } from "./validated.js";
import { popupSignal } from "./popup-signal.js";
import { notAPopupDate } from "./date-says.js";

const CONF = ["unsure", "likely", "confirmed"];
const DAY = 86400000;
export const DECAY_DAYS = 14;
export const KEEP_PAST_DAYS = 30;

// id = sha1(source_id + start date + lowercased venue-or-address), first 12 hex.
export function eventId(e) {
  const day = String(e.start).slice(0, 10);
  const where = String(e.venue || e.address || "").toLowerCase().trim();
  return createHash("sha1").update(`${e.source_id}${day}${where}`).digest("hex").slice(0, 12);
}

// When does an event stop being "now"? End if known, else a 3h guess, or a full day if all-day.
export function endMs(e) {
  if (e.end) return Date.parse(e.end);
  return Date.parse(e.start) + (e.all_day ? DAY : 3 * 3600000);
}

// Status from now. A cancelled event stays cancelled.
export function computeStatus(e, now) {
  if (e.status === "cancelled") return "cancelled";
  return endMs(e) < new Date(now).getTime() ? "past" : "upcoming";
}

const stepDown = (c, n) => CONF[Math.max(0, CONF.indexOf(c) - n)];

// Fields of the schema, in a stable order, so candidates carry no extra keys.
const FIELDS = ["id", "brand", "source_id", "kind", "category", "handle", "source_url", "title", "start", "end", "tz", "all_day", "venue", "address", "city", "state", "country", "region", "zip", "lat", "lng", "geocode_source", "approx", "confidence", "status", "last_seen", "first_seen", "extracted_by", "via", "image", "image_url", "posts", "menu", "price", "description", "links", "hours", "pay", "evidence", "series", "validated_by", "validated_from", "validated_quote", "source_text", "hold", "read_from", "flyer", "reproved", "signal"];
const emptyPosts = () => ({ instagram: null, tiktok: null, other: null });
const emptyLinks = () => ({ website: null, instagram: null, tiktok: null });
const DEFAULTS = { country: () => "US", approx: () => false, menu: () => [], posts: emptyPosts, links: emptyLinks, kind: () => "popup", category: () => "matcha", evidence: () => [] };
export function clean(e) {
  const o = {};
  for (const k of FIELDS) {
    const v = e[k];
    o[k] = v === undefined || v === null ? (DEFAULTS[k] ? DEFAULTS[k]() : null) : v;
  }
  o.country = normCountry(o.country) || "US"; // ISO 3166-1 alpha-2; a row from before the field existed is a US row (ingest/lib/country.js)
  if (o.region == null) delete o.region; // admin-1 name, only outside the US
  if (!o.read_from || typeof o.read_from !== "object") delete o.read_from; // a hashtag read's trace (ingest/lib/hashtags.js settle), only when set
  if (!o.flyer || typeof o.flyer !== "object") delete o.flyer; // what the post's flyer adds (ingest/lib/pipeline.js flyerDetail), only when set
  // Later pages that printed the same event again (ingest/roster.js --apply on a row already on file), only when set; the event's own
  // provenance is never replaced by them.
  if (Array.isArray(o.reproved) && o.reproved.length) o.reproved = o.reproved.filter((r) => r && typeof r === "object").slice(-10); else delete o.reproved;
  o.city = tidyCity(o.city); // "philadelphia" from a listing prints and groups as Philadelphia
  o.posts = { ...emptyPosts(), ...(Array.isArray(o.posts) ? postsFrom(o.posts) : o.posts) };
  o.links = { ...emptyLinks(), ...o.links };
  o.menu = (Array.isArray(o.menu) ? o.menu : []).slice(0, 8);
  o.series = o.series && typeof o.series === "object" && o.series.id ? o.series : null; // a recurring pop-up's record (ingest/lib/series.js)
  o.evidence = [...new Set((Array.isArray(o.evidence) ? o.evidence : []).filter((u) => String(u || "").startsWith("http")))].slice(0, 8);
  // What prints the date (ingest/lib/validate.js): validated_by is one of caption, ocr, finder, manual with validated_from its URL; all
  // three keys are absent when the event is not validated (the trust lane's contract: absent means not validated).
  // hold: why an unvalidated event is not validated; never on a validated one. Since 2026-12-03 it is written to data/events.json with
  // the event (gateEvents), which marks the event unconfirmed on the pages and keeps it off the map's pins (ingest/lib/validated.js).
  const v = withValidation(o, o);
  if (isValidated(v) || !v.hold) delete v.hold;
  return v;
}

// The validation a merged record keeps: a fresh reading of the same page decides (its text is what the page says now); a validation
// from another page stands when the fresh reading has none.
export function keptValidation(prev, c) {
  if (isValidated(c)) return validationOf(c);
  return isValidated(prev) && prev.validated_from !== String(c.source_url || "").split("#")[0] ? validationOf(prev) : {};
}

// MATO finds: the slug is nearly always the brand's own handle, so they are pop-ups, unless the title says class, workshop, meetup, tasting, 101 or club.
export const MATO_ORGANIZER = /\b(class(es)?|workshop|meet-?up|tasting|101|club)\b/i;
// The same rule covers the pseudo-sources of the other event sites (luma:, eventbrite:, dostuff:, meetup:, allevents:, see ingest/lib/sites).
export const isPseudoId = (id) => SITE_ORDER.some((p) => String(id || "").startsWith(`${p}:`));
export const isMatoSource = (id, source) => isPseudoId(id) || /Found on MATO/.test(source?.kind_note || "");
export const matoKind = (title) => (MATO_ORGANIZER.test(String(title || "")) ? "organizer" : "popup");

// One-off migration: an event saved before the card fields existed gets them defaulted.
// posts come from source_url when it is an Instagram or TikTok post; links come from its source.
export function migrateEvent(e, source = null) {
  const m = { ...e };
  const posts = { ...emptyPosts(), ...(e.posts || {}) };
  const sm = SOCIAL_POST.exec(e.source_url || "");
  if (sm && !posts[sm[1].toLowerCase()]) posts[sm[1].toLowerCase()] = e.source_url.split(/[?#]/)[0];
  m.posts = posts;
  const links = { ...emptyLinks(), ...(e.links || {}) };
  if (source) {
    links.website = links.website || source.website || null;
    links.instagram = links.instagram || (source.instagram ? `https://www.instagram.com/${source.instagram}/` : null);
    links.tiktok = links.tiktok || (source.tiktok ? `https://www.tiktok.com/@${source.tiktok}` : null);
  }
  m.links = links;
  // kind and category come from the source; MATO finds with no source record are organizers, anything else unknown is a matcha pop-up.
  if (isMatoSource(e.source_id, source)) { m.kind = matoKind(e.title); m.category = "matcha"; }
  else { m.kind = source?.kind || e.kind || "popup"; m.category = source?.category || e.category || "matcha"; }
  // An event the rules or a person tagged a class keeps it (the source's kind is the brand's, not this event's); a hand kind in
  // data/overrides.json ({"kind": "popup", "why"}) is the way back.
  if (e.kind === CLASS_KIND) m.kind = CLASS_KIND;
  // approx: drawn at the city's centre because no place was found (the geocoder's last resort); false for anything geocoded.
  m.approx = m.geocode_source === "none" && m.lat != null;
  // via: the reader of the reading (ingest/lib/validated.js); a record from before the field existed gets it from its fields, or null.
  m.via = e.via || readerOf(m);
  return clean(m);
}

// A fresh reading keeps what the last one learned when it brings nothing new: the downloaded image
// (same url), and any link or image the source stopped showing.
function carryRich(merged, prev, c) {
  if (prev.image) {
    if (!c.image) merged.image = prev.image;
    else if (c.image.url === prev.image.url) merged.image = { ...c.image, local: prev.image.local || c.image.local || null, width: prev.image.width || c.image.width || null, height: prev.image.height || c.image.height || null };
  }
  // The API picture url is refreshed on every read; an older one stays only until a read brings a new one.
  merged.image_url = c.image_url || prev.image_url || null;
  merged.source_text = c.source_text || prev.source_text || null; // the words of the reading that printed the date, kept when a re-read has none
  merged.posts = Object.fromEntries(["instagram", "tiktok", "other"].map((k) => [k, c.posts?.[k] || prev.posts?.[k] || null]));
  merged.links = Object.fromEntries(["website", "instagram", "tiktok"].map((k) => [k, c.links?.[k] || prev.links?.[k] || null]));
  // A thinner re-read (an AllEvents city page names the room and no street) never blanks the street, the pin, the end or the price a fuller
  // reading gave the same event (Yu-Yubu, 2026-12-24: its pin went to the middle of Chicago).
  const same = (k) => String(c[k] || "").toLowerCase().trim() === String(prev[k] || "").toLowerCase().trim();
  if (!c.address && prev.address && prev.approx === false && same("venue") && same("city") && same("state")) {
    for (const k of ["address", "zip", "lat", "lng", "geocode_source", "approx"]) merged[k] = prev[k];
    if (CONF.indexOf(prev.confidence) > CONF.indexOf(c.confidence)) merged.confidence = prev.confidence;
    merged.evidence = [...new Set([...(c.evidence || []), ...(prev.evidence || [])])];
  }
  if (!c.end && prev.end && !c.all_day && c.start === prev.start) merged.end = prev.end;
  for (const k of ["price", "description"]) merged[k] = c[k] || prev[k] || null;
}

// Events found through MATO or another event site (source_id mato:<slug>, luma:<slug> ...) stay only while their title, description, venue or brand has a matcha word.
export const keepMatoEvent = (e) => !isPseudoId(e.source_id) || hasMatcha(e.title, e.description, e.venue, e.brand, (e.menu || []).join(" "));

// ---- noise rules (rung 27) --------------------------------------------------------------------
// A title that is only "Matcha event" / "Matcha pop-up" with no brand beyond it says nothing about who or where.
export const GENERIC_TITLE = /^matcha (event|pop[\s-]?up)$/i;
export const hasNoBrand = (e) => !String(e.brand || "").trim() || /^matcha$/i.test(String(e.brand).trim()) || String(e.brand).trim().toLowerCase() === String(e.title || "").trim().toLowerCase();

// A post of an account that is on the watch list but not in sources.json is written only with all three:
// a matcha term, pop-up intent (a pop-up, market, vendor, booth, stand, cart, "find us", "serving"...) and a place.
export const POPUP_INTENT = /pop[\s-]?ups?\b|\bmarket\b|\bvendors?\b|\bbooth\b|\bstand\b|\bcart\b|catch us|find us|we['’]?ll be at|\bserving\b|come by|this weekend at/i;
export const hasPopupIntent = (...parts) => POPUP_INTENT.test(parts.filter(Boolean).join(" | "));
export const hasPlace = (e) => !!(e.venue || e.address || e.city);
// A class, workshop, tasting, fitness session or social event post (quality.js NOT_POPUP_WORDS, read over the whole text) is an event
// too since 2026-12-02 (data/KINDS.md, kind "class": on the map once found, on the pages its own day only); one nobody can go to (PRIVATE:
// students only, invitation only) is not. -> the word, or null.
export function classWord(...parts) {
  const w = notPopup({ title: parts.filter(Boolean).join(" | ") });
  return w && !PRIVATE.has(w) ? w : null;
}
// Pop-up words or class words: the post announces something a visitor can go to.
export const hasEventIntent = (...parts) => hasPopupIntent(...parts) || !!classWord(...parts);
export const passesWatchRule = (parts, place) => hasMatcha(...parts) && hasEventIntent(...parts) && hasPlace(place);
// A candidate whose text has class words and no pop-up words is a class (kind "class"); anything else is left as it is. Validation
// is not touched: the gate still publishes it only when a source prints its date (ingest/lib/validate.js).
export const asClassIfClass = (c) => (c && !hasPopupIntent(c.title, c.description, c.source_text) && classWord(c.title, c.description, c.source_text) ? { ...c, kind: CLASS_KIND } : c);
// An event of a watch-list account (not a source, not a site find). sourceIds: ids in data/sources.json.
export const isWatchPseudo = (e, sourceIds) => !isPseudoId(e.source_id) && !String(e.source_id).startsWith("hashtag:") && !sourceIds.has(e.source_id);

// Keep or drop one event. ctx.sourceIds (optional) switches on the watch-list rule.
let DROPS = null; // data/overrides.json entries with drop: true are removed by id (a human call)
let BACKED = null; // data/overrides.json ids with the page a person checked (validated_from)
const backedBy = (id) => { if (!BACKED) { try { BACKED = JSON.parse(fs.readFileSync("data/overrides.json", "utf8")); } catch { BACKED = {}; } } return BACKED[id]?.validated_from || null; };
const ownPage = (u) => /^https?:\/\//i.test(String(u || "")) && !refusedSite(u);
// An event found on a site we do not read (validated.js refusedSite) that a person backed with the brand's or the venue's page: that page
// becomes its source and the refused one leaves the record.
export function ownSource(e) {
  if (!refusedSite(e.source_url) && !(e.evidence || []).some(refusedSite)) return e;
  const source_url = ownPage(e.source_url) ? e.source_url : e.validated_from;
  if (!ownPage(source_url)) return e;
  const posts = e.posts && refusedSite(e.posts.other) ? { ...e.posts, other: postsFrom([source_url])?.other || null } : e.posts;
  return { ...e, source_url, posts, evidence: [...new Set([source_url, ...(e.evidence || []).filter((u) => !refusedSite(u))])] };
}
function dropped(id) {
  if (!DROPS) { try { const o = JSON.parse(fs.readFileSync("data/overrides.json", "utf8")); DROPS = new Set(Object.keys(o).filter((k) => o[k] && o[k].drop === true)); } catch { DROPS = new Set(); } }
  return DROPS.has(id);
}
// "Matcha + Meetup: <city> | ..." (ADDVentures): a networking meetup at a cafe announced on RSVP, never a matcha pop-up.
// A find from a social post whose date is more than 150 days past the day we first saw it: a year-less caption date rolled to next year.
export const STALE_YEAR = /(?:instagram|tiktok)\.com/i;
export const NETWORKING = /^\s*matcha\s*\+\s*meetup\b/i;
export function keepEvent(e, { sourceIds = null } = {}) {
  if (dropped(e.id)) return false;
  if (refusedSite(e.source_url) && !ownPage(e.validated_from) && !ownPage(backedBy(e.id))) return false; // a site whose terms forbid reading it
  if (NETWORKING.test(String(e.title || ""))) return false; // the "Matcha + Meetup" networking series is not a pop-up (docs/LANES.md)
  // A caption date with no year rolled to next year: more than 150 days after the post was made (its shortcode's time; accuracy-audit,
  // 2026-12-01: Tea Pulse NYC's Mar 12, 2026 post showed Mar 7, 2027), or, when the URL carries none, after the day we first saw it.
  if (STALE_YEAR.test(String(e.source_url || "")) && e.extracted_by === "rule") {
    const from = postTimeOf(e.source_url) || e.first_seen;
    if (from && Date.parse(e.start) - Date.parse(from) > 150 * 86400000) return false;
  }
  // Shop hours, a winner drawn, tickets on sale, a restock, a job ad, or a pop-up the post itself cancels (ingest/lib/date-says.js, 2026-12-31).
  if (notAPopupDate(e, e.validated_quote || (e.source_text ? descriptionDates(e) : null))) return false;
  // Kettl's "Class | Los Angeles" pages, read a second time as New York: the Los Angeles calendar already lists them at 4677 Hollywood Blvd.
  if (/\/class-los-angeles-/i.test(String(e.source_url || "")) && e.state !== "CA") return false;
  if (!keepMatoEvent(e)) return false;
  // Site and web finds (pseudo sources) must name matcha as the point: hotel, craft-class and generic listings go (ingest/lib/quality.js).
  if (isPseudoId(e.source_id) && !judge(e).keep) return false;
  // Any find that is not a source of its own (watch-list accounts, hashtag finds, review items) needs a matcha signal in brand or text.
  // A source in data/sources.json is a brand record (kind popup, category matcha) and is the signal itself.
  // A picture sent to the map on purpose (ingest/mentions.js: a mention of @matcha.map.app, a direct message, the site's flyer form, a tray
  // screenshot of a roster account's story): the sending is the signal; a story flyer often prints no matcha word, and without this the
  // next watch run would clean the event silently.
  // A sweep row (ingest/roster.js --apply) was read by hand with the line that proves it, and is written without sourceIds. The watch run
  // passes them, so it judged the row again by the caption rules and removed it (2026-12-24: four events their pages still listed, among
  // them "$5 matcha lattes & yard sale at Late Checkout", which prints no pop-up word). Taking one off is a drop in data/overrides.json.
  const tagged = MENTION.has(e.via) || e.extracted_by === "sweep";
  if (sourceIds && !tagged && !isPseudoId(e.source_id) && !sourceIds.has(e.source_id) && !hasSignal(e.brand, e.title, e.description, e.venue, (e.menu || []).join(" "))) return false;
  if (!e.state && countryOf(e) === "US") return false; // no state, no place on the map (the schema needs one); outside the US a country and a city are enough
  // A US row's state must be a US state (or DC): "London, England" filed as US (a US organizer's calendar abroad, 2026-12-05) is a place
  // abroad with no country, and its pin lands on a US town of that name.
  if (e.state && countryOf(e) === "US" && !US_STATES.includes(String(e.state))) return false;
  if (GENERIC_TITLE.test(String(e.title || "").trim()) && hasNoBrand(e)) return false;
  if (sourceIds && !tagged && isWatchPseudo(e, sourceIds) && !passesWatchRule([e.title, e.description, e.brand, e.venue, (e.menu || []).join(" ")], e)) return false;
  // Is the thing dated matcha at all (ingest/lib/popup-signal.js, 2026-12-10)? A Graph post needs a matcha word in the caption, the account's
  // name or its bio (or the account on data/popup-allow.json); a finder row needs one in its title or description and a venue or street. A
  // data/sources.json id is no longer the signal by itself: the brand-socials lane adds venue accounts there (Downtown Dallas, Inc., a run club).
  if (!popupSignal(e).ok) return false;
  return true;
}

const SITE_LISTING = /^(eventbrite|allevents|meetup):/;
// One event per page: the page's own date is the event's date.
export const EVENT_PAGE = /^https?:\/\/(?:www\.)?(?:eventbrite\.[a-z.]+\/e\/|ma\.to\/event\/|(?:luma\.com|lu\.ma)\/(?!calendar|user|discover|explore)[\w-]+\/?$|meetup\.com\/[^/]+\/events\/\d+|allevents\.in\/[^/]+\/[^/]+\/\d+)/i;
// The brand as a name (names.js displayName): a handle is prettified, bio text after "|" and trailing symbols are cut ("Admari | Modern
// Tea Merchants" is Admari). A title the extractor built from the old brand ("Admari | Modern Tea Merchants pop-up at Admari") takes
// the new one (quality audit, 2026-12-10; tools/retidy-events.js --brands ran it over stored rows).
export function tidyBrand(e) {
  if (!e.brand) return e;
  const b = displayName(e.brand);
  if (b === e.brand) return e;
  const t = String(e.title || "");
  return { ...e, brand: b, title: t.startsWith(`${e.brand} `) ? b + t.slice(e.brand.length) : e.title };
}

// A venue read on past a sentence end ("Admari. Consider") is cut to the name; a title the extractor built from it ("... pop-up at
// Admari. Consider") is cut the same way. Only shortens (quality audit, 2026-12-10; tools/retidy-events.js --venues ran it over stored rows).
export function tidyVenue(e) {
  if (!e.venue) return e;
  const v = cutVenueFragment(e.venue);
  if (v === e.venue) return e;
  const t = String(e.title || "");
  return { ...e, venue: v, title: t.endsWith(` at ${e.venue}`) ? t.slice(0, t.length - e.venue.length) + v : e.title };
}

// Times a reader stored wrong (quality audit, 2026-12-10; tools/retidy-events.js --times ran it over stored rows):
//  - a bare date start ("2027-01-02", a finder with no time) is a date with no time: all-day at local midnight, no end;
//  - an end before the start on the same day ("4PM-12AM" stored 16:00 to 00:00) is on the next day; an end at the start or on an
//    earlier day says nothing and is dropped;
//  - a row whose end is more than 14 days after its start is a season, not one pop-up: it is marked unsure (no dates are made up).
export const MAX_SPAN_DAYS = 14;
const nextDayIso = (iso) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)(T.*)$/.exec(iso);
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}${m[4]}`;
};
export function tidyTimes(e) {
  let o = e;
  const bare = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(o.start || ""));
  if (bare) o = { ...o, start: o.tz ? zonedIso(o.tz, +bare[1], +bare[2], +bare[3], 0, 0) : o.start, all_day: true, end: null };
  if (o.end) {
    const s = Date.parse(o.start), en = Date.parse(o.end);
    if (isFinite(s) && isFinite(en) && en <= s) {
      const sameDay = /T/.test(String(o.end)) && String(o.end).slice(0, 10) === String(o.start).slice(0, 10);
      const next = sameDay && en < s ? nextDayIso(String(o.end)) : null;
      o = { ...o, end: next && Date.parse(next) > s && Date.parse(next) - s <= 86400000 ? next : null };
    }
  }
  if (o.end && Date.parse(o.end) - Date.parse(o.start) > MAX_SPAN_DAYS * 86400000 && o.confidence !== "unsure") o = { ...o, confidence: "unsure" };
  return o;
}

// Soften what is probably wrong without dropping it: a placeholder venue ("Cafe of the day") is blanked and the event marked
// unsure; a listing whose only matcha word sits inside a long run of vendor names is an organizer event, unsure.
export function tidy(e) {
  let o = e;
  // A handle is not a brand name: "bujimatcha" reads as "Buji Matcha" (ingest/lib/names.js).
  o = tidyBrand(o);
  if (PLACEHOLDER_VENUE.test(String(o.venue || "").trim())) o = { ...o, venue: "", confidence: "unsure" };
  o = tidyVenue(o);
  // A start at local midnight is a date with no time given, however a reader flagged it (ingest/lib/dedupe.js untimed): all-day, no
  // end. Every stored row passes here on each write, so a row an older reader saved as timed at 00:00 is put right on the next run.
  if (!o.all_day && /T00:00:00/.test(String(o.start || ""))) o = { ...o, all_day: true, end: null };
  o = tidyTimes(o);
  if (SITE_LISTING.test(String(o.source_id || ""))) {
    const d = String(o.description || "");
    const list = (d.match(/@\w/g) || []).length > 8 || d.split(",").length > 9;
    if (list && !hasMatcha(o.title)) o = { ...o, confidence: "unsure", kind: "organizer" };
  }
  return o;
}

// mergeEvents(existing[], candidates[], opts) -> { events, decay, stats }
//  opts.now: Date|string; opts.liveSourceIds: sources fetched OK this run;
//  opts.decay: { [id]: stepsAlreadyApplied } (sidecar state so decay is not repeated).
export function mergeEvents(existing, candidates, { now = new Date(), liveSourceIds = [], decay = {}, sourceIds = null } = {}) {
  const nowIso = new Date(now).toISOString();
  const nowMs = new Date(now).getTime();
  const live = new Set(liveSourceIds);
  const byId = new Map(existing.filter((e) => keepEvent(e, { sourceIds })).map((e) => [e.id, { ...e }]));
  const newDecay = { ...decay };
  const stats = { added: 0, updated: 0, decayed: 0, dropped: 0, merged: 0, expired: 0, cleaned: existing.filter((e) => !keepEvent(e, { sourceIds })).length };
  const seenThisRun = new Set();

  for (const c0 of candidates) {
    if (!keepEvent(c0, { sourceIds })) { stats.cleaned++; continue; }
    const c = tidy(c0);
    const id = c.id || eventId(c);
    const prev = byId.get(id);
    if (seenThisRun.has(id)) {
      // Same event twice in one run: keep the more confident reading.
      const cur = byId.get(id);
      if (CONF.indexOf(c.confidence) <= CONF.indexOf(cur.confidence)) continue;
    }
    seenThisRun.add(id);
    const merged = { ...(prev || {}), ...c, id, first_seen: prev ? prev.first_seen : nowIso, last_seen: nowIso, via: c.via || prev?.via || null };
    if (prev) carryRich(merged, prev, c);
    if (prev) { const v = keptValidation(prev, c); for (const k of VFIELDS) delete merged[k]; Object.assign(merged, v); }
    if (prev && prev.status === "cancelled") merged.status = "cancelled";
    byId.set(id, clean(merged));
    delete newDecay[id];
    if (prev) stats.updated++; else stats.added++;
  }

  // An event page read this run (one event per URL: an Eventbrite, Luma, ma.to, Meetup or AllEvents event) that no longer prints a held
  // row's day: the listing moved, and the old row goes at once (accuracy-audit, 2026-12-01: "Matcha & Movement with Tea" now prints
  // Tuesday, December 22, the row said Dec 15; the id holds the day, so a moved date was a second row).
  const pageDays = new Map();
  for (const id of seenThisRun) { const e = byId.get(id); if (e && EVENT_PAGE.test(String(e.source_url || ""))) (pageDays.get(e.source_url) || pageDays.set(e.source_url, new Set()).get(e.source_url)).add(String(e.start).slice(0, 10)); }
  const out = [];
  for (const [id, e0] of byId) {
    if (!seenThisRun.has(id) && pageDays.has(e0.source_url) && !pageDays.get(e0.source_url).has(String(e0.start).slice(0, 10)) && Date.parse(e0.start) >= nowMs - DAY) { stats.moved = (stats.moved || 0) + 1; delete newDecay[id]; continue; }
    const e = { ...e0 };
    // Unseen for 14+ days from a live source: one step down per 14 days.
    if (!seenThisRun.has(id) && live.has(e.source_id) && e.extracted_by !== "manual") {
      const unseen = (nowMs - Date.parse(e.last_seen)) / DAY;
      const due = Math.floor(unseen / DECAY_DAYS);
      const done = newDecay[id] || 0;
      if (due > done) {
        e.confidence = stepDown(e.confidence, due - done);
        newDecay[id] = due;
        stats.decayed++;
      }
    }
    // A city-only, unsure find that a live source has not shown again in 14 days is let go: nothing confirmed the date or the place.
    if (!seenThisRun.has(id) && live.has(e.source_id) && e.confidence === "unsure" && e.approx && !["manual", "sweep"].includes(e.extracted_by) && (nowMs - Date.parse(e.last_seen)) / DAY >= DECAY_DAYS) { stats.expired++; delete newDecay[id]; continue; }
    e.status = computeStatus(e, nowMs);
    // Past events are kept 30 days, then dropped.
    if (e.status === "past" && nowMs - endMs(e) > KEEP_PAST_DAYS * DAY) { stats.dropped++; delete newDecay[id]; continue; }
    out.push(clean(tidy(e)));
  }
  // The same pop-up read from two sources folds into one record (ingest/lib/dedupe.js: same brand, day and city; venue or 200 m).
  const dd = mergeDuplicateEvents(out);
  out.length = 0; out.push(...dd.events);
  stats.merged = dd.merged.length;
  out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  for (const id of Object.keys(newDecay)) if (!out.some((e) => e.id === id)) delete newDecay[id];
  return { events: out, decay: newDecay, stats };
}

// data/overrides.json entries with a city (and state) rename a stored event's city by id, for events the geocoder will not see
// again (the geocoder applies the same override to fresh candidates). A renamed approximate pin then follows the new city centre.
export function applyCityOverrides(events, overridesPath = "data/overrides.json") {
  let o = {}; try { o = JSON.parse(fs.readFileSync(overridesPath, "utf8")); } catch { return { events, renamed: 0 }; }
  let renamed = 0;
  const out = events.map((e) => {
    const ov = o[e.id];
    if (!ov || typeof ov.city !== "string" || !ov.city) return e;
    const m = { ...e, city: ov.city, state: ov.state || e.state };
    // A street and a point given by hand go with the city (2026-12-31: HerCafe's row took Missouri but kept its pin 2.6 miles off).
    if (typeof ov.address === "string" && ov.address) m.address = ov.address;
    if (typeof ov.venue === "string" && ov.venue) m.venue = ov.venue;
    if (Number.isFinite(ov.lat) && Number.isFinite(ov.lng)) Object.assign(m, { lat: ov.lat, lng: ov.lng, geocode_source: "manual", approx: false });
    if (["city", "state", "address", "venue", "lat", "lng", "approx"].every((k) => m[k] === e[k])) return e;
    renamed++;
    return m;
  });
  return { events: out, renamed };
}

// data/overrides.json entries with a time set a stored event's start, end and all_day by id: {"<id>": {"start": "2026-12-12T11:00:00-05:00",
// "end": "2026-12-12T14:00:00-05:00", "all_day": false, "why": "...", "validated_from": "<the page that prints the time>"}}. Applied only
// with a why and an http(s) validated_from, and only to the fields given; a start that does not parse, or an end before the start, is
// ignored. (accuracy-audit: finder rows saved all-day though the page prints a time, Dream Tea rows whose end equals their start.)
export function applyTimeOverrides(events, overridesPath = "data/overrides.json") {
  let o = {}; try { o = JSON.parse(fs.readFileSync(overridesPath, "utf8")); } catch { return { events, retimed: 0 }; }
  let retimed = 0;
  const out = events.map((e) => {
    const ov = o[e.id];
    if (!ov || typeof ov !== "object" || !String(ov.why || "").trim() || !/^https?:\/\//i.test(String(ov.validated_from || ""))) return e;
    if (!("start" in ov) && !("end" in ov) && !("all_day" in ov)) return e;
    const m = { ...e };
    if ("start" in ov && typeof ov.start === "string" && Number.isFinite(Date.parse(ov.start))) m.start = ov.start;
    if ("end" in ov && (ov.end === null || (typeof ov.end === "string" && Number.isFinite(Date.parse(ov.end))))) m.end = ov.end;
    if ("all_day" in ov && typeof ov.all_day === "boolean") m.all_day = ov.all_day;
    if (m.end && Date.parse(m.end) <= Date.parse(m.start)) m.end = e.end && Date.parse(e.end) > Date.parse(m.start) ? e.end : null;
    if (m.start === e.start && m.end === e.end && m.all_day === e.all_day) return e;
    retimed++;
    return m;
  });
  return { events: out, retimed };
}

// An event drawn at its city's centre (approx, geocode_source "none") follows that centre when the city file moves it
// (San Francisco's Census point was 44 miles out to sea until tools/gen-cities.js gave it a land point).
export function snapApprox(events, lookup = findCity) {
  let moved = 0;
  const out = events.map((e) => {
    if (!(e.approx && e.geocode_source === "none" && e.city && e.state)) return e;
    const c = lookup(e.city, e.state);
    if (!c || (Math.abs(c.lat - e.lat) < 0.0005 && Math.abs(c.lng - e.lng) < 0.0005)) return e;
    moved++;
    return { ...e, lat: c.lat, lng: c.lng };
  });
  return { events: out, moved };
}

// data/overrides.json as an object ({} when missing or broken).
export function readOverridesFile(p = "data/overrides.json") {
  try { const o = JSON.parse(fs.readFileSync(p, "utf8")); return o && typeof o === "object" ? o : {}; } catch { return {}; }
}

// Held events (gateEvents) -> today's review file, each with its reason and id in notes ("held: <reason> (id <id>)") and in hold.
// The event itself stays in data/events.json, unconfirmed (gateEvents, 2026-12-03); a person settles the item (data/review/settled.json)
// or validates the id by hand (data/overrides.json), which puts it on the map's pins.
export function holdForReview(held, { now = new Date(), dir = "data/review" } = {}) {
  if (!held.length) return null;
  const items = held.map(({ event: e, reason }) => { const i = toItem(e); return { ...i, hold: reason, notes: [i.notes, `held: ${reason} (id ${e.id})`].filter(Boolean).join("; ") }; });
  return writeReview(items, { now, dir });
}

// Write data/events.json and site/data/events.json. First the publish gate (ingest/lib/validate.js, docs/VALIDATION.md): every event
// it keeps is written, an unvalidated one with its hold reason; an unvalidated upcoming one held for the first time also goes to the
// review folder beside dataPath (reviewDir; null: nowhere). Then the trust lane's predicate (ingest/lib/validated.js) writes
// validated: true|false on each. Both files carry every event (owner, 2026-12-03: unvalidated pop-ups are back on the pages, marked
// unconfirmed); the map's pins come from site/data/events-slim.json, which tools/slim-events.js cuts to the validated ones.
export function writeEvents(events, { now = new Date(), dataPath = "data/events.json", sitePath = "site/data/events.json", reviewDir = path.join(path.dirname(dataPath), "review") } = {}) {
  const gate = gateEvents(events, { now, overrides: readOverridesFile(path.join(path.dirname(dataPath), "overrides.json")) });
  if (reviewDir) holdForReview(gate.held, { now, dir: reviewDir });
  const ovPath = path.join(path.dirname(dataPath), "overrides.json");
  events = markValidated(snapApprox(applyTimeOverrides(applyCityOverrides(gate.publish.map(ownSource), ovPath).events, ovPath).events).events);
  const generated = new Date(now).toISOString();
  const body = JSON.stringify({ generated, events }, null, 2) + "\n";
  for (const [p, text] of [[dataPath, body], [sitePath, body]]) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  }
  // Brands layer: copy sources.json next to events.json so the site needs no hand copy.
  const srcFrom = path.join(path.dirname(dataPath), "sources.json");
  if (fs.existsSync(srcFrom)) fs.copyFileSync(srcFrom, path.join(path.dirname(sitePath), "sources.json"));
  return body;
}

// Reads events and migrates old records (see migrateEvent). Sources come from sources.json beside the file.
export function readEvents(dataPath = "data/events.json") {
  let events = [];
  try { events = JSON.parse(fs.readFileSync(dataPath, "utf8")).events || []; } catch { return []; }
  let sources = [];
  try { sources = JSON.parse(fs.readFileSync(path.join(path.dirname(dataPath), "sources.json"), "utf8")); } catch { /* none */ }
  const byId = new Map(sources.map((s) => [s.id, s]));
  // An event stored before the gate has no validated_by: it is classified from its stored fields (validate.js legacyValidation), the
  // rule every run applies until the writer stores the result (main's data is gated on its next run). Hand validations in
  // data/overrides.json are applied by the gate (gateEvents), like drops.
  const spread = spreadPosts(events);
  return events.map((e) => {
    const src = byId.get(e.source_id) || null;
    if (isValidated(e)) return migrateEvent({ ...e }, src);
    return migrateEvent({ ...withValidation(e), ...legacyValidation(e, { source: src, spread }) }, src);
  });
}

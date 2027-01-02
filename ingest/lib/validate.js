// Validation (docs/VALIDATION.md). Owner rule, 2026-12-01: an event is published only when a public source prints its date:
//   caption  the brand's or a host's own post whose caption prints the date (Graph read, a pasted caption, a hashtag post that prints
//            an explicit date and a place)
//   ocr      the date read from the post image (raw.validation = "ocr", raw.ocr_text)
//   finder   an event finder or calendar: ma.to, Luma, Eventbrite, an ICS feed, a host's or brand's own schedule page, a community
//            calendar, a markets reader
//   manual   hand-entered (a sweep file, a paste) with a cited source URL
// Never from a series projection, a hashtag sighting with no printed date, a relative day with no trusted post date, a date range
// spread over days the post does not name, or a source that does not print this date. Pure functions; no network.
//
// On an event (contract with the trust lane, 2026-12-01): validated_by is exactly one of KINDS and is absent when the event is not
// validated; validated_from is the URL that prints the date; validated_quote, when the rules read the date from text, is the date as
// printed. The trust lane owns everything downstream (its validated(event) predicate, the publishers); this side writes the fields,
// and since 2026-12-03 an unvalidated event is written too, with its hold reason (gateEvents below: the owner wants every real event
// on the site's pages, marked unconfirmed; the map's pins stay validated-only).
import { SOCIAL_POST, findDates, refDate, postTimeOf } from "./extract.js";
import { notPopup, PRIVATE, CLASS_KIND } from "./quality.js";
import { listingOnly } from "./validated.js";

export const KINDS = ["caption", "ocr", "finder", "manual"];
export const VFIELDS = ["validated_by", "validated_from", "validated_quote"];
// Event sites and calendars (pseudo-source prefixes, ingest/lib/sites): their listing prints the date.
export const FINDER_SITES = new Set(["mato", "luma", "eventbrite", "ticketmaster", "dostuff", "meetup", "allevents", "marketspread", "markets", "feeds", "linktree", "ownsites", "beacons", "permits", "roundups"]);
// Posts found by a web search (instagram:<handle>, tiktok:<handle>): the snippet is the caption, but the post date is a search
// engine's, so only an explicit date counts.
export const POST_SITES = new Set(["instagram", "tiktok"]);
// Adapters that read a finder or a calendar for a source in data/sources.json.
const FINDER_ADAPTERS = new Set(["mato", "luma", "eventbrite", "ics", "website", "marketspread", "gcaljson", "shopify"]);
// Brand and host page readers that read page text (no structured date, no post date). A date from them is a finder's only when the
// line printed it; a stored event they made before 2026-12-01 may be a relative day read against the run day.
export const PAGE_SITES = new Set(["ownsites", "linktree", "beacons"]);
const isPageSource = (s = {}) => s.adapter === "website" || (!s.adapter && s.schedule_kind === "website");
const FINDER_HOST = /(^|\.)(ma\.to|luma\.com|lu\.ma|eventbrite\.com|marketspread\.com|allevents\.in|happeningnext\.com|meetup\.com|ticketmaster\.com)$/i;
export const HOLD = {
  series: "series projection (a weekly rule, not a dated post)",
  relative: "relative day with no trusted post date",
  range: "one post spread over days it does not name (a date range)",
  hashtagDate: "hashtag post with no printed date",
  hashtagPlace: "hashtag post with no printed place",
  model: "date read by the model, not printed where the rules read it",
  noUrl: "no evidence URL",
  listing: "only a listing site says so (not backed by the brand's own post or the venue's page yet)",
  paste: "pasted text of a social post (not read from the post itself: a submitter could type anything)",
  ocrUnchecked: "date read from the picture without passing the OCR checks",
  ocrPlace: "flyer prints a date but no place (no venue or street on the flyer or in the caption)",
  pageFlag: "page item without the explicit-date reader's noRelative flag",
  captionNoDate: "a stored post whose kept text prints no date for this day (a fresh read of the post checks it again)",
  notPublic: "not open to the public",
  pageLegacy: "web page reading from before the explicit-date fix of 2026-12-01 (unproven until the page is read again)",
  noValidator: "no validator for this source (not a post caption, an event finder or a cited hand entry)",
};

const isUrl = (u) => /^https?:\/\//i.test(String(u || ""));
const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };
export const prefixOf = (id) => { const m = /^([a-z]+):/.exec(String(id || "")); return m ? m[1] : null; };
const quoteOf = (q) => (q ? String(q).replace(/\s+/g, " ").trim().slice(0, 80) : null);

export const isValidated = (e) => !!e && KINDS.includes(e.validated_by) && isUrl(e.validated_from) && !listingOnly(e.validated_from);
export function makeValidation(kind, url, quote = null) {
  const v = { validated_by: kind, validated_from: String(url).split("#")[0] };
  if (quote) v.validated_quote = quoteOf(quote);
  return v;
}
// The validation fields of e ({} when it is not validated).
export const validationOf = (e) => (isValidated(e) ? Object.fromEntries(VFIELDS.filter((k) => e[k] != null).map((k) => [k, e[k]])) : {});
// e with its validation fields replaced by those of v (none when v is not validated).
export function withValidation(e, v = {}) {
  const o = { ...e };
  for (const k of VFIELDS) delete o[k];
  return { ...o, ...validationOf(v) };
}

// The kind a fresh RawItem is validated by, before the date checks: adapters may set raw.validation; otherwise by source kind.
export function kindFor(raw = {}, source = {}) {
  if (KINDS.includes(raw.validation)) return { kind: raw.validation, from: raw.validation === "ocr" ? "ocr" : "adapter" };
  const prefix = prefixOf(source.id);
  // A hashtag post in the brand's own voice naming its account (hashtags.js analyze: raw.own_post) is the brand's caption, read through Graph
  // like a business_discovery read; a host's own post naming its vendor (raw.host_post) is a finder's listing; any other is a sighting.
  if (prefix === "hashtag") return raw.own_post ? { kind: "caption", from: "own-post" } : raw.host_post ? { kind: "finder", from: "host-post" } : { kind: "caption", from: "hashtag" };
  if (prefix && POST_SITES.has(prefix)) return { kind: "caption", from: `search:${prefix}` };
  if (prefix && FINDER_SITES.has(prefix)) return { kind: "finder", from: prefix };
  // A pasted caption (data/inbox, --paste, a self-serve submission) of a social post was not read from the post: held (trust lane's rule).
  if (raw.manual && SOCIAL_POST.test(String(raw.source_url || "")) && !raw.media_type) return { kind: null, from: "paste" };
  if (SOCIAL_POST.test(String(raw.source_url || "")) || raw.media_type || raw.shortcode) return { kind: "caption", from: "post" };
  if (raw.hints?.start && !raw.manual) return { kind: "finder", from: source.adapter || prefix || "listing" };
  if (FINDER_ADAPTERS.has(source.adapter) || ["ics", "website", "eventbrite"].includes(source.schedule_kind) || FINDER_HOST.test(hostOf(source.schedule_url))) return { kind: "finder", from: source.adapter || source.schedule_kind };
  if (raw.manual) return { kind: "manual", from: "paste" };
  return { kind: null, from: null };
}

// The picture's row that prints day (raw.ocr.rows, else the lines of raw.ocr_text), as printed.
function ocrRow(raw, day, tz) {
  const ref = refDate(raw.published_at || Date.now(), tz || "America/New_York");
  const rows = [...(Array.isArray(raw.ocr?.rows) ? raw.ocr.rows : []), ...String(raw.ocr_text || "").split("\n")];
  for (const r of rows) {
    const g = findDates(String(r), ref).find((x) => x.dates.some((d) => ymdOf(d) === day));
    if (g) return String(r).slice(g.start, g.end);
  }
  return null;
}

// validationFor(raw, source, candidate) -> {validated_by, validated_from, validated_quote?, hold: null} when validated, else {hold: reason}.
// candidate.date_from ("hint" | "explicit" | "relative" | "model"), candidate.range and candidate.date_quote come from extract.js.
export function validationFor(raw = {}, source = {}, c = {}) {
  if (listingOnly(raw.source_url)) return { hold: HOLD.listing };
  // OCR (ocr-menus lane): "ocr" only for a day the picture printed (raw.ocr.dates, "YYYY-MM-DD"), quoting the printed row; any other
  // date of the item was read from the caption and is judged as a caption.
  if (raw.validation === "ocr") {
    const day = String(c.start || "").slice(0, 10);
    const dates = Array.isArray(raw.ocr?.dates) ? raw.ocr.dates : [];
    if (!dates.includes(day) || !raw.ocr_text) {
      // raw.text here is the caption alone (the pipeline passes the item as posted): a day it does not name came from picture text
      // that did not pass the OCR checks
      const ref = refDate(raw.published_at || Date.now(), c.tz || "America/New_York");
      if (!findDates(String(raw.text || ""), ref).some((g) => g.dates.some((d) => ymdOf(d) === day))) return { hold: HOLD.ocrUnchecked };
      return validationFor({ ...raw, validation: undefined }, source, c);
    }
    if (!isUrl(raw.source_url)) return { hold: HOLD.noUrl };
    if (c.range) return { hold: HOLD.range };
    // A date and a place must both be printed (ocr-yield lane, 2026-12-05): a flyer that dates the post but names no venue and no street,
    // with a caption that names none either, is an unconfirmed row, not a pin at the account's home city.
    if (!String(c.venue || "").trim() && !String(c.address || "").trim()) return { hold: HOLD.ocrPlace };
    // A relative day on the flyer ("THIS SATURDAY") is quoted with the post's day it was read against: "this Saturday (posted 2026-12-03)".
    const quote = (raw.ocr?.quotes && raw.ocr.quotes[day]) || ocrRow(raw, day, c.tz);
    return { ...makeValidation("ocr", raw.source_url, quote), hold: null };
  }
  const { kind, from } = kindFor(raw, source);
  const no = (why) => ({ hold: why });
  if (!kind) return no(from === "paste" ? HOLD.paste : HOLD.noValidator);
  if (!isUrl(raw.source_url)) return no(HOLD.noUrl);
  if (c.date_from === "model") return no(HOLD.model);
  if (c.range) return no(HOLD.range);
  // A finder's date read from text must be printed (a month and day or a numeric date), never a relative word; a brand's or host's
  // page read by the website adapter counts only with the adapter's noRelative flag (it keeps explicit-date lines only).
  if (kind === "finder" && c.date_from === "relative") return no(HOLD.relative);
  if (from === "website" && !raw.noRelative && c.date_from !== "hint") return no(HOLD.pageFlag);
  if (c.date_from === "relative" && (!raw.published_at || raw.noRelative || from === "hashtag" || String(from).startsWith("search:"))) return no(from === "hashtag" ? HOLD.hashtagDate : HOLD.relative);
  if (["hashtag", "own-post", "host-post"].includes(from) && !(String(c.venue || "").trim() || String(c.address || "").trim())) return no(HOLD.hashtagPlace);
  // A relative day in a brand's own hashtag post keeps the day it was read against: "this Saturday (posted 2026-12-03)".
  const posted = from === "own-post" && c.date_from === "relative" && raw.published_at ? ` (posted ${ymdOf(refDate(raw.published_at, c.tz || "America/New_York"))})` : "";
  const quote = c.date_quote && posted ? `${String(c.date_quote).replace(/\s+/g, " ").trim().slice(0, 56)}${posted}` : c.date_quote;
  return { ...makeValidation(kind, raw.source_url, kind === "ocr" ? null : quote), hold: null };
}

// ---- events held before the gate (legacy) --------------------------------------------------------------------------------
// An event stored before validated_by existed has no caption text left to re-read (captions are not kept), so it is classified once
// from its stored fields, on every read until a fresh reading or the writer stores the result:
//   a projected series date                                   held (series)
//   a hashtag find or a search-found post                     caption only when its first caption line (description) prints a date
//                                                             that is this day, and, for a hashtag, a venue or street is on record;
//                                                             else held
//   one post that made 3+ all-day events on consecutive days  held (range): the Alma Matcha reel that became Dec 1 to 13
//   the brand's or a host's own post (Graph, paste)           caption
//   a brand's or host's web page read before the 2026-12-01   held: the page reader then read relative days against the run day,
//   explicit-date fix (website adapter, ownsites, linktree,   and a stored event keeps no marker of it; a fresh read of the page
//   beacons)                                                  (explicit dates only, noRelative) validates it again
//   an event site or finder, a finder adapter's page          finder
//   a hand entry (manual, sweep) with a cited URL             manual
//   anything else                                             held (no validator)
// data/overrides.json may validate an event by hand: {"<id>": {"validated_by": "manual", "validated_from": "<url>", "why": "..."}}.
export const LEGACY_SPREAD_DAYS = 3;
const dayOf = (e) => String(e.start || "").slice(0, 10);
const ymdOf = (d) => `${d.y}-${String(d.mo).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
const postUrl = (e) => (SOCIAL_POST.test(String(e.source_url || "")) ? String(e.source_url).split(/[?#]/)[0] : null);

// Does the stored first caption line print this event's day? ref: the day the event was first seen (the year a date with none rolls to).
// Reads the stored first caption line (description) and the stored text the date was read from (source_text, since 2026-12-01);
// the year of a year-less date comes from the post's own time (its shortcode), else from the day it was first seen.
export function descriptionDates(e) {
  const ref = refDate(postTimeOf(e.source_url) || e.first_seen || e.start, e.tz || "America/New_York");
  for (const text of [String(e.source_text || ""), String(e.description || "")]) {
    if (!text) continue;
    const hit = findDates(text, ref).find((g) => !["rel", "weekday", "weekend"].includes(g.kind) && g.dates.some((d) => ymdOf(d) === dayOf(e) && !d.range));
    if (hit) return text.slice(hit.start, hit.end);
  }
  return null;
}

// Post URLs that made LEGACY_SPREAD_DAYS or more all-day events on consecutive days (one post spread over a range).
export function spreadPosts(events) {
  const byUrl = new Map();
  for (const e of events) { const u = postUrl(e); if (u && e.all_day) (byUrl.get(u) || byUrl.set(u, new Set()).get(u)).add(dayOf(e)); }
  const out = new Set();
  for (const [u, days] of byUrl) {
    const ds = [...days].sort();
    let run = 1;
    for (let i = 1; i < ds.length; i++) {
      run = Date.parse(ds[i]) - Date.parse(ds[i - 1]) === 86400000 ? run + 1 : 1;
      if (run >= LEGACY_SPREAD_DAYS) { out.add(u); break; }
    }
  }
  return out;
}

export const QUOTE_HOLD = /^(?:the quoted line does not|no quoted line)/;
// One stored event -> validation fields, or {hold}. source: its data/sources.json row; spread: spreadPosts(all events).
export function legacyValidation(e, { source = null, spread = new Set() } = {}) {
  const no = (why) => ({ hold: why });
  // A date that carries a series record and was not read by the rules from a dated post is a projection: series.js marked a projected
  // date "listed" once it had been written (it was then held), and sweep files listed dates worked out from weekly schedules
  // (accuracy-audit, 2026-12-01: 96 such rows, none printed by its source). A hand check releases one (data/overrides.json).
  if (e.series && (e.series.projected || !["rule", "llm"].includes(e.extracted_by))) return no(HOLD.series);
  // A sweep row its own quoted line did not prove (roster.js quoteProof) stays held: citing a page is not enough to release it on the next
  // read (2026-12-24: Kettl Jan 2 and 8, ten Hami Cafe stops). A fresh --apply that proves it does, or a hand check.
  if (QUOTE_HOLD.test(String(e.hold || ""))) return no(e.hold);
  // A row typed in from a social post was held on entry (HOLD.paste): reading it back is no new proof. data/overrides.json confirms it.
  if (e.hold === HOLD.paste) return no(e.hold);
  const prefix = prefixOf(e.source_id);
  const post = postUrl(e);
  const url = post || (isUrl(e.source_url) ? e.source_url : (e.evidence || []).find(isUrl));
  if (!url) return no(HOLD.noUrl);
  if (listingOnly(url)) return no(HOLD.listing);
  if (prefix === "hashtag" || (prefix && POST_SITES.has(prefix))) {
    const q = descriptionDates(e);
    if (!q) return no(prefix === "hashtag" ? HOLD.hashtagDate : HOLD.relative);
    if (prefix === "hashtag" && !(String(e.venue || "").trim() || String(e.address || "").trim())) return no(HOLD.hashtagPlace);
    return makeValidation("caption", url, q);
  }
  if (post && spread.has(post)) return no(HOLD.range);
  if (prefix && PAGE_SITES.has(prefix)) return no(HOLD.pageLegacy);
  if (prefix && FINDER_SITES.has(prefix)) return makeValidation("finder", url);
  const s = source || {};
  // A hand entry is named by what it cites: a post is its caption, an event site or the brand's own site is a finder, anything else
  // (a newsletter, a news guide) is manual.
  if (["manual", "sweep"].includes(e.extracted_by)) {
    if (post) return makeValidation("caption", url);
    const h = hostOf(url);
    if (FINDER_HOST.test(h) || (s.website && hostOf(s.website) === h)) return makeValidation("finder", url);
    return makeValidation("manual", url);
  }
  // A brand's or host's own post: "caption" only when its stored text prints this event's day (accuracy-audit cause 12, 2026-12-01: 29
  // brand-post rows wrong in ways the stored text shows, recipe fractions, sales, giveaways, another stop's venue, all passed before).
  // Otherwise held until the hourly watch reads the post again, which stores its date line (source_text) and validates it afresh.
  if (post) { const q = descriptionDates(e); return q ? makeValidation("caption", url, q) : no(HOLD.captionNoDate); }
  if (prefix === "review") return makeValidation("manual", url);
  if (isPageSource(s) && !FINDER_HOST.test(hostOf(url))) return no(HOLD.pageLegacy);
  if (FINDER_ADAPTERS.has(s.adapter) || ["ics", "website", "eventbrite"].includes(s.schedule_kind) || FINDER_HOST.test(hostOf(url))) return makeValidation("finder", url);
  return no(HOLD.noValidator);
}

// ---- the publish gate ------------------------------------------------------------------------------------------------------
// A hand validation in data/overrides.json (the accuracy-audit lane's file): {"<id>": {"validated_by": "caption"|"ocr"|"finder"|"manual",
// "validated_from": "<url>", "why": "..."}}. Only the four words and an http(s) URL count; anything else in the entry is ignored.
export function handValidation(ov) {
  return ov && typeof ov === "object" && KINDS.includes(ov.validated_by) && isUrl(ov.validated_from) ? makeValidation(ov.validated_by, ov.validated_from) : null;
}
// A hand kind in data/overrides.json: {"<id>": {"kind": "class", "why": "..."}} tags a row a class (a caption post the finder words do not
// judge, a row a person read); {"kind": "popup"} (or any event kind) un-tags one the words got wrong. Needs a why; validation is untouched.
export const EVENT_KINDS = ["popup", "cafe", "venue", "tea-brand", "organizer", "festival", CLASS_KIND];
export function handKind(ov) {
  return ov && typeof ov === "object" && EVENT_KINDS.includes(ov.kind) && String(ov.why || "").trim() ? ov.kind : null;
}

// gateEvents(events, {now, overrides}) -> {publish, held: [{event, reason}]}. A hand validation is applied first (it sets the fields on
// that id and releases it, the way a drop removes one). A class, fitness session or social event (quality.js NOT_POPUP_WORDS) is
// published as kind "class" (on the map once found, on the pages only on its day: data/KINDS.md); one nobody can go to (quality.js PRIVATE) is held and
// never written.
// Owner, 2026-12-03 ("we need to fix that and revert whatever even if the pins dont show up we need them on the site and have pages"):
// an event that is not validated is still written to data/events.json, carrying `hold` (the reason) and `validated: false`
// (ingest/lib/validated.js), so the pages, listings and feeds show it marked unconfirmed; only the map's pins stay validated-only
// (tools/slim-events.js). `publish` is every event written; `held` is the review folder's share: an upcoming unvalidated event that
// is new to the gate (no hold yet) or was read again this run (last_seen is now, write.js mergeEvents), as before 2026-12-03; a row
// only carried over from data/events.json (tidy, a rerun) is not queued again. Junk never reaches here: the quality rules (quality.js
// judge, write.js keepEvent), the hand drops, the dedupe and the 30-day past cut run before and after the gate as before.
export const notPublic = (e) => String((e && e.hold) || "").startsWith(HOLD.notPublic);
// Never listed unvalidated: one nobody can go to, and a date projected from a weekly rule (no source printed that day: listing it would
// be a date we made up; the trust rule "nothing invented"). Both still go to the review folder for a person, as before.
export const neverListed = (e) => notPublic(e) || String((e && e.hold) || "") === HOLD.series;
export function gateEvents(events, { now = new Date(), overrides = {} } = {}) {
  const publish = [], held = [], nowIso = new Date(now).toISOString();
  // A row that arrives with neither a validation nor a hold (written before the gate and passed in without readEvents) is classified
  // here by the legacy rule, so no caller can lose a validated event or mark an unvalidated one validated.
  const spread = spreadPosts(events);
  for (const e00 of events) {
    const e0 = isValidated(e00) || e00.hold ? e00 : { ...withValidation(e00), ...legacyValidation(e00, { spread }) };
    const hand = handValidation(overrides[e0.id]);
    const e1 = hand ? withValidation(e0, hand) : e0;
    // The finder words are read on finder and hand-entered listings (a brand's own post saying "class" is not judged by them: "our class
    // sold out, catch us at the market"); a hand validation skips them, as a person checked the row; a hand kind wins over both.
    const np = !hand && isValidated(e1) && ["finder", "manual"].includes(e1.validated_by) ? notPopup(e1) : null;
    const kind = handKind(overrides[e0.id]) || (np ? CLASS_KIND : e1.kind);
    if (np && PRIVATE.has(np) && kind === CLASS_KIND) { held.push({ event: e1, reason: `${HOLD.notPublic} (${np})` }); continue; }
    const e = kind && kind !== e1.kind ? { ...e1, kind } : e1;
    if (isValidated(e)) { const o = { ...e }; delete o.hold; publish.push(o); continue; }
    // Not validated. Nobody can go to it (held as not public before, or its text says students or invitation only), or a projected
    // series date: never written.
    const end = Date.parse(e.end || e.start) + (e.end ? 0 : 86400000);
    const queue = !(Number.isFinite(end) && end < new Date(now).getTime()) && (!e00.hold || e.last_seen === nowIso);
    const npu = notPopup(e);
    if (neverListed(e) || (npu && PRIVATE.has(npu))) { if (queue) held.push({ event: e, reason: neverListed(e) ? e.hold : `${HOLD.notPublic} (${npu})` }); continue; }
    const reason = e.hold || HOLD.noValidator;
    publish.push({ ...e, hold: reason });
    if (queue) held.push({ event: e, reason });
  }
  return { publish, held };
}

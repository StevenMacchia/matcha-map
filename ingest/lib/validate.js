// Validation (docs/VALIDATION.md). Owner rule, 2026-12-01: an event is published only when a public source prints its date:
//   caption  the brand's or a host's own post whose caption prints the date (Graph read, a pasted caption, a hashtag post that prints
//            an explicit date and a place)
//   ocr      the date read from the post image (raw.validation = "ocr", raw.ocr_text)
//   finder   an event finder or calendar: ma.to, Luma, Eventbrite, an ICS feed, a host's or brand's own schedule page, a community
//            calendar, a markets reader
//   manual   hand-entered (a sweep file, a paste) with a cited source URL
// Never from a series projection, a hashtag sighting with no printed date, a relative day with no trusted post date, a date range
// spread over days the post does not name, or a source that does not print this date. Pure functions; no network.
import { SOCIAL_POST } from "./extract.js";

export const KINDS = ["caption", "ocr", "finder", "manual"];
// Event sites and calendars (pseudo-source prefixes, ingest/lib/sites): their listing prints the date.
export const FINDER_SITES = new Set(["mato", "luma", "eventbrite", "ticketmaster", "dostuff", "meetup", "allevents", "markets", "feeds", "linktree", "ownsites", "beacons", "permits", "roundups"]);
// Posts found by a web search (instagram:<handle>, tiktok:<handle>): the snippet is the caption, but the post date is a search
// engine's, so only an explicit date counts.
export const POST_SITES = new Set(["instagram", "tiktok"]);
// Adapters that read a finder or a calendar for a source in data/sources.json.
const FINDER_ADAPTERS = new Set(["mato", "luma", "eventbrite", "ics", "website", "marketspread"]);
const FINDER_HOST = /(^|\.)(ma\.to|luma\.com|lu\.ma|eventbrite\.com|marketspread\.com)$/i;
// A range of three days or more ("Dec 1-6") names its ends, not each day a pop-up is there.
export const HOLD = {
  series: "series projection (a weekly rule, not a dated post)",
  relative: "relative day with no trusted post date",
  range: "one post spread over days it does not name (a date range)",
  hashtagDate: "hashtag post with no printed date",
  hashtagPlace: "hashtag post with no printed place",
  model: "date read by the model, not printed where the rules read it",
  noUrl: "no evidence URL",
  noValidator: "no validator for this source (not a post caption, an event finder or a cited hand entry)",
};

const isUrl = (u) => /^https?:\/\//i.test(String(u || ""));
const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };
export const prefixOf = (id) => { const m = /^([a-z]+):/.exec(String(id || "")); return m ? m[1] : null; };
const quoteOf = (q) => (q ? String(q).replace(/\s+/g, " ").trim().slice(0, 80) : null);

// A well-formed validated_by: {kind, url, source?, quote?}.
export function isValidation(v) {
  return !!v && typeof v === "object" && KINDS.includes(v.kind) && isUrl(v.url);
}
export function makeValidation(kind, url, { source = null, quote = null } = {}) {
  const v = { kind, url: String(url).split("#")[0] };
  if (source) v.source = source;
  if (quote) v.quote = quoteOf(quote);
  return v;
}

// The kind a fresh RawItem is validated by, before the date checks: adapters may set raw.validation; otherwise by source kind.
export function kindFor(raw = {}, source = {}) {
  if (KINDS.includes(raw.validation)) return { kind: raw.validation, from: raw.validation === "ocr" ? "ocr" : "adapter" };
  const prefix = prefixOf(source.id);
  if (prefix === "hashtag") return { kind: "caption", from: "hashtag" };
  if (prefix && POST_SITES.has(prefix)) return { kind: "caption", from: `search:${prefix}` };
  if (prefix && FINDER_SITES.has(prefix)) return { kind: "finder", from: prefix };
  if (SOCIAL_POST.test(String(raw.source_url || "")) || raw.media_type || raw.shortcode) return { kind: "caption", from: raw.manual ? "paste" : "post" };
  if (raw.hints?.start && !raw.manual) return { kind: "finder", from: source.adapter || prefix || "listing" };
  if (FINDER_ADAPTERS.has(source.adapter) || ["ics", "website", "eventbrite"].includes(source.schedule_kind) || FINDER_HOST.test(hostOf(source.schedule_url))) return { kind: "finder", from: source.adapter || source.schedule_kind };
  if (raw.manual) return { kind: "manual", from: "paste" };
  return { kind: null, from: null };
}

// validationFor(raw, source, candidate) -> {validated_by, hold}. hold is null when the candidate is validated, else the reason.
// candidate.date_from ("hint" | "explicit" | "relative" | "model"), candidate.range and candidate.date_quote come from extract.js.
export function validationFor(raw = {}, source = {}, c = {}) {
  const { kind, from } = kindFor(raw, source);
  const no = (why) => ({ validated_by: null, hold: why });
  if (!kind) return no(HOLD.noValidator);
  const url = raw.validation_url || raw.source_url;
  if (!isUrl(url)) return no(HOLD.noUrl);
  if (c.date_from === "model") return no(HOLD.model);
  if (c.range) return no(HOLD.range);
  if (c.date_from === "relative" && (!raw.published_at || raw.noRelative || from === "hashtag" || String(from).startsWith("search:"))) return no(from === "hashtag" ? HOLD.hashtagDate : HOLD.relative);
  if (from === "hashtag" && !(String(c.venue || "").trim() || String(c.address || "").trim())) return no(HOLD.hashtagPlace);
  const quote = kind === "ocr" ? null : c.date_quote;
  return { validated_by: makeValidation(kind, url, { source: from, quote }), hold: null };
}

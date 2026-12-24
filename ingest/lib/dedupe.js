// Duplicates across sources: the same pop-up read from two places (an Instagram post and an Eventbrite page, a city-only listing and
// the later one with the venue). One record is kept (the richer, with its id) and the other folds into it.
//
// Same pop-up = same brand (or handle), same start day, same city, and
//   both placed: the same normalised venue, or pins within 200 m;
//   both city-only (no street, no venue): always (they say the same thing);
//   one city-only, one placed: when the city-only one names no venue or address (it is the place-less version of the same post).
// Two timed records more than 3 hours apart are two sessions, not a duplicate. Two placed records at different venues stay two events.

import { isValidated, VFIELDS } from "./validate.js";

export const SAME_METERS = 200;
const arr = (x) => (Array.isArray(x) ? x : x == null || x === "" ? [] : [x]);
const isEmpty = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);
// The richer of two values: a longer string, arrays unioned, objects merged key by key, else the non-empty one; `a` wins ties.
export function richer(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) return [...new Set([...arr(a), ...arr(b)])];
  if (a && typeof a === "object" && b && typeof b === "object") return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, a[k] ?? b[k] ?? null]));
  if (typeof a === "string" && typeof b === "string") return b.trim().length > a.trim().length ? b : a;
  return isEmpty(a) ? b ?? null : a;
}
const CONF = ["unsure", "likely", "confirmed"];
// Accents are folded before the compare: "amatō" and "Amato" are one brand (quality audit, 2026-12-10).
const fold_ = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const norm = (s) => fold_(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const normVenue = (v) => String(v || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
const placed = (e) => !e.approx && typeof e.lat === "number" && typeof e.lng === "number";
const placeKey = (v) => fold_(v).toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
// A venue that is only the brand's own name or handle ("Joon" for Joon (Persian matcha and coffee), @joon.miami) names no place: the
// reader took the brand for the venue (quality audit, 2026-12-10).
const brandVenue = (e) => {
  const k = placeKey(e.venue);
  if (!k) return false;
  const b = placeKey(e.brand), h = placeKey(e.handle);
  return k === b || k === h || (k.length >= 3 && (b.startsWith(k) || h.startsWith(k)));
};
const venueOf = (e) => (brandVenue(e) ? "" : String(e.venue || "").trim());
const hasPlaceText = (e) => !!(venueOf(e) || String(e.address || "").trim());

export function meters(a, b) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function sameBrand(a, b) {
  return (norm(a.brand) && norm(a.brand) === norm(b.brand)) || (a.handle && b.handle && String(a.handle).toLowerCase() === String(b.handle).toLowerCase());
}

// Two venue texts name the same place when either is blank, they match, or one contains the other (handles and "(market name)" suffixes count).
function sameNamedPlace(a, b) {
  const xs = [venueOf(a), a.address].map(placeKey).filter(Boolean), ys = [venueOf(b), b.address].map(placeKey).filter(Boolean);
  if (!xs.length || !ys.length) return true;
  return xs.some((x) => ys.some((y) => x === y || (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x)))));
}
// A start at local midnight with no end is a date with no time given, however the flag says.
// A bare date ("2027-01-02", stored by a finder with no time) is untimed too (quality audit, 2026-12-10: Kyru's ma.to row).
const untimed = (e) => e.all_day || /T00:00(:00)?([+-]|Z)/.test(String(e.start)) || /^\d{4}-\d\d-\d\d$/.test(String(e.start));

// The street of a row, number and first name word ("190 Court St" and "190 Court" are "190court"); "" when it prints none. A direction
// is skipped, short or spelled out, unless it is the name itself ("12 E St", "80 West St"). A numbered street keeps it, as one letter:
// "518 West 27th Street" and "518 W 27th St" are "518 w27th", and 518 E 27th is another building (Chelsea pop-up, 2026-12-24).
const STREET = /\b(\d{1,5})\s+(?:(N|S|E|W|North|South|East|West)\.?\s+(?!(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Pl|Place|Way|Ct|Court|Pkwy|Hwy)\b))?(\d{1,3}(?:st|nd|rd|th)\b|[A-Za-z]+)/i;
export const streetKey = (e) => {
  const m = STREET.exec(String(e.address || "") || String(e.venue || ""));
  if (!m) return "";
  return (/^\d/.test(m[3]) ? `${m[1]} ${(m[2] || "").slice(0, 1)}${m[3]}` : `${m[1]}${m[3]}`).toLowerCase();
};
const sameStreet = (a, b) => !!streetKey(a) && streetKey(a) === streetKey(b);
const placeless = (e) => !hasPlaceText(e);
const sameMinute = (a, b) => !untimed(a) && !untimed(b) && Date.parse(a.start) === Date.parse(b.start);
// A venue's or organizer's own listing on an event site (the brand is the venue or the organizer, not a matcha brand): "Bella Cucina"
// listing Muracha's pop-up, "FUJIYA HAWAIʻI" listing the Mochi & Matcha Fest. And a hashtag find, whose brand may be a tag word.
const MATCHA_WORD = /matcha|\btea\b|\bcha\b|cha$/i;
const isListing = (e) => /^hashtag:/.test(String(e.source_id || "")) || (/^(?:eventbrite|allevents|meetup|mato|luma|dostuff):/.test(String(e.source_id || "")) && (!MATCHA_WORD.test(String(e.brand || "")) || placeKey(e.brand) === placeKey(e.venue)));

// Same pop-up read from several sources (accuracy-audit cause 15, 2026-12-01: eventId hashes source_id, so one stall from ma.to,
// Instagram and a hashtag post was three rows). Same brand and day, and: the same timed start to the minute (one stop: its cities and
// pins may disagree, Celeste's Old Town Alexandria row sat in "Washington, VA"); or the same street ("190 Court St" in Brooklyn and
// "190 Court" in New York); or the rules below. Different brands only when one side is a venue's or organizer's own listing or a
// hashtag find, on the same street and day.
export function isDuplicate(a, b) {
  if (a.id === b.id) return false;
  if (String(a.start).slice(0, 10) !== String(b.start).slice(0, 10)) return false;
  if (a.series && b.series && a.series.id !== b.series.id) return false;
  const timesFit = untimed(a) || untimed(b) || Math.abs(Date.parse(a.start) - Date.parse(b.start)) <= 3 * 3600000;
  if (!sameBrand(a, b)) return (isListing(a) || isListing(b)) && a.state === b.state && sameStreet(a, b) && timesFit;
  // The same minute counts when the place texts cannot disagree: one prints only a street and the other only a venue name ("810 King St"
  // and "Sephora Old Town Alexandria"), one names no place, or the names match. Two named venues that differ stay two stops.
  const streetOnly = (e) => !venueOf(e) && !!String(e.address || "").trim(), venueOnly = (e) => !!venueOf(e) && !String(e.address || "").trim();
  const placesAgree = placeless(a) || placeless(b) || (streetOnly(a) && venueOnly(b)) || (venueOnly(a) && streetOnly(b)) || (sameNamedPlace(a, b) && norm(a.city) === norm(b.city));
  if ((sameMinute(a, b) && placesAgree) || (sameStreet(a, b) && a.state === b.state && timesFit)) return true;
  // The same street at the same minute is one stop whatever city or state each row filed it under (Kyru at 1961 Chain Bridge Rd in
  // "Tysons, VA" and "Washington, DC"; After School Coffee House at 3207 M St in Arlington and Washington).
  if (sameMinute(a, b) && sameStreet(a, b)) return true;
  // Another city of the same state: the same only when one row names no place (a city guessed from the brand's home or the metro).
  if (norm(a.city) !== norm(b.city) || a.state !== b.state) return a.state === b.state && (placeless(a) || placeless(b)) && timesFit;
  if (!untimed(a) && !untimed(b) && Math.abs(Date.parse(a.start) - Date.parse(b.start)) > 3 * 3600000) return false;
  const pa = placed(a), pb = placed(b);
  if (pa && pb) {
    const va = normVenue(a.venue || a.address), vb = normVenue(b.venue || b.address);
    return (!!va && va === vb) || meters(a, b) <= SAME_METERS;
  }
  if (!pa && !pb) return sameNamedPlace(a, b); // two city-only records: the same unless they name different places
  const cityOnly = pa ? b : a;
  return !hasPlaceText(cityOnly) || sameNamedPlace(a, b);
}

// How much an event tells: a real pin and place first, then confidence, then card fields.
export function richness(e) {
  return (placed(e) ? 8 : 0) + (String(e.venue || "").trim() ? 4 : 0) + (String(e.address || "").trim() ? 2 : 0) + CONF.indexOf(e.confidence) * 3
    + (e.series ? 1 : 0) + (e.image ? 1 : 0) + (e.menu || []).length * 0.1 + (e.price ? 1 : 0) + (e.hours ? 1 : 0) + (e.description ? 1 : 0)
    + (["manual", "sweep"].includes(e.extracted_by) ? 2 : 0) + (e.all_day ? 0 : 1)
    // A validated row is kept over an unvalidated one, and a finder's listing over a post (the audit kept the finder row and its times).
    + (isValidated(e) ? 20 : 0) + (e.validated_by === "finder" ? 20 : 0);
}

// Fold `b` into `a` (a is kept): longer text, unioned lists, objects merged, the higher confidence, the earliest first_seen.
function fold(a, b) {
  const o = { ...a };
  for (const k of ["title", "end", "zip", "handle", "menu", "price", "description", "image_url", "evidence", "hours", "pay"]) o[k] = richer(a[k], b[k]);
  o.posts = richer(a.posts, b.posts);
  o.links = richer(a.links, b.links);
  if (!a.image && b.image) o.image = b.image;
  if (untimed(a) && !untimed(b) && String(b.start).slice(0, 10) === String(a.start).slice(0, 10)) { o.start = b.start; o.all_day = false; }
  // The kept row's venue is only its brand's name ("Alma Matcha" on its own listing) and the other names the place: take the place.
  if (brandVenue(a) && venueOf(b)) o.venue = b.venue;
  if (!placed(a) && placed(b)) Object.assign(o, { lat: b.lat, lng: b.lng, approx: false, geocode_source: b.geocode_source, venue: a.venue || b.venue, address: a.address || b.address, zip: a.zip || b.zip });
  // The kept row names no place and the other, in the same city, does (a caption read again once its venue handle was recognised): take the place.
  if (!String(a.venue || a.address || "").trim() && String(b.venue || b.address || "").trim() && norm(a.city) === norm(b.city) && a.state === b.state) Object.assign(o, { venue: b.venue || "", address: b.address || "" });
  if (!a.series && b.series) o.series = b.series;
  // the same pop-up, same day and place: b's page prints the date (ingest/lib/validate.js)
  if (!isValidated(a) && isValidated(b)) for (const k of VFIELDS) if (b[k] != null) o[k] = b[k];
  o.menu = (o.menu || []).slice(0, 8);
  o.evidence = [...new Set(o.evidence || [])].slice(0, 8);
  o.confidence = CONF[Math.max(CONF.indexOf(a.confidence), CONF.indexOf(b.confidence))];
  o.first_seen = [a.first_seen, b.first_seen].filter(Boolean).sort()[0] || a.first_seen;
  o.last_seen = [a.last_seen, b.last_seen].filter(Boolean).sort().pop() || a.last_seen;
  return o;
}

// events -> { events (duplicates folded, order kept), merged: [{kept, dropped, why}] }
export function mergeDuplicateEvents(events) {
  const order = events.map((e, i) => [e, i]).sort((x, y) => richness(y[0]) - richness(x[0]) || x[1] - y[1]);
  const gone = new Set(), out = new Map(), merged = [];
  for (const [e] of order) {
    if (gone.has(e.id)) continue;
    let keep = e;
    for (const [o] of order) {
      if (o === e || gone.has(o.id) || o.id === keep.id) continue;
      if (isDuplicate(keep, o)) { keep = fold(keep, o); gone.add(o.id); merged.push({ kept: e.id, dropped: o.id, brand: e.brand, day: String(e.start).slice(0, 10), city: e.city }); }
    }
    out.set(e.id, keep);
  }
  return { events: events.filter((e) => !gone.has(e.id)).map((e) => out.get(e.id) || e), merged };
}

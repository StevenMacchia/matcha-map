// Is this event a matcha pop-up at all? The published-event rule of 2026-12-10 (docs/VALIDATION.md, "Accounts that are not matcha
// pop-ups"). The validation gate (validate.js, validated.js) asks whether a source prints the date; this asks whether the thing dated is
// matcha. On 2026-12-06 city pages carried Downtown Dallas, Inc.'s weekly round-up, a women's community's Dolly Parton party, a leather
// workshop, a run club and a sneaker drop: Graph posts of accounts the brand-socials lane had added to data/sources.json as kind "venue"
// ("only its matcha events are kept", a filter that existed for the finders and never for Graph posts), each written because
// keepEvent() takes any data/sources.json id as the signal itself. Owner: "always be looking for more pop ups", so the rule reads wide
// (the post, the account's name, its bio, a hand allow list) and drops only when every one of them is silent.
//
// The rule, applied in write.js keepEvent() to Graph-sourced and finder-sourced events only (hashtag finds, mentions, hand entries and
// series rows have rules of their own):
//   - a Graph-sourced event (via graph, graph-ocr) needs a matcha word in the post text (the caption as read, stamped `signal: "text"`
//     at candidate time by textSignal(); else the kept text: title, description, source_text, menu; in text only the strong words,
//     STRONG_WORD and the drink names, since 2026-12-12), or in the account's name (brand, handle, the source
//     record's brand and id; "MATCH | A" counts, the letters squashed) or its bio (data/watchlist.json `bio`, data/sources.json `about`),
//     or the account is in data/popup-allow.json;
//   - a finder-sourced event (a via in validated.js FINDER, or a pseudo-source id such as eventbrite:, allevents:, mato:) needs the same
//     matcha word in its title or description (or the account's name or bio when the finder read a data/sources.json account's own
//     calendar: Mira Matcha's "Craftmas Wonderland" is a matcha brand at a market) AND a venue or a street address; a finder's organizer
//     name alone ("Dasher & Crank / Matcha Café" hosting a storytelling night) is not the signal; the place is waived when the finder read a
//     data/sources.json matcha brand's own calendar (whisk'd on ma.to), since the map lists a city-only event as "without a place yet";
//   - a row whose brand is the finder placeholder ("Matcha event", ingest/lib/sites/common.js pseudoSource) with no venue and no address is
//     never published, whatever its via.
// No fs at import time: the data files are read once, lazily, from the working directory, like write.js dropped(); tests pass `data`.
import fs from "node:fs";
import { hasSignal } from "./quality.js";
import { FINDER, CAPTION, IMAGE } from "./validated.js";
import { SITE_ORDER } from "./sites/common.js";

// The matcha words (owner's list, 2026-12-10): matcha, 抹茶, whisk, tea, cha; plus the matcha kinds the finders already use and the drink
// names of data/drinks.json (quality.js hasSignal). "tea" and "cha" as words only ("Prosperitea" is a brand name: see squash below).
export const MATCHA_WORD = /matcha|抹茶|hojicha|genmaicha|usucha|koicha|\bwhisk|\btea\b|\bcha\b/i;
export const hasMatchaWord = (...parts) => { const t = parts.filter(Boolean).join(" | "); return MATCHA_WORD.test(t) || hasSignal(t); };
// The strong words, for a post's or a listing's text (2026-12-12): matcha and its kinds, and the drink names. "tea", "cha" and "whisk"
// alone count only in an account's name or bio: Downtown Dallas, Inc.'s round-up kept five hotel rows on "Holiday Tea at The French
// Room", and a coffee shop's "International Tea Day" three.
export const STRONG_WORD = /matcha|抹茶|hojicha|genmaicha|usucha|koicha/i;
export const hasStrongWord = (...parts) => { const t = parts.filter(Boolean).join(" | "); return STRONG_WORD.test(t) || hasSignal(t); };
// textSignal(candidate, caption, {single}) -> "text" | null, the candidate-time stamp (pipeline.js): a strong word in the candidate's own
// text (its title, description, source_text window, menu), or in the whole caption when the caption made one candidate. A multi-stop
// caption (a round-up) stamps only the stop whose own window prints it.
export function textSignal(c, caption = [], { single = true } = {}) {
  if (hasStrongWord(c.title, c.description, c.source_text, ...(c.menu || []))) return "text";
  return single && hasStrongWord(...caption) ? "text" : null;
}
// A name with its letters run together: "MATCH | A" -> "matcha", "Prosperi-tea" -> "prosperitea". In the squashed form only "matcha" and
// its kinds anywhere, or "tea" / "cha" ending the name (a tea pun: Prosperitea), since "tea" inside a name would hit "steak".
const SQUASHED = /matcha|hojicha|genmaicha|usucha|koicha|(?:tea|cha)$/i;
export const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿]+/g, "");
export const nameHasMatcha = (...names) => names.filter(Boolean).some((n) => MATCHA_WORD.test(String(n)) || SQUASHED.test(squash(n)));

export const PLACEHOLDER_BRAND = /^(?:matcha (?:event|pop[\s-]?up))?$/i; // "", "Matcha event", "Matcha pop-up": common.js pseudoSource's fallbacks
export const hasPlace = (e) => !!(String(e.venue || "").trim() || String(e.address || "").trim());
export const isGraphSourced = (e) => CAPTION.has(e.via) || IMAGE.has(e.via);
// A pseudo-source id of a finder (<site>:<slug>, ingest/lib/sites/common.js): the event sites and calendars of SITE_ORDER, not the
// social and press readers (review:, tiktok:, instagram:, bluesky:, mastodon:, reddit:, gnews:, yelpevents: keep their own rules).
const FINDER_PREFIX = new Set([...FINDER, ...SITE_ORDER.filter((p) => !["review", "tiktok", "instagram", "bluesky", "mastodon", "reddit", "gnews", "yelpevents"].includes(p))]);
export const isPseudoId = (id) => { const s = String(id || ""); return s.includes(":") && FINDER_PREFIX.has(s.split(":")[0]); };
export const isFinderSourced = (e) => FINDER.has(e.via) || isPseudoId(e.source_id);

// ---- the account behind an event: name, bio, allow-list entry -----------------------------------------------------------------
const low = (s) => String(s || "").toLowerCase().replace(/^@/, "");
let DATA = null;
export function loadSignalData({ sources = "data/sources.json", watchlist = "data/watchlist.json", allow = "data/popup-allow.json" } = {}) {
  const read = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
  const s = read(sources), w = read(watchlist), a = read(allow);
  return buildSignalData({ sources: Array.isArray(s) ? s : s?.sources || [], watchlist: Array.isArray(w) ? w : w?.accounts || [], allow: a?.accounts || a || {} });
}
// {sources: [{id, brand, instagram, about}], watchlist: [{handle, name, bio}], allow: {<id or handle>: {...}}} -> lookups by id and handle.
export function buildSignalData({ sources = [], watchlist = [], allow = {} } = {}) {
  const byId = new Map(), byHandle = new Map();
  for (const s of sources) if (s && s.id) { byId.set(String(s.id), s); if (s.instagram) byHandle.set(low(s.instagram), s); }
  const wl = new Map(watchlist.filter((a) => a && a.handle).map((a) => [low(a.handle), a]));
  const allowed = new Set(Object.keys(allow || {}).map(low));
  return { byId, byHandle, wl, allowed };
}
export const signalData = () => DATA || (DATA = loadSignalData());
export const resetSignalData = () => { DATA = null; };

// The account's handle, name parts and bio parts for an event. A pseudo source (eventbrite:, allevents:, mato: ...) has no account: its
// "brand" is the listing's organizer name and does not count.
export function accountOf(e, data = signalData()) {
  const pseudo = isPseudoId(e.source_id);
  const src = pseudo ? null : data.byId.get(String(e.source_id || "")) || null;
  const handle = low(src?.instagram || (pseudo ? "" : e.handle));
  const wl = handle ? data.wl.get(handle) : null;
  const names = pseudo ? [] : [e.brand, e.handle, src?.brand, src?.id, src?.instagram, wl?.name, e.source_id].filter(Boolean);
  const bios = pseudo ? [] : [wl?.bio, src?.about].filter(Boolean);
  const allowed = !pseudo && (data.allowed.has(low(e.source_id)) || (handle && data.allowed.has(handle)) || (src?.instagram && data.allowed.has(low(src.instagram))));
  return { pseudo, handle, names, bios, allowed: !!allowed };
}

export const REASONS = {
  noPlace: "a finder row with no venue and no street address",
  placeholder: "a placeholder brand (\"Matcha event\") with no venue and no address",
  noWord: "no matcha word in the post or listing text (tea, cha or whisk alone count only in the account's name or bio), the account's name or its bio, and the account is not on data/popup-allow.json",
};

// popupSignal(e, data) -> {ok: true, by: "other" | "text" | "stamp" | "name" | "bio" | "allow"} | {ok: false, reason}.
export function popupSignal(e, data = signalData()) {
  if (!e || typeof e !== "object") return { ok: false, reason: REASONS.noWord };
  const graph = isGraphSourced(e), finder = isFinderSourced(e);
  // The placeholder is a finder artifact (common.js pseudoSource): a finder row with it, or any row whose brand literally says "Matcha event".
  const brand = String(e.brand || "").trim();
  if (PLACEHOLDER_BRAND.test(brand) && !hasPlace(e) && (finder || /matcha/i.test(brand))) return { ok: false, reason: REASONS.placeholder };
  if (!graph && !finder) return { ok: true, by: "other" };
  const acc = accountOf(e, data);
  const account = nameHasMatcha(...acc.names) ? "name" : hasMatchaWord(...acc.bios) ? "bio" : acc.allowed ? "allow" : null;
  // A finder row with no venue and no street: dropped, unless the finder read a data/sources.json matcha brand's own calendar (whisk'd's
  // "Holiday Studio Popup" on ma.to, enso matcha's site): the brand is real and the place is the only gap, which the map already shows as
  // "without a place yet" (command center, 2026-12-01). A listing site's organizer gets no such waiver.
  if (finder && !graph && !hasPlace(e)) return account && !acc.pseudo ? { ok: true, by: account } : { ok: false, reason: REASONS.noPlace };
  if (e.signal === "text") return { ok: true, by: "stamp" };
  const text = graph ? [e.title, e.description, e.source_text, ...(e.menu || [])] : [e.title, e.description, ...(e.menu || [])];
  if (hasStrongWord(...text)) return { ok: true, by: "text" };
  if (account) return { ok: true, by: account };
  return { ok: false, reason: REASONS.noWord };
}
export const isPopup = (e, data) => popupSignal(e, data).ok;

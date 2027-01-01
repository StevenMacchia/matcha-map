// Quality rules for noisy event-site and web finds: a listing whose title is a hotel or a generic place is not a matcha pop-up
// unless the title itself names matcha as the point. Rules are data (NOISE below, one entry per pattern) plus one check
// (matchaSignal). judge(e) -> {keep, reason, kind}: kind CLASS_KIND ("class") for a ticketed class, workshop, tasting, fitness
// session or social event with matcha in it (data/KINDS.md, "The event kind class": on the map once found, on pages its own day; a ticket
// marker; Steven, 2026-12-02).
import fs from "node:fs";
import { hasMatcha } from "../adapters/mato.js";

// The event kind of a class, workshop, tasting, fitness session or social event (data/KINDS.md). One value, everywhere: classday.js.
import { CLASS_KIND } from "./classday.js";
export { CLASS_KIND };

// Matcha as an object (a bowl, a whisk) is not matcha as the point of the event: "Matcha Bowl Pottery Class" is a pottery class.
export const MATCHA_OBJECT = /\bmatcha[\s-]+(?:bowls?|whisks?|chawan|tea ?sets?|sets?|cups?|mugs?|scoops?|ceramics?)\b|\bcomment\s+["“']?matcha["”']?/gi;
export const matchaSignal = (...parts) => hasMatcha(parts.filter(Boolean).join(" | ").replace(MATCHA_OBJECT, " "));

// One entry per kind of noise. `on` lists the fields the pattern is tried on; `cls`: a hit with matcha in it is kept as a class
// (CLASS_KIND) instead of refused when the title is the hit (a craft class, a fitness session or a social event where matcha is
// served; Steven, 2026-12-02); without matcha, or with the hit only in the venue or brand, it is refused as before. `titleOnly`: when the title itself is the hit (the listing is a hotel),
// only a title naming matcha saves it (a hotel page that mentions its lobby matcha bar is still a hotel page); otherwise running text
// naming matcha as the point (POINT) saves it too ("Kettl pop-up" at the Ace Hotel, described as a matcha pop-up).
export const NOISE = [
  { id: "hotel", why: "a hotel listing", titleOnly: true, on: ["title", "venue", "brand"], re: /\b(?:hilton|marriott|hyatt|sheraton|westin|doubletree|embassy suites|hampton inn|holiday inn|courtyard by|residence inn|four points|best western|ritz[- ]carlton|kimpton|aloft|tempo by|motel|inn (?:&|and) suites|hotel)\b/i },
  { id: "craft", why: "a craft class", cls: true, on: ["title", "venue", "brand"], re: /\b(?:pottery|ceramics?|glaze|wheel[\s-]throwing|handbuilding|sip (?:and|&|n) paint|paint(?:ing)? (?:night|party|class)|candle[\s-]making|terrarium|crochet|knit(?:ting)?|embroidery|jewelry[\s-]making|flower arranging|floral (?:class|workshop))\b/i },
  { id: "fitness", why: "a fitness or wellness session", cls: true, on: ["title"], re: /\b(?:yoga|pilates|sound bath|run club|running club|barre|spin class|hiit|bootcamp|meditation)\b/i },
  { id: "generic", why: "a generic place or listing name", titleOnly: true, on: ["title"], re: /^(?:downtown|online|virtual|tba|tbd|various locations?|private (?:event|location)|event space|community (?:center|room)|ballroom|conference room|banquet hall|[\w' ]+ (?:mall|plaza|center|centre))$/i },
  { id: "purpose", why: "a charity or social title with no matcha in it", cls: true, on: ["title"], re: /\bwith a purpose\b|\bfundraiser\b|\bgala\b|\bnetworking\b|\bmixer\b|\bspeed dating\b|\btrivia\b/i },
];

// Matcha named as the point of the event in running text ("a matcha pop-up", "serving matcha lattes").
export const POINT = /\bmatcha[\s-]+(?:pop[\s-]?ups?|bar|cart|tasting|menu|drinks?|lattes?|stand|booth|party|social|ceremony|takeover|caf[eé]|truck|flight|service)\b|\b(?:serving|pouring|whisking)\s+(?:up\s+)?(?:\w+\s+)?matcha\b/i;

export const CLASS = /\b(?:class(?:es)?|workshop|tasting|ceremony|101|course|lesson|masterclass)\b/i;

// A brunch, bar-night or trivia listing from an event site that only borrows matcha for its title ("Matcha & Mimosa Sundays" is a brunch).
export const BRUNCH = /\b(?:brunch|omelet+es?|pancakes?|mimosas?|bottomless|burgers?|happy hour|trivia|bingo|drag)\b/i;
export const PSEUDO_ID = /^(?:eventbrite|allevents|meetup|mato):/;
// Two different brunch words ("brunch ... mimosas"), or one that no matcha meetup would use. A lone "brunch or coffee" is a meetup, not a brunch.
const HARD = /\b(?:trivia|bingo|drag|happy hour|bottomless|burgers?|omelet+es?)\b/i;
export function brunchy(d) {
  const t = String(d || "");
  const hits = new Set((t.match(new RegExp(BRUNCH.source, "gi")) || []).map((s) => s.toLowerCase().replace(/s$/, "")));
  return hits.size >= 2 || HARD.test(t);
}
const MATCHA_BRAND = /matcha|\btea\b|\bcha\b|cha$/i;

// e: {title, venue, brand, description, menu} -> {keep:true, kind} | {keep:false, reason}. kind: CLASS_KIND or null.
export function judge(e) {
  const title = String(e.title || ""), f = { title, venue: String(e.venue || ""), brand: String(e.brand || "") };
  if (PSEUDO_ID.test(String(e.source_id || "")) && !MATCHA_BRAND.test(f.brand) && brunchy(e.description) && !matchaSignal(e.description, e.venue, (e.menu || []).join(" "))) return { keep: false, reason: "brunch", why: "a brunch or bar listing with matcha only in the title" };
  const anyMatcha = matchaSignal(title, e.description, e.venue, e.brand, (e.menu || []).join(" "));
  const hit = NOISE.find((n) => n.on.some((k) => n.re.test(f[k])));
  if (hit && !matchaSignal(title, f.brand) && ((hit.titleOnly && hit.re.test(title)) || !POINT.test(String(e.description || "").replace(MATCHA_OBJECT, " ")))) {
    if (hit.cls && hit.re.test(title) && anyMatcha) return { keep: true, kind: CLASS_KIND, reason: hit.id };
    return { keep: false, reason: hit.id, why: hit.why };
  }
  if (!anyMatcha) return { keep: false, reason: "no-matcha", why: "matcha only as an object or not at all" };
  return { keep: true, kind: CLASS.test(title) ? CLASS_KIND : null };
}

// A matcha signal in running text: matcha, hojicha, usucha, koicha, ceremonial grade, or a drink named in data/drinks.json (aliases).
let ALIAS = null;
export function drinkAliases() {
  if (!ALIAS) {
    try { const d = JSON.parse(fs.readFileSync(new URL("../../data/drinks.json", import.meta.url), "utf8")); ALIAS = (d.drinks || []).flatMap((x) => [x.name, ...(x.aliases || [])]).map((s) => String(s).toLowerCase()).filter((s) => s.length > 5); }
    catch { ALIAS = []; }
  }
  return ALIAS;
}
export function hasSignal(...parts) {
  const t = parts.filter(Boolean).join(" | ");
  if (hasMatcha(t)) return true;
  const low = t.toLowerCase();
  return drinkAliases().some((a) => low.includes(a));
}
// Words of a brunch, bar-night or fitness listing (the audit prints these; the brunch rule in judge() uses BRUNCH).
export const OFFTOPIC = /\b(?:brunch|omelet+es?|pancakes?|mimosas?|burgers?|bottomless|trivia|bingo|drag|yoga|pilates|run club|happy hour)\b/i;

// ---- not a pop-up: classes, fitness sessions, social events (accuracy-audit cause 14, 2026-12-01; kept as kind "class" since 2026-12-02) --
// The audit's reading of "pop-up": a matcha seller serving whoever walks up (a stall, a market or fair with a matcha vendor, a cafe
// pop-up, a festival). A ticketed class or workshop (matcha making, tastings and tea ceremonies included), a fitness class with matcha
// after it, and a brunch, game night, speed dating, worship night or networking meetup where matcha is one of the drinks are not; 83 of
// 148 finder rows were these (Eventbrite 46 of 59, ma.to 17 of 42, Allevents 11, Meetup 2 of 2). Steven, 2026-12-02: "they can be
// temporary counts because some pop-ups are in class, but it should have a different icon like a ticket and only appear when the class
// date is". So a listing these words name is published as kind CLASS_KIND (validated like any other event) and shown only on its own
// day (ingest/lib/classday.js); the ones in PRIVATE (not open to the public) are still held. ONE list: remove an entry and that kind of
// listing is a pop-up again.
// Each entry: [word, pattern, fitness, titleOnly]. A fitness session stays one even with a vendor market added ("The Pilates Social: ... gifting and a
// vendor market"); a class or social event that names a matcha vendor serving the public is a pop-up after all.
export const NOT_POPUP_WORDS = [
  ["class", /\bclass(?:es)?\b|\bmasterclass\b/i],
  ["workshop", /\bworkshops?\b/i],
  ["101", /\b101\b/],
  ["lesson or course", /\blessons?\b|\bcourses?\b|\blearn to\b/i],
  ["making or crafting", /\bmatcha\s*(?:&|and|\+)\s*make\b|\bmaking+\b|\bcrafting\b/i, false, true], // title only: a demo "making" matcha is a pop-up
  ["tasting", /\btastings?\b/i],
  ["tea ceremony", /\b(?:tea\s+)?ceremony\b/i],
  ["pilates", /\bpilates\b|\byogalates\b/i, true],
  ["yoga", /\byoga\b/i, true],
  ["sculpt or barre", /\bsculpt\w*|\bbarre\b/i, true],
  ["mat class", /\bmats?\b|\bon the mat\b/i, true],
  ["movement class", /\bmovement\b|\bmove class\b/i, true],
  ["run club", /\brun(?:ning)? club\b|\b\d+[\s-]?(?:mile|k)\s+run\b|\bwalk group\b/i, true],
  ["brunch", /\bbrunch\b/i],
  ["mahjong", /\bmah[\s-]?jong+\b/i],
  ["speed dating", /\bspeed[\s-]dating\b/i],
  ["networking", /\bnetworking\b|\bfounders?\b.*\binvestors?\b|\bmingle\b/i],
  ["worship", /\bworship\b/i],
  ["students only", /\bstudents?[\s-]only\b|\bstudy hall\b/i],
  ["invitation only", /\binvit(?:e|ation)[\s-]only\b|\bby invitation\b/i],
];
// Words of an event nobody on the map can go to: held for a person, never published as a class.
export const PRIVATE = new Set(["students only", "invitation only"]);
// A matcha vendor serving the public is named: a market, fair, bazaar, festival vendor line, a stall or booth, a pop-up shop of makers.
export const PUBLIC_VENDOR = /\bvendors?\b|\bmarket(?:place)?\b|\bfair\b|\bbazaar\b|\bstalls?\b|\bbooths?\b|\bfest(?:ival)?\b|\bpop[\s-]?up shop\b|\bmakers\b/i;
// e -> the NOT_POPUP_WORDS word its title (or description) says, or null when it is a pop-up or names a vendor serving the public.
export function notPopup(e) {
  const title = String(e.title || ""), text = `${title} | ${e.description || ""}`;
  const hit = NOT_POPUP_WORDS.find(([, re]) => re.test(title)) || NOT_POPUP_WORDS.find(([, re, , titleOnly]) => !titleOnly && re.test(String(e.description || "")) && !POINT.test(text));
  if (!hit) return null;
  if (!hit[2] && PUBLIC_VENDOR.test(text) && matchaSignal(text)) return null;
  return hit[0];
}

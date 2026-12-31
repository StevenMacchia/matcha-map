// Hashtag harvest: public Instagram posts under matcha pop-up hashtags become events, and every brand they name joins the watch list.
// Official Graph API only (ig_hashtag_search, recent_media, top_media); never a page of instagram.com.
//
// The API returns no username for hashtag media, so a post's brand comes from its caption: an @mention, a brand-looking
// hashtag, a bare handle (Meta strips the "@" from captions on these edges) or a name before "pop-up". A post with none of
// those makes no event. A brand becomes a watch-list candidate (found_via "hashtag", found_from the permalink) only when it is a real
// handle: an @mention, a bare handle (the @ Meta strips), or a brand-looking hashtag; never a place, a common word, a flavour or a
// cafe/coffee/matcha compound with no brand in it (junkReason). Since 2026-11-29 a name run together and a weak hashtag only name the
// brand on the event: 85 such accounts in one hour had been mostly "Invalid user id" or no matcha at all.
// A post is kept as an event only when its caption yields a dated pop-up on or after today in a US place (an address, "City, ST",
// a city, a place hashtag such as #austinmatcha or #madisonwi, or the account's own home city). Each kept post is one RawItem under
// the pseudo-source `hashtag:<brand slug>` (matcha-only, replaced when a real read of the same brand finds the same day, decays
// like the others). The slug, not the tag, is in the id so two brands under one tag never share an event id.
//
// Cost: ids are cached in data/hashtags.json, so a tag is 1 call per page of recent_media (up to 3) plus 1 for top_media once
// a day. A fixed or yield tag is re-read at most every HARVEST_GAP_HOURS (recent_media only reaches back 24 hours), a rotation tag once a week.
// Every ig_hashtag_search counts toward the 30-per-7-days budget, a miss included, until a live run shows otherwise (the week block below).
import fs from "node:fs";
import path from "node:path";
import { shortcodeOf, hashtagId, hashtagEdge, creds, Stop } from "../adapters/instagram-graph.js";
import { hasMatcha } from "../adapters/mato.js";
import { processItems } from "./pipeline.js";
import { hasPopupIntent, hasEventIntent } from "./write.js";
import { parseAddress, refDate } from "./extract.js";
import { STATES } from "./tz.js";
import { TEXT_CITY_STATE } from "./sites/common.js";
import { loadCities, findCity, EXTRA_CITIES, loadTowns, townByName } from "./cities.js";
import { prettyHandle } from "./names.js";
import { slug, loadHosts, popupFind, brandsNamed } from "./watchlist.js";
import { warn, info } from "./log.js";
import { createPostOcr, hashtagOcrReason } from "./ocr.js";
import { openSample, addCounts } from "./ocr-sample.js";

export const FILE = "data/hashtags.json";
const HOUR = 3600000, DAY = 86400000, WEEK = 7 * DAY;
export const HARVEST_GAP_HOURS = 6;
export const MAX_PAGES = 3;
// The hashtag step may spend at most this many calls of a watch run; the rest of the run's budget goes to account reads.
export const RUN_CALLS = 90;
// 30 unique hashtags a rolling 7 days (Meta counts every ig_hashtag_search, a miss too), spent like this since 2026-11-29 (watch2 lane, rung 4):
//  1. the general tags that have kept events (GENERAL; RETIRED_GENERAL names the ones that gave 0 events in 6 weekly reads and are never read again)
//     and the Triangle set, every week, re-read every HARVEST_GAP_HOURS;
//  2. up to TOP_CITIES city tags by yield (kept events per read, read at least once), re-read every HARVEST_GAP_HOURS;
//  3. the rest of the 30 by a state-by-state rotation over the target cities (the 15 largest of every state, data/cities.json): a metro tag per
//     large metro (<city>matcha and the nickname forms: dmvmatcha, bayareamatcha, phillymatcha, ...) and a state tag (<statename>matcha) for every
//     state. States with no coverage go first (data/coverage-board.json, tools/coverage-board.js; no board: by population), and a state with no
//     coverage reads its state tag first; a covered state reads its biggest holes first and its state tag last. One tag per state per visit, the
//     state longest since its last rotation read first, so every state is reached within a few weeks. A rotation tag is read at most once a week
//     (ROTATION_GAP_HOURS) and parked for PARK_WEEKS weeks after PARK_AFTER zero-yield reads in a row.
// The accounting is a rolling window, not a Monday list: a tag read in the last 7 days (stats.last_run, and the rate counter's own record) holds a
// slot whether or not it is read again, and the rotation fills only the slots left. So the list never names more than 30 unique tags in any
// 7-day window, however the hourly runs fall. The old cfg.cities walk (biggest city first) and cfg.week / cfg.cursor are no longer read.
export const WEEK_SLOTS = 30;
export const TOP_CITIES = 6;
export const MIN_YIELD_KEPT = 2; // a tag holds a yield slot only with this many kept events in all: one event in six reads is the rotation's job
export const PARK_AFTER = 2;
export const PARK_WEEKS = 8;
export const ROTATION_GAP_HOURS = 7 * 24;
export const GENERAL = ["matchapopup", "matchaevent", "matchabar", "matchafest", "matchamarket"];
export const RETIRED_GENERAL = new Set(["matchacart", "popupmatcha", "matchapopups"]); // 6 weekly reads each, 0 kept events (595 posts between them)
export const TRIANGLE = ["raleighmatcha", "matcharaleigh", "durhammatcha", "matchadurham", "raleighpopup", "durhampopup", "trianglematcha", "ncmatcha"];
// Tags Instagram does not have: ig_hashtag_search answered HTTP 400 "The requested resource does not exist" for these on every hourly run up to
// 2026-12-01 (3 calls an hour, about 72 a day; the error came before the tag was stamped, so it was due again each hour). They join cfg.missing
// whatever data/hashtags.json says (a state file merges may take another copy of), and the harvest now marks such a 400 missing itself.
export const DEAD_TAGS = new Set(["carymatcha", "chapelhillmatcha", "nebraskamatcha"]);
export const isDeadTagError = (e) => !!e?.api && /HTTP 400/.test(String(e.message)) && /requested resource does not exist/i.test(String(e.message));
// The general set: the config's list less the retired tags, else GENERAL. data/hashtags.json is a state file merges take main's copy of, so the trim lives here.
export const generalTags = (cfg) => (cfg.general || GENERAL).filter((t) => !RETIRED_GENERAL.has(t));
// A missing tag is never read, so it holds no slot of the 30.
export const everyWeek = (cfg) => { const miss = new Set([...(cfg.missing || []), ...DEAD_TAGS]); return [...new Set([...generalTags(cfg), ...(cfg.triangle || TRIANGLE)])].filter((t) => !miss.has(t)); };
const weekId = (now) => Math.floor((new Date(now).getTime() - Date.UTC(2026, 10, 16)) / WEEK);
const readWithin = (cfg, tag, now, ms) => { const l = cfg.stats?.[tag]?.last_run; return !!l && new Date(now) - Date.parse(l) < ms; };
// How soon a tag may be read again: the fixed and yield tags every HARVEST_GAP_HOURS, a rotation tag once a week.
export const gapHoursFor = (cfg, tag, now = new Date()) => (everyWeek(cfg).includes(tag) || topYield(cfg).includes(tag) ? HARVEST_GAP_HOURS : ROTATION_GAP_HOURS);
// SLOT_SLACK: a tag is due this much before its gap is up. A read is stamped with its run's start, a few seconds after :25 (17:25:02.624Z
// on 2026-12-04), and the next slot's run can start a moment earlier in its minute: at 23:25Z all 13 fixed tags logged "not due yet" and
// waited an hour. Hourly runs are 60 minutes apart, so 10 minutes only moves the edge, never adds a read.
export const SLOT_SLACK_MS = 10 * 60000;
export const tagDue = (cfg, tag, now = new Date()) => !readWithin(cfg, tag, now, gapHoursFor(cfg, tag, now) * HOUR - SLOT_SLACK_MS);
// Slot protection (2026-12-05): on 2026-12-04 at 23:25Z the fast lane (117 due accounts) took the run's whole allowance and the 6-hour slot
// read no tag (the Triangle tags went unread from 17:25Z). The fixed tags (general and Triangle) that are due now get their calls reserved
// before the fast lane (ingest/watch.js). A tag's reserved cost is its first read: the tag search when the id is not cached, plus the first
// page of recent_media. Further pages and top_media are extras the harvest takes only while every later due fixed tag still has its first read.
export const slotCost = (cfg, tag) => (cfg.ids?.[tag] ? 0 : 1) + 1;
// tags: planTags(cfg, rate, now). -> {due: due tags in plan order, fixed: the due fixed ones, calls: what the fixed ones' first reads cost}
export function slotReserve(cfg, tags, now = new Date()) {
  const fixedSet = new Set(everyWeek(cfg));
  const due = tags.filter((t) => tagDue(cfg, t, now));
  const fixed = due.filter((t) => fixedSet.has(t));
  return { due, fixed, calls: fixed.reduce((s, t) => s + slotCost(cfg, t), 0) };
}

// Yield of a tag per read: events kept per read (accounts added no longer count: #matchabar gave 156 accounts and 3 events). A tag never read yields 0.
export const yieldOf = (cfg, tag) => { const s = cfg.stats?.[tag]; return s && s.runs ? (s.kept || 0) / s.runs : 0; };
// The city tags kept because they yield: read at least once, kept events, best first, at most TOP_CITIES; never a fixed, missing or parked tag.
export function topYield(cfg, now = new Date()) {
  const fixed = new Set(everyWeek(cfg)), missing = new Set(cfg.missing || []);
  return Object.keys(cfg.stats || {}).filter((t) => !fixed.has(t) && !missing.has(t) && !isParked(cfg, t, now) && (cfg.stats[t].kept || 0) >= MIN_YIELD_KEPT && cfg.stats[t].runs > 0)
    .sort((a, b) => yieldOf(cfg, b) - yieldOf(cfg, a) || a.localeCompare(b)).slice(0, TOP_CITIES);
}
export const isParked = (cfg, tag, now = new Date()) => (cfg.stats?.[tag]?.parked_until ?? -1) > weekId(now);

// ---- the rotation pool ---------------------------------------------------------------------------
const STATE_TAG_NAMES = { AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado", CT: "connecticut", DE: "delaware", DC: "dc", FL: "florida", GA: "georgia", HI: "hawaii", ID: "idaho", IL: "illinois", IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky", LA: "louisiana", ME: "maine", MD: "maryland", MA: "massachusetts", MI: "michigan", MN: "minnesota", MS: "mississippi", MO: "missouri", MT: "montana", NE: "nebraska", NV: "nevada", NH: "newhampshire", NJ: "newjersey", NM: "newmexico", NY: "newyork", NC: "northcarolina", ND: "northdakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania", RI: "rhodeisland", SC: "southcarolina", SD: "southdakota", TN: "tennessee", TX: "texas", UT: "utah", VT: "vermont", VA: "virginia", WA: "washington", WV: "westvirginia", WI: "wisconsin", WY: "wyoming" };
export const stateTag = (st) => (STATE_TAG_NAMES[st] ? `${STATE_TAG_NAMES[st]}matcha` : null);
// Nickname tags per metro, the forms people actually tag with (the Graph counts a miss, so only well-known ones).
const METRO_NICKS = { "New York": ["nycmatcha"], "Los Angeles": ["lamatcha"], "San Francisco": ["sfmatcha", "bayareamatcha"], Atlanta: ["atlmatcha"], Houston: ["htxmatcha"], Dallas: ["dfwmatcha"], Washington: ["dmvmatcha"], Portland: ["pdxmatcha"], "St. Louis": ["stlmatcha"], "Kansas City": ["kcmatcha"], "New Orleans": ["nolamatcha"], Philadelphia: ["phillymatcha"], "Las Vegas": ["vegasmatcha"], Chicago: ["chimatcha"], Sacramento: ["sacmatcha"], Cincinnati: ["cincymatcha"], Indianapolis: ["indymatcha"], "Oklahoma City": ["okcmatcha"], Albuquerque: ["abqmatcha"], "Salt Lake City": ["slcmatcha"], "San Diego": ["sdmatcha"], Honolulu: ["oahumatcha"] };
export const METRO_RANK_US = 80; // target cities this big get a metro tag of their own
export const RADIUS_TARGET_RANK = 15;
// rotationPool(cities, coverage) -> Map state -> {tags: [tag...] in preference order, need}. coverage: data/coverage-board.json (or null).
// need: 0 no event in the state's target cities, 1 none upcoming, 2 otherwise; ties by population (bigger first).
export function rotationPool(cities = loadCities(), coverage = null) {
  const byCity = new Map((coverage?.cities || []).map((c) => [`${c.name}|${c.state}`, c]));
  const targets = cities.filter((c) => c.rank_in_state <= RADIUS_TARGET_RANK);
  const pool = new Map();
  for (const c of targets) {
    const st = c.state;
    const e = pool.get(st) || pool.set(st, { metros: [], pop: 0, events: 0, upcoming: 0 }).get(st);
    const cov = byCity.get(`${c.name}|${c.state}`);
    e.pop += c.pop; e.events += cov?.events?.all || 0; e.upcoming += cov?.events?.upcoming || 0;
    if (c.rank_us <= METRO_RANK_US) {
      // a city tag that is another state's tag (Washington, DC and Washington state) is left to that state: the nicknames carry the metro
      const own = `${letters(c.name)}matcha`, taken = Object.entries(STATE_TAG_NAMES).some(([s, n]) => s !== st && `${n}matcha` === own);
      for (const t of [...(taken ? [] : [own]), ...(METRO_NICKS[c.name] || [])]) if (!e.metros.some((m) => m.tag === t)) e.metros.push({ tag: t, upcoming: cov?.events?.upcoming || 0, pop: c.pop });
    }
  }
  const out = new Map();
  for (const [st, e] of pool) {
    const need = coverage ? (e.events === 0 ? 0 : e.upcoming === 0 ? 1 : 2) : 2;
    const metros = e.metros.sort((a, b) => a.upcoming - b.upcoming || b.pop - a.pop).map((m) => m.tag); // the biggest holes first
    const s = stateTag(st);
    const tags = [...new Set(need === 0 ? [s, ...metros] : [...metros, s])].filter(Boolean);
    out.set(st, { tags, need, pop: e.pop });
  }
  return out;
}
let coverageCache;
export function loadCoverage(file = "data/coverage-board.json") {
  if (coverageCache !== undefined) return coverageCache;
  try { coverageCache = JSON.parse(fs.readFileSync(file, "utf8")); } catch { coverageCache = null; }
  return coverageCache;
}
export const resetCoverage = () => { coverageCache = undefined; };
// A tag the rotation may still read: not fixed, missing or parked, and not read within the week.
const eligible = (cfg, t, now, skip) => !skip.has(t) && !(cfg.missing || []).includes(t) && !DEAD_TAGS.has(t) && !isParked(cfg, t, now) && !readWithin(cfg, t, now, ROTATION_GAP_HOURS * HOUR);
// The states in visiting order: the longest since any of its rotation tags was read first (never read first), then by need, then by population.
export function stateOrder(pool, cfg, now = new Date()) {
  const last = (e) => Math.max(0, ...e.tags.map((t) => (cfg.stats?.[t]?.last_run ? Date.parse(cfg.stats[t].last_run) : 0)));
  return [...pool.entries()].sort(([, a], [, b]) => last(a) - last(b) || a.need - b.need || b.pop - a.pop).map(([st]) => st);
}
// fillRotation(cfg, n, {now, pool, skip}) -> up to n tags, one per state per round, in visiting order.
export function fillRotation(cfg, n, { now = new Date(), pool = rotationPool(loadCities(), loadCoverage()), skip = new Set() } = {}) {
  const out = [], taken = new Set(skip);
  const order = stateOrder(pool, cfg, now);
  for (let round = 0; out.length < n && round < 4; round++) {
    let any = false;
    for (const st of order) {
      if (out.length >= n) break;
      const t = pool.get(st).tags.find((x) => eligible(cfg, x, now, taken));
      if (t) { out.push(t); taken.add(t); any = true; }
    }
    if (!any) break;
  }
  return out;
}
// The state a rotation tag stands for, or null.
export function stateOfTag(tag, pool = rotationPool(loadCities(), loadCoverage())) {
  for (const [st, e] of pool) if (e.tags.includes(tag)) return st;
  return null;
}

// The tags that may be read now: fixed, yield, then the rotation fills what is left of WEEK_SLOTS once every tag still counted in the rolling 7 days
// (stats.last_run, plus `counted` from the rate counter) has its slot. A recent rotation tag is not listed again (it is not due for a week), but it
// holds its slot, so fixed + yield + fill + recent never passes 30. Old shape (cfg.active with rotation lists): unchanged.
export function weekTags(cfg, now = new Date(), { counted = [], pool } = {}) {
  if (cfg.general || cfg.triangle || !cfg.active) {
    const list = [...everyWeek(cfg), ...topYield(cfg, now)];
    const recent = Object.keys(cfg.stats || {}).filter((t) => readWithin(cfg, t, now, WEEK) && !RETIRED_GENERAL.has(t));
    const held = new Set([...list, ...recent, ...counted]);
    const fill = fillRotation(cfg, Math.max(0, WEEK_SLOTS - held.size), { now, pool, skip: held });
    return [...new Set([...list, ...fill])];
  }
  const rot = cfg.rotation || [];
  if (rot.length < 2) return cfg.active.slice();
  const w = weekId(now), slot = ((w % rot.length) + rot.length) % rot.length;
  if (slot === 0) return cfg.active.slice();
  const incoming = rot[slot].filter((t) => !cfg.active.includes(t));
  const city = new Set(rot[0]);
  const out = cfg.active.slice();
  const order = out.map((t, i) => [t, i]).filter(([t]) => city.has(t)).sort((a, b) => yieldOf(cfg, a[0]) - yieldOf(cfg, b[0]) || b[1] - a[1]);
  incoming.slice(0, order.length).forEach((t, k) => { out[out.indexOf(order[k][0])] = t; });
  return out;
}
// Kept for callers: the list is rolling now, so starting a week only forgets the old fixed week list. Returns the tags for now.
export function startWeek(cfg, now = new Date(), opts = {}) {
  delete cfg.week; delete cfg.cursor;
  return weekTags(cfg, now, opts);
}

// The tags to read now, in priority order, stopping where the 30-per-7-days budget is full (tags already counted still fit). Missing tags are never queried.
export function planTags(cfg, rate, now = new Date(), { pool } = {}) {
  const counted = new Set(rate.hashtagsCounted()), missing = new Set(cfg.missing || []);
  let free = rate.hashtagFree();
  return weekTags(cfg, now, { counted: [...counted], pool }).filter((t) => !missing.has(t)).filter((t) => counted.has(t) || (free > 0 && free--));
}

// A tag is not on Instagram: remember it, never ask again.
export function markMissing(cfg, tag) { if (!cfg.missing.includes(tag)) cfg.missing.push(tag); }

// After a read: count what the tag gave. A tag outside the fixed set with no kept event PARK_AFTER reads in a row is parked for PARK_WEEKS weeks.
export function recordYield(cfg, tag, { kept = 0, accounts = 0 }, now = new Date()) {
  const st = cfg.stats[tag] ||= { runs: 0, posts: 0, kept: 0, accounts: 0, last_run: null, last_top: null };
  st.kept = st.kept || 0; st.accounts = (st.accounts || 0) + accounts;
  if (everyWeek(cfg).includes(tag)) return;
  st.zero = kept > 0 ? 0 : (st.zero || 0) + 1;
  if (st.zero >= PARK_AFTER) { st.parked_until = weekId(now) + PARK_WEEKS; st.zero = 0; st.parked = (st.parked || 0) + 1; }
}

// ---- config ----------------------------------------------------------------------------------
export function loadConfig(file = FILE) {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(file, "utf8")); } catch { warn("data/hashtags.json missing or invalid"); }
  const cfg = { note: "", active: [], rotation: [], ids: {}, stats: {}, missing: [], ...c };
  for (const t of DEAD_TAGS) if (!cfg.missing.includes(t)) cfg.missing.push(t);
  return cfg;
}
export function saveConfig(cfg, file = FILE) { fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n"); }

// ---- brand from a caption --------------------------------------------------------------------
const GENERIC = new Set(["matcha", "matchapopup", "matchapopups", "matchaevent", "matchaevents", "popup", "popups", "popupshop", "food", "foodie", "foodies", "coffee", "cafe", "cafes", "smallbusiness", "smallbiz", "explore", "explorepage", "fyp", "foryou", "foryoupage", "viral", "trending", "reels", "instagood", "love", "tea", "teatime", "barista", "coffeeshop", "matchalatte", "matchalover", "matchalovers", "matchatime", "matchagirl", "matchagirls", "matchaaddict", "matchaobsessed", "matchaholic", "matchagram", "matchalife", "matchaday", "matchaseason", "matchacommunity", "matchadrink", "matchatea", "matchacafe", "matchalatteart", "matchalove", "matchacoffee", "matchaeverything", "matchacart", "matchabar", "matchafest", "matchamarket", "matchatruck", "matchastand", "popupmatcha", "matchapopupshop", "supportsmallbusiness", "shoplocal", "weekend", "sunday", "saturday", "matchamap", "matchamoment", "matchamonday", "matchamania", "matchamadness", "matchavibes", "matchalattes", "icedmatcha", "icedmatchalatte", "matchaaesthetic", "matchareels", "matchamilk", "matchapowder", "matcharecipe", "matcharecipes", "matchadessert", "matchacake", "matchacookies", "matchasweets", "popupevent", "popupevents", "popupmarket", "popupexperience", "coffeepopup", "cafepopup", "coffeecart", "coffeebar", "privateevents", "events", "marketplace", "vendor", "vendors", "localbusiness", "ootd", "grwm", "outfit", "christmas", "christmasmenu", "wintermenu", "holiday", "holidays", "thanksgiving", "halloween", "fall", "winter", "summer", "spring", "vegan", "plantbased", "healthy", "wellness", "aesthetic", "pilates", "hojicha", "chai", "latte", "lattes", "yummy", "delicious", "tasty", "recipe", "recipes", "homemade", "baking", "bakery", "dessert", "desserts", "sweets", "mocktails", "mocktail", "drinks", "pourtoi", "japan", "japanese", "korean", "filipino", "vietnamese", "indonesian", "asian"]);
// Hashtags made of a flavour, a drink or a mood are not a business.
const MENU_WORD = /latte|bread|cake|foam|recipe|menu|season|flavou?r|lover|girl|boy|obsess|addict|mom|dad|vibe|drink|dessert|milk|cream|powder|whisk|aesthetic|ceremonial|cookie|sweet|cold|iced|fizz|hojicha|ube|mango|banana|strawberry|biscoff|caramel|vanilla|sesame|lemon|coconut|pumpkin|boba|affogato|tiramisu|raspberry|berry|fruit|chinese|japanese|korean|thai|mobile|nonalcoholic|pilates|coffeb/;
const STATE_NAMES = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", newhampshire: "NH", newjersey: "NJ", newmexico: "NM", northcarolina: "NC", northdakota: "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", rhodeisland: "RI", southcarolina: "SC", southdakota: "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", westvirginia: "WV", wisconsin: "WI", wyoming: "WY" };
// State abbreviations that are also ordinary tags (#in, #me, #or, #hi, #ok); never read as a place.
const ABBR_SKIP = new Set(["in", "me", "or", "hi", "ok", "oh", "id", "de", "ma", "pa", "co", "al", "ar", "mo", "ms", "mt", "nd", "sd", "la", "wa", "ne", "wv", "ks", "ky"]);
// "co" only at the end: a leading "co" let #comewithme, #combo, #cofounders and #coupleshoot through as brands.
const BRAND_LOOK = /matcha|cafe|tea|bar|co$/;
const NAME_STOP = new Set(["our", "this", "the", "a", "an", "my", "your", "first", "next", "new", "weekend", "matcha", "every", "last", "another", "big", "special", "monthly", "summer", "winter", "spring", "fall", "holiday", "sunday", "saturday", "friday", "monday", "tuesday", "wednesday", "thursday", "join", "visit", "see", "come", "at", "for", "to", "and", "with", "from", "pop", "we", "were", "hey", "hosting"]);

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const letters = (s) => String(s || "").toLowerCase().replace(/[^a-z]/g, "");
const STATE_SET = new Set(STATES);

// ---- place hashtags --------------------------------------------------------------------------
// City nicknames people tag with, each tied to the place it stands for.
const NICK = {
  nyc: ["New York", "NY"], newyork: ["New York", "NY"], newyorkcity: ["New York", "NY"], la: ["Los Angeles", "CA"], losangeles: ["Los Angeles", "CA"], sf: ["San Francisco", "CA"], atl: ["Atlanta", "GA"], htx: ["Houston", "TX"], dtx: ["Dallas", "TX"],
  dfw: ["Dallas", "TX"], dmv: ["Washington DC", "DC"], dc: ["Washington DC", "DC"], bayarea: ["San Francisco", "CA"], oc: ["Santa Ana", "CA"], sd: ["San Diego", "CA"], pdx: ["Portland", "OR"], stl: ["St. Louis", "MO"], kc: ["Kansas City", "MO"],
  nola: ["New Orleans", "LA"], philly: ["Philadelphia", "PA"], vegas: ["Las Vegas", "NV"], oahu: ["Honolulu", "HI"], chi: ["Chicago", "IL"], sac: ["Sacramento", "CA"], cincy: ["Cincinnati", "OH"], indy: ["Indianapolis", "IN"], okc: ["Oklahoma City", "OK"],
  abq: ["Albuquerque", "NM"], slc: ["Salt Lake City", "UT"], nj: ["Newark", "NJ"],
};
// Bare names that are also towns abroad or common words: a bare #paris is not Paris, Texas. With a state or a matcha/food word they count.
const CLASH = new Set(["paris", "london", "glasgow", "melbourne", "rotterdam", "manchester", "bradford", "vancouver", "birmingham", "athens", "florence", "lima", "moscow", "berlin", "dublin", "cairo", "odessa", "victoria", "sydney", "brisbane", "perth", "nelson", "hamilton", "cambridge", "oxford", "newcastle", "windsor", "kingston", "durham", "bristol", "plymouth", "lancaster", "leicester", "cardiff", "barrie", "richmond", "orange", "mobile", "independence", "surprise", "hollywood", "ontario", "lincoln", "columbia", "salem", "jackson", "auburn", "concord", "marion", "vista", "monroe", "clinton", "franklin", "washington", "king", "kent", "provo", "normal", "buffalo", "milton", "santa", "reading", "cary", "rome", "troy", "sandy", "alexandria", "mission", "newport", "bend", "eugene", "sterling", "warren"]);
// The ones that, even with a matcha or food word on them (#vancouvermatcha, #melbournematcha, #mobilematcha), are as likely abroad or not a place.
const HARD = new Set(["paris", "london", "glasgow", "melbourne", "rotterdam", "manchester", "bradford", "vancouver", "birmingham", "athens", "florence", "lima", "moscow", "berlin", "dublin", "cairo", "odessa", "victoria", "sydney", "brisbane", "perth", "hamilton", "cambridge", "oxford", "newcastle", "windsor", "kingston", "bristol", "cardiff", "barrie", "ontario", "mobile", "orange", "surprise", "independence", "king", "normal", "reading", "mission", "sandy", "santa"]);
// Words added around a place in a tag: matcha, popup, food words. Longest first.
const AFFIX = ["thingstodoin", "farmersmarket", "thrifting", "nightlife", "wellness", "events", "event", "metro", "matchapopups", "matchapopup", "popupmatcha", "matchabar", "matchacafe", "matchaevents", "matchaevent", "foodies", "foodie", "popups", "popup", "matcha", "coffee", "cafes", "cafe", "foods", "food", "eats", "eat", "tea", "drinks", "brunch", "market"];

let cityMap = null;
const byName = () => {
  if (cityMap) return cityMap;
  cityMap = new Map();
  for (const c of loadCities()) {
    if (c.pop < 20000) continue;
    const keys = [letters(c.name), letters(c.name.replace(/^St\.?\s/, "Saint ")), letters(c.name.replace(/^Saint\s/, "St "))];
    if (c.state === "DC") keys.push("washingtondc");
    for (const k of keys) if (k && !cityMap.has(k)) cityMap.set(k, c.name);
  }
  for (const c of EXTRA_CITIES) cityMap.set(letters(c.name), c.name);
  for (const t of loadTowns()) if (townByName(t) && !cityMap.has(letters(t.name))) cityMap.set(letters(t.name), t.name); // #encinitas, #santamonica
  return cityMap;
};
const cityHit = (name, st) => { const c = findCity(name, st); return c ? { city: c.state === "DC" ? "Washington DC" : c.name, state: c.state } : null; };
const asCity = (key, st = null, bare = false) => {
  if (!key) return null;
  if (!st && NICK[key]) { const n = NICK[key]; return cityHit(n[0], n[1]) || { city: n[0], state: n[1] }; }
  const name = byName().get(key);
  if (!name || (bare && !st && CLASH.has(key))) return null;
  return cityHit(name, st);
};
const tagCity = (key, bare = true) => {
  if (!key || key.length < 2) return null;
  if (!bare && HARD.has(key)) return null;
  const direct = asCity(key, null, bare);
  if (direct) return direct;
  // madisonwi, austintx: the state appended
  const m = /^(.{3,})([a-z]{2})$/.exec(key);
  if (m && STATE_SET.has(m[2].toUpperCase())) return asCity(m[1], m[2].toUpperCase());
  return null;
};

// A hashtag that names a place -> {city, state, kind:"city"} | {city:"", state, kind:"state"} | null. Cities of 20,000 people or more;
// a name two cities share needs its state (findCity's rule), so #springfield is nothing and #springfieldil is Springfield, IL.
export function placeOfTag(tag) {
  const raw = String(tag).toLowerCase().replace(/^#/, "");
  if (!/^[a-z]+$/.test(raw)) return null;
  const hit = tagCity(raw);
  if (hit) return { ...hit, kind: "city" };
  for (const a of AFFIX) {
    for (const rest of [raw.startsWith(a) ? raw.slice(a.length) : null, raw.endsWith(a) ? raw.slice(0, -a.length) : null]) {
      if (!rest || rest.length < 2) continue;
      const c = tagCity(rest, false);
      if (c) return { ...c, kind: "city" };
      if (STATE_NAMES[rest]) return { city: "", state: STATE_NAMES[rest], kind: "state" };
    }
  }
  // littlerockarkansas: the state's name appended
  for (const [n, st] of Object.entries(STATE_NAMES)) {
    const c = raw.length > n.length + 3 && raw.endsWith(n) ? asCity(raw.slice(0, -n.length), st) : null;
    if (c) return { ...c, kind: "city" };
  }
  if (STATE_NAMES[raw]) return { city: "", state: STATE_NAMES[raw], kind: "state" };
  if (raw.length === 2 && STATE_SET.has(raw.toUpperCase()) && !ABBR_SKIP.has(raw)) return { city: "", state: raw.toUpperCase(), kind: "state" };
  return null;
}

// Is a hashtag a generic or queried term, or a place, not a brand?
export function isGenericTag(tag, queried = []) {
  const t = String(tag).toLowerCase().replace(/^#/, "");
  return GENERIC.has(t) || queried.includes(t) || /^matchapopup/.test(t) || /^popup/.test(t) || !!STATE_NAMES[t] || !!placeOfTag(t);
}

// ---- junk tokens: never a watch-list candidate ---------------------------------------------------
// Words a junk token is made of: generic business, drink, food and filler words, and places (US cities of 20,000+, nicknames, states,
// towns abroad). A token made of nothing else (#phillymatchacart, #veganmatcha, cafepackaging, #nationalmatchaday) names no brand.
const PARTS = new Set(("matcha matchas cafe cafes caffe coffee coffe coffees tea teas chai bar bars shop shops store popup popups pop fest festival " +
  "cart carts truck trucks stand market markets foodie foodies food foods eats eat drinks drink lover lovers daily latte lattes barista baristas " +
  "house studio kitchen bakery bakes packaging design designs catering sticker stickers supply supplies event events collab collabs best the my " +
  "our your new free yes to nice meets through all about vegan organic green cozy cool coolest her his wfh national day days specialty " +
  "authentic need of in and me with come af sippin habits bubble boba milk couple shoot recap combo macaron macarons founders cofounders co " +
  "hustle ceramics health consulting lounge spot spots vibes aesthetic love life lifestyle girl girls blog blogger influencer photo photography " +
  "photographer art artist wedding weddings party parties birthday kids family mom moms local small business biz owned women asian korean " +
  "japanese filipino vietnamese thai chinese mexican christmas holiday holidays winter summer spring fall weekend weekends morning mornings " +
  "sunday saturday friday monday january february march april may june july august september october november december time times " +
  "breakfast brunch dessert desserts sweets sweet treats treat snack snacks bites bite").split(" "));
// Places abroad and nicknames that came through as handles (#bandra, #mandaluyong, #cebucafe), plus fictional ones (#whoville).
const ABROAD = new Set(("paris london whoville bandra mandaluyong cochabamba danang manila mnl cebu cotabato legazpi cdo cagayan davao quezon qc " +
  "makati bgc taguig pasig seoul busan tokyo kyoto osaka uji bangkok bkk mumbai delhi bangalore bengaluru pune hyderabad toronto montreal " +
  "vancouver calgary winnipeg ottawa yqg yyc yvr yyz sydney melbourne perth brisbane adelaide auckland dubai uae qatar doha singapore sg kl " +
  "kualalumpur jakarta bali hanoi saigon hochiminh taipei hongkong hk shanghai beijing mexico mexicali cdmx guadalajara monterrey tijuana " +
  "coacalco philippines ph korea japan vietnam thailand india indonesia malaysia canada australia uk england france italy spain germany " +
  "brazil colombia peru chile bolivia nz newzealand poland europe asia satx atx phx sea bk").split(" "));
const BAD = new Set(["coffe", "comewithme", "whoville", "hustle", "ceramics", "health", "consulting", "market", "recap", "combo", "april", "stickers"]);
let placeParts = null;
const isPlacePart = (w) => {
  if (!placeParts) placeParts = new Set([...byName().keys(), ...Object.keys(NICK), ...CLASH, ...HARD, ...ABROAD, ...Object.keys(STATE_NAMES)]);
  return placeParts.has(w);
};
// Can the letters be cut into PARTS (and places, when withPlaces)? Dynamic programming over the cut points.
function madeOf(s, withPlaces) {
  const ok = [true];
  for (let i = 1; i <= s.length; i++) {
    ok[i] = false;
    for (let j = Math.max(0, i - 24); j < i && !ok[i]; j++) if (ok[j]) { const w = s.slice(j, i); ok[i] = PARTS.has(w) || (withPlaces && isPlacePart(w)); }
  }
  return ok[s.length];
}
// junkReason(token) -> "short" | "place" | "generic" | "common" | null. A handle with dots or underscores is judged on its letters.
export function junkReason(token, queried = []) {
  const t = String(token || "").toLowerCase().replace(/^[@#]/, "");
  const l = t.replace(/[^a-z]/g, "");
  if (l.length < 4) return "short";
  if (BAD.has(l)) return "common";
  if (ABROAD.has(l) || CLASH.has(l) || HARD.has(l) || NICK[l] || STATE_NAMES[l] || placeOfTag(l)) return "place";
  if (GENERIC.has(l) || queried.includes(l) || madeOf(l, false)) return "generic";
  if (madeOf(l, true)) return "place";
  return null;
}

// A brand-looking hashtag: not generic or junk, and either carries a brand word (matcha, cafe, tea, bar, co) or reappears in the caption.
// rejects: the tags turned down, {token, why}, for the funnel's reasons.
function brandTag(caption, queried, rejects = []) {
  for (const m of caption.matchAll(/#([A-Za-z0-9_]{3,40})/g)) {
    const t = m[1].toLowerCase();
    if (isGenericTag(t, queried) || MENU_WORD.test(t)) continue;
    const j = junkReason(t, queried);
    if (j) { rejects.push({ token: t, why: j }); continue; }
    const word = new RegExp(`(?<![#\\w])${t}(?![\\w])`, "i");
    if (word.test(caption) || (BRAND_LOOK.test(t) && !/^matcha/.test(t))) return t;
  }
  return null;
}

// Words after the last one that ends a sentence ("... across America. Every" -> "Every"); stop words at either end go.
function afterSentence(words) {
  const cut = words.map((w, i) => (/[.!?]$/.test(w) ? i : -1)).filter((i) => i >= 0).at(-1);
  const out = cut >= 0 ? words.slice(cut + 1) : words.slice();
  while (out.length && NAME_STOP.has(out.at(-1).toLowerCase())) out.pop();
  return out;
}

// A capitalised name directly before "pop-up", "popup" or "pop up".
function nameBeforePopup(caption) {
  const m = /((?:[A-Z][\w'&.-]*)(?:\s+(?:&\s+)?[A-Z][\w'&.-]*){0,3})\s+[Pp]op[\s-]?[Uu]p/.exec(caption);
  if (!m) return null;
  const words = afterSentence(m[1].split(/\s+/));
  while (words.length && NAME_STOP.has(words[0].toLowerCase())) words.shift();
  while (words.length && NAME_STOP.has(words.at(-1).toLowerCase())) words.pop();
  const name = words.join(" ");
  return name.length >= 3 ? name : null;
}

// ---- bare mentions: Meta strips the "@" from captions on the hashtag edges ---------------------
const BRAND_END = /(?:matcha|cafe|tea|bakery|coffee|bar|shop|studio|kitchen)$/;
const HANDLE_CHARS = /^[a-z_][a-z0-9._]{3,29}$/;
const NOT_BARE = new Set(["matchabar", "matchacafe", "matchatea", "icedtea", "greentea", "bubbletea", "milktea", "teabar", "coffeebar", "juicebar", "sushibar", "saladbar", "snackbar", "dessertbar", "pilatesbar", "coffeeshop", "workshop", "teashop", "barbershop", "bakery", "instagram", "tiktok", "facebook", "sugarcoffee", "matchamatcha"]);
// The shape of a handle: digits, dots or underscores inside it, or a brand word on its end. "co" counts only in a "pop-up at ..." slot.
function handleShape(tok, { allowCo = false } = {}) {
  if (!HANDLE_CHARS.test(tok) || /\.\./.test(tok) || /^www\./.test(tok) || /\.(?:com|net|org|us|io|edu)$/.test(tok)) return false;
  if (NOT_BARE.has(tok) || GENERIC.has(tok)) return false;
  if (/[._]|\d/.test(tok)) return /[a-z]{3}/.test(tok);
  return (tok.length >= 6 && BRAND_END.test(tok)) || (allowCo && /[a-z]{3}co$/.test(tok)) || (allowCo && tok.length >= 7 && /matcha|cafe/.test(tok));
}
const BEFORE = /^\s*[-–—]?\s*(?:pop[\s-]?ups?|x)\b/i;
// "harumatcha.nc is popping up at ...", "@x will be serving ...": the token is the account announcing itself (Triangle fix, 2026-12-12). It ranks
// above a token that is also a hashtag: on 2026-12-08 a #matchapopup post was credited to #RoomMatcha over the handle that was popping up.
export const ANNOUNCE_AFTER = /^\s*(?:is|are|will be|['’]s|['’]ll be)\s+(?:popping|pop(?:ping)?[\s-]?up|back|serving|pulling up|coming|setting up|bringing|slinging|pouring)/i;
// "featuring @x", "come see @x today", "special guest @x": the account named is the pop-up.
export const FEATURE_BEFORE = /(?:\bfeaturing|\bfeat\.?|\bft\.|\bspecial guests?|\bcome (?:see|visit|find|say hi to|support)|\bcatch|\bstop by and see)\s*:?\s*$/i;
// "vendor lineup: @a @b", "this week's vendors: @a @b", "makers include @a": every account named after it, up to a blank line.
export const LINEUP = /\b(?:vendor (?:lineup|line-up|list)|vendors|lineup|line-up|makers|featured vendors?)\b\s*(?::|-|–|—|include|are|for)/gi;
const AFTER = /(?:\b(?:at|from|with|by)|thanks to|thank you)\s+$/i;

// -> {token, why} | null. why: "known" (on the watch list or in sources), "tag" (also a hashtag in this caption), "slot" (in a pop-up slot), "shape" (looks like a handle).
// A junk token (junkReason) is never a bare mention, unless it is already on a list.
function bareMention(text, known, hashtags, rejects = []) {
  const toks = [];
  for (const m of text.matchAll(/(?<![\w.@#/+-])([a-z_][a-z0-9._]{2,29})(?![\w@])/g)) {
    const tok = m[1].replace(/[._]+$/, "");
    if (known.has(tok)) { toks.push({ tok, i: m.index, end: m.index + tok.length }); continue; }
    const j = handleShape(tok, { allowCo: true }) || hashtags.has(tok) ? junkReason(tok) : null;
    if (j) { rejects.push({ token: tok, why: j }); continue; }
    toks.push({ tok, i: m.index, end: m.index + tok.length });
  }
  for (const t of toks) if (known.has(t.tok) && t.tok.length >= 4 && !GENERIC.has(t.tok)) return { token: t.tok, why: "known" };
  for (const t of toks) if (ANNOUNCE_AFTER.test(text.slice(t.end, t.end + 30)) && handleShape(t.tok, { allowCo: true }) && !junkReason(t.tok)) return { token: t.tok, why: "announce" };
  for (const t of toks) if (hashtags.has(t.tok) && t.tok.length >= 4 && !GENERIC.has(t.tok) && !placeOfTag(t.tok)) return { token: t.tok, why: "tag" };
  for (const t of toks) {
    const slot = BEFORE.test(text.slice(t.end, t.end + 14)) || AFTER.test(text.slice(Math.max(0, t.i - 14), t.i));
    if (slot && handleShape(t.tok, { allowCo: true })) return { token: t.tok, why: "slot" };
  }
  for (const t of toks) if (handleShape(t.tok)) return { token: t.tok, why: "shape" };
  return null;
}

// A name before a verb that announces an appearance: "Shizucha Matcha is popping up", "KĒKI is back".
function nameBeforeVerb(caption) {
  const m = /((?:[A-ZĀ-ſ][\w'&.Ā-ſ-]*)(?:\s+(?:&\s+)?[A-Z][\w'&.-]*){0,3})\s+(?:is|are|will be|returns?|just)\s+(?:popping|pop|back|open(?:ing)?|heading|hosting|serving|bringing|joining|coming|here)/.exec(caption);
  if (!m) return null;
  const name = afterSentence(m[1].split(/\s+/)).join(" ");
  return name.length >= 3 && !/^(?:we|they|it|there|this|that|who|what)$/i.test(name) ? name : null;
}
// "Matcha Junkie by Ari", "Yasumino Matcha", "Just Matcha": a capitalised word next to a capitalised Matcha, that is not a flavour or a sentence start.
function nameWithMatcha(caption) {
  for (const m of caption.matchAll(/(?<![\w'])(?:([A-Z][\w'&-]{2,})\s+Matcha|Matcha\s+([A-Z][\w'&-]{2,}))(?![\w])/g)) {
    const w = m[1] || m[2], name = m[1] ? `${w} Matcha` : `Matcha ${w}`;
    if (NAME_STOP.has(w.toLowerCase()) || MENU_WORD.test(w.toLowerCase()) || /^(?:Matcha|Latte|Tea|Powder|Lovers?|Bar|Pop|Popup|Menu|Map|Fest|Day|Time|Monday|Season|Soda|Cream|Drinks?)$/i.test(w) || /^(?:Iced|Hot|Salted|Fresh|Mango|Pandan|Black|Banana|Cold|Strawberry|Ceremonial|Classic|Hojicha|Dirty|Double|Single|Premium|Local|Japanese|Free|Real|Good|Best|Pure|Organic|Sweet|Daily)$/i.test(w)) continue;
    return name;
  }
  return null;
}
// The last resort: a hashtag that is no common word, place or flavour and is not one we search (#hefshaus, #emkari). A guess.
function weakTag(caption, queried) {
  for (const m of caption.matchAll(/#([a-z][a-z0-9_]{5,24})(?![A-Za-z0-9_])/gi)) {
    const t = m[1].toLowerCase();
    if (isGenericTag(t, queried) || MENU_WORD.test(t) || /matcha$|popup|^(?:best|top|my|our|new|how|why|things|small|start|build|entre)/.test(t) || /^[a-z]+(?:ing|ers|ness|life|owned|goals|lover|tips|club|love|time|day)$/.test(t)) continue;
    return t;
  }
  return null;
}

// ---- "X is popping up" handles (Triangle fix 1, 2026-12-12) ----------------------------------------------------------------------------
// The accounts a caption says are popping up: "@x is popping up", "featuring @x", "vendor lineup: @a @b", "come see @x today". On the hashtag
// edges Meta strips the "@", so bare: true also takes a handle-shaped token in the announce or featuring slot. -> [{handle, quote, why}], one per
// handle (why "announce" | "featuring" | "lineup"); quote is the caption line that names it. Never our own account or a too-short token.
const POP_AT = /(?<![\w.@/+-])@([A-Za-z0-9][A-Za-z0-9._]{1,28})/g;
const lineOf = (text, i) => { const a = text.lastIndexOf("\n", i) + 1, b = text.indexOf("\n", i); return text.slice(a, b < 0 ? undefined : b).replace(/\s+/g, " ").trim().slice(0, 200); };
export function popupHandles(caption, { bare = false, own = /^matcha[._]?map/i } = {}) {
  const text = String(caption || "");
  const out = new Map();
  const put = (h0, i, why) => {
    const h = String(h0).replace(/[._]+$/, "").toLowerCase();
    if (h.replace(/[^a-z]/g, "").length < 3 || own.test(h) || out.has(h)) return;
    out.set(h, { handle: h, quote: lineOf(text, i), why });
  };
  const lineups = [...text.matchAll(LINEUP)].map((m) => { const end = text.indexOf("\n\n", m.index); return [m.index, end < 0 ? text.length : end]; });
  for (const m of text.matchAll(POP_AT)) {
    const i = m.index, end = i + m[0].length;
    if (ANNOUNCE_AFTER.test(text.slice(end, end + 30))) put(m[1], i, "announce");
    else if (FEATURE_BEFORE.test(text.slice(Math.max(0, i - 30), i))) put(m[1], i, "featuring");
    else if (lineups.some(([a, b]) => i > a && i < b)) put(m[1], i, "lineup");
  }
  if (bare) {
    const plain = text.replace(/#[A-Za-z0-9_]+/g, (x) => " ".repeat(x.length));
    for (const m of plain.matchAll(/(?<![\w.@#/+-])([a-z_][a-z0-9._]{2,29})(?![\w@])/g)) {
      const tok = m[1].replace(/[._]+$/, ""), i = m.index, end = i + tok.length;
      if (!handleShape(tok, { allowCo: true }) || junkReason(tok)) continue;
      if (ANNOUNCE_AFTER.test(plain.slice(end, end + 30))) put(tok, i, "announce");
      else if (FEATURE_BEFORE.test(plain.slice(Math.max(0, i - 30), i))) put(tok, i, "featuring");
    }
  }
  return [...out.values()];
}

const handleOfName = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 30);

// attribute(caption, {known, queried, names}) -> {handle, brand, how, candidate, rejects} | null.
// known: lowercase handles from the watch list and sources.json. queried: the hashtags we search (never brands).
// how: "known mention" | "mention" | "hashtag" | "bare" | "name" | "weak hashtag". candidate = {handle, guess: false}: the account to put on the
// watch list, or null. Only an @mention, a brand-looking hashtag or a bare handle is a candidate, and never a junk token (junkReason).
// A name written as words or a weak hashtag names the brand on the event and proposes no account (rejects says so: why "name" / "weak hashtag").
// handle is set only for an @mention or a bare token that is already on a list; the others are brands without a confirmed account.
// rejects: [{token, why}] the tokens turned down on the way, for the funnel's reasons.
export function attribute(caption, { known = new Set(), queried = [], names = new Map() } = {}) {
  const text = String(caption || "");
  const rejects = [];
  const mentions = [...text.matchAll(/(?<![\w.@/+-])@([A-Za-z0-9][A-Za-z0-9._]{1,28})/g)].map((m) => m[1].replace(/\.+$/, "")).filter((h) => h.length >= 3 && /[a-z]/i.test(h));
  const onList = mentions.find((h) => known.has(h.toLowerCase()));
  // The account the caption says is popping up wins over the first one named (often the venue: "@bjf this Saturday! @x is popping up").
  const announced = onList ? null : popupHandles(text).find((p) => p.why === "announce")?.handle;
  const handle = onList || (announced && mentions.find((h) => h.toLowerCase() === announced)) || mentions[0];
  if (handle) {
    // An explicit @mention is an account someone typed: only a too-short one is turned down (a host such as @durhamfarmersmarket is real).
    const j = !onList && handle.replace(/[^a-z]/gi, "").length < 4 ? "short" : null;
    if (j) rejects.push({ token: handle.toLowerCase(), why: j });
    return { handle, brand: names.get(handle.toLowerCase()) || prettyHandle(handle), how: onList ? "known mention" : "mention", candidate: j ? null : { handle, guess: false }, rejects };
  }
  // A bare handle the caption says is popping up (Meta strips the "@" on hashtag edges) wins over a brand-looking hashtag.
  const ann = popupHandles(text, { bare: true }).find((p) => p.why === "announce");
  if (ann) return { handle: known.has(ann.handle) ? ann.handle : null, brand: names.get(ann.handle) || prettyHandle(ann.handle), how: "bare", why: "announce", candidate: { handle: ann.handle, guess: false }, rejects };
  const tag = brandTag(text, queried, rejects);
  if (tag) return { handle: null, brand: names.get(tag) || prettyHandle(tag), how: "hashtag", candidate: { handle: tag, guess: false }, rejects };
  const hashtags = new Set([...text.matchAll(/#([A-Za-z0-9_]{3,40})/g)].map((m) => m[1].toLowerCase()));
  const bare = bareMention(text.replace(/#[A-Za-z0-9_]+/g, " "), known, hashtags, rejects);
  if (bare) return { handle: bare.why === "known" ? bare.token : null, brand: names.get(bare.token) || prettyHandle(bare.token), how: "bare", why: bare.why, candidate: { handle: bare.token, guess: false }, rejects };
  const name = nameBeforePopup(text);
  const named = name || nameBeforeVerb(text) || nameWithMatcha(text);
  if (named) { const h = handleOfName(named); if (h.length >= 4) rejects.push({ token: h, why: "name" }); return { handle: null, brand: named, how: "name", candidate: null, rejects }; }
  const weak = weakTag(text, queried);
  if (weak) { rejects.push({ token: weak, why: "weak hashtag" }); return { handle: null, brand: names.get(weak) || prettyHandle(weak), how: "weak hashtag", candidate: null, rejects }; }
  return rejects.length ? { handle: null, brand: null, how: "none", candidate: null, rejects, none: true } : null;
}

// A host's post (a market, park, food hall or district with role "host" on the watch list): the pop-up brand its caption names, never the
// host itself. -> attribute() result | null (no brand named, or only the host). host = {handle, name}.
export function creditFor(text, host, { known = new Set(), names = new Map() } = {}) {
  const h = String(host.handle || "").toLowerCase();
  const esc = h.replace(/[.]/g, "\.");
  const t = String(text || "").replace(new RegExp(`@?${esc}(?![\w.])`, "gi"), " ");
  const a = attribute(t, { known: new Set([...known].filter((x) => x !== h)), names });
  if (!a || a.none || !a.brand) return null;
  const own = [h, letters(host.name)].filter(Boolean);
  const l = letters(a.candidate?.handle || a.handle || a.brand);
  if (own.some((o) => o && (l === o || o.includes(l) || l.includes(o)))) return null;
  return a;
}

// A host account's posts -> {items: [{source, raw, who}], unnamed}: only the posts with a matcha word and pop-up intent (or class words: a
// class is kept as kind "class", data/KINDS.md), each under the pseudo-source of
// the brand the caption names (instagram:<handle>, or the brand's slug when no handle is named) and placed at the host: its city and state, and its
// street address when it is one site (a park, a market, a food hall; a district has none). A matcha post naming no brand is counted, not kept.
// host = the watch-list account {handle, name, city, state, address}.
// Triangle fix 2 (2026-12-12): the post's picture text (raw.ocr_text, read on the host's full read) counts with its caption, and a post or flyer
// that names one or more known matcha brands (brands: watchlist.js matchaBrandIndex) credits each of them, at the host's place, even when it
// never says "matcha" itself (a vendor lineup). The date still comes from the caption or the flyer (pipeline.js; validate.js marks a flyer's
// day "ocr" only when the picture printed it), so a flyer with no date makes no event.
const VENDOR_WORDS = /\bvendors?\b|line-?up|\bmakers\b|\bmarket\b|\bpop[\s-]?ups?\b|popping up|\bfeaturing\b/i;
export function hostItems(host, items, { known = new Set(), names = new Map(), brands = [] } = {}) {
  const out = [];
  let unnamed = 0;
  const self = String(host.handle || "").toLowerCase(), selfName = letters(host.name);
  const place = (r) => ({ ...(r.hints || {}), ...(host.city ? { city: host.city } : {}), ...(host.state ? { state: host.state } : {}), ...(host.address ? { address: host.address } : {}) });
  const sourceFor = (key, brand, handle) => ({ id: `instagram:${key}`, brand, home_city: host.city || "", home_state: host.state || "", website: null, instagram: handle || null, tiktok: null, schedule_url: null, schedule_kind: "manual", adapter: "manual", active: true, kind: "popup", category: "matcha" });
  for (const r of items) {
    const text = [r.text, r.ocr_text].filter(Boolean).join("\n");
    const named = brands.length ? brandsNamed(text, brands).filter((b) => b.handle !== self && letters(b.name) !== selfName) : [];
    if (named.length && (hasEventIntent(text) || VENDOR_WORDS.test(text) || r.validation === "ocr")) {
      for (const b of named) {
        const brand = names.get(b.handle) || b.name || prettyHandle(b.handle);
        const who = { handle: b.handle, brand, how: `known brand (${b.how})`, candidate: null, rejects: [] };
        // A one-site host is the place (its name as the venue), so another vendor the lineup names is never read as the venue. An organizer whose
        // markets move (no address) leaves the venue to the caption or the flyer.
        out.push({ source: sourceFor(b.handle, brand, b.handle), raw: { ...r, handle: b.handle, hints: { ...place(r), ...(host.name && host.address && !r.hints?.venue ? { venue: host.name } : {}) } }, who });
      }
      continue;
    }
    if (!hasMatcha(text) || !hasEventIntent(text)) continue;
    const who = creditFor(r.text, host, { known, names });
    if (!who) { unnamed++; continue; }
    const key = String(who.handle || slug(who.brand)).toLowerCase();
    const source = { id: `instagram:${key}`, brand: who.brand, home_city: host.city || "", home_state: host.state || "", website: null, instagram: who.handle || null, tiktok: null, schedule_url: null, schedule_kind: "manual", adapter: "manual", active: true, kind: "popup", category: "matcha" };
    const hints = { ...(r.hints || {}), ...(host.city ? { city: host.city } : {}), ...(host.state ? { state: host.state } : {}), ...(host.address ? { address: host.address } : {}) };
    out.push({ source, raw: { ...r, handle: who.handle || null, hints }, who });
  }
  return { items: out, unnamed };
}

// The caption funnel's account step over many captions: tokens proposed, candidates kept (new to the list), reasons for the rest.
// captions: [{caption, handle?}]. -> {proposed, kept, reasons: {why: n}, keptHandles: []}
export function candidateFunnel(captions, { known = new Set(), queried = [] } = {}) {
  const out = { proposed: 0, kept: 0, reasons: {}, keptHandles: [] };
  const seen = new Set(known);
  const no = (why) => { out.reasons[why] = (out.reasons[why] || 0) + 1; };
  for (const c of captions) {
    const a = attribute(c.caption ?? c, { known, queried });
    if (!a) continue;
    for (const r of a.rejects || []) { if (known.has(r.token)) continue; out.proposed++; no(r.why); }
    const h = a.candidate?.handle?.toLowerCase();
    if (!h) continue;
    out.proposed++;
    if (seen.has(h)) { no("already on the list"); continue; }
    seen.add(h); out.kept++; out.keptHandles.push(h);
  }
  return out;
}
// One-off cleanup with the other migrations (2026-11-29): a never-read candidate the harvest put on the list that the rules above would not
// propose (a guessed handle, a junk token, or a caption that now yields it only as a name or a weak hashtag) is dropped, so Graph never
// spends a call on it. Read accounts and every other status are left alone. Returns the retired handles.
export function retireJunk(accounts, { now = new Date(), queried = [] } = {}) {
  const out = [];
  for (const a of accounts) {
    if (a.platform !== "instagram" || a.status !== "candidate" || a.found_via !== "hashtag" || a.graph_checked_at) continue;
    const h = a.handle.toLowerCase();
    let why = a.guess ? "guessed handle" : junkReason(h, queried);
    if (!why && a.notes) { const r = attribute(a.notes, { queried }); const turned = r?.rejects?.find((x) => x.token === h); if (turned && r.candidate?.handle?.toLowerCase() !== h) why = turned.why; }
    if (!why) continue;
    a.status = "dropped";
    a.dropped_at = new Date(now).toISOString();
    a.notes = `retired by the caption rules (${why}): ${a.notes || ""}`.slice(0, 400);
    out.push(h);
  }
  return out;
}
export const candidateLine = (f) => `candidates: ${f.proposed} proposed, ${f.kept} kept${Object.keys(f.reasons).length ? `; the rest: ${Object.entries(f.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(", ")}` : ""}`;

// ---- a US place from a caption ---------------------------------------------------------------
const EXTRA_CITIES_TEXT = {
  "San Antonio": "TX", "Fort Worth": "TX", Plano: "TX", Irvine: "CA", "Santa Monica": "CA", Pasadena: "CA", "Long Beach": "CA", "Santa Ana": "CA", Anaheim: "CA",
  "Jersey City": "NJ", Hoboken: "NJ", Newark: "NJ", Scottsdale: "AZ", Tempe: "AZ", Tucson: "AZ", Queens: "NY", Manhattan: "NY", Boulder: "CO", Cambridge: "MA",
  Somerville: "MA", Arlington: "VA", Alexandria: "VA", Charleston: "SC", Savannah: "GA", Richmond: "VA", Louisville: "KY", Memphis: "TN", Milwaukee: "WI",
  Madison: "WI", Albuquerque: "NM", Gallup: "NM", "Fort Lauderdale": "FL", "St. Petersburg": "FL", Berkeley: "CA", "Palo Alto": "CA", "Santa Barbara": "CA", Cincinnati: "OH",
};
const ALIASES = { NYC: ["New York", "NY"], "New York City": ["New York", "NY"], "Bay Area": ["San Francisco", "CA"], DC: ["Washington DC", "DC"], ATL: ["Atlanta", "GA"], Philly: ["Philadelphia", "PA"], Vegas: ["Las Vegas", "NV"] };
const TOWN_TEXT = loadTowns().filter((t) => townByName(t) && findCity(t.name)?.state === t.state).map((t) => [t.name, t.state]);
const CITIES = new Map([...TOWN_TEXT, ...Object.entries(TEXT_CITY_STATE), ...Object.entries(EXTRA_CITIES_TEXT)].map(([c, s]) => [c, [c, s]]).concat(Object.entries(ALIASES)));
const CITY_RE = new RegExp(`(?<![\\w#@])(${[...CITIES.keys()].sort((a, b) => b.length - a.length).map((c) => c.replace(/[.]/g, "\\.")).join("|")})(?![\\w])`);
const CITY_ST = new RegExp(`\\b([A-Z][A-Za-z.'-]+(?:\\s[A-Z][A-Za-z.'-]+){0,2}),\\s*(${STATES.join("|")})\\b`);

// The town of a "City, ST" match, without the end of the line before it: "First Floor / Easthampton, MA" was the town "First Floor Easthampton",
// which no map has, and five dates had no pin (2026-12-31). A name the city lists know is kept whole.
const LINE_END = /^\S+(?:\s\S+)?\s(?:Floor|Level|Suite|Building|Market|Mall|Plaza|Center|Centre|Hall|Cafe|Studios?|Street|Avenue)\s(?=[A-Z])|^(?:Floor|Level|Suite|Building|Market|Mall|Plaza|Center|Centre|Hall|Cafe|Studios?|Street|Avenue)\s(?=[A-Z])/;
export const townOf = (name, st) => (findCity(name, st) ? name : String(name).replace(LINE_END, "") || name);

// A home city from an account's biography: "City, ST", a city we know, or a place hashtag.
export function homeFromText(text) {
  const t = String(text || "").replace(/\s+/g, " ");
  const cs = CITY_ST.exec(t);
  if (cs && findCity(townOf(cs[1], cs[2]), cs[2])) return { city: townOf(cs[1], cs[2]), state: cs[2] };
  const c = CITY_RE.exec(t);
  if (c) { const [city, state] = CITIES.get(c[1]); return { city, state }; }
  for (const m of t.matchAll(/#([A-Za-z]{2,40})/g)) { const p = placeOfTag(m[1]); if (p?.kind === "city") return { city: p.city, state: p.state }; }
  return null;
}

// A known host (data/hosts.json) named in a caption: its @handle (or the bare handle Meta leaves) or one of its aliases. -> the host | null.
export function hostIn(text, hosts = []) {
  const t = String(text || "");
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, (m) => "\\" + m);
  for (const h of hosts) {
    if (new RegExp(`(?<![\\w.])@?${esc(h.handle)}(?![\\w])`, "i").test(t)) return h;
    if ((h.aliases || []).some((a) => new RegExp(`(?<![\\w])${esc(a).replace(/'/g, "['’]?")}(?![\\w])`, "i").test(t))) return h;
  }
  return null;
}

// usPlace(caption, tag, home, hosts) -> {city, state, address, venue?, from} | null. from: "address" | "city-state" | "city" | "host" | "tag" | "tag-state" | "home".
// Positive US evidence only: a street address, "City, ST", a city we know, a known host named in the caption (its city, and its address and name
// when it is one site), a place hashtag (the caption's own, then the one we searched), or the identified account's home city. Winnipeg, Manila and
// Paris match nothing. "tag-state" has a state and no city.
// Since 2026-12-04 (hashtag-yield lane) a known host is read before "City, ST" when they agree on the state, so "Raleigh Night Market,
// Raleigh, NC" is the market (its street and name) and not only Raleigh; a host alias in a caption that prints another state is not that
// host (aliases collide across the country). After the city, a shop on data/shops.json in that same city, named in a venue slot
// ("at Jade Room") or by its handle, is the venue (from "shop"). Hashtag media carry no location tag (HASHTAG_FIELDS), so none is read.
export function usPlace(caption, tag = "", home = null, hosts = [], shops = null) {
  const text = String(caption || "").replace(/\s+/g, " ");
  const a = parseAddress(text);
  if (a?.state && STATE_SET.has(a.state)) return withShop(text, shops, { city: a.city, state: a.state, address: a.address, from: "address" });
  const cs = CITY_ST.exec(text);
  // A known host beats a bare city word: "@transfercofoodhall" had no place before 2026-11-29, and "Durham Central Park" gave only Durham.
  const h = hostIn(text, hosts);
  if (h && (!cs || cs[2] === h.state)) return { city: h.city, state: h.state, address: h.address || a?.address || "", ...(h.address ? { venue: h.name } : {}), from: "host", host: h };
  if (cs) return withShop(text, shops, { city: townOf(cs[1], cs[2]), state: cs[2], address: a?.address || "", from: "city-state" });
  const c = CITY_RE.exec(text);
  if (c) { const [city, state] = CITIES.get(c[1]); return withShop(text, shops, { city, state, address: a?.address || "", from: "city" }); }
  const tags = [...text.matchAll(/#([A-Za-z]{2,40})(?![A-Za-z0-9_])/g)].map((m) => m[1]).concat(tag ? [String(tag)] : []).map(placeOfTag).filter(Boolean);
  const t = tags.find((p) => p.kind === "city") || tags[0];
  if (t) return withShop(text, shops, { city: t.city, state: t.state, address: a?.address || "", from: t.kind === "city" ? "tag" : "tag-state" });
  if (home?.state) return withShop(text, shops, { city: home.city || "", state: home.state, address: a?.address || "", from: "home" });
  const s = shopIn(text, shops, null);
  return s ? shopPlace(s, "") : null;
}

// ---- shops as venues (data/shops.json) ---------------------------------------------------------------
// shopIndex(shops) -> {byHandle, byCity}: US shops with a street address, by Instagram handle and by "city|state". Built once per run.
export function shopIndex(shops = []) {
  const byHandle = new Map(), byCity = new Map();
  for (const s of shops) {
    if (!s || (s.country && s.country !== "US") || !s.state || !s.city || !String(s.address || "").trim() || !s.name) continue;
    if (s.instagram) byHandle.set(String(s.instagram).toLowerCase(), s);
    const k = `${String(s.city).toLowerCase()}|${s.state}`;
    (byCity.get(k) || byCity.set(k, []).get(k)).push(s);
  }
  return { byHandle, byCity };
}
const VENUE_SLOT = /(?:\bat|\binside|\bin front of|📍|@)\s*$/i;
// A shop the caption names: its @handle (or the bare handle Meta leaves) anywhere, or its name in a venue slot when the shop is in place's city.
export function shopIn(text, idx, place) {
  if (!idx) return null;
  for (const m of String(text).matchAll(/(?<![\w.])@?([A-Za-z0-9_][A-Za-z0-9._]{2,29})/g)) {
    const s = idx.byHandle.get(m[1].replace(/\.+$/, "").toLowerCase());
    if (s && (!place || (s.state === place.state && (!place.city || letters(s.city) === letters(place.city))))) return s;
  }
  if (!place?.city) return null;
  const local = idx.byCity.get(`${String(place.city).toLowerCase()}|${place.state}`) || [];
  for (const s of local) {
    const n = letters(s.name);
    if (n.length < 5) continue;
    const esc = String(s.name).replace(/[.*+?^${}()|[\]\\]/g, (x) => "\\" + x).replace(/\s+/g, "\\s+").replace(/['’]/g, "['’]?");
    for (const m of String(text).matchAll(new RegExp(`(?<![\\w])${esc}(?![\\w])`, "gi"))) if (VENUE_SLOT.test(text.slice(Math.max(0, m.index - 12), m.index))) return s;
  }
  return null;
}
const shopPlace = (s, address) => ({ city: s.city, state: s.state, address: s.address || address || "", venue: s.name, from: "shop", shop: s });
function withShop(text, idx, p) {
  if (!idx || p.address) return p;
  const s = shopIn(text, idx, p);
  return s ? shopPlace(s, p.address) : p;
}

// ---- whose post it is -----------------------------------------------------------------------------
// Hashtag media carry no owner (Graph gives no username on these edges), so a post is read as the brand's own only when it announces in the
// first person ("we'll be at", "find us", "catch us", "our pop-up") and names its brand's account (an @mention, a bare handle, a brand
// hashtag) that is not the place it announces. Such a caption is the brand's own words, the same text a business_discovery read gives, and
// is judged as caption evidence (ingest/lib/validate.js "own-post"). A host's own post (a market, food hall or park on data/hosts.json, in
// its own voice: "our vendors", "join us") naming a matcha vendor is a finder read for that vendor ("host-post").
export const ANNOUNCE = /\b(?:we['’]?ll be|we will be|we['’]?re (?:popping|pop(?:ping)? up|back|at|heading|bringing|serving|setting up|coming|joining|going to be|excited to (?:be|pop|announce|bring|join))|we are (?:popping|back|at|heading|serving|bringing|joining|coming)|(?:come |stop by and )?(?:find|catch|see|visit) us|join us|our (?:next |first |last |holiday |weekend |monthly |december |winter |final )?pop[\s-]?ups?\b|see you (?:there|at|this|on|tomorrow|soon)|swing by|pull up)/i;
export const HOST_VOICE = /\b(?:our|this week['’]?s|this weekend['’]?s|today['’]?s|tonight['’]?s|(?:fri|satur|sun)day['’]?s|december['’]?s|holiday) (?:vendors?|vendor lineup|lineup|line-up|makers|pop[\s-]?up lineup)\b|\bvendors? (?:lineup|line-up|list|spotlight|feature|highlight)\b|\bmeet (?:our|the|this week['’]?s) (?:vendors?|makers)\b/i;
// The vendor a host's post names for its matcha: the account (an @mention, or the bare handle Meta leaves when it is a known account or
// has a handle's shape) that is not a host and sits nearest a matcha word outside the hashtags; a known pop-up brand or a handle with
// "matcha" in it wins a tie. -> an attribute()-shaped result | null.
function matchaVendor(caption, hostBy, { known = new Set(), names = new Map(), brands = null } = {}) {
  const text = String(caption || "");
  const words = [...text.replace(/#[\w]+/g, (m) => " ".repeat(m.length)).matchAll(/matcha/gi)].map((m) => m.index);
  if (!words.length) return null;
  const toks = [];
  for (const m of text.matchAll(/(?<![\w.#/])(@?)([A-Za-z0-9_][A-Za-z0-9._]{2,29})(?![\w@])/g)) {
    const h = m[2].replace(/[._]+$/, "").toLowerCase();
    if (hostBy.has(h) || GENERIC.has(h)) continue;
    if (!(m[1] || known.has(h) || (handleShape(h, { allowCo: true }) && !junkReason(h)))) continue;
    toks.push({ h, raw: m[2].replace(/[._]+$/, ""), i: m.index, at: !!m[1] });
  }
  if (!toks.length) return null;
  const score = (t) => Math.min(...words.map((w) => Math.abs(w - t.i))) - ((brands ? brands.has(t.h) : known.has(t.h)) || /matcha/.test(t.h) ? 1000 : 0);
  const t = toks.sort((a, b) => score(a) - score(b))[0];
  return { handle: known.has(t.h) || t.at ? t.raw : null, brand: names.get(t.h) || prettyHandle(t.raw), how: known.has(t.h) ? "known mention" : t.at ? "mention" : "bare", candidate: { handle: t.raw, guess: false }, rejects: [] };
}
// The account a caption names sits in a venue slot ("at @x", "📍 @x"): it is where the pop-up is, not whose it is.
const inVenueSlot = (text, handle) => {
  const re = new RegExp(`(?<![\\w.])@?${String(handle).replace(/[.]/g, "\\.")}(?![\\w])`, "gi");
  for (const m of String(text).matchAll(re)) if (VENUE_SLOT.test(text.slice(Math.max(0, m.index - 12), m.index))) return true;
  return false;
};
const accountOf = (who) => String(who?.handle || who?.candidate?.handle || "").toLowerCase();

// A venue the caption prints, as printed: the words after a pin ("📍 Jade Room x Oak City Makers"), else "at the Raleigh Night Market" /
// "at Jade Room" (extract.js reads "at Capitalised Words" itself but not "at the ..." and not the pin line, where Meta leaves bare handles).
// Never a city alone, a "link in bio" or a time. -> string | null.
const NOT_A_VENUE = /^(?:link|dm|tba|tbd|tbh|location|address|details|more info|bio|online|website|our (?:website|site|shop)|here|everywhere|near you|coming soon)\b/i;
const VENUE_STOP = /[|•·⏰🗓📅🕐🕑🕒🕓🕔🕕🕖🕗🕘🕙🕚🕛⌚✨🎄❄️💚🍵#\n]|\s[-–—]\s|\b(?:on|from|this|next|every)\s+(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b\d{1,2}(?::\d\d)?\s*(?:am|pm)\b|\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+\d|[!?]/i;
const MONTHS_DAYS = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|christmas|thanksgiving|halloween|easter|noon|night|home|work|least|first|last|our|my|your)[a-z]*\.?$/i;
export function venueFromCaption(caption) {
  const text = String(caption || "");
  const tidy = (v) => String(v || "").replace(/^[\s:,-]+|[\s.,;:!-]+$/g, "").replace(/\s+/g, " ").trim();
  const ok = (v) => {
    if (!v || v.length < 3 || v.length > 70 || NOT_A_VENUE.test(v) || MONTHS_DAYS.test(v)) return false;
    if (CITY_ST.test(v) && v.replace(CITY_ST, "").replace(/[\s,]/g, "") === "") return false; // "Raleigh, NC" is a city
    if (CITIES.has(v) || byName().has(letters(v)) || STATE_NAMES[letters(v)]) return false; // "Durham" is a city
    return /[A-Za-z]{3}/.test(v);
  };
  for (const m of text.matchAll(/📍️?\s*([^\n]{3,120})/gu)) {
    const cut = VENUE_STOP.exec(m[1]);
    let v = tidy(cut ? m[1].slice(0, cut.index) : m[1]);
    v = v.split(/,\s*|\s(?=\d{1,5}[A-Za-z]?\s)/)[0]; // "Jade Room, 123 Main St" / "Jade Room 5389G Main St" -> the name; the street is parseAddress's
    if (/^\d{1,5}\s/.test(v)) continue; // a street line, read as an address elsewhere
    if (ok(v)) return v;
  }
  for (const at of text.matchAll(/\b(?:at|inside)\s+(the\s+)?((?:[A-Z][\w'’&.-]*)(?:\s+(?:&\s+|of\s+|the\s+|de\s+)?[A-Z][\w'’&.-]*){0,4})/g)) {
    const v = tidy(at[2].split(/(?<=[a-z0-9]{2})\.\s|[.!?]\s/i)[0]); // a sentence ends the name: "at ASU. Come grab one" is ASU
    if (MONTHS_DAYS.test(v.split(/\s+/)[0]) || !ok(v)) continue;
    return at[1] ? `The ${v}` : v;
  }
  return null;
}

// ---- posts -> events -------------------------------------------------------------------------
const CONF = ["unsure", "likely", "confirmed"];
const SOFT_PLACE = new Set(["tag", "tag-state", "home"]);

// A thank-you or a recap ("Thank you Gallup for showing up for our Sunday pop-up") names a weekday that has gone by, not one to come.
// It is not an event unless the caption also carries a calendar date or a word that points ahead.
const PAST_CUE = /\bthank(?:s| you)\b|\byesterday\b|\brecap\b|\bwrap[- ]?up\b|\blast (?:night|week(?:end)?)\b|\bthrowback\b|\bhad (?:such )?a (?:blast|great|amazing)\b|\bwas (?:such )?an? (?:success|blast)\b/i;
const FUTURE_CUE = /\b(?:tomorrow|tonight|upcoming|next (?:pop|week|sat|sun|fri|mon|tue|wed|thu|one|event)|this (?:coming |sat|sun|fri|weekend)|coming (?:soon|up)|see you (?:there|then|on|this))/i;
const EXPLICIT_DATE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\b|\b\d{1,2}(?:st|nd|rd|th)\b/i;
export const pastNote = (caption) => PAST_CUE.test(caption) && !FUTURE_CUE.test(caption) && !EXPLICIT_DATE.test(caption);

// What a post says: {matcha, who, place, item}. ctx = {known, queried, names, home}; home(handle) -> {city, state} | null for the account's own city.
// item is the event to extract ({source, raw, how, placeFrom}) or null (no matcha word, no brand, or no US place).
// ctx.brands: pop-up brand handles (sources.json, the watch list's non-host accounts that were not only hashtag finds); ctx.shops: a shopIndex.
// owner: {by: "brand", from: "known brand" | "named account"} for the brand's own announcement, {by: "host", host} for a host's own post naming
// its vendor, or null (a hashtag sighting). A host is never the brand: its post names the vendor (creditFor) or makes no event.
export function analyze(post, tag, { known = new Set(), queried = [], names = new Map(), home, hosts = [], brands = null, shops = null, postOwner = null, brandNames = null, nameKey = null } = {}) {
  const caption = post.caption || "";
  const matcha = hasMatcha(caption) || /#[a-z]*matcha/i.test(caption); // a matcha hashtag counts: the post sits under one
  const a0 = caption ? attribute(caption, { known, queried, names }) : null;
  let who = a0 && !a0.none ? a0 : null;
  let owner = null, hostOf = null;
  // Whose post it is, when we know: a watched account's own read listed this very post.
  const ownerHandle = postOwner?.get(shortcodeOf(post.permalink));
  if (ownerHandle) {
    who = { handle: ownerHandle, brand: names.get(ownerHandle.toLowerCase()) || prettyHandle(ownerHandle), how: "post owner", candidate: null, rejects: a0?.rejects || [] };
    owner = { by: "brand", from: "watched account's own post" };
  } else if (brandNames && nameKey && (!who || !accountOf(who) || /^(?:name|weak hashtag)$/.test(who.how))) {
    // A brand named in words that is a known pop-up brand's name (two words or more) is that brand's account.
    let h = who ? brandNames.get(nameKey(who.brand)) : null;
    if (!h) { const words = ` ${nameKey(caption.replace(/#[\w]+/g, " "))} `; for (const [k, v] of brandNames) if (words.includes(` ${k} `)) { h = v; break; } }
    if (h) who = { ...(who || { candidate: null, rejects: a0?.rejects || [] }), handle: h, brand: names.get(h.toLowerCase()) || prettyHandle(h), how: "known name" };
  }
  const hostBy = hostIndex(hosts);
  const h0 = hostBy.get(accountOf(who));
  // A host's own post: its voice ("this week's vendors", "vendor lineup"), a host named (the account the caption leads with, or a host's
  // handle or name anywhere), a matcha word, and a vendor account named near it. The vendor is the pop-up; the host is the place.
  const hv = !ownerHandle && HOST_VOICE.test(caption) && hasMatcha(caption) && !ANNOUNCE_VENDOR.test(caption) ? h0 || hostIn(caption, hosts) : null;
  const vendor = hv ? matchaVendor(caption, hostBy, { known, names, brands }) : null;
  if (hv && vendor) {
    hostOf = hv; who = vendor; owner = { by: "host", host: hv.handle };
  } else if (h0 && !ownerHandle) {
    // The account the caption names is a market, park or food hall: the pop-up is the vendor it names, placed at the host.
    const vendor = creditFor(caption, h0, { known, names });
    hostOf = h0;
    who = vendor && !hostBy.has(accountOf(vendor)) ? vendor : null;
  }
  const acct = accountOf(who);
  // Not the account's own words when the caption names another brand announcing ("Kei Coffee & Matcha will be popping up at Matcha Fest"
  // led by the fest's account): whose post it is cannot be told, so it stays a sighting.
  const announcer = nameBeforeVerb(caption) || nameBeforePopup(caption);
  const other = announcer && letters(announcer).length >= 4 && !letters(announcer).includes(acct.replace(/[^a-z]/g, "")) && !acct.replace(/[^a-z]/g, "").includes(letters(announcer)) && !letters(who?.brand).includes(letters(announcer)) && !/^(?:we|our|us)$/i.test(announcer);
  if (!owner && acct && ANNOUNCE.test(caption) && !inVenueSlot(caption, acct) && !/^(?:name|weak hashtag)$/.test(who.how) && !other) {
    owner = { by: "brand", from: (brands ? brands.has(acct) : known.has(acct)) ? "known brand" : "named account" };
  }
  const p0 = caption ? usPlace(caption, tag, who ? home?.(who.handle || who.candidate?.handle) || null : null, hosts, shops) : null;
  // A host's post sits at the host, whatever city word it also prints.
  const place = hostOf && who && (!p0 || p0.from !== "address") ? { city: hostOf.city, state: hostOf.state, address: hostOf.address || p0?.address || "", ...(hostOf.address ? { venue: hostOf.name } : {}), from: "host", host: hostOf } : p0;
  let item = null;
  // A state-only place (#texas) still names the brand for the watch list but makes no event: an event needs a city to sit on.
  if (matcha && post.permalink && who && place && place.city && !pastNote(caption)) {
    const source = {
      id: `hashtag:${slug(who.handle || who.brand) || "post"}`, brand: who.brand, home_city: place.city || "", home_state: place.state, website: null, instagram: who.handle, tiktok: null,
      schedule_url: null, schedule_kind: "manual", adapter: "manual", active: true, kind: "popup", category: "matcha",
    };
    // The venue: a known host's or shop's name and street, else the venue the caption prints (never the brand's own name).
    const printed = !["host", "shop", "address"].includes(place.from) ? venueFromCaption(caption) : null;
    const own = [letters(who.brand), accountOf(who).replace(/[^a-z]/g, "")];
    const venueHint = ["host", "shop"].includes(place.from) && place.venue ? { venue: place.venue, address: place.address }
      : printed && !own.includes(letters(printed)) ? { venue: printed } : {};
    const raw = {
      source_url: post.permalink, text: caption, published_at: post.timestamp, handle: who.handle, media_type: post.media_type || null,
      image_url: post.image_url || null, posts: { instagram: post.permalink }, shortcode: shortcodeOf(post.permalink), hashtag: tag,
      hints: { city: place.city || undefined, state: place.state, ...venueHint }, ...(hasMatcha(caption) ? {} : { tags: "matcha" }),
      // whose words these are (validate.js kindFor): the brand's own announcement is caption evidence, a host's own post a finder's
      ...(owner?.by === "brand" ? { own_post: owner.from, via: "graph" } : {}), ...(owner?.by === "host" ? { host_post: owner.host } : {}),
    };
    item = { source, raw, how: who.how, placeFrom: place.from, owner };
  }
  return { matcha, who, place, item, owner, rejects: a0?.rejects || [] };
}
// A vendor's own post that names the market it will be at ("we'll be at @durhamfarmersmarket") is the vendor's, not the market's.
const ANNOUNCE_VENDOR = /\bwe['’]?ll be (?:at|there)|\bwe will be at|\b(?:find|catch|see|visit) us\b|\bour (?:booth|stand|table|cart)\b/i;
let hostCache = { list: null, map: null };
function hostIndex(hosts) {
  if (hostCache.list === hosts) return hostCache.map;
  const map = new Map((hosts || []).filter((h) => h && h.handle).map((h) => [String(h.handle).toLowerCase(), h]));
  hostCache = { list: hosts, map };
  return map;
}

// One hashtag post -> {source, raw, how, placeFrom} or null (no brand, not matcha, no US place).
export const postToItem = (post, tag, ctx) => analyze(post, tag, ctx).item;

// The stages a post passes before the extractor, in order; postStage(analysis, post) -> the first one it falls out at, or null (it has an item).
export const STAGES = ["seen in an earlier read", "on a brand-read event", "no matcha", "no brand", "no place", "state only", "past note"];
export function postStage(a, post) {
  if (a.item) return null;
  if (!a.matcha) return "no matcha";
  if (!a.who) return "no brand";
  if (!a.place) return "no place";
  if (!a.place.city) return "state only";
  if (pastNote(post.caption || "")) return "past note";
  return "no brand"; // no permalink: nothing to cite
}

// What the harvest knows about accounts, from the watch list and sources: {known, names, home, hosts, queried, brands, shops}.
// brands: the pop-up brands (sources.json, and watch-list accounts that are not hosts and came from more than a hashtag sighting).
// shops: data/shops.json as a shopIndex (pass [] for none).
export function harvestCtx({ wl = { accounts: [] }, sources = [], hosts = [], queried = [], shops = loadShops() } = {}) {
  const hostSet = new Set(hosts.map((h) => String(h.handle || "").toLowerCase()));
  const brands = new Set([
    ...sources.map((s) => String(s.instagram || "").toLowerCase()).filter(Boolean),
    ...wl.accounts.filter((a) => a.role !== "host" && !hostSet.has(a.handle.toLowerCase()) && (a.source_id || a.found_via !== "hashtag")).map((a) => a.handle.toLowerCase()),
  ]);
  // The owner a post is known to have: a watched account's own Graph read lists the post (its `recent` permalinks), so the same post
  // under a hashtag is that account's. And a brand named in words ("Saikō Matcha House is back"), matched letter for letter to a known
  // pop-up brand's name, is that brand's account.
  const postOwner = new Map();
  for (const a of wl.accounts) for (const p of Array.isArray(a.recent) ? a.recent : []) { const sc = shortcodeOf(p?.permalink); if (sc && a.role !== "host" && !hostSet.has(a.handle.toLowerCase())) postOwner.set(sc, a.handle); }
  // Keys are the name in plain lower-case words ("moss whisk matcha"), at least 8 letters, so "Matcha" or "Kumo" alone never maps.
  const brandNames = new Map();
  const nameKey = (n) => String(n || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const add = (name, handle) => { const k = nameKey(name); if (k.replace(/[^a-z]/g, "").length >= 8 && /\s/.test(k) && !brandNames.has(k)) brandNames.set(k, handle); };
  for (const s of sources) if (s.instagram) add(s.brand, s.instagram);
  for (const a of wl.accounts) if (brands.has(a.handle.toLowerCase()) && a.name) add(a.name, a.handle);
  return { ...accountCtx({ wl, sources, hosts, queried }), brands, shops: shopIndex(shops), postOwner, brandNames, nameKey };
}
let shopsCache = null;
export function loadShops(file = "data/shops.json") {
  if (shopsCache) return shopsCache;
  try { const j = JSON.parse(fs.readFileSync(file, "utf8")); shopsCache = Array.isArray(j) ? j : j.shops || []; } catch { shopsCache = []; }
  return shopsCache;
}
function accountCtx({ wl, sources, hosts, queried }) {
  const known = new Set([...wl.accounts.map((a) => a.handle.toLowerCase()), ...sources.map((s) => (s.instagram || "").toLowerCase()).filter(Boolean)]);
  const names = new Map(wl.accounts.filter((a) => a.name).map((a) => [a.handle.toLowerCase(), a.name]));
  const homes = new Map();
  for (const s of sources) if (s.instagram && s.home_state) homes.set(s.instagram.toLowerCase(), { city: s.home_city || "", state: s.home_state });
  for (const a of wl.accounts) {
    const h = a.handle.toLowerCase();
    if (!homes.has(h)) { const home = a.state ? { city: a.city || "", state: a.state } : homeFromText(a.bio); if (home) homes.set(h, home); }
  }
  const home = (handle) => homes.get(String(handle || "").toLowerCase()) || null;
  return { known, names, home, hosts, queried };
}

// Rules on what the extractor made of a post: dated today or later, confidence by what is known (never above likely), the matcha word in the title.
// item (analyze's): each kept candidate records where its date and place came from (read_from), so every date and place traces back
// to the post's words or a known host or shop: {owner, date: "explicit" | "relative", posted (the post's day a relative word was read
// against), place: "address" | "host" | "shop" | "caption venue" | "city-state" | "city" | "tag" | "tag-state" | "home"}.
export function settle(cands, { now, placeFrom, item = null }) {
  const out = [];
  for (const c of cands) {
    const t = refDate(now, c.tz), day = `${t.y}-${String(t.mo).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
    if (String(c.start).slice(0, 10) < day) continue;
    let conf = c.venue || c.address ? "likely" : "unsure";
    if (SOFT_PLACE.has(placeFrom)) conf = "unsure";
    if (CONF.indexOf(c.confidence) < CONF.indexOf(conf)) conf = c.confidence;
    const o = { ...c, confidence: conf, title: hasMatcha(c.title) ? c.title : c.title.replace(/ pop-up/, " matcha pop-up") };
    if (item) { const r = readFrom(o, item); o.read_from = c.read_from ? { ...c.read_from, ...r, ...(/^flyer/.test(c.read_from.place || "") ? { place: c.read_from.place } : {}) } : r; }
    out.push(o);
  }
  return out;
}
function readFrom(c, item) {
  const pf = item.placeFrom;
  const place = ["host", "shop", "address"].includes(pf) ? pf : c.address ? "address" : c.venue ? "caption venue" : pf;
  const posted = c.date_from === "relative" && item.raw?.published_at ? postDay(item.raw.published_at, c.tz) : null;
  const owner = item.owner?.by === "brand" ? `brand's own post (${item.owner.from})` : item.owner?.by === "host" ? `host's own post (@${item.owner.host})` : "hashtag sighting";
  return { owner, date: c.date_from || null, ...(posted ? { posted } : {}), place };
}
export const postDay = (iso, tz = "America/New_York") => { const t = refDate(iso, tz); return `${t.y}-${String(t.mo).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`; };

// The picture of a hashtag post: a video's thumbnail, a photo's url, or the first photo of a carousel.
const pictureOf = (p) => p.thumbnail_url || (p.media_type !== "VIDEO" ? p.media_url : null) || (p.children?.data || []).find((x) => x.media_type === "IMAGE" && x.media_url)?.media_url || null;

export const funnelLine = (f) => `funnel: ${f.posts} posts, ${f.matcha} matcha, ${f.brand} brand, ${f.place} place, ${f.dated} dated, ${f.kept} kept, ${f.accounts} accounts added${f.own != null ? ` (${f.own} the brand's or host's own post, ${f.validated} validated, ${f.unconfirmed} unconfirmed; ${f.again} seen by the same tag before)` : ""}`;

// ---- the local record (.cache, never committed) -------------------------------------------------
export const SEEN_DAYS = 8, SAMPLE_DAYS = 14;
export function readSeen(file, now = new Date()) {
  let o = {};
  try { o = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* first run */ }
  const cut = new Date(now).getTime() - SEEN_DAYS * DAY;
  for (const t of Object.keys(o)) for (const [sc, at] of Object.entries(o[t] || {})) if (Date.parse(at) < cut) delete o[t][sc];
  return o;
}
export function writeSeen(file, o) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); } catch (e) { warn(`hashtag seen record: ${e.message}`); } }
export function appendSample(file, rows, now = new Date()) {
  try {
    const cut = new Date(now).getTime() - SAMPLE_DAYS * DAY;
    let old = [];
    try { old = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).filter((l) => { try { return Date.parse(JSON.parse(l).at) >= cut; } catch { return false; } }); } catch { /* first run */ }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, [...old, ...rows.map((r) => JSON.stringify(r))].join("\n") + "\n");
  } catch (e) { warn(`hashtag post record: ${e.message}`); }
}

// ---- the harvest -----------------------------------------------------------------------------
// harvest({now, env, http, rate, room, file, wl, sources, events, dry}) -> {candidates, accounts, stats}
//  room(): false once this run's call budget is spent. left(): optional, the calls this harvest may still spend; with it, a tag's extra pages and
//  top_media wait until every later due fixed tag has its first read (slotCost), so a short budget reads all the fixed tags once. events: the events we hold (a post already attached to a brand-read event is skipped).
//  accounts: every brand the posts name, {handle, found_via:"hashtag", found_from: permalink, evidence, guess}, for the watch list.
// The share of the post-picture caps the harvest may spend (ingest/lib/ocr.js POST_OCR is the account reads'): one picture a post.
// Since 2026-12-05 (ocr-yield lane) every matcha photo post is read, not only the ones the caption already places and credits, and a picture
// read before is replayed from the local sample (.cache/ocr-posts.jsonl), so a tag read every 6 h reads only its new posts.
export const HASHTAG_OCR = { perRun: 30, runMs: 90000, perAccount: 1 };
// What a post's picture read leaves on a raw item (ingest/lib/ocr.js applyFlyer).
const OCR_KEYS = ["ocr_fields", "ocr_text", "ocr_place", "ocr_menu", "validation", "ocr", "ocr_stage"];
export async function harvest({ now = new Date(), env = process.env, http = fetch, rate, room = () => true, left = null, file = FILE, wl = { accounts: [] }, sources = [], events = [], dry = false, pool, imageHttp = fetch, postOcr, shops, record, ocrSample: sharedSample } = {}) {
  const funnel = { posts: 0, matcha: 0, brand: 0, place: 0, dated: 0, kept: 0, accounts: 0, proposed: 0, reasons: {}, own: 0, validated: 0, unconfirmed: 0, again: 0 };
  const no = (why) => { funnel.reasons[why] = (funnel.reasons[why] || 0) + 1; };
  const stats = { tags: 0, skipped: 0, posts: 0, kept: 0, stopped: false, funnel, due: 0, fixedDue: 0, fixedRead: 0, held: 0 };
  const c = creds(env);
  if (!c) return { candidates: [], accounts: [], stats };
  const cfg = loadConfig(file);
  startWeek(cfg, now);
  const plan = planTags(cfg, rate, now, { pool });
  const queried = [...new Set([...weekTags(cfg, now, { pool }), ...rate.hashtagsCounted()])];
  const hosts = loadHosts(); // data/hosts.json: a caption naming one of them gets its place
  const ctx = harvestCtx({ wl, sources, hosts, queried, ...(shops !== undefined ? { shops } : {}) });
  const { known } = ctx;
  // The local record of what each tag read (record: {seenFile, postsFile}; the real config file gets .cache/, a test's none unless given):
  // which posts a tag has already shown (a post under a tag is in recent_media for a day and read every HARVEST_GAP_HOURS, so most of a
  // tag's "posts" are the same posts again) and each fresh post's caption and stage, for ingest/hashtag-funnel.js to replay offline.
  const rec = record !== undefined ? record : file === FILE ? { seenFile: ".cache/hashtag-seen.json", postsFile: ".cache/hashtag-posts.jsonl", ocrFile: ".cache/ocr-posts.jsonl" } : null;
  const tagSeen = rec?.seenFile ? readSeen(rec.seenFile, now) : null;
  const sample = [];
  // Posts already attached to an event of a real source: that brand's own read owns them.
  const owned = new Set(events.filter((e) => !String(e.source_id).startsWith("hashtag:")).map((e) => shortcodeOf(e.posts?.instagram)).filter(Boolean));
  const seen = new Set(), candidates = [], accounts = [], popups = [], added = new Set();
  // Post pictures (ocr-menus lane, round 4): read inside the posts this harvest already has (media_url from recent_media and top_media), never
  // a Graph call. postOcr: null turns it off, or a createPostOcr to share; WATCH_OCR=0 turns it off too.
  // ocrSample: the watch's own (one file, one writer a run); a harvest run on its own opens and saves its own.
  const ocrSample = sharedSample !== undefined ? sharedSample : rec?.ocrFile && !postOcr ? openSample(rec.ocrFile, now) : null;
  // Made here only for the real config (the watch's run) or when the caller hands an image fetcher; a test's harvest over a recorded answer
  // never fetches the CDN addresses it holds.
  const hashOcr = postOcr === null || env.WATCH_OCR === "0" ? null : postOcr || (file === FILE || imageHttp !== fetch ? createPostOcr({ http: imageHttp, now: () => new Date(now), limits: HASHTAG_OCR, sample: ocrSample }) : null);

  // Slot protection: what the due fixed tags after each position still need for their first read (computed before any read stamps a tag).
  const fixedSet = new Set(everyWeek(cfg));
  const dueAt = plan.map((t) => tagDue(cfg, t, now)), fixedAt = plan.map((t, i) => dueAt[i] && fixedSet.has(t)), costAt = plan.map((t) => slotCost(cfg, t));
  const needAfter = plan.map((_, i) => plan.reduce((s, t, k) => s + (k > i && fixedAt[k] ? costAt[k] : 0), 0));
  stats.due = dueAt.filter(Boolean).length; stats.fixedDue = fixedAt.filter(Boolean).length;
  for (const [i, tag] of plan.entries()) {
    if (!room()) break;
    const st = cfg.stats[tag] ||= { runs: 0, posts: 0, kept: 0, accounts: 0, last_run: null, last_top: null };
    if (!dueAt[i]) { stats.skipped++; continue; }
    // A tag outside the fixed set waits when its first read would eat into a later fixed tag's; extras wait the same way.
    if (left && !fixedAt[i] && left() - costAt[i] < needAfter[i]) { stats.held++; continue; }
    const extra = () => room() && (!left || left() > needAfter[i]);
    let firstPage = true;
    const pageRoom = () => { if (firstPage) { firstPage = false; return room(); } return extra(); };
    let posts = [];
    try {
      if (!cfg.ids[tag]) {
        let hid;
        try { hid = await hashtagId(tag, c, rate, http); } catch (e) {
          // Meta answered: the search counts against the 30 a week whatever it said. "Does not exist" is a missing tag, never asked again.
          if (e?.api) { rate.hashtagUsed(tag); st.last_run = new Date(now).toISOString(); if (isDeadTagError(e)) { markMissing(cfg, tag); warn(`#${tag}: ${e.message}; marked missing, never searched again`); continue; } }
          throw e;
        }
        rate.hashtagUsed(tag);
        st.last_run = new Date(now).toISOString();
        if (!hid) { markMissing(cfg, tag); continue; }
        cfg.ids[tag] = hid;
      }
      posts = await hashtagEdge(cfg.ids[tag], "recent_media", c, rate, { http, pages: MAX_PAGES, room: pageRoom });
      if ((!st.last_top || new Date(now) - Date.parse(st.last_top) >= DAY) && extra()) {
        posts = posts.concat(await hashtagEdge(cfg.ids[tag], "top_media", c, rate, { http, pages: 1, room: extra }));
        st.last_top = new Date(now).toISOString();
      }
    } catch (e) {
      if (e instanceof Stop) { warn(e.message); stats.stopped = true; break; }
      warn(`#${tag}: ${e.message}`);
      continue;
    }
    stats.tags++; stats.posts += posts.length; if (fixedAt[i]) stats.fixedRead++;
    let kept = 0, fresh = 0;
    // Per tag and per stage (cumulative since stats[tag].funnel_since): every post the edges returned ("read"), the ones this tag showed in
    // an earlier read ("again": still read, so their events stay fresh, but their stage is counted once), and each new post's stage.
    const tf = st.funnel ||= {};
    st.funnel_since ||= new Date(now).toISOString();
    const stage = (k) => { tf[k] = (tf[k] || 0) + 1; };
    const shown = tagSeen ? (tagSeen[tag] ||= {}) : null;
    for (const p of posts) {
      stage("read");
      const sc = shortcodeOf(p.permalink);
      if (!sc || seen.has(sc)) { stage("same post on another tag or edge this run"); continue; }
      seen.add(sc);
      const again = !!shown?.[sc];
      if (shown && !again) shown[sc] = new Date(now).toISOString();
      if (again) { stage("seen in an earlier read"); funnel.again++; }
      const note = (k) => { if (!again) stage(k); if (rec?.postsFile && !again) sample.push({ at: new Date(now).toISOString(), tag, permalink: p.permalink, timestamp: p.timestamp || null, media_type: p.media_type || null, caption: String(p.caption || "").slice(0, 2200), stage: k }); };
      if (owned.has(sc)) { note("on a brand-read event"); continue; }
      funnel.posts++;
      let a = analyze({ ...p, image_url: pictureOf(p) }, tag, ctx);
      if (a.matcha) funnel.matcha++;
      for (const r of a.rejects) if (!known.has(r.token)) { funnel.proposed++; no(r.why); }
      if (a.who) {
        funnel.brand++;
        const h = a.who.candidate?.handle, key = String(h || "").toLowerCase();
        if (h) funnel.proposed++;
        if (h && (known.has(key) || added.has(key))) no("already on the list");
        if (h && !known.has(key) && !added.has(key)) {
          added.add(key); fresh++; funnel.accounts++;
          accounts.push({ handle: h, found_via: "hashtag", found_from: p.permalink, evidence: String(p.caption || "").slice(0, 160), guess: false });
        }
      }
      // "X is popping up" accounts (Triangle fix 1): queued for their own Graph read as mention candidates, whoever posted.
      if (!again) for (const m of popupHandles(p.caption, { bare: true })) popups.push(popupFind(m, { text: p.caption, found_from: p.permalink, hasMatcha, tagMatcha: a.matcha }));
      if (a.place) funnel.place++;
      // OCR stages per tag (ocr-yield lane): pictures read, and what they printed.
      const ocrStages = (raw) => { const o = raw?.ocr_stage; if (!o || again) return; stage("ocr read"); for (const k of ["text", "date", "time", "place", "brand", "menu"]) if (o[k]) stage(`ocr ${k}`); };
      let flyerOpened = false;
      // A matcha photo post the caption alone cannot place or credit: its pictures are read and the post looked at again with the flyer's
      // rows after the caption. A brand found only on the flyer must be an account we already know (the watch list, sources).
      if (!a.item && a.matcha && hashOcr && pictureOf(p) && p.permalink && !pastNote(p.caption || "")) {
        const tmp = { source_url: p.permalink, text: p.caption || "", published_at: p.timestamp, media_type: p.media_type || null, image_url: pictureOf(p), posts: { instagram: p.permalink } };
        await hashOcr.apply([tmp], {}, { from: `tag:${tag}`, account: null }).catch(() => {});
        ocrStages(tmp);
        const rows = tmp.ocr_fields?.rows || [];
        if (rows.length) {
          const a2 = analyze({ ...p, caption: `${p.caption || ""}\n${rows.map((r) => r.text).join("\n")}`, image_url: pictureOf(p) }, tag, ctx);
          const h2 = String(a2.who?.handle || a2.who?.candidate?.handle || "").toLowerCase();
          const credited = !!a.who || (h2 && (known.has(h2) || ctx.brands?.has(h2)));
          if (a2.item && credited) {
            for (const k of OCR_KEYS) if (tmp[k] !== undefined) a2.item.raw[k] = tmp[k];
            a2.item.raw.text = p.caption || ""; // the caption as posted; the flyer's rows ride on raw.ocr_*
            a = a2; flyerOpened = true;
            if (!again) stage("ocr placed or credited the post");
          } else if (a2.item && !again) stage("ocr: brand only on the flyer, not a known account");
        }
      }
      if (!a.item) { note(postStage(a, p)); continue; }
      if (a.owner) funnel.own++;
      // A post whose caption names no date, or whose place came from a hashtag or the account's home: its picture's date, place and drinks
      // (raw.ocr_text, raw.ocr, raw.validation "ocr" only for a date the picture prints; raw.ocr_place; raw.ocr_menu). Video posts carry no
      // picture here (hashtag media has no thumbnail field), so only photos and carousels are read.
      if (hashOcr && !flyerOpened) {
        const placeSoft = SOFT_PLACE.has(a.item.placeFrom);
        // The posting account is known only for the brand's own post; a sighting's brand is matched on the flyer against known accounts.
        const account = a.owner?.by === "brand" ? { handle: a.item.source.instagram, name: a.item.source.brand } : null;
        await hashOcr.apply([a.item.raw], { home_city: a.item.source.home_city, home_state: a.item.source.home_state }, { reasonOf: (it, o) => hashtagOcrReason(it, { ...o, placeSoft }), from: `tag:${tag}`, account }).catch(() => {});
        ocrStages(a.item.raw);
      }
      const { candidates: cs } = await processItems([a.item.raw], a.item.source, { now, handle: a.item.source.instagram });
      if (!cs.length) { note("no date"); continue; }
      funnel.dated++;
      const good = settle(cs, { now, placeFrom: a.item.placeFrom, item: a.item });
      if (!good.length) { note("date passed"); continue; }
      const ok = good.some((x) => x.validated_by);
      if (!again && good.some((x) => x.validated_by === "ocr")) stage("ocr validated");
      note(ok ? "validated" : "unconfirmed");
      if (ok) funnel.validated++; else funnel.unconfirmed++;
      kept++; funnel.kept++;
      candidates.push(...good);
    }
    st.runs++; st.posts += posts.length; st.kept += kept; st.last_run = new Date(now).toISOString();
    recordYield(cfg, tag, { kept, accounts: fresh }, now);
    stats.kept += kept;
  }
  if (hashOcr) { await hashOcr.close(); stats.ocr = hashOcr.stats; }
  if (!dry && ocrSample && sharedSample === undefined) { ocrSample.save(); addCounts(hashOcr?.stats?.byFrom); }
  else if (!dry && sharedSample) addCounts(hashOcr?.stats?.byFrom);
  if (!dry && rec) { if (tagSeen) writeSeen(rec.seenFile, tagSeen); if (rec.postsFile) appendSample(rec.postsFile, sample, now); }
  if (!dry) saveConfig(cfg, file);
  info(`hashtags: ${stats.tags} of ${stats.due} due tags read (${stats.fixedRead} of ${stats.fixedDue} fixed${stats.held ? `, ${stats.held} others held for them` : ""}), ${stats.skipped} not due yet (fixed tags every ${HARVEST_GAP_HOURS} h, rotation tags weekly), ${stats.posts} posts, ${stats.kept} dated US posts${stats.stopped ? " (rate limit: stopped)" : ""}`);
  info(funnelLine(funnel));
  info(candidateLine({ proposed: funnel.proposed, kept: funnel.accounts, reasons: funnel.reasons }));
  return { candidates, accounts, stats, popups };
}

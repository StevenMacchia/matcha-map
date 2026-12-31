// The canonical city list (data/cities.json, built by tools/gen-cities.js from US Census data) and the lookups every city-driven
// part of the pipeline shares. Entries are { name, state, pop, lat, lng, slug, rank_in_state, rank_us, tz }, ordered by population.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CITIES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cities.json");

let cache = null;
export function loadCities(file = CITIES_FILE) {
  if (file === CITIES_FILE && cache) return cache;
  let list = [];
  try { list = JSON.parse(fs.readFileSync(file, "utf8")).cities || []; } catch { /* the pipeline still runs, with no city list */ }
  list = list.slice().sort((a, b) => a.rank_us - b.rank_us);
  if (file === CITIES_FILE) cache = list;
  return list;
}

// US towns with matcha that the 50-a-state list leaves out (data/towns.json, tools/gen-towns.js), in the same shape. Their population is not
// known; `pop` is the most it can be, that of the smallest listed city of the state. findCity uses them; loadCities, and so every page, crawl
// and coverage target, does not.
export const TOWNS_FILE = path.join(path.dirname(CITIES_FILE), "towns.json");
let townCache = null;
export function loadTowns(file = TOWNS_FILE) {
  if (file === TOWNS_FILE && townCache) return townCache;
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(file, "utf8")).towns || []; } catch { /* the lookup works from the cities alone */ }
  const floor = {};
  const tz = {};
  for (const c of loadCities()) { floor[c.state] = Math.min(floor[c.state] ?? Infinity, c.pop); (tz[c.state] ||= []).push(c); }
  const near = (t) => (tz[t.state] || []).reduce((b, c) => { const d = (c.lat - t.lat) ** 2 + (c.lng - t.lng) ** 2; return !b || d < b.d ? { d, tz: c.tz } : b; }, null)?.tz || null;
  const out = rows.map((t) => ({ ...t, pop: floor[t.state] ?? 0, slug: norm(t.name).replace(/ /g, "-"), rank_in_state: 0, rank_us: 0, tz: near(t), town: true }));
  if (file === TOWNS_FILE) townCache = out;
  return out;
}
// A town named with no state is taken only when three of our rows are there and its name is not an ordinary word or a bigger place elsewhere.
const TOWN_WORDS = new Set("campbell lincoln mansfield springfield temple ventura alameda alpine artesia bath bedford bristol burlington cary chino commerce cambridge canton davis dover edison essex fairfax fairfield fremont greenwich hampton hanover industry katy kent lancaster lexington lynn malibu marietta media milford milton mission naples newport normal novi oakland orange oxford plymouth reading richmond salem scarsdale somerset spring stafford sterling sunrise troy venice vienna walnut waterloo westminster winchester windsor york bayside flushing sugar land".split(" "));
export const townByName = (t) => t.n >= 3 && !TOWN_WORDS.has(norm(t.name));

// Boroughs and districts people name as a city that are not places of their own in the Census list; crawled after the big cities.
export const EXTRA_CITIES = [{ name: "Brooklyn", state: "NY", pop: 2736074, lat: 40.6526, lng: -73.9497, slug: "brooklyn", rank_in_state: 0, rank_us: 0, tz: "America/New_York" }];

export const norm = (s) => String(s || "").toLowerCase().replace(/\./g, "").replace(/^saint\b/, "st").replace(/[^a-z0-9]+/g, " ").trim();

// "Washington DC" and "Washington, DC" are the one DC entry.
const DC_NAME = /^washington(?:\s*,?\s*d\.?c\.?)?$/i;

// A city by name (and state when the name is shared: Columbus, Portland, Springfield). Without a state the biggest city of
// that name wins only when it is at least AMBIGUOUS_RATIO times the next one (Columbus OH over GA, Kansas City MO over KS);
// closer pairs (Pasadena CA and TX, Springfield MO and MA) need the state, or a bare mention files the event in the wrong state.
export const AMBIGUOUS_RATIO = 3;
export function findCity(name, state = null, list = loadCities()) {
  const st = state ? String(state).toUpperCase() : null;
  const n = norm(name);
  if (!n) return null;
  if (DC_NAME.test(String(name).trim()) && (!st || st === "DC")) return list.find((c) => c.state === "DC") || null;
  const hits = list.concat(EXTRA_CITIES).filter((c) => norm(c.name) === n && (!st || c.state === st)).sort((a, b) => b.pop - a.pop);
  // The towns under the 50-a-state line (loadTowns), only when the whole list is asked: a caller with its own targets gets only those.
  if (list === cache) {
    const towns = loadTowns().filter((t) => norm(t.name) === n && (!st || t.state === st));
    if (!hits.length) return towns.length === 1 && (st || townByName(towns[0])) ? towns[0] : null;
    if (!st && towns.some((t) => t.state !== hits[0].state && hits[0].pop < AMBIGUOUS_RATIO * t.pop)) return null;
  }
  if (!hits.length) return null;
  if (!st && hits.length > 1 && hits[0].pop < AMBIGUOUS_RATIO * hits[1].pop) return null;
  return hits[0];
}

// The crawl order: every listed city biggest first, then the extras at the place their population gives them.
export function crawlCities(list = loadCities()) {
  return list.concat(EXTRA_CITIES).sort((a, b) => b.pop - a.pop || a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
}

// "Columbus, GA" for a name another listed city shares (the biggest keeps the bare name); used in search text.
export function searchLabel(city, list = loadCities()) {
  if (city.state === "DC") return "Washington DC";
  const bigger = list.some((c) => c !== city && c.name === city.name && c.pop > city.pop);
  return bigger ? `${city.name}, ${city.state}` : city.name;
}

// The cities the Tavily and Brave searches rotate through: the biggest SEARCH_CITIES_POOL (default 100). The search tiers are paid
// or capped per query, so their budget goes to the biggest cities and does not grow with the list.
export const SEARCH_POOL = Math.max(1, +process.env.SEARCH_CITIES_POOL || 100);
export function searchLabels(pool = SEARCH_POOL, list = loadCities()) {
  return list.slice(0, pool).map((c) => searchLabel(c, list));
}

// Names for --cities ("Phoenix AZ", "Mesa", "Columbus, GA") -> { cities: [entry], missing: [name] }.
export function resolveCityNames(names, list = loadCities()) {
  const cities = [], missing = [];
  for (const n of names) {
    const m = String(n).trim().match(/^(.*\S)[\s,]+([A-Za-z]{2})$/);
    const c = (m && findCity(m[1], m[2], list)) || findCity(n, null, list);
    if (c) { if (!cities.includes(c)) cities.push(c); } else missing.push(n);
  }
  return { cities, missing };
}

// Accept a crawler's city argument as an entry or a name (tests and old callers pass names).
export function cityOf(x) {
  if (x && typeof x === "object") return x;
  return findCity(x);
}

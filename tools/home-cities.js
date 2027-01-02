// Adds the home city of a newly found brand to site/cities.js, which the site, the city pages and test/cities.test.js read.
// The daily run adds brands to data/sources.json; until 2027-01-02 nothing put a new home city (Venice, CA) into site/cities.js, so the
// check on main failed from that commit on. Runs first in every page build (ingest/daily.js PAGES_SCRIPT, npm run pages, ingest/run.js).
//
// It only adds. `gen-cities.js --site-only` rebuilds the list and drops a home city no brand names any more, and with it a published
// city page (Northern Virginia, VA); taking one out stays a person's call.
//
// The point comes from what the repo already holds (data/geocache.json, data/towns.json, an event in that city), else one Nominatim
// request per city. A city with no point is reported and tried again on the next run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteCitiesText, landPoint } from "./gen-cities.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_LOOKUPS = 10;
const UA = "matcha-map/0.1 (+https://github.com/StevenMacchia/matcha-map)";
const isPoint = (p) => !!p && typeof p.lat === "number" && typeof p.lng === "number" && !(p.lat === 0 && p.lng === 0);

async function nominatim(city, state) {
  const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=" + encodeURIComponent(`${city}, ${state}, USA`);
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  return j[0] ? { lat: +j[0].lat, lng: +j[0].lon } : null;
}

// -> {added: ["Venice|CA"], missing: ["Nowhere|TX"]}; writes site/cities.js only when a city was added.
export async function addHomeCities({ root = ROOT, lookup = nominatim, pause = 1100 } = {}) {
  const p = (f) => path.join(root, f);
  const json = (f, d) => { try { return JSON.parse(fs.readFileSync(p(f), "utf8")); } catch { return d; } };
  const centres = {};
  for (const m of fs.readFileSync(p("site/cities.js"), "utf8").matchAll(/"([^"]+\|[A-Z]{2})":\s*\[\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\]/g)) centres[m[1]] = [+m[2], +m[3]];
  const wanted = [...new Set(json("data/sources.json", []).filter((s) => s.home_city && /^[A-Z]{2}$/.test(s.home_state || "")).map((s) => `${s.home_city}|${s.home_state}`))].filter((k) => !centres[k]).sort();
  const added = [], missing = [];
  if (!wanted.length) return { added, missing };

  const low = (c, s) => `${c}|${s}`.toLowerCase();
  const cache = json("data/geocache.json", {});
  const towns = new Map((json("data/towns.json", {}).towns || []).map((t) => [low(t.name, t.state), t]));
  const events = new Map();
  for (const e of json("data/events.json", {}).events || []) { const k = low(e.city, e.state); if (isPoint(e) && (!events.has(k) || (events.get(k).approx && !e.approx))) events.set(k, e); }
  let lookups = 0;
  for (const k of wanted) {
    const [city, state] = k.split("|"), lk = k.toLowerCase();
    let at = [cache["city:" + lk], towns.get(lk), events.get(lk)].find(isPoint) || null;
    if (!at && lookups < MAX_LOOKUPS) {
      if (lookups++) await new Promise((r) => setTimeout(r, pause));
      try { at = await lookup(city, state); } catch { at = null; } // reported below as missing
    }
    if (!isPoint(at)) { missing.push(k); continue; }
    centres[k] = [+at.lat.toFixed(4), +at.lng.toFixed(4)];
    added.push(k);
  }
  if (added.length) fs.writeFileSync(p("site/cities.js"), siteCitiesText(json("data/cities.json").cities.map(landPoint), centres));
  return { added, missing };
}

// A page build never stops here: a failure is printed (ingest/daily.js records the "home cities:" line) and the pages are still built.
export async function run(opts) {
  try {
    const { added, missing } = await addHomeCities(opts);
    if (added.length) console.log(`home cities added: ${added.join(", ")}`);
    if (missing.length) console.log(`home cities: no point for ${missing.join(", ")}`);
    return { added, missing };
  } catch (e) { console.log(`home cities: not checked (${e.message})`); return { added: [], missing: [] }; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await run();

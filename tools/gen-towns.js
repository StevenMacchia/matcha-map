// data/towns.json: US towns with matcha that are not among the 50 biggest places of their state (data/cities.json), so the finder knows them.
// The 50-a-state list stops at 124,000 people in California: Santa Monica, Berkeley, Palo Alto, Encinitas and Carlsbad were unknown, a brand
// whose bio says "Santa Monica, CA" had no home city, and a bare "Carlsbad" was read as Carlsbad, New Mexico (2026-12-31).
// The towns come from our own rows: data/shops.json (never a row Yelp touched) and data/events.json. n: rows; lat, lng: their median.
// Lookup only (ingest/lib/cities.js findCity): no page, coverage target or crawl is made from this file.
// Run: node tools/gen-towns.js
import fs from "node:fs";
import { loadCities, norm } from "../ingest/lib/cities.js";
import { yelpTouched } from "../ingest/lib/watchlist.js";

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return Math.round(s[Math.floor(s.length / 2)] * 1e4) / 1e4; };
export function townsFrom({ shops = [], events = [], cities = loadCities() } = {}) {
  const listed = new Set(cities.map((c) => `${norm(c.name)}|${c.state}`)), states = new Set(cities.map((c) => c.state)), out = new Map();
  const put = (r) => {
    const name = String(r.city || "").trim();
    if ((r.country || "US") !== "US" || !states.has(r.state) || r.lat == null || r.lng == null || r.approx) return;
    if (!/^[A-Z][A-Za-z.' -]{2,28}$/.test(name) || /\b(?:floor|suite|street|ave|mall|downtown|county)\b/i.test(name)) return;
    const k = `${norm(name)}|${r.state}`;
    if (listed.has(k) || /^(?:washington dc|manhattan|brooklyn|new york city)$/.test(norm(name))) return;
    const t = out.get(k) || { name, state: r.state, at: [] };
    t.at.push([+r.lat, +r.lng]); out.set(k, t);
  };
  for (const s of shops) if (!yelpTouched(s)) put(s);
  for (const e of events) put(e);
  return [...out.values()].map((t) => ({ name: t.name, state: t.state, lat: median(t.at.map((p) => p[0])), lng: median(t.at.map((p) => p[1])), n: t.at.length }))
    .sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
}
if (process.argv[1] && import.meta.url.endsWith("/tools/gen-towns.js") && /gen-towns\.js$/.test(process.argv[1])) {
  const read = (f, k) => { const j = JSON.parse(fs.readFileSync(f, "utf8")); return Array.isArray(j) ? j : j[k] || []; };
  const towns = townsFrom({ shops: read("data/shops.json", "shops"), events: read("data/events.json", "events") });
  fs.writeFileSync("data/towns.json", '{"towns":[\n' + towns.map((t) => JSON.stringify(t)).join(",\n") + "\n]}\n");
  console.log(`data/towns.json: ${towns.length} towns`);
}

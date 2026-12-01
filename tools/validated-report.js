// node tools/validated-report.js [--days 14] [--json]: what the publishing rule (ingest/lib/validated.js) keeps and drops in
// data/events.json, read-only. For all events, upcoming events and events starting in the next N days: total, validated, and the
// reason for the rest (unsure, projection, hashtag-only, search-only, model-read, unknown-evidence, no-place); the same split for
// the Triangle and for the 15 largest metros; and the upcoming events the map loses, by metro.
// Metros: the 15 largest US metropolitan statistical areas (Census Bureau population estimates; the set is stable, the order of the
// middle ranks moves between years, so the order here is approximate), each centred on its main city in data/cities.json; an event
// belongs to the nearest one within 40 miles (Dallas covers Fort Worth, San Francisco covers Oakland, not San Jose).
// The Triangle: tools/triangle-count.mjs's town list, in NC.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { whyNot, REASONS } from "../ingest/lib/validated.js";
import { TRIANGLE } from "./triangle-count.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MILES = 40;
const DAY = 86400000;

export function miles(a, b) {
  const r = (d) => (d * Math.PI) / 180, R = 3958.8;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const norm = (s) => String(s || "").toLowerCase().trim();
export const METROS15 = [["New York", "NY"], ["Los Angeles", "CA"], ["Chicago", "IL"], ["Dallas", "TX"], ["Houston", "TX"], ["Atlanta", "GA"], ["Washington", "DC"],
  ["Miami", "FL"], ["Philadelphia", "PA"], ["Phoenix", "AZ"], ["Boston", "MA"], ["Riverside", "CA"], ["San Francisco", "CA"], ["Detroit", "MI"], ["Seattle", "WA"]];
export function topMetros(cities) {
  const byName = new Map(cities.map((c) => [`${norm(c.name)}|${c.state}`, c]));
  return METROS15.map(([city, state]) => { const c = byName.get(`${norm(city)}|${state}`); return c ? { name: `${city}, ${state}`, lat: c.lat, lng: c.lng } : null; }).filter(Boolean);
}

const blank = () => ({ total: 0, validated: 0, ...Object.fromEntries(REASONS.map((r) => [r, 0])) });
const add = (row, e) => { row.total++; const w = whyNot(e); if (w) row[w]++; else row.validated++; };

export function report(events, { cities, now = new Date(), days = 14 } = {}) {
  const nowMs = new Date(now).getTime(), until = nowMs + days * DAY;
  const byName = new Map(cities.map((c) => [`${norm(c.name)}|${c.state}`, c]));
  const metros = topMetros(cities);
  const where = (e) => (typeof e.lat === "number" && typeof e.lng === "number" ? { lat: e.lat, lng: e.lng } : byName.get(`${norm(e.city)}|${e.state}`) || null);
  const metroOf = (e) => {
    const p = where(e);
    if (!p) return null;
    let best = null, d0 = Infinity;
    for (const m of metros) { const d = miles(p, m); if (d <= MILES && d < d0) { best = m; d0 = d; } }
    return best ? best.name : null;
  };
  const triangle = (e) => e.state === "NC" && TRIANGLE.includes(norm(e.city));
  const upcoming = (e) => e.status === "upcoming";
  const soon = (e) => upcoming(e) && Date.parse(e.start) <= until;
  const scopes = { all: () => true, upcoming, [`next ${days} days`]: soon };
  const out = { now: new Date(now).toISOString(), days, scopes: {}, triangle: {}, metros: {}, metroOrder: metros.map((m) => m.name) };
  for (const [name, f] of Object.entries(scopes)) {
    out.scopes[name] = blank(); out.triangle[name] = blank();
    for (const m of metros) (out.metros[m.name] = out.metros[m.name] || {})[name] = blank();
    for (const e of events.filter(f)) {
      add(out.scopes[name], e);
      if (triangle(e)) add(out.triangle[name], e);
      const m = metroOf(e);
      if (m) add(out.metros[m][name], e);
    }
  }
  return out;
}

const SHORT = { validated: "ok", unsure: "unsure", projection: "proj", "hashtag-only": "hashtag", "search-only": "search", "model-read": "model", "unknown-evidence": "unknown", "no-place": "noplace" };
function table(rows) {
  const cols = ["total", "validated", ...REASONS];
  const w = Math.max(...rows.map(([n]) => n.length), 10);
  const head = "".padEnd(w) + cols.map((c) => (SHORT[c] || c).padStart(8)).join("");
  return [head, ...rows.map(([n, r]) => n.padEnd(w) + cols.map((c) => String(r[c]).padStart(8)).join(""))].join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
  const events = JSON.parse(fs.readFileSync(path.join(ROOT, "data/events.json"), "utf8")).events;
  const cities = JSON.parse(fs.readFileSync(path.join(ROOT, "data/cities.json"), "utf8")).cities;
  const r = report(events, { cities, days: Number(arg("--days", 14)) });
  if (process.argv.includes("--json")) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }
  const scopes = Object.keys(r.scopes);
  console.log(`Publishing rule (ingest/lib/validated.js) over data/events.json, ${r.now.slice(0, 10)}. ok = validated; the rest by the first reason that fails.\n`);
  console.log(table(scopes.map((s) => [s, r.scopes[s]])) + "\n");
  console.log("The Triangle\n" + table(scopes.map((s) => [s, r.triangle[s]])) + "\n");
  for (const s of ["upcoming", scopes[2]]) console.log(`15 largest metros, ${s}\n` + table(r.metroOrder.map((m) => [m, r.metros[m][s]])) + "\n");
  const lost = r.metroOrder.map((m) => [m, r.metros[m].upcoming.total - r.metros[m].upcoming.validated, r.metros[m].upcoming.total]);
  console.log("Upcoming events the map loses today, by metro: " + lost.map(([m, l, t]) => `${m} ${l} of ${t}`).join("; ") + `; the Triangle ${r.triangle.upcoming.total - r.triangle.upcoming.validated} of ${r.triangle.upcoming.total}.`);
}

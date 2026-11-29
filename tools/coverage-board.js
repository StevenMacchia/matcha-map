// node tools/coverage-board.js [--json] [--no-write]: pop-up coverage against the target cities, the 15 largest cities of every state
// (data/cities.json, rank_in_state <= 15; 737 cities on 2026-11-29). For each: events within RADIUS_KM (all, upcoming, started in the last 30 days),
// distinct brands, shops within the radius and how many carry an Instagram handle, and the watch-list accounts assigned to the city (an account's own
// city and state, else its lat/lng). Prints the summary and writes data/coverage-board.json. The daily run's soft "coverage" step runs it before the
// report (ingest/daily.js), so docs/DAILY.md carries the "Coverage:" line and the ten biggest holes. Pure arithmetic over data/: no network, no model.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadCities, findCity } from "../ingest/lib/cities.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FILE = "data/coverage-board.json";
export const RADIUS_KM = 20;
export const TARGET_RANK = 15;
export const RECENT_DAYS = 30;
export const HOLES = 50;        // the largest target cities with HOLE_MAX or fewer upcoming pop-ups
export const HOLE_MAX = 3;

const toR = Math.PI / 180;
export function distKm(a, b) {
  const dl = (b.lat - a.lat) * toR, dg = (b.lng - a.lng) * toR;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dg / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h)));
}
const hasPoint = (o) => !!o && o.lat != null && o.lng != null && Number.isFinite(+o.lat) && Number.isFinite(+o.lng); // +null is 0: a missing point is not the Gulf of Guinea
export const targetCities = (cities = loadCities()) => cities.filter((c) => c.rank_in_state <= TARGET_RANK && hasPoint(c));

// A cheap spatial index: points bucketed by whole degrees, so every city scans only the nearby buckets (20 km is well under a degree).
function bucketize(points) {
  const m = new Map();
  for (const p of points) { if (!hasPoint(p)) continue; const k = `${Math.floor(+p.lat)}|${Math.floor(+p.lng)}`; (m.get(k) || m.set(k, []).get(k)).push(p); }
  return (c) => {
    const out = [];
    const la = Math.floor(c.lat), lo = Math.floor(c.lng);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of m.get(`${la + i}|${lo + j}`) || []) if (distKm(c, p) <= RADIUS_KM) out.push(p);
    return out;
  };
}

// The target city an account belongs to: its own city and state (rung 2 fills them from an event, a shop or a host), else the nearest target city
// within RADIUS_KM of its lat/lng. targets: a Set of the target city entries (findCity runs over them, so a non-target city falls through to the point).
// -> the city entry | null.
export function cityOfAccount(acc, targets, near = null) {
  if (acc.city && acc.state) { const c = findCity(acc.city, acc.state, [...targets]); if (c) return c; }
  if (!hasPoint(acc)) return null;
  const cands = near ? near(acc) : targets;
  let best = null, d = Infinity;
  for (const c of cands) { const k = distKm(c, acc); if (k <= RADIUS_KM && k < d) { best = c; d = k; } }
  return best;
}

// board({cities, events, shops, accounts, now}) -> the board. Pure.
export function buildBoard({ cities = loadCities(), events = [], shops = [], accounts = [], now = new Date() } = {}) {
  const targets = targetCities(cities);
  const today = new Date(now).toISOString().slice(0, 10);
  const since = new Date(new Date(now).getTime() - RECENT_DAYS * 86400000).toISOString().slice(0, 10);
  const evNear = bucketize(events.filter(hasPoint));
  const shopNear = bucketize(shops.filter((s) => hasPoint(s) && (s.country || "US") === "US"));
  const tset = new Set(targets), tNear = bucketize(targets);
  const watched = new Map();
  for (const a of accounts) {
    if (a.platform !== "instagram" || a.status === "dropped" || a.status === "unreadable") continue;
    const c = cityOfAccount(a, tset, tNear);
    if (c) (watched.get(c) || watched.set(c, []).get(c)).push(a.handle);
  }
  const rows = targets.map((c) => {
    const ev = evNear(c);
    const up = ev.filter((e) => e.status === "upcoming");
    const recent = ev.filter((e) => { const d = String(e.start || "").slice(0, 10); return d >= since && d <= today; });
    const sh = shopNear(c);
    return {
      name: c.name, state: c.state, slug: c.slug, pop: c.pop, rank_us: c.rank_us, rank_in_state: c.rank_in_state, lat: c.lat, lng: c.lng,
      events: { all: ev.length, upcoming: up.length, last30: recent.length },
      brands: new Set(ev.map((e) => String(e.brand || e.source_id || "").toLowerCase()).filter(Boolean)).size,
      shops: { total: sh.length, with_handle: sh.filter((s) => s.instagram).length },
      watched: (watched.get(c) || []).length,
    };
  });
  const states = [...new Set(targets.map((c) => c.state))].sort();
  const stateAny = new Set(rows.filter((r) => r.events.all > 0).map((r) => r.state));
  const stateUp = new Set(rows.filter((r) => r.events.upcoming > 0).map((r) => r.state));
  const holes = rows.filter((r) => r.events.upcoming <= HOLE_MAX).sort((a, b) => a.rank_us - b.rank_us).slice(0, HOLES);
  return {
    generated: new Date(now).toISOString(), radius_km: RADIUS_KM, target_rank: TARGET_RANK,
    summary: {
      target: rows.length, any_event: rows.filter((r) => r.events.all > 0).length, upcoming: rows.filter((r) => r.events.upcoming > 0).length,
      last30: rows.filter((r) => r.events.last30 > 0).length, with_shops: rows.filter((r) => r.shops.total > 0).length, with_watched: rows.filter((r) => r.watched > 0).length,
      states: states.length, states_any: stateAny.size, states_upcoming: stateUp.size, states_none: states.filter((s) => !stateAny.has(s)), states_no_upcoming: states.filter((s) => !stateUp.has(s)),
    },
    holes: holes.map((r) => ({ name: r.name, state: r.state, rank_us: r.rank_us, upcoming: r.events.upcoming, all: r.events.all, shops_with_handle: r.shops.with_handle, watched: r.watched })),
    cities: rows,
  };
}

const label = (r) => `${r.name}, ${r.state}`;
// The report's lines: "Coverage: N of 737 target cities have an upcoming pop-up" and the ten biggest holes. -> [line, line]
export function coverageLines(b, holes = 10) {
  if (!b?.summary) return [];
  const s = b.summary;
  const out = [`- Coverage: ${s.upcoming} of ${s.target} target cities have an upcoming pop-up (${s.any_event} have any, ${s.last30} one in the last ${RECENT_DAYS} days; ${s.states_any} of ${s.states} states covered${s.states_none.length ? `, none in ${s.states_none.join(" ")}` : ""})`];
  const h = (b.holes || []).slice(0, holes);
  if (h.length) out.push(`- Biggest holes (${HOLE_MAX} or fewer upcoming): ${h.map((r) => `${label(r)} ${r.upcoming}`).join(", ")}`);
  return out;
}

export function formatBoard(b) {
  const s = b.summary, L = [];
  L.push(`coverage board (${b.generated.slice(0, 16).replace("T", " ")}Z): ${s.target} target cities (rank_in_state <= ${b.target_rank}), events within ${b.radius_km} km`);
  L.push(`  with any event: ${s.any_event}; with an upcoming one: ${s.upcoming}; with one started in the last ${RECENT_DAYS} days: ${s.last30}`);
  L.push(`  with shops: ${s.with_shops}; with a watched account assigned: ${s.with_watched}`);
  L.push(`  states: ${s.states_any} of ${s.states} with any event, ${s.states_upcoming} with an upcoming one; none in: ${s.states_none.join(" ") || "-"}`);
  L.push(`  the ${HOLES} largest target cities with ${HOLE_MAX} or fewer upcoming (rank, city, upcoming/all events, shops with a handle, watched accounts):`);
  for (const r of b.holes) L.push(`    ${String(r.rank_us).padStart(4)}. ${label(r).padEnd(26)} ${r.upcoming}/${r.all}  shops+handle ${String(r.shops_with_handle).padStart(3)}  watched ${r.watched}`);
  return L.join("\n");
}

export function loadBoardInputs(root = ROOT) {
  const r = (f, fb) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); } catch { return fb; } };
  return { events: r("data/events.json", { events: [] }).events || [], shops: r("data/shops.json", { shops: [] }).shops || [], accounts: r("data/watchlist.json", { accounts: [] }).accounts || [] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const b = buildBoard({ ...loadBoardInputs(), now: new Date() });
  if (!argv.includes("--no-write")) { fs.writeFileSync(path.join(ROOT, FILE), JSON.stringify(b, null, 1) + "\n"); }
  if (argv.includes("--json")) console.log(JSON.stringify(b.summary));
  else { console.log(formatBoard(b)); console.log(coverageLines(b).join("\n")); if (!argv.includes("--no-write")) console.log(`wrote ${FILE}`); }
}

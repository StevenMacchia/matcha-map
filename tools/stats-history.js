// node tools/stats-history.js [--backfill] [--dry]: one row a day of what the pipeline finds -> data/stats-history.json, drawn by tools/gen-stats.js at /stats/.
// The daily run's soft "coverage" step runs it after tools/coverage-board.js (ingest/daily.js), then the page is drawn again so it holds today's row.
// Pure arithmetic over data/: no network, no model. Days are UTC dates, like the daily run's own.
//
// A row: { date, events, upcoming, new, coverage_upcoming, coverage_any, cities_upcoming, states_upcoming, by_source: { via: n }, late, late_by_source, seen_to }
//   new, by_source        events first seen that day, counted at that day's (last) run: the number in the "daily: <date> ... N new" commit
//   coverage_*            of the 737 target cities: with an upcoming pop-up, with any (tools/coverage-board.js); states_upcoming is out of its 51 states
//   cities_upcoming       distinct cities with an upcoming pop-up, the report's "Cities with an upcoming pop-up"
//   late, late_by_source  events first seen on the PREVIOUS run's day but after that run (the hourly watch goes on until midnight). They sit on the
//                         next row because a past row is never rewritten; daySeries() gives them back to their own day.
//   seen_to               the newest first_seen in the data at that run, so the next run can tell what is late
// A day with no daily run gets a row from the next run: new and by_source only, the rest null.
// Past rows are never rewritten. A second run on the same day replaces that day's row.
// --backfill (once, 2026-12-24) read the rows before that from the "daily: " commits on origin/main; it only ever adds days the file lacks.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildBoard, loadBoardInputs, FILE as BOARD_FILE } from "./coverage-board.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FILE = "data/stats-history.json";
const seenAt = (e) => String(e.first_seen || "");
const dayOf = (e) => seenAt(e).slice(0, 10);
const nextDay = (d) => new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
export const isRun = (r) => r.events != null;

// Which reader found an event. `via` is written since 2026-12-02; before that only a source id like "mato:x" says.
export function viaOf(e, known) {
  const v = e.via || (known && known.get(e.id));
  if (v) return v;
  const m = /^(mato|eventbrite|hashtag|allevents|luma|meetup|dostuff):/.exec(String(e.source_id || ""));
  return m ? m[1] : "unrecorded";
}
function countBy(events, known) {
  const n = {};
  for (const e of events) { const v = viaOf(e, known); n[v] = (n[v] || 0) + 1; }
  return Object.fromEntries(Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

// The rows a run on `date` adds after `rows` (all before `date`): one for each day without a run, then its own. Pure.
export function rowsFor({ rows, date, events, summary, known }) {
  const past = rows.filter((r) => r.date < date);
  const prev = past.filter(isRun).pop();
  const out = [];
  const last = past[past.length - 1];
  if (last) for (let d = nextDay(last.date); d < date; d = nextDay(d)) {
    const found = events.filter((e) => dayOf(e) === d);
    out.push({ date: d, events: null, upcoming: null, new: found.length, coverage_upcoming: null, coverage_any: null, cities_upcoming: null, states_upcoming: null, by_source: countBy(found, known) });
  }
  const up = events.filter((e) => e.status === "upcoming"), found = events.filter((e) => dayOf(e) === date);
  const late = prev ? events.filter((e) => dayOf(e) === prev.date && seenAt(e) > prev.seen_to) : [];
  out.push({
    date, events: events.length, upcoming: up.length, new: found.length,
    coverage_upcoming: summary.upcoming, coverage_any: summary.any_event,
    cities_upcoming: new Set(up.filter((e) => e.city).map((e) => `${String(e.city).toLowerCase()}|${String(e.state || "").toUpperCase()}`)).size,
    states_upcoming: summary.states_upcoming, by_source: countBy(found, known),
    late: late.length, late_by_source: countBy(late, known), seen_to: events.map(seenAt).sort().pop() || "",
  });
  return out;
}
export const addRun = (rows, run) => [...rows.filter((r) => r.date < run.date), ...rowsFor({ rows, ...run })];

// Every day with its late finds given back: [{ row, found, by }], found = new + the late count the next run recorded for it.
export function daySeries(rows) {
  const runs = rows.filter(isRun);
  const lateOf = new Map(runs.slice(1).map((r, i) => [runs[i].date, r]));
  return rows.map((row) => {
    const l = lateOf.get(row.date), by = { ...row.by_source };
    for (const [k, n] of Object.entries((l && l.late_by_source) || {})) by[k] = (by[k] || 0) + n;
    return { row, found: row.new + ((l && l.late) || 0), by };
  });
}

export function load(root = ROOT) { try { return JSON.parse(fs.readFileSync(path.join(root, FILE), "utf8")).rows || []; } catch (e) { if (e.code === "ENOENT") return []; throw e; } }
export const serialize = (rows) => `{ "rows": [\n${rows.map((r) => " " + JSON.stringify(r)).join(",\n")}\n] }\n`;

// The run's own row, from data/events.json and the board the step before just wrote.
export function run({ root = ROOT, now = new Date(), dry = false } = {}) {
  const events = loadBoardInputs(root).events;
  if (!events.length) throw new Error("data/events.json holds no events");
  const board = JSON.parse(fs.readFileSync(path.join(root, BOARD_FILE), "utf8"));
  const rows = load(root), date = new Date(now).toISOString().slice(0, 10);
  if (rows.length && rows[rows.length - 1].date > date) throw new Error(`the newest row is ${rows[rows.length - 1].date}, after ${date}`);
  const next = addRun(rows, { date, events, summary: board.summary });
  if (!dry) fs.writeFileSync(path.join(root, FILE), serialize(next));
  return next;
}

// The last daily commit of each day on origin/main, oldest first. The coverage numbers are counted again from that commit's events, since the board
// file is younger than the first runs and some runs skipped its step; on every day it was fresh the two agree.
function backfill(root = ROOT) {
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 29 });
  const last = new Map();
  for (const l of git("log", "--format=%H|%aI|%s", "origin/main").split("\n")) {
    const m = /^(\w+)\|(\S+)\|daily: (\d{4}-\d{2}-\d{2}) (\d+) events, (\d+) upcoming, (\d+) new/.exec(l);
    if (m && !last.has(m[3])) last.set(m[3], { sha: m[1], at: m[2], date: m[3], said: [+m[4], +m[5], +m[6]] });
  }
  const runs = [...last.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const known = new Map();
  for (const r of runs) { r.events = JSON.parse(git("show", `${r.sha}:data/events.json`)).events; for (const e of r.events) if (e.via) known.set(e.id, e.via); }
  let rows = [];
  for (const r of runs) {
    rows = addRun(rows, { date: r.date, events: r.events, summary: buildBoard({ events: r.events, now: r.at }).summary, known });
    const w = rows[rows.length - 1];
    if (String([w.events, w.upcoming, w.new]) !== String(r.said)) throw new Error(`${r.date}: counted ${[w.events, w.upcoming, w.new]}, the commit says ${r.said}`);
  }
  const have = load(root), dates = new Set(have.map((r) => r.date));
  return [...have, ...rows.filter((r) => !dates.has(r.date))].sort((a, b) => (a.date < b.date ? -1 : 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dry = process.argv.includes("--dry");
  let rows;
  if (process.argv.includes("--backfill")) { rows = backfill(); if (!dry) fs.writeFileSync(path.join(ROOT, FILE), serialize(rows)); }
  else rows = run({ dry });
  const t = rows[rows.length - 1];
  console.log(`stats history: ${rows.length} days, ${rows[0].date} to ${t.date}; ${t.new} new, ${t.upcoming} upcoming${dry ? " (dry)" : ` -> ${FILE}`}`);
}

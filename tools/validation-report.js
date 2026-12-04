// node tools/validation-report.js [--list] [--write] [--data <dir>]: classify every event in data/events.json the way the writer does
// (ingest/lib/validate.js) and report what the publish gate keeps and what it holds, by kind and by reason. Without --write nothing is
// written; with --write the gated data/events.json, site/data/events.json and today's review file are written (docs/VALIDATION.md).
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readEvents, writeEvents, computeStatus, keepEvent, readOverridesFile } from "../ingest/lib/write.js";
import { gateEvents } from "../ingest/lib/validate.js";
import { mergeDuplicateEvents } from "../ingest/lib/dedupe.js";

// report({dataDir, now}) -> {all, kept, upcoming, publish, held}: the gate as the writer runs it, with the hand validations of
// <dataDir>/overrides.json (accuracy-audit cause 13: the report left them out, so 6b3b94dd29a8 showed held though validated by hand).
export function report({ dataDir = "data", now = new Date() } = {}) {
  const all = readEvents(path.join(dataDir, "events.json"));
  const kept = all.filter((e) => keepEvent(e)); // the writer's own drops first (data/overrides.json, the noise rules), as mergeEvents applies them
  const up = (e) => computeStatus(e, now) === "upcoming";
  const dd = mergeDuplicateEvents(kept); // one event read from several sources folds into one row, as mergeEvents does
  const g = gateEvents(dd.events, { now, overrides: readOverridesFile(path.join(dataDir, "overrides.json")) });
  // publish: the validated ones (the map's pins). held: the rest, by reason: since 2026-12-03 an unvalidated event is written and listed
  // on the pages unconfirmed (it carries its hold), and one nobody can go to is not written at all.
  const ids = new Set(g.publish.map((e) => e.id));
  const held = [...g.publish.filter((e) => e.hold).map((e) => ({ event: e, reason: e.hold })), ...g.held.filter((h) => !ids.has(h.event.id))];
  return { all, kept, merged: dd.merged.filter((m) => up(kept.find((e) => e.id === m.dropped))).length, upcoming: kept.filter(up).length, publish: g.publish.filter((e) => !e.hold && up(e)), held: held.filter((h) => up(h.event)) };
}

const count = (xs, f) => Object.entries(xs.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);

function main() {
  const now = new Date();
  const i = process.argv.indexOf("--data");
  const dataDir = i > 0 ? process.argv[i + 1] : "data";
  const r = report({ dataDir, now });
  console.log(`events ${r.all.length} (${r.all.length - r.kept.length} dropped by data/overrides.json or the noise rules), ${r.kept.length} kept, upcoming ${r.upcoming} (${r.merged} folded into another source's row)`);
  console.log(`published upcoming ${r.publish.length}: ${count(r.publish, (e) => e.validated_by).map(([k, n]) => `${n} ${k}`).join(", ")}`);
  console.log(`not validated upcoming ${r.held.length} (on the pages unconfirmed, off the pins; not-public ones not written):`);
  for (const [k, n] of count(r.held, (h) => h.reason)) console.log(`  ${n}  ${k}`);
  if (process.argv.includes("--list")) for (const h of [...r.held].sort((a, b) => String(a.event.start).localeCompare(String(b.event.start)))) console.log(`${h.event.id} ${String(h.event.start).slice(0, 16)} ${String(h.event.brand).slice(0, 24).padEnd(24)} ${String(h.event.source_id).slice(0, 26).padEnd(26)} ${h.reason.slice(0, 40)} ${h.event.source_url}`);
  if (process.argv.includes("--write")) { writeEvents(r.kept, { now, dataPath: path.join(dataDir, "events.json") }); console.log("wrote the gated events, the site copy and today's review file"); }
  else console.log("(nothing written; --write applies it)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();

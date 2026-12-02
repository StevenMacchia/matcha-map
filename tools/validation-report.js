// node tools/validation-report.js [--list] [--write]: classify every event in data/events.json the way the writer does (ingest/lib/validate.js) and
// report what the publish gate keeps and what it holds, by kind and by reason. Without --write nothing is written; with --write the
// gated data/events.json, site/data/events.json and today's review file are written (the one-off migration, docs/VALIDATION.md).

import { readEvents, writeEvents, computeStatus, keepEvent } from "../ingest/lib/write.js";
import { gateEvents } from "../ingest/lib/validate.js";

const write = process.argv.includes("--write");
const now = new Date();
// the writer's own drops first (data/overrides.json, the noise rules), as mergeEvents applies them
const all = readEvents();
const events = all.filter((e) => keepEvent(e));
const up = (e) => computeStatus(e, now) === "upcoming";
const g = gateEvents(events, { now });
const count = (xs, f) => Object.entries(xs.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
const pub = g.publish.filter(up);
const held = g.held.filter((h) => up(h.event));
console.log(`events ${all.length} (${all.length - events.length} dropped by data/overrides.json or the noise rules), ${events.length} kept, upcoming ${events.filter(up).length}`);
console.log(`published upcoming ${pub.length}: ${count(pub, (e) => e.validated_by).map(([k, n]) => `${n} ${k}`).join(", ")}`);
console.log(`held upcoming ${held.length}:`);
for (const [k, n] of count(held, (h) => h.reason)) console.log(`  ${n}  ${k}`);
if (process.argv.includes("--list")) for (const h of held.sort((a, b) => String(a.event.start).localeCompare(String(b.event.start)))) console.log(`${h.event.id} ${String(h.event.start).slice(0, 16)} ${String(h.event.brand).slice(0, 24).padEnd(24)} ${String(h.event.source_id).slice(0, 26).padEnd(26)} ${h.reason.slice(0, 40)} ${h.event.source_url}`);
if (write) { writeEvents(events, { now }); console.log("wrote data/events.json, site/data/events.json and today's review file"); }
else console.log("(nothing written; --write applies it)");

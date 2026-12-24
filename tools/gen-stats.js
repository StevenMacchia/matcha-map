// node tools/gen-stats.js (the last step of `npm run pages`; the daily run draws it again after its coverage step): site/stats/index.html, "What the map finds".
// Four charts as inline SVG and a table, drawn at build time from data/stats-history.json (tools/stats-history.js) and data/coverage-board.json.
// No script, no inline style (the page's CSP refuses both): colors come from classes in site/stats.css, hover detail is CSS and <title>.
// noindex and off the sitemap: it is for the owner, linked from the About box and docs/DAILY.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "./site-url.js";
import { shell, esc } from "./gen-pages.js";
import { load, daySeries, isRun } from "./stats-history.js";
import { FILE as BOARD_FILE } from "./coverage-board.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = "site/stats/index.html";
export const DAYS = 60;
export const TABLE_ROWS = 14;
// Bottom of the stack first. One hue per kind of reader, a dark and a light step inside it: Instagram azuki and pink, event finders green and teal,
// calendars and sites amber, searches blue. Any other `via` (manual, meetup, website, unrecorded...) is "Other".
export const SOURCES = [["graph", "Instagram accounts"], ["hashtag", "Instagram hashtags"], ["mato", "ma.to"], ["eventbrite", "Eventbrite"], ["allevents", "AllEvents"], ["luma", "Luma"], ["markets", "Market calendars"], ["ics", "Calendar feeds"], ["ownsites", "Brands' own sites"], ["sweep", "Daily sweep"], ["roundups", "Local roundups"], ["other", "Other"]];
// Days whose number needs a word, shown while the day is on the chart. Dec 2: counted from that run's data/events.json.
const NOTES = { "2026-12-02": "Dec 2 read older posts again: 164 of its 338 had already happened." };
// Dec 12 against Dec 13: 390 events left data/events.json, 363 of them kind "venue", with the rule that a post's own words must say matcha (5c607dad7b).
const UP_NOTES = { "2026-12-13": "From Dec 13 a venue's post must say matcha to count; 390 listings came off." };

const W = 340, H = 190, L = 32, R = 8, T = 22, B = 24, PW = W - L - R, PH = H - T - B;
const n1 = (v) => String(Math.round(v * 10) / 10);
const num = (v) => Number(v).toLocaleString("en-US");
const day = (d) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(d + "T12:00:00Z"));
const pct = (a, b) => Math.round((a / b) * 100);
// The smallest round axis top over v that splits into `parts` whole steps.
export function niceTop(v, parts = 4) {
  for (let p = 1; ; p *= 10) for (const m of [1, 1.5, 2, 2.5, 5]) { const step = m * p; if (Number.isInteger(step) && step * parts >= v) return step * parts; }
}
export function grouped(by) {
  const out = Object.fromEntries(SOURCES.map(([k]) => [k, 0]));
  for (const [k, n] of Object.entries(by || {})) out[k in out ? k : "other"] += n;
  return out;
}

const svg = (label, body, h = H) => `<svg class="st-svg" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">\n${body}\n</svg>`;
const yAxis = (top, parts, fmt = num) => Array.from({ length: parts + 1 }, (_, i) => { const y = n1(T + PH - (PH * i) / parts); return `<line class="${i ? "st-grid" : "st-base"}" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text x="${L - 5}" y="${n1(+y + 4)}" text-anchor="end">${fmt((top * i) / parts)}</text>`; }).join("");
// First and last day and up to two between, never closer than 60 units.
function xAxis(dates, xOf) {
  const n = dates.length, k = Math.min(4, n), at = [...new Set(Array.from({ length: k }, (_, i) => Math.round((i * (n - 1)) / Math.max(1, k - 1))))];
  return at.map((i) => `<text x="${n1(xOf(i))}" y="${H - 6}" text-anchor="${n > 1 && i === 0 ? "start" : n > 1 && i === n - 1 ? "end" : "middle"}">${day(dates[i])}</text>`).join("");
}
// One hover band per day: a guide line and its text above the plot, shown by CSS; <title> holds the long form.
function hits(items, xOf, band) {
  return items.map((it, i) => {
    const x = xOf(i), half = it.tip.length * 3.5, tx = Math.min(W - half, Math.max(half, x)); // the words stay inside the chart
    return `<g class="st-hit"><title>${esc(it.title)}</title><rect x="${n1(x - band / 2)}" y="${T}" width="${n1(band)}" height="${PH}"/><line x1="${n1(x)}" x2="${n1(x)}" y1="${T}" y2="${T + PH}"/><text x="${n1(tx)}" y="13" text-anchor="middle">${esc(it.tip)}</text></g>`;
  }).join("\n");
}

function foundChart(days) {
  const n = days.length, band = PW / n, bw = Math.min(24, Math.max(2, band - (band > 8 ? 2 : 1))), xOf = (i) => L + band * (i + 0.5);
  const tot = days.map((d) => d.found), desc = [...tot].sort((a, b) => b - a);
  // One day more than twice any other would flatten the rest: the axis stops at the others and that bar is cut, marked and numbered.
  const cut = desc.length > 1 && desc[1] > 0 && desc[0] > 2 * desc[1], top = niceTop(Math.max(1, cut ? desc[1] : desc[0]));
  const bars = days.map((d, i) => {
    const g = grouped(d.by), x = n1(xOf(i) - bw / 2);
    let at = 0, out = "";
    for (const [k] of SOURCES) {
      const from = Math.min(top, at), to = Math.min(top, at + g[k]);
      at += g[k];
      if (to <= from) continue;
      const h = ((to - from) / top) * PH, gap = h > 4 && from > 0 ? 1 : 0;
      out += `<rect class="sv-${k}" x="${x}" y="${n1(T + PH - (to / top) * PH)}" width="${n1(bw)}" height="${n1(h - gap)}"/>`;
    }
    if (d.found > top) out += `<path class="st-cut" d="M${n1(xOf(i) - bw / 2 - 2)} ${T + 12}l${n1(bw + 4)} -5"/><text class="st-val" x="${n1(xOf(i) + bw / 2 + 4)}" y="${T + 11}">${num(d.found)}</text>`;
    return out;
  }).join("\n");
  const items = days.map((d) => { const g = grouped(d.by); return { tip: `${day(d.row.date)}: ${num(d.found)} found`, title: `${day(d.row.date)}: ${num(d.found)} found. ${SOURCES.filter(([k]) => g[k]).map(([k, t]) => `${t} ${g[k]}`).join(", ")}` }; });
  return svg(`New pop-ups found per day, ${day(days[0].row.date)} to ${day(days[n - 1].row.date)}, stacked by source`, [yAxis(top, 4), bars, xAxis(days.map((d) => d.row.date), xOf), hits(items, xOf, band)].join("\n"));
}

// series: [{ cls, of(row) -> number }]; rows without a run have no point, the line passes over them.
function lineChart(label, rows, series, top, fmt, tip, title, endText) {
  const t0 = Date.parse(rows[0].date), span = Math.max(1, (Date.parse(rows[rows.length - 1].date) - t0) / 864e5), end = W - R - (endText ? 32 : 4);
  const xd = (r) => L + 4 + ((Date.parse(r.date) - t0) / 864e5 / span) * (end - L - 4), y = (v) => T + PH - (v / top) * PH;
  const runs = rows.filter(isRun);
  const marks = series.map((s) => {
    const pts = runs.map((r) => [xd(r), y(s.of(r))]), [lx, ly] = pts[pts.length - 1];
    return `<polyline class="st-line ${s.cls}" points="${pts.map((p) => p.map(n1).join(",")).join(" ")}"/>${pts.slice(0, -1).map((p) => `<circle class="${s.cls}" cx="${n1(p[0])}" cy="${n1(p[1])}" r="1.8"/>`).join("")}<circle class="st-end ${s.cls}" cx="${n1(lx)}" cy="${n1(ly)}" r="4.5"/>${endText ? `<text class="st-val" x="${n1(lx + 7)}" y="${n1(ly + 4)}">${endText(s.of(runs[runs.length - 1]))}</text>` : ""}`;
  }).join("\n");
  const items = runs.map((r) => ({ tip: tip(r), title: title(r) })), xs = runs.map(xd);
  return svg(label, [yAxis(top, 4, fmt), marks, xAxis(rows.map((r) => r.date), (i) => xd(rows[i])), hits(items, (i) => xs[i], (end - L) / span)].join("\n"));
}

function holesChart(holes) {
  const rowH = 24, x0 = 128, top = Math.max(1, ...holes.map((h) => h.upcoming)), w = W - x0 - 24, h = holes.length * rowH + 4;
  return svg("Upcoming pop-ups in the ten biggest target cities with three or fewer", `<line class="st-base" x1="${x0}" x2="${x0}" y1="0" y2="${h}"/>\n` + holes.map((c, i) => {
    const y = i * rowH + 2, bw = (c.upcoming / top) * w, name = `${c.name}, ${c.state}`;
    return `<g><title>${esc(`${name}: ${c.upcoming} upcoming, ${c.all} ever, ${c.watched} accounts watched`)}</title><text x="${x0 - 8}" y="${y + 16}" text-anchor="end">${esc(name)}</text>${c.upcoming ? `<path class="sv-hole" d="M${x0} ${y + 4}h${n1(bw - 4)}q4 0 4 4v6q0 4 -4 4h-${n1(bw - 4)}z"/>` : ""}<text class="st-val" x="${n1(x0 + bw + 7)}" y="${y + 16}">${c.upcoming}</text></g>`;
  }).join("\n"), h);
}

const legend = (items) => `<ul class="st-key">${items.map(([cls, t, v]) => `<li><svg viewBox="0 0 10 10" aria-hidden="true"><rect class="${cls}" width="10" height="10" rx="3"/></svg>${esc(t)} <b>${esc(v)}</b></li>`).join("")}</ul>`;
const card = (title, line, inner) => `<section class="st-card">\n<h2>${esc(title)}</h2>\n<p class="st-line1">${esc(line)}</p>\n${inner}\n</section>`;

export function statsPage(rows, board) {
  const days = daySeries(rows).slice(-DAYS), shown = days.map((d) => d.row), last = shown.filter(isRun).pop();
  if (!last) throw new Error("data/stats-history.json holds no run");
  const target = board.summary.target, states = board.summary.states, runs = shown.filter(isRun);
  const sum = grouped({});
  for (const d of days) for (const [k, n] of Object.entries(grouped(d.by))) sum[k] += n;
  const total = days.reduce((a, d) => a + d.found, 0), newest = days[days.length - 1];
  const holes = (board.holes || []).slice(0, 10), empty = holes.filter((h) => !h.upcoming).length;
  const notes = (o) => shown.map((r) => o[r.date]).filter(Boolean).map((t) => `\n<p class="st-note">${esc(t)}</p>`).join("");
  const v = (x) => (x == null ? "–" : num(x));
  const lead = "New pop-ups found each day, how many are on the map, and where the gaps are.";
  const body = `<h1>What the map finds</h1>
<p class="pg-lead">${lead}</p>
<div class="st-grid2">
${card("New pop-ups found per day", `${num(total)} found since ${day(shown[0].date)}, ${num(newest.found)} on ${day(newest.row.date)}.`, `${foundChart(days)}\n${legend(SOURCES.map(([k, t]) => ["sv-" + k, t, num(sum[k])]))}${notes(NOTES)}`)}
${card("Upcoming pop-ups on the map", `${num(last.upcoming)} on ${day(last.date)}. The high was ${num(Math.max(...runs.map((r) => r.upcoming)))}.`, lineChart("Upcoming pop-ups on the map per day", shown, [{ cls: "sl-up", of: (r) => r.upcoming }], niceTop(Math.max(...runs.map((r) => r.upcoming))), num, (r) => `${day(r.date)}: ${num(r.upcoming)} upcoming`, (r) => `${day(r.date)}: ${num(r.upcoming)} upcoming of ${num(r.events)} events`, num) + notes(UP_NOTES))}
${card("Cities and states covered", `${num(last.coverage_upcoming)} of ${target} target cities have an upcoming pop-up.`, `${lineChart(`Share of ${target} target cities and ${states} states covered per day`, shown, [{ cls: "sl-states", of: (r) => (r.states_upcoming / states) * 100 }, { cls: "sl-any", of: (r) => (r.coverage_any / target) * 100 }, { cls: "sl-up", of: (r) => (r.coverage_upcoming / target) * 100 }], 100, (x) => `${x}%`, (r) => `${day(r.date)}: ${r.coverage_upcoming} upcoming, ${r.coverage_any} any, ${r.states_upcoming} states`, (r) => `${day(r.date)}: ${r.coverage_upcoming} cities with an upcoming pop-up (${pct(r.coverage_upcoming, target)}%), ${r.coverage_any} with any (${pct(r.coverage_any, target)}%), ${r.states_upcoming} of ${states} states with an upcoming one (${pct(r.states_upcoming, states)}%)`, (x) => `${Math.round(x)}%`)}\n${legend([["sl-states", "States, upcoming", `${last.states_upcoming} of ${states}`], ["sl-any", "Cities, any so far", `${last.coverage_any} of ${target}`], ["sl-up", "Cities, upcoming", `${last.coverage_upcoming} of ${target}`]])}`)}
${card("Ten biggest gaps", `The largest cities with three or fewer coming up on ${day(board.generated.slice(0, 10))}. ${empty} have none.`, holesChart(holes))}
</div>
<section class="st-card st-table">
<h2>The last ${Math.min(TABLE_ROWS, days.length)} days</h2>
<table>
<thead><tr><th scope="col">Day</th><th scope="col">New</th><th scope="col">Later</th><th scope="col">Up&shy;coming</th><th scope="col">Cities</th><th scope="col">States</th></tr></thead>
<tbody>
${days.slice(-TABLE_ROWS).reverse().map((d) => `<tr data-day="${d.row.date}"><th scope="row">${day(d.row.date)}</th>${[d.row.new, d.found - d.row.new, d.row.upcoming, d.row.coverage_upcoming, d.row.states_upcoming].map((x) => `<td>${v(x)}</td>`).join("")}</tr>`).join("\n")}
</tbody>
</table>
<p class="st-note">New is the count at that day's run; Later was found after it. Cities and States have an upcoming pop-up. A dash means no daily run. Days are UTC.</p>
</section>`;
  return shell({ title: "What the map finds | Matcha Map", desc: lead, canonical: `${SITE_URL}/stats/`, body, noindex: true })
    .replace('<body class="pg">', '<body class="pg st">').replace("</head>", '<link rel="stylesheet" href="/stats.css">\n</head>');
}

export function run({ root = ROOT } = {}) {
  const html = statsPage(load(root), JSON.parse(fs.readFileSync(path.join(root, BOARD_FILE), "utf8")));
  fs.mkdirSync(path.dirname(path.join(root, OUT)), { recursive: true });
  fs.writeFileSync(path.join(root, OUT), html);
  console.log(`stats page: ${(html.length / 1024).toFixed(1)} KB -> ${OUT}`);
  return html;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();

// /stats/ "What the map finds": data/stats-history.json (tools/stats-history.js) and the page drawn from it (tools/gen-stats.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load, addRun, daySeries, isRun, serialize } from "../tools/stats-history.js";
import { statsPage, grouped, niceTop, SOURCES, TABLE_ROWS } from "../tools/gen-stats.js";
import { rowsUnion, classify, stateKind } from "../tools/sync-checkout.js";
import { COMMIT_PATHS } from "../ingest/daily.js";

const rows = load(), page = fs.readFileSync("site/stats/index.html", "utf8");
const ev = (id, at, o = {}) => ({ id, first_seen: at, status: "upcoming", city: "Raleigh", state: "NC", via: "graph", ...o });
const SUM = { upcoming: 5, any_event: 9, states_upcoming: 3 };

test("history: dates go up by one day, none twice, and each day's sources add up to its count", () => {
  assert.ok(rows.length >= 29);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (i) assert.equal(Date.parse(r.date) - Date.parse(rows[i - 1].date), 864e5, `${rows[i - 1].date} then ${r.date}`);
    assert.equal(Object.values(r.by_source).reduce((a, b) => a + b, 0), r.new, r.date);
    if (isRun(r)) assert.equal(Object.values(r.late_by_source).reduce((a, b) => a + b, 0), r.late, r.date);
  }
});

test("a run adds its row, fills days without a run, counts late finds, and leaves past rows alone", () => {
  const day1 = [ev("a", "2026-12-01T10:00:00Z"), ev("b", "2026-12-01T11:00:00Z", { via: "mato" })];
  const one = addRun([], { date: "2026-12-01", events: day1, summary: SUM });
  const day3 = [...day1, ev("c", "2026-12-01T20:00:00Z"), ev("d", "2026-12-02T09:00:00Z"), ev("e", "2026-12-03T09:00:00Z", { status: "past" })];
  const three = addRun(one, { date: "2026-12-03", events: day3, summary: SUM });
  assert.deepEqual(three.map((r) => [r.date, r.new, r.events, r.late]), [["2026-12-01", 2, 2, 0], ["2026-12-02", 1, null, undefined], ["2026-12-03", 1, 5, 1]]);
  assert.deepEqual(three[0], one[0]);
  assert.deepEqual(daySeries(three).map((d) => d.found), [3, 1, 1]);
  assert.deepEqual(daySeries(three)[0].by, { graph: 2, mato: 1 });
  assert.equal(three[2].cities_upcoming, 1);
  const again = addRun(three, { date: "2026-12-03", events: [...day3, ev("f", "2026-12-03T18:00:00Z")], summary: SUM }); // a second run that day
  assert.deepEqual(again.slice(0, 2), three.slice(0, 2));
  assert.equal(again.length, 3);
  assert.equal(again[2].new, 2);
});

test("the page: four charts, noindex, off the sitemap, the static pages' policy, nothing inline", () => {
  assert.equal(page, statsPage(rows, JSON.parse(fs.readFileSync("data/coverage-board.json", "utf8"))), "run npm run stats");
  assert.equal((page.match(/<svg class="st-svg"/g) || []).length, 4);
  assert.match(page, /<meta name="robots" content="noindex,follow">/);
  for (const f of fs.readdirSync("site").filter((n) => /^sitemap.*\.xml$/.test(n))) assert.ok(!fs.readFileSync(`site/${f}`, "utf8").includes("/stats/"), f);
  const csp = (h) => /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(h)[1];
  assert.equal(csp(page), csp(fs.readFileSync("site/state/index.html", "utf8")));
  assert.ok(!/ style=| on[a-z]+=|<style|<script>/.test(page));
  assert.ok(/<p class="pg-lead">([^<]+)</.exec(page)[1].split(/\s+/).length <= 20);
  const css = fs.readFileSync("site/stats.css", "utf8");
  for (const [k] of SOURCES) assert.ok(css.includes(`.sv-${k} {`) && css.split(`--s-${k}:`).length === 3, `${k} has a light and a dark color`);
  assert.ok(!/NaN|undefined|Infinity/.test(page));
});

test("every number in the table is the history row's", () => {
  const got = [...page.matchAll(/<tr data-day="([^"]+)">(.*?)<\/tr>/g)].map((m) => [m[1], ...[...m[2].matchAll(/<td>([^<]*)<\/td>/g)].map((c) => (c[1] === "–" ? null : Number(c[1].replace(/,/g, ""))))]);
  const runs = rows.filter(isRun), late = (r) => (isRun(r) && (runs[runs.indexOf(r) + 1] || {}).late) || 0;
  assert.deepEqual(got, rows.slice(-TABLE_ROWS).reverse().map((r) => [r.date, r.new, late(r), r.upcoming, r.coverage_upcoming, r.states_upcoming]));
});

test("sources: an unlisted via is Other; the axis top is a round number over the data", () => {
  const g = grouped({ graph: 2, manual: 3, meetup: 1 });
  assert.equal(g.graph, 2); assert.equal(g.other, 4);
  assert.deepEqual([niceTop(1), niceTop(87), niceTop(145), niceTop(516)], [4, 100, 200, 600]);
});

test("the daily run carries both files, and a resync neither stops on them nor rewrites a past row", () => {
  for (const p of ["data/stats-history.json", "site/stats"]) assert.ok(COMMIT_PATHS.includes(p), p);
  assert.equal(classify("site/stats/index.html"), "generated");
  assert.equal(stateKind("data/stats-history.json"), "rows");
  const r = (date, n, seen_to) => ({ date, new: n, seen_to });
  const u = JSON.parse(rowsUnion(serialize([r("2026-12-01", 9, "z"), r("2026-12-02", 5, "b"), r("2026-12-03", 1, "c")]), serialize([r("2026-12-01", 1, "a"), r("2026-12-02", 2, "a")])));
  assert.deepEqual(u.rows.map((x) => x.new), [1, 5, 1]);
});

test("the About box links the page", () => assert.match(fs.readFileSync("site/index.html", "utf8"), /<dialog id="about"[\s\S]*?<a href="\/stats\/">What the map finds<\/a>[\s\S]*?<\/dialog>/));

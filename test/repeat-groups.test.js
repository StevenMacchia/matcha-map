// Weekly repeats in the list (site/app.js; design wave 3, finding 7): a brand that posts the same weekly pop-up as separate
// dates showed 10 identical rows. Same handle, same venue, same start time, 7 or 14 days apart, 3 or more: one row that
// carries it.series = { every, step, until, dates } for cards.js. The block runs here in a sandbox.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function load() {
  const a = APP.indexOf("  // ---------- weekly repeats (pure;"), b = APP.indexOf("  // ---------- end of the weekly repeats ----------");
  assert.ok(a > 0 && b > a, "the weekly repeats block is where the test expects it");
  const ctx = {};
  vm.runInNewContext(APP.slice(a, b) + "\nthis.repeatGroups = repeatGroups;", ctx);
  return ctx.repeatGroups;
}
const repeatGroups = load();
const it = (id, start, o = {}) => ({ key: "e:" + id, data: { id, handle: "matchamootea", venue: "Royal Palms Shuffleboard Club", start, ...o } });
// the matchamootea run on 2026-12-13: gaps of 7 and 14 days, one time zone change in March
const MOO = ["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27", "2027-01-10", "2027-01-24", "2027-01-31", "2027-02-07", "2027-02-21", "2027-03-07"]
  .map((d, i) => it("m" + i, d + "T10:00:00-06:00"));
const plain = (x) => JSON.parse(JSON.stringify(x));

test("a weekly run becomes one row at its first date, with the series seam", () => {
  const list = [it("o1", "2026-12-13T12:00:00-06:00", { handle: "other" }), ...MOO];
  const r = repeatGroups(list, null);
  assert.deepEqual(r.list.map((x) => x.data.id), ["o1", "m0"]);
  assert.equal(r.n["e:m0"], 10);
  assert.deepEqual(plain(MOO[0].series), { every: "Sun", step: 7, until: "2027-03-07", dates: MOO.map((x) => x.data.start.slice(0, 10)) });
  assert.equal(list[0].series, undefined, "a one-off carries nothing");
});

test("the open card's date leads its run, so ?event= to any date still finds its row", () => {
  const list = MOO.map((x) => ({ key: x.key, data: x.data }));
  const r = repeatGroups(list, "e:m4");
  assert.deepEqual(r.list.map((x) => x.data.id), ["m4"]);
  assert.equal(r.n["e:m4"], 10);
  assert.equal(r.list[0].series.until, "2027-03-07");
});

test("never merged: another handle, another start time, another venue, fewer than 3, a gap that is not 7 or 14", () => {
  const two = [it("a", "2026-12-06T10:00:00-06:00"), it("b", "2026-12-13T10:00:00-06:00")];
  assert.equal(repeatGroups(two, null).list.length, 2, "two dates are two rows");
  const mixed = [it("a", "2026-12-06T10:00:00-06:00"), it("b", "2026-12-13T10:00:00-06:00", { handle: "someoneelse" }), it("c", "2026-12-20T10:00:00-06:00")];
  assert.equal(repeatGroups(mixed, null).list.length, 3, "two pop-ups at one venue stay apart");
  const times = [it("a", "2026-12-06T10:00:00-06:00"), it("b", "2026-12-13T11:00:00-06:00"), it("c", "2026-12-20T10:00:00-06:00")];
  assert.equal(repeatGroups(times, null).list.length, 3);
  const venues = [it("a", "2026-12-06T10:00:00-06:00"), it("b", "2026-12-13T10:00:00-06:00", { venue: "Other Hall" }), it("c", "2026-12-20T10:00:00-06:00")];
  assert.equal(repeatGroups(venues, null).list.length, 3);
  const gap = [it("a", "2026-12-06T10:00:00-06:00"), it("b", "2026-12-13T10:00:00-06:00"), it("c", "2027-01-17T10:00:00-06:00")];
  assert.equal(repeatGroups(gap, null).list.length, 3, "a 35-day gap breaks the run");
  const novenue = [0, 7, 14].map((d, i) => it("n" + i, new Date(Date.UTC(2026, 11, 6 + d)).toISOString().slice(0, 10) + "T10:00:00-06:00", { venue: "" }));
  assert.equal(repeatGroups(novenue, null).list.length, 3, "no venue, no merge");
});

test("a fortnightly run says step 14; a data series (series.id) is left to series.js", () => {
  const fort = [0, 14, 28].map((d, i) => it("f" + i, new Date(Date.UTC(2026, 11, 5 + d)).toISOString().slice(0, 10) + "T09:00:00-08:00", { handle: "x", venue: "Market" }));
  const r = repeatGroups(fort, null);
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].series.step, 14);
  assert.equal(r.list[0].series.every, "Sat");
  const ds = MOO.slice(0, 3).map((x) => ({ key: x.key, data: { ...x.data, series: { id: "s1" } } }));
  assert.equal(repeatGroups(ds, null).list.length, 3);
});

test("renderList groups only with no date filter and clears the seam on each render", () => {
  assert.match(APP, /if \(!dated\(\)\) \{\n\s+var rg = repeatGroups\(up, openKey\);/);
  assert.match(APP, /seriesLed\.forEach\(function \(it\) \{ delete it\.series; \}\);/);
});

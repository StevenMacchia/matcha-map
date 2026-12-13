// The "N pop-ups today near you" strip (site/app.js). Steven, 2026-12-13: "maps says 2 pop ups near me today in the
// triangle and when i click nothing shows up - this should always lead us to the pop ups". The count came from the raw
// items; the list applies the Show filters (kinds, drinks, unconfirmed) and keeps what is in view, so a bakery-category row
// and a class with no address made a 2 that the tap could not show. The strip now counts the rows the tap lists and lands
// the map on them. The code lives inside app.js's closure, so the strip's block runs here in a sandbox with stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function block() {
  const a = APP.indexOf('  // ---------- "N pop-ups today near you"'), b = APP.indexOf("  // ---------- the alerts nudge");
  assert.ok(a > 0 && b > a, "the strip's block is where the test expects it");
  return APP.slice(a, b);
}
const TODAY = "2026-12-13";
const RALEIGH = [35.78, -78.64];
function miles(a, b) {
  const R = 3958.8, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
class Bounds {
  constructor(sw, ne) { this.w = sw[0]; this.e = ne[0]; this.s = sw[1]; this.n = ne[1]; }
  extend(p) { this.w = Math.min(this.w, p[0]); this.e = Math.max(this.e, p[0]); this.s = Math.min(this.s, p[1]); this.n = Math.max(this.n, p[1]); return this; }
  getWest() { return this.w; } getEast() { return this.e; } getSouth() { return this.s; } getNorth() { return this.n; }
}
// A row at an offset from the place, in miles north and east.
function row(id, miN, miE, extra = {}) {
  const lat = RALEIGH[0] + miN / 69, lng = RALEIGH[1] + miE / (69 * Math.cos(RALEIGH[0] * Math.PI / 180));
  const data = { id, brand: id, start: TODAY + "T10:00:00-05:00", end: TODAY + "T17:00:00-05:00", status: "upcoming", kind: "popup", category: "matcha", confidence: "confirmed", venue: "A hall", address: "1 Main St", ...extra };
  return { kind: "e", key: "e:" + id, ll: [lat, lng], data, approx: !data.address };
}
function run(rows, opts = {}) {
  const out = {};
  const ctx = {
    state: { events: rows, userLoc: RALEIGH, chip: "any", day: "", view: "map", only: opts.only || null },
    PL: null, introDone: true, sessionStorage: { getItem: () => null, setItem() {} }, document: {}, window: {},
    matchesChip: (e, chip) => chip === "today" && String(e.start).slice(0, 10) === TODAY,
    liveStatus: (e) => (e.status === "cancelled" ? "cancelled" : e.status === "past" ? "past" : "upcoming"),
    miles, lngLat: (ll) => [ll[1], ll[0]],
    passesShow: (o) => (o.category || "matcha") === "matcha" && o.kind !== "tea-brand",
    unplaced: (e) => e.confidence === "unsure" && !e.venue && !e.address,
    show: { un: opts.un !== false },
    wide: { matches: !!opts.wide }, calm: () => true, setTimeout: () => 0,
    maplibregl: { LngLatBounds: Bounds },
    map: { on() {}, cameraForBounds: opts.camera || ((b, o) => ({ center: [(b.getWest() + b.getEast()) / 2, (b.getSouth() + b.getNorth()) / 2], zoom: 11.4, padding: o.padding })) },
    metric() {}, applyFilters() {}, moveMap() {}, setView() {}, renderList() {},
    __out: (o) => Object.assign(out, o),
  };
  vm.runInNewContext(block() + "\n__out({ todayNear: todayNear, stripCamera: stripCamera });", ctx);
  return out;
}

test("the strip counts only the rows the list will show under the same filters", () => {
  const rows = [
    row("plain", 1, 1),
    row("bakery", 2, 0, { category: "bakery" }),                 // the matcha-only default hides it
    row("teabrand", 0, 2, { kind: "tea-brand" }),                // a kind the Show menu turned off
    row("cancelled", 1, -1, { status: "cancelled" }),
    row("past", -1, 1, { status: "past" }),
    row("tomorrow", 1, 2, { start: "2026-12-14T10:00:00-05:00", end: "2026-12-14T12:00:00-05:00" }),
    row("cityonly", 6, 0, { kind: "class", confidence: "unsure", address: "", venue: "The Dollhouse" }), // listed under its city
    row("far", 50, 0),
    row("edge", 24, 0),                                          // 24 mi, inside the 40 km ring
  ];
  const ids = run(rows).todayNear(RALEIGH).map((it) => it.data.id);
  assert.deepEqual(ids, ["plain", "cityonly", "edge"]);
});

test("Unconfirmed off drops a row with no place at all; a ?only= set narrows it the same way as the list", () => {
  const rows = [row("plain", 1, 1), row("nowhere", 2, 2, { confidence: "unsure", venue: "", address: "" })];
  assert.deepEqual(run(rows).todayNear(RALEIGH).map((it) => it.data.id), ["plain", "nowhere"]);
  assert.deepEqual(run(rows, { un: false }).todayNear(RALEIGH).map((it) => it.data.id), ["plain"]);
  assert.deepEqual(run(rows, { only: { nowhere: true } }).todayNear(RALEIGH).map((it) => it.data.id), ["nowhere"]);
});

test("the tap lands on a view that holds the place and every counted row, no closer than zoom 13", () => {
  const rows = [row("a", 20, 0), row("b", 0, -22)];
  let got = null;
  const o = run(rows, { camera: (b, opts) => { got = { b, opts }; return { center: [b.getWest(), b.getNorth()], zoom: 14.2 }; } });
  const cam = o.stripCamera(RALEIGH, o.todayNear(RALEIGH));
  assert.ok(got.b.getNorth() >= rows[0].ll[0] && got.b.getWest() <= rows[1].ll[1] && got.b.getSouth() <= RALEIGH[0] && got.b.getEast() >= RALEIGH[1], "the bounds hold the place and both rows");
  assert.equal(got.opts.maxZoom, 13);
  assert.equal(cam.zoom, 13, "never closer than 13");
  // no camera (a window with no size): the place alone at zoom 10
  const o2 = run(rows, { camera: () => undefined });
  const back = o2.stripCamera(RALEIGH, []);
  assert.equal(JSON.stringify(back), JSON.stringify({ center: [RALEIGH[1], RALEIGH[0]], zoom: 10 })); // across the sandbox: by value
});

test("the tap opens the list on a phone and hides the strip for the visit", () => {
  const b = block();
  assert.match(b, /moveMap\(stripCamera\(at, rows\), land\)/);
  assert.match(b, /if \(!wide\.matches\) \{ if \(state\.view !== "list"\) setView\("list"\)/);
  assert.match(b, /stripHide\("tap"\)/);
  assert.doesNotMatch(b, /Object\.keys\(items\)/, "the count no longer walks the raw items");
});

// The landing frame for a typed zip or city (site/app.js; design wave 3, finding 3). Wave 2 fitted the landing point with the
// pop-ups, so 10001 framed Bayonne and pushed Manhattan's pins to the right edge, some cut off. keepNear drops outliers and
// never empties the set; frameCam fits the kept points into the room left by the chrome, the pin's height and the margins.
// Both live in app.js's closure: the block between the two markers runs here in a sandbox.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function load() {
  const a = APP.indexOf("  // ---------- landing frame (pure;"), b = APP.indexOf("  // ---------- end of the landing frame ----------");
  assert.ok(a > 0 && b > a, "the landing frame block is where the test expects it");
  const ctx = {};
  vm.runInNewContext(APP.slice(a, b) + "\nthis.keepNear = keepNear; this.frameCam = frameCam;", ctx);
  return ctx;
}
const { keepNear, frameCam } = load();
const X = (lng) => (lng + 180) / 360;
const Y = (lat) => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
// where a point lands on screen for a camera, with the map's own padding (the map centres its centre in the padded part)
function screen(cam, v, q) {
  const p = v.pad || {}, ws = 512 * 2 ** cam.zoom;
  const mx = ((p.left || 0) + v.w - (p.right || 0)) / 2, my = ((p.top || 0) + v.h - (p.bottom || 0)) / 2;
  return { x: (X(q[1]) - X(cam.center[0])) * ws + mx, y: (Y(q[0]) - Y(cam.center[1])) * ws + my };
}
const NYC = [[40.750452, -74.003391], [40.727665, -73.986861], [40.716549, -73.991225], [40.70331, -73.990971], [40.687847, -73.98378]];

test("keepNear: outliers past max(3 mi, 2 x median) go; the nearest always stays", () => {
  const n = (ds) => ds.map((d, i) => ({ ll: [i, i], d }));
  assert.deepEqual(keepNear(n([0.2, 1.7, 2.4, 2.6, 3.3, 4.4, 7.1, 8])).map((x) => x.d), [0.2, 1.7, 2.4, 2.6, 3.3, 4.4]);
  assert.deepEqual(keepNear(n([0.5, 1, 1.2])).map((x) => x.d), [0.5, 1, 1.2], "inside 3 mi nothing is an outlier");
  assert.deepEqual(keepNear(n([9, 14])).map((x) => x.d), [9, 14]);
  assert.equal(keepNear(n([12])).length, 1);
});

for (const [name, v] of [
  ["phone 390 x 844, chips over the map, the peek below", { w: 390, h: 844, pad: { top: 103, bottom: 68 }, top: 17 + 56 + 60, bottom: 24, side: 24 + 23 + 8, minZ: 9, maxZ: 13 }],
  ["desktop map 1040 x 828 beside the list", { w: 1040, h: 828, pad: {}, top: 56 + 60, bottom: 24, side: 24 + 23 + 8, minZ: 9, maxZ: 13 }],
]) {
  test("frameCam: every point sits in its room, " + name, () => {
    const cam = frameCam(NYC, v);
    assert.ok(cam && isFinite(cam.zoom) && cam.zoom <= 13 && cam.zoom >= 9);
    const p = v.pad || {};
    for (const q of NYC) {
      const s = screen(cam, v, q);
      assert.ok(s.x >= (p.left || 0) + v.side - 1 && s.x <= v.w - (p.right || 0) - v.side + 1, `x ${s.x} in the sides`);
      assert.ok(s.y >= (p.top || 0) + v.top - 1 && s.y <= v.h - (p.bottom || 0) - v.bottom + 1, `y ${s.y} below the chrome, above the peek`);
    }
    // the tighter axis fills its room: the frame is as close as it can be
    const ys = NYC.map((q) => screen(cam, v, q).y), xs = NYC.map((q) => screen(cam, v, q).x);
    const fillY = (Math.max(...ys) - Math.min(...ys)) / (v.h - (p.top || 0) - (p.bottom || 0) - v.top - v.bottom);
    const fillX = (Math.max(...xs) - Math.min(...xs)) / (v.w - 2 * v.side);
    assert.ok(Math.max(fillX, fillY) > 0.97, "one axis fills the room");
  });
}

test("frameCam: a zoom held at the floor steps out until the points fit; no room or no points, no camera", () => {
  const v = { w: 390, h: 844, pad: {}, top: 100, bottom: 24, side: 55, minZ: 10, maxZ: 13 };
  const far = [[40.75, -74.0], [40.2, -74.6]]; // ~45 mi apart: zoom 10 cannot hold both on a phone
  const cam = frameCam(far, v);
  assert.ok(cam.zoom < 10, "stepped out past the floor");
  assert.equal(frameCam([], v), null);
  assert.equal(frameCam(NYC, { ...v, w: 100 }), null);
});

test("one point: the ceiling zoom, centred in its room", () => {
  const v = { w: 1040, h: 828, pad: {}, top: 116, bottom: 24, side: 55, minZ: 9, maxZ: 13 };
  const cam = frameCam([NYC[0]], v), s = screen(cam, v, NYC[0]);
  assert.equal(cam.zoom, 13);
  assert.ok(Math.abs(s.x - 520) < 1 && Math.abs(s.y - (116 + 804) / 2) < 1);
});

test("landFrame never runs for a return visit, a city page's link or a set zoom, and fits pop-ups only from 3 up", () => {
  assert.match(APP, /if \(!quiet && !\(isFinite\(zoom\) && zoom\) && how !== "page"\) opts = landFrame\(c\) \|\| opts;/);
  assert.match(APP, /if \(keep\.length < 3\) pts\.push\(c\);/);
});

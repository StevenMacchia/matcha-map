// Map density (site/density.js), the uncluster rule (2026-11-23): from zoom 9 up nothing groups by area; a pin joins another
// only when the two stand closer than 20 px on screen, as a stack that spreads on hover and tap. spread() is the city split
// test from zoom 6 to 9. Run on a fixture and on today's data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SITE = path.resolve("site");
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(SITE, "density.js"), "utf8"), { window: w });
const D = w.MatchaDensity;
const pt = (key, lat, lng, kind = "s") => ({ key, ll: [lat, lng], kind });
const dist = (a, b, z, shift) => { const p = D.px({ ll: a.ll, kind: a.kind }, z, shift), q = D.px({ ll: b.ll, kind: b.kind }, z, shift); return Math.hypot(p[0] - q[0], p[1] - q[1]); };

test("the threshold is 20 px", () => assert.equal(D.MIN_PX, 20));

test("two pins closer than 20 px fold into one stack at the first pin's spot; far ones stand alone", () => {
  // at zoom 14 one degree of longitude is 512 * 2^14 / 360 = 23302 px, so 0.0005 degrees is about 12 px
  const g = D.group([pt("s:b", 40.75, -73.99), pt("s:a", 40.75, -73.9895), pt("s:c", 40.76, -73.98)], 14);
  assert.equal(g.length, 2);
  const stack = g.find((x) => x.keys.length === 2);
  assert.equal(stack.kind, "fan");
  assert.deepEqual(Array.from(stack.keys).sort(), ["s:a", "s:b"]);
  assert.equal(stack.key, "s:a", "the leader is the first by key");
  assert.equal(g.find((x) => x.keys.length === 1).kind, "one");
});

test("no neighbourhood grouping: pins 21 px apart in one 0.01 degree cell stand alone at zoom 10 to 12", () => {
  for (const z of [10, 11, 12]) {
    const step = 21 * 360 / (512 * 2 ** z); // 21 px of longitude
    const pts = [0, 1, 2].map((i) => pt("s:" + i, 40.7505, -73.9905 + i * step));
    const g = D.group(pts, z);
    assert.equal(g.length, 3, "zoom " + z);
    assert.ok(g.every((x) => x.kind === "one"));
  }
});

test("every pair of markers left stands at least 20 px apart, with the marker's own offset", () => {
  const pts = [];
  for (let i = 0; i < 400; i++) pts.push(pt("s:" + i, 40.70 + ((i * 37) % 100) / 1000, -74.02 + ((i * 53) % 100) / 1000, i % 3 ? "s" : "b"));
  const shift = (p) => (p.kind === "b" ? [12, 12] : [0, 0]);
  for (const z of [9, 10, 11, 12, 13, 14, 16]) {
    const g = D.group(pts, z, { shift });
    assert.equal(g.reduce((n, x) => n + x.keys.length, 0), pts.length, "every point in exactly one group at " + z);
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = { ll: g[i].ll, kind: pts.find((p) => p.key === g[i].key).kind }, b = { ll: g[j].ll, kind: pts.find((p) => p.key === g[j].key).kind };
      assert.ok(dist(a, b, z, shift) >= 20, `zoom ${z}: ${g[i].key} and ${g[j].key} are ${dist(a, b, z, shift).toFixed(1)} px apart`);
    }
    // and every member of a stack is within 20 px of its leader: nothing joins from further away
    for (const x of g) for (const k of x.keys) {
      const p = pts.find((q) => q.key === k), l = pts.find((q) => q.key === x.key);
      assert.ok(dist(p, l, z, shift) < 20 || k === x.key, `zoom ${z}: ${k} joined ${x.key} from ${dist(p, l, z, shift).toFixed(1)} px`);
    }
  }
});

test("with icon sizes: two markers join only where their icons would overlap, and none left overlap past the tuck", () => {
  const pts = [];
  for (let i = 0; i < 300; i++) pts.push(pt((i % 3 ? "s:" : "e:") + i, 40.70 + ((i * 37) % 100) / 900, -74.02 + ((i * 53) % 100) / 900, i % 3 ? "s" : "e"));
  const shift = (p) => (p.kind === "e" ? [0, -35] : [0, 0]);
  const R = { e: 23, s: 18 }, radius = (p, n) => (n > 1 ? 25 : R[p.kind]);
  const kindOf = new Map(pts.map((p) => [p.key, p.kind]));
  for (const z of [9, 11, 13, 14]) {
    const g = D.group(pts, z, { shift, radius });
    assert.equal(g.reduce((n, x) => n + x.keys.length, 0), pts.length);
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = { ll: g[i].ll, kind: kindOf.get(g[i].key) }, b = { ll: g[j].ll, kind: kindOf.get(g[j].key) }, d = dist(a, b, z, shift);
      const lim = Math.max(20, radius(a, g[i].keys.length) + radius(b, g[j].keys.length) - 4);
      assert.ok(d >= lim, `zoom ${z}: ${g[i].key} (${g[i].keys.length}) and ${g[j].key} (${g[j].keys.length}) are ${d.toFixed(1)} px apart, under ${lim}`);
    }
  }
  // two shops 33 px apart (their 36 px rings tuck by 3) stand alone; 31 px apart they stack
  const z = 14, px1 = 360 / (512 * 2 ** z);
  assert.equal(D.group([pt("s:a", 40.75, -73.99), pt("s:b", 40.75, -73.99 + 33 * px1)], z, { radius }).length, 2);
  assert.equal(D.group([pt("s:a", 40.75, -73.99), pt("s:b", 40.75, -73.99 + 31 * px1)], z, { radius }).length, 1);
});

test("spread: the screen size of a city's places, which doubles with each zoom", () => {
  const lls = [[29.76, -95.37], [29.70, -95.40], [29.80, -95.30]];
  const s7 = D.spread(lls, 7), s8 = D.spread(lls, 8);
  assert.ok(Math.abs(s8 / s7 - 2) < 1e-9);
  assert.equal(D.spread([[29.76, -95.37]], 12), 0);
  // never less than the widest pair
  for (let i = 0; i < lls.length; i++) for (let j = i + 1; j < lls.length; j++) assert.ok(dist({ ll: lls[i] }, { ll: lls[j] }, 7) <= s7 + 1e-9);
});

test("a spread stack: members stand apart from each other and from the middle", () => {
  for (const n of [2, 3, 5, 8, 9, 20, 60]) {
    const o = D.fanOffsets(n);
    assert.equal(o.length, n);
    for (let i = 0; i < n; i++) {
      assert.ok(Math.hypot(o[i][0], o[i][1]) >= 28, `n=${n}: member ${i} too near the middle`);
      for (let j = i + 1; j < n; j++) assert.ok(Math.hypot(o[i][0] - o[j][0], o[i][1] - o[j][1]) >= 28, `n=${n}: ${i} and ${j} overlap`);
    }
  }
});

test("today's shops: deterministic, and fast enough for every quarter zoom", () => {
  const shops = JSON.parse(fs.readFileSync(path.join(SITE, "data", "shops.json"), "utf8")).shops.filter((s) => isFinite(s.lat) && isFinite(s.lng));
  const pts = shops.map((s) => pt("s:" + s.id, s.lat, s.lng));
  const t = Date.now(), a = D.group(pts, 12), b = D.group(pts.slice().reverse(), 12);
  assert.ok(Date.now() - t < 1500, "two passes over every shop in under 1.5 s");
  assert.deepEqual(a.map((g) => g.key).sort(), b.map((g) => g.key).sort(), "the same groups whatever the input order");
});

test("the page loads density.js before app.js and the worker precaches it", () => {
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  const a = html.indexOf('src="density.js'), b = html.indexOf('src="app.js');
  assert.ok(a > 0 && b > a, "density.js before app.js");
  assert.match(fs.readFileSync(path.join(SITE, "sw.js"), "utf8"), /"\/density\.js"/);
});

test("the whole country on a phone (E2): below zoom 5 on a narrow screen places closer than 36 px join; never on a wide one or from zoom 5", () => {
  // at zoom 3 one degree of longitude is 512 * 8 / 360 = 11.4 px, so 2.5 degrees is about 28 px
  const pts = [pt("a", 40.7, -74.0, "e"), pt("b", 40.7, -71.5, "e")];
  assert.ok(dist(pts[0], pts[1], 3) > 20 && dist(pts[0], pts[1], 3) < 36);
  assert.equal(D.group(pts, 3, { minPx: 4, narrow: true }).length, 1, "one disc on a phone");
  assert.equal(D.group(pts, 3, { minPx: 4, narrow: false }).length, 2, "two pins on a wide screen");
  assert.equal(D.group(pts, 5, { minPx: 4, narrow: true }).length, 2, "from zoom 5 the old rule");
  assert.equal(D.group(pts, 3, { minPx: 4 }).length, 2, "no window: not narrow");
  assert.equal(D.natPx(12, 4.9, { narrow: true }), 36); assert.equal(D.natPx(12, 9, { narrow: true }), 12);
});

// The collision pass (2026-12-13, audit-design-2 finding 11): pop-up markers that overlap by more than 30% of the smaller box
// join the stronger one below zoom 12, or move 44 px out along a 60 degree arc from it, tap targets clear of each other.
test("collide: an overlapping weaker box joins the stronger; a box clear of it stands", () => {
  const out = D.collide([{ l: 0, t: 0, w: 46, h: 56, rank: 2 }, { l: 10, t: 5, w: 46, h: 56, rank: 1 }, { l: 200, t: 0, w: 46, h: 56, rank: 3 }]);
  assert.deepEqual(Array.from(out, (o) => o.join), [1, -1, -1]);
  // an edge tucked under a neighbour (under 30% of the smaller box) is not a collision
  assert.deepEqual(Array.from(D.collide([{ l: 0, t: 0, w: 46, h: 56, rank: 1 }, { l: 34, t: 0, w: 46, h: 56, rank: 2 }]), (o) => o.join), [-1, -1]);
  // the selected (fixed) box never joins away, even when weaker
  assert.deepEqual(Array.from(D.collide([{ l: 0, t: 0, w: 46, h: 56, rank: 1 }, { l: 4, t: 4, w: 46, h: 56, rank: 9, fixed: true }]), (o) => o.join), [1, -1]);
});

test("collide with fan: the weaker box moves out until the centres stand 44 px apart, inside a 60 degree arc", () => {
  const bx = [{ l: 100, t: 100, w: 46, h: 56, rank: 1 }, { l: 112, t: 96, w: 46, h: 56, rank: 2 }];
  const out = D.collide(bx, { fan: true });
  assert.equal(out[1].join, -1); assert.equal(out[0].dx, 0); assert.equal(out[0].dy, 0);
  const c = (b, o) => [b.l + o.dx + b.w / 2, b.t + o.dy + b.h / 2], a = c(bx[0], out[0]), b = c(bx[1], out[1]);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 43.4, "tap targets clear: " + Math.hypot(a[0] - b[0], a[1] - b[1]));
  const was = Math.atan2(bx[1].t - bx[0].t, bx[1].l - bx[0].l), now = Math.atan2(b[1] - a[1], b[0] - a[0]);
  assert.ok(Math.abs(now - was) <= Math.PI / 6 + 1e-6, "inside the arc");
  // a ring of boxes on one spot: every fanned box stands 44 px clear of every other, or joins
  const ring = Array.from({ length: 7 }, (_, i) => ({ l: 200, t: 200, w: 46, h: 56, rank: i }));
  const r = D.collide(ring, { fan: true }), kept = ring.map((q, i) => r[i].join < 0 ? [q.l + r[i].dx + 23, q.t + r[i].dy + 28] : null).filter(Boolean);
  for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) assert.ok(Math.hypot(kept[i][0] - kept[j][0], kept[i][1] - kept[j][1]) >= 43.4);
  assert.ok(r.some((o) => o.join >= 0), "what cannot fan joins");
});

test("collide: deterministic and fast for 220 markers on a phone screen", () => {
  let s = 1; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const bx = Array.from({ length: 220 }, (_, i) => ({ l: rnd() * 390, t: rnd() * 844, w: 46, h: 56, rank: i % 7 }));
  assert.equal(JSON.stringify(D.collide(bx)), JSON.stringify(D.collide(bx)));
  for (let i = 0; i < 10; i++) D.collide(bx, { fan: i % 2 === 1 }); // warm
  const t0 = performance.now(); for (let i = 0; i < 20; i++) D.collide(bx, { fan: i % 2 === 1 }); const ms = (performance.now() - t0) / 20;
  assert.ok(ms < 25, "a pass in node takes " + ms.toFixed(2) + " ms (a loose bound; the browser check is the 4 ms one)");
  // no two boxes left standing overlap by more than 30% of the smaller
  const out = D.collide(bx, { fan: true }), kept = bx.map((b, i) => out[i].join < 0 ? { l: b.l + out[i].dx, t: b.t + out[i].dy, w: b.w, h: b.h } : null).filter(Boolean);
  for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) {
    const a = kept[i], b = kept[j], w = Math.min(a.l + a.w, b.l + b.w) - Math.max(a.l, b.l), h = Math.min(a.t + a.h, b.t + b.h) - Math.max(a.t, b.t);
    assert.ok(!(w > 0 && h > 0 && w * h > 0.3 * a.w * a.h + 1e-6), "boxes " + i + " and " + j + " overlap");
  }
});

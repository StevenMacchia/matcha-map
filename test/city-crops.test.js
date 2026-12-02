// tools/city-crops.js: the view, the pins it hides, the cache that decides what a night retakes, and the committed crops.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fitZoom, viewBounds, planCity, due, mapOnly, DRAWN, VIEW, MANIFEST, cropFile } from "../tools/city-crops.js";

const city = { name: "Testville", state: "NC", slug: "testville", lat: 35.78, lng: -78.64, pop: 1000 };
const shops = [{ id: "osm:node/1", lat: 35.79, lng: -78.65 }, { id: "osm:node/2", lat: 35.77, lng: -78.62 }, { id: "osm:node/3", lat: 35.8, lng: -78.6 }, { id: "osm:node/4", lat: 40, lng: -70 }];
const events = [{ id: "aaaaaa111111", lat: 35.781, lng: -78.641, ok: true }, { id: "bbbbbb222222", lat: 35.782, lng: -78.642, ok: false }];

test("the view is centred on the city, fits most pins, and stays between zoom 10 and 14.5; a town with few pins is centred on them", () => {
  const six = [...shops.slice(0, 3), { lat: 35.76, lng: -78.66 }, { lat: 35.75, lng: -78.63 }, { lat: 35.81, lng: -78.67 }];
  const at = fitZoom(six, city);
  assert.equal(at.lat, 35.78); assert.equal(at.lng, -78.64);
  assert.ok(at.z >= 10 && at.z <= 14.5, String(at.z));
  const b = viewBounds(at);
  for (const s of six.slice(1)) assert.ok(s.lng > b.w && s.lng < b.e && s.lat > b.s && s.lat < b.n, JSON.stringify(s));
  const one = fitZoom([{ lat: 35.70, lng: -78.70 }], city);
  assert.deepEqual([one.lat, one.lng, one.z], [35.7, -78.7, 13], "one shop: in the middle, at street level");
  const few = fitZoom(shops.slice(0, 3), city), fb = viewBounds(few);
  for (const s of shops.slice(0, 3)) assert.ok(s.lng > fb.w && s.lng < fb.e && s.lat > fb.s && s.lat < fb.n, s.id);
});

test("a pop-up that fails validated() is hidden on the shot and moves the hash; a far shop does not count", () => {
  const p = planCity(city, shops, events);
  assert.equal(p.key, "nc/testville"); assert.deepEqual(p.hide, ["e:bbbbbb222222"]); assert.equal(p.pins, 4);
  const q = planCity(city, shops, events.map((e) => ({ ...e, ok: true })));
  assert.notEqual(p.hash, q.hash); assert.deepEqual(q.hide, []);
  assert.equal(planCity(city, [shops[3]], []), null, "nothing near: no crop, the drawn map stays");
  assert.match(mapOnly(p.hide), /CSSStyleSheet/); assert.match(mapOnly([]), /maplibregl-ctrl/);
});

test("what the page lists decides the frame and whether there is a crop; an unlisted shop stays on the live map shot, an unvalidated pop-up does not", () => {
  const listed = shops.map((s, i) => ({ ...s, ok: i !== 1 })); // osm:node/2 is not verified
  const p = planCity(city, listed, events);
  assert.deepEqual(p.hide, ["e:bbbbbb222222"]); assert.equal(p.pins, 4, "the unlisted shop is still drawn");
  assert.equal(planCity(city, shops.map((s) => ({ ...s, ok: false })), events.map((e) => ({ ...e, ok: false }))), null, "nothing the page lists: no crop");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crops-"));
  const gone = due({ cities: [city], shops: shops.map((s) => ({ ...s, ok: false })), events: [] }, { "nc/testville": { hash: "x" } }, { top: 1, root });
  assert.deepEqual([gone.length, gone.stale], [0, ["nc/testville"]], "a crop it had is removed");
  fs.rmSync(root, { recursive: true, force: true });
});

test("only our own drawings and a shop's own-site picture may stay on a pin in the shot: no photo from another site", () => {
  for (const u of ["/art/drinks/a.svg", "/icons/x.png", "/characters.svg#m-base", "data:image/svg+xml,x", "/img/shops/t/0123456789ab.webp"]) assert.ok(DRAWN.test(u), u); // our drawings, and a shop's own-site picture we already host
  for (const u of ["/img/events/a.jpg", "https://scontent.cdninstagram.com/a.jpg", "https://s3-media0.fl.yelpcdn.com/a.jpg", "https://x.example/logo.svg"]) assert.ok(!DRAWN.test(u), u);
});

test("a night retakes only what changed or is missing, the most populous first, up to the cap", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crops-"));
  const cities = [city, { ...city, slug: "big", pop: 9000 }, { ...city, slug: "mid", pop: 5000 }];
  const inputs = { cities, shops, events };
  let jobs = due(inputs, {}, { top: 3, max: 2, root });
  assert.deepEqual(jobs.map((j) => j.key), ["nc/big", "nc/mid"]);
  const manifest = {};
  for (const j of due(inputs, {}, { top: 3, max: 9, root })) { manifest[j.key] = { hash: j.hash }; const f = path.join(root, "site", cropFile("nc", j.key.split("/")[1])); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "x"); }
  assert.equal(due(inputs, manifest, { top: 3, max: 9, root }).length, 0, "nothing moved: nothing to take");
  manifest["nc/mid"].hash = "old";
  assert.deepEqual(due(inputs, manifest, { top: 3, max: 9, root }).map((j) => j.key), ["nc/mid"]);
  assert.deepEqual(due(inputs, manifest, { top: 1, max: 9, root }).map((j) => j.key), ["nc/mid"], "outside the top but already cropped: kept fresh");
  delete manifest["nc/mid"];
  assert.deepEqual(due(inputs, manifest, { top: 1, max: 9, root }).map((j) => j.key), [], "outside the top and never cropped: not taken");
  fs.rmSync(root, { recursive: true, force: true });
});

test("every crop in the manifest is on disk at 1080x1350 and light enough for a phone", () => {
  const m = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  assert.ok(Object.keys(m).length >= 80, `${Object.keys(m).length} crops`);
  assert.deepEqual([VIEW.w * VIEW.scale, VIEW.h * VIEW.scale], [1080, 1350]);
  for (const [k, v] of Object.entries(m)) {
    const f = path.join("site", cropFile(...k.split("/")));
    assert.ok(fs.existsSync(f), f); assert.equal(fs.statSync(f).size, v.bytes, f); assert.ok(v.bytes < 140000, `${f}: ${v.bytes}`);
    const b = fs.readFileSync(f); assert.equal(b.toString("ascii", 8, 12), "WEBP", f);
  }
});

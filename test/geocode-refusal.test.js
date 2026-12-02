// A geocoder refusal is not a miss. On 2026-12-02 Nominatim answered HTTP 629 to this machine for a few hours and ten real
// addresses (one of them a Cary, NC pop-up host) were written to data/geocache.json as seven-day misses, so no run would have
// asked again until 2026-12-09. The venue path already treats an HTTP error as "ask again next run"; the address path now does too.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createGeocoder } from "../ingest/lib/geocode.js";

function tmpCache() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-geocache-"));
  const p = path.join(dir, "geocache.json");
  fs.writeFileSync(p, "{}");
  return p;
}

test("geocode: an HTTP error from the address lookup is not cached as a miss, an empty answer is", async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  try {
    const cachePath = tmpCache();
    const g = createGeocoder({ cachePath, overridesPath: path.join(path.dirname(cachePath), "none.json"), env: {} });
    // refused
    globalThis.fetch = async (u) => { calls.push(String(u)); return { ok: false, status: 629, json: async () => { throw new Error("no body"); } }; };
    assert.equal(await g.lookup("1000 Darrington Dr 100, Cary, NC 27513"), null);
    g.save();
    let cache = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    assert.deepEqual(Object.keys(cache), [], "a refusal leaves nothing in the cache");
    // asked again on the next call (no cached miss in the way), and an empty answer is a miss
    globalThis.fetch = async (u) => { calls.push(String(u)); return { ok: true, status: 200, json: async () => [] }; };
    assert.equal(await g.lookup("1000 Darrington Dr 100, Cary, NC 27513"), null);
    g.save();
    cache = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    const keys = Object.keys(cache);
    assert.equal(keys.length, 1);
    assert.equal(cache[keys[0]].miss, true, "no result is a miss");
    assert.equal(calls.length, 2, "the refusal did not stop the next ask");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("geocode: the shipped cache holds no miss written while Nominatim was refusing (2026-12-02)", () => {
  const cache = JSON.parse(fs.readFileSync(new URL("../data/geocache.json", import.meta.url), "utf8"));
  const from = Date.UTC(2026, 11, 2, 5), to = Date.UTC(2026, 11, 2, 10); // 00:00 to 05:00 America/New_York
  const bad = Object.entries(cache).filter(([, v]) => v && v.miss && v.at >= from && v.at <= to).map(([k]) => k);
  assert.deepEqual(bad, []);
});

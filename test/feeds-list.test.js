// data/feeds.json, the press and newsletter feeds read by npm run discover -- --only feeds (ingest/lib/sites/feeds.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadFeeds } from "../ingest/lib/sites/feeds.js";

const feeds = loadFeeds(new URL("../data/feeds.json", import.meta.url));
const cities = JSON.parse(fs.readFileSync(new URL("../data/cities.json", import.meta.url), "utf8")).cities;

test("data/feeds.json: every feed has a name, an http feed URL, a city in a listed US state and a kind; no URL twice", () => {
  assert.ok(feeds.length >= 30);
  const states = new Set(cities.map((c) => c.state)); // the city is the outlet's (Brooklyn, Hoboken), not always a city-page city
  for (const f of feeds) {
    assert.ok(f.name && typeof f.name === "string", JSON.stringify(f));
    assert.ok(/^https?:\/\/[^/]+\//.test(f.url) && !/instagram\.com|facebook\.com|tiktok\.com/.test(f.url), `${f.name}: ${f.url}`);
    assert.ok(f.city && states.has(f.state), `${f.name}: ${f.city}, ${f.state}`);
    assert.ok(["news", "alert"].includes(f.kind), `${f.name}: kind ${f.kind}`);
  }
  assert.equal(new Set(feeds.map((f) => f.url)).size, feeds.length);
});

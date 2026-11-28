// The researched rows outside the US (data/shops-intl-<cc>.json): each passes the curated check as a shop, names its country, and was read on a public page.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkRow } from "../ingest/lib/shops/curated.js";

const files = fs.readdirSync("data").filter((f) => /^shops-intl-[a-z]{2}\.json$/.test(f));

test("the researched international files exist and every row passes the curated check", () => {
  assert.ok(files.length >= 4, files.join(","));
  for (const f of files) {
    const cc = f.slice(11, 13).toUpperCase();
    const j = JSON.parse(fs.readFileSync("data/" + f, "utf8"));
    assert.ok(j.shops.length, f);
    for (const r of j.shops) {
      const c = checkRow(r, f);
      assert.ok(c.shop, `${f}: ${r.name}: ${c.held}`);
      assert.equal(c.shop.country, cc, `${f}: ${r.name} is in the wrong file`);
      assert.equal(c.shop.state, null);
      assert.ok(c.shop.verified, `${f}: ${r.name} is confirmed on its own page`);
      assert.match(r.source_url, /^https?:\/\//);
      assert.match(r.read, /^\d{4}-\d{2}-\d{2}$/);
    }
  }
});

test("the data layer holds them with coordinates", () => {
  const shops = JSON.parse(fs.readFileSync("data/shops.json", "utf8")).shops;
  for (const f of files) for (const r of JSON.parse(fs.readFileSync("data/" + f, "utf8")).shops) {
    const s = shops.find((x) => x.name === r.name && x.country === f.slice(11, 13).toUpperCase());
    assert.ok(s, `${r.name} is in data/shops.json (rebuild with npm run shops -- --no-osm --no-brands)`);
    assert.ok(Number.isFinite(s.lat) && Number.isFinite(s.lng), r.name);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { slimData } from "../tools/slim-events.js";
import { validated } from "../ingest/lib/validated.js";

const full = JSON.parse(fs.readFileSync("site/data/events.json", "utf8"));

// The map's pins are validated-only (owner, 2026-12-03); site/data/events.json carries every event for the pages.
const pinned = full.events.filter(validated);
test("the slim list keeps every validated event (the pins) and leaves out the heavy fields", () => {
  const s = slimData(full);
  assert.equal(s.slim, true);
  assert.equal(s.events.length, pinned.length);
  assert.ok(pinned.length < full.events.length, "today's data has unvalidated events the pins leave out");
  for (const [i, e] of s.events.entries()) {
    assert.equal(e.id, pinned[i].id);
    for (const k of ["description", "posts", "evidence", "links", "source_url", "image_url", "price", "extracted_by", "first_seen", "last_seen"]) assert.equal(e[k], undefined, `${e.id} keeps ${k}`);
    if (e.image) assert.deepEqual(Object.keys(e.image), ["local"]);
    if (e.menu) assert.ok(e.menu.every((m) => typeof m === "string"));
  }
});

test("the committed events-slim.json is current and under 40 percent of events.json", () => {
  const onDisk = JSON.parse(fs.readFileSync("site/data/events-slim.json", "utf8"));
  assert.deepEqual(onDisk.events.map((e) => e.id), pinned.map((e) => e.id));
  assert.ok(fs.statSync("site/data/events-slim.json").size < fs.statSync("site/data/events.json").size * 0.4);
});

test("app.js loads the slim list first and swaps the full records in by id", () => {
  const js = fs.readFileSync("site/app.js", "utf8");
  assert.match(js, /getJSON\("data\/events-slim\.json"\)/);
  assert.match(js, /function landFull/);
  assert.match(js, /it\.data = e;/);
});

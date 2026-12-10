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

// The cards' file (2026-12-10, docs/PERFORMANCE.md): the map swaps these records in by id, so it must hold every pinned event
// with what a card reads, and none of the pipeline's own fields (the reason events.json had grown to 4 MB).
test("the committed events-cards.json holds the pinned events, card fields only, nothing past the window", async () => {
  const { KEEP_PAST_DAYS } = await import("../tools/slim-events.js");
  const { KEEP_PAST_DAYS: ingestDays } = await import("../ingest/lib/write.js");
  assert.equal(KEEP_PAST_DAYS, ingestDays, "the served window is the ingest's own past cut");
  const onDisk = JSON.parse(fs.readFileSync("site/data/events-cards.json", "utf8"));
  // current: the same ids as the pins and the same card text as events.json (npm run pages or node tools/slim-events.js)
  const slim = JSON.parse(fs.readFileSync("site/data/events-slim.json", "utf8"));
  assert.deepEqual(onDisk.events.map((e) => e.id), slim.events.map((e) => e.id), "a card record for every pin");
  const at = Date.parse(onDisk.generated);
  const PIPELINE = ["source_text", "validated_from", "validated_by", "validated_quote", "read_from", "extracted_by", "first_seen", "last_seen", "via", "flyer", "hold", "reproved", "validated"];
  for (const e of onDisk.events) {
    for (const k of PIPELINE) assert.equal(e[k], undefined, `${e.id} keeps ${k}`);
    if (e.image_url) assert.ok(!(e.image && e.image.url), `${e.id} keeps image_url beside image.url`);
    if (e.image) for (const k of Object.keys(e.image)) assert.ok(["local", "url", "credit", "width", "height"].includes(k), `${e.id} image.${k}`);
    const en = e.end ? Date.parse(e.end) : Date.parse(e.start) + 864e5;
    assert.ok(!(at - en > KEEP_PAST_DAYS * 864e5), `${e.id} ended more than ${KEEP_PAST_DAYS} days before ${onDisk.generated}`);
  }
  // what the card reads is still there: the same text, posts and links as the whole record
  const byId = new Map(full.events.map((e) => [e.id, e]));
  for (const e of onDisk.events) for (const k of ["description", "posts", "links", "evidence", "source_url", "price", "pay", "menu", "title"]) assert.deepEqual(e[k], byId.get(e.id)[k] ?? undefined, `${e.id} ${k}`);
  assert.ok(fs.statSync("site/data/events-cards.json").size < fs.statSync("site/data/events.json").size * 0.5);
});

test("the cut drops a validated event past the window and keeps one inside it", async () => {
  const { cardsData, slimData } = await import("../tools/slim-events.js");
  const base = full.events.find(validated);
  const old = { ...base, id: "old000000001", start: "2026-01-01T10:00:00-05:00", end: "2026-01-01T12:00:00-05:00" };
  const recent = { ...base, id: "new000000001", start: "2026-01-25T10:00:00-05:00", end: "2026-01-25T12:00:00-05:00" };
  const data = { generated: "2026-02-10T00:00:00Z", events: [old, recent] };
  assert.deepEqual(cardsData(data).events.map((e) => e.id), ["new000000001"]);
  assert.deepEqual(slimData(data).events.map((e) => e.id), ["new000000001"]);
});

test("app.js lands the card records, not the whole events.json, and pwa.js reads the date from the slim file", () => {
  const js = fs.readFileSync("site/app.js", "utf8");
  assert.match(js, /fullP = getJSON\("data\/events-cards\.json"\)/);
  assert.doesNotMatch(fs.readFileSync("site/pwa.js", "utf8"), /"data\/events\.json"/);
});

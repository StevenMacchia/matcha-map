// The accuracy audit (docs/ACCURACY.md, 2026-12-01) takes events off the map through data/overrides.json.
// These checks keep that file usable: every drop says why, and the standing-schedule series it blocks stay blocked.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readSeries, seriesBlocked } from "../ingest/lib/series.js";
import { keepEvent } from "../ingest/lib/write.js";

const overrides = JSON.parse(fs.readFileSync("data/overrides.json", "utf8"));

test("every drop in data/overrides.json says why, in plain text with no em dash", () => {
  for (const [k, v] of Object.entries(overrides)) {
    if (!v || v.drop !== true) continue;
    assert.equal(typeof v.why, "string", k);
    assert.ok(v.why.trim().length >= 20, `${k}: why is too short`);
    assert.ok(!v.why.includes("—"), `${k}: em dash in why`);
  }
});

test("the weekly-schedule series the audit found unbacked project no dates", () => {
  const audited = ["howdy-yall-central-library", "muni-cafe-anh-oi", "nichos-nakagawa-tuesdays", "nichos-hiroshis-saturdays",
    "ftlom-grand-lake-saturdays", "ftlom-temescal-sundays", "central-matcha-mueller", "hercafe-overland-park"];
  const byId = new Map(readSeries().map((s) => [s.id, s]));
  for (const id of audited) {
    const s = byId.get(id) || { id, brand: id };
    assert.equal(seriesBlocked(s, overrides), true, id);
  }
});

test("an audited drop is removed by the writer's keep rule", () => {
  // Matchaful's extended online sale ("until 11:59 p.m. ET today") was on the map as a Dec 1 event.
  assert.equal(overrides["74fb3332ed4c"]?.drop, true);
  assert.equal(keepEvent({ id: "74fb3332ed4c", title: "Matchaful pop-up", state: "NY", source_id: "matchaful", source_url: "https://www.instagram.com/reel/Dga0PsFJCdI/" }), false);
});

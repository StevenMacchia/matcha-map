// An event copies its source's kind, so a kind outside the schema in data/sources.json becomes a bad event row (Kettl was "shop", 2026-12-24).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tidyCity } from "../ingest/lib/names.js";
import { tecToRaw } from "../ingest/lib/sites/markets.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL("../" + p, import.meta.url), "utf8"));

test("every source's kind is one the schema knows", () => {
  const kinds = JSON.stringify(read("data/schema/source.schema.json")).match(/"kind":\{"enum":(\[[^\]]*\])/)[1];
  assert.deepEqual(read("data/sources.json").filter((s) => !JSON.parse(kinds).includes(s.kind)).map((s) => `${s.id} ${s.kind}`), []);
});

test("a floor is not part of a town's name", () => {
  assert.equal(tidyCity("First Floor Easthampton"), "Easthampton");
  assert.equal(tidyCity("2nd Floor, Seattle"), "Seattle");
  assert.equal(tidyCity("Floral Park"), "Floral Park");
  assert.equal(tidyCity("First Floor"), "First Floor");
});

test("a calendar left on UTC prints local times", () => {
  const market = { id: "ponce-city-market", kind: "tec", name: "Ponce City Market", city: "Atlanta", state: "GA", address: "", pages: ["https://poncecitymarket.com"] };
  const ev = { title: "Chai & Chill", description: "a complimentary chai or matcha", url: "https://poncecitymarket.com/event/chai-chill/", start_date: "2026-12-13 11:00:00", end_date: "2026-12-13 13:00:00", timezone: "Etc/UTC", all_day: false };
  assert.equal(tecToRaw(ev, market, new Date("2026-12-12T12:00:00Z")).hints.start, "2026-12-13T11:00:00-05:00");
});

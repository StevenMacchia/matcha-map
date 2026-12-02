// Durham Central Park (capture lane, 2026-12-01): a Triangle host whose own ICS feed (The Events Calendar) the watch reads on every check of
// @durhamcentralpark (data/hosts.json schedule_url, ics adapter; hashtags.js hostItems keeps only matcha pop-ups that name a brand).
// Fixture: the real feed read 2026-12-01, trimmed to its first four of 20 events (17 DFM Winter Market Saturdays, the Durham German Market,
// the Durham Craft Holiday Market, Toys and Books for Rides; none names matcha).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { icsToRaw } from "../ingest/adapters/ics.js";
import { hasMatcha } from "../ingest/adapters/mato.js";

const ICS = fs.readFileSync(new URL("./fixtures/durhamcentralpark.ics", import.meta.url), "utf8");
const hosts = JSON.parse(fs.readFileSync(new URL("../data/hosts.json", import.meta.url), "utf8")).hosts;

test("the host row points at the park's own ICS feed", () => {
  const h = hosts.find((x) => x.handle === "durhamcentralpark");
  assert.deepEqual([h.city, h.state, h.schedule_kind], ["Durham", "NC", "ics"]);
  assert.equal(h.schedule_url, "https://durhamcentralpark.org/?post_type=tribe_events&ical=1&eventDisplay=list");
});

test("the real feed parses: titles, local times in New York, the park's street; nothing in it is matcha today", () => {
  const items = icsToRaw(ICS, { home_city: "Durham", home_state: "NC", schedule_url: "https://durhamcentralpark.org/" }, Date.parse("2026-12-01T00:00:00Z"));
  assert.deepEqual(items.map((i) => i.hints.title), ["DFM Winter Market", "Durham German Market", "6th Annual Toys and Books for Rides", "DFM Winter Market"]);
  assert.equal(items[0].hints.start, "2026-12-05T09:00:00-05:00");
  assert.equal(items[1].hints.start, "2026-12-05T15:30:00-05:00");
  assert.match(items[0].hints.address, /501 Foster Street, Durham, NC/);
  assert.equal(items.filter((i) => hasMatcha(i.text)).length, 0);
  assert.equal(icsToRaw(ICS, { home_city: "Durham", home_state: "NC" }, Date.parse("2026-12-13T00:00:00Z")).length, 0, "past events are left out");
});

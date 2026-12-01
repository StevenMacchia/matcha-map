// Rung 3 of the watcher lane (2026-11-29): Triangle hosts on the watch list, host posts credited to the brand they name, Triangle tags every week.
// Hosts lane (2026-11-29): hosts in the big gap metros too, so the shape check covers every US city in data/cities.json (was test/triangle-hosts.test.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as wl from "../ingest/lib/watchlist.js";
import { hostItems, creditFor, weekTags, startWeek, TRIANGLE, WEEK_SLOTS, TOP_CITIES } from "../ingest/lib/hashtags.js";

const hostsFile = JSON.parse(fs.readFileSync(new URL("../data/hosts.json", import.meta.url), "utf8"));
const citiesFile = JSON.parse(fs.readFileSync(new URL("../data/cities.json", import.meta.url), "utf8"));
const TRIANGLE_CITIES = ["Raleigh", "Durham", "Cary", "Carrboro", "Chapel Hill"];

test("data/hosts.json: every host has a handle read off a public page, a listed US city, and a readable events page kind", () => {
  assert.ok(hostsFile.hosts.length >= 15);
  const known = new Set(citiesFile.cities.map((c) => `${c.name}|${c.state}`));
  for (const h of hostsFile.hosts) {
    assert.match(h.handle, /^[a-z0-9._]+$/, h.name);
    assert.ok(/^https?:\/\//.test(h.source_url) && !/instagram\.com|facebook\.com|tiktok\.com|yelp\.|google\.com/.test(h.source_url), `${h.name}: ${h.source_url}`);
    assert.ok(known.has(`${h.city}|${h.state}`), `${h.name}: ${h.city}, ${h.state} is not in data/cities.json`);
    assert.ok(h.schedule_kind === null || ["ics", "website"].includes(h.schedule_kind), h.name);
    assert.equal(!!h.schedule_url, !!h.schedule_kind, h.name);
    assert.match(h.checked, /^\d{4}-\d{2}-\d{2}$/, h.name);
    assert.ok(Array.isArray(h.aliases), h.name);
    assert.ok(!h.website || /^https?:\/\//.test(h.website), h.name);
    // A host outside the Triangle seed says where each fact came from.
    if (!(h.state === "NC" && TRIANGLE_CITIES.includes(h.city))) assert.ok(typeof h.notes === "string" && h.notes.length > 20, `${h.name}: notes`);
  }
  assert.equal(new Set(hostsFile.hosts.map((h) => h.handle)).size, hostsFile.hosts.length);
  // The Triangle seed stays: its tests below and the Triangle tag set lean on it.
  assert.ok(hostsFile.hosts.filter((h) => h.state === "NC" && TRIANGLE_CITIES.includes(h.city)).length >= 15);
});

test("data/hosts.json: an alias names one host only, and is never a bare city name (usPlace would place a caption by it)", () => {
  const cityNames = new Set(citiesFile.cities.map((c) => c.name.toLowerCase()));
  const seen = new Map();
  for (const h of hostsFile.hosts) {
    for (const a of h.aliases) {
      const k = a.toLowerCase().replace(/[’']/g, "'");
      assert.ok(a.trim().length >= 4, `${h.name}: alias "${a}"`);
      assert.ok(!cityNames.has(k), `${h.name}: alias "${a}" is a city name`);
      assert.ok(!seen.has(k) || seen.get(k) === h.handle, `alias "${a}" on ${seen.get(k)} and ${h.handle}`);
      seen.set(k, h.handle);
    }
  }
});

test("seedHosts: new hosts join as watching, cadence 72, role host; an existing account gets the role and place; idempotent", () => {
  const list = { accounts: [{ ...wl.newAccount({ handle: "durhamcentralpark", status: "candidate" }), cadence_hours: 168 }] };
  const hosts = [
    { name: "Durham Central Park", handle: "durhamcentralpark", city: "Durham", state: "NC", address: "501 Foster St, Durham, NC 27701", schedule_kind: "ics", schedule_url: "https://example.org/?ical=1", source_url: "https://durhamcentralpark.org/" },
    { name: "North Hills", handle: "visitnorthhills", city: "Raleigh", state: "NC", address: null, schedule_kind: null, schedule_url: null, source_url: "https://www.visitnorthhills.com/" },
  ];
  assert.deepEqual(wl.seedHosts(hosts, list), { added: 1, updated: 1 });
  const [dcp, nh] = list.accounts;
  assert.deepEqual([dcp.status, dcp.cadence_hours, dcp.role, dcp.city, dcp.address, dcp.schedule_kind], ["watching", 72, "host", "Durham", "501 Foster St, Durham, NC 27701", "ics"]);
  assert.deepEqual([nh.status, nh.cadence_hours, nh.role, nh.found_via, nh.found_from, nh.address], ["watching", 72, "host", "manual", "https://www.visitnorthhills.com/", undefined]);
  assert.deepEqual(wl.seedHosts(hosts, list), { added: 0, updated: 0 });
  const src = wl.pseudoSource(dcp);
  assert.deepEqual([src.schedule_kind, src.adapter, src.home_city, src.kind, src.instagram], ["ics", "ics", "Durham", "venue", "durhamcentralpark"]);
  assert.equal(wl.pseudoSource(nh).adapter, "manual");
  assert.equal(wl.readTier(nh), 0); // watching: read with the proven accounts
});

test("hostItems: a host's matcha pop-up post goes to the brand it names, at the host's place; the host's own events and unnamed posts make none", () => {
  const host = { handle: "durhamcentralpark", name: "Durham Central Park", city: "Durham", state: "NC", address: "501 Foster St, Durham, NC 27701" };
  const items = [
    { text: "Matcha pop-up with @kumomatcha this Saturday 10am-2pm at the park! @durhamcentralpark", source_url: "https://www.instagram.com/p/A/" },
    { text: "Join Hidden Leaf Pop-Up this Saturday, iced matcha all day", source_url: "https://www.instagram.com/p/B/" },
    { text: "Matcha pop-up at the park this Sunday, come by!", source_url: "https://www.instagram.com/p/C/" }, // no brand named
    { text: "Durham Central Park Pop-Up Market this Saturday, matcha and more", source_url: "https://www.instagram.com/p/D/" }, // only the host
    { text: "Movie night this Friday at the pavilion", source_url: "https://www.instagram.com/p/E/" }, // not matcha
  ];
  const r = hostItems(host, items, { known: new Set(["durhamcentralpark"]) });
  assert.equal(r.unnamed, 2);
  assert.deepEqual(r.items.map((i) => [i.source.id, i.source.brand, i.raw.handle, i.raw.hints.city, i.raw.hints.address]), [
    ["instagram:kumomatcha", "Kumo Matcha", "kumomatcha", "Durham", "501 Foster St, Durham, NC 27701"],
    ["instagram:hidden-leaf", "Hidden Leaf", null, "Durham", "501 Foster St, Durham, NC 27701"],
  ]);
  assert.deepEqual(r.items[0].who.candidate, { handle: "kumomatcha", guess: false }); // the named brand joins the watch list
  assert.equal(r.items[1].who.candidate, null);
  // a district has no address: only the city is set
  const d = hostItems({ ...host, handle: "downtownraleighalliance", name: "Downtown Raleigh Alliance", city: "Raleigh", address: null }, [items[0]], {});
  assert.deepEqual([d.items[0].raw.hints.city, d.items[0].raw.hints.address], ["Raleigh", undefined]);
  assert.equal(creditFor("so much matcha at @durhamcentralpark today", host), null);
});

test("week tags: the kept general tags and the Triangle set every week, then the best-yielding city tags, then the state rotation; 30 in all", () => {
  const cities = Array.from({ length: 40 }, (_, i) => `c${i}matcha`);
  const stats = { c30matcha: { runs: 2, kept: 4, accounts: 10 }, c31matcha: { runs: 1, kept: 1, accounts: 3 }, c2matcha: { runs: 3, kept: 0, accounts: 0 } };
  const general = ["matchapopup", "matchapopups", "matchacart", "matchaevent", "matchabar", "popupmatcha", "matchafest", "matchamarket"];
  const cfg = { general, cities: [...cities, "raleighmatcha"], cursor: 0, stats, missing: [], ids: {} };
  const tags = weekTags(cfg, new Date("2026-12-01T12:00:00Z"));
  assert.equal(tags.length, WEEK_SLOTS);
  assert.deepEqual(tags.slice(0, 5), ["matchapopup", "matchaevent", "matchabar", "matchafest", "matchamarket"]); // the three retired general tags are gone whatever the config lists
  const T = TRIANGLE.length;
  assert.deepEqual(tags.slice(5, 5 + T), TRIANGLE); // no cfg.triangle: the built-in set
  assert.deepEqual(tags.slice(5 + T, 6 + T), ["c30matcha"]); // by yield: 2 kept events at least; one kept in one read is the rotation's job, a read tag with no yield is not "top"
  assert.ok(tags.slice(6 + T).every((t) => !cities.includes(t)), "the old walk list is not read: the rest comes from the state rotation");
  assert.equal(tags.filter((t) => t === "raleighmatcha").length, 1);
  assert.ok(TOP_CITIES >= 2);
  // a week list fixed by the old code is ignored and forgotten
  const fixed = { ...cfg, week: { id: 1, tags: [...general, "c0matcha"] } };
  const now = new Date("2026-11-29T23:25:00Z");
  assert.ok(!weekTags(fixed, now).includes("c0matcha"));
  startWeek(fixed, now);
  assert.equal(fixed.week, undefined);
});

// ---- rung 4: a caption that names a known host but no city -------------------------------------------
test("usPlace: a caption naming a Triangle host (handle or name) takes the host's city, and its address and name when it is one site", async () => {
  const { usPlace, analyze } = await import("../ingest/lib/hashtags.js");
  const hosts = hostsFile.hosts;
  const dcp = usPlace("Matcha pop-up at Durham Central Park this Saturday!", "matchapopup", null, hosts);
  assert.deepEqual([dcp.from, dcp.city, dcp.state, dcp.venue, dcp.address], ["host", "Durham", "NC", "Durham Central Park", "501 Foster St, Durham, NC 27701"]);
  assert.equal(usPlace("popping up at transfercofoodhall sunday", "matchapopup", null, hosts).city, "Raleigh"); // bare handle, no city word
  assert.equal(usPlace("Durham Farmers’ Market this Saturday", "matchapopup", null, hosts).venue, "Durham Farmers' Market"); // curly apostrophe
  const district = usPlace("matcha at @downtownraleighalliance this weekend", "matchapopup", null, hosts);
  assert.deepEqual([district.city, district.address, district.venue], ["Raleigh", "", undefined]);
  assert.equal(usPlace("see you at North Hills", "matchapopup", null, hosts), null); // a shared name is no alias
  assert.equal(usPlace("Matcha pop-up at the Rose Bowl, Pasadena, CA", "matchapopup", null, hosts).from, "city-state"); // stronger evidence first
  const a = analyze({ caption: "Kumo Matcha pop-up at Durham Central Park this Saturday 10-2! @kumomatcha", permalink: "https://www.instagram.com/p/X/", timestamp: "2026-11-29T12:00:00+0000" }, "matchapopup", { hosts });
  assert.deepEqual([a.item.placeFrom, a.item.raw.hints.venue, a.item.raw.hints.address], ["host", "Durham Central Park", "501 Foster St, Durham, NC 27701"]);
  assert.equal(a.item.source.instagram, "kumomatcha"); // the event is the brand's, not the park's
});

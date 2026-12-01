// Rung 4 of the watch2 lane (2026-11-29): the hashtag week by yield and a state-by-state rotation, under 30 unique tags per rolling 7 days.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { weekTags, planTags, rotationPool, stateOrder, fillRotation, stateOfTag, stateTag, topYield, generalTags, everyWeek, tagDue, gapHoursFor, recordYield, isParked, WEEK_SLOTS, TOP_CITIES, MIN_YIELD_KEPT, RETIRED_GENERAL, GENERAL, TRIANGLE, HARVEST_GAP_HOURS, ROTATION_GAP_HOURS, METRO_RANK_US } from "../ingest/lib/hashtags.js";
import { loadCities } from "../ingest/lib/cities.js";
import { createRate } from "../ingest/adapters/instagram-graph.js";
import { buildBoard } from "../tools/coverage-board.js";

const CITIES = loadCities();
const DAY = 86400000;
const cfg = (o = {}) => ({ general: [...GENERAL, ...RETIRED_GENERAL], triangle: TRIANGLE, missing: [], ids: {}, stats: {}, ...o });
// A board where every target city has events except the ones in NO_COVER states, and Phoenix has none upcoming.
const NO_COVER = ["WI", "NE", "AK", "ID", "AL", "AR", "MS", "ND", "MT", "NH", "DE", "ME", "WY", "WV", "VT"];
const board = () => {
  const events = CITIES.filter((c) => c.rank_in_state <= 15 && !NO_COVER.includes(c.state)).map((c) => ({ brand: c.slug, status: c.name === "Phoenix" ? "past" : "upcoming", start: "2026-12-06T10:00:00-05:00", lat: c.lat, lng: c.lng }));
  return buildBoard({ cities: CITIES, events, shops: [], accounts: [], now: new Date("2026-11-29T18:00:00Z") });
};

test("the general set keeps only the tags with kept events; the three that gave none are retired in code, whatever the config says", () => {
  assert.deepEqual(GENERAL, ["matchapopup", "matchaevent", "matchabar", "matchafest", "matchamarket"]);
  assert.deepEqual([...RETIRED_GENERAL].sort(), ["matchacart", "matchapopups", "popupmatcha"]);
  assert.deepEqual(generalTags(cfg()), GENERAL);
  assert.deepEqual(generalTags({}), GENERAL);
  assert.equal(everyWeek(cfg()).length, 13); // 5 general + 8 Triangle (carymatcha and chapelhillmatcha do not exist, 2026-12-01)
  const live = JSON.parse(fs.readFileSync(new URL("../data/hashtags.json", import.meta.url), "utf8"));
  assert.deepEqual(live.general, GENERAL);
  assert.ok(!("week" in live) && !("cursor" in live));
});

test("the pool: every state with target cities, a state tag each, metro tags for the big cities; no-coverage states lead with their state tag, covered ones with their biggest hole", () => {
  const pool = rotationPool(CITIES, board());
  assert.equal(pool.size, 51);
  for (const [st, e] of pool) assert.ok(e.tags.includes(stateTag(st)), st);
  assert.deepEqual(pool.get("WI").tags, ["wisconsinmatcha", "milwaukeematcha", "madisonmatcha"]);
  assert.equal(pool.get("WI").need, 0);
  const az = pool.get("AZ");
  assert.equal(az.tags[0], "phoenixmatcha", "Phoenix has events but none upcoming: the biggest hole reads first");
  assert.equal(az.tags.at(-1), "arizonamatcha");
  assert.deepEqual(pool.get("DC").tags, ["dmvmatcha", "dcmatcha"], "washingtonmatcha is Washington state's tag, so the capital keeps its nicknames");
  assert.equal(pool.get("WA").tags.at(-1), "washingtonmatcha");
  assert.ok(pool.get("CA").tags.includes("bayareamatcha") && pool.get("PA").tags.includes("phillymatcha") && pool.get("CO").tags.includes("denvermatcha") && pool.get("IL").tags.includes("chicagomatcha"));
  assert.ok(pool.get("TX").tags.length > 10 && METRO_RANK_US === 80);
  assert.equal(stateOfTag("wisconsinmatcha", pool), "WI");
  assert.equal(stateOfTag("matchapopup", pool), null);
  // without a board every state is need 2 and the state tag comes last
  const plain = rotationPool(CITIES, null);
  assert.equal(plain.get("WI").tags.at(-1), "wisconsinmatcha");
  assert.ok([...plain.values()].every((e) => e.need === 2));
});

test("the 30 limit: fixed, yield and the fill never pass 30 unique tags together with the tags already read in the rolling 7 days", () => {
  const now = new Date("2026-12-01T15:25:00Z");
  const c = cfg();
  // today's real shape: 6 city tags read 2 days ago by the old walk hold slots, and 4 tags yield
  for (const t of ["newyorkmatcha", "lamatcha", "losangelesmatcha", "chimatcha", "philadelphiamatcha", "sanantoniomatcha"]) c.stats[t] = { runs: 6, kept: 0, last_run: "2026-11-29T15:25:02Z" };
  for (const [t, kept] of [["houstonmatcha", 14], ["chicagomatcha", 12], ["nycmatcha", 11], ["htxmatcha", 6], ["phillymatcha", 1]]) c.stats[t] = { runs: 6, kept, last_run: "2026-11-29T15:25:02Z" };
  const pool = rotationPool(CITIES, board());
  assert.deepEqual(topYield(c, now), ["houstonmatcha", "chicagomatcha", "nycmatcha", "htxmatcha"], `kept >= ${MIN_YIELD_KEPT} only, best first`);
  const tags = weekTags(c, now, { pool });
  const recent = Object.keys(c.stats).filter((t) => now - Date.parse(c.stats[t].last_run) < 7 * DAY);
  assert.equal(new Set([...tags, ...recent]).size, WEEK_SLOTS);
  assert.equal(tags.length, 15 + 4 + 4, "4 rotation slots left once the 6 recent walk tags and phillymatcha (read, below the yield floor) hold theirs");
  assert.ok(!tags.includes("newyorkmatcha"), "a tag read 2 days ago is not listed again, but holds its slot");
  // the rate counter knows reads the config does not (a miss): they hold slots too, and planTags never exceeds the free ones
  const file = `${process.env.TEMP || "/tmp"}/ht-rot-${process.pid}.json`;
  fs.rmSync(file, { force: true });
  const rate = createRate({ file, now: () => now.getTime() });
  for (const t of [...recent, "gonetag1", "gonetag2"]) rate.hashtagUsed(t);
  const plan = planTags(c, rate, now, { pool });
  assert.equal(new Set([...plan, ...rate.hashtagsCounted()]).size, WEEK_SLOTS);
  assert.equal(plan.filter((t) => !rate.hashtagsCounted().includes(t)).length, rate.hashtagFree());
  fs.rmSync(file, { force: true });
});

test("the rotation reaches every state within about eight weeks, no-coverage states first, one tag per state per visit, each read at most once a week", () => {
  const pool = rotationPool(CITIES, board());
  const c = cfg();
  let now = new Date("2026-11-30T15:25:00Z");
  const reached = new Map();
  const weeks = [];
  for (let w = 0; w < 8; w++) {
    const picked = new Set();
    for (let run = 0; run < 7 * 24; run++) { // one hourly run a hour for a week
      const tags = weekTags(c, now, { pool }).filter((t) => !everyWeek(c).includes(t) && !topYield(c, now).includes(t));
      for (const t of tags) {
        if (!tagDue(c, t, now)) continue;
        c.stats[t] = { ...(c.stats[t] || { runs: 0, kept: 0 }), runs: (c.stats[t]?.runs || 0) + 1, last_run: now.toISOString() };
        recordYield(c, t, { kept: 0 }, now);
        picked.add(t);
        const st = stateOfTag(t, pool);
        if (!reached.has(st)) reached.set(st, w);
      }
      now = new Date(now.getTime() + 3600000);
    }
    weeks.push([...picked]);
    const inWindow = Object.keys(c.stats).filter((t) => now - Date.parse(c.stats[t].last_run) < 7 * DAY);
    assert.ok(new Set([...everyWeek(c), ...inWindow]).size <= WEEK_SLOTS, `week ${w}: ${new Set([...everyWeek(c), ...inWindow]).size} unique in the window`);
  }
  const slots = WEEK_SLOTS - everyWeek(c).length;
  assert.equal(weeks[0].length, slots, `${slots} slots a week with no yield tags`);
  // Omaha, Southaven, Nashua and Wilmington sit within 20 km of a neighbouring state's target city, so the fixture board leaves 10 states with no event
  const need0 = [...pool].filter(([, e]) => e.need === 0).map(([s]) => s).sort();
  assert.ok(need0.length >= 10 && need0.every((s) => NO_COVER.includes(s)));
  assert.deepEqual(weeks[0].slice(0, need0.length).map((t) => stateOfTag(t, pool)).sort(), need0, "the first week visits the states with no coverage first");
  assert.ok(weeks[0].slice(0, need0.length).every((t) => t === stateTag(stateOfTag(t, pool))), "a state with no coverage reads its state tag first");
  assert.equal(new Set(weeks[0].map((t) => stateOfTag(t, pool))).size, slots, "one tag per state in the first visit");
  assert.equal(reached.size, 51, `${reached.size} states reached`);
  assert.ok(Math.max(...reached.values()) <= 4, `every state reached by week ${Math.max(...reached.values()) + 1}`);
  assert.ok(weeks.every((ws) => new Set(ws).size === ws.length));
  const all = weeks.flat();
  for (const t of new Set(all)) assert.ok(all.filter((x) => x === t).length <= 8, `${t} read at most once a week`);
  // the first-week tags got two zero-yield reads over the 8 weeks (week 1 and about week 4): parked for 8 weeks now
  assert.ok(isParked(c, "wisconsinmatcha", now), "two zero-yield reads park the tag");
  assert.equal(stateOrder(pool, cfg(), now)[0], "WI", "with nothing read, the biggest no-coverage state goes first");
});

test("gaps: fixed and yield tags every 6 hours, rotation tags once a week", () => {
  const now = new Date("2026-12-01T15:25:00Z");
  const c = cfg({ stats: { matchapopup: { runs: 1, kept: 1, last_run: "2026-12-01T08:00:00Z" }, wisconsinmatcha: { runs: 1, kept: 0, last_run: "2026-11-26T10:00:00Z" }, houstonmatcha: { runs: 6, kept: 14, last_run: "2026-12-01T08:00:00Z" } } });
  assert.equal(gapHoursFor(c, "matchapopup", now), HARVEST_GAP_HOURS);
  assert.equal(gapHoursFor(c, "houstonmatcha", now), HARVEST_GAP_HOURS);
  assert.equal(gapHoursFor(c, "wisconsinmatcha", now), ROTATION_GAP_HOURS);
  assert.deepEqual([tagDue(c, "matchapopup", now), tagDue(c, "houstonmatcha", now), tagDue(c, "wisconsinmatcha", now), tagDue(c, "wisconsinmatcha", new Date("2026-12-03T12:00:00Z"))], [true, true, false, true]);
  assert.ok(TOP_CITIES === 6 && fillRotation(c, 0, { now, pool: rotationPool(CITIES, null) }).length === 0);
});

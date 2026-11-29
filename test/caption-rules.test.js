// Rung 2 of the watcher lane (2026-11-29): which caption tokens may join the watch list.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { attribute, junkReason, candidateFunnel, candidateLine, retireJunk } from "../ingest/lib/hashtags.js";

const POSTS = JSON.parse(fs.readFileSync(new URL("./fixtures/graph-hashtag-sample.json", import.meta.url), "utf8"));

test("junkReason: places, common words and cafe/coffee/matcha compounds with no brand in them; real handles pass", () => {
  const junk = { paris: "place", bandra: "place", mandaluyong: "place", seoulcafe: "place", phillymatchacart: "place", satxmatcha: "place", sfmatchafest: "place",
    coffe: "common", hustle: "common", whoville: "common", comewithme: "common", ceramics: "common",
    cafepackaging: "generic", veganmatcha: "generic", nationalmatchaday: "generic", coupleshoot: "generic", newcafe: "generic", cafedesign: "generic", coffeebarcatering: "generic", freematcha: "generic",
    tea: "short", "a.b": "short" };
  for (const [t, why] of Object.entries(junk)) assert.equal(junkReason(t), why, t);
  for (const t of ["amatosweetlover", "littlefootmatcha", "shikisandmatcha", "ochabrotea", "hazelhaus", "ourimatcha", "sunspirecafe", "koyamatchahouse", "umami.matchahtx", "cafemako_chicago", "durhamcentralpark", "shopvillagedistrict", "kettltea"]) assert.equal(junkReason(t), null, t);
});

test("only an @mention, a brand hashtag or a bare handle proposes an account; a name or a weak hashtag only names the brand", () => {
  const m = attribute("pop-up with @kumomatcha Sunday", {});
  assert.deepEqual(m.candidate, { handle: "kumomatcha", guess: false });
  assert.deepEqual(attribute("come see @durhamfarmersmarket", {}).candidate, { handle: "durhamfarmersmarket", guess: false }); // typed by a person: a host is real
  const tag = attribute("So good today #matchapopup #comewithme #koyamatchahouse", { queried: ["matchapopup"] });
  assert.deepEqual([tag.how, tag.candidate.handle], ["hashtag", "koyamatchahouse"]); // #comewithme no longer counts as a "co..." brand
  assert.ok(tag.rejects.some((r) => r.token === "comewithme"));
  const place = attribute("A little Bandra trip calls for a little matcha #bandra #matchalover", {});
  assert.equal(place?.candidate ?? null, null);
  const name = attribute("Hidden Leaf pop-up this Saturday", {});
  assert.deepEqual([name.brand, name.candidate], ["Hidden Leaf", null]);
  const weak = attribute("so happy with this one #hefshaus", {});
  assert.deepEqual([weak.how, weak.brand, weak.candidate], ["weak hashtag", "Hefshaus", null]);
  const bare = attribute("matcha pop-up x teapulse.nyc this weekend", {});
  assert.deepEqual([bare.how, bare.candidate.handle], ["bare", "teapulse.nyc"]);
});

test("on the real sample: fewer candidates, and none of the ones Graph later proved real is lost", () => {
  const f = candidateFunnel(POSTS.map((p) => p.caption));
  assert.ok(f.kept <= 60, `kept ${f.kept}`); // 94 under the old rules
  assert.ok(f.proposed > f.kept);
  for (const why of ["generic", "place", "weak hashtag", "name"]) assert.ok(f.reasons[why] > 0, why);
  for (const h of ["laylaandringos", "gathersteabar", "bluestonelane", "cafekitsune"]) if (POSTS.some((p) => p.caption?.toLowerCase().includes(h))) assert.ok(f.keptHandles.includes(h), h);
  assert.match(candidateLine(f), /^candidates: \d+ proposed, \d+ kept; the rest: /);
});

test("retireJunk drops never-read hashtag candidates the rules would not propose; read accounts and other finds stay", () => {
  const acc = (handle, o = {}) => ({ handle, platform: "instagram", status: "candidate", found_via: "hashtag", graph_checked_at: null, notes: "", ...o });
  const list = [
    acc("paris"), acc("hiddenleaf", { guess: true }), acc("cafepackaging"),
    acc("elephantandfigtree", { notes: "so good #elephantandfigtree" }), // only a weak hashtag now
    acc("koyamatchahouse", { notes: "#koyamatchahouse pop-up" }), // still a brand hashtag
    acc("london", { graph_checked_at: "2026-11-23T00:00:00Z" }), // read: Graph already judged it
    acc("bandra", { status: "unreadable" }), acc("coffe", { found_via: "search" }),
  ];
  const now = new Date("2026-11-29T18:00:00Z");
  assert.deepEqual(retireJunk(list, { now }).sort(), ["cafepackaging", "elephantandfigtree", "hiddenleaf", "paris"]);
  const by = Object.fromEntries(list.map((a) => [a.handle, a]));
  assert.deepEqual([by.paris.status, by.paris.dropped_at], ["dropped", now.toISOString()]);
  assert.match(by.hiddenleaf.notes, /^retired by the caption rules \(guessed handle\)/);
  for (const h of ["koyamatchahouse", "london"]) assert.equal(by[h].status, "candidate", h);
  assert.equal(by.bandra.status, "unreadable");
  assert.equal(by.coffe.status, "candidate");
  assert.deepEqual(retireJunk(list, { now }), []);
});

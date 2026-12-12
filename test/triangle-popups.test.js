// Triangle miss fixes (2026-12-12, diagnosis "Where Triangle pop-ups are lost"). Fix 1: an account a post says is popping up ("harumatcha.nc is
// popping up", "featuring @x", "vendor lineup: @a @b", "come see @x today") is the pop-up, joins the list as a mention candidate with the post and
// the caption line, and its matcha test is its own (name, bio, the caption), not the poster's.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as wl from "../ingest/lib/watchlist.js";
import * as R from "../ingest/lib/roster.js";
import { attribute, popupHandles, analyze } from "../ingest/lib/hashtags.js";
import { hasMatcha } from "../ingest/adapters/mato.js";
import { seedMentions } from "../ingest/roster.js";

const NOW = new Date("2026-12-12T15:00:00Z");
// The 2026-12-08 #matchapopup post (DgshXWDCSfh), as the hashtag edge gives it: no "@", a brand hashtag that is not the brand.
const HARU = "harumatcha.nc is popping up at Bell Jones Franklin TODAY from 12 PM–3 PM 🍵 come try our matcha!\n📍 Bell Jones Franklin\n#RoomMatcha #matchapopup roommatcha";
const PERMALINK = "https://www.instagram.com/p/DgshXWDCSfh/";

test("fix 1: the bare handle that is popping up wins over a brand-looking hashtag", () => {
  const a = attribute(HARU, {});
  assert.equal(a.candidate.handle, "harumatcha.nc");
  assert.equal(a.why, "announce");
  // an @mention announcing itself wins over the venue named first
  assert.equal(attribute("@bjf.raleigh this Saturday! @harumatcha.nc is popping up 12-3, matcha all day").candidate.handle, "harumatcha.nc");
  // a plain caption still credits its first mention
  assert.equal(attribute("matcha with @kumo.matcha at the market").candidate.handle, "kumo.matcha");
});

test("fix 1: popupHandles reads announce, featuring and lineup slots, with the caption line as the quote", () => {
  const cap = "Holiday market Saturday!\n\nVendor lineup: @aa.matcha @kettle_corn @sweetbakes\n\nfeaturing @harumatcha.nc and come see @littlefootmatcha today\n@matcha.map.app is here too";
  const got = Object.fromEntries(popupHandles(cap).map((p) => [p.handle, p]));
  assert.deepEqual(Object.keys(got).sort(), ["aa.matcha", "harumatcha.nc", "kettle_corn", "littlefootmatcha", "sweetbakes"]);
  assert.equal(got["aa.matcha"].why, "lineup");
  assert.equal(got["aa.matcha"].quote, "Vendor lineup: @aa.matcha @kettle_corn @sweetbakes");
  assert.equal(got["harumatcha.nc"].why, "featuring");
  assert.equal(got.littlefootmatcha.why, "featuring");
  assert.deepEqual(popupHandles("thanks @bestfriend for the photos"), []);
  // bare tokens only on request (the hashtag edge), and only in the announce or featuring slot
  assert.deepEqual(popupHandles(HARU).map((p) => p.handle), []);
  assert.deepEqual(popupHandles(HARU, { bare: true }).map((p) => [p.handle, p.why]), [["harumatcha.nc", "announce"]]);
});

test("fix 1: the hashtag post becomes an event credited to the account popping up, not the hashtag", () => {
  const a = analyze({ caption: HARU, permalink: PERMALINK, timestamp: "2026-12-08T15:00:00Z" }, "matchapopup", {});
  assert.equal(a.who.candidate.handle, "harumatcha.nc");
  if (a.item) assert.equal(a.item.source.id, "hashtag:harumatcha-nc");
});

test("fix 1: a popping-up account joins as a mention candidate, due for a first Graph read, and the roster row carries kind brand, the post and the quote", () => {
  const list = { accounts: [wl.newAccount({ handle: "bjf.raleigh", status: "watching" }, NOW)] };
  const items = [{ source_url: "https://www.instagram.com/p/AAA111/", text: "This Saturday at the shop!\n@harumatcha.nc is popping up 12-3, matcha all day" },
    { source_url: "https://www.instagram.com/p/AAA112/", text: "Vendor lineup: @silverjewel @candlesco" }];
  const finds = wl.popupMentionsIn({ handle: "bjf.raleigh" }, items, { known: new Set(["bjf.raleigh"]), popupHandles, hasMatcha });
  assert.deepEqual(finds.map((f) => f.handle), ["harumatcha.nc", "silverjewel", "candlesco"]);
  const r = wl.addPopupMentions(list, finds, { now: NOW });
  assert.deepEqual(r.added, ["harumatcha.nc"]); // the jewelers' lineup says no matcha: not queued
  assert.equal(r.skipped, 2);
  const acc = list.accounts.find((a) => a.handle === "harumatcha.nc");
  assert.equal(acc.status, "candidate");
  assert.equal(acc.found_via, "mention");
  assert.equal(acc.found_from, "https://www.instagram.com/p/AAA111/");
  assert.equal(acc.quote, "@harumatcha.nc is popping up 12-3, matcha all day");
  assert.ok(wl.isDue(acc, NOW, { graphOn: true }));
  assert.equal(wl.readTier(acc), 1); // a real brand, read before hashtag finds and guesses
  const roster = { accounts: [] };
  R.sync(roster, { watchlist: list.accounts, now: NOW });
  const row = roster.accounts.find((x) => x.handle === "harumatcha.nc");
  assert.equal(row.kind, "brand");
  assert.equal(row.how_found, "mention");
  assert.equal(row.found_from, "https://www.instagram.com/p/AAA111/");
  assert.equal(row.quote, "@harumatcha.nc is popping up 12-3, matcha all day");
  // twice: nothing new
  assert.deepEqual(wl.addPopupMentions(list, finds, { now: NOW }).added, []);
});

test("fix 1: the matcha test is the mentioned account's own (handle, name, bio or the caption), not its 12 posts alone", () => {
  const read = [{ text: "holiday hours" }, { text: "new merch" }];
  const mk = (o) => ({ ...wl.newAccount({ handle: "plainname", found_via: "mention" }, NOW), ...o });
  assert.equal(wl.dropIfNoMatcha(mk({}), read, hasMatcha, NOW, 12), true);
  assert.equal(wl.dropIfNoMatcha(mk({ handle: "harumatcha.nc" }), read, hasMatcha, NOW, 12), false);
  assert.equal(wl.dropIfNoMatcha(mk({ name: "Haru Matcha" }), read, hasMatcha, NOW, 12), false);
  assert.equal(wl.dropIfNoMatcha(mk({ bio: "ceremonial matcha pop-up, Raleigh NC" }), read, hasMatcha, NOW, 12), false);
  assert.equal(wl.dropIfNoMatcha(mk({ quote: "@plainname is popping up with iced matcha" }), read, hasMatcha, NOW, 12), false);
  assert.equal(wl.dropIfNoMatcha(mk({}), [{ text: "see you there", ocr_text: "MATCHA BAR SAT DEC 5" }], hasMatcha, NOW, 12), false);
});

test("fix 1: --seed-mentions replays the cached captions of the last 14 days and queues the accounts named popping up", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seed-mentions-"));
  const row = (o) => JSON.stringify(o);
  fs.writeFileSync(path.join(dir, "hashtag-posts.jsonl"), [
    row({ at: "2026-12-08T16:00:00Z", tag: "matchapopup", permalink: PERMALINK, caption: HARU }),
    row({ at: "2026-11-01T16:00:00Z", tag: "matchapopup", permalink: "https://www.instagram.com/p/OLD/", caption: "oldbrand.matcha is popping up today" }),
  ].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "ocr-posts.jsonl"), row({ key: "BBB#0", permalink: "https://www.instagram.com/p/BBB/", from: "account:makrs", handle: "makrs", timestamp: "2026-12-10T12:00:00Z", caption: "Meet this week's vendors: @kumo.matcha @woodworks", reading: { text: "WINTERFAIRE DEC 12" } }) + "\n");
  const list = { accounts: [] };
  const r = seedMentions({ cacheDir: dir, now: NOW, wl: list });
  assert.equal(r.readable, true);
  assert.deepEqual(r.added.sort(), ["harumatcha.nc", "kumo.matcha"]);
  assert.ok(!r.added.includes("oldbrand.matcha")); // older than 14 days
  assert.ok(!r.added.includes("woodworks")); // a lineup with no matcha word, and no matcha in the handle
  assert.equal(list.accounts.find((a) => a.handle === "harumatcha.nc").found_from, PERMALINK);
  assert.equal(seedMentions({ cacheDir: path.join(dir, "none"), now: NOW, wl: { accounts: [] } }).readable, false);
});

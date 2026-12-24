// Triangle miss fixes (2026-12-12), fix 2: hosts, markets, organizers and venues get the full read with pictures, and a post or vendor-list
// flyer that names a known matcha brand credits that brand at the host's place, on the date the caption or the flyer prints.
import test from "node:test";
import assert from "node:assert/strict";
import * as wl from "../ingest/lib/watchlist.js";
import { hostItems } from "../ingest/lib/hashtags.js";
import { processItems } from "../ingest/lib/pipeline.js";
import { eventId } from "../ingest/lib/write.js";
import { validated } from "../ingest/lib/validated.js";

process.env.MATCHA_NO_MODEL = "1"; // no model call from the pipeline in a test

const NOW = new Date("2026-12-12T15:00:00Z");
const D = 86400000, iso = (t) => new Date(t).toISOString();
const HOST = { handle: "makrs", name: "MAKRS Society", city: "Raleigh", state: "NC", address: "200 S Blount St", role: "host" };
const BRANDS = wl.matchaBrandIndex({
  sources: [{ id: "amato", brand: "amatō", instagram: "amatosweetlover", kind: "popup" }, { id: "some-cafe", brand: "Some Cafe", instagram: "somecafe", kind: "venue" }],
  accounts: [{ handle: "harumatcha.nc", platform: "instagram", status: "candidate", name: "Haru Matcha" }, { handle: "mazaykamatcha", platform: "instagram", status: "watching", name: "Mazay ka Matcha" },
    { handle: "makrs", platform: "instagram", status: "watching", role: "host", name: "MAKRS" }, { handle: "coffeeshop.ral", platform: "instagram", status: "quiet", found_via: "shop" }],
  roster: [{ handle: "saikomatchahouse", kind: "brand", platform: "instagram", name: "Saikō Matcha House" }],
});
const post = (o) => ({ source_url: "https://www.instagram.com/p/HOST1/", published_at: "2026-12-10T14:00:00Z", media_type: "IMAGE", image_url: "https://example.org/x.jpg", ...o });

test("fix 2: the brand index holds the matcha brands, never hosts, venues or shops; names match without accents", () => {
  const handles = BRANDS.map((b) => b.handle).sort();
  assert.deepEqual(handles, ["amatosweetlover", "harumatcha.nc", "mazaykamatcha", "saikomatchahouse"]);
  assert.deepEqual(wl.brandsNamed("Come find SAIKO MATCHA HOUSE and @harumatcha.nc!", BRANDS).map((b) => [b.handle, b.how]), [["harumatcha.nc", "handle"], ["saikomatchahouse", "name"]]);
  assert.deepEqual(wl.brandsNamed("amatosweetlovers club", BRANDS), []); // a whole token only
});

test("a brand named Matcha Pop is not named by the words \"Matcha Pop-Up\" (Autry Park's Sugar Bubs dates, 2026-12-24)", () => {
  const brands = wl.matchaBrandIndex({ sources: [{ id: "matcha-pop-hawaii", brand: "Matcha Pop", instagram: "drinkmatchapop", kind: "popup" }] });
  for (const t of ["Sugar Bubs Matcha Pop-Up", "Sugar Bubs Matcha Pop Up at Doko", "matcha pop-ups this month"]) assert.deepEqual(wl.brandsNamed(t, brands), [], t);
  for (const t of ["Matcha Pop at Fighting Eel Manoa", "Matcha Pop pop-up at AMiDi", "matcha pop-up by Matcha Pop"]) assert.deepEqual(wl.brandsNamed(t, brands).map((b) => b.handle), ["drinkmatchapop"], t);
  const host = { handle: "autrypark", name: "Autry Park", city: "Houston", state: "TX", address: "3737 Cogdell St", role: "host" };
  const hi = hostItems(host, [{ source_url: "https://autrypark.com/events/sugar-bubs-matcha-pop-up-13/2027-01-09/", text: "Sugar Bubs Matcha Pop-Up" }], { brands });
  assert.deepEqual(hi.items.map((i) => i.who.brand), ["Sugar Bubs"]);
});

test("fix 2: Triangle and priority hosts get the full read; quiet shop candidates read every two weeks to pay for it", () => {
  const h = (o) => ({ handle: "h", role: "host", status: "watching", ...o });
  assert.equal(wl.graphHeavy(h({ priority: "triangle" }), NOW, "triangle"), true);
  assert.equal(wl.graphHeavy(h({ priority: "metro" }), NOW, "triangle"), false);
  assert.equal(wl.graphHeavy(h({ priority: "metro" }), NOW, "priority"), true);
  assert.equal(wl.graphHeavy(h({}), NOW, "priority"), false);
  assert.equal(wl.graphHeavy(h({}), NOW, "all"), true);
  assert.equal(wl.graphHeavy(h({ priority: "triangle" }), NOW, "off"), false);
  assert.equal(wl.graphHeavy(h({ priority: "triangle", status: "unreadable" }), NOW, "all"), false);
  assert.equal(wl.hostFullMode({}), "priority");
  assert.equal(wl.hostFullMode({ WATCH_HOST_FULL: "triangle" }), "triangle");
  assert.equal(wl.cadenceFor({ status: "quiet", found_via: "shop" }, NOW), wl.QUIET_SHOP_HOURS);
  assert.equal(wl.cadenceFor({ status: "quiet", found_via: "shop", hits: 1 }, NOW), 168);
  assert.equal(wl.cadenceFor({ status: "quiet" }, NOW), 168);
});

test("fix 2: a flyer that names a known brand and prints its date credits that brand at the host's place, validated by the picture", async () => {
  const r = post({ text: "This weekend at Moore Square! Swing by and shop local 🎄", ocr_text: "MOORE SQUARE WINTERFAIRE\nSATURDAY DECEMBER 19\n11AM - 4PM\nSAIKO MATCHA HOUSE", validation: "ocr", ocr: { dates: ["2026-12-19"], rows: ["SATURDAY DECEMBER 19"], quotes: { "2026-12-19": "SATURDAY DECEMBER 19" } } });
  const hi = hostItems(HOST, [r], { brands: BRANDS });
  assert.equal(hi.items.length, 1);
  assert.equal(hi.items[0].source.id, "instagram:saikomatchahouse");
  const { candidates } = await processItems([hi.items[0].raw], hi.items[0].source, { now: NOW, handle: "saikomatchahouse" });
  assert.ok(candidates.length >= 1);
  const c = candidates[0];
  assert.equal(String(c.start).slice(0, 10), "2026-12-19");
  assert.equal(c.city, "Raleigh");
  assert.equal(c.source_id, "instagram:saikomatchahouse");
  assert.equal(c.validated_by, "ocr");
  assert.ok(validated(c) || c.hold, "validated, or held with its reason");
});

test("fix 2: a caption that prints its date and names a known brand by handle credits it, with no matcha word in the caption", async () => {
  const r = post({ text: "Vendor spotlight! @amatosweetlover will be with us Saturday, December 19 from 11am to 3pm 🎁" });
  const hi = hostItems(HOST, [r], { brands: BRANDS });
  assert.deepEqual(hi.items.map((i) => i.who.handle), ["amatosweetlover"]);
  const { candidates } = await processItems([hi.items[0].raw], hi.items[0].source, { now: NOW, handle: "amatosweetlover" });
  assert.equal(String(candidates[0].start).slice(0, 10), "2026-12-19");
  assert.equal(candidates[0].state, "NC");
  // before the fix: no matcha word, no event
  assert.equal(hostItems(HOST, [r], {}).items.length, 0);
});

test("fix 2: a lineup with several known brands credits each of them", async () => {
  const r = post({ text: "Meet this week's vendors for the Holiday Market, Sunday Dec 20, 10am-2pm:\n@amatosweetlover @mazaykamatcha @harumatcha.nc @woodworkshop @makrs" });
  const hi = hostItems(HOST, [r], { brands: BRANDS });
  assert.deepEqual(hi.items.map((i) => i.who.handle).sort(), ["amatosweetlover", "harumatcha.nc", "mazaykamatcha"]);
  const ids = new Set();
  for (const it of hi.items) {
    const { candidates } = await processItems([it.raw], it.source, { now: NOW, handle: it.who.handle });
    assert.equal(String(candidates[0].start).slice(0, 10), "2026-12-20");
    assert.equal(candidates[0].venue, "MAKRS Society");
    ids.add(eventId(candidates[0]));
  }
  assert.equal(ids.size, 3);
});

test("fix 2: a flyer that names a brand but prints no date is held: no event is written", async () => {
  const r = post({ text: "So many amazing vendors coming! See the flyer 👀", ocr_text: "WINTERFAIRE VENDORS\nMAZAY KA MATCHA\nCANDLES & CO" });
  const hi = hostItems(HOST, [r], { brands: BRANDS });
  assert.deepEqual(hi.items.map((i) => i.who.handle), ["mazaykamatcha"]);
  const { candidates } = await processItems([hi.items[0].raw], hi.items[0].source, { now: NOW, handle: "mazaykamatcha" });
  assert.equal(candidates.length, 0);
});

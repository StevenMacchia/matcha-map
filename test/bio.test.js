import test from "node:test";
import assert from "node:assert/strict";
import { bioItems, dropCoveredBios } from "../ingest/lib/bio.js";
import { processItems } from "../ingest/lib/pipeline.js";
import { pseudoSource, isPopupBrand, cadenceFor, graphHeavy } from "../ingest/lib/watchlist.js";

process.env.MATCHA_NO_MODEL = "1";
const now = new Date("2026-12-29T18:00:00-05:00");
const acc = (handle, bio, o = {}) => ({ handle, platform: "instagram", status: "watching", bio, ...o });
const read = async (a, cityOf) => (await processItems(bioItems(a, { now, cityOf }), pseudoSource(a), { now, handle: a.handle })).candidates;

test("a dated bio line becomes a proven pop-up with its time, place and city", async () => {
  const [e, ...rest] = await read(acc("nomu.bos", "📍thurs. 12/31 @flighthousefitness 9-11AM\n📍boston popup\n☕️specialty matcha & coffee", { city: "Cambridge", state: "MA" }));
  assert.equal(rest.length, 0);
  assert.equal(e.start, "2026-12-31T09:00:00-05:00");
  assert.equal(e.end, "2026-12-31T11:00:00-05:00");
  assert.equal(e.venue, "@flighthousefitness");
  assert.equal(e.city, "Cambridge");
  assert.equal(e.validated_by, "caption");
  assert.equal(e.validated_from, "https://www.instagram.com/nomu.bos/");
});
test("1/3 in a bio is January 3, not a third; the styled letters read as plain ones", async () => {
  const [e] = await read(acc("matchamootea", "✩ first harvest uji matcha\n✩ 𝐏𝐎𝐏-𝐔𝐏: 1/3, 12-4p @southloopfarmersmarket at Water Tower Place", { city: "Chicago", state: "IL" }));
  assert.equal(e.start, "2027-01-03T12:00:00-06:00");
  assert.equal(e.end, "2027-01-03T16:00:00-06:00");
});
test("two dates are two pop-ups, each with its own place and time", async () => {
  const c = await read(acc("to.mecafe", "Matcha in CLT\n📍1/23:Club Pilates Dilworth |9:30a-1:30p\n📍1/31:Tet Festival Park Expo |12-6p", { city: "Charlotte", state: "NC" }));
  assert.deepEqual(c.map((e) => [e.start.slice(0, 16), e.venue]), [["2027-01-23T09:30", "Club Pilates Dilworth"], ["2027-01-31T12:00", "Tet Festival Park Expo"]]);
});
test("the street on the next line belongs to the date above it", async () => {
  const [e] = await read(acc("dirteamatcha", "mobile matcha bar\n⭑.ᐟ Yoga House Jan. 09 8:30am-2pm\n6421 N 10th St McAllen, Tx ★", { city: "McAllen", state: "TX" }));
  assert.equal(e.address, "6421 N 10th St");
  assert.equal(e.venue, "Yoga House");
});
test("the venue account's city wins over the brand's home; no city anywhere is no event", () => {
  const a = acc("sipsbysean", "Pop ups and matcha\n•@fishcakehawaii Wed 11-3pm (12/30)");
  assert.equal(bioItems(a, { now }).length, 0);
  assert.equal(bioItems(a, { now, cityOf: (h) => (h === "fishcakehawaii" ? { city: "Honolulu", state: "HI" } : null) })[0].hints.city, "Honolulu");
});
test("a pinned town under the date is where the pop-up is", () => {
  const [i] = bioItems(acc("sesamematcha", "Matcha pop-up\nServing Annapolis, MD\nNEXT: JAN 1st @charm.city.links\n📍Catonsville 11am-2pm"), { now });
  assert.deepEqual([i.hints.city, i.hints.state], ["Catonsville", "MD"]);
});
test("not a stop: closed, sold out, tbd, a launch, an old date, a weekday, a date with no place, no matcha", () => {
  const home = { city: "Boston", state: "MA" };
  for (const line of ["WINTER BREAK TILL 1/9 @getdrenchdjax", "1/9 @pottersunion (sold out)", "@lainehonolulu tbd 1/9", "reopening 1/9 at Main Hall", "9/26 @somewhere.nyc", "Pop up every THURSDAY @fishcakehawaii 11AM-3PM", "next pop up 1/9", "1/9-1/12 closed @home", "sign up here for 1/17", "1/2 cup matcha @home"]) {
    assert.equal(bioItems(acc("x.brand", `matcha cart\n${line}`, home), { now }).length, 0, line);
  }
  assert.equal(bioItems(acc("x.brand", "coffee cart\n1/9 @main.hall 9-11am", home), { now }).length, 0);
});
test("a proven post of the same account and day replaces the bio row; an unproven one does not", () => {
  const bio = { id: "b", handle: "x", start: "2027-01-09T00:00:00-05:00", source_url: "https://www.instagram.com/x/" };
  const post = { id: "p", handle: "X", start: "2027-01-09T09:00:00-05:00", source_url: "https://www.instagram.com/p/abc/" };
  const proven = { ...post, validated_by: "caption", validated_from: post.source_url };
  assert.deepEqual(dropCoveredBios([bio, proven]).map((e) => e.id), ["p"]);
  assert.deepEqual(dropCoveredBios([bio, post]).map((e) => e.id), ["b", "p"]);
});
test("a matcha brand that says it pops up gets the full read daily; a shop, a host and a plain cafe do not", () => {
  const a = acc("prosperitea.sd", "matcha pop-up | San Diego", { status: "quiet" });
  assert.ok(isPopupBrand(a));
  assert.equal(cadenceFor(a, now), 24);
  assert.ok(graphHeavy(a, now));
  assert.ok(!isPopupBrand({ ...a, found_via: "shop" }));
  assert.ok(!isPopupBrand({ ...a, role: "host" }));
  assert.ok(!isPopupBrand(acc("cafe", "matcha and coffee, open daily")));
  assert.ok(!isPopupBrand({ ...a, status: "dropped" }));
});

// ---- spare reads (ingest/lib/watchlist.js) ----
import { retryUnreadable, spareOrder, reviveDropped, recordCheck, UNREADABLE } from "../ingest/lib/watchlist.js";
const T = new Date("2026-12-31T20:00:00Z"), ago = (h) => new Date(T - h * 3600000).toISOString();
test("unreadable accounts are asked again after a month, matcha handles first, within the cap", () => {
  const mk = (handle, h, x = {}) => ({ handle, platform: "instagram", status: UNREADABLE, unreadable_prior: "watching", unreadable_at: ago(h), graph_error: "Invalid user id", graph_error_at: ago(h), ...x });
  const list = [mk("sipcart", 900), mk("ube.matcha", 700), mk("new.matcha", 100), mk("tried.matcha", 900, { graph_retried_at: ago(200) }), mk("guess.matcha", 900, { guess: true })];
  assert.deepEqual(retryUnreadable(list, T, 1).map((a) => a.handle), ["ube.matcha"]);
  assert.equal(list[1].status, "watching"); assert.equal(list[1].graph_error, undefined);
  assert.deepEqual(retryUnreadable(list, T, 9).map((a) => a.handle), ["sipcart"]);
});
test("spare reads take the accounts waiting longest for how likely they are to post a pop-up", () => {
  const mk = (handle, status, h, x = {}) => ({ handle, platform: "instagram", status, graph_checked_at: ago(h), ...x });
  const list = [mk("fresh", "watching", 5), mk("brand", "watching", 60), mk("cand", "candidate", 100), mk("host", "watching", 70, { role: "host" }), mk("cafe", "quiet", 200, { found_via: "shop" }), mk("gone", "dropped", 900)];
  assert.deepEqual(spareOrder(list, T).map((a) => a.handle), ["brand", "cand", "cafe", "host"]);
});
test("a dropped brand whose profile says matcha and pop-ups comes back once and is not dropped again", () => {
  const a = { handle: "happysipshtx", platform: "instagram", status: "dropped", bio: "Specialty Lattes & Matchas. Pop-Ups, Markets, Events", first_seen: ago(2000) };
  const other = { handle: "x", platform: "instagram", status: "dropped", bio: "rating matcha", first_seen: ago(2000) };
  assert.deepEqual(reviveDropped([a, other], T), ["happysipshtx"]);
  recordCheck(a, { now: new Date(+T + 70 * 86400000) });
  assert.equal(a.status, "quiet");
  a.status = "dropped"; assert.deepEqual(reviveDropped([a], T), []);
});
test("a town pinned with no state is over the line when the bigger city of that name is next door", async () => {
  const one = async (home, bio) => { const [c] = await read(acc("hercafekc", bio, { name: "HerCafe", ...home })); return `${c.city}, ${c.state} ${c.start}`; };
  const bio = "Home of The First Matcha Cart\n1/3: 10am-12pm @shopblackbirdcollection \n📍Kansas City";
  assert.equal(await one({ city: "Overland Park", state: "KS" }, bio), "Kansas City, MO 2027-01-03T10:00:00-06:00");
  assert.equal(await one({ city: "Baltimore", state: "MD" }, bio.replace("Kansas City", "Columbus")), "Columbus, MD 2027-01-03T10:00:00-05:00"); // far away: the brand's own state
});
// 2027-01-02: fifteen US dates stood in bios the reader skipped.
test("a city in small letters, a list of days, and days in brackets after the place are read", () => {
  const days = (a) => bioItems(a, { now: new Date("2027-01-02T12:00:00-05:00") }).map((i) => [i.bio_day, i.hints.venue, `${i.hints.city}, ${i.hints.state}`]);
  assert.deepEqual(days(acc("matc.hamuse", "matcha bar, dallas, texas \nNext pop up: @thatshotmarket on 1/3 from 12-5pm")), [["2027-01-03", "@thatshotmarket", "Dallas, TX"]]);
  assert.deepEqual(days(acc("ram_cafe", "matcha \n📍 san antonio • pop-up\n📣 upcoming pop-ups:\n01/10 • Pho Sure")), [["2027-01-10", "Pho Sure", "San Antonio, TX"]]);
  assert.deepEqual(days(acc("heymidoriclub", "🍵 Matcha\n🗓️: Jan 10, 16, 17, 23  @pizzakaijusd 10-4pm", { city: "San Diego", state: "CA" })).map((d) => d[0]), ["2027-01-10", "2027-01-16", "2027-01-17", "2027-01-23"]);
  const sean = acc("sipsbysean", "Pop ups matcha\n•@paikohawaii Fri 10-3pm (1/8)\n•@lainehonolulu tbd\n•@fishcakehawaii 11-3pm (12/30,1/2,1/5)", { city: "Honolulu", state: "HI" });
  assert.deepEqual(days(sean).map((d) => d.slice(0, 2)), [["2027-01-08", "@paikohawaii"], ["2027-01-02", "@fishcakehawaii"], ["2027-01-05", "@fishcakehawaii"]]);
  assert.deepEqual(days(acc("x.matcha", "matcha\n📍 london • pop-up\nnext: 1/10 @somewhere")), [], "a city abroad is no US city");
  assert.deepEqual(days(acc("y.matcha", "matcha 📍dallas, texas\nJan 9, 12 - 4pm @venue")).map((d) => d[0]), ["2027-01-09"], "the hours after a comma are not days");
});

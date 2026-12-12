// The published-event rule of 2026-12-10 (ingest/lib/popup-signal.js, docs/VALIDATION.md "Accounts that are not matcha pop-ups"): a Graph
// post or a finder row is published only when something says matcha. Rows are the real ones the city pages carried on 2026-12-06.
import test from "node:test";
import assert from "node:assert/strict";
import { popupSignal, isPopup, hasMatchaWord, hasStrongWord, textSignal, nameHasMatcha, squash, buildSignalData, accountOf, REASONS } from "../ingest/lib/popup-signal.js";
import { keepEvent, mergeEvents, clean } from "../ingest/lib/write.js";
import { itemToCandidates } from "../ingest/lib/pipeline.js";

process.env.MATCHA_NO_MODEL = "1";
const now = new Date("2026-12-09T20:00:00Z");

// The accounts as data/sources.json and data/watchlist.json hold them (kind venue, no matcha word anywhere), plus two real brands.
const DATA = buildSignalData({
  sources: [
    { id: "downtown-dallas", brand: "Downtown Dallas, Inc.", instagram: "downtown_dallas", kind: "venue" },
    { id: "shesinvited", brand: "SHE’S INVITED—Twin Cities Community💌", instagram: "shesinvited", kind: "venue" },
    { id: "jessnajem", brand: "JESSNAJEM | Australian Leather Studio", instagram: "jessnajem", kind: "venue" },
    { id: "caffeine-depot", brand: "Caffeine Depot", instagram: "caffeine.depot", kind: "popup", about: "Vietnamese coffee and premium matcha at Bay Area markets" },
    { id: "match-a-chicago", brand: "MATCH | A", instagram: "match_a_chicago", kind: "cafe" },
    { id: "himori-cafe", brand: "Himori Cafe", instagram: "himoricafe.htx", kind: "popup" },
    { id: "hercafe-kc", brand: "HerCafe", instagram: "hercafekc", kind: "popup" },
  ],
  watchlist: [
    { handle: "downtown_dallas", bio: "Downtown Dallas, Inc., has been the principal advocate, champion & steward of Downtown for 67 years." },
    { handle: "hercafekc", bio: "Home of The First Matcha Cart 🍵\nupcoming public popups" },
    { handle: "himoricafe.htx", bio: "☕️ a moment of joy in every cup\n🍵 Next Pop-Up: check pinned post" },
  ],
  allow: { "himori-cafe": { why: "Houston matcha pop-up collective" } },
});
const graph = (o = {}) => ({ id: "e", via: "graph", source_id: "downtown-dallas", brand: "Downtown Dallas, Inc.", handle: "downtown_dallas", title: "Downtown Dallas, Inc. pop-up at Dock Local", description: "Here’s your Downtown Dallas Weekly Round-Up: December 6–12", source_text: "Thursday, December 10 AYCE Seafood Boil at Dock Local 5:30–8:30 PM", venue: "Dock Local", address: "", city: "Dallas", state: "TX", start: "2026-12-10T17:30:00-06:00", menu: [], ...o });
const finder = (o = {}) => ({ id: "f", via: "eventbrite", source_id: "eventbrite:dog-moms-of-los-angeles", brand: "Dog Moms of Los Angeles", title: "Pup Cup Social", description: "Bring your dog, meet the pack", venue: "Griffith Park", address: "", city: "Los Angeles", state: "CA", start: "2026-12-12T10:00:00-08:00", menu: [], ...o });

test("matcha words: matcha, 抹茶, whisk, tea, cha, the kinds, the drinks list; a name's letters squashed", () => {
  for (const w of ["a matcha pop-up", "抹茶ラテ", "whisk'd pop-up", "Whisked at the market", "iced tea and lattes", "cha cha bar", "hojicha flight", "strawberry matcha latte"]) assert.equal(hasMatchaWord(w), true, w);
  for (const w of ["Seafood boil at Dock Local", "Prosperitea", "steak night", "chai latte", "the teacher's lounge"]) assert.equal(hasMatchaWord(w), false, w);
  assert.equal(squash("MATCH | A"), "matcha");
  assert.equal(nameHasMatcha("MATCH | A"), true);
  assert.equal(nameHasMatcha("M A T C H A   C L U B"), true);
  assert.equal(nameHasMatcha("Prosperitea"), true); // "tea" as a word fails, but it ends the name: the brand regex of quality.js has always counted it
  assert.equal(nameHasMatcha("J O Y  F L O W E R  P O T", "joyflowerpotnyc"), false);
});

test("a Graph post of an account with no matcha word in post, name or bio is not published", () => {
  assert.deepEqual(popupSignal(graph(), DATA), { ok: false, reason: REASONS.noWord });
  const she = graph({ source_id: "shesinvited", brand: "SHE’S INVITED—Twin Cities Community💌", handle: "shesinvited", title: "SHE’S INVITED pop-up", description: "This SUNDAY at centro_twincities All Girls - Dolly Parton Cowgirl Xmas Party 12/6", source_text: null, venue: "", city: "Minneapolis", state: "MN" });
  assert.equal(isPopup(she, DATA), false);
  const leather = graph({ source_id: "jessnajem", brand: "JESSNAJEM | Australian Leather Studio", handle: "jessnajem", title: "JESSNAJEM pop-up", description: "Last one of 2026, Sydney", source_text: "leather journal workshops: NYC: Sun 6 Dec at regular_nyc, 157 Lafayette St", venue: "", address: "157 Lafayette St", city: "New York", state: "NY" });
  assert.equal(isPopup(leather, DATA), false);
});

test("the post text, the account's name, its bio, the candidate-time stamp or the allow list each publish it", () => {
  assert.equal(popupSignal(graph({ description: "Matcha pop-up with the Downtown Dallas holiday market" }), DATA).by, "text");
  assert.equal(popupSignal(graph({ source_text: "Dec 10: hojicha and matcha lattes at Dock Local" }), DATA).by, "text");
  // tea, cha and whisk alone are not the post's word (2026-12-12): the round-up's "Holiday Tea at The French Room" kept five hotel rows
  for (const t of ["Holiday Tea at The French Room November 4", "12/15 International Tea Day Drink Tea and Play", "cha cha bar night", "whisk the eggs"]) {
    assert.deepEqual(popupSignal(graph({ source_text: t }), DATA), { ok: false, reason: REASONS.noWord }, t);
    assert.equal(hasStrongWord(t), false, t);
  }
  assert.equal(hasStrongWord("strawberry matcha latte"), true);
  assert.equal(hasStrongWord("抹茶ラテ"), true);
  // but a name or a bio still counts them: a tea house's bio
  assert.equal(popupSignal(graph({ source_id: "sip-plano", brand: "Sip", handle: "sipplano", description: "pop-up at the market" }), buildSignalData({ sources: [{ id: "sip-plano", brand: "Sip", instagram: "sipplano" }], watchlist: [{ handle: "sipplano", bio: "a tea house in Plano" }] })).by, "bio");
  assert.equal(popupSignal(graph({ menu: ["strawberry matcha"] }), DATA).by, "text");
  assert.equal(popupSignal(graph({ signal: "text" }), DATA).by, "stamp"); // the whole caption printed it, outside the kept first line and date window
  assert.equal(popupSignal(graph({ source_id: "match-a-chicago", brand: "MATCH | A", handle: "match_a_chicago", description: "MATCH-A × FELLOW mug drop" }), DATA).by, "name");
  assert.equal(popupSignal(graph({ source_id: "hercafe-kc", brand: "HerCafe", handle: "hercafekc", description: "menu for december" }), DATA).by, "bio");
  assert.equal(popupSignal(graph({ source_id: "caffeine-depot", brand: "Caffeine Depot", handle: "caffeine.depot", description: "see you at the market" }), DATA).by, "bio"); // sources.json `about`
  assert.equal(popupSignal(graph({ source_id: "himori-cafe", brand: "Himori Cafe", handle: "himoricafe.htx", description: "sushi, drinks and sweet treats at NoriNori" }), DATA).by, "allow");
  // the allow list is read by id or by handle, and never for a pseudo source
  assert.equal(accountOf(graph({ source_id: "himori-cafe" }), DATA).allowed, true);
  assert.equal(accountOf(finder({ source_id: "eventbrite:himori-cafe", brand: "himori-cafe" }), DATA).allowed, false);
});

test("a finder row needs a matcha word in its title or description and a venue or street; the organizer name alone is not the word", () => {
  assert.deepEqual(popupSignal(finder(), DATA), { ok: false, reason: REASONS.noWord });
  assert.equal(popupSignal(finder({ title: "Matcha & Pups Social" }), DATA).by, "text");
  assert.equal(popupSignal(finder({ description: "GLY Solutions pours matcha lattes for the vendors" }), DATA).by, "text");
  assert.deepEqual(popupSignal(finder({ title: "Mahjong & Matcha", venue: "", address: "" }), DATA), { ok: false, reason: REASONS.noPlace });
  assert.equal(popupSignal(finder({ title: "Mahjong & Matcha", venue: "", address: "297 East Main Street" }), DATA).ok, true);
  // "Dasher & Crank / Matcha Café" hosting a storytelling night: the listing site's organizer name does not count
  assert.equal(isPopup(finder({ source_id: "allevents:dasher-crank-matcha-cafe", brand: "Dasher & Crank / Matcha Café", via: "allevents", title: "fridays: a storytelling night" }), DATA), false);
  // but a data/sources.json brand read on its own calendar does: Caffeine Depot's market dates on ma.to say "serves drinks"
  const cd = finder({ via: "mato", source_id: "caffeine-depot", brand: "Caffeine Depot", handle: "caffeine.depot", title: "Regional Farmers Market", description: "Regional Farmers Market hosts Caffeine Depot's pop-up from 9AM-2PM. Caffeine Depot serves drinks at the market." });
  assert.equal(popupSignal(cd, DATA).by, "bio");
  assert.equal(popupSignal(finder({ via: "mato", source_id: "mira-matcha", brand: "Mira Matcha", title: "Craftmas Wonderland", description: "" }), DATA).by, "name");
  // a matcha brand's own calendar with no place keeps its row (whisk'd's "Holiday Studio Popup" on ma.to): the map shows it as "without a place yet"
  assert.equal(popupSignal(finder({ via: "mato", source_id: "whiskd-tea", brand: "whisk'd", title: "Holiday Studio Popup", description: "", venue: "", address: "" }), DATA).by, "name");
  assert.equal(popupSignal(finder({ via: "website", source_id: "caffeine-depot", brand: "Caffeine Depot", handle: "caffeine.depot", title: "Holiday market", description: "", venue: "", address: "" }), DATA).by, "bio");
  assert.equal(popupSignal(finder({ via: "meetup", source_id: "meetup:nerdy-30s-ladies-of-portland", brand: "Nerdy 30s Ladies of Portland", title: "Matcha and Powell's!", venue: "", address: "" }), DATA).reason, REASONS.noPlace);
  // the venue's name is not the listing's word: a cookie class at Matcha Boba House is a cookie class
  assert.equal(isPopup(finder({ via: "allevents", source_id: "allevents:sugarbyshelly", brand: "SugarbyShelly", title: "CUTE CHRISTMAS COOKIE CLASS", description: "", venue: "Matcha Boba House", address: "297 East Main Street" }), DATA), false);
});

test("a row whose brand is the finder placeholder with no venue and no address is never published", () => {
  for (const brand of ["Matcha event", "Matcha pop-up", ""]) {
    assert.deepEqual(popupSignal(finder({ source_id: "allevents:event", brand, title: "Design Matcha Demo", venue: "", address: "" }), DATA), { ok: false, reason: REASONS.placeholder }, brand);
    assert.equal(keepEvent(finder({ source_id: "allevents:event", brand, title: "Design Matcha Demo", venue: "", address: "", kind: "popup", category: "matcha" })), false, brand);
  }
  assert.equal(popupSignal(finder({ source_id: "allevents:event", brand: "Matcha event", title: "Design Matcha Demo", venue: "Studio 7", address: "" }), DATA).ok, true);
});

test("hashtag finds, mentions, hand entries and series rows keep their own rules", () => {
  for (const via of ["hashtag", "mention", "dm", "intake", "manual", "sweep", "paste", "series", "social-search"]) {
    assert.deepEqual(popupSignal({ via, source_id: via === "hashtag" ? "hashtag:snoopy" : "some-brand", brand: "Snoopy", title: "x", venue: "" }, DATA), { ok: true, by: "other" }, via);
  }
});

test("keepEvent and mergeEvents apply it to the real accounts of 2026-12-06, and the daily merge cleans a stored row", () => {
  const data = (o) => ({ ...graph(o), kind: "popup", category: "matcha", country: "US", confidence: "likely", status: "upcoming", extracted_by: "rule", evidence: [] });
  assert.equal(keepEvent(data()), false); // Downtown Dallas, Inc.: the real data/watchlist.json bio has no matcha word
  assert.equal(keepEvent(data({ description: "Matcha pop-up at the holiday market" })), true);
  const r = mergeEvents([clean(data())], [], { now, liveSourceIds: [] });
  assert.equal(r.events.length, 0);
  assert.equal(r.stats.cleaned, 1);
});

test("textSignal: the candidate's own text, or the whole caption of a one-stop post; a round-up stamps only the matcha stop", () => {
  const cap = ["Weekly round-up: Holiday Tea at The French Room Jan 10; matcha pop-up at Dock Local Jan 12"];
  assert.equal(textSignal({ title: "pop-up at The French Room", source_text: "Holiday Tea at The French Room Jan 10" }, cap, { single: false }), null);
  assert.equal(textSignal({ title: "pop-up at Dock Local", source_text: "matcha pop-up at Dock Local Jan 12" }, cap, { single: false }), "text");
  assert.equal(textSignal({ title: "pop-up at The French Room", source_text: "Holiday Tea at The French Room Jan 10" }, cap, { single: true }), "text");
  assert.equal(textSignal({ title: "pop-up", source_text: "" }, ["see you Saturday"], { single: true }), null);
});

test("the candidate carries signal: text when the whole caption printed a matcha word, and null when it did not", async () => {
  const src = { id: "creamedtx", brand: "Creamed | HTX", home_city: "Houston", home_state: "TX", instagram: "creamedtx", schedule_kind: "manual", adapter: "manual", kind: "venue", category: "matcha" };
  const post = (text) => ({ source_url: "https://www.instagram.com/p/DgYwg_KmI-X/", text, published_at: "2026-12-08T15:00:00+0000", media_type: "IMAGE" });
  const [a] = await itemToCandidates(post("Pop-up this Saturday, December 12 at Malbon Houston, 713 Heights Blvd!\nThe menu: basque cheesecake, pecan caramel\nand our matcha tres leches for the first time"), src, now, "creamedtx");
  assert.equal(a.signal, "text");
  assert.equal(clean(a).signal, "text");
  const [b] = await itemToCandidates(post("Pop-up this Saturday, December 12 at Malbon Houston, 713 Heights Blvd!\nThe menu: basque cheesecake, pecan caramel"), src, now, "creamedtx");
  assert.equal(b.signal, null);
});

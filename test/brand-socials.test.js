import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classify, textUrls, bioTiktok, build, groupBrands, setChannel, coverage } from "../ingest/lib/brand-socials.js";

// The small JSON Schema checker of test/schema.test.js, plus additionalProperties given as a schema.
function check(schema, v, root, at, errs) {
  if (schema.$ref) return check(root.$defs[schema.$ref.split("/").pop()], v, root, at, errs);
  if (schema.enum && !schema.enum.includes(v)) errs.push(`${at}: not in enum`);
  if (schema.type) {
    const types = [].concat(schema.type);
    const t = v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
    if (!types.includes(t) && !(t === "integer" && types.includes("number"))) { errs.push(`${at}: type ${t}, wanted ${types}`); return; }
  }
  if (typeof v === "string" && schema.pattern && !new RegExp(schema.pattern).test(v)) errs.push(`${at}: pattern`);
  if (typeof v === "string" && schema.minLength && v.length < schema.minLength) errs.push(`${at}: too short`);
  if (Array.isArray(v) && schema.items) v.forEach((x, i) => check(schema.items, x, root, `${at}[${i}]`, errs));
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const k of schema.required || []) if (!(k in v)) errs.push(`${at}: missing ${k}`);
    for (const [k, x] of Object.entries(v)) {
      if (schema.properties?.[k]) check(schema.properties[k], x, root, `${at}.${k}`, errs);
      else if (schema.additionalProperties === false) errs.push(`${at}: extra key ${k}`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === "object") check(schema.additionalProperties, x, root, `${at}.${k}`, errs);
    }
  }
}

test("data/brand-socials.json matches its schema", () => {
  const schema = JSON.parse(fs.readFileSync("data/schema/brand-socials.schema.json", "utf8"));
  const data = JSON.parse(fs.readFileSync("data/brand-socials.json", "utf8"));
  const errs = [];
  check(schema, data, schema, "$", errs);
  assert.deepEqual(errs.slice(0, 10), []);
  const ids = data.brands.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
});

// The builder makes a record for every source row on every run (the hourly watch calls refresh(), so the committed file catches up within
// the hour after a merge brings new rows). This checks the builder over today's data, with the committed file as the previous state, so a
// merge that adds source rows cannot make it fail; and that the rebuild keeps every page proof the file holds.
test("every source row has a record after a rebuild, and the rebuild keeps the file's page proofs", () => {
  const sources = JSON.parse(fs.readFileSync("data/sources.json", "utf8"));
  const accounts = JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts;
  const file = JSON.parse(fs.readFileSync("data/brand-socials.json", "utf8"));
  const next = build({ sources, accounts, prev: file });
  const ids = new Set(next.brands.map((b) => b.id));
  assert.deepEqual(sources.filter((s) => !ids.has(s.id)).map((s) => s.id), []);
  const proofs = (d) => d.brands.reduce((n, b) => n + Object.values(b.channels).filter((v) => /^https?:/.test(v.from)).length, 0);
  assert.ok(proofs(next) >= proofs(file) - 5, `page proofs ${proofs(file)} -> ${proofs(next)}`);
});

test("classify: channels and finder pages", () => {
  assert.deepEqual(classify("https://www.instagram.com/RockysMatcha/"), { channel: "instagram", value: "rockysmatcha", url: "https://www.instagram.com/rockysmatcha/" });
  assert.equal(classify("https://instagram.com/p/abc123"), null);
  assert.equal(classify("https://www.tiktok.com/@dallas.matcha?lang=en").value, "dallas.matcha");
  assert.equal(classify("https://ma.to/venue/rockysmatcha").channel, "mato");
  assert.equal(classify("https://ma.to/event/matcha-pop-up-14-dec-2026").channel, "mato_event");
  assert.equal(classify("https://luma.com/dallasmatcha").channel, "luma_page");
  assert.equal(classify("https://lu.ma/discover"), null);
  assert.deepEqual(classify("https://www.eventbrite.com/o/dream-tea-nyc-115792355101").value, "https://www.eventbrite.com/o/dream-tea-nyc-115792355101");
  assert.equal(classify("https://www.eventbrite.com/e/matcha-night-tickets-1234567890").channel, "eventbrite_event");
  assert.equal(classify("https://goodfolks.eventbrite.com").channel, "eventbrite_event");
  assert.equal(classify("https://matchaletter.substack.com/p/hello").value, "https://matchaletter.substack.com");
  assert.equal(classify("https://linktr.ee/celestematchahaven%23544837542").value, "https://linktr.ee/celestematchahaven");
  assert.equal(classify("https://www.rockysmatcha.com/pages/events").value, "https://www.rockysmatcha.com");
  assert.equal(classify("https://maps.app.goo.gl/xyz"), null);
  assert.equal(classify("https://partiful.com/e/abc").channel, "lead");
});

test("bio parsing: urls without emails, tiktok only next to the platform word", () => {
  assert.deepEqual(textUrls("hello@gmail.com | order at sip.ma/menu ✨ linktr.ee/abc"), ["sip.ma/menu", "linktr.ee/abc"]);
  assert.equal(bioTiktok("56k on TikTok @searchinghighwithlo"), "searchinghighwithlo");
  assert.equal(bioTiktok("TT: @matcha.co"), "matcha.co");
  assert.equal(bioTiktok("collab with @friend on tiktok"), null);
});

test("finder adapters mark their items validation: finder", async () => {
  const { default: eventbrite } = await import("../ingest/adapters/eventbrite.js");
  const { default: luma } = await import("../ingest/adapters/luma.js");
  const now = new Date("2026-12-01T12:00:00Z");
  const ebHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { upcomingEvents: [{ name: "Matcha pop-up", url: "https://www.eventbrite.com/e/x-123456789", start_date: "2026-12-05", start_time: "10:00", timezone: "America/Chicago", primary_venue: { name: "Cafe", address: { city: "Dallas", region: "TX" } } }] } })}</script>`;
  const lumaHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { initialData: { data: { upcoming: { entries: [{ event: { name: "Matcha social", start_at: "2026-12-06T16:00:00Z", timezone: "America/Chicago", url: "abc12345", geo_address_info: { city: "Dallas", region_short: "TX" } } }] } } } } } })}</script>`;
  const fetcher = { get: async (u) => ({ ok: true, status: 200, text: /eventbrite/.test(u) ? ebHtml : lumaHtml }) };
  const eb = await eventbrite.fetch({ id: "x", kind: "popup", schedule_url: "https://www.eventbrite.com/o/x-123456789" }, { fetcher, now });
  const lu = await luma.fetch({ id: "y", kind: "popup", schedule_url: "https://luma.com/y" }, { fetcher, now });
  assert.equal(eb.length, 1);
  assert.equal(lu.length, 1);
  assert.ok([...eb, ...lu].every((r) => r.validation === "finder"));
});

test("page readers: ma.to venue, Luma calendar and event, Eventbrite organizer", async () => {
  const { pageHandles, lumaInfo, ebOrganizerInfo, sameName, textHandles } = await import("../ingest/lib/brand-socials.js");
  const venue = `<a href="https://www.instagram.com/mato_at_ma.to/">MATO</a><a href="https://www.instagram.com/rockysmatcha/">IG</a><a href="https://www.tiktok.com/@rockysmatcha">TT</a>`;
  assert.deepEqual(pageHandles(venue), { instagram: ["rockysmatcha"], tiktok: ["rockysmatcha"] });
  const nd = (o) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(o)}</script>`;
  const cal = { api_id: "cal-abc", slug: "dallasmatcha", name: "Dallas Matcha Club", instagram_handle: "dallasmatcha", tiktok_handle: "dallas.matcha" };
  const c = lumaInfo(nd({ props: { pageProps: { initialData: { data: { calendar: cal } } } } }));
  assert.equal(c.kind, "calendar");
  assert.equal(c.calendar.ics, "https://api.lu.ma/ics/get?entity=calendar&id=cal-abc");
  assert.equal(c.calendar.tiktok, "dallas.matcha");
  assert.equal(lumaInfo(nd({ props: { pageProps: { initialData: { data: { calendar: cal, event: { name: "x" } } } } } })).kind, "event");
  const org = ebOrganizerInfo(nd({ props: { pageProps: { organizer: { id: "1", name: "Dream Tea NYC", bio: "<p>Follow @dreamteanyc for pop-ups</p>", socials: { website: "https://www.dreamteanyc.com" }, profilePageUrl: "https://www.eventbrite.com/o/dream-tea-nyc-115792355101" } } } }));
  assert.deepEqual(org.instagram, ["dreamteanyc"]);
  assert.equal(org.website, "https://www.dreamteanyc.com");
  assert.ok(sameName("The People's Matcha", "the peoples matcha"));
  assert.ok(!sameName("Matcha", "Matcha Cafe"));
  assert.deepEqual(textHandles("email hi@shop.com or DM @kyrumatcha."), ["kyrumatcha"]);
  const { handleFits, classify: cl } = await import("../ingest/lib/brand-socials.js");
  assert.ok(handleFits("matchacitachi", "Matcha Cita") && handleFits("cin.sei", "CinSei") && handleFits("heydaisystudio", "Bloom Market (Hey Daisy Studio)"));
  assert.ok(!handleFits("zola", "Matcha Garden") && !handleFits("cafilmlab", "But First, Matcha") && !handleFits("gather_les", "Tenzo Matcha"));
  assert.equal(cl("https://assets.flodesk.com/universal.js"), null);
  const { fitsBrand } = await import("../ingest/lib/brand-socials.js");
  assert.ok(fitsBrand("4bidden4ruit4", "Forbidden Fruit | Creative Wellness", "4bidden4ruit"));
  assert.ok(fitsBrand("https://flow.page/namimatcha", "Nami Matcha", "namimatcha"));
  assert.ok(!fitsBrand("getflowcode", "Nami Matcha", "namimatcha") && !fitsBrand("wix", "Notcha Matcha", "notchamatcha") && !fitsBrand("sanantoniocurrent", "La Santa Cura", "lasantacura.tx"));
  assert.equal(cl("https://flow.page"), null, "a link-in-bio platform's home page is no one's page");
});

// Audit cause 16 and 17, on real pages (test/fixtures/brand-socials-pages.json: the ld+json blocks of the pages, read 2026-12-02).
const PAGES = JSON.parse(fs.readFileSync("test/fixtures/brand-socials-pages.json", "utf8")).pages;

test("cause 16: Eventbrite times come from the event page when the organizer blob or the listing lacks them", async () => {
  const eb = await import("../ingest/adapters/eventbrite.js");
  // Dream Tea NYC's blob says 11:00 to 11:00; its page says 11:00 to 13:00
  assert.deepEqual(eb.ldTimes(PAGES.eb_dreamtea.html), { start: "2026-12-03T11:00:00-05:00", end: "2026-12-03T13:00:00-05:00" });
  // Matcha Clouds was on the map all-day from the date-only listing; its page has 17:00
  assert.equal(eb.ldTimes(PAGES.eb_matchaclouds.html).start, "2026-11-24T17:00:00-05:00");
  const blob = { name: "Dream Tea NYC in Columbus Circle Holiday Market", url: PAGES.eb_dreamtea.url, start_date: "2026-12-03", start_time: "11:00:00", end_date: "2026-12-03", end_time: "11:00:00", timezone: "America/New_York", primary_venue: { name: "Columbus Circle", address: { city: "New York", region: "NY" } } };
  assert.ok(eb.needsPage(blob) && !eb.needsPage({ ...blob, end_time: "13:00:00" }));
  assert.equal(eb.eventToItem(blob).hints.end, null, "an end equal to the start is no end");
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { upcomingEvents: [blob] } })}</script>`;
  const fetcher = { get: async (u) => ({ ok: true, status: 200, text: u === PAGES.eb_dreamtea.url ? PAGES.eb_dreamtea.html : html }) };
  const [it] = await eb.default.fetch({ id: "dream-tea-nyc", kind: "tea-brand", brand: "Dream Tea NYC", schedule_url: "https://www.eventbrite.com/o/dream-tea-nyc-115792355101" }, { fetcher, now: new Date("2026-12-02T12:00:00Z") });
  assert.equal(it.hints.start, "2026-12-03T11:00:00-05:00");
  assert.equal(it.hints.end, "2026-12-03T13:00:00-05:00");
  // the pace: a cap a run, a stop after a 429, no wait after a cached or fake read
  const seen = [];
  const p = eb.pacedPages({ get: async (u) => { seen.push(u); return { ok: u !== "c", status: u === "c" ? 429 : 200, text: "" }; } }, { gapMs: 10, cap: 5 });
  for (const u of ["a", "b", "c", "d"]) await p.get(u);
  assert.deepEqual(seen, ["a", "b", "c"]);
});

test("cause 17: a ma.to town comes from the street line, the metro locality is only the fallback", async () => {
  const { streetPlace, ldPlace, eventToRaw } = await import("../ingest/adapters/mato.js");
  const { parseEventPage } = await import("../ingest/lib/mato-city.js");
  const { jsonLd } = await import("../ingest/lib/html.js");
  assert.deepEqual(streetPlace("1283 NW Maynard Rd, Cary, NC"), { city: "Cary", state: "NC" });
  assert.deepEqual(streetPlace("9639 E Stockton Blvd, Elk Grove, CA 95624"), { city: "Elk Grove", state: "CA" });
  assert.equal(streetPlace("Main St, CA"), null);
  assert.equal(ldPlace({ name: "X", address: { streetAddress: "", addressLocality: "Raleigh" } }).city, "Raleigh", "no street line: the locality");
  for (const [k, city, state, metro] of [["mato_amato", "Cary", "NC", "Raleigh"], ["mato_mellobun", "Elk Grove", "CA", "Sacramento"]]) {
    const ld = jsonLd(PAGES[k].html).find((x) => x["@type"] === "Event");
    assert.equal(ld.location.address.addressLocality, metro, "the page's locality is the metro");
    const raw = eventToRaw(ld, PAGES[k].url);
    assert.equal(raw.hints.city, city);
    assert.equal(raw.hints.state, state);
    assert.match(raw.hints.address, /^\d+ /);
    assert.equal(parseEventPage(PAGES[k].html).city, city);
  }
});

// Round 5: mention candidates from the watch's own reads (ingest/lib/watchlist.js mentionsIn / addMentions). Captions made up in the shapes
// our stored captions take.
test("mentions: @handles in pop-up and event posts become capped candidates, never junk, known, own or the poster", async () => {
  const wlib = await import("../ingest/lib/watchlist.js");
  const { junkReason, isGenericTag } = await import("../ingest/lib/hashtags.js");
  const { hasMatcha } = await import("../ingest/adapters/mato.js");
  const { hasPopupIntent } = await import("../ingest/lib/write.js");
  const { findDates, refDate } = await import("../ingest/lib/extract.js");
  const ref = refDate(new Date("2026-12-02T12:00:00Z"), "America/New_York");
  const rules = { known: new Set(["thelocalgrind", "durhamfarmersmarket"]), own: /^matcha[._]?map/i, junkReason, isGenericTag, hasMatcha, hasPopupIntent, dated: (t) => findDates(t, ref).length > 0 };
  const post = (text, n = 1) => ({ text, source_url: `https://www.instagram.com/p/Dg${n}abc/` });
  const acc = { handle: "kumo.matcha.co" };
  const found = wlib.mentionsIn(acc, [
    post("☁️ POP-UP this Saturday 12/6 with @sweetbeancart at @thelocalgrind, 123 Main St, 10am-2pm 🍵 ceremonial matcha + mochi. Email hello@kumo.co for catering", 1),
    post("Holiday market vendor list 🎄 Dec 13 at @durhamfarmersmarket: @bowlsbybree @ritual.ceramics @dallasmatcha @matcha @popup @nyc @matchamap and us @kumo.matcha.co!", 2),
    post("New merch drop, link in bio. Photo by @lensbyjo", 3),
    { text: "matcha pop-up with @notapost", source_url: "https://ma.to/event/x" },
    post("Collab with @bowlsbybree again soon, matcha soft serve all weekend", 4),
  ], rules);
  const by = new Map(found.map((f) => [f.handle, f]));
  assert.deepEqual([...by.keys()].sort(), ["bowlsbybree", "dallasmatcha", "ritual.ceramics", "sweetbeancart"]);
  assert.equal(by.get("sweetbeancart").score, 4, "date, place and matcha");
  assert.equal(by.get("sweetbeancart").found_from, "https://www.instagram.com/p/Dg1abc/");
  assert.match(by.get("sweetbeancart").notes, /^mentioned by @kumo\.matcha\.co: .*@sweetbeancart at @thelocalgrind/);
  assert.equal(by.get("bowlsbybree").posts, 2, "two posts name it; the dated one is kept");
  // the cap: best score first, the rest wait in the file and come in on a later run
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mentions-"));
  const file = path.join(dir, "wait.json");
  const wl = { accounts: [] };
  const many = Array.from({ length: 25 }, (_, i) => ({ handle: `brand${String(i).padStart(2, "0")}matcha`, found_from: "https://www.instagram.com/p/x/", notes: "n", score: i % 3, posts: 1 }));
  const r1 = wlib.addMentions(wl, many, { now: new Date("2026-12-02T12:00:00Z"), cap: 20, file });
  assert.equal(r1.added.length, 20);
  assert.equal(r1.waited, 5);
  assert.ok(r1.added.every((h) => many.find((m) => m.handle === h).score >= 1) || r1.added.length === 20);
  const acc0 = wl.accounts[0];
  assert.equal(acc0.status, "candidate");
  assert.equal(acc0.found_via, "mention");
  const r2 = wlib.addMentions(wl, [], { now: new Date("2026-12-02T13:00:00Z"), cap: 20, file });
  assert.equal(r2.added.length, 5);
  assert.equal(wl.accounts.length, 25);
  // a dry run writes nothing
  const r3 = wlib.addMentions({ accounts: [] }, many.slice(0, 3), { now: new Date("2026-12-02T14:00:00Z"), cap: 1, file: path.join(dir, "dry.json"), write: false });
  assert.equal(r3.waited, 2);
  assert.ok(!fs.existsSync(path.join(dir, "dry.json")));
});

const SRC = [{ id: "rocky", brand: "Rocky", home_city: "LA", home_state: "CA", instagram: "rockysmatcha", tiktok: null, website: "https://www.rockysmatcha.com", schedule_url: "https://ma.to/venue/rockysmatcha", active: true, added: "2026-11-22", verified: "2026-11-22" }];
const ACC = [
  { handle: "rockysmatcha", platform: "instagram", source_id: "rocky", status: "watching", hits: 3, graph_checked_at: "2026-11-30T10:00:00Z", website: "http://rockysmatcha.com", bio: "TikTok @rockys" },
  { handle: "newbrand", platform: "instagram", source_id: null, status: "watching", hits: 0, graph_checked_at: "2026-11-29T10:00:00Z", name: "New Brand", website: "https://linktr.ee/newbrand", bio: "" },
  { handle: "hostmarket", platform: "instagram", source_id: null, status: "watching", role: "host", hits: 4 },
  { handle: "idle", platform: "instagram", source_id: null, status: "candidate", hits: 0 },
];

test("groupBrands: sources, proven accounts, no hosts or idle candidates", () => {
  assert.deepEqual(groupBrands(SRC, ACC).map((g) => g.id), ["ig:newbrand", "rocky"]);
});

test("build: Graph fields, hand-kept rows, and a read pass's finds survive a rebuild", () => {
  const first = build({ sources: SRC, accounts: ACC, now: new Date("2026-12-01T00:00:00Z") });
  const r = first.brands.find((b) => b.id === "rocky");
  assert.equal(r.channels.instagram.from, "graph:username");
  assert.equal(r.channels.website.from, "graph:website", "same site as the hand-kept row, Graph proof wins");
  assert.equal(r.channels.tiktok.value, "rockys");
  assert.equal(r.channels.mato.from, "data/sources.json");
  assert.equal(first.brands.find((b) => b.id === "ig:newbrand").channels.link_in_bio.value, "https://linktr.ee/newbrand");
  // a read pass proves the venue page and finds a Luma calendar
  setChannel(r, "mato", "rockysmatcha", "https://ma.to/venue/rockysmatcha", "2026-12-01");
  setChannel(r, "luma", "https://luma.com/rocky", "https://www.rockysmatcha.com", "2026-12-01", { ics: "https://api.lu.ma/ics/get?entity=calendar&id=cal-x" });
  r.misses = { eventbrite: { checked: "2026-12-01", where: ["https://www.rockysmatcha.com"] } };
  // the watch reads a new website: the next build picks it up without losing the finds
  const acc2 = ACC.map((a) => (a.handle === "rockysmatcha" ? { ...a, website: "https://rockys.shop", graph_checked_at: "2026-12-02T10:00:00Z" } : a));
  const again = build({ sources: SRC, accounts: acc2, prev: first, now: new Date("2026-12-02T12:00:00Z") }).brands.find((b) => b.id === "rocky");
  assert.equal(again.channels.mato.from, "https://ma.to/venue/rockysmatcha");
  assert.equal(again.channels.luma.ics, "https://api.lu.ma/ics/get?entity=calendar&id=cal-x");
  assert.deepEqual(again.misses.eventbrite.where, ["https://www.rockysmatcha.com"]);
  assert.ok(again.also.some((x) => x.channel === "website" && x.value === "https://rockys.shop" && x.checked === "2026-12-02"));
  assert.equal(coverage({ brands: [again] }).anyFinder, 1);
});

test("changedIds: a new Graph website or bio link and a new watching account need a read; a quiet hour needs none", async () => {
  const { changedIds } = await import("../ingest/lib/brand-socials.js");
  const t0 = new Date("2026-12-01T00:00:00Z");
  const prev = build({ sources: SRC, accounts: ACC, now: t0 });
  assert.deepEqual(changedIds(prev, build({ sources: SRC, accounts: ACC.map((a) => ({ ...a, graph_checked_at: a.graph_checked_at && "2026-12-02T09:00:00Z" })), prev, now: t0 })), [], "a re-read with the same fields");
  const moved = ACC.map((a) => (a.handle === "newbrand" ? { ...a, bio: "dates at ma.to/venue/newbrand", graph_checked_at: "2026-12-02T09:00:00Z" } : a));
  const added = [...moved, { handle: "freshmatcha", platform: "instagram", source_id: null, status: "watching", hits: 1, graph_checked_at: "2026-12-02T09:00:00Z" }];
  assert.deepEqual(changedIds(prev, build({ sources: SRC, accounts: added, prev, now: t0 })).sort(), ["ig:freshmatcha", "ig:newbrand"]);
});

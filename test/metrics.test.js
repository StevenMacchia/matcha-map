// Metrics: the bot classifier, the one-row-per-event counting and rollup, /api/ev validation, /api/metrics shape and its token gate.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { visitorClass, pathGroup, deviceOf, regionOf, refHost, countable, recordPageview, recordFeature, dayCounts, rollup, summarize, lastDays, parseDaily, hourlySeries, rowsInLast, FEATURES } from "../functions/_lib/metrics.js";
import { onRequest } from "../functions/_middleware.js";
import { onRequestPost as ev, clean } from "../functions/api/ev.js";
import { onRequestGet as metrics } from "../functions/api/metrics.js";

// a minimal in-memory KV: put with metadata, get, list with prefix
function fakeKV() {
  const m = new Map();
  return {
    m,
    async put(k, v, o = {}) { m.set(k, { v, md: o.metadata }); },
    async get(k, type) { const r = m.get(k); if (!r) return null; return type === "json" ? JSON.parse(r.v) : r.v; },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { const keys = [...m].filter(([k]) => k.startsWith(prefix)).map(([name, r]) => ({ name, metadata: r.md })); return { keys, list_complete: true }; },
  };
}
const UA = { phone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", desk: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36" };
const req = (url, ua = UA.desk, cf = { country: "US", regionCode: "NC" }, extra = {}) => { const r = new Request(url, { headers: { "user-agent": ua, "cf-connecting-ip": "203.0.113.9", ...extra } }); Object.defineProperty(r, "cf", { value: cf }); return r; };

test("real people: one visit row per page load, one person per day, kept out of the feature counts", async () => {
  const kv = fakeKV(), env = { INTAKE: kv }, post = (body, ua, extra) => ev({ request: Object.defineProperty(new Request("https://matchamap.app/api/ev", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "user-agent": ua || UA.phone, "cf-connecting-ip": "203.0.113.9", ...extra } }), "cf", { value: { country: "US", regionCode: "NC" } }), env });
  await post({ k: "visit", v: "www.google.com", p: "/city/nc/raleigh/" }); await post({ k: "visit", v: "matchamap.app", p: "/" });
  await post({ k: "visit", v: "<script>", p: "/" }, UA.desk); await post({ k: "visit", v: "" }, "Googlebot/2.1"); await post({ k: "pin_tap", v: "" });
  const rows = (await kv.list({ prefix: "mf:" })).keys, d = rollup([], rows);
  assert.equal(d.real.visits, 3); assert.equal(d.real.people, 2); // the phone counts once, the desktop once, the bot never
  assert.deepEqual(d.real.ref, { "google.com": 1, direct: 1 }); assert.deepEqual(d.real.state, { NC: 2 });
  assert.deepEqual(d.feature, { pin_tap: 1 });
  const day = lastDays(1)[0], old = rollup([], []); delete old.real;
  const s = summarize([{ day: "2026-12-01", counts: old }, { day, counts: d }]);
  assert.deepEqual(s.series.map((x) => x.people), [null, 2]); assert.equal(s.windows[7].real.people, 2); assert.equal(s.windows[7].real.referrers[0].count, 1);
  assert.ok(![...kv.m.values()].some((r) => JSON.stringify(r).includes("203.0.113")), "no address stored");
});

test("classifier: crawlers, verified bots and empty user agents are bots; browsers are human", () => {
  for (const ua of ["Googlebot/2.1", "facebookexternalhit/1.1", "python-requests/2.31", "curl/8.4", "Mozilla/5.0 HeadlessChrome/120", "Chrome-Lighthouse", "Slackbot-LinkExpanding", "Mozilla/5.0 (compatible; bingbot/2.0)", "WhatsApp link preview", ""]) assert.equal(visitorClass(req("https://matchamap.app/", ua)), "bot", ua);
  for (const ua of Object.values(UA)) assert.equal(visitorClass(req("https://matchamap.app/", ua)), "human");
  assert.equal(visitorClass(req("https://matchamap.app/", UA.desk, { verifiedBotCategory: "Search Engine Crawler" })), "bot");
});
test("path group, device, region and referrer", () => {
  const g = (p) => pathGroup(p);
  assert.deepEqual(["/", "/city/nc/raleigh/", "/state/nc/", "/brand/x/", "/e/abc123def456/", "/weekend/2026-11-28/", "/privacy/"].map(g), ["home", "city", "state", "brand", "event", "weekend", "other"]);
  assert.equal(deviceOf(UA.phone), "mobile"); assert.equal(deviceOf(UA.desk), "desktop"); assert.equal(deviceOf("Mozilla/5.0 (iPad; CPU OS 17_0)"), "tablet");
  assert.equal(regionOf(req("https://x/", UA.desk, { country: "US", regionCode: "WA" })), "WA");
  assert.equal(regionOf(req("https://x/", UA.desk, { country: "CA", regionCode: "ON" })), "CA");
  assert.equal(regionOf(req("https://x/", UA.desk, {})), "??");
  assert.equal(refHost(req("https://matchamap.app/", UA.desk, {}, { referer: "https://www.google.com/search?q=x" })), "google.com");
  assert.equal(refHost(req("https://matchamap.app/", UA.desk, {}, { referer: "https://matchamap.app/city/" })), "(this site)");
  assert.equal(refHost(req("https://matchamap.app/")), "direct");
});
test("only 200 HTML GETs outside /api and /m count", () => {
  const html = new Response("x", { headers: { "content-type": "text/html; charset=utf-8" } });
  assert.ok(countable(req("https://matchamap.app/city/nc/raleigh/"), html));
  assert.ok(!countable(req("https://matchamap.app/api/rsvp"), html));
  assert.ok(!countable(req("https://matchamap.app/m/"), html));
  assert.ok(!countable(req("https://matchamap.app/app.js"), new Response("x", { headers: { "content-type": "text/javascript" } })));
  assert.ok(!countable(req("https://matchamap.app/"), new Response("x", { status: 404, headers: { "content-type": "text/html" } })));
});
test("every view is its own row, so concurrent counts cannot be lost; a visitor is unique once a day and the address is never stored", async () => {
  const kv = fakeKV(), now = new Date("2026-11-27T15:00:00Z");
  await Promise.all(Array.from({ length: 20 }, () => recordPageview(kv, req("https://matchamap.app/"), {}, now)));
  const rows = (await kv.list({ prefix: "mp:2026-11-27:" })).keys;
  assert.equal(rows.length, 20);
  await recordPageview(kv, req("https://matchamap.app/city/nc/raleigh/", UA.phone, { country: "US", regionCode: "CA" }, { referer: "https://www.instagram.com/" }), {}, now);
  await recordPageview(kv, req("https://matchamap.app/", "Googlebot/2.1"), {}, now);
  const d = rollup((await kv.list({ prefix: "mp:" })).keys, []);
  assert.deepEqual(d.views, { human: 21, bot: 1 });
  assert.equal(d.visitors.human, 2); // the desktop visitor once, the phone visitor once
  assert.equal(d.visitors.bot, 1);
  assert.equal(d.state.NC, 20); assert.equal(d.state.CA, 1); assert.equal(d.ref["instagram.com"], 1); assert.equal(d.device.mobile, 1);
  for (const [k, r] of kv.m) assert.ok(!k.includes("203.0.113") && !JSON.stringify(r).includes("203.0.113"), k);
  assert.ok([...kv.m.keys()].some((k) => /^mv:2026-11-27:[0-9a-f]{24}$/.test(k)));
});
test("feature rows: allowlist, bots left out of the rollup, card opens counted per item", async () => {
  const kv = fakeKV(), now = new Date("2026-11-27T15:00:00Z");
  assert.equal(await recordFeature(kv, "hack", "", "human", now), false);
  await recordFeature(kv, "card_open", "e:abc123def456", "human", now); await recordFeature(kv, "card_open", "e:abc123def456", "human", now); await recordFeature(kv, "going", "", "human", now); await recordFeature(kv, "going", "", "bot", now);
  const d = rollup([], (await kv.list({ prefix: "mf:" })).keys);
  assert.equal(d.feature.card_open, 2); assert.equal(d.feature.going, 1); assert.equal(d.item["e:abc123def456"], 2);
});
test("a finished day is rolled up once into m:<day>:*, today is always counted live", async () => {
  const kv = fakeKV(), old = new Date("2026-11-20T10:00:00Z");
  await recordPageview(kv, req("https://matchamap.app/"), {}, old);
  const a = await dayCounts(kv, "2026-11-20", "2026-11-27");
  assert.equal(a.views.human, 1);
  assert.ok(kv.m.has("m:2026-11-20:all") && kv.m.has("m:2026-11-20:state"));
  for (const k of [...kv.m.keys()].filter((k) => k.startsWith("mp:"))) kv.m.delete(k); // raw rows gone, rollup still answers
  assert.equal((await dayCounts(kv, "2026-11-20", "2026-11-27")).views.human, 1);
  await recordPageview(kv, req("https://matchamap.app/"), {}, new Date("2026-11-27T01:00:00Z"));
  assert.equal((await dayCounts(kv, "2026-11-27", "2026-11-27")).views.human, 1);
  assert.equal(kv.m.has("m:2026-11-27:all"), false);
});
test("middleware counts a human HTML page after answering and never breaks the page", async () => {
  const kv = fakeKV(), jobs = [];
  const next = async () => new Response("<html>", { headers: { "content-type": "text/html" } });
  const res = await onRequest({ request: req("https://matchamap.app/e/abc123def456/"), next, env: { INTAKE: kv }, waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  assert.equal(res.status, 200);
  assert.equal((await kv.list({ prefix: "mp:" })).keys.length, 1);
  const broken = { put() { throw new Error("kv down"); } };
  const r2 = await onRequest({ request: req("https://matchamap.app/"), next, env: { INTAKE: broken }, waitUntil: (p) => p });
  assert.equal(r2.status, 200);
});
test("/api/ev: allowlist, value shape, bots dropped, always 204", async () => {
  assert.equal(clean({ k: "nope" }), null); assert.equal(clean({ k: "card_open", v: "<script>" }), null);
  assert.deepEqual(clean({ k: "card_open", v: "e:abc123def456" }), { k: "card_open", v: "e:abc123def456" });
  assert.deepEqual(clean({ k: "going", v: "ok" }), { k: "going", v: "ok" });
  const kv = fakeKV(), post = (body, ua = UA.desk) => { const r = new Request("https://matchamap.app/api/ev", { method: "POST", body: JSON.stringify(body), headers: { "user-agent": ua } }); Object.defineProperty(r, "cf", { value: {} }); return ev({ request: r, env: { INTAKE: kv } }); };
  assert.equal((await post({ k: "directions" })).status, 204);
  assert.equal((await post({ k: "bogus" })).status, 204);
  assert.equal((await post({ k: "share" }, "Googlebot/2.1")).status, 204);
  assert.equal((await kv.list({ prefix: "mf:" })).keys.length, 1);
  assert.ok(FEATURES.length >= 17);
});
test("/api/metrics needs the token and returns the documented shape", async () => {
  const kv = fakeKV(), env = { INTAKE: kv, INTAKE_TOKEN: "t".repeat(24), ASSETS: { fetch: async (u) => { const p = new URL(u).pathname; const f = { "/data/events-slim.json": { generated: "x", events: [{ id: "abc123def456", brand: "Mato", city: "Austin", state: "TX", start: "2099-01-01T10:00:00Z" }] }, "/data/shops.json": { shops: [{}, {}] }, "/data/daily-status.json": { outcome: "ok" } }[p]; return f ? Response.json(f) : new Response("", { status: 404 }); } } };
  const call = (auth) => metrics({ request: new Request("https://matchamap.app/api/metrics", { headers: auth ? { authorization: auth } : {} }), env });
  assert.equal((await call()).status, 401); assert.equal((await call("Bearer wrong")).status, 401);
  await recordPageview(kv, req("https://matchamap.app/"), env); await recordFeature(kv, "card_open", "e:abc123def456", "human");
  await kv.put("rsvp:abc123def456:aaaa", JSON.stringify({ at: new Date().toISOString() }));
  const r = await call("Bearer " + env.INTAKE_TOKEN), j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.series.length, 30);
  for (const w of ["7", "30"]) for (const k of ["views", "visitors", "states", "groups", "paths", "referrers", "devices", "features", "clicked", "rsvp"]) assert.ok(k in j.windows[w], w + k);
  assert.equal(j.windows[7].views.human, 1); assert.equal(j.windows[7].clicked[0].label, "Mato, Austin TX (01-01)"); assert.equal(j.windows[30].rsvp.total, 1); assert.equal(j.windows[7].rsvp.top[0].label, "Mato, Austin TX (01-01)");
  assert.deepEqual(j.map, { shops: 2, events: 1, upcoming: 1, dataGenerated: "x" }); assert.equal(j.run.outcome, "ok");
});
test("summarize and helpers", () => {
  assert.equal(lastDays(3, "2026-11-27").join(), "2026-11-25,2026-11-26,2026-11-27");
  const p = parseDaily(fs.readFileSync(new URL("../docs/DAILY.md", import.meta.url), "utf8"));
  assert.match(p.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(p.events > 0);
  const e = rollup([], []);
  assert.equal(summarize([{ day: "2026-11-27", counts: e }]).windows[7].features.length, FEATURES.length);
});
test("the dashboard is noindex, outside the sitemap and robots allow list is untouched; privacy says what is counted", () => {
  const html = fs.readFileSync(new URL("../site/m/index.html", import.meta.url), "utf8");
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.ok(!/\/m\//.test(fs.readFileSync(new URL("../site/sitemap.xml", import.meta.url), "utf8")));
  assert.match(fs.readFileSync(new URL("../site/privacy/index.html", import.meta.url), "utf8"), /Counting visits and taps/);
});

test("states and countries are separate lists: US rows count under their state and under US, other countries only under their country, and Canada is not California", async () => {
  const kv = fakeKV(), now = new Date("2026-11-27T15:00:00Z"), cf = (country, regionCode) => ({ country, regionCode });
  const visit = (c, ip) => recordPageview(kv, req("https://matchamap.app/", UA.desk, c, { "cf-connecting-ip": ip }), {}, now);
  await visit(cf("US", "CA"), "198.51.100.1"); await visit(cf("US", "CA"), "198.51.100.2"); await visit(cf("US", "NC"), "198.51.100.3");
  await visit(cf("CA", "ON"), "198.51.100.4"); await visit(cf("GB", "ENG"), "198.51.100.5"); await visit(cf("SG", ""), "198.51.100.6");
  const d = rollup((await kv.list({ prefix: "mp:" })).keys, []);
  assert.deepEqual(d.state, { CA: 2, NC: 1 });
  assert.deepEqual(d.country, { US: 3, CA: 1, GB: 1, SG: 1 });
  const w = summarize([{ day: "2026-11-27", counts: d }]).windows[7];
  assert.deepEqual(w.states.map((x) => x.name), ["CA", "NC"]);
  assert.equal(w.countries[0].name, "US"); assert.equal(w.countries.length, 4);
  // a rollup stored before countries existed has one mixed map: it is split on the way out
  const old = rollup([], []); old.state = { NC: 5, GB: 2, SG: 1 }; delete old.country;
  const o = summarize([{ day: "2026-11-26", counts: old }]).windows[7];
  assert.deepEqual(o.states.map((x) => x.name), ["NC"]);
  assert.deepEqual(Object.fromEntries(o.countries.map((x) => [x.name, x.count])), { US: 5, GB: 2, SG: 1 });
});

test("every page view and feature row records its UTC hour, and nothing else about the row changes", async () => {
  const kv = fakeKV(), now = new Date("2026-11-27T15:42:00Z");
  const md = await recordPageview(kv, req("https://matchamap.app/"), {}, now);
  assert.equal(md.h, 15);
  await recordFeature(kv, "share", "", "human", new Date("2026-11-27T03:05:00Z"));
  const p = (await kv.list({ prefix: "mp:" })).keys[0].metadata, f = (await kv.list({ prefix: "mf:" })).keys[0].metadata;
  assert.equal(p.h, 15); assert.equal(f.h, 3);
  assert.deepEqual(Object.keys(p).sort(), ["c", "g", "h", "n", "p", "r", "s", "u", "v"]); assert.deepEqual(Object.keys(f).sort(), ["c", "h", "k", "v"]);
  const d = rollup((await kv.list({ prefix: "mp:" })).keys, (await kv.list({ prefix: "mf:" })).keys);
  assert.deepEqual(d.views, { human: 1, bot: 0 }); assert.equal(d.feature.share, 1); // the day rollup is unchanged by the hour field
});
test("hourly series: 24 hours, people and bots, fresh visitors, taps; hours before the first hour-stamped row are no data, not zero", () => {
  const now = new Date("2026-11-28T10:30:00Z"), row = (day, h, c = "h", u = 0) => ({ name: "mp:" + day + ":x", metadata: { c, u, h } });
  const old = { name: "mp:2026-11-26:x", metadata: { c: "h", u: 1 } }; // written before the hour field: cannot be placed
  const pages = [old, row("2026-11-27", 22), row("2026-11-27", 22, "h", 1), row("2026-11-27", 22, "b", 1), row("2026-11-28", 0), row("2026-11-28", 10, "h", 1), row("2026-11-28", 10)];
  const feats = [{ name: "mf:2026-11-28:x", metadata: { k: "share", c: "h", h: 10 } }, { name: "mf:2026-11-28:x", metadata: { k: "share", c: "b", h: 10 } }];
  const hr = hourlySeries(pages, feats, now, 24);
  assert.equal(hr.length, 24); assert.equal(hr[0].t, "2026-11-27T11:00:00Z"); assert.equal(hr[23].t, "2026-11-28T10:00:00Z");
  const at = (t) => hr.find((x) => x.t === t);
  assert.ok(hr.slice(0, 11).every((x) => x.none)); // 2026-11-27T11 .. T21: before the first hour-stamped row
  assert.deepEqual(at("2026-11-27T22:00:00Z"), { t: "2026-11-27T22:00:00Z", human: 2, bot: 1, humanVisitors: 1, botVisitors: 1, taps: 0 });
  assert.deepEqual(at("2026-11-27T23:00:00Z"), { t: "2026-11-27T23:00:00Z", human: 0, bot: 0, humanVisitors: 0, botVisitors: 0, taps: 0 }); // after counting began, a quiet hour is a real zero
  assert.deepEqual(at("2026-11-28T10:00:00Z"), { t: "2026-11-28T10:00:00Z", human: 2, bot: 0, humanVisitors: 1, botVisitors: 0, taps: 1 }); // bot taps are not counted
  assert.ok(hourlySeries([], [], now, 24).every((x) => x.none));
  assert.ok(!hourlySeries([old], [], now, 24).some((x) => !x.none));
});
test("/api/metrics returns hourly: 24 hours, the live rows only, all no-data until a row carries an hour", async () => {
  const kv = fakeKV(), env = { INTAKE: kv, INTAKE_TOKEN: "t".repeat(24), ASSETS: { fetch: async () => new Response("", { status: 404 }) } };
  const call = async () => (await metrics({ request: new Request("https://matchamap.app/api/metrics", { headers: { authorization: "Bearer " + env.INTAKE_TOKEN } }), env })).json();
  await kv.put("mp:" + new Date().toISOString().slice(0, 10) + ":old", "1", { metadata: { c: "h", s: "NC", u: 1 } });
  let j = await call(); assert.equal(j.hourly.length, 24); assert.ok(j.hourly.every((x) => x.none));
  assert.deepEqual(j.windows[24].views, { human: 0, bot: 0 }); assert.deepEqual(j.windows[24].states, []); assert.equal(j.windows[24].rsvp.total, 0); // rows without an hour fall outside the 24 hours window
  await recordPageview(kv, req("https://matchamap.app/"), env);
  j = await call(); assert.equal(j.hourly.length, 24); assert.equal(j.hourly[23].human, 1); assert.ok(!j.hourly[23].none);
  assert.equal(j.windows[24].views.human, 1); assert.equal(j.windows[24].states[0].name, "NC"); assert.equal(j.windows[24].countries[0].name, "US");
  assert.equal(j.series.length, 30); assert.equal(j.windows[7].views.human, 2); // the day numbers are untouched
});

test("the 24 hours window: only rows with an hour inside the last 24 hours, counted by the same rollup, plus the RSVPs of those hours", async () => {
  const now = new Date("2026-11-28T10:30:00Z"), cf = (country, regionCode) => ({ country, regionCode }), kv = fakeKV();
  const at = (iso, c, ip) => recordPageview(kv, req("https://matchamap.app/city/nc/raleigh/", UA.phone, c, { "cf-connecting-ip": ip }), {}, new Date(iso));
  await at("2026-11-28T10:10:00Z", cf("US", "NC"), "198.51.100.1"); await at("2026-11-28T02:00:00Z", cf("US", "CA"), "198.51.100.2");
  await at("2026-11-28T09:00:00Z", cf("CA", "ON"), "198.51.100.3"); await at("2026-11-27T10:59:00Z", cf("US", "TX"), "198.51.100.4"); // its hour (10:00 the day before) is the 25th hour back: outside, the window is the 24 hour buckets 11:00 .. 10:00
  await at("2026-11-27T09:59:00Z", cf("US", "OR"), "198.51.100.5"); // outside: 25 hours back
  await kv.put("mp:2026-11-27:old", "1", { metadata: { c: "h", s: "FL", n: "US", g: "home", p: "/", r: "direct", v: "mobile", u: 1 } }); // no hour: outside
  await recordFeature(kv, "card_open", "e:abc123def456", "human", new Date("2026-11-28T08:00:00Z")); await recordFeature(kv, "share", "", "human", new Date("2026-11-27T01:00:00Z"));
  const pages = (await kv.list({ prefix: "mp:" })).keys, feats = (await kv.list({ prefix: "mf:" })).keys;
  assert.equal(rowsInLast(pages, now, 24).length, 3);
  const counts = rollup(rowsInLast(pages, now, 24), rowsInLast(feats, now, 24)), since = "2026-11-27T11:00:00.000Z";
  const rsvp = { rows: [{ event: "abc123def456", at: "2026-11-28T05:00:00Z" }, { event: "abc123def456", at: "2026-11-27T10:00:00Z" }] };
  const out = summarize([{ day: "2026-11-28", counts: rollup([], []) }], { rsvp, last24: { counts, since }, names: { "e:abc123def456": "Mato, Austin TX" } });
  const w = out.windows[24];
  assert.deepEqual(w.views, { human: 3, bot: 0 }); assert.equal(w.visitors.human, 3);
  assert.deepEqual(w.states.map((x) => x.name).sort(), ["CA", "NC"]); assert.deepEqual(Object.fromEntries(w.countries.map((x) => [x.name, x.count])), { US: 2, CA: 1 });
  assert.equal(w.groups[0].name, "city"); assert.equal(w.devices[0].name, "mobile");
  assert.equal(w.features.find((f) => f.name === "card_open").count, 1); assert.equal(w.features.find((f) => f.name === "share").count, 0);
  assert.equal(w.clicked[0].label, "Mato, Austin TX"); assert.equal(w.rsvp.total, 1);
  assert.deepEqual(Object.keys(out.windows).sort(), ["24", "30", "7"]);
  // nothing in the last 24 hours: every list is empty, every count is zero, and the 7 and 30 day windows are as before
  const none = summarize([{ day: "2026-11-28", counts: rollup([], []) }], { last24: { counts: rollup([], []), since } }).windows[24];
  assert.deepEqual(none.views, { human: 0, bot: 0 }); assert.deepEqual([none.states, none.countries, none.groups, none.paths, none.referrers, none.clicked], [[], [], [], [], [], []]);
  assert.equal(none.features.length, FEATURES.length); assert.equal(none.rsvp.total, 0);
  assert.ok(!("24" in summarize([{ day: "2026-11-28", counts: rollup([], []) }]).windows));
});

test("city page to map: a view tagged from=city:<slug> records f, taps carry it, the rollup and the summary count it; anything else is dropped", async () => {
  const kv = fakeKV(), now = new Date("2026-12-01T15:00:00Z");
  const tagged = await recordPageview(kv, req("https://matchamap.app/?city=raleigh-nc&from=city:raleigh-nc", UA.phone, undefined, { referer: "https://matchamap.app/city/nc/raleigh/" }), {}, now);
  assert.equal(tagged.f, "city:raleigh-nc"); assert.equal(tagged.g, "home"); assert.equal(tagged.p, "/"); assert.equal(tagged.r, "(this site)");
  await recordPageview(kv, req("https://matchamap.app/?event=abc123def456&from=city:raleigh-nc"), {}, now);
  await recordPageview(kv, req("https://matchamap.app/city/nc/raleigh/", UA.phone), {}, now);
  for (const bad of ["evil<x>", "city:Raleigh NC", "city:" + "a".repeat(61), "https://x.example/", "brand:mato"]) {
    const md = await recordPageview(kv, req("https://matchamap.app/?from=" + encodeURIComponent(bad)), {}, now);
    assert.ok(!("f" in md), bad);
  }
  await recordPageview(kv, req("https://matchamap.app/?from=city:raleigh-nc", "Googlebot/2.1"), {}, now); // a bot's open is not counted as one
  // the beacon: f only in the exact shape, and passed through to the row
  assert.deepEqual(clean({ k: "pin_tap", v: "", f: "city:raleigh-nc" }), { k: "pin_tap", v: "", f: "city:raleigh-nc" });
  assert.deepEqual(clean({ k: "pin_tap", v: "", f: "<script>" }), { k: "pin_tap", v: "" });
  const post = (body) => { const r = new Request("https://matchamap.app/api/ev", { method: "POST", body: JSON.stringify(body), headers: { "user-agent": UA.desk } }); Object.defineProperty(r, "cf", { value: {} }); return ev({ request: r, env: { INTAKE: kv } }); };
  await post({ k: "pin_tap", f: "city:raleigh-nc" }); await post({ k: "card_open", v: "s:Sunflour", f: "city:raleigh-nc" }); await post({ k: "pin_tap" });
  const fm = (await kv.list({ prefix: "mf:" })).keys.map((k) => k.metadata);
  assert.equal(fm.filter((m) => m.f === "city:raleigh-nc").length, 2); assert.equal(fm.filter((m) => !("f" in m)).length, 1);
  const pages = (await kv.list({ prefix: "mp:" })).keys, feats = (await kv.list({ prefix: "mf:" })).keys;
  for (const r of pages) assert.ok(JSON.stringify(r.metadata).length < 200, "row stays small");
  const d = rollup(pages, feats);
  assert.deepEqual(d.entry, { "city:raleigh-nc": 2 }); assert.deepEqual(d.entryFeature, { pin_tap: 1, card_open: 1 }); assert.equal(d.feature.pin_tap, 2);
  const s = summarize([{ day: "2026-12-01", counts: d }], { windows: [7] }).windows[7].fromCity;
  assert.equal(s.cityViews, 1); assert.equal(s.mapOpens, 2); assert.deepEqual(s.pages, [{ name: "city:raleigh-nc", count: 2 }]);
  assert.equal(s.features.find((x) => x.name === "pin_tap").count, 1); assert.equal(s.features.find((x) => x.name === "card_open").count, 1);
  // a day rolled up before the tag existed has no entry counters: the window reads zero, not an error
  const old = { ...d }; delete old.entry; delete old.entryFeature;
  assert.equal(summarize([{ day: "2026-11-20", counts: old }], { windows: [7] }).windows[7].fromCity.mapOpens, 0);
});

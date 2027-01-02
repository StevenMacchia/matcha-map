// The brand's own dates list: what goes in it (tools/gen-brand-extras.js), what it shows (site/dates/show/), the code a brand pastes (site/dates/).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { buildDates, plusOf, SCHED_FREE } from "../tools/gen-brand-extras.js";
import { countable } from "../functions/_lib/metrics.js";

const read = (p) => fs.readFileSync(new URL("../site/dates/" + p, import.meta.url), "utf8");
const load = (p) => { const c = { window: {} }; vm.runInNewContext(read(p), c); return c.window; };
const D = load("show/show.js").MatchaDates, P = load("dates.js").MatchaDatesPage;
const NOW = new Date("2027-01-02T12:00:00Z");
const ev = (i, o = {}) => ({ id: "e" + i, brand: "Moon & Bee", handle: "moonbee", kind: "popup", start: `2027-01-${String(i + 3).padStart(2, "0")}T11:00:00-05:00`, end: `2027-01-${String(i + 3).padStart(2, "0")}T15:00:00-05:00`, tz: "America/New_York", venue: "Books", address: "1 Main St", city: "Raleigh", state: "NC", status: "upcoming", confidence: "confirmed", validated_by: "finder", validated: true, ...o });
const build = (events, plus = null) => buildDates({ events, plus, now: NOW }).brands.moonbee;

test("only confirmed, live, upcoming dates go in; a class goes in ahead of its day with its title", () => {
  const unproven = ev(1, { validated_by: undefined, validated: false, via: "llm", confidence: "unsure" });
  const x = build([ev(0), unproven, ev(2, { status: "cancelled" }), ev(3, { kind: "class", title: "Whisking 101 (class)" }), ev(4, { start: "2026-12-01T11:00:00-05:00", end: "2026-12-01T12:00:00-05:00" })]);
  assert.deepEqual(x.rows.map((r) => r.id), ["e0", "e3"]);
  assert.equal(x.rows[1].what, "Whisking 101");
  assert.equal(x.rows[0].place, "Books, Raleigh, NC");
  assert.equal(x.rows[0].end, "2027-01-03T20:00:00.000Z");
});

test("a brand with no page, or nothing confirmed ahead, is left out; a paying one stays without the credit", () => {
  assert.deepEqual(buildDates({ events: [ev(0)], now: NOW, hasPage: () => false }).brands, {});
  const none = buildDates({ events: [], plus: { brands: { moonbee: { color: "#AA3355", until: "2027-02-01" } } }, now: NOW });
  assert.equal(D.view(none.brands.moonbee, +NOW).credit, false);
  assert.equal(D.pick(none, "constructor"), null);
});

test("free shows five with the credit and says how many more; a date drops off when it ends", () => {
  const x = build(Array.from({ length: 20 }, (_, i) => ev(i)));
  assert.equal(x.rows.length, SCHED_FREE);
  const v = D.view(x, +NOW);
  assert.deepEqual([v.rows.length, v.more, v.credit, v.color], [5, 15, true, ""]);
  const later = D.view(x, Date.parse("2027-01-04T21:00:00Z"));
  assert.deepEqual([later.rows[0].id, later.more], ["e2", 13]);
});

test("Plus shows every date in the brand's colour with no credit, until its last paid day", () => {
  const plus = { brands: { moonbee: { color: "#AA3355", until: "2027-02-01" } } };
  const v = D.view(build(Array.from({ length: 20 }, (_, i) => ev(i)), plus), +NOW);
  assert.deepEqual([v.rows.length, v.more, v.credit, v.color], [20, 0, false, "#AA3355"]);
  assert.equal(plusOf(plus, "moonbee", Date.parse("2027-02-02T00:00:00Z")), null);
  assert.equal(plusOf({ brands: { moonbee: { color: "red", until: "2027-02-01" } } }, "moonbee", +NOW).color, null);
  assert.equal(plusOf({ brands: { moonbee: {} } }, "moonbee", +NOW), null);
});

test("no dates, no data and a bad handle are quiet", () => {
  assert.equal(D.view({}, +NOW).rows.length, 0);
  assert.equal(D.handle(" https://www.instagram.com/Moon.Bee_/?hl=en "), "moon.bee_");
  assert.equal(D.handle("@MoonBee"), "moonbee");
  for (const bad of ["", "../x", "a b", "<b>"]) assert.equal(D.handle(bad), "");
});

test("the code to paste: escaped, and the link to us is the brand's choice", () => {
  const s = P.snippet("moonbee", 'Moon "&" Bee', { rows: 5, dark: true, link: true });
  assert.match(s, /src="https:\/\/matchamap\.app\/dates\/show\/\?brand=moonbee&amp;theme=dark"/);
  assert.match(s, /Moon &quot;&amp;&quot; Bee on Matcha Map<\/a>/);
  assert.doesNotMatch(P.snippet("moonbee", "B", { rows: 5, dark: false, link: false }), /<a /);
});

test("Plus stays off the page until there is a Stripe link and a price", () => {
  assert.equal(P.plusReady({ pay: "", price: "$9 a month" }), false);
  assert.equal(P.plusReady({ pay: "https://buy.stripe.com/x1", price: "" }), false);
  assert.equal(P.plusReady({ pay: "https://buy.stripe.com/x1", price: "$9 a month" }), true);
  assert.doesNotMatch(read("index.html"), /\$\d/);
});

test("a list inside a brand's website is not counted as our visit; opened by itself it is", () => {
  const res = new Response("", { headers: { "content-type": "text/html" } });
  const req = (d) => new Request("https://matchamap.app/dates/show/?brand=x", { headers: d ? { "sec-fetch-dest": d } : {} });
  assert.equal(countable(req("iframe"), res), false);
  assert.equal(countable(req("document"), res), true);
});

test("the pages: no inline script, style or handler", () => {
  for (const p of ["index.html", "show/index.html"]) {
    assert.ok([...read(p).matchAll(/<script\b([^>]*)>/g)].every((m) => /\bsrc="/.test(m[1])), p);
    assert.doesNotMatch(read(p), /\son[a-z]+=|\sstyle=/i);
  }
  assert.match(read("show/index.html"), /name="robots" content="noindex"/);
});

// The map's default view and the first-open card. Steven, 2026-12-04: "we should just revert back to what was getting us
// all the views with the many different stores shops etc. but when the user first opens the map it should ask them what
// they want to see in a tutorial like prompt - that should then save to the users device". The default is the map of
// 2026-11-28 again (d6f1a7e58: every pop-up kind, matcha places, cafés with matcha on the menu, brand pins, unconfirmed
// on); the card's pick is saved through the Show switches' own keys. The state lives inside app.js's closure, so the
// tests run the filter block (and the card's block) in a sandbox with a stand-in localStorage and dialog.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const HTML = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ALL_KINDS = ["popup", "cafe", "organizer", "festival", "venue", "tea-brand"];

function block() {
  const a = APP.indexOf("  // Storefronts switch"), b = APP.indexOf("  // only: true for the city-only events");
  assert.ok(a > 0 && b > a, "the filter block is where the test expects it");
  return APP.slice(a, b);
}
function cardBlock() {
  const a = APP.indexOf("  // ---------- the first-open card"), b = APP.indexOf("  // ---------- about ----------");
  assert.ok(a > 0 && b > a, "the card's block is where the test expects it");
  return APP.slice(a, b);
}
const lsOf = (store) => ({ getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } });
const BLOCKED = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
function run(saved, opts) {
  const store = { ...saved };
  const ctx = {
    localStorage: opts && opts.noStorage ? BLOCKED : lsOf(store),
    state: { shops: (opts && opts.shops) || [{ serves: false, name: "Core" }, { serves: true, name: "Cafe" }], brands: [], chip: "any", day: "" },
  };
  vm.runInNewContext(block() + "\nthis.out = { def: FILTER_DEFAULT, vkey: FILTER_V_KEY, v: FILTER_V, views: VIEWS, on: function () { return [shopsOn, servesOn, !!show.b]; }, show: function () { return show; }, passes: passesShow, unplaced: unplaced, diff: showDiff, more: moreDiff, visible: visibleShops, view: viewNow, pick: pickView };", ctx);
  return { store, out: ctx.out };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

// One open of the map: the filter block, then the card's block over a stand-in dialog, map and timers. ls and ss are the
// device's localStorage and this tab's sessionStorage (a new visit is a fresh ss over the same ls).
function visit(ls, ss, opts = {}) {
  const timers = [], on = {}, calls = [];
  const dlg = {
    open: false, ls: {}, focused: "",
    showModal() { this.open = true; calls.push("showModal"); },
    close() { if (!this.open) return; this.open = false; (this.ls.close || []).forEach((f) => f()); },
    addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); },
    querySelector(q) { return /data-pick=\\?"all/.test(q) ? { focus: () => { dlg.focused = "all"; } } : null; },
    tap(k) { const target = k === "outside" ? dlg : { closest: () => ({ getAttribute: () => k }) }; (this.ls.click || []).forEach((f) => f({ target })); },
  };
  const ctx = {
    localStorage: ls === null ? BLOCKED : lsOf(ls), sessionStorage: ss === null ? BLOCKED : lsOf(ss),
    navigator: { webdriver: !!opts.webdriver },
    params: new URLSearchParams(opts.query || ""),
    state: { shops: [], brands: [], chip: "any", day: "", view: "map" },
    $: (id) => (id === "view-pick" ? dlg : null),
    fillChars() {}, syncShow: () => calls.push("syncShow"), stage() {}, refreshEvents: () => calls.push("refresh"),
    openKey: opts.openKey || null, tour: null, introDone: opts.introDone !== false, showPop: { hidden: true },
    document: { activeElement: null, body: { classList: { contains: () => false }, contains: () => false } },
    map: { on: (t, f) => { on[t] = f; } },
    setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout() {},
  };
  vm.runInNewContext(block() + cardBlock() + "\nthis.out = { on: function () { return [shopsOn, servesOn, !!show.b]; }, view: viewNow, schedule: scheduleView };", ctx);
  // the map settles: idle, then the wait
  const settle = () => { on.idle(); while (timers.length) timers.shift()(); };
  return { dlg, ctx, out: ctx.out, settle, calls };
}

test("default: a fresh visitor gets the 2026-11-28 map (pop-ups of every kind, matcha places, cafés, brand pins, unconfirmed)", () => {
  const { out } = run({});
  assert.deepEqual(plain(out.def), { popups: true, shops: true, serves: true, brandPins: true, chains: true, unconfirmed: true, kinds: ALL_KINDS, drinks: ["matcha"] });
  assert.deepEqual(plain(out.on()), [true, true, true], "matcha places, cafés with matcha on the menu and brand pins all on");
  assert.deepEqual(plain(out.visible()).map((s) => s.name), ["Core", "Cafe"]);
  assert.equal(out.view(), "all", "the default is the Everything view");
  assert.equal(out.diff(), 0, "the default counts as nothing changed");
  assert.equal(!!plain(out.show()).un, true, "unconfirmed on, as on 11-28");
  for (const k of ALL_KINDS) assert.ok(out.passes({ kind: k, category: "matcha" }), k + " shows");
  assert.ok(out.passes({}), "no kind or category reads as a matcha pop-up");
  assert.ok(out.passes({ kind: "class", category: "matcha" }), "a class (on its day) shows under Classes and meetups");
  for (const c of ["coffee", "boba", "bakery", "dessert", "other"]) assert.equal(out.passes({ kind: "popup", category: c }), false, c + " stays off, as on 11-28");
  assert.ok(out.unplaced({ confidence: "unsure" }));
  assert.equal(out.unplaced({ confidence: "unsure", venue: "Cafe" }), false);
  // the map's pins are still validated-only: the slim file and the load filter, untouched by the view
  assert.match(fs.readFileSync(new URL("../tools/slim-events.js", import.meta.url), "utf8"), /validated/);
  assert.match(APP, /e\.validated !== false/);
});

test("default: the sparse-view rule and the Mattie nudge are gone", () => {
  for (const gone of [/function sparseView\(/, /function autoServes\(/, /servesAuto|servesPick|pickServes/, /function showNudge\(/, /nudgeEl|NUDGE_KEY|scheduleNudge/, /Showing cafés too: few dedicated/, /data-sv-hide/, /announce\("serves-auto"\)/]) assert.doesNotMatch(APP, gone);
  assert.doesNotMatch(HTML, /class="nudge/);
  const M = fs.readFileSync(new URL("../site/metrics.js", import.meta.url), "utf8");
  assert.doesNotMatch(M, /nudge|serves-auto/);
  const CSS = fs.readFileSync(new URL("../site/shell.css", import.meta.url), "utf8");
  assert.doesNotMatch(CSS, /\.nudge\b/);
  // a city view with cafés turned off (a picked view) still says how many it holds, with a Show for the visit
  assert.match(APP, /if \(!servesOn && metro\) \{/);
  assert.match(APP, /if \(ev\.target\.closest\("\[data-sv-show\]"\)\) \{ servesOn = true; syncShow\(\); stage\(700\); refreshEvents\(true\); return; \}/);
});

test("default: stored choices from before the revert (filterv 2, the quiet map) go back to the 11-28 default once", () => {
  const quiet = { "matchamap.filterv": "2", "matchamap.serves": "0", "matchamap.show2": JSON.stringify({ un: false, b: false, k: ["popup", "cafe", "organizer", "festival"], c: ["matcha"] }), "matchamap.nudge": "1764633600000", "matchamap.filter": JSON.stringify({ chip: "week" }) };
  const first = run(quiet);
  assert.equal(first.out.vkey, "matchamap.filterv");
  assert.equal(first.out.v, "3");
  assert.equal(first.store["matchamap.filterv"], "3", "the version is stored");
  assert.deepEqual(plain(first.out.on()), [true, true, true]);
  assert.equal(first.out.passes({ kind: "venue" }), true, "the quiet kinds are dropped");
  for (const k of ["matchamap.shops", "matchamap.serves", "matchamap.show2", "matchamap.nudge", "matchamap.view"]) assert.ok(!(k in first.store), k + " dropped");
  assert.equal(first.store["matchamap.filter"], quiet["matchamap.filter"], "the date chip is not a layer choice and stays");
  // after that, what the visitor picks is kept
  const later = run({ ...first.store, "matchamap.serves": "0" });
  assert.deepEqual(plain(later.out.on()), [true, false, true]);
  assert.equal(later.out.view(), "", "their own mix, not one of the three views");
  assert.equal(later.out.diff(), 1, "and the badge counts it");
  assert.deepEqual(plain(run({ "matchamap.filterv": "1", "matchamap.serves": "0" }).out.on()), [true, true, true], "any other version is old too");
  // the dead nudge key goes on every load, not only at the bump
  assert.ok(!("matchamap.nudge" in run({ "matchamap.filterv": "3", "matchamap.nudge": "1" }).store));
});

test("default: no storage at all still gives the 11-28 default", () => {
  const { out } = run({}, { noStorage: true });
  assert.deepEqual(plain(out.on()), [true, true, true]);
  assert.equal(out.passes({ kind: "venue" }), true);
  assert.doesNotThrow(() => out.pick("pops"), "a pick without storage holds for the visit");
  assert.deepEqual(plain(out.on()), [false, false, false]);
});

test("views: three filter sets over the three layer switches, saved through the Show switches' own keys", () => {
  const { out, store } = run({});
  assert.deepEqual(plain(out.views), { all: { shops: true, serves: true, b: true }, shops: { shops: true, serves: false, b: false }, pops: { shops: false, serves: false, b: false } });
  out.pick("shops");
  assert.deepEqual(plain(out.on()), [true, false, false]);
  assert.equal(store["matchamap.view"], "shops");
  assert.equal(store["matchamap.shops"], "1");
  assert.equal(store["matchamap.serves"], "0");
  assert.equal(JSON.parse(store["matchamap.show2"]).b, false);
  assert.equal(out.diff(), 0, "a picked view is not a badge number: the view row says which one it is");
  out.pick("pops");
  assert.deepEqual(plain(out.on()), [false, false, false]);
  assert.deepEqual(plain(out.visible()), []);
  assert.equal(store["matchamap.view"], "pops");
  out.pick("all");
  assert.deepEqual(plain(out.on()), [true, true, true]);
  // and a reload reads them back from the same keys
  assert.deepEqual(plain(run({ ...store, "matchamap.view": "pops", "matchamap.shops": "0", "matchamap.serves": "0", "matchamap.show2": JSON.stringify({ un: true, b: false, k: ALL_KINDS, c: ["matcha"] }) }).out.on()), [false, false, false]);
});

// Chain cafés (Steven, 2026-12-04: "show chains on the map after the initial mascot helper asking the user what they want
// to see"): a chain café is a café, so it draws with the cafés layer (Everything, the default) and never in Pop-ups and
// shops or Pop-ups only; More filters' Chain cafés switch hides it and is saved with the other Show switches.
test("chains: Everything draws a chain café, Pop-ups and shops and Pop-ups only do not, and the Chains switch hides it", () => {
  const SHOPS = [{ serves: false, name: "Core" }, { serves: true, name: "Cafe" }, { serves: true, chain: true, name: "Chain" }];
  const names = (o) => plain(o.visible()).map((x) => x.name);
  const r = run({}, { shops: SHOPS });
  assert.equal(r.out.view(), "all");
  assert.deepEqual(names(r.out), ["Core", "Cafe", "Chain"], "Everything (the default) draws the chain café");
  r.out.pick("shops");
  assert.deepEqual(names(r.out), ["Core"], "Pop-ups and shops keeps every café off, chains too");
  r.out.pick("pops");
  assert.deepEqual(names(r.out), []);
  r.out.pick("all");
  assert.deepEqual(names(r.out), ["Core", "Cafe", "Chain"]);
  // the switch: off hides chains only, counts as a More filters change, is saved on the device and read back
  r.out.show().ch = false;
  r.out.pick("all"); // saveLayers runs with the switch off
  assert.deepEqual(names(r.out), ["Core", "Cafe"], "Chains off: the other cafés stay");
  assert.equal(r.out.more(), 1, "a More filters change");
  assert.equal(JSON.parse(r.store["matchamap.show2"]).ch, false, "saved with the other Show switches");
  assert.deepEqual(names(run(r.store, { shops: SHOPS }).out), ["Core", "Cafe"], "a reload keeps it off");
  // choices saved before the switch existed (no ch) read as on
  const old = run({ "matchamap.filterv": "3", "matchamap.show2": JSON.stringify({ un: true, b: true, k: ALL_KINDS, c: ["matcha"] }) }, { shops: SHOPS });
  assert.deepEqual(names(old.out), ["Core", "Cafe", "Chain"]);
  assert.equal(old.out.more(), 0);
  // the menu: one switch under More filters, wired to show.ch
  const more = HTML.slice(HTML.indexOf('<details class="sp-more"'), HTML.indexOf("</details>", HTML.indexOf('<details class="sp-more"')));
  assert.match(more, /<label class="sw"><input type="checkbox" id="show-ch" role="switch"><span>Chain cafés<\/span><\/label>/);
  assert.match(APP, /if \(t\.id === "show-ch"\) show\.ch = t\.checked;/);
  assert.match(APP, /\$\("show-ch"\)\.checked = !!show\.ch;/);
  // display only: every row reaches state.shops, chains stay out of the pop-up pairing
  assert.match(APP, /items\[it\.key\] = it;\n      state\.shops\.push\(it\);/);
  assert.match(APP, /state\.shops\.filter\(function \(it\) \{ return !it\.chain; \}\)\.map/);
});

test("first-open card: shows once after the intro and the settled map, saves the pick, applies it on reload, never shows again", () => {
  const ls = {};
  const v1 = visit(ls, {});
  assert.deepEqual(plain(v1.out.on()), [true, true, true], "the 11-28 default under the card");
  v1.settle();
  assert.equal(v1.dlg.open, true, "the card opens on the first settled view");
  assert.equal(v1.dlg.focused, "all", "focus starts on the usual pick");
  v1.dlg.tap("pops");
  assert.equal(v1.dlg.open, false);
  assert.deepEqual(plain(v1.out.on()), [false, false, false], "the pick applies at once");
  assert.ok(v1.calls.includes("syncShow") && v1.calls.includes("refresh"), "the Show menu and the map follow");
  assert.equal(ls["matchamap.view"], "pops");
  v1.settle();
  assert.equal(v1.calls.filter((c) => c === "showModal").length, 1, "never twice in a visit");
  // the next visit on this device (a new tab session): the pick applies, the card never comes
  const v2 = visit(ls, {});
  assert.deepEqual(plain(v2.out.on()), [false, false, false]);
  assert.equal(v2.out.view(), "pops");
  v2.settle();
  assert.equal(v2.dlg.open, false);
  assert.deepEqual(v2.calls, []);
});

test("first-open card: Decide later, Escape and a tap outside keep the default and ask again next visit; a Show change answers it", () => {
  for (const how of ["later", "outside", "escape"]) {
    const ls = {}, ss = {};
    const v = visit(ls, ss);
    v.settle();
    assert.equal(v.dlg.open, true);
    if (how === "escape") v.dlg.close(); else v.dlg.tap(how);
    assert.equal(v.dlg.open, false, how);
    assert.deepEqual(plain(v.out.on()), [true, true, true], how + " keeps the default");
    assert.ok(!("matchamap.view" in ls), how + " saves no view");
    v.settle();
    assert.equal(v.calls.filter((c) => c === "showModal").length, 1, how + ": not again this visit");
    const next = visit(ls, {});
    next.settle();
    assert.equal(next.dlg.open, true, how + ": asked again on the next visit");
  }
  // a visitor who changed Show before the card came has answered it
  assert.match(APP, /saveLayers\(\);\n    syncShow\(\);/, "every Show change saves the layers, VIEW_KEY included");
  const ls = { "matchamap.filterv": "3", "matchamap.view": "own", "matchamap.serves": "0" };
  const v = visit(ls, {});
  v.settle();
  assert.equal(v.dlg.open, false);
  assert.deepEqual(plain(v.out.on()), [true, false, true]);
});

test("first-open card: waits for the intro, steps aside for one-item links, automation and no storage; ?view=1 forces it", () => {
  const early = visit({}, {}, { introDone: false });
  early.settle();
  assert.equal(early.dlg.open, false, "never during the intro");
  assert.match(APP, /setTimeout\(function \(\) \{ rootEl\.classList\.remove\("open-go"\); \}, 700\);\n    scheduleView\(\);/, "the intro's end schedules it");
  for (const q of ["event=91ef4639fdab", "shop=osm:node/1", "brand=x", "plan=a,b"]) {
    const v = visit({}, {}, { query: q });
    v.settle();
    assert.equal(v.dlg.open, false, q + ": a link to one item keeps the default for that visit");
  }
  const city = visit({}, {}, { query: "city=raleigh-nc&from=city:raleigh-nc" });
  city.settle();
  assert.equal(city.dlg.open, true, "a city page's link into the map gets the card");
  const card = visit({}, {}, { openKey: "e:1" });
  card.settle();
  assert.equal(card.dlg.open, false, "never over an open card");
  const bot = visit({}, {}, { webdriver: true });
  bot.settle();
  assert.equal(bot.dlg.open, false, "headless gates and screenshot tools never get it");
  const none = visit(null, null);
  none.settle();
  assert.equal(none.dlg.open, false, "no storage: it could not stay answered, so never");
  const forced = visit({ "matchamap.filterv": "3", "matchamap.view": "all" }, {}, { query: "view=1" });
  forced.settle();
  assert.equal(forced.dlg.open, true, "?view=1 shows it for review, answered or not");
});

test("first-open card: a named modal dialog, a title, one short question, short one-tap choices, nothing sent", () => {
  const d = HTML.slice(HTML.indexOf('<dialog id="view-pick"'), HTML.indexOf("</dialog>", HTML.indexOf('<dialog id="view-pick"')));
  assert.ok(d.length > 50, "the card is in index.html");
  assert.match(d, /aria-modal="true" aria-labelledby="vp-t" aria-describedby="vp-q"/);
  assert.match(d, /<h2 id="vp-t">Hi, I'm Mattie<\/h2>/);
  const q = /<p id="vp-q">([^<]+)<\/p>/.exec(d)[1];
  assert.equal(q, "What should the map show you?");
  assert.ok(q.split(/\s+/).length < 12, "the question is under 12 words");
  const opts = [...d.matchAll(/<button type="button" class="vp-o[^"]*" data-pick="(\w+)">([^<]+)/g)].map((m) => [m[1], m[2].trim()]);
  assert.deepEqual(opts, [["all", "Everything"], ["shops", "Pop-ups and shops"], ["pops", "Pop-ups only"]], "the usual pick first");
  for (const [, label] of opts) assert.ok(label.split(/\s+/).length <= 3, label);
  assert.match(d, /data-pick="all">Everything <span class="vp-tag">usual pick<\/span>/);
  assert.match(d, /<button type="button" class="linkbtn vp-later" data-pick="later">Decide later<\/button>/);
  assert.match(d, /data-char="m-wave" aria-hidden="true"/, "Mattie, drawn from characters.svg");
  assert.doesNotMatch(d, /style=|<script|onclick/i, "CSP-clean");
  // the Show menu offers the same three views, above the three layer switches; the rest folds under More filters
  const pop = HTML.slice(HTML.indexOf('<div id="show-pop"'), HTML.indexOf('<div class="toasts">'));
  const views = [...pop.matchAll(/<input type="radio" name="sp-view" data-view="(\w+)"><span>([^<]+)<\/span>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(views, [["all", "Everything"], ["shops", "Pop-ups and shops"], ["pops", "Pop-ups only"]]);
  assert.match(pop, /<div class="sp-views" role="radiogroup" aria-labelledby="sp-map">/);
  const more = pop.indexOf('<details class="sp-more" id="sp-more">'), top = pop.slice(0, more), fold = pop.slice(more);
  assert.ok(more > 0);
  assert.match(top, /id="show-shops" role="switch"><span>Matcha places<\/span>/);
  assert.match(top, /id="show-serves" role="switch"><span>Cafés with matcha on the menu<\/span>/);
  assert.match(top, /id="show-br" role="switch"><span>Pop-up brands<\/span>/);
  assert.match(fold, /id="show-un"/);
  for (const k of ALL_KINDS) assert.match(fold, new RegExp('data-kind="' + k + '"'), k);
  for (const c of ["matcha", "coffee", "boba", "bakery", "dessert", "other"]) assert.match(fold, new RegExp('data-cat="' + c + '"'), c);
  assert.doesNotMatch(HTML, /id="show-po"|Pop-up brands only|sp-fixed/);
  assert.match(APP, /showPop\.querySelectorAll\("\[data-view\]"\)\.forEach\(function \(i\) \{ i\.checked = i\.getAttribute\("data-view"\) === vn; \}\);/, "the view row follows the switches");
  assert.match(APP, /if \(v\) pickView\(v\);/);
  // nothing leaves the device: no beacon, fetch or metric from the card
  assert.doesNotMatch(cardBlock().replace(/\/\/[^\n]*/g, ""), /announce\(|sendBeacon|fetch\(|mmMetric|cookie/);
  const CSS = fs.readFileSync(new URL("../site/shell.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(CSS, /@media \(prefers-reduced-motion: no-preference\) \{\n  dialog\.vpick\[open\] \.vp-m \{ animation:/);
  assert.match(CSS, /html\.rm dialog\.vpick \.vp-m \{ animation: none !important; \}/);
});

test("links: every link the site issues still parses, and a link to a hidden layer widens it for the visit only", () => {
  const ctx = { window: {}, URLSearchParams };
  vm.runInNewContext(fs.readFileSync(new URL("../site/deeplink.js", import.meta.url), "utf8"), ctx);
  const DL = ctx.window.MatchaDeepLink;
  assert.equal(DL.parse("?city=raleigh-nc&from=city:raleigh-nc").city, "raleigh-nc");
  assert.equal(DL.parse("?event=91ef4639fdab").event, "91ef4639fdab");
  assert.equal(DL.parse("?shop=osm:node/7860016569").shop, "osm:node/7860016569");
  assert.equal(DL.parse("?brand=@FiloCafeRockville").brand, "filocaferockville");
  assert.match(APP, /var at = viewParam\(params\.get\("at"\)\);/);
  assert.match(APP, /if \(it && it\.kind === "s"\) \{ widenShop\(it\); return; \}/);
  assert.match(APP, /if \(it\.kind === "b"\) widenBrandPins\(true\);/, "a brand row or card brings its pin in a view without brands");
  assert.match(APP, /if \(it && it\.kind === "b"\) widenBrandPins\(false\);/);
  // widenShop, run alone: a café link in the Pop-ups only view turns cafés on for the visit, nothing saved, Undo puts it back
  const a = APP.indexOf("  function widenShop(it) {"), b = APP.indexOf("  function widenBrandPins(say) {");
  assert.ok(a > 0 && b > a);
  const store = {}, ctx2 = { shopsOn: false, servesOn: false, localStorage: lsOf(store), visibleShops: () => [], syncShow() {}, refreshEvents() {}, stage() {}, oops: (t, act) => { ctx2.toast = t; ctx2.undo = act[1]; } };
  vm.runInNewContext("var shopsOn = this.shopsOn, servesOn = this.servesOn;" + APP.slice(a, b) + "\nthis.go = function (it) { widenShop(it); return [shopsOn, servesOn]; }; this.now = function () { return [shopsOn, servesOn]; };", ctx2);
  assert.deepEqual([...ctx2.go({ serves: true })], [false, true]);
  assert.equal(ctx2.toast, "Showing cafés with matcha on the menu too.");
  assert.deepEqual(store, {});
  ctx2.undo();
  assert.deepEqual([...ctx2.now()], [false, false]);
});

// The quiet map (Steven, 2026-12-01: "Default for EVERYONE should be just matcha popups and DEDICATED matcha places"):
// the default filter state, the stored-choice version bump and what passes by default. The state lives inside app.js's
// closure, so the test runs the block from the Storefronts switch to the event filter in a sandbox with a stand-in
// localStorage.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function block() {
  const a = APP.indexOf("  // Storefronts switch"), b = APP.indexOf("  // only: true for the city-only events");
  assert.ok(a > 0 && b > a, "the filter block is where the test expects it");
  return APP.slice(a, b);
}
function run(saved, opts) {
  const store = { ...saved };
  const ls = opts && opts.noStorage
    ? { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } }
    : { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const ctx = {
    localStorage: ls,
    state: { shops: [{ serves: false, name: "Core" }, { serves: true, name: "Cafe" }], brands: [], chip: "any", day: "" },
  };
  vm.runInNewContext(block() + "\nthis.out = { def: FILTER_DEFAULT, vkey: FILTER_V_KEY, v: FILTER_V, on: function () { return [shopsOn, servesOn]; }, show: function () { return show; }, passes: passesShow, unplaced: unplaced, diff: showDiff, visible: visibleShops };", ctx);
  return { store, out: ctx.out };
}
const plain = (x) => JSON.parse(JSON.stringify(x));
// the two helpers every change of the cafés layer goes through (the visitor's pick, else the sparse-view rule)
const SERVES_FNS = (APP.match(/  function servesNow\(\) \{[^\n]*\n  function pickServes\(v\) \{[^\n]*\n/) || [""])[0];

test("quiet map: the default state is pop-ups and matcha places, nothing else", () => {
  const { out } = run({});
  assert.deepEqual(plain(out.def), { popups: true, shops: true, serves: false, brandPins: false, unconfirmed: false, kinds: ["popup", "cafe", "organizer", "festival"], drinks: ["matcha"] });
  assert.equal(!!out.show().b, false, "brand pins off the map by default");
  assert.deepEqual(plain(out.on()), [true, false], "matcha places on, cafés with matcha on the menu off");
  assert.deepEqual(plain(out.visible()).map((s) => s.name), ["Core"]);
  assert.equal(out.diff(), 0, "the default counts as nothing changed");
  const show = plain(out.show());
  assert.equal(!!show.un, false, "unconfirmed off");
  for (const k of ["popup", "cafe", "organizer", "festival"]) assert.ok(out.passes({ kind: k, category: "matcha" }), k + " shows");
  assert.ok(out.passes({}), "no kind or category reads as a matcha pop-up");
  assert.ok(out.passes({ kind: "class", category: "matcha" }), "a class (on its day: app.js drops it otherwise at load) shows under Classes and meetups");
  for (const k of ["venue", "tea-brand"]) assert.equal(out.passes({ kind: k, category: "matcha" }), false, k + " stays off the map");
  for (const c of ["coffee", "boba", "bakery", "dessert", "other"]) assert.equal(out.passes({ kind: "popup", category: c }), false, c + " stays off");
  assert.ok(out.unplaced({ confidence: "unsure" }), "an unsure event with no venue or address is the unconfirmed kind");
  assert.equal(out.unplaced({ confidence: "unsure", venue: "Cafe" }), false);
});

test("quiet map: a visitor whose stored choices predate the version gets the default once", () => {
  // the old world: both shop layers on, every kind, unconfirmed on, no version key
  const old = { "matchamap.shops": "1", "matchamap.serves": "1", "matchamap.show2": JSON.stringify({ po: false, un: true, k: ["popup", "cafe", "organizer", "festival", "venue", "tea-brand"], c: ["matcha"] }), "matchamap.filter": JSON.stringify({ chip: "week" }) };
  const first = run(old);
  assert.equal(first.out.vkey, "matchamap.filterv");
  assert.equal(first.store["matchamap.filterv"], first.out.v, "the version is stored");
  assert.deepEqual(plain(first.out.on()), [true, false], "cafés with matcha on the menu go back off");
  assert.equal(first.out.passes({ kind: "venue" }), false, "the old kinds choice is dropped");
  assert.equal(!!first.out.show().un, false);
  for (const k of ["matchamap.shops", "matchamap.serves", "matchamap.show2"]) assert.ok(!(k in first.store), k + " dropped");
  assert.equal(first.store["matchamap.filter"], old["matchamap.filter"], "the date chip is not a layer choice and stays");
  // after that, what the visitor turns on is kept
  const later = run({ ...first.store, "matchamap.serves": "1" });
  assert.deepEqual(plain(later.out.on()), [true, true]);
  assert.equal(later.out.diff(), 1);
  // a stored version from another build counts as old too
  assert.deepEqual(plain(run({ "matchamap.filterv": "1", "matchamap.serves": "1" }).out.on()), [true, false]);
});

test("quiet map: the Show menu leads with pop-ups, matcha places and one cafés switch; the rest folds under More filters", () => {
  const HTML = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const pop = HTML.slice(HTML.indexOf('<div id="show-pop"'), HTML.indexOf('<div class="toasts">'));
  const more = pop.indexOf('<details class="sp-more" id="sp-more">');
  assert.ok(more > 0, "a More filters fold");
  assert.doesNotMatch(pop.slice(more - 30, more + 60), /\bopen\b/, "closed by default");
  assert.match(pop, /<summary>More filters<\/summary>/);
  const top = pop.slice(0, more);
  assert.match(top, /<p class="sp-fixed">Pop-ups<span class="sp-q">always on<\/span><\/p>/, "pop-ups as a plain line, not a box");
  assert.match(top, /id="show-shops" role="switch"><span>Matcha places<\/span>/);
  assert.match(top, /id="show-serves" role="switch"><span>Also show cafés with matcha on the menu<\/span>/);
  assert.equal((top.match(/type="checkbox"/g) || []).length, 2, "two switches above the fold");
  assert.match(top, /id="sp-place"[^>]*>Next visit</, "Next visit stays");
  const fold = pop.slice(more);
  assert.match(fold, /id="show-un"/, "Unconfirmed is still reachable");
  assert.match(fold, /id="show-br" role="switch"><span>Pop-up brands on the map<\/span>/, "brand pins are still reachable");
  // brand pins leave the map's layers only; the list's "Brands near here" keeps every brand
  assert.match(APP, /function mapBrands\(\) \{ return show\.b \? visibleBrands\(\) : \[\]; \}/);
  assert.equal((APP.match(/concat\(visibleShops\(\), mapBrands\(\)\)\)/g) || []).length, 2, "both tier builders");
  assert.match(APP, /var brands = visibleBrands\(\)\.filter\(function \(it\) \{ return inView\(it\.ll\); \}\);/);
  assert.match(APP, /if \(it\.kind === "b"\) widenBrandPins\(true\);/, "a brand row or card brings its pin");
  assert.match(APP, /if \(it && it\.kind === "b"\) widenBrandPins\(false\);/, "a ?brand= link brings its pin");
  for (const k of ["popup", "cafe", "organizer", "festival", "venue", "tea-brand"]) assert.match(fold, new RegExp('data-kind="' + k + '"'), k);
  for (const c of ["matcha", "coffee", "boba", "bakery", "dessert", "other"]) assert.match(fold, new RegExp('data-cat="' + c + '"'), c);
  assert.doesNotMatch(HTML, /id="show-po"|Pop-up brands only/, "the old switch is gone");
  assert.doesNotMatch(APP, /show\.po\b|"show-po"/);
  // the More choices are saved only when one of them is touched, and the fold opens when one differs from the default
  assert.match(APP, /if \(t\.id === "show-un" \|\| t\.id === "show-br" \|\| k \|\| c\) \{ try \{ localStorage\.setItem\(SHOW_KEY, JSON\.stringify\(\{ un: !!show\.un, b: !!show\.b,/);
  assert.match(APP, /\$\("sp-more"\)\.open = moreDiff\(\) > 0;/);
});

test("quiet map: a city view with hidden cafés says so in one line whose Show turns them on for the visit", () => {
  assert.match(APP, /if \(!servesOn && metro\) \{/);
  assert.match(APP, /svIn \+ " café" \+ \(svIn === 1 \? "" : "s"\) \+ " with matcha on the menu<\/span>/);
  const h = APP.slice(APP.indexOf('if (ev.target.closest("[data-sv-show]"))'));
  assert.match(h, /^if \(ev\.target\.closest\("\[data-sv-show\]"\)\) \{ pickServes\(true\); syncShow\(\); stage\(700\); refreshEvents\(true\); return; \}/, "on for the visit, nothing written");
});

test("quiet map: a sparse city view shows the cafés by itself, and the visitor's own choice wins both ways", () => {
  const a = APP.indexOf("  // Sparse views (Steven, 2026-12-01"), b = APP.indexOf("  function renderList(stagger) {");
  assert.ok(a > 0 && b > a, "the rule sits just before renderList");
  assert.ok(SERVES_FNS, "servesNow and pickServes are where the test expects them");
  const sim = (stored) => {
    const store = { "matchamap.filterv": "2", ...(stored || {}) }, said = [];
    const ctx = {
      localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
      state: { shops: [], brands: [], chip: "any", day: "", userLoc: null }, items: {}, openKey: null, z: 11,
      announce: (n) => said.push(n),
    };
    ctx.map = { getZoom: () => ctx.z };
    ctx.inView = (ll) => ll[0] === 1; // ll [1, n] is in view, [0, n] is not
    vm.runInNewContext(block() + APP.slice(a, b) + "\nthis.go = function () { return autoServes(); }; this.on = function () { return servesOn; }; this.pick = function (v) { pickServes(v); }; this.diff = showDiff;", ctx);
    const place = (core, cafes, out) => {
      ctx.state.shops = [];
      for (let i = 0; i < core; i++) ctx.state.shops.push({ key: "s:c" + i, ll: [1, i], serves: false });
      for (let i = 0; i < cafes; i++) ctx.state.shops.push({ key: "s:v" + i, ll: [1, i], serves: true });
      for (let i = 0; i < (out || 0); i++) ctx.state.shops.push({ key: "s:o" + i, ll: [0, i], serves: false });
      ctx.state.shops.forEach((it) => { ctx.items[it.key] = it; });
    };
    return { ctx, said, store, place };
  };
  // two dedicated places and five cafés in view (ten more places out of view do not count): the cafés come on, counted once
  const t = sim();
  t.place(2, 5, 10);
  assert.equal(t.ctx.go(), true);
  assert.equal(t.ctx.on(), true);
  assert.deepEqual(t.said, ["serves-auto"]);
  assert.equal(t.ctx.diff(), 0, "the rule is not a change of the visitor's, so no badge");
  assert.deepEqual(Object.keys(t.store), ["matchamap.filterv"], "nothing is saved");
  assert.equal(t.ctx.go(), false, "the same view again changes nothing and counts nothing");
  // three or more dedicated places: back to the default
  t.place(3, 5);
  assert.equal(t.ctx.go(), true);
  assert.equal(t.ctx.on(), false);
  assert.deepEqual(t.said, ["serves-auto"], "turning off is not counted");
  // no cafés to show, the whole-country view, and an open café card
  t.place(0, 0);
  assert.equal(t.ctx.go(), false, "an empty view has nothing to turn on");
  t.place(1, 4); t.ctx.z = 5;
  assert.equal(t.ctx.go(), false, "never at the whole-country view");
  t.ctx.z = 11; t.ctx.go();
  assert.equal(t.ctx.on(), true);
  t.ctx.openKey = "s:v0"; t.place(4, 4);
  assert.equal(t.ctx.go(), false, "the café whose card is open stays");
  assert.equal(t.ctx.on(), true);
  t.ctx.openKey = null; t.ctx.go();
  assert.equal(t.ctx.on(), false);
  // the visitor's own choice wins: Hide (or the switch off) on a sparse view, Show on a dense one
  const h = sim();
  h.place(1, 5); h.ctx.pick(false);
  assert.equal(h.ctx.go(), false); assert.equal(h.ctx.on(), false); assert.deepEqual(h.said, []);
  const sh = sim();
  sh.place(6, 5); sh.ctx.pick(true); sh.ctx.go();
  assert.equal(sh.ctx.on(), true);
  // a stored choice from the Show menu's switch is theirs too, both ways
  const off = sim({ "matchamap.serves": "0" });
  off.place(1, 5);
  assert.equal(off.ctx.go(), false); assert.equal(off.ctx.on(), false);
  const on = sim({ "matchamap.serves": "1" });
  on.place(6, 5); on.ctx.go();
  assert.equal(on.ctx.on(), true);
  // Reset hands it back to the rule
  on.ctx.pick(null); on.ctx.go();
  assert.equal(on.ctx.on(), false);
});

test("quiet map: the sparse-view rule says so in the list, the menu follows it, and it is counted", async () => {
  assert.match(APP, /if \(autoServes\(\)\) \{ syncShow\(\); stage\(700\); setSources\(\); \}/, "every list build checks the rule first");
  assert.match(APP, /if \(servesOn && servesAuto && servesPick === null && metro\) html \+= "<li class=\\"svnote\\"><span>Showing cafés too: few dedicated matcha places here<\/span>/);
  assert.match(APP, /data-sv-hide[^\n]*>Hide<\/button><\/li>"/);
  assert.match(APP, /if \(ev\.target\.closest\("\[data-sv-hide\]"\)\) \{ pickServes\(false\); syncShow\(\); refreshEvents\(false\); return; \}/, "Hide is the visitor's choice for the visit, nothing written");
  assert.match(APP, /\$\("show-serves"\)\.checked = servesOn;/, "the switch shows what the map draws");
  assert.match(APP, /if \(t\.id === "show-serves"\) \{ pickServes\(t\.checked\);/);
  assert.match(APP, /shopsOn = FILTER_DEFAULT\.shops; pickServes\(null\);/, "Reset gives the choice back to the rule");
  assert.doesNotMatch(APP, /[{;] servesOn = (true|false|t\.checked|was\.serves|FILTER_DEFAULT\.serves);/, "every change goes through pickServes");
  // the nudge never comes on a view the rule already turned on (hiddenCafes is 0 while servesOn), and goes away when cafés
  // come on any other way while it is up (every change of the layers goes through syncShow)
  assert.match(APP, /function syncShow\(\) \{\n    if \(servesOn && nudgeEl && nudgeOffer\) dropNudge\(\);/);
  assert.match(APP, /function hiddenCafes\(\) \{\n    if \(servesOn \|\|/);
  const M = fs.readFileSync(new URL("../site/metrics.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(M, /document\.addEventListener\("mm:serves-auto", function \(\) \{ send\("serves_auto"\); \}\);/);
  const { FEATURES } = await import("../functions/_lib/metrics.js");
  assert.ok(FEATURES.includes("serves_auto"));
});

test("quiet map: a link, search or Also nearby to a café on a layer that is off turns it on for the visit only", () => {
  const a = APP.indexOf("  function widenShop(it) {"), b = APP.indexOf("  function applyDeepLink() {");
  assert.ok(a > 0 && b > a, "widenShop sits before applyDeepLink");
  const run2 = (shopsOn, servesOn, it) => {
    const calls = [], store = {};
    const ctx = {
      shopsOn, servesOn, servesPick: null, servesAuto: false, FILTER_DEFAULT: { serves: false }, calls,
      localStorage: { setItem: (k, v) => { store[k] = v; }, getItem: () => null, removeItem() {} },
      visibleShops: () => [], syncShow: () => calls.push("sync"), refreshEvents: () => calls.push("refresh"), stage() {},
      oops: (text, act) => { ctx.toast = text; ctx.undo = act[1]; },
    };
    vm.runInNewContext(SERVES_FNS + APP.slice(a, b) + "\nthis.go = function (it) { widenShop(it); return [shopsOn, servesOn]; }; this.now = function () { return [shopsOn, servesOn]; };", ctx);
    return { ctx, store, after: [...ctx.go(it)] };
  };
  const cafe = run2(true, false, { serves: true });
  assert.deepEqual(cafe.after, [true, true], "the café layer comes on");
  assert.equal(cafe.ctx.toast, "Showing cafés with matcha on the menu too.");
  assert.deepEqual(cafe.store, {}, "nothing is saved");
  cafe.ctx.undo();
  assert.deepEqual([...cafe.ctx.now()], [true, false], "Undo puts it back");
  assert.deepEqual(run2(false, false, { serves: false }).after, [true, false], "a matcha place with matcha places off");
  // every way a shop opens goes through it: a ?shop= link (loadShops -> flyTo), search and Also nearby (flyTo)
  assert.match(APP, /if \(it && it\.kind === "s"\) \{ widenShop\(it\); return; \}/, "widenFor hands shops to widenShop");
  assert.match(APP, /if \(it\.kind === "s"\) widenShop\(it\);/, "flyTo widens a hidden shop");
  assert.match(APP, /if \(pendingShop && items\[pendingShop\]\) \{ rememberSoon\("link", items\[pendingShop\]\.name\); flyTo\(pendingShop\); \}/);
});

test("quiet map: every link the site issues still parses", () => {
  const ctx = { window: {}, URLSearchParams };
  vm.runInNewContext(fs.readFileSync(new URL("../site/deeplink.js", import.meta.url), "utf8"), ctx);
  const DL = ctx.window.MatchaDeepLink;
  assert.equal(DL.parse("?city=raleigh-nc&from=city:raleigh-nc").city, "raleigh-nc");
  assert.equal(DL.parse("?event=91ef4639fdab").event, "91ef4639fdab");
  assert.equal(DL.parse("?shop=brand:web-42-lawrence-nc-raleigh-134-e-martin-st-d6ce26&from=city:raleigh-nc").shop, "brand:web-42-lawrence-nc-raleigh-134-e-martin-st-d6ce26");
  assert.equal(DL.parse("?shop=osm:node/7860016569").shop, "osm:node/7860016569");
  assert.equal(DL.parse("?brand=@FiloCafeRockville").brand, "filocaferockville");
  // ?at= is read by app.js (viewParam) and ?from= by metrics.js; neither depends on the layers
  assert.match(APP, /var at = viewParam\(params\.get\("at"\)\);/);
  const M = fs.readFileSync(new URL("../site/metrics.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(M, /if \(!\/\^city:\[a-z0-9-\]\{1,60\}\$\/\.test\(from\)\) from = "";/);
  // a link to an event or brand the default hides (a host, a tea brand, an unconfirmed pop-up) widens for that visit
  assert.match(APP, /if \(dl\.event && items\["e:" \+ dl\.event\]\) \{ widenFor\("e:" \+ dl\.event\);/);
  assert.match(APP, /if \(bk\) \{ widenFor\(bk\);/);
  assert.match(APP, /if \(ev && !show\.un && unplaced\(e\)\) \{ show\.un = true; kinds = true; \}/);
});

test("quiet map: the Mattie nudge is short, shows to everyone once and then every ten days, counted, and CSP-clean", async () => {
  // the words: under twelve on the card, the line plus both buttons, in each of its three shapes
  const line = /var line = n \? "Want more\? " \+ n \+ " café" \+ \(n === 1 \? " here serves" : "s here serve"\) \+ " matcha\." : servesOn \? "Showing cafés too\. Show lets you choose\." : "Want more\? Show adds cafés and brands\.";/;
  assert.match(APP, line);
  for (const l of ["Want more? 21 cafés here serve matcha. Show cafés Not now", "Showing cafés too. Show lets you choose. Open Show Not now", "Want more? Show adds cafés and brands. Open Show Not now"]) {
    const words = l.split(/\s+/).length;
    assert.ok(words < 12, words + " words: " + l);
  }
  assert.match(APP, /<button type=\\"button\\" class=\\"nudge-go\\">" \+ \(n \? "Show cafés" : "Open Show"\) \+ "<\/button><button type=\\"button\\" class=\\"linkbtn nudge-no\\">Not now<\/button>/);
  assert.match(APP, /data-char=\\"m-point\\"/, "Mattie pointing, from characters.svg");
  // for everyone on the first settled view, then again every ten days: the time it showed, in the versioned state, dropped by a version bump
  assert.match(APP, /NUDGE_KEY = "matchamap\.nudge"/);
  assert.match(APP, /NUDGE_AGAIN = 10 \* 86400000/);
  assert.match(APP, /function nudgeSeen\(\) \{ try \{ var t = \+localStorage\.getItem\(NUDGE_KEY\); return t > 0 && Date\.now\(\) - t < NUDGE_AGAIN; \} catch \(e\) \{ return true; \} \}/);
  assert.match(APP, /function tryNudge\(\) \{\n    if \(nudgeBlocked\(\)\) return;\n    if \(!state\.shops\.length && nudgeWaits\+\+ < 20\) \{ nudgeT = setTimeout\(tryNudge, 1500\); return; \}[^\n]*\n    showNudge\(hiddenCafes\(\)\);\n  \}/, "shows whether or not cafés are hidden, once the places are loaded");
  assert.match(APP, /map\.on\("idle", scheduleNudge\);/);
  assert.match(APP, /setTimeout\(function \(\) \{ rootEl\.classList\.remove\("open-go"\); \}, 700\);\n    scheduleNudge\(\);/, "the intro ending schedules it too, for a repeat visit where the map settled first");
  assert.match(APP, /\[SHOPS_KEY, SERVES_KEY, "matchamap\.show2", NUDGE_KEY\]\.forEach\(function \(k\) \{ localStorage\.removeItem\(k\); \}\);/);
  assert.match(APP, /function showNudge\(n\) \{\n    try \{ localStorage\.setItem\(NUDGE_KEY, String\(Date\.now\(\)\)\); \}/);
  // never over a card, the Show menu, the list, a tour or a one-item link
  assert.match(APP, /if \(servesOn \|\| !state\.shops\.length \|\| \(!state\.userLoc && map\.getZoom\(\) < 8\)\) return 0;/, "a national view gets the Show line, not a count of the country");
  assert.match(APP, /return !!\(nudgeEl \|\| nudgeOff \|\| openKey \|\| tour \|\| \(!introDone && !nudgeForce\) \|\| !showPop\.hidden \|\| state\.view === "list" \|\| document\.body\.classList\.contains\("show-list"\)\) \|\| \(!nudgeForce && nudgeSeen\(\)\);/);
  assert.match(APP, /var nudgeOff = !!\(params\.get\("event"\) \|\| params\.get\("shop"\) \|\| params\.get\("brand"\) \|\| params\.get\("plan"\)\);/);
  // Show cafés is for this visit; a tap on Show or a card opening puts it away
  assert.match(APP, /\.nudge-go"\)\.addEventListener\("click", function \(\) \{ dropNudge\(\); if \(n\) \{ pickServes\(true\); syncShow\(\); stage\(700\); refreshEvents\(true\); \} else openShow\(\); \}\);/);
  assert.match(APP, /showBtn\.addEventListener\("click", function \(\) \{ if \(nudgeEl\) dropNudge\("show"\);/);
  assert.match(APP, /if \(nudgeEl\) dropNudge\(\); \/\/ a card opening/);
  // counted: shown, Show cafés, Not now (a tap on Show counts as Not now, labelled "show"), and the server takes the names
  const M = fs.readFileSync(new URL("../site/metrics.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(M, /document\.addEventListener\("mm:nudge", function \(\) \{ send\("nudge_shown"\); \}\);/);
  assert.match(M, /if \(t\.closest\("\.nudge-go"\)\) return send\("nudge_show_cafes"\);/);
  assert.match(M, /if \(t\.closest\("\.nudge-no"\)\) return send\("nudge_not_now"\);/);
  assert.match(M, /send\("nudge_not_now", "show"\)/);
  const { FEATURES } = await import("../functions/_lib/metrics.js");
  for (const k of ["nudge_shown", "nudge_show_cafes", "nudge_not_now"]) assert.ok(FEATURES.includes(k), k);
  // CSP: no inline style attribute or script in what it builds; motion only under no-preference, off in calm mode
  const built = APP.slice(APP.indexOf("  function showNudge(n) {"), APP.indexOf("  // how: \"show\" when a tap on Show"));
  assert.doesNotMatch(built, /style=|<script|onclick/i);
  const CSS = fs.readFileSync(new URL("../site/shell.css", import.meta.url), "utf8").replace(/\r\n/g, "\n"); // a fresh checkout may be CRLF
  assert.match(CSS, /@media \(prefers-reduced-motion: no-preference\) \{\n  \.nudge\.nudge-in \{ animation:/);
  assert.match(CSS, /html\.rm \.nudge, html\.rm \.nudge-m \{ animation: none !important; \}/);
  assert.match(APP, /el\.className = "nudge" \+ \(calm\(\) \? "" : " nudge-in"\);/);
});

test("quiet map: no storage at all still gives the default", () => {
  const { out } = run({}, { noStorage: true });
  assert.deepEqual(plain(out.on()), [true, false]);
  assert.equal(out.passes({ kind: "venue" }), false);
});

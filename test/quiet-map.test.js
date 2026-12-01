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

test("quiet map: the default state is pop-ups and matcha places, nothing else", () => {
  const { out } = run({});
  assert.deepEqual(plain(out.def), { popups: true, shops: true, serves: false, unconfirmed: false, kinds: ["popup", "cafe", "organizer", "festival"], drinks: ["matcha"] });
  assert.deepEqual(plain(out.on()), [true, false], "matcha places on, cafés with matcha on the menu off");
  assert.deepEqual(plain(out.visible()).map((s) => s.name), ["Core"]);
  assert.equal(out.diff(), 0, "the default counts as nothing changed");
  const show = plain(out.show());
  assert.equal(!!show.un, false, "unconfirmed off");
  for (const k of ["popup", "cafe", "organizer", "festival"]) assert.ok(out.passes({ kind: k, category: "matcha" }), k + " shows");
  assert.ok(out.passes({}), "no kind or category reads as a matcha pop-up");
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
  for (const k of ["popup", "cafe", "organizer", "festival", "venue", "tea-brand"]) assert.match(fold, new RegExp('data-kind="' + k + '"'), k);
  for (const c of ["matcha", "coffee", "boba", "bakery", "dessert", "other"]) assert.match(fold, new RegExp('data-cat="' + c + '"'), c);
  assert.doesNotMatch(HTML, /id="show-po"|Pop-up brands only/, "the old switch is gone");
  assert.doesNotMatch(APP, /show\.po\b|"show-po"/);
  // the More choices are saved only when one of them is touched, and the fold opens when one differs from the default
  assert.match(APP, /if \(t\.id === "show-un" \|\| k \|\| c\) \{ try \{ localStorage\.setItem\(SHOW_KEY,/);
  assert.match(APP, /\$\("sp-more"\)\.open = moreDiff\(\) > 0;/);
});

test("quiet map: a city view with hidden cafés says so in one line whose Show turns them on for the visit", () => {
  assert.match(APP, /if \(!servesOn && metro\) \{/);
  assert.match(APP, /svIn \+ " café" \+ \(svIn === 1 \? "" : "s"\) \+ " with matcha on the menu<\/span>/);
  const h = APP.slice(APP.indexOf('if (ev.target.closest("[data-sv-show]"))'));
  assert.match(h, /^if \(ev\.target\.closest\("\[data-sv-show\]"\)\) \{ servesOn = true; syncShow\(\); stage\(700\); refreshEvents\(true\); return; \}/, "on for the visit, nothing written");
});

test("quiet map: no storage at all still gives the default", () => {
  const { out } = run({}, { noStorage: true });
  assert.deepEqual(plain(out.on()), [true, false]);
  assert.equal(out.passes({ kind: "venue" }), false);
});

// Design round 2026-12-13, lane A (motion.js, motion.css): the house rules the in-between motion must keep.
// Calm mode (html.rm) moves opacity only; no overshoot on chrome (the chip ink); View Transitions never take input;
// the theme switch reaches motion.js through one hook and still works without it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const CSS = read("motion.css"), JS = read("motion.js"), APP = read("app.js");
const block = CSS.slice(CSS.indexOf("design round, 2026-12-13"));

test("calm mode: the fades motion.css restores move opacity only", () => {
  const rm = /\.rm \.sheet:not\(\[hidden\]\)[^{]*\{ animation: (\S+) [^}]*!important; \}/.exec(block);
  assert.ok(rm, "the calm-mode fade rule is there");
  const kf = new RegExp("@keyframes " + rm[1] + " \\{([^}]*\\}[^}]*)\\}").exec(block);
  assert.ok(kf && !/transform|translate|scale/.test(kf[1]), "its keyframes touch nothing but opacity");
});

test("chrome has no overshoot: the chip ink glides on --out", () => {
  const ink = /\.chip-ink \{ transition: ([^}]*) \}/.exec(block);
  assert.ok(ink && /var\(--out\)/.test(ink[1]) && !/--soft|--spring/.test(ink[1]));
});

test("view transitions let presses through and any press skips them", () => {
  assert.match(block, /::view-transition \{ pointer-events: none; \}/);
  assert.match(JS, /addEventListener\("pointerdown", function \(\) \{\n\s+if \(vtList\)[^\n]*skipTransition/);
});

test("the opening holds the UI with properties their own entrances never animate, and has a failsafe", () => {
  assert.match(block, /html\.opening:not\(\.open-go\):not\(\.mo-free\) :is\([^)]*\.mapempty[^)]*\) \{ filter: opacity\(0\); translate: 0 8px; \}/);
  // wave 3 #5: keyed to the map (mapReady + 1.5 s, a map error, an 8 s cap), not to a fixed 2.6 s from parse
  assert.match(JS, /function free\(\) \{ if \(!freed\) \{ freed = true; root\.classList\.add\("mo-free"\); \} \}/);
  assert.match(JS, /setTimeout\(free, 8000\)/);
  assert.match(JS, /m\.mapReady\.then\(function \(\) \{ setTimeout\(free, 1500\); \}\)/);
  assert.match(JS, /mp\.once\("error", free\)/);
  assert.doesNotMatch(JS, /\}, 2600\)/);
});

test("the theme switch: one hook in app.js, MatchaMotion.theme in motion.js, the plain switch without it", () => {
  assert.match(APP, /themeBtn\.addEventListener\("click", function \(\) \{ if \(window\.MatchaMotion\) window\.MatchaMotion\.theme\(flipTheme\); else flipTheme\(\); \}\);/);
  assert.match(JS, /window\.MatchaMotion = \{ theme: theme \};/);
  assert.match(JS, /function theme\(fn\) \{\n\s+if \(!canVT\(\)\) \{ fn\(\); return; \}/);
});

test("motion.js writes no style attribute (the policy allows none) and keeps --sy", () => {
  assert.doesNotMatch(JS, /cssText|setAttribute\("style"/);
  assert.match(JS, /setProperty\("--sy"/);
});

// Design round 2 (2026-12-13), lane A: findings 1, 4, 6, 17, 23, 30.
test("round 2, finding 1: the segment, the tour pill and the peek ask wait for the map with the rest", () => {
  const hold = /html\.opening:not\(\.open-go\):not\(\.mo-free\) :is\(([^)]*)\) \{ filter: opacity\(0\)/.exec(block);
  const rel = /html\.opening\.open-go :is\(([^)]*)\) \{ transition: filter/.exec(block);
  assert.ok(hold && rel);
  for (const sel of [".geo", ".toasts", ".mm-alnudge", ".mapempty"]) {
    assert.ok(hold[1].split(/,\s*/).includes(sel), sel + " is held");
    assert.ok(rel[1].split(/,\s*/).includes(sel), sel + " is released");
  }
  // wave 3 #6: the peek ask is part of the stage, so the phone's peek is never a blank slab during the hold
  assert.ok(!hold[1].split(/,\s*/).includes("#peek-ask"), "#peek-ask is not held");
});

test("round 2, finding 4: the chasen drops plainly; only Mattie bounces", () => {
  const kf = /@keyframes mm-you-drop \{([^\n]*)\}\n/.exec(block);
  assert.ok(kf, "the landing drop is there");
  assert.doesNotMatch(kf[1], /scale/);
  assert.match(block, /\.you\.landed \.you-chasen \{ animation: mm-you-drop \.32s var\(--out\) both; \}/);
});

test("round 2, finding 6: html.mm-dragging is set on a real drag and cleared on release, cancel and lost capture", () => {
  assert.match(JS, /function dragging\(on\) \{ root\.classList\.toggle\("mm-dragging", !!on\); \}/);
  assert.equal((JS.match(/\.on = true;\n\s+dragging\(true\);/g) || []).length, 2, "both sheets set it once past the threshold");
  assert.match(JS, /sheet\.addEventListener\("lostpointercapture", function \(ev\) \{ if \(ev\.target === sheet\) sheetCancel\(ev\); \}\);/);
  assert.match(JS, /sheet\.addEventListener\("pointercancel", sheetCancel\)/);
  assert.match(JS, /var sheetCancel = function \(ev\) \{[^\n]*dragging\(false\)/);
  assert.match(JS, /lrow\.addEventListener\("lostpointercapture", function \(ev\) \{ if \(ev\.target === lrow && ev\.pointerId === lpid\) \{ lpid = null; dEnd\(true\); \} \}\);/);
  assert.match(JS, /function dEnd\(cancel\) \{\n\s+var d = ld;\n\s+ld = null;\n\s+dragging\(false\);/);
  assert.match(JS, /\["pointerup", "pointercancel"\]\.forEach[^\n]*if \(!ld && !drag\) dragging\(false\)/);
});

test("round 2, finding 17: mm:intro-settled goes once, at the last drop or 1,100 ms", () => {
  assert.match(JS, /document\.dispatchEvent\(new Event\("mm:intro-settled"\)\)/);
  assert.match(JS, /settleCap = setTimeout\(settled, 1100\)/);
  assert.match(JS, /if \(settledSent\) return;\n\s+settledSent = true;/);
});

test("round 2, finding 23: a hovered pin does not scroll a list the visitor scrolled in the last 800 ms", () => {
  assert.match(JS, /now\(\) - userScrollAt < 800\) return;/);
  assert.match(JS, /progUntil = now\(\) \+ 900;/);
});

test("round 2, finding 30: an equal count with new members still rolls", () => {
  assert.match(JS, /\(now !== was \|\| moved\)/);
});

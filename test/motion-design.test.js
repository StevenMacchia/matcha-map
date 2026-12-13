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
  assert.match(JS, /classList\.add\("mo-free"\); \}, 2600\)/);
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

// Design round 2 (2026-12-13), lane A: findings 1 and 4.
test("round 2, finding 1: the segment, the tour pill and the peek ask wait for the map with the rest", () => {
  const hold = /html\.opening:not\(\.open-go\):not\(\.mo-free\) :is\(([^)]*)\) \{ filter: opacity\(0\)/.exec(block);
  const rel = /html\.opening\.open-go :is\(([^)]*)\) \{ transition: filter/.exec(block);
  assert.ok(hold && rel);
  for (const sel of [".geo", "#peek-ask", ".toasts", ".mm-alnudge", ".mapempty"]) {
    assert.ok(hold[1].split(/,\s*/).includes(sel), sel + " is held");
    assert.ok(rel[1].split(/,\s*/).includes(sel), sel + " is released");
  }
});

test("round 2, finding 4: the chasen drops plainly; only Mattie bounces", () => {
  const kf = /@keyframes mm-you-drop \{([^\n]*)\}\n/.exec(block);
  assert.ok(kf, "the landing drop is there");
  assert.doesNotMatch(kf[1], /scale/);
  assert.match(block, /\.you\.landed \.you-chasen \{ animation: mm-you-drop \.32s var\(--out\) both; \}/);
});

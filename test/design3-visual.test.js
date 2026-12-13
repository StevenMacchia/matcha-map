// Design wave 3, lane B (style.css, shell.css): the CSS rules the audit's findings asked for, checked as source.
// The renders (cap-r3 drag, cap-int2 shopsel, nyc-1440) are the visual check; these keep the rules from drifting back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL(`../site/${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const STYLE = read("style.css"), SHELL = read("shell.css");

test("wave 3 #1: the drag hide uses filter and visibility, which the mf-in keyframes never touch", () => {
  const m = SHELL.match(/html\.mm-dragging :is\(\.mm-alnudge, \.toasts, \.tour-btn\) \{([^}]*)\}/);
  assert.ok(m, "one drag-hide rule for the nudge, toasts and tour pill");
  assert.match(m[1], /filter: opacity\(0\)/);
  assert.match(m[1], /visibility: hidden/);
  assert.match(m[1], /pointer-events: none/);
  assert.doesNotMatch(m[1], /(^|[\s;])opacity:/, "plain opacity loses to the keyframes' fill");
  for (const kf of ["mf-in", "mf-in-wide"]) {
    const k = STYLE.match(new RegExp(`@keyframes ${kf} \\{([^@]*?)\\} \\}`));
    assert.ok(k, kf);
    assert.doesNotMatch(k[1], /filter|visibility/, `${kf} must not animate filter or visibility`);
  }
});

test("wave 3 #4: a selected shop row has one edge, the left border in pink, and no inset edge", () => {
  const sel = STYLE.split("\n").filter((l) => /\.row\.shoprow\.is-sel/.test(l) && /box-shadow/.test(l));
  assert.ok(sel.length >= 2, "the selected shop row's shadows are in style.css");
  for (const l of sel) assert.doesNotMatch(l, /inset/, l);
  assert.match(SHELL, /\.row\.shoprow\.is-sel:not\(\.past\) \{ border-left-color: var\(--focus\); \}/);
  assert.match(SHELL, /:root\[data-theme="dark"\] \.row\.shoprow\.is-sel:not\(\.past\) \{ border-left-color: var\(--pink\); \}/);
  assert.ok(SHELL.indexOf(".row.shoprow.is-sel:not(.past)") > SHELL.indexOf(".row.shoprow.shoprow-sv:not(.past)"), "after the dashed edge, so it wins");
});

test("wave 3 #16: at 900 and up the nudge docks in the list column's foot, never over a row", () => {
  const m = SHELL.match(/@media \(min-width: 900px\) \{\n  body:not\(\.card-open\) \.list-panel:has\(> \.mm-alnudge\) \{ margin-bottom: (\d+)px; \}[\s\S]*?\.list-panel > \.mm-alnudge \{([^}]*)\}/);
  assert.ok(m, "the panel gives up the foot while the nudge is in it");
  assert.match(m[2], /position: absolute/);
  assert.match(m[2], /bottom: 12px !important/, "beats placeFollow's inline phone bottom");
  assert.ok(+m[1] >= 64, "the band fits the 52 px nudge with 12 px around it");
});

test("wave 3 #21: at 900 and up any toast hides the tour pill at once (no ghost under it)", () => {
  assert.match(SHELL, /body:has\(\.mm-nearstrip, \.toasts > :not\(\[hidden\]\)\) \.tour-btn \{ opacity: 0; visibility: hidden; pointer-events: none; transition: none; \}/);
  assert.match(SHELL, /\.tour-btn \{ transition: opacity \.2s ease \.24s, visibility 0s \.24s; \}/, "and it comes back with the 240 ms fade");
});

test("wave 3 #20: the Browse cities summary carries a chevron that turns when open", () => {
  assert.match(SHELL, /\.hix-more \.hix-sum::after \{ content: ""; [^}]*border-width: 0 2px 2px 0; transform: rotate\(45deg\); transition: transform \.18s var\(--out\); \}/);
  assert.match(SHELL, /\.hix-more\[open\] \.hix-sum::after \{[^}]*transform: rotate\(-135deg\); \}/);
});

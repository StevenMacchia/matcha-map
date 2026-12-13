// The desktop card (site/app.js; design wave 3). Finding 18: the popup's tip sits 8 px over the selected pin, from its
// measured height (a stack for a date drawn inside one), and popRect() carries that height as pinH for pins.js.
// Source checks: the code needs the real map and the DOM; cap-r3's cardanim and probe renders cover the behaviour.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the popup offset comes from the selected pin's measured height, the old constants only as a fallback", () => {
  assert.match(APP, /popPinH = selPinH\(it\);/);
  assert.match(APP, /offset: popPinH \? \[it\.kind === "b" \? NUDGE : 0, -\(popPinH \+ 8\)\] : off0 \}/);
  assert.match(APP, /function selPinH\(it\) \{[\s\S]{0,400}densG\[r\.dg\][\s\S]{0,200}indexOf\(it\.key\) >= 0/, "a date inside a stack measures its stack");
  assert.match(APP, /if \(!isFinite\(h\) \|\| h < 6 \|\| h > 140\) return 0;/, "a wild measure falls back");
});

test("popRect() carries pinH on the desktop", () => {
  assert.match(APP, /height: r\.height, pinH: popPinH \};/);
});

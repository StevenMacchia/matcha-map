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

// Finding 15: a card on a pin near the map's edge eases the map so the pin sits at 45% across and the whole card shows.
test("a card on an edge pin moves the map: pin past 70% or card within 16 px of an edge, to 45% across, a jump under calm", () => {
  const f = APP.slice(APP.indexOf("function cardInView(it)"), APP.indexOf("// The phone sheet's resting top on screen"));
  assert.ok(f.length > 200, "cardInView is where the test expects it");
  assert.match(f, /p\.x > 0\.7 \* W \|\| near/);
  assert.match(f, /var M = 16/);
  assert.match(f, /var tx = 0\.45 \* W, ty = Math\.min\(H - 24, Math\.max\(0\.62 \* H,/);
  assert.match(f, /duration: calm\(\) \? 0 : 360/);
  assert.match(f, /\.mm-nearstrip, \.mm-nearstrip > \*, \.toasts \.toast, \.tour-btn/, "the top margin clears what floats over the map");
  assert.match(APP, /\.addTo\(map\);\n\s+cardInView\(it\);/);
});

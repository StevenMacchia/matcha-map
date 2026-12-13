// The opening's loader (site/app.js; design wave 3, finding 2): "Brewing…" hid as soon as the event data landed, so a slow map
// showed a blank cream panel for up to 1.7 s. It now waits for the map's first full frame too (mapReady), with a 10 s cap,
// and window.__matcha.mapReady is the seam motion.js keys its failsafe to. Source checks: the code lives in app.js's closure.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("mapReady resolves on the first map load, and at once with no WebGL", () => {
  assert.match(APP, /var mapReadyOk, mapReady = new Promise\(function \(ok\) \{ mapReadyOk = ok; \}\);\n  map\.once\("load", function \(\) \{ mapReadyOk\(\); \}\);/);
  assert.ok(APP.indexOf("var mapReadyOk") < APP.indexOf("function makeMap()"), "registered on the stand-in map, before the real one is made");
  assert.match(APP, /classList\.add\("nomap"\);\n\s+mapReadyOk\(\);/);
});

test("the loader hides after the data and the map, or at 10 s (with the data in a hidden tab); at once when the data fails", () => {
  assert.match(APP, /Promise\.race\(\[mapReady, new Promise\(function \(ok\) \{ setTimeout\(ok, document\.hidden \? 0 : 10000\); \}\)\]\)\.then\(function \(\) \{ \$\("loading"\)\.hidden = true; \}\);/);
  assert.match(APP, /\}\)\.catch\(function \(\) \{\n\s+\$\("loading"\)\.hidden = true;\n\s+oops\(/);
  assert.doesNotMatch(APP, /window\.__dbg/, "the debug leftover is gone");
  // a ?q= zip on the first load must not drop the boot loader when the zip list lands
  assert.match(APP, /var drop = function \(\) \{ if \(!boot\) ld\.hidden = true; \};/);
});

test("window.__matcha exposes mapReady", () => {
  assert.match(APP, /window\.__matcha = \{ popRect: popRect, mapReady: mapReady,/);
});

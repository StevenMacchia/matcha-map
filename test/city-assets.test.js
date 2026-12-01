// The city pages' own assets (tools/city-assets.js): Mattie's two poses cut from the model sheet, the cut-down fonts, the shared motion.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mattieSprite, mattieInline, POSES, FONTS } from "../tools/city-assets.js";

const sheet = fs.readFileSync("site/characters.svg", "utf8");

test("mattie.svg holds exactly the poses the city page uses, drawn as in the model sheet", () => {
  const onDisk = fs.readFileSync("site/city-assets/mattie.svg", "utf8");
  assert.equal(onDisk, mattieSprite(sheet), "run node tools/city-assets.js");
  assert.deepEqual([...onDisk.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]), POSES);
  assert.ok(onDisk.length < 6000, `${onDisk.length} bytes`);
  const inl = mattieInline(sheet, "m-wave", "x");
  assert.match(inl, /^<svg class="x" viewBox="0 0 64 64" aria-hidden="true" focusable="false">/);
  assert.match(inl, /class="[^"]*m-arm-r/); // the arm the hero waves
});

test("the fonts are the cut-down files, small enough for a phone page, and the motion stays transform, opacity and clip-path", () => {
  let total = 0;
  for (const f of Object.keys(FONTS)) { const n = fs.statSync(`site/city-assets/fonts/${f}`).size; total += n; assert.ok(n < 60000, `${f}: ${n}`); }
  assert.ok(total < 110000, `fonts ${total} bytes`);
  const css = fs.readFileSync("site/city-assets/motion.css", "utf8");
  for (const m of css.matchAll(/transition:\s*([^;]+);/g)) for (const part of m[1].split(/,(?![^(]*\))/)) assert.match(part.trim(), /^(opacity|transform|clip-path|color|text-decoration-color|background-color|height|content-visibility|none)\b/, part);
  assert.match(css, /prefers-reduced-motion: reduce/);
  const js = fs.readFileSync("site/city-assets/reveal.js", "utf8");
  assert.match(js, /prefers-reduced-motion: reduce/); assert.ok(js.length < 1500);
});

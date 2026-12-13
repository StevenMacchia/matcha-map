// The search box's placeholder on a phone (site/app.js; design wave 3, finding 26): "Brand, drink, city" was cut to
// "Brand, drink," in the 140 px field. Two words fit.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("phone placeholder is short enough for the field", () => {
  const m = /inp\.placeholder = wide\.matches \? "([^"]+)" : "([^"]+)";/.exec(APP);
  assert.ok(m, "the placeholder line is where the test expects it");
  assert.equal(m[2], "Brand or city");
  assert.ok(m[2].length <= 14);
});

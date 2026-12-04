// `npm run pages` and the daily run's page step (ingest/daily.js PAGES_SCRIPT) build site/ with the same generators in the same order.
// `npm run pages` used to run only the first three, so it left site/sitemap.xml without the world, weekend, event and feed rows and
// deleted every brand's extra.js until the next daily run (2026-12-05: the world-page sitemap tests failed right after it).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("npm run pages runs the daily page step's generators, in its order", () => {
  const daily = fs.readFileSync("ingest/daily.js", "utf8");
  const block = /const PAGES_SCRIPT = `([\s\S]*?)`;/.exec(daily);
  assert.ok(block, "ingest/daily.js PAGES_SCRIPT");
  const steps = [...block[1].matchAll(/\["(tools\/[\w-]+\.js)", "\w+"\]/g)].map((m) => m[1]);
  assert.ok(steps.length >= 9, `${steps.length} generators in the daily page step`);
  const script = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts.pages;
  assert.deepEqual(script.split("&&").map((s) => s.trim().replace(/^node /, "")), steps);
});

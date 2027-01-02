// Cloudflare Pages refuses a site over its file limit; tools/file-room.js counts what a publish uploads and warns early.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { countFiles, fileRoom, roomText, FILE_LIMIT, WARN_ROOM } from "../tools/file-room.js";

test("file room: counts what wrangler uploads, not its control files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mm-room-")), w = (p) => { const f = path.join(root, "site", p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "x"); };
  ["index.html", "img/a.webp", "brand/_headers/index.html", "_headers", "_redirects", "functions/api.js", "img/.DS_Store", "x/node_modules/y.js"].forEach(w);
  assert.equal(countFiles(path.join(root, "site")), 3);
  const r = fileRoom(root);
  assert.deepEqual([r.now, r.low, r.over], [3, false, false]);
  fs.rmSync(root, { recursive: true, force: true });
});

test("file room: the line says what is left and for how long, and says so when the site is over", () => {
  assert.equal(roomText({ now: 17000, then: 16300 }), "17,000 of 20,000 allowed, 3,000 left, about 30 days at the last 7 days' pace of 100 a day");
  assert.equal(roomText({ now: 17000, then: 19000 }), "17,000 of 20,000 allowed, 3,000 left");
  assert.equal(roomText({ now: 20001, then: 19000 }), "20,001 of 20,000 allowed, 1 over: the publish will be refused");
});

test("file room: the daily run warns with room to spare, in the report and as a failed step that blocks nothing", () => {
  assert.ok(WARN_ROOM >= 1000 && WARN_ROOM < FILE_LIMIT);
  const src = fs.readFileSync(new URL("../ingest/daily.js", import.meta.url), "utf8");
  assert.match(src, /room\.low[^\n]*rec\("file-room", "FAILED"/);
  assert.match(src, /const build = [^\n]*\bfiles,/, "build() hands the line to the report");
  assert.match(JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts.deploy, /^node tools\/file-room\.js && /);
});

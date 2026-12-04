// Chain cafés (Steven, 2026-12-01: "I like the view that shows cafés with matcha, but they CAN'T be chain cafés"; then
// 2026-12-04: "show chains on the map after the initial mascot helper asking the user what they want to see"):
// tools/mark-chains.js sets chain on every shop row and the slim site file carries it for the chain rows. The city pages
// leave them out; the map draws them with the cafés layer, behind a Chains switch (test/quiet-map.test.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { norm, chainRules, isChain, markChains, CHAIN_MIN } from "../tools/mark-chains.js";
import { slimRow } from "../ingest/lib/site-shops.js";

test("chains: names normalise the way the header says", () => {
  assert.equal(norm("Peet's Coffee - Union Square"), "peets coffee");
  assert.equal(norm("Peet’s Coffee (Target)"), "peets coffee");
  assert.equal(norm("Dunkin'"), "dunkin");
  assert.equal(norm("The Coffee Bean & Tea Leaf"), "coffee bean tea leaf");
  assert.equal(norm("Beyond Juicery + Eatery"), "beyond juicery eatery");
  assert.equal(norm("Café Ólé #12"), "cafe ole");
  assert.equal(norm("Kyuramen x Tbaar, Downtown"), "kyuramen x tbaar");
  assert.equal(norm("  抹茶  "), "抹茶", "a name in another script keeps itself");
});

test("chains: the count rule (8 or more rows in data/shops.json) and the hand list (equal, or the start of the name)", () => {
  const merged = [];
  for (let i = 0; i < CHAIN_MIN; i++) merged.push({ name: "Rush Bowls" + (i % 2 ? " - Store " + i : "") });
  for (let i = 0; i < CHAIN_MIN - 1; i++) merged.push({ name: "Seven Shop" });
  for (let i = 0; i < CHAIN_MIN; i++) merged.push({ name: "Matcha" });
  const r = chainRules(merged, { chains: ["Starbucks", "Gong cha"], not_chains: ["matcha"] });
  assert.ok(isChain("Rush Bowls (Austin)", r), "8 rows: a chain");
  assert.ok(!isChain("Seven Shop", r), "7 rows: not");
  assert.ok(!isChain("Matcha", r), "not_chains never counts");
  assert.ok(isChain("Starbucks Reserve Roastery", r), "starts with a hand-list name");
  assert.ok(isChain("Gong Cha", r));
  assert.ok(!isChain("Gong Chalet", r), "a word boundary, not any prefix");
  assert.ok(!isChain("Local Starbucks Fan Club", r), "only the start of the name");
});

test("chains: the script marks every row in every shop file, rebuilds the site file, and a second run changes nothing", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mm-chains-"));
  fs.mkdirSync(path.join(root, "data"));
  const row = (id, name, tier) => ({ id, name, lat: 35.7, lng: -78.6, city: "Raleigh", state: "NC", tier, verified: true });
  const shops = [row("a", "Starbucks", "serves"), row("b", "Local Leaf", "serves"), row("c", "Matcha House", "shop")];
  for (let i = 0; i < 8; i++) shops.push(row("p" + i, "Paris Baguette", "serves"));
  fs.writeFileSync(path.join(root, "data/shops.json"), JSON.stringify({ generated: "x", shops }, null, 1) + "\n");
  fs.writeFileSync(path.join(root, "data/shops-batch.json"), JSON.stringify({ group: "g", shops: [{ name: "Paris Baguette - Cary" }, { name: "Corner Tea", chain: true }] }, null, 2).replace(/\n/g, "\r\n") + "\r\n");
  fs.writeFileSync(path.join(root, "data/shops-extra.json"), JSON.stringify({ shops: { a: { menu: 1 } } }));
  fs.writeFileSync(path.join(root, "data/chains.json"), JSON.stringify({ chains: ["Starbucks"], not_chains: [] }));
  const first = markChains({ root });
  const doc = JSON.parse(fs.readFileSync(path.join(root, "data/shops.json"), "utf8"));
  assert.deepEqual(doc.shops.slice(0, 3).map((s) => s.chain), [true, false, false]);
  assert.ok(doc.shops.slice(3).every((s) => s.chain === true), "8 Paris Baguette rows");
  const batchRaw = fs.readFileSync(path.join(root, "data/shops-batch.json"), "utf8");
  assert.ok(batchRaw.includes("\r\n  \"group\""), "the batch file keeps its indent and line endings");
  assert.deepEqual(JSON.parse(batchRaw).shops.map((s) => s.chain), [true, false], "a batch row by name, and a stale true put back");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "data/shops-extra.json"), "utf8")), { shops: { a: { menu: 1 } } }, "the extras map is not a shop file");
  assert.ok(first.rebuilt, "the site files are rebuilt");
  const slim = JSON.parse(fs.readFileSync(path.join(root, "site/data/shops.json"), "utf8")).shops;
  assert.deepEqual(slim.filter((s) => s.chain).map((s) => s.id).sort(), ["a", "p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]);
  assert.ok(slim.filter((s) => !s.chain).every((s) => !("chain" in s)), "the slim row carries chain only when true");
  const before = fs.readFileSync(path.join(root, "data/shops.json"), "utf8");
  const again = markChains({ root });
  assert.equal(again.files.reduce((n, f) => n + f.changed, 0), 0, "idempotent");
  assert.equal(again.rebuilt, null, "nothing to rebuild");
  assert.equal(fs.readFileSync(path.join(root, "data/shops.json"), "utf8"), before);
  fs.rmSync(root, { recursive: true, force: true });
});

test("chains: the committed data is marked, and the slim file agrees", () => {
  const merged = JSON.parse(fs.readFileSync("data/shops.json", "utf8")).shops;
  assert.ok(merged.every((s) => typeof s.chain === "boolean"), "every row in data/shops.json has chain (run node tools/mark-chains.js)");
  for (const f of fs.readdirSync("data").filter((f) => /^shops-.+\.json$/.test(f))) {
    const d = JSON.parse(fs.readFileSync(path.join("data", f), "utf8"));
    if (Array.isArray(d.shops)) assert.ok(d.shops.every((s) => typeof s.chain === "boolean"), f);
  }
  const r = chainRules(merged, JSON.parse(fs.readFileSync("data/chains.json", "utf8")));
  assert.ok(merged.every((s) => s.chain === isChain(s.name, r)), "the flags match the rules (run node tools/mark-chains.js)");
  for (const n of ["Starbucks", "Peet's Coffee", "Paris Baguette"]) assert.ok(isChain(n, r), n);
  const want = new Set(merged.filter((s) => s.chain).map((s) => s.id));
  const slim = JSON.parse(fs.readFileSync("site/data/shops.json", "utf8")).shops;
  assert.ok(slim.every((s) => (s.chain === true) === want.has(s.id)), "site/data/shops.json carries the same chain rows");
  assert.deepEqual(Object.keys(slimRow({ id: "x", name: "X", lat: 1, lng: 2, tier: "serves", chain: false })), ["id", "name", "lat", "lng", "tier"]);
  assert.equal(slimRow({ id: "x", name: "X", lat: 1, lng: 2, tier: "serves", chain: true }).chain, true);
});

test("chains: the map draws chain cafés with the cafés layer unless the Chains switch is off, and a link still opens one", () => {
  const APP = fs.readFileSync("site/app.js", "utf8").replace(/\r\n/g, "\n");
  assert.match(APP, /var it = \{ kind: "s", key: "s:" \+ s\.id, ll: \[s\.lat, s\.lng\], data: s, name: s\.name, serves: s\.tier === "serves", chain: s\.chain === true && s\.tier === "serves" \};\n      items\[it\.key\] = it;\n      state\.shops\.push\(it\);/, "a chain café is a café on the map");
  assert.match(APP, /return it\.chain \? servesOn && show\.ch : it\.serves \? servesOn : shopsOn;/, "drawn with the cafés layer, hidden by the Chains switch");
  assert.match(APP, /function widenShop\(it\) \{\n    if \(\(it\.chain && !show\.ch\) \|\| visibleShops\(\)\.indexOf\(it\) >= 0\) return;/, "with Chains off a chain café opens alone, its layer untouched");
  const D = fs.readFileSync("ingest/daily.js", "utf8").replace(/\r\n/g, "\n");
  assert.match(D, /chains: \["tools\/mark-chains\.js", "--merged", "--quiet"\]/);
  const DOC = fs.readFileSync("docs/DAILY-RUN.md", "utf8");
  assert.match(DOC, /`chains`: `node tools\/mark-chains\.js --merged --quiet`/);
});

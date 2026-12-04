// The map's brand files (2026-12-04, home page byte budget): site/data/brands-map.json is what the home page loads (a pin's
// picture, followers, kind and short bio; every other brand's handle and name), and site/data/brands/<n>.json hold the full
// records a card waits for when it opens. Both are cut from site/data/brands.json by tools/slim-brands.js.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { slimBrands, brandShard, pinHandles, SHARDS } from "../tools/slim-brands.js";
import { brandCardHtml, brandRowHtml, brandOrder } from "../site/cards.js";

const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const full = read("site/data/brands.json"), sources = read("site/data/sources.json");
const pins = pinHandles(sources), low = (h) => String(h).replace(/^@/, "").toLowerCase();
const CARD_ONLY = ["website", "recent", "picture_at", "picture_page", "home_city", "home_state", "last_dated_post_seen", "source_id", "source_only", "bio_source"];

test("the slim file carries no bios, remote pictures or card-only fields except what a pin and its list row show", () => {
  const { slim } = slimBrands(full, sources);
  assert.equal(slim.brands.length, full.brands.length, "every brand keeps a record (an event row's name, the card's merge target)");
  for (const b of slim.brands) {
    for (const k of CARD_ONLY) assert.equal(b[k], undefined, `${b.handle} keeps ${k}`);
    if (!pins.has(low(b.handle))) {
      assert.deepEqual(Object.keys(b).filter((k) => k !== "handle" && k !== "name"), [], `${b.handle} is not a pin: handle and name only`);
      continue;
    }
    // a pin's own list row shows the followers word over 500, else the bio's first line (cards.js brandRowHtml)
    if (typeof b.followers === "number" && b.followers > 500) assert.equal(b.bio, undefined, `${b.handle} keeps a bio its row never shows`);
  }
  const remote = slim.brands.filter((b) => /^https?:/i.test(b.picture || ""));
  assert.ok(remote.every((b) => pins.has(low(b.handle))), "remote picture addresses only for the brands drawn as pins");
  assert.ok(remote.length < full.brands.filter((b) => b.picture).length / 5, "most remote picture addresses stay out of the map's file");
  const br = (s) => zlib.brotliCompressSync(Buffer.from(JSON.stringify(s)), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }).length;
  assert.ok(br(slim) < br(full) / 4, `brands-map.json is a fraction of brands.json on the wire (${br(slim)} vs ${br(full)} bytes)`);
});

test("a brand card gets its bio, website and latest posts when it opens: its shard holds the full record", () => {
  const { slim, shards } = slimBrands(full, sources);
  assert.equal(shards.length, SHARDS);
  const bySlim = new Map(slim.brands.map((b) => [low(b.handle), b]));
  for (const b of full.brands) {
    const k = low(b.handle);
    assert.deepEqual(shards[brandShard(b.handle)].brands[k], b, `${b.handle} is whole in data/brands/${brandShard(b.handle)}.json`);
    const merged = Object.assign({ ...bySlim.get(k) }, shards[brandShard(b.handle)].brands[k]);
    for (const f of Object.keys(b)) assert.deepEqual(merged[f], b[f], `${b.handle}.${f} after the merge`);
  }
  // the card itself: a well followed brand with a bio and a website shows none of them from the slim record, all of them after the merge
  // (no brand carries latest posts in today's data; the posts are checked when one does)
  const rich = full.brands.find((b) => b.bio && b.website && b.followers > 500 && /^https:/.test(b.picture || ""));
  assert.ok(rich, "a brand with a bio and a website");
  const src = { id: "x", brand: rich.name, instagram: rich.handle, kind: rich.kind };
  const slimRec = { ...bySlim.get(low(rich.handle)) }, doc = { brands: [slimRec] };
  const before = brandCardHtml(src, [], { now: new Date(), brands: doc });
  assert.doesNotMatch(before, /mm-bio|mm-webpill|mm-rpost/);
  Object.assign(slimRec, shards[brandShard(rich.handle)].brands[low(rich.handle)]);
  const after = brandCardHtml(src, [], { now: new Date(), brands: { brands: [slimRec] } });
  assert.match(after, /class="mm-bio mm-bio1"/);
  assert.match(after, /class="mm-webpill"/);
  if ((rich.recent || []).some((r) => r.permalink && r.image_url)) assert.match(after, /class="mm-rpost"/);
});

test("a pin brand's list row and the brand order read the same from the slim file as from brands.json", () => {
  const { slim } = slimBrands(full, sources);
  const list = (Array.isArray(sources) ? sources : sources.sources).filter((s) => s.instagram);
  const items = list.map((s) => ({ key: "b:" + s.id, data: s }));
  for (const s of list) assert.equal(brandRowHtml(s, { brands: slim }), brandRowHtml(s, { brands: full }), s.id);
  assert.deepEqual(brandOrder(items, { brands: slim }).map((i) => i.key), brandOrder(items, { brands: full }).map((i) => i.key));
});

test("site/app.js picks the same shard file as the generator for every handle", () => {
  const app = fs.readFileSync("site/app.js", "utf8");
  const src = /function brandShard\(h\) \{[^\n]*\}/.exec(app);
  assert.ok(src, "app.js brandShard");
  assert.match(app, /BRAND_SHARDS = 32\b/);
  const appShard = new Function("BRAND_SHARDS", src[0] + "; return brandShard;")(SHARDS);
  for (const b of full.brands) assert.equal(appShard(low(b.handle)), brandShard(b.handle), b.handle);
});

test("site/app.js and cards-app.js load the slim file, and a card waits for its brand's shard", () => {
  const app = fs.readFileSync("site/app.js", "utf8"), ca = fs.readFileSync("site/cards-app.js", "utf8");
  assert.doesNotMatch(app, /data\/brands\.json"/, "app.js never loads the whole brands.json");
  assert.doesNotMatch(ca, /data\/brands\.json"/, "cards-app.js never loads the whole brands.json");
  assert.match(app, /getData\("data\/brands-map\.json"\)/);
  assert.match(ca, /get\("data\/brands-map\.json"\)/);
  assert.match(app, /getData\("data\/brands\/" \+ n \+ "\.json"\)/);
  assert.match(app, /var bw = brandWait\(cardHandle\(it\)\);[^\n]*\n\s*if \(bw\) \{ bw\.then\(function \(\) \{ showCard\(key, focusIt\); labelSoon\(\); \}\); return; \}/);
  assert.match(app, /brandWait\(cardHandle\(it\)\); \/\/ the brand's full record starts now/, "flyTo starts the brand's file before the move");
  assert.match(app, /loadArt\.p = getData\("art\/index\.json"\)/, "the art index is one download, shared with cards-app.js");
});

test("the committed brands-map.json and data/brands/<n>.json are current with brands.json", () => {
  const { slim, shards } = slimBrands(full, sources);
  assert.deepEqual(read("site/data/brands-map.json"), JSON.parse(JSON.stringify(slim)), "run npm run slim-brands");
  shards.forEach((s, i) => assert.deepEqual(read(`site/data/brands/${i}.json`), JSON.parse(JSON.stringify(s)), `data/brands/${i}.json: run npm run slim-brands`));
  assert.deepEqual(fs.readdirSync("site/data/brands").sort(), shards.map((_, i) => i + ".json").sort(), "no stray files");
});

// npm run indexnow (tools/indexnow.js): only sitemap pages that may be indexed, only the new and moved ones, at most 10,000 per call,
// the key file served at the root, and what was accepted remembered so the next run sends only what moved.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, eligible, pick, payloads, readKey, PER_CALL, ENDPOINT } from "../tools/indexnow.js";
import { SITE_URL, SITE_HOST } from "../tools/site-url.js";

const KEY = "0123456789abcdef0123456789abcdef";
function tree(rows, pages) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "indexnow-"));
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.mkdirSync(path.join(root, "site"), { recursive: true });
  fs.writeFileSync(path.join(root, "data", "indexnow-key.txt"), KEY + "\n");
  fs.writeFileSync(path.join(root, "site", `${KEY}.txt`), KEY);
  for (const [p, html] of Object.entries(pages)) { const f = path.join(root, "site", p, "index.html"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); }
  fs.writeFileSync(path.join(root, "site", "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map(([loc, lm]) => `<url><loc>${loc}</loc><lastmod>${lm}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  return root;
}
const OK = "<html><head><title>x</title></head><body>page</body></html>";
const NOINDEX = '<html><head><meta name="robots" content="noindex,follow"></head><body>thin</body></html>';
const fakeFetch = (status, calls) => async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { status, text: async () => "" }; };

test("only pages in the sitemap, on our host, with a file that is not noindex; never a feed", () => {
  const root = tree([[SITE_URL + "/", "2026-12-01"], [SITE_URL + "/city/nc/raleigh/", "2026-12-05"], [SITE_URL + "/brand/thin/", "2026-12-05"], [SITE_URL + "/feeds/all.ics", "2026-12-05"], ["https://example.com/city/x/", "2026-12-05"], [SITE_URL + "/e/gone123456/", "2026-12-05"]],
    { "": OK, "city/nc/raleigh": OK, "brand/thin": NOINDEX, "city/nc/apex": OK });
  const rows = [[SITE_URL + "/", "2026-12-01"], [SITE_URL + "/city/nc/raleigh/", "2026-12-05"], [SITE_URL + "/brand/thin/", "2026-12-05"], [SITE_URL + "/feeds/all.ics", "2026-12-05"], ["https://example.com/city/x/", "2026-12-05"], [SITE_URL + "/e/gone123456/", "2026-12-05"]].map(([loc, lastmod]) => ({ loc, lastmod }));
  assert.deepEqual(eligible(path.join(root, "site"), rows).map((p) => p.path), ["/", "/city/nc/raleigh/"]);
});

test("new and moved pages only, newest first; calls of at most 10,000 URLs carrying host, key and keyLocation", () => {
  const pages = [{ path: "/a/", lastmod: "2026-12-01" }, { path: "/b/", lastmod: "2026-12-05" }, { path: "/c/", lastmod: "2026-12-03" }];
  assert.deepEqual(pick(pages, new Map([["/a/", "2026-12-01"], ["/b/", "2026-12-04"]])).map((p) => p.path), ["/b/", "/c/"]);
  assert.deepEqual(pick(pages, null).map((p) => p.path), ["/b/", "/c/", "/a/"]);
  const urls = Array.from({ length: PER_CALL + 5 }, (_, i) => `${SITE_URL}/e/${i}/`);
  const calls = payloads(urls, KEY);
  assert.deepEqual(calls.map((c) => c.urlList.length), [PER_CALL, 5]);
  assert.deepEqual({ ...calls[0], urlList: undefined }, { host: SITE_HOST, key: KEY, keyLocation: `${SITE_URL}/${KEY}.txt`, urlList: undefined });
});

test("the key must be served at the root with the same text", () => {
  const root = tree([], {});
  assert.equal(readKey(root), KEY);
  fs.writeFileSync(path.join(root, "site", `${KEY}.txt`), "something else");
  assert.throws(() => readKey(root), /does not hold the key/);
});

test("a dry run sends nothing and writes nothing; an accepted call is remembered, and the next run sends only what moved", async () => {
  const root = tree([[SITE_URL + "/city/nc/raleigh/", "2026-12-05"], [SITE_URL + "/city/nc/cary/", "2026-12-04"]], { "city/nc/raleigh": OK, "city/nc/cary": OK });
  const calls = [], log = () => {};
  const dry = await run({ root, dry: true, fetchImpl: fakeFetch(200, calls), log });
  assert.equal(dry.chosen, 2);
  assert.equal(calls.length, 0);
  assert.ok(!fs.existsSync(path.join(root, ".cache", "indexnow-state.json")));
  await run({ root, fetchImpl: fakeFetch(202, calls), log, today: "2026-12-05" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ENDPOINT);
  assert.deepEqual(calls[0].body.urlList, [`${SITE_URL}/city/nc/raleigh/`, `${SITE_URL}/city/nc/cary/`]);
  const again = await run({ root, fetchImpl: fakeFetch(200, calls), log });
  assert.equal(again.chosen, 0);
  assert.equal(calls.length, 1, "nothing moved, nothing sent");
  fs.writeFileSync(path.join(root, "site", "sitemap.xml"), fs.readFileSync(path.join(root, "site", "sitemap.xml"), "utf8").replace("2026-12-04", "2026-12-06"));
  await run({ root, fetchImpl: fakeFetch(200, calls), log });
  assert.deepEqual(calls[1].body.urlList, [`${SITE_URL}/city/nc/cary/`]);
});

test("a refused call is not remembered, so the next run sends it again", async () => {
  const root = tree([[SITE_URL + "/city/nc/raleigh/", "2026-12-05"]], { "city/nc/raleigh": OK });
  const calls = [], log = () => {};
  const r = await run({ root, fetchImpl: fakeFetch(403, calls), log });
  assert.equal(r.ok, false);
  const again = await run({ root, fetchImpl: fakeFetch(200, calls), log });
  assert.equal(again.chosen, 1);
});

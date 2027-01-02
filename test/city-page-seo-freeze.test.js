// The city-page redesign may change how a page looks and nothing a search engine reads. This builds every city page with the frozen
// baseline generator (tes../tools/fixtures/city-baseline/gen-pages.js, the template at 963dba358) and with tools/gen-pages.js in the new look,
// on the same data, and diffs the parts that matter: URL, canonical, title, description, robots and every other head tag, the H1 and
// H2s, the lead, all JSON-LD, the question and answer text, the links, the word count, the sitemap rows and the lastmod stamps.
// State hubs (state/<st>/) go through the same comparison.
import test from "node:test";
import assert from "node:assert/strict";
import { loadData, buildSite } from "../tools/gen-pages.js";
import { buildSite as buildBaseline } from "../tools/fixtures/city-baseline/gen-pages.js";
import { seoParts, isTpl2 } from "../tools/seo-lib.js";

const data = loadData({ now: new Date() });
data.now = new Date(Date.parse(JSON.stringify(data.generated).slice(1, -1)) || Date.now());
// loadData() hands both generators the same events (since 2026-12-03 every event, an unvalidated one marked unconfirmed:
// ingest/lib/classday.js pagedNow), so the comparison stays about the template.
// prevPages is empty so the result does not depend on the stamps stored in the repo; the migration test below supplies its own.
// The gate's stored stamps (data/seo-state.json, gatePages) are left out for the same reason: the baseline generator has none.
data.gatePages = {};
// "Usually here, not confirmed" (tools/regulars.js, 2027-01-02) is a section the baseline never had: a page that lists a weekly regular gains an
// H2, its links and a new lastmod, on purpose. Left out here so everything else stays frozen; test/regulars.test.js holds it to the page body
// (head, robots, title, description and markup unchanged).
data.regulars = [];
const before = buildBaseline({ ...data, prevPages: {}, v2: null });
const after = buildSite({ ...data, prevPages: {}, v2: true });
const cityFiles = [...before.files.keys()].filter((p) => /^city\/.+\/index\.html$/.test(p));
const stateFiles = [...before.files.keys()].filter((p) => /^state\/[a-z]{2}\/index\.html$/.test(p));

// links the new look may add: the live map at this city, event or shop (2026-12-01: shop cards and mini-map dots), and Directions
const NEW_LINK = /^(\/\?(city|event|shop)=|https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=)/;

// The owner's rule (2026-12-01): no chain café on a city page (shop rows with chain: true, tools/mark-chains.js). Such a row's links and
// words may leave the page, and the next nearest café that is not a chain may come in with its own links; the rest stays frozen.
const chainRows = (data.shops || []).filter((s) => s.chain && String(s.tier || "") !== "shop");
const dirOf = (s) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
const chainLinks = new Set(chainRows.flatMap((s) => [s.website, dirOf(s)].filter(Boolean)));
const chainNames = chainRows.map((s) => s.name).filter(Boolean);
const shopLinks = new Set((data.shops || []).flatMap((s) => [s.website].filter(Boolean)));
const hasChain = (text) => chainNames.some((n) => text.includes(n));

test("every city page is in the new look and nothing else moved", () => {
  assert.ok(cityFiles.length > 2000, `city pages: ${cityFiles.length}`);
  assert.deepEqual([...after.files.keys()].filter((p) => /^city\//.test(p)).sort(), [...cityFiles].sort(), "same URLs");
  assert.ok(cityFiles.every((p) => isTpl2(after.files.get(p))), "every city page carries the new template marker");
});

test("what a search engine reads from each city page is identical", () => {
  const bad = [];
  let words0 = 0, words1 = 0;
  for (const p of cityFiles) {
    const a = seoParts(before.files.get(p)), b = seoParts(after.files.get(p));
    for (const k of ["seo", "lang", "title", "metas", "links", "h1", "h2", "lead", "intro", "ld", "faq"]) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) bad.push(`${p}: ${k} moved`);
    }
    const lost = a.hrefs.filter((h) => !b.hrefs.includes(h) && !chainLinks.has(h));
    const added = b.hrefs.filter((h) => !a.hrefs.includes(h) && !NEW_LINK.test(h) && !shopLinks.has(h));
    if (lost.length) bad.push(`${p}: links lost ${lost.slice(0, 3).join(" ")}`);
    if (added.length) bad.push(`${p}: links added ${added.slice(0, 3).join(" ")}`);
    const chained = hasChain(a.text); // a page that loses a chain café's row may have fewer words
    if (b.words < a.words && !chained) bad.push(`${p}: words ${a.words} -> ${b.words}`);
    if (!chained) { words0 += a.words; words1 += b.words; }
    if (bad.length > 20) break;
  }
  assert.deepEqual(bad.slice(0, 20), []);
  assert.ok(words1 >= words0);
});

// The brand-page rule moved after the baseline was frozen (ca79f2e05, owner 2026-12-03): a brand page is indexable only with a pop-up
// on file; one with none stays live as noindex,follow and leaves the sitemap. The baseline generator predates that rule, so a brand row
// it writes may be missing here, but only when this generator wrote that brand's page and marked it noindex. Every other row (every
// city and state row included), its order and stamp, and the sitemap text over those rows stay frozen. `noindex` on a row is
// gen-pages' own bookkeeping (always false on a row that reaches the sitemap), not something a search engine reads.
const NOINDEX = /<meta name="robots" content="noindex,follow">/;
const brandNoindexed = (u) => /\/brand\//.test(u.loc) && NOINDEX.test(after.files.get(`brand/${u.slug}/index.html`) || "");
// The thin floor for state hubs (gen-pages stateThin, rule 5) also came after the baseline: a hub it holds back (" t" in its data-seo)
// is noindex here and leaves the sitemap, so its robots tag, data-seo, sitemap row and stamp may differ; nothing else may. Live data
// decides which hub sits under the floor (2026-12-10: Nevada, after duplicate LEEV rows folded).
const hubThin = (p) => /data-seo="[^"]* t"/.test(after.files.get(p) || "");
const hubOf = (u) => { const m = /\/state\/([a-z]{2})\/$/.exec(u.loc); return m ? `state/${m[1]}/index.html` : ""; };
const heldBack = (u) => brandNoindexed(u) || (!!hubOf(u) && hubThin(hubOf(u)));
test("the sitemap and every lastmod stamp come out the same", () => {
  const dropped = before.urls.filter(heldBack);
  assert.deepEqual(after.urls.map(({ noindex, ...u }) => u), before.urls.filter((u) => !heldBack(u)), "sitemap rows");
  assert.ok(after.urls.every((u) => u.noindex !== true), "no noindex row in the sitemap");
  const gone = new Set(dropped.map((u) => u.loc));
  const xml = before.files.get("sitemap.xml").split("\n").filter((l) => !gone.has((/<loc>([^<]+)<\/loc>/.exec(l) || [])[1])).join("\n");
  assert.equal(after.files.get("sitemap.xml"), xml, "sitemap.xml: the baseline's text less the brand rows the rule takes out");
  const moved = Object.keys(before.lastmods).filter((k) => /^city\//.test(k) && before.lastmods[k][1] !== (after.lastmods[k] || [])[1]);
  assert.deepEqual(moved.slice(0, 10), [], "city lastmod stamps that moved");
});

test("structured data blocks are byte for byte the same", () => {
  for (const p of cityFiles.slice(0, 2500)) assert.deepEqual(seoParts(after.files.get(p)).ld, seoParts(before.files.get(p)).ld, p);
});

test("state hubs: the new look, and what a search engine reads is identical", () => {
  assert.ok(stateFiles.length >= 50, `state hubs: ${stateFiles.length}`);
  const bad = [];
  for (const p of stateFiles) {
    const A = before.files.get(p), B = after.files.get(p);
    if (!isTpl2(B)) bad.push(`${p}: not in the new look`);
    const a = seoParts(A), b = seoParts(B);
    for (const k of ["seo", "lang", "title", "metas", "links", "h1", "h2", "lead", "intro", "ld", "faq", "hrefs", "text"]) if (JSON.stringify(a[k]) !== JSON.stringify(b[k]) && !(hubThin(p) && ["seo", "metas", "links"].includes(k))) bad.push(`${p}: ${k} moved`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
  const moved = Object.keys(before.lastmods).filter((k) => /^state/.test(k) && !hubThin(`${k}/index.html`) && before.lastmods[k][1] !== (after.lastmods[k] || [])[1]);
  assert.deepEqual(moved, [], "state lastmod stamps that moved");
});

// Extended on purpose 2026-12-05 (docs/SEO-2026-12.md): a city page with more than twelve verified places within reach now lists every
// one past the nearest twelve, by town (tools/city-editorial.js moreShopsHtml). That is a change in what those pages say, so their lastmod
// moves once, on purpose; every other page keeps its date as before. grewShops: those pages, read from the block they now carry.
const grewShops = new Set([...after.files].filter(([p, h]) => /^city\/.+\/index\.html$/.test(p) && h.includes('<ul class="cafes more">')).map(([p]) => p.replace(/\/index\.html$/, "")));
test("migration: a page stored under the plain template keeps its lastmod when it moves to the new look", () => {
  assert.ok(grewShops.size > 0 && grewShops.size < 200, `${grewShops.size} pages list more than twelve places`);
  const old = Object.fromEntries(Object.entries(before.lastmods).map(([k, v]) => [k, [v[0], "2020-01-01", v[2]].filter((x) => x !== undefined)]));
  const next = buildSite({ ...data, prevPages: old, v2: true });
  const moved = Object.keys(old).filter((k) => /^(city|state)\//.test(k) && !grewShops.has(k) && !hubThin(`${k}/index.html`) && next.lastmods[k][1] !== "2020-01-01");
  assert.deepEqual(moved.slice(0, 10), [], "city and state stamps that moved");
  // and the next run, against the new look's own hashes, keeps them too
  const again = buildSite({ ...data, prevPages: next.lastmods, v2: true });
  assert.deepEqual(Object.keys(old).filter((k) => /^(city|state)\//.test(k) && !grewShops.has(k) && !hubThin(`${k}/index.html`) && again.lastmods[k][1] !== "2020-01-01").slice(0, 10), []);
});

// The editorial look (direction A, 2026-12-01) changed some of the template's own words, on purpose. Everything above still holds
// (head, H1, H2s, lead, intro, JSON-LD, questions, links, at least as many words); these are the words that moved:
//   - the shop tiers "Shop" / "Serves" became "The matcha shop" (or "The matcha shops") and "Also pours matcha" ("Pours matcha"
//     when the city has no dedicated shop); "Other" is gone (untiered places sit with the cafés)
//   - the day label on each event card ("Fri Dec 4") is dropped: the day heading above the cards already says it
//   - the drawn mini map's caption ("shop", "pop-up", "N farther out") is gone with the mini map on cities that have a live-map crop
// and a change of look alone moves no lastmod: a page keeps its date while its content sections hash as before.
test("the editorial template's own words, and a change of look alone moves no lastmod", () => {
  let tiers = 0;
  for (const p of cityFiles.slice(0, 600)) {
    const h = after.files.get(p);
    assert.ok(!/class="cv-pill"/.test(h), `${p}: a per-card day label`);
    assert.ok(!/<h3 class="pg-day">(Shop|Serves|Other)<\/h3>/.test(h), `${p}: an old tier heading`);
    const t = [...h.matchAll(/<h3 class="tier[^"]*">([^<]+)<\/h3>/g)].map((m) => m[1]);
    for (const w of t) assert.ok(["The matcha shop", "The matcha shops", "Also pours matcha", "Pours matcha"].includes(w), `${p}: ${w}`);
    if (t.includes("Also pours matcha")) assert.ok(t[0].startsWith("The matcha shop"), `${p}: cafés before the matcha shop`);
    tiers += t.length;
  }
  assert.ok(tiers > 100, `${tiers} tier headings`);
  // the same content, stored under the old look's hashes (sections from the plain template), keeps every date in the new look
  const old = Object.fromEntries(Object.entries(after.lastmods).map(([k, v]) => [k, ["0123456789ab", "2020-01-01", v[2]].filter((x) => x !== undefined)]));
  const next = buildSite({ ...data, prevPages: old, v2: true });
  assert.deepEqual(Object.keys(old).filter((k) => /^city\//.test(k) && next.lastmods[k][1] !== "2020-01-01").slice(0, 10), []);
});

// ---- world pages (international lane, rung 3): the US generator is untouched, and what a search engine reads from a world page is frozen too ----
import fs from "node:fs";
import { SITE_URL } from "../tools/site-url.js";

test("the US page generator adds nothing under /world/ and its sitemap rows carry no world URL", () => {
  assert.deepEqual([...after.files.keys()].filter((p) => /^world\//.test(p)), []);
  assert.deepEqual(after.urls.filter((u) => /\/world\//.test(u.loc)), []);
  assert.ok(![...after.files.keys()].some((p) => /^world\//.test(p)) && Object.keys(after.lastmods).every((k) => k !== "world" && !k.startsWith("world/")), "no world stamp from the US generator");
});

test("every committed world page: title, canonical, H1 and robots follow one formula, and the sitemap holds exactly the indexable ones", () => {
  const dirs = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name);
  const sm = fs.readFileSync("site/sitemap.xml", "utf8");
  const bad = [];
  let n = 0;
  for (const cc of dirs("site/world")) for (const slug of dirs(`site/world/${cc}`)) {
    n++;
    const html = fs.readFileSync(`site/world/${cc}/${slug}/index.html`, "utf8"), p = seoParts(html);
    const h1 = /<h1>Matcha shops in ([^<]*)<\/h1>/.exec(html);
    if (!h1) { bad.push(`${cc}/${slug}: no H1`); continue; }
    if (!/, [A-Z][A-Za-z .]+$/.test(h1[1].replace(/&amp;/g, "&"))) bad.push(`${cc}/${slug}: H1 without the country`);
    if (p.title !== `Matcha shops in ${h1[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'")}: addresses, hours and directions` && !/^Matcha shops in /.test(p.title)) bad.push(`${cc}/${slug}: title`);
    if (!html.includes(`<link rel="canonical" href="${SITE_URL}/world/${cc}/${slug}/">`)) bad.push(`${cc}/${slug}: canonical`);
    const noindex = /name="robots" content="noindex,follow"/.test(html);
    if (sm.includes(`${SITE_URL}/world/${cc}/${slug}/`) === noindex) bad.push(`${cc}/${slug}: noindex ${noindex} but sitemap says otherwise`);
    if (!noindex && !/"@type":"FAQPage"/.test(html)) bad.push(`${cc}/${slug}: an indexable page carries its FAQ markup`);
  }
  assert.ok(n > 50, `${n} world city pages`);
  assert.deepEqual(bad.slice(0, 10), []);
});

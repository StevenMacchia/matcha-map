// The editorial city page (direction A, 2026-12-01) keeps every word of each pop-up's and each shop's copy. test/city-page-seo-freeze.test.js
// freezes the head, H1, H2s, lead, intro, JSON-LD, questions and links; this one freezes the copy inside the listings: for every city page,
// built from the same data by the frozen plain template (tools/fixtures/city-baseline) and by the editorial template, each pop-up's brand,
// time, place and menu line and each shop's name, address and hours line is in the new page, word for word.
import test from "node:test";
import assert from "node:assert/strict";
import { loadData, buildSite } from "../tools/gen-pages.js";
import { buildSite as buildBaseline } from "../tools/fixtures/city-baseline/gen-pages.js";
import { textOf } from "../tools/seo-lib.js";

const data = loadData({ now: new Date() });
data.now = new Date(Date.parse(JSON.stringify(data.generated).slice(1, -1)) || Date.now());
const before = buildBaseline({ ...data, prevPages: {}, v2: null });
const after = buildSite({ ...data, prevPages: {}, v2: true });
const cityFiles = [...before.files.keys()].filter((p) => /^city\/.+\/index\.html$/.test(p));

// the copy of one listing in the plain template, as the pieces a reader sees
function pieces(html) {
  const out = [];
  for (const m of html.matchAll(/<li class="pg-ev">([\s\S]*?)<\/li>/g)) {
    const li = m[1];
    for (const re of [/<h3>([\s\S]*?)<\/h3>/, /<p class="pg-when">([\s\S]*?)<\/p>/, /<p class="pg-where">([\s\S]*?)<\/p>/, /<p class="pg-menu">([\s\S]*?)<\/p>/]) { const x = re.exec(li); if (x) out.push(textOf(x[1])); }
  }
  const shops = /<h2>Matcha cafes and shops in [^<]*<\/h2>([\s\S]*?)<\/section>/.exec(html);
  if (shops) for (const m of shops[1].matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const [name, ...rest] = m[1].split("<br>");
    const n = textOf(name.replace(/<span class="pg-dim">[\s\S]*?<\/span>/, ""));
    if (chainNames.has(n)) continue;
    out.push(n);
    for (const r of rest) out.push(textOf(r));
  }
  return out.filter(Boolean);
}
// a chain café's row may leave the page (the owner's rule, 2026-12-01; shop rows with chain: true): its copy is not required
const chainNames = new Set((data.shops || []).filter((s) => s.chain && String(s.tier || "") !== "shop").map((s) => s.name));
const norm = (s) => s.replace(/\s*·\s*/g, " · ").replace(/\s+/g, " ").trim();

test("every pop-up's and every shop's copy on a city page is word for word the same in the editorial look", () => {
  const bad = []; let n = 0;
  for (const p of cityFiles) {
    const text = norm(textOf((/<main[^>]*>([\s\S]*?)<\/main>/.exec(after.files.get(p)) || [, ""])[1]));
    for (const piece of pieces(before.files.get(p))) { n++; if (!text.includes(norm(piece))) bad.push(`${p}: "${piece}"`); }
    if (bad.length > 15) break;
  }
  assert.deepEqual(bad.slice(0, 15), []);
  assert.ok(n > 5000, `${n} pieces of copy compared`);
});

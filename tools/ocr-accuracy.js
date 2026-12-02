// OCR accuracy against pictures read by eye: node tools/ocr-accuracy.js [--truth test/fixtures/ocr/graded-2026-12-01.json] [--json out.json]
// Each picture is fetched through the project fetcher (robots.txt, one request a second a host), read in memory with ingest/lib/ocr.js at the
// settings the pipeline uses, and scored. Nothing is saved but the score.
//   menus: an item read is right when its name is a printed name (or alias), partial when it is part of one ("Coconut Oolong" for
//          "Coconut Oolong Tea"), wrong otherwise; its price is right when every value it gives is printed for that item.
//   flyers: a date read is right when the picture prints it.
import fs from "node:fs";
import { createFetcher } from "../ingest/lib/fetch.js";
import { createOcr, getImage, bestImageUrl, menuFromReading, judgeMenu, datesFromReading, MENU_PASSES, FLYER_PASSES } from "../ingest/lib/ocr.js";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const truth = JSON.parse(fs.readFileSync(opt("--truth", "test/fixtures/ocr/graded-2026-12-01.json"), "utf8"));
const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const vals = (p) => (String(p || "").match(/\d+(?:\.\d+)?/g) || []).map(Number);

export function scoreMenu(items, truthItems) {
  const T = truthItems.map(([n, p]) => ({ names: n.split("|").map(norm), prices: p, found: false }));
  const out = { read: items.length, right: 0, partial: 0, wrong: 0, priced: 0, priceRight: 0, priceWrong: 0, printed: T.length, wrongNames: [], wrongPrices: [] };
  for (const it of items) {
    const n = norm(it.name);
    let t = T.find((x) => x.names.includes(n));
    if (t) out.right++;
    else if ((t = T.find((x) => x.names.some((a) => ` ${a} `.includes(` ${n} `))))) { out.partial++; t = null; out.wrongNames.push(`${it.name} (part)`); }
    else { out.wrong++; out.wrongNames.push(it.name); }
    if (t) t.found = true;
    if (it.price) {
      out.priced++;
      const v = vals(it.price);
      if (t && v.length && v.every((x) => t.prices.some((y) => Math.abs(x - y) < 0.001))) out.priceRight++;
      else { out.priceWrong++; out.wrongPrices.push(`${it.name} ${it.price}`); }
    }
  }
  out.found = T.filter((x) => x.found).length;
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const f = createFetcher({ cacheDir: ".cache" });
  const o = await createOcr();
  const rows = [];
  for (const m of truth.menus) {
    const g = await getImage(bestImageUrl(m.url), { fetcher: f });
    if (!g.ok) { rows.push({ id: m.id, kind: "menu", fail: g.why }); continue; }
    const r = await o.read(g.bytes, { passes: MENU_PASSES, until: (x) => judgeMenu(menuFromReading(x)).ok });
    const menu = menuFromReading(r), j = judgeMenu(menu);
    rows.push({ id: m.id, kind: "menu", ms: r.ms, passes: r.passes.join("+"), shown: j.ok, review: !!j.review, why: j.why || "", ...scoreMenu(menu.items, m.items) });
  }
  for (const fl of truth.flyers) {
    const g = await getImage(bestImageUrl(fl.url), { fetcher: f });
    if (!g.ok) { rows.push({ id: fl.id, kind: "flyer", fail: g.why }); continue; }
    const ref = { y: 2026, mo: 11, d: 20 };
    const r = await o.read(g.bytes, { passes: FLYER_PASSES, until: (x) => datesFromReading(x, ref).length > 0 });
    // Month and day: the year of a year-less date is the extractor's call (from the post's date), not the reader's.
    const got = [...new Set(datesFromReading(r, ref).flatMap((d) => d.dates.map((x) => `${String(x.mo).padStart(2, "0")}-${String(x.d).padStart(2, "0")}`)))];
    rows.push({ id: fl.id, kind: "flyer", ms: r.ms, passes: r.passes.join("+"), printed: fl.dates.length, read: got.length, right: got.filter((d) => fl.dates.includes(d)).length, wrong: got.filter((d) => !fl.dates.includes(d)), got });
  }
  await o.close();
  for (const x of rows) console.log(JSON.stringify(x));
  const M = rows.filter((x) => x.kind === "menu" && !x.fail), F = rows.filter((x) => x.kind === "flyer" && !x.fail);
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  const shown = M.filter((x) => x.shown);
  console.log(`menus ${M.length}: shown ${shown.length}, held ${M.length - shown.length}`);
  console.log(`  all read:   items ${sum(M, "read")}, right ${sum(M, "right")}, partial ${sum(M, "partial")}, wrong ${sum(M, "wrong")}; prices ${sum(M, "priced")}, right ${sum(M, "priceRight")}, wrong ${sum(M, "priceWrong")}; printed ${sum(M, "printed")}, found ${sum(M, "found")}`);
  console.log(`  shown only: items ${sum(shown, "read")}, right ${sum(shown, "right")}, partial ${sum(shown, "partial")}, wrong ${sum(shown, "wrong")}; prices ${sum(shown, "priced")}, right ${sum(shown, "priceRight")}, wrong ${sum(shown, "priceWrong")}`);
  console.log(`flyers ${F.length}: dates printed ${sum(F, "printed")}, read ${sum(F, "read")}, right ${sum(F, "right")}, wrong ${F.reduce((s, x) => s + x.wrong.length, 0)}; ms ${Math.round(sum(F, "ms") / Math.max(1, F.length))} a flyer`);
  if (opt("--json")) fs.writeFileSync(opt("--json"), JSON.stringify(rows, null, 1));
  process.exit(0);
}

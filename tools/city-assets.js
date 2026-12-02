// node tools/city-assets.js [--fonts]
// The city pages' own assets under site/city-assets/ (direction A, Editorial, 2026-12): same origin, so the page CSP stays
// font-src 'self' / img-src 'self'.
//   mattie.svg   the two Mattie poses the page uses (m-happy for the header mark, m-wave for the hero), cut from site/characters.svg
//                so a city page does not fetch the whole 36 KB model sheet. Colours are presentation attributes, so it draws on its own.
//   fonts/       --fonts: Fraunces (upright and italic) and Instrument Sans, from the mocks' Latin files (qa/mocks/city-2026-12/assets/fonts,
//                the posting kit's fonts), cut down with fontTools (Python): every axis the page never moves is pinned and the
//                layout features it never uses are dropped. Needs `pip install fonttools brotli`; without it the committed files stay.
//                The fonts are cached for a year (site/_headers): if a rebuild changes one, give it a new file name in FONTS and city.css.
//   motion.css and reveal.js are hand-written and live in site/city-assets/ as they are (not generated here).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "site", "city-assets");
export const POSES = ["m-happy", "m-wave"];

// One <symbol> out of the model sheet, as written there.
// The sheet is read with LF whatever the checkout did (core.autocrlf), so the sprite comes out the same everywhere.
export function symbolOf(sheet, id) {
  sheet = String(sheet).replace(/\r\n/g, "\n");
  const m = new RegExp(`<symbol id="${id}"[\\s\\S]*?</symbol>`).exec(sheet);
  if (!m) throw new Error(`site/characters.svg has no symbol ${id}`);
  return m[0];
}
export function mattieSprite(sheet) {
  return `<svg xmlns="http://www.w3.org/2000/svg">\n<!-- Mattie, cut from site/characters.svg by tools/city-assets.js for the city pages. -->\n${POSES.map((id) => symbolOf(sheet, id)).join("\n")}\n</svg>\n`;
}
// The hero's Mattie inline, so site/city.css can move the waving arm (.m-arm-r): the symbol's drawing in its own <svg>.
export function mattieInline(sheet, id, cls) {
  const sym = symbolOf(sheet, id);
  const vb = (/viewBox="([^"]+)"/.exec(sym) || [, "0 0 64 64"])[1];
  const inner = sym.replace(/^<symbol[^>]*>/, "").replace(/<\/symbol>$/, "").replace(/\s*\n\s*/g, "");
  return `<svg class="${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${inner}</svg>`;
}

// fontTools: [file, axis limits]. Upright: SOFT 60, WONK 0, weights 400 to 600, optical sizes 16 to 72 (headings from 19 to 52 px).
// Italic: only the city name and the weekday names, one weight and one optical size. Instrument Sans: normal width, 400 to 700.
export const FONTS = {
  "fraunces.woff2": { SOFT: 60, WONK: 0, wght: [400, 600], opsz: [16, 72] },
  "fraunces-italic.woff2": { SOFT: 100, WONK: 1, wght: 400, opsz: 96 },
  "instrument-sans.woff2": { wdth: 100, wght: [400, 700] },
};
const PY = `
import sys, io, json
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
src, dst, lim = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
lim = {k: (tuple(v) if isinstance(v, list) else v) for k, v in lim.items()}
g = instancer.instantiateVariableFont(TTFont(src), lim)
b = io.BytesIO(); g.flavor = None; g.save(b); b.seek(0); g = TTFont(b)
o = subset.Options(); o.flavor = 'woff2'; o.name_IDs = [0, 1, 2, 3, 4, 5, 6]
o.layout_features = ['kern', 'liga', 'calt', 'ccmp', 'locl', 'mark', 'mkmk', 'lnum', 'tnum', 'pnum']
s = subset.Subsetter(o); s.populate(unicodes=g.getBestCmap().keys()); s.subset(g)
g.flavor = 'woff2'; g.save(dst)
`;
function buildFonts() {
  const SRC = path.join(ROOT, "qa", "mocks", "city-2026-12", "assets", "fonts");
  fs.mkdirSync(path.join(OUT, "fonts"), { recursive: true });
  const py = ["py", "python3", "python"].find((p) => spawnSync(p, ["-c", "import fontTools, brotli"]).status === 0);
  if (!py) { console.log("fonts: fontTools or brotli not found for Python; the committed fonts stay"); return; }
  for (const [f, lim] of Object.entries(FONTS)) {
    const dst = path.join(OUT, "fonts", f), r = spawnSync(py, ["-c", PY, path.join(SRC, f), dst, JSON.stringify(lim)], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${f}: ${r.stderr}`);
    console.log(`fonts/${f}: ${fs.statSync(path.join(SRC, f)).size} -> ${fs.statSync(dst).size} bytes`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT, { recursive: true });
  const sprite = mattieSprite(fs.readFileSync(path.join(ROOT, "site", "characters.svg"), "utf8"));
  fs.writeFileSync(path.join(OUT, "mattie.svg"), sprite);
  console.log(`mattie.svg: ${POSES.join(", ")}, ${sprite.length} bytes`);
  if (process.argv.includes("--fonts")) buildFonts();
}

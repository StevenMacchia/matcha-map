// node tools/social/hero/build.mjs [post-1-shop ...]
// Renders the hand-composed hero posts (post-*.html in this folder) to out/<name>.png with the social renderer's headless
// Chrome (tools/social/render.js renderPages, unchanged), runs its overlap and overflow check on each, and draws a contact
// sheet (out/contact-sheet.png). renderPages loads each page from a temp file, so fonts and images are inlined here as
// data: URIs; `<!--drink:Name-->` becomes the drink engine's drawing of that menu name, and the Mattie symbols from
// site/characters.svg are added to every page (use them as <svg viewBox="0 0 64 64"><use href="#m-wave"/></svg>).
//
// The live-map crops in assets/ were taken with tools/view-shot.js against https://matchamap.app, hiding the app's own
// header, list and controls so only the map and its pins are left:
//   node tools/view-shot.js --at 47.613,-122.322,13.3 --size 1080x1350 --url https://matchamap.app --wait 20000 --eval "$HIDE" --out assets/map-seattle.png
// with HIDE = the expression in MAP_ONLY below.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderPages, SIZES } from "../render.js";
import { drinkSvg } from "../drinks.js";

export const MAP_ONLY = `(async()=>{const m=window.__matcha.map,c=m.getContainer();let e=c;while(e&&e!==document.body){[...(e.parentElement?e.parentElement.children:[])].forEach(s=>{if(s!==e)s.style.setProperty("visibility","hidden","important")});e=e.parentElement}c.style.cssText+=";position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;z-index:99999!important";document.querySelectorAll(".maplibregl-ctrl").forEach(x=>x.style.display="none");m.resize();await new Promise(r=>setTimeout(r,4500));return {z:m.getZoom(),n:document.querySelectorAll(".maplibregl-marker").length}})()`;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..", "..");
const OUT = path.join(HERE, "out");
const MIME = { ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };
const dataUri = (rel) => {
  const f = path.join(HERE, rel.split("?")[0]);
  return `data:${MIME[path.extname(f).toLowerCase()]};base64,${fs.readFileSync(f).toString("base64")}`;
};

const sheet = fs.readFileSync(path.join(ROOT, "site", "characters.svg"), "utf8");
const DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + sheet.slice(sheet.indexOf("<defs>"), sheet.indexOf("</defs>") + 7) + "</svg>";

export function inline(html) {
  let n = 0;
  return html
    .replace(/<link rel="stylesheet" href="hero\.css">/, () => `<style>${fs.readFileSync(path.join(HERE, "hero.css"), "utf8")}</style>`)
    .replace(/url\((["']?)((?:fonts|assets)\/[^"')]+)\1\)/g, (_, q, rel) => `url("${dataUri(rel)}")`)
    .replace(/(src|href)="((?:fonts|assets)\/[^"]+)"/g, (_, a, rel) => `${a}="${dataUri(rel)}"`)
    .replace(/<!--drink:([^>]+?)-->/g, (_, name) => drinkSvg(name.trim(), "h" + ++n))
    .replace(/<body([^>]*)>/, (m) => m + DEFS);
}

const want = process.argv.slice(2);
const posts = fs.readdirSync(HERE).filter((f) => /^(post|story|avatar)-.*\.html$/.test(f)).map((f) => f.replace(/\.html$/, ""))
  .filter((p) => !want.length || want.includes(p)).sort();
fs.mkdirSync(OUT, { recursive: true });
SIZES.avatar = [1080, 1080]; // profile pictures (avatar-*.html), square; Instagram shows them in a circle
const sizeOf = (p) => p.startsWith("avatar-") ? "avatar" : p.startsWith("story-") ? "story" : "feed";
const jobs = posts.map((p) => ({ html: inline(fs.readFileSync(path.join(HERE, p + ".html"), "utf8"), sizeOf(p) === "story"), out: path.join(OUT, p + ".png"), size: sizeOf(p) }));
const res = await renderPages(jobs);
let bad = 0;
for (const r of res) {
  const c = r.check || {};
  const fails = ["small", "off", "cut", "overlap"].filter((k) => !c[k] || c[k].length);
  const floor = /story-[^\/]*.png$/.test(r.out) ? 39.5 : 35.5; // stories: 40 px (docs/SOCIAL-SPLIT.md)
  if (!r.ok || fails.length || !(c.min >= floor || /avatar-/.test(r.out))) bad++;
  console.log(`${path.basename(r.out)}: ${r.ok ? "rendered" : "NOT rendered"}, smallest text ${c.min}px` +
    (fails.length ? `, FAIL ${JSON.stringify(Object.fromEntries(fails.map((k) => [k, c[k]])))}` : ", no overlap, no overflow"));
}

// contact sheet: the five side by side at 40%, with their names under them
if (!want.length) {
  const all = posts.filter((p) => p.startsWith("post-")).map((p) => [p, path.join(OUT, p + ".png")]).filter(([, f]) => fs.existsSync(f));
  const W = 72 + all.length * (432 + 48) - 48 + 72, H = 72 + 540 + 96 + 48;
  SIZES.sheet = [W, H]; // a size for this sheet only; render.js is not edited
  const cells = all.map(([p, f], i) => `<figure style="position:absolute;left:${72 + i * 480}px;top:72px;margin:0;width:432px">
    <img src="data:image/png;base64,${fs.readFileSync(f).toString("base64")}" style="display:block;width:432px;height:540px">
    <figcaption style="margin-top:24px;font:600 36px/1 'IS';letter-spacing:.04em;color:#2A1D16">${i + 1}. ${p.replace(/^post-\d-/, "")}</figcaption></figure>`).join("");
  const page = `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:IS;src:url("${dataUri("fonts/instrument-sans.woff2")}")}
    html,body{margin:0;background:#EFE8D8}</style><body><div class="canvas" style="position:relative;width:${W}px;height:${H}px">${cells}</div></body>`;
  await renderPages([{ html: page, out: path.join(OUT, "contact-sheet.png"), size: "sheet" }]);
  console.log(`contact-sheet.png: ${W}x${H}`);
}
process.exit(bad ? 1 : 0);

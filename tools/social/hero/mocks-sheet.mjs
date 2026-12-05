// node tools/social/hero/mocks-sheet.mjs
// The contact sheet of the Stories-and-Posts mocks (docs/SOCIAL-SPLIT.md): the stories in one row at story proportions, the posts in another,
// from out/<id>.png (run build.mjs first) to out/mocks-stories-posts.png, and out/mocks.html, the page published as the claude.ai artifact
// "Matcha Map: Stories and Posts mocks" (images referenced by path, not inlined; out/ is not committed). The list is mocks.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderPages, SIZES } from "../render.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "out");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const b64 = (f) => fs.readFileSync(f).toString("base64");
const { mocks } = JSON.parse(fs.readFileSync(path.join(HERE, "mocks.json"), "utf8"));
const stories = mocks.filter((m) => m.format === "story"), posts = mocks.filter((m) => m.format === "post");

// sheet: cells 400 wide, 48 gutters, 72 margins; a name under each
const CW = 400, G = 48, M = 72, W = M * 2 + 3 * CW + 2 * G, SH = Math.round(CW * 1920 / 1080), PH = Math.round(CW * 1350 / 1080);
const rowY = { story: M + 60, post: M + 60 + SH + 72 + 60 + 72 };
const H = rowY.post + PH + 72 + 72;
const cell = (m, i) => `<figure style="position:absolute;left:${M + i * (CW + G)}px;top:${rowY[m.format]}px;margin:0;width:${CW}px">
  <img src="data:image/png;base64,${b64(path.join(OUT, m.id + ".png"))}" style="display:block;width:${CW}px;height:${m.format === "story" ? SH : PH}px">
  <figcaption style="margin-top:20px;font:600 30px/1.2 'IS';letter-spacing:.02em;color:#2A1D16">${esc(m.title.replace(/^(Story|Post): /, ""))}</figcaption></figure>`;
const page = `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:IS;src:url("data:font/woff2;base64,${b64(path.join(HERE, "fonts/instrument-sans.woff2"))}")}
  html,body{margin:0;background:#EFE8D8}</style><body><div class="canvas" style="position:relative;width:${W}px;height:${H}px">
  <p style="position:absolute;left:${M}px;top:${rowY.story - 52}px;margin:0;font:600 30px/1 'IS';letter-spacing:.08em;text-transform:uppercase;color:#3E6B35">Stories 1080 x 1920</p>
  <p style="position:absolute;left:${M}px;top:${rowY.post - 52}px;margin:0;font:600 30px/1 'IS';letter-spacing:.08em;text-transform:uppercase;color:#3E6B35">Posts 1080 x 1350</p>
  ${stories.map(cell).join("")}${posts.map(cell).join("")}</div></body>`;
SIZES.mocks = [W, H];
const r = await renderPages([{ html: page, out: path.join(OUT, "mocks-stories-posts.png"), size: "mocks" }]);
console.log(`mocks-stories-posts.png: ${W}x${H}, ${r[0].ok ? "rendered" : "NOT rendered"}`);

// the artifact page: the split in a few lines, each mock at full size with its caption under it
const splitLines = [
  "Posts (1080 x 1350) stay in the grid for good and carry the featured pieces: a featured shop, a pop-up brand profile, a city feature, a weekend roundup, new on the map.",
  "Stories (1080 x 1920) are gone in a day and carry the day's facts: today's pop-ups one per story, tomorrow, this weekend in one city, new on the map. Type stays out of the top 250 px and bottom 340 px.",
  "Every fact on the image is a listing: brand, venue, full street address, date, start and end time, two or three named drinks, the handle to check, hours for a shop, and a real map crop with the pin. The ten-word rule applies to headline words, not the listing.",
  "Images are the brand's own photo or logo from its own site, real crops of matchamap.app, one drink drawing at most, Mattie once. Nothing invented; nothing here is in the kit until you say yes.",
];
const item = (m) => `<section class="mock ${m.format}">
  <img src="${m.id}.png" alt="${esc(m.title)}" width="1080" height="${m.format === "story" ? 1920 : 1350}">
  <div class="side">
    <p class="k">${m.format === "story" ? "Story · 1080 x 1920" : "Post · 1080 x 1350"}</p>
    <h2>${esc(m.title.replace(/^(Story|Post): /, ""))}</h2>
    <p class="shows">${esc(m.shows)}</p>
    <h3>Caption</h3>
    <pre class="cap">${esc(m.caption)}</pre>
    ${m.collab.length ? `<p class="meta">Invite as collaborator: ${m.collab.map((h) => "@" + esc(h)).join(" ")}</p>` : ""}
    <p class="meta">Location: ${esc(m.location)}</p>
  </div>
</section>`;
const html = `<title>Matcha Map: Stories and Posts mocks</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
@font-face { font-family: "Fraunces"; src: url(data:font/woff2;base64,${b64(path.join(HERE, "fonts/fraunces.woff2"))}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "Fraunces"; font-style: italic; src: url(data:font/woff2;base64,${b64(path.join(HERE, "fonts/fraunces-italic.woff2"))}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "Instrument Sans"; src: url(data:font/woff2;base64,${b64(path.join(HERE, "fonts/instrument-sans.woff2"))}) format("woff2"); font-weight: 400 700; }
:root { --matcha: #3E6B35; --cream: #FBF5E9; --ink: #2A1D16; --usucha: #DCE8C6; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--cream); color: var(--ink); font: 500 16px/1.5 "Instrument Sans", system-ui, sans-serif; }
main { padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); padding-block: 0 48px; }
img { max-width: 100%; }
header, .mock { max-width: 1120px; margin: 0 auto; padding: 32px 0; }
header { padding-top: 44px; }
h1 { font: italic 400 48px/1 "Fraunces", serif; margin: 0 0 18px; letter-spacing: -0.02em; }
header p { margin: 0 0 10px; max-width: 760px; }
header p b { color: var(--matcha); }
.sheet { max-width: 1120px; margin: 0 auto; padding: 0 0 16px; }
.sheet img { display: block; width: 100%; height: auto; }
.mock { display: grid; grid-template-columns: 440px minmax(0, 1fr); gap: 40px; border-top: 1px solid rgba(42,29,22,.18); align-items: start; }
.mock img { display: block; width: 440px; height: auto; }
.k { margin: 0; font-weight: 600; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: var(--matcha); }
h2 { font: 500 30px/1.1 "Fraunces", serif; margin: 6px 0 14px; letter-spacing: -0.01em; }
h3 { font: 600 13px/1 "Instrument Sans", sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--matcha); margin: 22px 0 8px; }
.shows { margin: 0; color: #5b4a40; }
.cap { margin: 0; white-space: pre-wrap; font: 500 15px/1.5 "Instrument Sans", sans-serif; background: #fff; border: 1px solid rgba(42,29,22,.2); padding: 14px; }
.meta { margin: 10px 0 0; font-size: 14px; color: #5b4a40; }
@media (max-width: 820px) { .mock { grid-template-columns: 1fr; gap: 16px; } .mock img { width: 100%; } }
</style>
<main>
<header>
  <h1>Stories and Posts: six mocks</h1>
  ${splitLines.map((l, i) => `<p>${i === 0 ? "<b>The split.</b> " : ""}${esc(l)}</p>`).join("\n  ")}
  <p>Tap any image to see it at full size. The split in full is <code>docs/SOCIAL-SPLIT.md</code> on the social/posting-kit branch.</p>
</header>
<div class="sheet"><a href="mocks-stories-posts.png"><img src="mocks-stories-posts.png" alt="Contact sheet: three stories in a row, three posts below"></a></div>
${mocks.map(item).join("\n")}
</main>
<script>document.querySelectorAll(".mock img").forEach((i) => { i.style.cursor = "zoom-in"; i.addEventListener("click", () => window.open(i.getAttribute("src"), "_blank")); });</script>`;
fs.writeFileSync(path.join(OUT, "mocks.html"), html);
console.log(`mocks.html: ${mocks.length} mocks, ${(html.length / 1e6).toFixed(2)} MB (images by path)`);

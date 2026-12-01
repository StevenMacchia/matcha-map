// node tools/social/hero/kit.mjs
// Builds tools/social/hero/kit.html: one self-contained page (images and fonts inlined) to post the hero posts by hand.
// Each post has one button that copies its caption (with the @mentions and hashtags) and saves its image; on a phone that
// can share files it opens the share sheet with the image instead, so it goes straight to Instagram. Smaller copy buttons
// give the collaborator handle, the accounts to tag in the photo, the location and the alt text. Captions come from
// captions.json; images from out/ (run build.mjs first).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const b64 = (f) => fs.readFileSync(path.join(HERE, f)).toString("base64");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Newest morning first (ties keep captions.json order). The page carries every image inline, so it stops adding
// posts once it would pass MAX_MB (the claude.ai artifact limit is 16 MB); older posts stay in captions.json.
const MAX_MB = Number(process.env.KIT_MAX_MB || 13.5);
const all = JSON.parse(fs.readFileSync(path.join(HERE, "captions.json"), "utf8")).posts
  .map((p, i) => ({ p, i })).sort((a, b) => (b.p.date || "").localeCompare(a.p.date || "") || a.i - b.i).map(({ p }) => p);
const posts = []; let bytes = 1.2e6; // fonts, avatar and markup
for (const p of all) { const sz = fs.statSync(path.join(HERE, "out", p.id + ".png")).size * 1.37; if (bytes + sz > MAX_MB * 1e6) break; bytes += sz; posts.push(p); }

const line = (label, value, shown = value) => value ? `<div class="x"><span class="k">${label}</span><span class="v">${esc(shown)}</span><button class="mini" data-copy="${esc(value)}">Copy</button></div>` : "";
const items = posts.map((p, i) => {
  const img = `data:image/png;base64,${b64(path.join("out", p.id + ".png"))}`;
  const at = (a) => a.map((h) => "@" + h).join(" ");
  return `<section class="post" id="${p.id}">
  <img class="pic" src="${img}" alt="${esc(p.alt)}" data-file="matchamap-${p.id}.png">
  <div class="side">
    <p class="n">${i + 1} of ${posts.length}</p>
    <h2>${esc(p.title)}</h2>
    <button class="go">Copy caption and save image</button>
    <p class="done" hidden>Caption copied, image saved. Paste the caption in Instagram.</p>
    <textarea class="cap" readonly rows="9">${esc(p.caption)}</textarea>
    ${line("Invite collaborator", at(p.collab))}
    ${line("Tag in photo", at(p.tag))}
    ${line("Location", p.location)}
    ${line("Alt text", p.alt, p.alt.length > 90 ? p.alt.slice(0, 88) + "…" : p.alt)}
    <label class="posted"><input type="checkbox" data-id="${p.id}"> Posted</label>
  </div>
</section>`;
}).join("\n");

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Matcha Map: posting kit</title>
<style>
@font-face { font-family: "Fraunces"; src: url(data:font/woff2;base64,${b64("fonts/fraunces.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "Fraunces"; font-style: italic; src: url(data:font/woff2;base64,${b64("fonts/fraunces-italic.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "Instrument Sans"; src: url(data:font/woff2;base64,${b64("fonts/instrument-sans.woff2")}) format("woff2"); font-weight: 400 700; }
:root { --matcha: #3E6B35; --cream: #FBF5E9; --ink: #2A1D16; --usucha: #DCE8C6; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--cream); color: var(--ink); font: 500 16px/1.45 "Instrument Sans", system-ui, sans-serif; }
header { max-width: 1040px; margin: 0 auto; padding: 40px 24px 8px; }
h1 { font: italic 400 48px/1 "Fraunces", serif; margin: 0 0 12px; letter-spacing: -0.02em; }
.av { display: flex; align-items: center; gap: 16px; margin: 0 0 16px; font-weight: 600; } .av img { border-radius: 50%; } .av a { color: var(--matcha); }
.how { margin: 0; color: #5b4a40; }
.how b { color: var(--ink); }
.post { max-width: 1040px; margin: 0 auto; padding: 32px 24px; display: grid; grid-template-columns: 400px 1fr; gap: 40px; border-top: 1px solid rgba(42,29,22,.18); }
.pic { width: 400px; height: 500px; display: block; cursor: pointer; }
.n { margin: 0; font-weight: 600; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: var(--matcha); }
h2 { font: 500 32px/1.1 "Fraunces", serif; margin: 6px 0 18px; letter-spacing: -0.01em; }
.go { font: 600 18px/1 "Instrument Sans", sans-serif; background: var(--matcha); color: var(--cream); border: 0; padding: 18px 24px; cursor: pointer; width: 100%; }
.go:hover { background: #335a2c; }
.go.ok { background: var(--ink); }
.done { margin: 8px 0 0; color: var(--matcha); font-weight: 600; }
.cap { width: 100%; margin: 16px 0 10px; font: 500 14px/1.45 "Instrument Sans", sans-serif; color: var(--ink); background: #fff; border: 1px solid rgba(42,29,22,.2); padding: 12px; resize: vertical; }
.x { display: grid; grid-template-columns: 150px 1fr auto; gap: 12px; align-items: baseline; padding: 7px 0; border-bottom: 1px solid rgba(42,29,22,.1); }
.k { font-size: 13px; font-weight: 600; letter-spacing: .04em; color: #5b4a40; }
.v { overflow-wrap: anywhere; }
.mini { font: 600 13px/1 "Instrument Sans", sans-serif; background: none; border: 1px solid var(--ink); color: var(--ink); padding: 7px 12px; cursor: pointer; }
.mini.ok { background: var(--ink); color: var(--cream); }
.posted { display: inline-flex; gap: 8px; align-items: center; margin-top: 14px; font-weight: 600; cursor: pointer; }
.post.is-posted .pic { opacity: .45; }
@media (max-width: 760px) { .post { grid-template-columns: 1fr; gap: 16px; } .pic { width: 100%; height: auto; } .x { grid-template-columns: 1fr auto; } .k { grid-column: 1 / -1; } }
</style></head>
<body>
<header>
  <h1>Posting kit</h1>
  <p class="av"><img src="data:image/png;base64,${b64("out/avatar-matchamap.png")}" alt="Matcha Map profile picture" width="96" height="96"><a download="matchamap-profile.png" href="data:image/png;base64,${b64("out/avatar-matchamap.png")}">Save profile picture</a></p>
  <p class="how"><b>1.</b> Press the green button: the caption is copied and the image saved (on a phone, the share sheet opens; pick Instagram). <b>2.</b> New post in Instagram, add the image. <b>3.</b> Paste the caption. The rows under each caption give the collaborator to invite, the accounts to tag in the photo, the location and the alt text.</p>
</header>
${items}
<script>
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t);
    t.select(); const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}
function blobOf(img) {
  const [head, data] = img.src.split(","); const bin = atob(data); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: head.slice(5, head.indexOf(";")) });
}
async function save(img) {
  // Inside a claude.ai artifact the viewer saves through the downloads capability; elsewhere a plain download link.
  const dl = window.claude && window.claude.use ? await window.claude.use("downloads").catch(() => null) : null;
  if (dl) { try { await dl.save({ filename: img.dataset.file, data: blobOf(img) }); } catch (e) {} return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blobOf(img)); a.download = img.dataset.file;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const phone = matchMedia("(pointer: coarse)").matches;
document.querySelectorAll(".post").forEach((post) => {
  const img = post.querySelector(".pic"), cap = post.querySelector(".cap"), go = post.querySelector(".go"), done = post.querySelector(".done");
  go.addEventListener("click", async () => {
    await copy(cap.value);
    const file = new File([blobOf(img)], img.dataset.file, { type: "image/png" });
    if (phone && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) {} }
    else await save(img);
    go.classList.add("ok"); go.textContent = "Copied and saved"; done.hidden = false;
  });
  img.addEventListener("click", () => save(img));
});
document.querySelectorAll(".mini").forEach((b) => b.addEventListener("click", async () => {
  await copy(b.dataset.copy); b.classList.add("ok"); b.textContent = "Copied"; setTimeout(() => { b.classList.remove("ok"); b.textContent = "Copy"; }, 1600);
}));
document.querySelectorAll(".posted input").forEach((c) => {
  const k = "mm-posted-" + c.dataset.id, post = c.closest(".post");
  try { c.checked = localStorage.getItem(k) === "1"; } catch (e) {} post.classList.toggle("is-posted", c.checked);
  c.addEventListener("change", () => { try { localStorage.setItem(k, c.checked ? "1" : "0"); } catch (e) {} post.classList.toggle("is-posted", c.checked); });
});
</script>
</body></html>`;
fs.writeFileSync(path.join(HERE, "kit.html"), html);
console.log(`kit.html: ${posts.length} of ${all.length} posts, ${(html.length / 1e6).toFixed(1)} MB` + (posts.length < all.length ? ` (oldest ${all.length - posts.length} left off to stay under ${MAX_MB} MB)` : ""));

// Share images for event pages as PNG (2026-12-10). 1,048 event pages used their drawn scene (site/art/events/<id>.svg) as og:image,
// and Facebook and X do not draw an SVG. This renders each scene onto a 1200x630 card, written to site/og/e/<id>.png, with the
// same headless Chrome as the city cards (tools/gen-og.js renderCards). Only the events that keep a page and have a scene are drawn;
// a scene whose SVG did not change since its PNG was made is skipped (sha1 of the SVG in site/og/e/.cards.json), and a PNG no page
// asks for any more is removed, so the file count follows the event pages.
//
// tools/gen-event-pages.js run() calls this as a child process (it stays synchronous for its many callers) and then reads which
// PNGs exist. MATCHA_NO_OG=1 skips the drawing (the pages then fall back to the brand picture, the city card or the site card).
//   node tools/og-events.js <id> <id> ...      draw these (ids also read from stdin, one per line)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderCards } from "./gen-og.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OG_W = 1200, OG_H = 630;
const VERSION = "1"; // bump to redraw every card after a change to the frame below

// The scene's own background colour (its art-bg rect), so the card has no band of another colour beside it.
export const bgOf = (svg) => (/<rect[^>]*fill="(#[0-9A-Fa-f]{3,8})"[^>]*class="art-bg"/.exec(svg) || [])[1] || "#FFF9EE";
export function eventCardHtml(svg, root = ROOT) {
  const font = (w) => `@font-face{font-family:"M PLUS Rounded 1c";font-weight:${w};src:url("${pathToFileURL(path.join(root, "site", "fonts", `mplus-rounded-1c-latin-${w}.woff2`)).href}") format("woff2")}`;
  const inner = svg.replace(/^\s*<\?xml[^>]*>\s*/, "").replace(/<svg\b/, '<svg class="s"');
  return `<!doctype html><html><head><meta charset="utf-8"><style>${[500, 700, 800].map(font).join("")}
*{margin:0;box-sizing:border-box}html,body{width:${OG_W}px;height:${OG_H}px;overflow:hidden;background:${bgOf(svg)}}
body{display:flex;align-items:center;justify-content:center}.s{width:auto;height:${OG_H}px;max-width:${OG_W}px;display:block}</style></head><body>${inner}</body></html>`;
}
export const svgHash = (svg) => crypto.createHash("sha1").update(VERSION + "|" + svg).digest("hex").slice(0, 16);

// ids: the events that keep a page and have a scene. Returns { rendered, skipped, removed, failed }.
export async function renderEventOg(ids, { root = ROOT, render = renderCards } = {}) {
  const dir = path.join(root, "site", "og", "e"), art = path.join(root, "site", "art", "events"), side = path.join(dir, ".cards.json");
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(side, "utf8")); } catch { /* first run */ }
  const next = {}, todo = [];
  for (const id of new Set(ids)) {
    if (!/^[a-z0-9]{6,32}$/i.test(id)) continue;
    const f = path.join(art, `${id}.svg`);
    if (!fs.existsSync(f)) continue;
    const svg = fs.readFileSync(f, "utf8"), h = svgHash(svg), out = path.join(dir, `${id}.png`);
    next[id] = h;
    if (prev[id] !== h || !fs.existsSync(out)) todo.push({ id, html: eventCardHtml(svg, root), out });
  }
  fs.mkdirSync(dir, { recursive: true });
  // one Chrome for all of them; about 0.2 s a card, so the first full run (about 1,050) takes a few minutes and a normal day seconds
  const written = new Set(todo.length ? await render(todo.map((j) => ({ html: j.html, out: j.out })), { timeoutMs: Math.max(120000, todo.length * 2000) }) : []);
  let failed = 0;
  for (const j of todo) if (!written.has(j.out)) { delete next[j.id]; failed++; }
  let removed = 0;
  for (const n of fs.readdirSync(dir)) if (/^[a-z0-9]+\.png$/i.test(n) && !next[n.slice(0, -4)]) { fs.rmSync(path.join(dir, n)); removed++; }
  fs.writeFileSync(side, JSON.stringify(next, null, 1) + "\n");
  return { rendered: written.size, skipped: Object.keys(next).length - written.size, removed, failed };
}

// The PNGs on disk whose scene they were drawn from is still the one on disk (a stale card is not offered as the share image).
export function eventOgOnDisk(root = ROOT) {
  const dir = path.join(root, "site", "og", "e");
  let side = {};
  try { side = JSON.parse(fs.readFileSync(path.join(dir, ".cards.json"), "utf8")); } catch { return new Set(); }
  return new Set(Object.keys(side).filter((id) => fs.existsSync(path.join(dir, `${id}.png`))));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let ids = process.argv.slice(2);
  if (!ids.length && !process.stdin.isTTY) ids = fs.readFileSync(0, "utf8").split(/\s+/).filter(Boolean);
  const t = Date.now();
  const o = await renderEventOg(ids, { root: process.env.OG_ROOT || ROOT });
  console.log(`event share images: ${o.rendered} drawn, ${o.skipped} unchanged, ${o.removed} removed, ${o.failed} failed (${((Date.now() - t) / 1000).toFixed(1)} s)`);
}

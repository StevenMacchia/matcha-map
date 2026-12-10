// npm run static-css (also run by `npm run pages` and `npm run deploy`): the stylesheets of the static pages (state, brand, world,
// pop-up and weekend pages). Those pages linked the map app's whole style.css (91 KB raw, 20 KB Brotli, about 800 rule blocks),
// which held their first paint (state hub LCP 2.6 s live, budget 2.5 s; docs/PERFORMANCE.md, speed pass 3).
//
//   site/static.css        = the rules of style.css those pages can use, then pages.css whole (the same cascade order as before)
//   site/static-cards.css  = the rules of cards.css a pop-up page can use (it comes after static.css, as cards.css came after pages.css)
//
// "Can use" is decided from the sources, never from today's data, so the files only change when a stylesheet or a page builder
// changes: a rule stays when, for one of its selectors, every class, id and element name it names appears somewhere in what makes
// those pages (the page generators and every module they import, and the scripts the pages load; a class built from data, like
// `cvt${n}`, counts through its prefix). The test checks that every class, id and tag of the built pages is covered. Pseudo-classes, :not(), :has(), attribute selectors and the dark theme's [data-theme] are ignored when matching,
// so hover, focus, open and dark rules stay with their element. A rule that is dropped names something no static page can contain.
// @font-face and @property stay; a @keyframes stays when a kept rule or a page script names it. Comments go, whitespace is
// collapsed; nothing is reordered. test/static-css.test.js fails when the committed files differ from what this writes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const SELF = fileURLToPath(import.meta.url);

// What builds the static pages, and what those pages run. Relative imports are followed from here.
export const BUILDERS = ["tools/gen-pages.js", "tools/gen-event-pages.js", "tools/gen-weekend.js", "tools/gen-world-pages.js"];
export const PAGE_SCRIPTS = ["site/theme.js", "site/metrics.js", "site/brand-extras.js", "site/cards-page.js"];
// The built pages that link these stylesheets (the test checks their classes against what the sources cover).
export const PAGE_DIRS = ["state", "brand", "world", "e", "weekend"];
export const OUT = { base: "site/static.css", cards: "site/static-cards.css" };

// ---- CSS reading ----
// Comments out, strings kept as they are.
export function stripComments(s) {
  let out = "", i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "/" && s[i + 1] === "*") { const j = s.indexOf("*/", i + 2); i = j < 0 ? s.length : j + 2; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (j < s.length && s[j] !== c) { if (s[j] === "\\") j++; j++; } out += s.slice(i, j + 1); i = j + 1; continue; }
    out += c; i++;
  }
  return out;
}
// Runs of whitespace to one space, outside strings.
function squash(s) {
  let out = "", i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") { let j = i + 1; while (j < s.length && s[j] !== c) { if (s[j] === "\\") j++; j++; } out += s.slice(i, j + 1); i = j + 1; continue; }
    if (/\s/.test(c)) { while (i < s.length && /\s/.test(s[i])) i++; out += " "; continue; }
    out += c; i++;
  }
  return out.trim();
}
// The index of the brace that closes the one at `open`, strings skipped.
function closing(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i++; while (i < s.length && s[i] !== c) { if (s[i] === "\\") i++; i++; } continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  throw new Error("css: unbalanced braces");
}
const GROUPING = /^@(media|supports|container|layer)\b/i;
// A flat list of nodes: { kind: "rule", sel, body } | { kind: "group", prelude, children } | { kind: "at", prelude, body } | { kind: "stmt", text }
export function parseCss(src) {
  const s = stripComments(src);
  const walk = (from, to) => {
    const out = [];
    let i = from;
    while (i < to) {
      // the prelude runs to the next "{" or ";" outside strings and parentheses
      let j = i, paren = 0;
      for (; j < to; j++) {
        const c = s[j];
        if (c === '"' || c === "'") { j++; while (j < to && s[j] !== c) { if (s[j] === "\\") j++; j++; } continue; }
        if (c === "(") paren++; else if (c === ")") paren--;
        else if (!paren && (c === "{" || c === ";")) break;
      }
      const prelude = squash(s.slice(i, j));
      if (j >= to) { if (prelude) throw new Error(`css: trailing text "${prelude.slice(0, 40)}"`); break; }
      if (s[j] === ";") { if (prelude) out.push({ kind: "stmt", text: prelude + ";" }); i = j + 1; continue; }
      const end = closing(s, j);
      if (GROUPING.test(prelude)) out.push({ kind: "group", prelude, children: walk(j + 1, end) });
      else if (prelude.startsWith("@")) out.push({ kind: "at", prelude, body: squash(s.slice(j + 1, end)) });
      else out.push({ kind: "rule", sel: prelude, body: squash(s.slice(j + 1, end)) });
      i = end + 1;
    }
    return out;
  };
  return walk(0, s.length);
}

// Split on commas outside parentheses and brackets.
export function splitList(sel) {
  const out = []; let depth = 0, cur = "";
  for (const c of sel) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (c === "," && !depth) { out.push(cur.trim()); cur = ""; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
// What one selector needs to be present: { classes, ids, tags }. Anything in parentheses, attribute brackets, pseudo-classes and
// pseudo-elements are left out (the rule stays whenever its element can be on the page).
export function needsOf(sel) {
  let s = "", depth = 0;
  for (const c of sel) { // drop (...) and [...] with what is inside
    if (c === "(" || c === "[") { depth++; continue; }
    if (c === ")" || c === "]") { depth--; continue; }
    if (!depth) s += c;
  }
  s = s.replace(/::?[a-zA-Z-]+/g, " ");
  const classes = [...s.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
  const ids = [...s.matchAll(/#(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
  const tags = [];
  for (const compound of s.split(/[\s>+~]+/)) { const m = /^([a-zA-Z][\w-]*)/.exec(compound); if (m) tags.push(m[1].toLowerCase()); }
  return { classes, ids, tags };
}

// ---- what the static pages can contain ----
const IMPORT = /(?:^|[;\s])(?:import|export)\s[^"'`;]*?from\s*["'](\.{1,2}\/[^"']+)["']|import\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)|^import\s*["'](\.{1,2}\/[^"']+)["']/gm;
export function sourceClosure(entries, root = ROOT) {
  const seen = new Set(), todo = entries.map((e) => path.join(root, e));
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f) || !fs.existsSync(f) || f === SELF) continue; // this file names classes in its examples, never on a page
    seen.add(f);
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(IMPORT)) { const rel = m[1] || m[2] || m[3]; todo.push(path.resolve(path.dirname(f), rel)); }
  }
  return [...seen].sort();
}
// Every word of the sources (a class name in a template, a createElement tag, an animation name set from a script), and the
// prefixes a class is built from at run time: `mm-t${n}` or "mm-post-" + kind make "mm-t" and "mm-post-" prefixes.
export function sourceWords(files) {
  const words = new Set(), prefixes = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/[A-Za-z_][\w-]*/g)) words.add(m[0]);
    for (const m of src.matchAll(/([A-Za-z_][\w-]*)\$\{/g)) prefixes.add(m[1]);
    for (const m of src.matchAll(/["']([A-Za-z_][\w-]*-)["']\s*\+/g)) prefixes.add(m[1]);
  }
  words.prefixes = [...prefixes].filter((p) => /^[a-z][a-z0-9-]{2,}$/.test(p)).sort(); // "M${x}" in a path string is not a class
  return words;
}
export function htmlWords(dirs, site = SITE) {
  const classes = new Set(), ids = new Set(), tags = new Set();
  const walk = (d) => {
    let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".html")) {
        const h = fs.readFileSync(p, "utf8");
        for (const m of h.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c);
        for (const m of h.matchAll(/\sid="([^"]*)"/g)) ids.add(m[1]);
        for (const m of h.matchAll(/<([a-zA-Z][\w-]*)/g)) tags.add(m[1].toLowerCase());
      }
    }
  };
  for (const d of dirs) walk(path.join(site, d));
  return { classes, ids, tags };
}
const ALWAYS_TAGS = new Set(["html", "body", "head"]);
export function presence({ words, html }) {
  const pre = words.prefixes || [];
  const has = (w) => words.has(w) || pre.some((p) => w.length > p.length && w.startsWith(p)) || (html && html.classes.has(w));
  return {
    cls: has,
    id: (w) => words.has(w) || (html && html.ids.has(w)),
    tag: (t) => ALWAYS_TAGS.has(t) || words.has(t) || (html && html.tags.has(t)),
    word: (w) => words.has(w),
  };
}
export function selectorUsable(sel, P) {
  return splitList(sel).some((one) => { const n = needsOf(one); return n.classes.every(P.cls) && n.ids.every(P.id) && n.tags.every(P.tag); });
}

// ---- pruning and writing ----
const KEEP_AT = /^@(font-face|property|charset|import|namespace)\b/i;
export function prune(nodes, P) {
  const keep = (list) => list.flatMap((n) => {
    if (n.kind === "rule") return selectorUsable(n.sel, P) ? [n] : [];
    if (n.kind === "group") { const children = keep(n.children); return children.length ? [{ ...n, children }] : []; }
    return [n];
  });
  const kept = keep(nodes);
  // keyframes: kept when a kept rule's declarations or a page script names them
  const named = new Set();
  const collect = (list) => list.forEach((n) => { if (n.kind === "rule") for (const m of n.body.matchAll(/[A-Za-z_][\w-]*/g)) named.add(m[0]); else if (n.kind === "group") collect(n.children); });
  collect(kept);
  const frames = (list) => list.flatMap((n) => {
    if (n.kind === "at" && /^@(-webkit-)?keyframes\s/i.test(n.prelude)) { const name = n.prelude.split(/\s+/)[1]; return named.has(name) || P.word(name) ? [n] : []; }
    if (n.kind === "at" && !KEEP_AT.test(n.prelude)) return [n]; // an at-rule this tool does not know stays
    if (n.kind === "group") { const children = frames(n.children); return children.length ? [{ ...n, children }] : []; }
    return [n];
  });
  return frames(kept);
}
export function print(nodes) {
  return nodes.map((n) => n.kind === "rule" ? `${n.sel}{${n.body}}` : n.kind === "at" ? `${n.prelude}{${n.body}}` : n.kind === "stmt" ? n.text : `${n.prelude}{\n${print(n.children)}\n}`).join("\n");
}
const count = (nodes) => nodes.reduce((a, n) => a + (n.kind === "group" ? count(n.children) : 1), 0);

const HEAD = (from) => `/* Generated by tools/gen-static-css.js from ${from}. Do not edit: change the source stylesheet and run npm run static-css. */\n`;
export function build(root = ROOT) {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
  const files = sourceClosure([...BUILDERS, ...PAGE_SCRIPTS], root);
  const P = presence({ words: sourceWords(files) }); // sources only: the files change with the code, never with the data
  const style = parseCss(read("site/style.css")), cards = parseCss(read("site/cards.css"));
  const baseNodes = prune(style, P), cardNodes = prune(cards, P);
  const base = HEAD("site/style.css (the rules the static pages can use) and site/pages.css (whole)") + print(baseNodes) + "\n" + print(parseCss(read("site/pages.css"))) + "\n";
  const cardsCss = HEAD("site/cards.css (the rules a pop-up page can use)") + print(cardNodes) + "\n";
  return { base, cards: cardsCss, stats: { style: [count(style), count(baseNodes)], cards: [count(cards), count(cardNodes)], sources: files.length } };
}

// The addresses the page builders link, versioned by content (site/_headers keeps CSS for revalidation; a new hash is a new file
// for the browser and the service worker). Built once per process from the sources, so it matches what writeStatic() writes.
let memo = null;
const built = () => memo || (memo = build());
const hash8 = (t) => crypto.createHash("sha256").update(t).digest("hex").slice(0, 8);
export function staticHref(which = "base") { const r = built(); return "/" + OUT[which].replace(/^site\//, "") + "?v=" + hash8(r[which]); }
// Writes both files when their text changed (the page builders call it from run(), so a page never links a file that is not there).
export function writeStatic(root = ROOT) {
  const r = root === ROOT ? built() : build(root);
  for (const k of ["base", "cards"]) { const f = path.join(root, OUT[k]); if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== r[k]) fs.writeFileSync(f, r[k]); }
  return r;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = writeStatic();
  console.log(`static css: style.css ${r.stats.style[1]} of ${r.stats.style[0]} blocks, cards.css ${r.stats.cards[1]} of ${r.stats.cards[0]}, from ${r.stats.sources} sources -> ${OUT.base} ${r.base.length} B, ${OUT.cards} ${r.cards.length} B`);
}

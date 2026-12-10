// Shared by the SEO rules (docs/SEO-RULES.md): the state file data/seo-state.json, the registry of published event and brand pages with
// the 301 lines in site/_redirects, and the sitemap writer that splits into sitemap-1.xml, sitemap-2.xml... plus an index.
// State file keys, one owner each: registry and gone (gen-pages.js, gen-event-pages.js), indexable, pages and updated (tools/seo-gate.js).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { SITE_URL } from "./site-url.js";

export const STATE_FILE = "data/seo-state.json";
export const SITEMAP_SPLIT = 45000; // above this many URLs the sitemap becomes an index over several files
export const SITEMAP_CHUNK = 45000; // URLs per file once split (the protocol allows 50,000)
export const REDIRECT_CAP = 1900; // Cloudflare Pages allows 2,000 static redirects in _redirects

export function readState(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), "utf8")); } catch { return null; }
}
export function writeState(root, state) {
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.writeFileSync(path.join(root, STATE_FILE), JSON.stringify(state) + "\n");
}
// Read-modify-write one owner's keys, leaving the others as they are.
export function patchState(root, fn) {
  const s = readState(root) || {};
  fn(s);
  writeState(root, s);
  return s;
}

// ---- the registry and _redirects ----
const PREFIX = { events: "/e/", brands: "/brand/", weekends: "/weekend/" }; // a weekend page a city no longer earns 301s to the city page (2026-12-06), never a 404
// current: { "<id or slug>": "<st>/<city slug>" or "" } for the pages generated now. A page published before and not generated now gets
// a 301 line (to its city page when known, else the home page); a page generated now loses any 301 line it had.
export function updateRegistry(state, kind, current, existing = []) {
  const reg = (state.registry = state.registry || {}), gone = (state.gone = state.gone || {});
  const prev = { ...Object.fromEntries(existing.map((k) => [k, ""])), ...(reg[kind] || {}) };
  for (const [k, city] of Object.entries(prev)) if (!(k in current)) { delete gone[PREFIX[kind] + k + "/"]; gone[PREFIX[kind] + k + "/"] = city ? `/city/${city}/` : "/"; }
  for (const k of Object.keys(current)) delete gone[PREFIX[kind] + k + "/"];
  reg[kind] = current;
  // over the cap: the oldest event lines go first, then the oldest brand lines
  let over = Object.keys(gone).length - REDIRECT_CAP;
  for (const p of ["/e/", "/brand/"]) for (const k of Object.keys(gone)) { if (over <= 0) break; if (k.startsWith(p)) { delete gone[k]; over--; } }
  return state;
}
export const REDIRECTS_HEAD = "# Written by tools/gen-pages.js and tools/gen-event-pages.js from data/seo-state.json (docs/SEO-RULES.md, rule 3). Do not edit by hand.\n# A page that was published and is no longer generated keeps its address: it points at its city page, or the home page.\n";
export function redirectsText(gone) {
  return REDIRECTS_HEAD + Object.entries(gone || {}).map(([from, to]) => `${from} ${to} 301`).join("\n") + (Object.keys(gone || {}).length ? "\n" : "");
}
export function writeRedirects(root, state) {
  const f = path.join(root, "site", "_redirects"), text = redirectsText(state.gone);
  if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== text) fs.writeFileSync(f, text);
}
export const parseRedirects = (text) => new Map(String(text || "").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2).map((p) => [p[0], p[1]]));
// Directory names under site/<dir>/ that hold an index.html: the pages already on disk.
export const dirsWithIndex = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isDirectory() && fs.existsSync(path.join(dir, x.name, "index.html"))).map((x) => x.name) : []);

// ---- sitemaps ----
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
export function parseSitemap(xml) {
  const urls = [];
  for (const m of String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = /<loc>([\s\S]*?)<\/loc>/.exec(m[1]);
    if (!loc) continue;
    const lm = /<lastmod>([\s\S]*?)<\/lastmod>/.exec(m[1]);
    urls.push({ loc: unesc(loc[1].trim()), lastmod: lm ? lm[1].trim() : "" });
  }
  return urls;
}
export const isSitemapIndex = (xml) => /<sitemapindex[\s>]/.test(String(xml));
export const sitemapChildren = (xml) => [...String(xml).matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)].map((m) => { const l = /<loc>([\s\S]*?)<\/loc>/.exec(m[1]); return l ? unesc(l[1].trim()) : ""; }).filter(Boolean);
const urlset = (rows) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map((u) => `<url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`;
// rows: [{ loc, lastmod }] -> Map(file name -> xml): one sitemap.xml, or past `split` URLs sitemap-1.xml... and an index at sitemap.xml.
export function sitemapFiles(rows, { split = SITEMAP_SPLIT, chunk = SITEMAP_CHUNK, site = SITE_URL } = {}) {
  const out = new Map();
  if (rows.length <= split) { out.set("sitemap.xml", urlset(rows)); return out; }
  const parts = [];
  for (let i = 0; i < rows.length; i += chunk) parts.push(rows.slice(i, i + chunk));
  parts.forEach((p, i) => out.set(`sitemap-${i + 1}.xml`, urlset(p)));
  const day = (p) => p.map((r) => r.lastmod).filter(Boolean).sort().pop();
  out.set("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${parts.map((p, i) => `<sitemap><loc>${site}/sitemap-${i + 1}.xml</loc>${day(p) ? `<lastmod>${day(p)}</lastmod>` : ""}</sitemap>`).join("\n")}\n</sitemapindex>\n`);
  return out;
}
// Every URL row of the sitemap in site/, following an index into its files.
export function readSitemapRows(siteDir) {
  const f = path.join(siteDir, "sitemap.xml");
  if (!fs.existsSync(f)) return { rows: [], files: [] };
  const xml = fs.readFileSync(f, "utf8");
  if (!isSitemapIndex(xml)) return { rows: parseSitemap(xml), files: ["sitemap.xml"] };
  const rows = [], files = ["sitemap.xml"];
  for (const loc of sitemapChildren(xml)) {
    let name; try { name = path.posix.basename(new URL(loc).pathname); } catch { continue; }
    const g = path.join(siteDir, name);
    if (fs.existsSync(g)) { rows.push(...parseSitemap(fs.readFileSync(g, "utf8"))); files.push(name); }
  }
  return { rows, files };
}
// Write the files of a sitemapFiles() result into site/, removing sitemap-N.xml files that are no longer part of it.
export function writeSitemaps(siteDir, files) {
  for (const n of fs.existsSync(siteDir) ? fs.readdirSync(siteDir) : []) if (/^sitemap-\d+\.xml$/.test(n) && !files.has(n)) fs.rmSync(path.join(siteDir, n));
  for (const [n, xml] of files) { const f = path.join(siteDir, n); if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== xml) fs.writeFileSync(f, xml); }
}

// ---- page hashes (rule 2) ----
// The date a page prints in its "Updated" line and the rolling weekend window are not content: they stand in as tokens while a page is
// hashed, in the generator (which writes the tokens) and in the gate (which reads the printed dates and turns them back).
export const UPDATED = "~UPDATED~";
export const WIN = "~WEEKEND~";
const UPDATED_RE = /\b([Uu]pdated) [A-Z][a-z]{2} \d{1,2}, \d{4}/g;
const WIN_RE = /[A-Z][a-z]{2} \d{1,2} to [A-Z][a-z]{2} \d{1,2}/g;
// Head-only template changes are not content, so a page is hashed as it read before each one (hashes stored earlier stay valid and no lastmod moves):
//  2026-11-25 (perf lane): the Google Fonts stylesheet became two preloads of the self-hosted font, and the CSP no longer names fonts.googleapis.com / fonts.gstatic.com.
const FONT_PRELOADS_RE = /<link rel="preload" href="\/fonts\/mplus-rounded-1c-latin-500\.woff2"[^>]*>\r?\n<link rel="preload" href="\/fonts\/mplus-rounded-1c-latin-700\.woff2"[^>]*>/;
const FONT_LINK_OLD = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;700;800&display=swap">';
// the footer's follow line (2026-11-28) is set aside too, so adding it moved no plain page's lastmod
const FOLLOW_RE = /<p class="pg-follow">[\s\S]*?<\/p>/;
// a shop's or brand's own logo beside a listing (2026-11-28, docs/IMAGES.md) is an <img class="pg-logo" alt="">: it carries no words and no link, and is set aside the same way
const LOGO_RE = /<img class="pg-logo"[^>]*>/g;
// the feature-use beacon in the head (2026-12-10, so event, city, brand, state and weekend pages count their taps) is set aside too
const METRICS_RE = /<script defer src="\/metrics\.js"><\/script>\r?\n/;
// the static pages own stylesheet (2026-12-10, speed pass 3: static.css, plus static-cards.css on event pages, in place of style.css,
// pages.css and cards.css) and the third font preload are head-only too
const FONT_800_RE = /<link rel="preload" href="\/fonts\/mplus-rounded-1c-latin-800\.woff2"[^>]*>\r?\n/;
const STATIC_CSS_RE = /<link rel="stylesheet" href="\/static\.css(?:\?v=[\w-]*)?">(\r?\n)(?:<link rel="stylesheet" href="\/static-cards\.css(?:\?v=[\w-]*)?">(\r?\n))?/;
const staticAsBefore = (html) => html.replace(STATIC_CSS_RE, (m, a, b) => `<link rel="stylesheet" href="/style.css">${a}<link rel="stylesheet" href="/pages.css">${a}` + (b ? `<link rel="stylesheet" href="/cards.css">${b}` : ""));
const asBefore = (html) => staticAsBefore(html.replace(FONT_800_RE, "")).replace(METRICS_RE, "").replace(FOLLOW_RE, "").replace(LOGO_RE, "").replace(FONT_PRELOADS_RE, FONT_LINK_OLD).replace("style-src 'self';", "style-src 'self' https://fonts.googleapis.com;").replace("font-src 'self';", "font-src https://fonts.gstatic.com;");
const tokens = (t) => t.replace(UPDATED_RE, `$1 ${UPDATED}`).replace(WIN_RE, WIN);

// ---- what a search engine reads from a page (the city-page freeze, test/city-page-seo-freeze.test.js) ----
// seoParts() pulls the parts of a page that must not move when only its look changes: head tags, the H1 and H2s, the lead, every JSON-LD block,
// the question and answer text, every link in <main>, and the visible words. It reads the plain template and the new look alike.
const decode = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
export const textOf = (h) => decode(String(h).replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const all = (re, s) => [...s.matchAll(re)];
// A city page's links into the map carry from=city:<slug> (tools/city-v2.js, docs/METRICS.md): a counting tag on a link that already
// existed, not a new link, so it is read without the tag and moves no lastmod.
export const untag = (href) => String(href).replace(/([?&])from=city:[a-z0-9-]+(&|$)/, (m, a, b) => (b ? a : "")).replace(/[?&]$/, "");
export function seoParts(html) {
  const main = (/<main[^>]*>([\s\S]*?)<\/main>/.exec(html) || [, ""])[1];
  const head = (/<head>([\s\S]*?)<\/head>/.exec(html) || [, ""])[1];
  const one = (re, s) => { const m = re.exec(s); return m ? textOf(m[1]) : ""; };
  const pTag = (cls) => one(new RegExp(`<p class="${cls}"[^>]*>([\s\S]*?)<\/p>`), main);
  return {
    seo: (/<html[^>]*\sdata-seo="([^"]*)"/.exec(html) || [, ""])[1],
    lang: (/<html[^>]*\slang="([^"]*)"/.exec(html) || [, ""])[1],
    title: one(/<title>([\s\S]*?)<\/title>/, head),
    metas: all(/<meta\s+(?:name|property|http-equiv)="[^"]+"\s+content="[^"]*"\s*\/?>/g, head).map((m) => m[0]).sort(),
    links: all(/<link\s+rel="(?:canonical|alternate|manifest|icon|apple-touch-icon)"[^>]*>/g, head).map((m) => m[0]).sort(),
    h1: all(/<h1[^>]*>([\s\S]*?)<\/h1>/g, main).map((m) => textOf(m[1])),
    h2: all(/<h2[^>]*>([\s\S]*?)<\/h2>/g, main).map((m) => textOf(m[1])),
    lead: pTag("pg-lead"), intro: pTag("pg-intro"),
    ld: all(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, html).map((m) => m[1]),
    faq: all(/<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g, main).map((m) => [textOf(m[1]), textOf(m[2])]),
    hrefs: [...new Set(all(/<a\s[^>]*?href="([^"]*)"/g, main).map((m) => untag(decode(m[1]))))].sort(),
    text: textOf(main),
    words: textOf(main) ? textOf(main).split(" ").length : 0,
  };
}
export const isTpl2 = (html) => /<html[^>]*\sdata-tpl="2"/.test(html);
// A page in the new look is hashed by what it says, not by how it is drawn, so a redesign moves no lastmod: the same view as the plain
// template's page would give once its look is set aside. (The plain page itself is still hashed whole, as before.)
// Links into the live map added to the new look after its freeze (2026-12-01: a shop card's "See on the map", the mini map's dots) carry
// data-tomap and are set aside the same way, so adding them moved no lastmod.
const TOMAP_RE = /<a\s[^>]*\bdata-tomap\b[^>]*>[\s\S]*?<\/a>/g;
// Instagram's and Facebook's picture addresses carry a signed query (oh=, oe=, _nc_ohc=...) that is re-issued every time the picture
// is read again, for the same picture (2026-12-05: 355 brand pages and 30 event pages moved their lastmod on that alone). The path
// names the picture; the query is set aside when a page is hashed (2026-12-05, docs/SEO-2026-12.md).
const CDN_Q_RE = /(https:\/\/[a-z0-9.-]*(?:cdninstagram\.com|fbcdn\.net)\/[^"'?\s<>)]*)\?[^"'\s<>)]*/g;
export const unsign = (html) => String(html).replace(CDN_Q_RE, "$1");
const hashInputSigned = (html) => {
  if (!isTpl2(html)) return tokens(asBefore(html));
  const { words, ...v } = seoParts(html.replace(TOMAP_RE, ""));
  return tokens(JSON.stringify(v));
};
export const hashInput = (html) => hashInputSigned(unsign(html));
// The hash as it was read before the query was set aside: a stamp written then still matches a page that has not changed since.
export const hashInputLegacy = hashInputSigned;
export const hash12 = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);

// ---- a page's own content (rule 2: the lastmod moves with what the page itself lists) ----
// Parts of a page that are about other pages carry data-near (an event page's other dates of its brand, "Also this weekend near
// here", the count of pop-ups on file at a venue, a weekend link that comes and goes) or are the card's "Also nearby" list. They
// reshuffle as the calendar moves; they stay on the page and are set aside when its lastmod is decided. Anything else that changes
// (the page's own facts, its copy, its head) still moves it.
export function stripNear(html) {
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g;
  let out = "", last = 0, skip = null, depth = 0, m;
  while ((m = re.exec(html))) {
    const [, close, name0, rest] = m, name = name0.toLowerCase();
    if (skip === null) {
      if (!close && (/\sdata-near(\s|=|\/|$)/.test(" " + rest) || (name === "section" && /\bclass="[^"]*\bmm-nearby\b/.test(rest)))) {
        out += html.slice(last, m.index);
        last = re.lastIndex;
        skip = name; depth = 1;
      }
    } else if (name === skip) {
      if (!close) depth++; else if (--depth === 0) { skip = null; last = re.lastIndex; }
    }
  }
  if (skip === null) out += html.slice(last);
  return out;
}
export const ownInput = (html) => hashInput(stripNear(html));
// A page stamp: [hash, lastmod, section hashes or null, own hash]. The lastmod holds while the page reads the same (its hash, or the
// hash as read before the picture queries were set aside) or while its own content does (own hash); else it is the newer of the
// stored date and `computed`. gate: the SEO gate's last passing stamps, the reference ahead of the last run's (see gen-pages.js).
export function stampOf({ key, html, computed, prev = {}, gate = {} }) {
  const h = hash12(hashInput(html)), own = subHash(ownInput(html)), legacy = hash12(hashInputLegacy(html));
  const matches = (q) => !!q && (q[0] === h || q[0] === legacy || (q[3] != null && q[3] === own));
  const p = prev[key];
  const lm = matches(gate[key]) ? gate[key][1] : matches(p) ? p[1] : p && p[1] > computed ? p[1] : computed;
  return [h, lm, null, own];
}
export const dayText = (k) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(k + "T12:00:00Z"));
export const SECTIONS = ["lead", "events", "shops", "brands", "nearby", "faq"]; // the order of a city page's sub-hashes
export const subHash = (s) => hash12(s).slice(0, 6);

// ---- boilerplate and words (docs/SEO-RULES.md, rule 5; tools/seo-gate.js re-exports these) ----
export const MIN_WORDS = 150; // words outside the boilerplate on an indexable city or state page
// Template text is excluded: head, script and style, header, footer, nav, every h2 and summary, and any element marked data-boiler.
const BOILER_TAGS = new Set(["head", "script", "style", "header", "footer", "nav", "h2", "summary"]);
const VOID = new Set(["img", "br", "hr", "input", "meta", "link"]);
export function stripBoilerplate(html) {
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g;
  let out = "", last = 0, skip = null, depth = 0, m;
  while ((m = re.exec(html))) {
    const [all, close, name0, rest] = m, name = name0.toLowerCase();
    if (skip === null) {
      if (!close && (BOILER_TAGS.has(name) || /\sdata-boiler(\s|=|\/|$)/.test(" " + rest))) {
        out += html.slice(last, m.index);
        last = re.lastIndex;
        if (!VOID.has(name) && !/\/$/.test(rest)) { skip = name; depth = 1; }
      }
    } else if (name === skip) {
      if (!close) depth++; else if (--depth === 0) { skip = null; last = re.lastIndex; }
    }
  }
  if (skip === null) out += html.slice(last);
  return out;
}
export function wordsOutside(html) {
  const body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html) || [0, html])[1];
  const text = stripBoilerplate(body).replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
  return text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

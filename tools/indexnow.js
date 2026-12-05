// npm run indexnow: tell IndexNow (Bing, Yandex, Seznam, Naver and the others that share it; https://www.indexnow.org) which pages
// changed, after a deploy. Google does not read IndexNow; it reads the sitemap (docs/SEO-2026-12.md).
//
// What it sends: the sitemap's pages (site/sitemap.xml, following an index into sitemap-N.xml) whose lastmod moved since the last
// submission, plus pages not submitted before. Never a URL outside the sitemap, never a page whose file carries noindex, never a
// calendar feed or other non-page file, never another host. At most 10,000 URLs per call (the protocol's limit); more go in further calls.
//
// What it compares against, in order:
//   --since <git ref>   the sitemap as committed at that ref (the command center after a ship: the commit that was live before it)
//   .cache/indexnow-state.json   what this checkout last submitted ({ urls: { "/city/nc/raleigh/": "2026-12-05" } }), written only
//                       after IndexNow accepted the call (200 or 202), so a failed call is sent again on the next run
//   neither             every page in the sitemap, once (the first submission)
//
// The key: data/indexnow-key.txt (committed), served at https://matchamap.app/<key>.txt (site/<key>.txt, same text). IndexNow fetches
// that file to check the host is ours; no account is needed.
//   --dry     print the payload (host, key, keyLocation and the URL list) and send nothing, write nothing
//   --all     every page in the sitemap, whatever was sent before
//   --root d  another checkout (tests)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SITE_URL, SITE_HOST } from "./site-url.js";
import { readSitemapRows, parseSitemap, isSitemapIndex, sitemapChildren } from "./seo-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENDPOINT = "https://api.indexnow.org/indexnow";
export const PER_CALL = 10000;
export const KEY_FILE = "data/indexnow-key.txt";
export const STATE_FILE = ".cache/indexnow-state.json";
const KEY_RE = /^[A-Za-z0-9-]{8,128}$/;

export function readKey(root = ROOT) {
  const key = fs.readFileSync(path.join(root, KEY_FILE), "utf8").trim();
  if (!KEY_RE.test(key)) throw new Error(`${KEY_FILE}: not a valid IndexNow key (8 to 128 letters, digits or dashes)`);
  const served = path.join(root, "site", `${key}.txt`);
  if (!fs.existsSync(served) || fs.readFileSync(served, "utf8").trim() !== key) throw new Error(`site/${key}.txt is missing or does not hold the key: IndexNow could not verify the host`);
  return key;
}

const pathOfLoc = (loc) => { try { const u = new URL(loc); return u.origin === SITE_URL ? decodeURIComponent(u.pathname) : null; } catch { return null; } };
const isNoindex = (html) => /<meta name="robots" content="[^"]*noindex/i.test(html);

// The sitemap's pages that may be sent: on our host, a page (a path ending in /), with a file that is not noindex.
// rows: [{ loc, lastmod }] -> [{ url, path, lastmod }]
export function eligible(siteDir, rows) {
  const out = [], seen = new Set();
  for (const r of rows) {
    const p = pathOfLoc(r.loc);
    if (!p || !p.endsWith("/") || seen.has(p)) continue;
    const f = path.join(siteDir, p, "index.html");
    if (!fs.existsSync(f) || isNoindex(fs.readFileSync(f, "utf8"))) continue;
    seen.add(p);
    out.push({ url: SITE_URL + p, path: p, lastmod: r.lastmod || "" });
  }
  return out;
}

// prior: Map(path -> lastmod) or null (nothing known: every page). Pages new to prior or whose lastmod differs, newest lastmod first.
export function pick(pages, prior) {
  const list = prior ? pages.filter((p) => !prior.has(p.path) || prior.get(p.path) !== p.lastmod) : pages.slice();
  return list.sort((a, b) => (b.lastmod > a.lastmod ? 1 : b.lastmod < a.lastmod ? -1 : a.path.localeCompare(b.path)));
}

export const payloads = (urls, key, perCall = PER_CALL) => {
  const out = [];
  for (let i = 0; i < urls.length; i += perCall) out.push({ host: SITE_HOST, key, keyLocation: `${SITE_URL}/${key}.txt`, urlList: urls.slice(i, i + perCall) });
  return out;
};

// The sitemap as committed at a git ref: Map(path -> lastmod).
export function sitemapAt(root, ref) {
  const show = (p) => execFileSync("git", ["show", `${ref}:${p}`], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const xml = show("site/sitemap.xml");
  let rows = [];
  if (!isSitemapIndex(xml)) rows = parseSitemap(xml);
  else for (const loc of sitemapChildren(xml)) { const name = path.posix.basename(new URL(loc).pathname); rows.push(...parseSitemap(show(`site/${name}`))); }
  return new Map(rows.map((r) => [pathOfLoc(r.loc), r.lastmod || ""]).filter(([p]) => p));
}

export function readSent(root) {
  try { const s = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), "utf8")); return s && s.urls ? new Map(Object.entries(s.urls)) : null; } catch { return null; }
}
// After an accepted call: what was sent is recorded at its lastmod; paths that left the sitemap are dropped, so a page that comes back is sent again.
export function writeSent(root, pages, sentPaths, prior, today) {
  const keep = new Set(pages.map((p) => p.path)), sent = new Set(sentPaths), urls = {};
  for (const p of pages) if (sent.has(p.path)) urls[p.path] = p.lastmod; else if (prior && prior.has(p.path) && keep.has(p.path)) urls[p.path] = prior.get(p.path);
  fs.mkdirSync(path.join(root, ".cache"), { recursive: true });
  fs.writeFileSync(path.join(root, STATE_FILE), JSON.stringify({ updated: today, urls }) + "\n");
}

export async function run({ root = ROOT, dry = false, all = false, since = null, fetchImpl = globalThis.fetch, log = console.log, today = new Date().toISOString().slice(0, 10) } = {}) {
  const key = readKey(root);
  const site = path.join(root, "site");
  const pages = eligible(site, readSitemapRows(site).rows);
  const prior = all ? null : since ? sitemapAt(root, since) : readSent(root);
  const basis = all ? "--all" : since ? `the sitemap at ${since}` : prior ? STATE_FILE : `no earlier submission (${STATE_FILE} missing): every page`;
  const chosen = pick(pages, prior);
  const calls = payloads(chosen.map((p) => p.url), key);
  log(`indexnow: ${pages.length} pages in the sitemap may be sent; ${chosen.length} new or with a moved lastmod against ${basis}; ${calls.length} call${calls.length === 1 ? "" : "s"}`);
  if (dry) {
    for (const c of calls) log(JSON.stringify(c, null, 1));
    log("indexnow: dry run, nothing sent, nothing written");
    return { ok: true, dry: true, pages: pages.length, chosen: chosen.length, calls };
  }
  if (!calls.length) return { ok: true, pages: pages.length, chosen: 0, calls };
  const sentPaths = [];
  let ok = true;
  for (const c of calls) {
    let status = 0, text = "";
    try {
      const r = await fetchImpl(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(c), signal: AbortSignal.timeout(60000) });
      status = r.status;
      text = (await r.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
    } catch (e) { text = e.message; }
    // 200 OK and 202 Accepted (key check pending) are accepted; 400 bad request, 403 key not valid, 422 URLs not ours, 429 too many
    const accepted = status === 200 || status === 202;
    log(`indexnow: POST ${ENDPOINT} with ${c.urlList.length} URLs -> ${status || "no response"}${text ? ` ${text}` : ""}`);
    if (accepted) sentPaths.push(...c.urlList.map((u) => u.slice(SITE_URL.length))); else ok = false;
  }
  if (sentPaths.length && !since) writeSent(root, pages, sentPaths, all ? readSent(root) : prior, today);
  return { ok, pages: pages.length, chosen: chosen.length, sent: sentPaths.length, calls };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), at = (f) => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] : null; };
  const o = await run({ root: at("--root") ? path.resolve(at("--root")) : ROOT, dry: a.includes("--dry"), all: a.includes("--all"), since: at("--since") });
  process.exit(o.ok ? 0 : 1);
}

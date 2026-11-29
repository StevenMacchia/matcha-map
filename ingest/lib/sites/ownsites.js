// A pop-up brand's own website: the "Upcoming Events" block (the Saikō Matcha House shape, found 2026-11-23: a home page with an
// "Upcoming Events" heading and dated lines such as "Nov 27, 10am-2pm: MODE, The Village District").
//
// Which hosts (rung 1 of the own-sites lane, 2026-11-29): every active source with an http `website`, and every `watching` account of
// data/watchlist.json (read here, never written) with an http `website`, when the host is not a social, link-in-bio, marketplace, form,
// payment or ticketing page (SKIP_HOST) and no active source already reads a `schedule_url` on that host (the website, ics, mato and
// eventbrite adapters). Hosts are read once each (the first record wins: sources carry a home city, watch-list accounts do not), role
// "host" accounts are left to the hosts reader (data/hosts.json, ingest/watch.js), and a watch-list account with no source record gets a
// pseudo source `ownsites:<handle>` (brand from its profile name), so its finds pass the pseudo-source matcha rule in the writer.
// Pace: at most HOSTS_PER_RUN hosts a run (OWNSITES_HOSTS_PER_RUN), the longest-unread first; `.cache/ownsites-state.json` keeps the
// last read per host. Pages read per host: the home page, a Shopify store's /products.json (rung 3, shop-events.js: products whose
// title carries a date and an event word), and up to two same-host pages the home page links as events, upcoming, schedule, calendar,
// pop-ups or "find us" (at most four content requests plus robots.txt, through the shared site budget). On a store's dedicated events
// page every dated, timed line counts (readEventsPage); a Square Online store is an empty shell and is only counted.
// What is kept: only lines under an events-type heading (up to the next heading, at most 14 lines), and only a line that carries a date the
// extractor can read; a short date line borrows the line before it and the line after it (the venue and time often sit on their own lines).
// A dated line outside such a block (a blog post, a copyright year, a sale end date) is not an event. Nothing here sets a date, a place or
// a time that the page does not print; `npm run ingest` still promotes only confirmed or likely items (docs/LANES.md).
// `npm run discover -- --only ownsites --plan` prints the hosts this run would read and the most pages it could fetch, without fetching.
import fs from "node:fs";
import path from "node:path";
import { findDates, refDate } from "../extract.js";
import { tzFor } from "../tz.js";
import { normCountry, sourceTz } from "../country.js";
import { htmlToLines, decode } from "../html.js";
import { needsMatchaFilter } from "../../adapters/mato.js";
import { siteBudget, gate, skipped, hasMatcha, slugify } from "./common.js";
import { platform, productsUrl, shopifyItems, readEventsPage, isEventsPath } from "./shop-events.js";

export const name = "ownsites";
export const host = "own sites";

export const STATE_FILE = ".cache/ownsites-state.json";
export const HOSTS_PER_RUN = 60;        // OWNSITES_HOSTS_PER_RUN overrides
export const PAGES_PER_HOST = 4;        // home page, a Shopify store's products.json, and two linked events pages
export const CAP = 400;                 // network fetches a run, robots.txt included (docs/LANES.md: under 400 pages a run)

// Not a brand's own site: social networks, link-in-bio pages (linktr.ee is closed to us by robots; beacons.ai has its own reader),
// marketplaces, ticketing and event hosts read elsewhere, ordering, booking, payment, forms, link shorteners, maps and newsletters.
const SKIP_HOST = /(^|\.)(instagram\.com|facebook\.com|fb\.com|tiktok\.com|threads\.net|youtube\.com|youtu\.be|x\.com|twitter\.com|pinterest\.com|snapchat\.com|spotify\.com|discord\.gg|discord\.com|twitch\.tv|linkedin\.com|linktr\.ee|beacons\.ai|linkin\.bio|hoo\.be|sprout\.link|bio\.site|lnk\.bio|tap\.bio|campsite\.bio|stan\.store|komi\.io|milkshake\.app|solo\.to|snipfeed\.co|eventbrite\.[a-z.]+|ma\.to|lu\.ma|luma\.com|partiful\.com|posh\.vip|eventeny\.com|sweatpals\.com|meetup\.com|allevents\.in|amazon\.com|a\.co|etsy\.com|shop\.app|shopmy\.us|bookshop\.org|hotplate\.com|toasttab\.com|doordash\.com|ubereats\.com|grubhub\.com|squareup\.com|sevenrooms\.com|opentable\.com|resy\.com|calendly\.com|venmo\.com|cash\.app|paypal\.com|paypal\.me|zelle\.com|ko-fi\.com|patreon\.com|gofundme\.com|forms\.gle|docs\.google\.com|google\.com|goo\.gl|tally\.so|jotform\.com|typeform\.com|tinyurl\.com|bit\.ly|wa\.me|t\.me|substack\.com|mailchi\.mp|getpie\.app|getpie\.at|apple\.com)$/i;
const HEADING = /^(?:upcoming\s+)?(?:events?|pop[\s-]?ups?|markets?|appearances?|schedule|calendar|where to find us|come say hi|next up|what'?s next|upcoming)(?:\s+(?:events?|pop[\s-]?ups?|dates|appearances|schedule|calendar|markets?))?\s*:?$/i;
const NEXT_SECTION = /^(?:about(?: us)?|shop|contact(?: us)?|menu|faq|our story|follow us|newsletter|subscribe|sign up|past events?|previous events?|catering|private events?|book(?:ing)?|gallery|press|reviews?|testimonials?|footer|cart|policies|shipping|returns|careers|blog|journal)\s*:?$/i;
const EVENT_LINK = /(?:events?|upcoming|schedule|calendar|pop-?ups?|find-?us|markets?|appearances)/i;
const BLOCK_LINES = 14;
const TIME = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\b\d{1,2}:\d{2}\b|\bnoon\b/i;

const hostOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, "").toLowerCase() : null; } catch { return null; } };
// A brand's own http site, or null (social, link-in-bio and marketplace hosts are not one).
export const siteUrl = (website) => { const h = hostOf(website); return h && !SKIP_HOST.test(h) ? new URL(website).href : null; };

// The site of a source that no adapter reads yet (kept for the tests and the older callers): active, own host, no schedule_url read by the website adapter.
export const ownSiteUrl = (s) => {
  if (!s || s.active === false || !s.website) return null;
  if (s.schedule_kind === "website" && s.schedule_url) return null; // read by adapters/website.js
  return siteUrl(s.website);
};

// A watch-list account's profile name -> a brand name: the segment (split on | • · /) that says matcha, else the one that spells the
// handle ("Marris & Melissa | Matelna Bakes" for @matelnabakes), else the first; emoji and punctuation trimmed; the handle when nothing is left.
export function brandName(acc) {
  const segs = String(acc.name || "").split(/\s*[|•·/]\s*/).map((s) => s.replace(/[^\p{L}\p{N}'’&.,!+ -]/gu, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const letters = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const h = letters(acc.handle);
  return segs.find((s) => hasMatcha(s)) || segs.find((s) => letters(s).length >= 4 && (h.includes(letters(s)) || letters(s).includes(h))) || segs[0] || acc.handle;
}

// A watch-list account with no source record -> the pseudo source its finds belong to.
export function pseudoFor(acc) {
  return {
    id: `ownsites:${slugify(acc.handle) || "account"}`, brand: brandName(acc), home_city: acc.city || "", home_state: acc.state || "",
    website: acc.website, instagram: acc.handle, tiktok: null, schedule_url: null, schedule_kind: "website", adapter: "ownsites",
    active: true, kind: "popup", category: "matcha", notes: "watch-list account read by ownsites; no record in data/sources.json",
  };
}

export const BEACONS_SITES_FILE = ".cache/beacons-sites.json"; // own-site links the Beacons reader found (beacons.js): {sites: {handle: {url, source_id, brand}}}
export function readBeaconsSites(file = BEACONS_SITES_FILE) { try { return JSON.parse(fs.readFileSync(file, "utf8")).sites || {}; } catch { return {}; } }

// The hosts a run may read: [{host, url, source, from}] with one entry per host, sources first, then watch-list accounts, then the
// own-site links read off Beacons pages. Skipped: hosts another adapter reads through an active source's schedule_url, role "host"
// accounts, and SKIP_HOST pages.
export function candidates({ sources = [], watchlist = [], beaconsSites = null } = {}) {
  const read = new Set();
  for (const s of sources) if (s.active !== false && s.schedule_url) { const h = hostOf(s.schedule_url); if (h) read.add(h); }
  const out = [], seen = new Set();
  const add = (url, source, from) => {
    const h = hostOf(url);
    if (!h || seen.has(h) || read.has(h)) return;
    seen.add(h);
    out.push({ host: h, url, source, from });
  };
  for (const s of sources) { const u = s.active === false ? null : siteUrl(s.website); if (u) add(u, s, "source"); }
  const byId = new Map(sources.map((s) => [s.id, s]));
  for (const a of watchlist) {
    if (a.status !== "watching" || a.role === "host") continue;
    const u = siteUrl(a.website);
    if (!u) continue;
    const s = (a.source_id && byId.get(a.source_id)) || null;
    if (s && s.active === false) continue;
    add(u, s || pseudoFor(a), s ? "source" : "watchlist");
  }
  for (const [handle, rec] of Object.entries(beaconsSites || {})) {
    const u = siteUrl(rec?.url);
    if (!u) continue;
    const s = (rec.source_id && byId.get(rec.source_id)) || null;
    if (s && s.active === false) continue;
    add(u, s || pseudoFor({ handle, name: rec.brand || "", website: u }), "beacons");
  }
  return out;
}

// ---- state: last read per host ------------------------------------------------------------------
export function loadState(file = STATE_FILE) {
  try { const s = JSON.parse(fs.readFileSync(file, "utf8")); return { hosts: s.hosts || {} }; } catch { return { hosts: {} }; }
}
export function saveState(state, file = STATE_FILE) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(state, null, 1)); } catch { /* cache only */ }
}

// Which hosts this run reads: the longest-unread first (never read before anything else), at most perRun, in a stable order.
export function plan(ctx = {}) {
  const list = candidates({ sources: ctx.sources || [], watchlist: ctx.watchlist || readWatchlist(), beaconsSites: ctx.beaconsSites ?? readBeaconsSites(ctx.beaconsFile) });
  const state = loadState(ctx.stateFile || STATE_FILE);
  const perRun = Math.max(1, +(ctx.perRun ?? ctx.env?.OWNSITES_HOSTS_PER_RUN ?? process.env.OWNSITES_HOSTS_PER_RUN) || HOSTS_PER_RUN);
  const at = (c) => Date.parse(state.hosts[c.host]?.read || "") || 0;
  const batch = list.slice().sort((a, b) => at(a) - at(b) || a.host.localeCompare(b.host)).slice(0, perRun);
  return { qualify: list.length, batch, perRun, pagesMax: batch.length * (PAGES_PER_HOST + 1), fromSources: list.filter((c) => c.from === "source").length, fromWatchlist: list.filter((c) => c.from === "watchlist").length, fromBeacons: list.filter((c) => c.from === "beacons").length, neverRead: list.filter((c) => !state.hosts[c.host]).length, state };
}
export const planLines = (p) => [
  `ownsites: ${p.qualify} hosts qualify (${p.fromSources} through a source, ${p.fromWatchlist} watch-list only, ${p.fromBeacons} off Beacons pages; ${p.neverRead} never read), ${p.batch.length} this run (cap ${p.perRun}), at most ${p.pagesMax} fetches (robots.txt + ${PAGES_PER_HOST} pages a host)`,
  ...p.batch.map((c) => `  ${c.host.padEnd(40)} ${c.source.brand} (${c.source.id})`),
];

function readWatchlist(file = "data/watchlist.json") {
  try { return JSON.parse(fs.readFileSync(file, "utf8")).accounts || []; } catch { return []; }
}

// Same-host links on a page whose address or text names an events page, home first, at most two.
export function eventLinks(html, pageUrl) {
  let base; try { base = new URL(pageUrl); } catch { return []; }
  const out = [];
  for (const m of String(html || "").matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    let u; try { u = new URL(decode(m[1]), base); } catch { continue; }
    if (u.host.replace(/^www\./, "") !== base.host.replace(/^www\./, "") || !/^https?:$/.test(u.protocol)) continue;
    const text = decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (!(EVENT_LINK.test(u.pathname) || /^(?:upcoming )?(?:events?|pop[\s-]?ups?|schedule|calendar|find us)$/i.test(text))) continue;
    if (/\.(?:jpe?g|png|gif|pdf|webp|svg|css|js)$/i.test(u.pathname) || u.pathname === base.pathname) continue;
    if (!out.includes(u.href)) out.push(u.href);
  }
  return out.slice(0, 2);
}

// A page's lines -> the lines inside events-type blocks (heading excluded).
export function eventBlocks(lines) {
  const blocks = [];
  // A heading is a line that stands once on the page: a menu link repeated in the header and the footer is navigation, not a section.
  const count = new Map();
  for (const l of lines) count.set(l.trim().toLowerCase(), (count.get(l.trim().toLowerCase()) || 0) + 1);
  for (let i = 0; i < lines.length; i++) {
    if (!HEADING.test(lines[i].trim()) || count.get(lines[i].trim().toLowerCase()) > 1) continue;
    const block = [];
    for (let j = i + 1; j < lines.length && block.length < BLOCK_LINES; j++) {
      const l = lines[j].trim();
      if (HEADING.test(l) || NEXT_SECTION.test(l)) break;
      block.push(l);
    }
    if (block.length) blocks.push(block);
  }
  return blocks;
}

// One page -> RawItems for a source. now is the reference day for year-less dates.
export function readOwnPage(html, source, pageUrl, now = new Date()) {
  const cc = normCountry(source.home_country) || "US"; // a source abroad reads its dates on its own clock (international lane, rung 4)
  const tz = (cc !== "US" && sourceTz(source, cc)) || tzFor({ city: source.home_city, state: source.home_state }) || "America/New_York";
  const ref = refDate(now, tz);
  const items = [], seen = new Set();
  for (const block of eventBlocks(htmlToLines(html))) {
    block.forEach((l, i) => {
      if (l.length > 300 || !findDates(l, ref).length) return;
      // The venue and the time often stand on their own lines: borrow the line before (if it has no date) and the one after (if it has none).
      const before = i > 0 && !findDates(block[i - 1], ref).length && block[i - 1].length < 120 ? block[i - 1] : "";
      const after = i + 1 < block.length && !findDates(block[i + 1], ref).length && block[i + 1].length < 120 ? block[i + 1] : "";
      const text = [before, l, after].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      // A date alone is not an event: the printed text must also carry a time of day.
      if (seen.has(text) || !TIME.test(text)) return;
      if (needsMatchaFilter(source) && !hasMatcha(text, source.brand)) return;
      seen.add(text);
      items.push({ source_url: pageUrl, text, maxAheadDays: 60, handle: source.instagram || null, source_hint: source, ...(cc !== "US" ? { hints: { country: cc } } : {}) });
    });
  }
  return items;
}

export async function discover(ctx) {
  const { fetcher, now = new Date(), cap = CAP } = ctx;
  const p = plan(ctx);
  if (!p.qualify) return skipped("no source or watch-list account has a website of its own that is not already read");
  const b = siteBudget(fetcher, name, cap);
  const items = [];
  const stats = { qualify: p.qualify, hosts: 0, pages: 0, withBlock: 0, shopify: 0, square: 0, products: 0, skipped: [] };
  const stamp = new Date(now).toISOString();
  for (const c of p.batch) {
    if (b.st.stopped || b.left() <= 0) break;
    stats.hosts++;
    const rec = { read: stamp, pages: 0, items: 0, brand: c.source.brand };
    p.state.hosts[c.host] = rec;
    const g = await gate(b, new URL(c.url).host); // robots.txt of the host as written (www and all); c.host is the bare key
    if (!g.ok) { stats.skipped.push(`${c.host}: ${g.reason}`); rec.skipped = g.reason; continue; }
    const home = await b.get(c.url);
    if (!home.ok) { rec.status = home.status || home.error || "no answer"; continue; }
    stats.pages++; rec.pages++;
    let found = readOwnPage(home.text, c.source, c.url, now);
    const shop = platform(home.text, c.url);
    if (shop) { rec.platform = shop; stats[shop]++; }
    if (shop === "shopify" && !b.st.stopped && b.left() > 0) {
      const r = await b.get(productsUrl(c.url));
      if (r.ok) {
        stats.pages++; rec.pages++;
        const pi = shopifyItems(r.text, c.source, c.url, now);
        stats.products += pi.length; rec.products = pi.length;
        found = found.concat(pi);
      }
    }
    for (const link of eventLinks(home.text, c.url)) {
      if (b.st.stopped || b.left() <= 0) break;
      const r = await b.get(link);
      if (!r.ok) continue;
      stats.pages++; rec.pages++;
      let more = readOwnPage(r.text, c.source, link, now);
      // A store's own events page has no heading of its own: every dated, timed line on it counts.
      if (!more.length && shop && isEventsPath(link)) more = readEventsPage(r.text, c.source, link, now);
      found = found.concat(more);
    }
    rec.items = found.length;
    if (found.length) stats.withBlock++;
    items.push(...found);
  }
  if (!fetcher?.noFetch && ctx.persist !== false) saveState(p.state, ctx.stateFile || STATE_FILE);
  return { items, candidates: [], leads: [], stats: { ...stats, skipped: undefined, skippedHosts: stats.skipped, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover, plan };

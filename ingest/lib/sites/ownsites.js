// A pop-up brand's own website: the "Upcoming Events" block (the Saikō Matcha House shape, found 2026-11-23: a home page with an
// "Upcoming Events" heading and dated lines such as "Nov 27, 10am-2pm: MODE, The Village District").
//
// Which hosts (rung 1 of the own-sites lane, 2026-11-29): every active source with an http `website`, and every `watching` account of
// data/watchlist.json (read here, never written) with an http `website`, when the host is not a social, link-in-bio, marketplace, form,
// payment or ticketing page (SKIP_HOST) and no active source already reads a `schedule_url` on that host (the website, ics, mato and
// eventbrite adapters). Hosts are read once each (the first record wins: sources carry a home city, watch-list accounts do not), role
// "host" accounts are left to the hosts reader (data/hosts.json, ingest/watch.js), and a watch-list account with no source record gets a
// pseudo source `ownsites:<handle>` (brand from its profile name), so its finds pass the pseudo-source matcha rule in the writer.
// Pace: at most HOSTS_PER_RUN hosts a run (OWNSITES_HOSTS_PER_RUN), the longest-unread first, none read in the last MIN_AGE_HOURS;
// `.cache/ownsites-state.json` keeps the last read per host (93 hosts on 2026-11-29 come to about 30 a day, 80 fetches). Pages read per host: the home page, a Shopify store's /products.json (rung 3, shop-events.js: products whose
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
import { tzFor, parts, zonedIso } from "../tz.js";
import { placeLine, standsOnPage, seriesRow, mergeStands, writeSeries } from "../series.js";
import { normCountry, sourceTz } from "../country.js";
import { htmlToLines, decode } from "../html.js";
import { robotsAllows } from "../fetch.js";
import { needsMatchaFilter } from "../../adapters/mato.js";
import { siteBudget, gate, skipped, hasMatcha, slugify } from "./common.js";
import { platform, productsUrl, shopifyItems, readEventsPage, isEventsPath, explicitDates } from "./shop-events.js";

export const name = "ownsites";
export const host = "own sites";

export const STATE_FILE = ".cache/ownsites-state.json";
export const HOSTS_PER_RUN = 60;        // OWNSITES_HOSTS_PER_RUN overrides
export const MIN_AGE_HOURS = 72;        // a host read this recently is not read again (rung 5: the real run found only stale schedules, so a daily re-read of every site is not worth 250 fetches)
export const PAGES_PER_HOST = 4;        // home page, a Shopify store's products.json, and two linked events pages
export const CAP = 400;                 // network fetches a run, robots.txt included (docs/LANES.md: under 400 pages a run)

// Not a brand's own site: social networks, link-in-bio pages (linktr.ee is closed to us by robots; beacons.ai has its own reader),
// marketplaces, ticketing and event hosts read elsewhere, ordering, booking, payment, forms, link shorteners, maps and newsletters.
const SKIP_HOST = /(^|\.)(instagram\.com|facebook\.com|fb\.com|tiktok\.com|threads\.net|youtube\.com|youtu\.be|x\.com|twitter\.com|pinterest\.com|snapchat\.com|spotify\.com|discord\.gg|discord\.com|twitch\.tv|linkedin\.com|linktr\.ee|beacons\.ai|linkin\.bio|hoo\.be|sprout\.link|bio\.site|lnk\.bio|tap\.bio|campsite\.bio|stan\.store|komi\.io|milkshake\.app|solo\.to|snipfeed\.co|eventbrite\.[a-z.]+|ma\.to|lu\.ma|luma\.com|partiful\.com|posh\.vip|eventeny\.com|sweatpals\.com|meetup\.com|allevents\.in|amazon\.com|a\.co|etsy\.com|shop\.app|shopmy\.us|bookshop\.org|hotplate\.com|toasttab\.com|doordash\.com|ubereats\.com|grubhub\.com|squareup\.com|sevenrooms\.com|opentable\.com|resy\.com|calendly\.com|venmo\.com|cash\.app|paypal\.com|paypal\.me|zelle\.com|ko-fi\.com|patreon\.com|gofundme\.com|forms\.gle|docs\.google\.com|google\.com|goo\.gl|tally\.so|jotform\.com|typeform\.com|tinyurl\.com|bit\.ly|wa\.me|t\.me|substack\.com|mailchi\.mp|getpie\.app|getpie\.at|apple\.com)$/i;
// Rung 4 widened the heading words: "where we'll be", "catch us", "see you at", "find us irl", "upcoming dates", "this week(end)", "this month", "tour", "residency".
const HEADING = /^(?:upcoming\s+)?(?:events?|pop[\s-]?ups?|markets?|appearances?|schedule|calendar|dates|tour|residenc(?:y|ies)|where to find us|where we(?:'|’)?(?:ll| will) be|find us(?: irl)?|catch us|see you (?:at|there|soon)|come say hi|next up|what'?s next|upcoming|this (?:week|weekend|month))(?:\s+(?:events?|pop[\s-]?ups?|dates|appearances|schedule|calendar|markets?))?\s*[:!]?$/i;
const NEXT_SECTION = /^(?:about(?: us)?|shop|contact(?: us)?|menu|faq|our story|follow us|newsletter|subscribe|sign up|past events?|previous events?|catering|private events?|book(?:ing)?|gallery|press|reviews?|testimonials?|footer|cart|policies|shipping|returns|careers|blog|journal)\s*:?$/i;
const EVENT_LINK = /(?:events?|upcoming|schedule|calendar|pop-?ups?|find-?us|markets?|appearances|where-?to-?find|locations?|visit)/i;
const BLOCK_LINES = 14;
const TIME = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\b\d{1,2}:\d{2}\b|\bnoon\b/i;
// A standing day: "every Saturday", "Saturdays", "weekly", "first Sunday of the month" (the extractor reads no date from these; they are series).
const WEEKDAY = "(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)days?";
const RECUR = new RegExp(`\\b(?:every|each)\\s+(?:other\\s+)?${WEEKDAY}|\\b(?:1st|2nd|3rd|4th|first|second|third|fourth|last)\\s+${WEEKDAY}\\s+of\\s+(?:the|every|each)\\s+month|\\b(?:sun|mon|tues|wednes|thurs|fri|satur)days\\b|\\bweekly\\b`, "i");
const WD = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const SERIES_FILE = "data/series.json";
export function readSeries(file = SERIES_FILE) { try { return JSON.parse(fs.readFileSync(file, "utf8")).series || []; } catch { return []; } }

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
  const fresh = new Date(ctx.now || Date.now()).getTime() - (ctx.minAgeHours ?? MIN_AGE_HOURS) * 3600000;
  const batch = list.filter((c) => at(c) < fresh).sort((a, b) => at(a) - at(b) || a.host.localeCompare(b.host)).slice(0, perRun);
  return { qualify: list.length, batch, perRun, pagesMax: batch.length * (PAGES_PER_HOST + 1), fromSources: list.filter((c) => c.from === "source").length, fromWatchlist: list.filter((c) => c.from === "watchlist").length, fromBeacons: list.filter((c) => c.from === "beacons").length, neverRead: list.filter((c) => !state.hosts[c.host]).length, state };
}
export const planLines = (p) => [
  `ownsites: ${p.qualify} hosts qualify (${p.fromSources} through a source, ${p.fromWatchlist} watch-list only, ${p.fromBeacons} off Beacons pages; ${p.neverRead} never read), ${p.batch.length} this run (cap ${p.perRun}), at most ${p.pagesMax} fetches (robots.txt + ${PAGES_PER_HOST} pages a host)`,
  ...p.batch.map((c) => `  ${c.host.padEnd(40)} ${c.source.brand} (${c.source.id})`),
];

function readWatchlist(file = "data/watchlist.json") {
  try { return JSON.parse(fs.readFileSync(file, "utf8")).accounts || []; } catch { return []; }
}

// Weekdays named in a recurrence line -> [0..6] (0 Sunday), the shape data/series.json uses.
export function weekdaysOf(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*days?\b/gi)) out.add(WD.indexOf(m[1].toLowerCase()));
  return [...out].filter((n) => n >= 0).sort();
}
// A standing-day line ("Overland Park Farmers Market | 8am-12pm | Every Saturday") -> a series lead for the human who keeps data/series.json,
// or null when the line names no weekday and no time, or data/series.json already has an active series of that source whose venue or
// recheck pattern the line names. Nothing is projected here: a series row needs a place a person has checked (docs/SERIES.md).
export function seriesLead(text, source, pageUrl, series = []) {
  if (!RECUR.test(text) || !TIME.test(text)) return null;
  const days = weekdaysOf(text);
  if (!days.length) return null;
  const low = text.toLowerCase();
  const known = series.find((s) => s.active !== false && s.source_id === source.id && [s.recheck?.pattern, ...String(s.venue || "").split(/[,(]/)].filter((w) => w && w.trim().length >= 4).some((w) => low.includes(w.trim().toLowerCase())));
  if (known) return null;
  return { source_id: source.id, url: pageUrl, kind: "series", found_via: "search", found_from: `ownsites:${source.id}`, weekdays: days, evidence: `${text} (weekly on ${days.map((d) => WD[d]).join(", ")}; add to data/series.json after checking the place)`.slice(0, 240) };
}

// Map links on a page -> [{text, place}]: the anchor text (often the venue) and the place the link's address carries
// (Google Maps ?q=, /place/<name>, /search/<name>, /dir/<from>/<to>, Apple Maps ?q=, ?address=), decoded, or null.
export function mapLinks(html) {
  const out = [];
  for (const m of String(html || "").matchAll(/<a\b[^>]*href=["']([^"']*(?:maps\.app\.goo\.gl|google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.apple\.com|goo\.gl\/maps)[^"']*)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
    const text = decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    let place = null;
    try {
      const u = new URL(decode(m[1]));
      const q = u.searchParams.get("q") || u.searchParams.get("query") || u.searchParams.get("address") || u.searchParams.get("daddr") || u.searchParams.get("destination");
      const seg = /\/(?:place|search|dir)\/([^/@?]+)/.exec(u.pathname);
      const raw = q || (seg ? decodeURIComponent(seg[1].split("/").pop()) : null);
      if (raw && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(raw) && !/^(?:place_id|ChI)/i.test(raw)) place = raw.replace(/\+/g, " ").replace(/\s+/g, " ").trim();
    } catch { /* not a URL */ }
    if (text || place) out.push({ text, place });
  }
  return out;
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

// A line plus a map link's place: when the text names the link's anchor text (the venue) and not the address the link carries, the
// address is appended, so the extractor has a street to read.
export function withMapPlace(text, maps) {
  const low = text.toLowerCase();
  for (const m of maps) {
    if (!m.place || m.text.length < 3 || !low.includes(m.text.toLowerCase()) || low.includes(m.place.toLowerCase())) continue;
    return `${text}, ${m.place}`;
  }
  return text;
}

// "01.09.27" on a US brand's page is January 9, 2027 (Littlefoot Matcha's pop-up list, 2027-01-01: six dates, none read). Written with
// slashes the date readers know it. Month first, so US pages only; never part of a longer number, a path or a version ("v1.2.26").
export const slashDates = (s) => String(s || "").replace(/(?<![\w./-])(0?[1-9]|1[0-2])\.(0?[1-9]|[12]\d|3[01])\.(?:20)?(2\d)(?![\w/]|\.\d)/g, "$1/$2/20$3");

// A "find us" page is mostly shop hours, so it is read as an events page only under a pop-up heading of its own ("pop ups & events").
const FIND_PATH = /\/(?:find-?us|where-?to-?find(?:-?us)?|locations?|visit(?:-?us)?)\/?$/i;
const POPUP_HEADING = /^(?:our |upcoming |next )?(?:pop[\s-]?ups?|events?)(?:\s*(?:&|and|\+|\/)\s*(?:pop[\s-]?ups?|events?|markets?))?(?: schedule| dates)?\s*:?$/i;
export const listsPopups = (pageUrl, lines) => { try { return FIND_PATH.test(new URL(pageUrl).pathname) && lines.some((l) => POPUP_HEADING.test(l.trim()) && lines.filter((x) => x === l).length === 1); } catch { return false; } };

// One page -> RawItems for a source. now is the reference day for year-less dates. opts.series: data/series.json rows (recurrence lines
// become series leads in opts.leads, when given). A page whose address says events, pop-ups, schedule or calendar is read line by line
// when it has no events heading of its own (a list, a table or cards on a dedicated page; the Shopify page body has no heading).
export function readOwnPage(html, source, pageUrl, now = new Date(), opts = {}) {
  const cc = normCountry(source.home_country) || "US"; // a source abroad reads its dates on its own clock (international lane, rung 4)
  if (cc === "US") html = slashDates(html);
  const tz = (cc !== "US" && sourceTz(source, cc)) || tzFor({ city: source.home_city, state: source.home_state }) || "America/New_York";
  const ref = refDate(now, tz);
  const items = [], seen = new Set(), maps = mapLinks(html);
  const lines = htmlToLines(html);
  const addLead = (l) => { const lead = seriesLead(l, source, pageUrl, opts.series || []); if (lead && !opts.leads.some((x) => x.evidence === lead.evidence)) opts.leads.push(lead); };
  for (const block of eventBlocks(lines)) {
    const used = new Set(); // a neighbour line travels with one dated line only
    block.forEach((l, i) => {
      if (l.length > 300) return;
      // An explicit date only ("Nov 28", "11/28"): a bare weekday on a brand page is store hours or a standing day ("monday - friday 10am - 4pm"), never one event.
      if (!explicitDates(l, ref).length) { if (opts.leads) addLead(l); return; }
      // The venue and the time often stand on their own lines: borrow the line before (if it has no date) and the one after (if it has none).
      const free = (j) => j >= 0 && j < block.length && !used.has(j) && !explicitDates(block[j], ref).length && block[j].length < 120;
      const before = free(i - 1) ? block[i - 1] : "", after = free(i + 1) ? block[i + 1] : "";
      const text = withMapPlace([before, l, after].filter(Boolean).join(" ").replace(/\s+/g, " ").trim(), maps);
      // A date alone is not an event: the printed text must also carry a time of day.
      if (seen.has(text) || !TIME.test(text)) return;
      if (needsMatchaFilter(source) && !hasMatcha(text, source.brand)) return;
      seen.add(text);
      if (before) used.add(i - 1);
      if (after) used.add(i + 1);
      items.push({ source_url: pageUrl, text, maxAheadDays: 60, handle: source.instagram || null, source_hint: source, ...(cc !== "US" ? { hints: { country: cc } } : {}) });
    });
  }
  if (!items.length && (isEventsPath(pageUrl) || listsPopups(pageUrl, lines))) {
    for (const it of readEventsPage(html, source, pageUrl, now)) {
      const text = withMapPlace(it.text, maps);
      if (seen.has(text) || (needsMatchaFilter(source) && !hasMatcha(text, source.brand))) continue;
      seen.add(text);
      items.push({ ...it, text, ...(cc !== "US" ? { hints: { country: cc } } : {}) });
    }
    if (opts.leads) for (const l of lines) if (l.length <= 300 && !explicitDates(l, ref).length) addLead(l);
  }
  return items;
}

// A brand site that draws its schedule from its own public JSON (Hami Cafe, 2026-12-24): `calendar_url` on its data/sources.json record.
// Only an address on the brand's own host is read, and only when that host's robots.txt allows the path (discover asks first).
export function calendarUrl(source, siteHost) {
  const u = source?.calendar_url, h = hostOf(u);
  return h && h === String(siteHost || hostOf(source.website) || "").replace(/^www\./, "").toLowerCase() && !SKIP_HOST.test(h) ? u : null;
}
const NOT_A_STOP = /\b(?:private|closed|no service|day off|staff|cancel+ed|tentative|hold|tbd|tba)\b/i;
const CAL_AHEAD_DAYS = 60; // the same reach as a page's dated lines (maxAheadDays)
// Calendar JSON (the Google Calendar shape: {events|items: [{summary, location, start: {dateTime|date, timeZone}, end}]}, or the bare list)
// -> RawItems. An entry needs a printed start and a street or a named place; cancelled, private and closed entries are left out. Every
// field is the entry's own; the text keeps its words, so the publish gate and a reader can check it.
export function readCalendarJson(json, source, pageUrl, now = new Date()) {
  let j; try { j = typeof json === "string" ? JSON.parse(json) : json; } catch { return []; }
  const list = Array.isArray(j) ? j : j?.events || j?.items;
  if (!Array.isArray(list)) return [];
  const t0 = new Date(now).getTime(), out = [], seen = new Set();
  for (const e of list.slice(0, 500)) {
    const start = e?.start?.dateTime || e?.start?.date || (typeof e?.start === "string" ? e.start : null);
    const end = e?.end?.dateTime || (typeof e?.end === "string" ? e.end : null);
    const summary = String(e?.summary || e?.title || "").replace(/\s+/g, " ").trim(), location = String((typeof e?.location === "string" && e.location) || "").replace(/\s+/g, " ").trim();
    if (!/^20\d\d-\d\d-\d\d(?:$|T\d\d:\d\d)/.test(start || "") || Number.isNaN(Date.parse(start)) || !summary || !location) continue;
    if (e.status === "cancelled" || e.visibility === "private" || NOT_A_STOP.test(summary)) continue;
    const ms = Date.parse(start), day = !/T/.test(start);
    if (ms < t0 - 86400000 || ms > t0 + CAL_AHEAD_DAYS * 86400000) continue;
    const at = placeLine(location);
    const tz = e.start?.timeZone || tzFor({ city: at?.city || source.home_city, state: at?.state || source.home_state }) || "America/New_York";
    // The writer keeps local time with its offset: a UTC stamp is turned into the entry's own zone.
    const local = (v) => { const p = parts(tz, Date.parse(v)); return zonedIso(tz, p.y, p.mo, p.d, p.h, p.mi); };
    const [y, mo, d] = start.slice(0, 10).split("-").map(Number);
    const iso = day ? zonedIso(tz, y, mo, d, 0, 0) : local(start);
    const brand = String(source.brand || "").split(/\s+/)[0].toLowerCase();
    // The location's own name for the place ("Modera Germantown, 1420 Adams St, ..."), else the entry's name when it is not the event's title.
    const venue = at ? at.venue || (/\sx\s|&/i.test(summary) ? at.address : summary) : location.split(",")[0];
    const title = brand && summary.toLowerCase().includes(brand) ? summary : `${source.brand} at ${summary}`;
    const key = `${iso}|${location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      source_url: pageUrl, text: `${summary}, ${location}, ${start}${end ? ` to ${end}` : ""}`, noRelative: true, handle: source.instagram || null, source_hint: source,
      evidence: [new URL("/", pageUrl).href],
      hints: { start: iso, end: !day && end && Date.parse(end) > ms ? local(end) : null, all_day: day, title, venue, address: at?.address || null, city: at?.city || null, state: at?.state || null, tz },
    });
  }
  return out;
}

// The weekly stands a brand's own page prints ("OLD TOWN TUSTIN FARMERS MARKET / SATURDAYS 9AM - 1PM / 245 El Camino Real, Tustin, CA") ->
// rows for data/series.json. An events page or an events-type block may leave the city to the brand's record; the rest of a page may not.
export function weeklyRows(html, source, pageUrl, now = new Date()) {
  if ((normCountry(source.home_country) || "US") !== "US") return [];
  if (needsMatchaFilter(source) || source.kind === "festival") return []; // a host's or an organizer's week is not a matcha stand
  // The writer keeps matcha rows only: the page (its title and description too) or the brand must say matcha, and a brand whose name does
  // not carries the word as its menu, as its page does.
  const named = hasMatcha(source.brand);
  if (!named && !hasMatcha(html)) return [];
  const lines = htmlToLines(html);
  const found = [...(isEventsPath(pageUrl) || /\/(?:find|location|visit|where)[^/]*\/?$/i.test(pageUrl) ? standsOnPage(lines, source, { inBlock: true }) : []), ...eventBlocks(lines).flatMap((b) => standsOnPage(b, source, { inBlock: true })), ...standsOnPage(lines, source)];
  const rows = [], list = [];
  for (const s of found) { const r = seriesRow({ ...s, menu: named ? [] : ["matcha"] }, source, pageUrl, now); if (mergeStands(list, [r], {}).added.length) rows.push(r); }
  return rows;
}

export async function discover(ctx) {
  const { fetcher, now = new Date(), cap = CAP } = ctx;
  const p = plan(ctx);
  if (!p.qualify) return skipped("no source or watch-list account has a website of its own that is not already read");
  const b = siteBudget(fetcher, name, cap);
  const items = [], leads = [], weekly = [];
  // Weekly rows go to data/series.json on a real run only (a dry run, a test's own state file and --no-fetch write nothing).
  const seriesFile = ctx.seriesFile || ((ctx.stateFile || STATE_FILE) === STATE_FILE ? SERIES_FILE : null);
  const series = ctx.series || readSeries();
  const stats = { qualify: p.qualify, hosts: 0, pages: 0, withBlock: 0, shopify: 0, square: 0, products: 0, skipped: [] };
  const stamp = new Date(now).toISOString();
  // A host that answers 403 or 429 is skipped for the run, not the run stopped: the other hosts are other sites (the shared budget's
  // stop is per site; the 2026-11-29 dry run lost 33 hosts to one store's 403 before this).
  let last = null;
  const unblock = () => { if (b.st.stopped && last) { last.status = b.st.stopped; stats.skipped.push(`${last.host}: HTTP ${b.st.stopped}`); stats.blocked = (stats.blocked || 0) + 1; } b.st.stopped = null; };
  for (const c of p.batch) {
    unblock();
    if (b.left() <= 0) break;
    stats.hosts++;
    const rec = { read: stamp, pages: 0, items: 0, brand: c.source.brand };
    p.state.hosts[c.host] = rec;
    last = { host: c.host, get status() { return rec.status; }, set status(v) { rec.status = v; } };
    const g = await gate(b, new URL(c.url).host); // robots.txt of the host as written (www and all); c.host is the bare key
    if (!g.ok) { stats.skipped.push(`${c.host}: ${g.reason}`); rec.skipped = g.reason; continue; }
    const home = await b.get(c.url);
    if (!home.ok) { rec.status = home.status || home.error || "no answer"; continue; }
    stats.pages++; rec.pages++;
    let found = readOwnPage(home.text, c.source, c.url, now, { leads, series });
    weekly.push(...weeklyRows(home.text, c.source, c.url, now));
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
      found = found.concat(readOwnPage(r.text, c.source, link, now, { leads, series }));
      weekly.push(...weeklyRows(r.text, c.source, link, now));
    }
    const cal = calendarUrl(c.source, c.host);
    if (cal && !b.st.stopped && b.left() > 0) {
      const at = new URL(cal), ok = robotsAllows(g.rules || [], at.pathname + at.search); // the host's robots.txt, read above
      const r = ok ? await b.get(cal) : { ok: false };
      if (r.ok) {
        const ci = readCalendarJson(r.text, c.source, cal, now);
        stats.pages++; rec.pages++; rec.calendar = ci.length;
        found = found.concat(ci);
      } else rec.calendar = ok ? `HTTP ${r.status || r.error || "no answer"}` : "robots.txt";
    }
    rec.items = found.length;
    if (found.length) stats.withBlock++;
    items.push(...found);
  }
  unblock();
  if (!fetcher?.noFetch && ctx.persist !== false) saveState(p.state, ctx.stateFile || STATE_FILE);
  const onFile = seriesFile ? readSeries(seriesFile) : [...series];
  const w = mergeStands(onFile, weekly);
  if (seriesFile && (w.added.length || w.confirmed.length) && !fetcher?.noFetch && ctx.persist !== false) writeSeries(onFile, seriesFile);
  return { items, candidates: [], leads, weekly: w.added, stats: { ...stats, series: leads.length, weeklyAdded: w.added.length, weeklyConfirmed: w.confirmed.length, skipped: undefined, skippedHosts: stats.skipped, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover, plan };

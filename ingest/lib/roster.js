// The pop-up roster (docs/ROSTER.md): one row per account behind pop-ups (a brand that pops up, a host, a market, a venue, an organizer),
// with every channel we may check it through and when each was last checked. Pure functions: no network, no file writes (ingest/roster.js
// reads and writes the files and runs the finders).
//
// Owner's design, 2026-12-05: "We need a repeatable daily pop up looker upper based on the account names that is associated with the pop up
// and a database and running list to constantly check and grow from as we find new ones too. so 1. find new 2. always check the old ones".
// "Always check the old ones" is ingest/roster.js --check (no model, the daily run's roster-check step). "Find new" is the scheduled sweep
// (a model task, C:\Users\swoly_uygf8xn\.claude\scheduled-tasks\matcha-popup-roster-daily\SKILL.md) that hands its finds to --apply.
import { TRIANGLE_CITIES, TRIANGLE_STATE, slug as handleSlug } from "./watchlist.js";
import { findDates, refDate } from "./extract.js";
import { siteUrl } from "./sites/ownsites.js";

export const FILE = "data/roster.json";
export const SWEEP_DIR = "data/sweeps";
export const SWEEP_LOG = "data/sweeps/log.md";

export const KINDS = ["brand", "host", "market", "venue", "organizer"];
export const STATUSES = ["active", "quiet", "unreadable", "dropped", "candidate"];
// mention, dm, intake and tray: the doors of ingest/mentions.js (docs/STORY-MENTIONS.md): the account tagged @matcha.map.app, a flyer of its
// was sent to us by direct message or through the site's form, or a person's story screenshot showed it (the tray).
export const HOW_FOUND = ["hashtag", "host lineup", "mention", "market page", "own site", "hand", "watch list", "finder", "sweep", "dm", "intake", "tray", "connected"];
// Channels. Read by --check: ownsite (ingest/lib/sites/ownsites.js), linktree and beacons (sites/linktree.js; linktr.ee's robots.txt shuts
// us out, so a Linktree channel answers "blocked by robots.txt" until that changes), luma (the host-published ICS only, adapters/ics.js),
// mato (adapters/mato.js), venue_page (adapters/website.js), market_page (sites/markets.js, vendor roster and dates on one page), ics
// (adapters/ics.js). Never read here: graph (the hourly watch reads Instagram through the Graph API; this file never calls it), eventbrite
// (the eventbrite-api finder in npm run discover; Eventbrite is never crawled), tiktok (never opened).
export const CHANNELS = ["graph", "ownsite", "linktree", "beacons", "luma", "eventbrite", "mato", "venue_page", "market_page", "ics", "tiktok"];
export const CHECKED_HERE = new Set(["ownsite", "linktree", "beacons", "luma", "mato", "venue_page", "market_page", "ics"]);
export const LEFT_TO = { graph: "the hourly watch (Graph API)", eventbrite: "the eventbrite-api finder (npm run discover)", tiktok: "never opened" };

// Hosts no roster read ever touches (owner's hard rule): Meta and TikTok, their image CDNs and short links.
export const FORBIDDEN_HOST = /(^|\.)(instagram\.com|facebook\.com|fb\.com|fb\.me|threads\.net|tiktok\.com|cdninstagram\.com|fbcdn\.net|instagr\.am|m\.me|messenger\.com)$/i;
export const hostOf = (u) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, "").toLowerCase() : ""; } catch { return ""; } };
export const forbidden = (u) => FORBIDDEN_HOST.test(hostOf(u));

// Cadence: a due account's checked channels are read once a day (20 h, so a 06:30 run and a 13:00 run on consecutive days both count);
// a dropped account once a month.
export const DAILY_HOURS = 20;
// A dropped row's pages are read weekly (Triangle fix 3, 2026-12-12; was every 30 days): organizers dropped by the watch's matcha rule post their
// vendor lists a week or two ahead, so a monthly read missed a whole holiday season.
export const DROPPED_DAYS = 7;

// ---- metros ---------------------------------------------------------------------------------------------------------------------------
// The Triangle, then the 25 largest US metropolitan areas (Census 2023 MSA estimates; the Bay Area counts San Jose with San Francisco).
// An account belongs to the nearest metro centre within that metro's radius. The Triangle wins inside its radius or by its city list.
export const TRIANGLE = { id: "triangle", name: "NC Triangle", lat: 35.87, lng: -78.8, km: 40, cities: [...TRIANGLE_CITIES, "Garner", "Fuquay-Varina", "Hillsborough", "Pittsboro", "Knightdale", "Rolesville", "Wendell", "Clayton", "Zebulon", "Research Triangle Park", "RTP"] };
export const METROS = [
  ["new-york", "New York", 40.7128, -74.006, 60], ["los-angeles", "Los Angeles", 34.0522, -118.2437, 70], ["chicago", "Chicago", 41.8781, -87.6298, 60],
  ["dallas", "Dallas-Fort Worth", 32.8, -97.05, 60], ["houston", "Houston", 29.7604, -95.3698, 60], ["atlanta", "Atlanta", 33.749, -84.388, 60],
  ["washington", "Washington DC", 38.9072, -77.0369, 50], ["philadelphia", "Philadelphia", 39.9526, -75.1652, 50], ["miami", "Miami", 25.95, -80.2, 90],
  ["phoenix", "Phoenix", 33.4484, -112.074, 60], ["boston", "Boston", 42.3601, -71.0589, 50], ["riverside", "Riverside-San Bernardino", 33.9806, -117.3755, 50],
  ["bay-area", "San Francisco Bay Area", 37.6, -122.2, 70], ["detroit", "Detroit", 42.3314, -83.0458, 50], ["seattle", "Seattle", 47.6062, -122.3321, 50],
  ["minneapolis", "Minneapolis-St. Paul", 44.9778, -93.265, 45], ["tampa", "Tampa Bay", 27.9506, -82.4572, 50], ["san-diego", "San Diego", 32.7157, -117.1611, 45],
  ["denver", "Denver", 39.7392, -104.9903, 50], ["orlando", "Orlando", 28.5383, -81.3792, 45], ["charlotte", "Charlotte", 35.2271, -80.8431, 45],
  ["baltimore", "Baltimore", 39.2904, -76.6122, 35], ["st-louis", "St. Louis", 38.627, -90.1994, 45], ["san-antonio", "San Antonio", 29.4241, -98.4936, 45],
  ["austin", "Austin", 30.2672, -97.7431, 45],
].map(([id, name, lat, lng, km]) => ({ id, name, lat, lng, km }));
export const METRO_IDS = ["triangle", ...METROS.map((m) => m.id)];
export const metroName = (id) => (id === "triangle" ? TRIANGLE.name : METROS.find((m) => m.id === id)?.name || id);

const rad = (d) => (d * Math.PI) / 180;
export function km(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const low = (s) => String(s || "").trim().toLowerCase();

// {city, state, lat?, lng?} -> metro id, "other" (a place outside the 26) or "unknown" (no place at all).
export function metroOf(p = {}) {
  const pt = Number.isFinite(+p.lat) && Number.isFinite(+p.lng) && p.lat !== null && p.lng !== null ? { lat: +p.lat, lng: +p.lng } : null;
  if (String(p.state || "").toUpperCase() === TRIANGLE_STATE && TRIANGLE.cities.some((c) => low(c) === low(p.city))) return "triangle";
  if (!pt) return p.city || p.state ? "other" : "unknown";
  if (km(pt, TRIANGLE) <= TRIANGLE.km) return "triangle";
  let best = null;
  for (const m of METROS) { const d = km(pt, m); if (d <= m.km && (!best || d < best.d)) best = { id: m.id, d }; }
  return best ? best.id : "other";
}

// The five metros of the sweep's rotation for a day (25 metros, five a day, so each comes round every five days); the Triangle is every day.
export function rotation(day = new Date()) {
  const d = Math.floor(Date.parse(String(day).length === 10 ? `${day}T12:00:00Z` : new Date(day).toISOString()) / 86400000);
  const i = ((d % 5) + 5) % 5;
  return METROS.slice(i * 5, i * 5 + 5).map((m) => m.id);
}

// ---- channels -------------------------------------------------------------------------------------------------------------------------
// Short links, app links, map links and ordering pages ownsites.js does not already skip (seen on Triangle rows, 2026-12-05).
const NOT_A_SITE = /(^|\.)(g\.co|onelink\.to|shor\.by|order\.online|clover\.com|tap\.link|msha\.ke|direct\.me|flowcode\.com|later\.com|maps\.app\.goo\.gl|qrco\.de|rebrand\.ly|cutt\.ly|lnk\.to|smarturl\.it|untappd\.com|yelp\.com|tripadvisor\.com|ezcater\.com|grubhub\.com|seamless\.com|postmates\.com|chownow\.com|spoton\.com|popmenu\.com|menufy\.com)$/i;
// A URL -> the channel it is, or null. role: "brand" (a website is the brand's own site) or a host kind (a page is the host's events page).
export function channelOf(url, role = "brand") {
  const h = hostOf(url);
  if (!h || forbidden(url)) return null;
  let p = "";
  try { p = new URL(url).pathname.toLowerCase(); } catch { return null; }
  if (h === "linktr.ee") return { type: "linktree", url };
  if (h === "beacons.ai") return { type: "beacons", url };
  if (h === "api.lu.ma" && p.startsWith("/ics")) return { type: "luma", url: null, ics: url };
  if (h === "luma.com" || h === "lu.ma") return /^\/(discover|explore|user|signin)/.test(p) || p === "/" ? null : { type: "luma", url, ics: null };
  if (/(^|\.)eventbrite\.[a-z.]+$/.test(h)) return /^\/o\//.test(p) ? { type: "eventbrite", url } : null;
  if (h === "ma.to") { const m = /^\/venue\/([a-z0-9._-]+)/i.exec(p); return m ? { type: "mato", url: `https://ma.to/venue/${m[1]}`, slug: m[1] } : null; }
  if (/\.ics(\?|$)/i.test(url) || /[?&]ical=1/i.test(url)) return { type: "ics", url };
  if (!siteUrl(url) || NOT_A_SITE.test(h)) return null; // a social, link-in-bio, marketplace, ticketing, form, payment or short-link page: not an own site
  if (role === "market") return { type: "market_page", url };
  // A home page is read by the own-site reader (its "Upcoming events" block and the events pages it links), whoever owns it; a host's
  // own events or calendar page by the page reader (every line with an explicit date, matcha pop-ups only).
  if (role !== "brand" && p.replace(/\/+$/, "") !== "") return { type: "venue_page", url };
  return { type: "ownsite", url };
}

// A channel's key in row.channels is its type; a second channel of the same type with another URL (an organizer's two market pages,
// added by --apply) is keyed "<type>#2", "<type>#3". channelType gives the type of a key.
export const channelType = (k) => String(k).split("#")[0];
const sameUrl = (u) => String(u || "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

// Add a channel to a row (first value wins; a later one only fills blanks: an ICS URL onto a Luma page, say). Returns true when it changed.
// multi (the sweep's --apply): a channel of a type the row already has, with another URL, is added beside it instead of being dropped.
export function addChannel(row, ch, from = null, { multi = false } = {}) {
  if (!ch || !CHANNELS.includes(ch.type)) return false;
  row.channels = row.channels || {};
  const have = row.channels[ch.type];
  const { type, ...rest } = ch;
  // One URL, one channel: a page already read through another channel is not read twice.
  const same = sameUrl;
  if (multi && have && ch.url && have.url && same(have.url) !== same(ch.url)) {
    const keys = Object.keys(row.channels).filter((k) => channelType(k) === type);
    const hit = keys.find((k) => row.channels[k]?.url && same(row.channels[k].url) === same(ch.url));
    if (hit) { let changed = false; for (const [k, v] of Object.entries(rest)) if (v != null && row.channels[hit][k] == null) { row.channels[hit][k] = v; changed = true; } return changed; }
    if (Object.values(row.channels).some((c) => c && c.url && same(c.url) === same(ch.url))) return false;
    let n = 2;
    while (row.channels[`${type}#${n}`]) n++;
    row.channels[`${type}#${n}`] = { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null)), ...(from ? { from } : {}), last_checked: null };
    return true;
  }
  if (!have && ch.url && Object.values(row.channels).some((c) => c && c.url && same(c.url) === same(ch.url))) return false;
  if (!have) { row.channels[type] = { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null)), ...(from ? { from } : {}), last_checked: null }; return true; }
  let changed = false;
  for (const [k, v] of Object.entries(rest)) if (v != null && have[k] == null) { have[k] = v; changed = true; }
  return changed;
}

// The channels --check reads on a row: CHECKED_HERE, with a URL it may open (a Luma calendar only through its ICS). Each is
// {key (its key in row.channels), type, ...the channel}.
export function readable(row) {
  return Object.entries(row.channels || {}).map(([k, c]) => [k, channelType(k), c]).filter(([, t, c]) => CHECKED_HERE.has(t) && c && !c.off && (t === "luma" ? !!c.ics : !!c.url) && !forbidden(t === "luma" ? c.ics : c.url)).map(([k, t, c]) => ({ ...c, key: k, type: t }));
}

// ---- rows -----------------------------------------------------------------------------------------------------------------------------
const day = (iso) => (iso ? String(iso).slice(0, 10) : null);
export const keyOf = (h) => String(h || "").replace(/^@/, "").trim().toLowerCase();

const WATCH_STATUS = { watching: "active", quiet: "quiet", unreadable: "unreadable", dropped: "dropped", candidate: "candidate" };
const MARKET_WORDS = /\b(market|markets|mkt|bazaar|fair|flea|makers|craft|night ?market|farmers)\b/i;
const VENUE_WORDS = /\b(food ?hall|brew|brewing|brewery|taproom|cafe|café|coffee|tea house|hall|yard|hotel|gallery|museum|library|bakery|bakehouse)\b/i;

// The roster kind of a host by its name: a market, a venue, else a host.
export const hostKind = (name, handle = "") => (MARKET_WORDS.test(`${name} ${handle}`) ? "market" : VENUE_WORDS.test(`${name} ${handle}`) ? "venue" : "host");

// watch-list found_via (and found_from) -> how_found.
export function howFound(acc) {
  const v = acc.found_via, f = String(acc.found_from || "");
  if (v === "hashtag") return "hashtag";
  if (v === "mention") return /^@/.test(f) ? "host lineup" : "mention";
  if (v === "seed" || v === "manual") return "hand";
  if (v === "shop") return "watch list";
  if (v === "sweep") return "sweep";
  if (v === "dm" || v === "intake" || v === "tray" || v === "connected") return v;
  if (/^markets?\b|marketspread/i.test(f)) return "market page";
  if (/ownsites|beacons|linktree/i.test(f)) return "own site";
  if (v === "search") return "finder";
  return "watch list";
}

export function newRow(o = {}, now = new Date()) {
  return {
    handle: keyOf(o.handle), name: o.name || o.handle, kind: KINDS.includes(o.kind) ? o.kind : "brand", platform: o.platform || "instagram",
    metro: o.metro || metroOf(o), city: o.city || null, state: o.state || null,
    how_found: HOW_FOUND.includes(o.how_found) ? o.how_found : "hand", found_on: o.found_on || day(new Date(now).toISOString()), found_from: o.found_from || null,
    channels: {}, graph_readable: o.graph_readable ?? null, last_event_found: o.last_event_found || null, events_found: o.events_found || 0,
    status: STATUSES.includes(o.status) ? o.status : "candidate", ...(o.quiet_since ? { quiet_since: o.quiet_since } : {}), ...(o.dropped_reason ? { dropped_reason: o.dropped_reason } : {}),
    source_id: o.source_id || null, from: [], notes: o.notes || "",
  };
}

const addFrom = (row, f) => { if (!row.from.includes(f)) row.from.push(f); };
const fill = (row, k, v) => { if (v != null && v !== "" && (row[k] == null || row[k] === "")) { row[k] = v; return true; } return false; };

// The watch's own state onto a row (every sync): status, graph readability, the graph channel's last read, quiet and dropped reasons.
export function applyWatch(row, acc) {
  if (!acc) return;
  row.watch_status = acc.status;
  // A status set by hand (row.hand.status, with its why) wins over the watch's: a market organizer the watch dropped for "no matcha in
  // its last posts" is still an account behind pop-ups.
  const st = row.hand?.status && STATUSES.includes(row.hand.status) ? row.hand.status : WATCH_STATUS[acc.status] || "candidate";
  row.status = st;
  if (st === "quiet") row.quiet_since = row.quiet_since || day(acc.last_post_with_popup || acc.first_seen); else delete row.quiet_since;
  if (st === "dropped") row.dropped_reason = String(acc.notes || acc.graph_error || "dropped by the watch").slice(0, 160); else delete row.dropped_reason;
  if (acc.platform === "instagram") {
    row.graph_readable = acc.status === "unreadable" ? false : acc.graph_checked_at && !acc.graph_error ? true : acc.graph_checked_at ? true : null;
    addChannel(row, { type: "graph" });
    row.channels.graph.readable = row.graph_readable;
    row.channels.graph.last_checked = acc.graph_checked_at || null;
    row.channels.graph.by = LEFT_TO.graph;
    if (acc.graph_error) row.channels.graph.last_status = String(acc.graph_error).slice(0, 120); else delete row.channels.graph.last_status;
  } else if (acc.platform === "tiktok") {
    addChannel(row, { type: "tiktok", handle: acc.handle });
    row.channels.tiktok.by = LEFT_TO.tiktok;
  }
  if (acc.last_post_with_popup && (!row.last_event_found || day(acc.last_post_with_popup) > row.last_event_found) && acc.hits > 0) row.last_event_found = day(acc.last_post_with_popup);
}

// sync(roster, data) -> {added, updated}: every account of the watch list, hosts.json, sources.json and the brand-socials records gets a
// row (keyed by handle; a source with no Instagram handle by its source id, platform "web"), the watch's state is copied onto every row
// that has a watch-list account, and channels are added from every record. Hand-set fields (name, kind, notes, a channel's "off") are
// never overwritten: a sync only fills blanks, so a row checked by hand stays as it was set. Nothing is removed.
export function sync(roster, { watchlist = [], hosts = [], sources = [], socials = [], events = [], placeOf = () => null, now = new Date() } = {}) {
  const rows = roster.accounts || (roster.accounts = []);
  // A placeholder key merged into a real row (merged_keys) finds that row, so its source does not seed the placeholder again.
  const by = rowIndex(rows);
  let added = 0, updated = 0;
  const get = (handle, seed) => {
    const k = keyOf(handle);
    if (!k) return null;
    let r = by.get(k);
    if (!r) { r = newRow({ ...seed, handle: k }, now); rows.push(r); by.set(k, r); added++; }
    return r;
  };
  const place = (r, o) => {
    let ch = false;
    if (!r.city && o.city) { r.city = o.city; r.state = o.state || r.state; ch = true; }
    if (r.lat == null && o.lat != null) { r.lat = o.lat; r.lng = o.lng; ch = true; }
    if (r.lat == null && r.city) { const p = placeOf(r.city, r.state); if (p) { r.lat = p.lat; r.lng = p.lng; ch = true; } }
    const m = metroOf(r);
    if (m !== r.metro) { r.metro = m; ch = true; }
    return ch;
  };
  const hostsBy = new Map(hosts.filter((h) => h.handle).map((h) => [keyOf(h.handle), h]));
  const srcById = new Map(sources.map((s) => [s.id, s]));
  // 1. The watch list: every account, every status.
  for (const a of watchlist) {
    if (!a.handle || !["instagram", "tiktok"].includes(a.platform)) continue;
    const k = a.platform === "tiktok" ? keyOf(a.handle) : keyOf(a.handle);
    const exists = by.get(k);
    if (exists && a.platform === "tiktok" && exists.platform === "instagram") { addChannel(exists, { type: "tiktok", handle: a.handle }, "data/watchlist.json"); continue; }
    const host = hostsBy.get(k);
    const isNew = !by.has(k);
    const kind = a.role === "host" ? hostKind(a.name || host?.name || "", a.handle) : a.found_via === "shop" ? "venue" : srcById.get(a.source_id)?.kind === "venue" ? "venue" : srcById.get(a.source_id)?.kind === "organizer" ? "organizer" : "brand";
    const r = get(a.handle, { name: a.name || host?.name || a.handle, kind, platform: a.platform, city: a.city, state: a.state, lat: a.lat, lng: a.lng, how_found: howFound(a), found_on: day(a.first_seen), found_from: a.found_from, source_id: a.source_id });
    const before = JSON.stringify(r);
    addFrom(r, "watchlist");
    fill(r, "source_id", a.source_id);
    fill(r, "name", a.name);
    fill(r, "quote", a.quote); // the caption line that named a mention candidate popping up (watchlist.js addPopupMentions)
    applyWatch(r, a);
    place(r, a);
    const role = r.kind;
    if (a.schedule_url) addChannel(r, channelOf(a.schedule_url, a.schedule_kind === "ics" ? "ics" : role === "brand" ? "brand" : role), "data/watchlist.json");
    if (a.website && !(role !== "brand" && a.schedule_url)) addChannel(r, channelOf(a.website, role), "data/watchlist.json");
    const mv = /mato_venue=([a-z0-9._-]+)/i.exec(a.notes || "");
    if (mv) addChannel(r, { type: "mato", url: `https://ma.to/venue/${mv[1]}`, slug: mv[1] }, "data/watchlist.json");
    if (!isNew && JSON.stringify(r) !== before) updated++;
  }
  // 2. Hosts (hand-kept): every one is a host-kind row with its events page.
  for (const h of hosts) {
    if (!h.handle) continue;
    const r = get(h.handle, { name: h.name, kind: hostKind(h.name, h.handle), city: h.city, state: h.state, how_found: "hand", found_on: h.checked || null, found_from: h.source_url || h.website });
    addFrom(r, "hosts");
    fill(r, "name", h.name);
    if (r.kind === "brand") r.kind = hostKind(h.name, h.handle); // a host is never a brand
    fill(r, "address", h.address);
    place(r, h);
    if (h.schedule_url) addChannel(r, channelOf(h.schedule_url, h.schedule_kind === "ics" ? "ics" : r.kind), "data/hosts.json");
    else if (h.website) addChannel(r, channelOf(h.website, r.kind), "data/hosts.json");
  }
  // 3. Sources (brand records): their own site, their finder page, their schedule page.
  // A source with no Instagram handle of its own whose brand-socials record proved one is that account's row, not a second "web" row.
  const igOfSource = new Map(socials.filter((b) => b.source_id && b.channels?.instagram?.value).map((b) => [b.source_id, b.channels.instagram.value]));
  // So is a source whose own site is the site an Instagram account on the watch list links (littlefoot-matcha and @littlefootmatcha).
  const siteKey = (u) => (siteUrl(u) ? hostOf(u) : "");
  const igBySite = new Map();
  for (const a of watchlist) if (a.platform === "instagram" && siteKey(a.website) && a.status !== "dropped") igBySite.set(siteKey(a.website), igBySite.has(siteKey(a.website)) ? null : a.handle);
  for (const s of sources) {
    const handle = s.instagram || igOfSource.get(s.id) || rows.find((x) => x.source_id === s.id)?.handle || by.get(s.id)?.handle || (siteKey(s.website) && igBySite.get(siteKey(s.website))) || s.id;
    const r = get(handle, { name: s.brand, kind: s.kind === "venue" ? "venue" : s.kind === "organizer" ? "organizer" : "brand", platform: s.instagram ? "instagram" : "web", city: s.home_city, state: s.home_state, how_found: "hand", found_on: s.added || null, found_from: s.website || s.schedule_url || "data/sources.json", source_id: s.id, status: s.active === false ? "dropped" : "active", dropped_reason: s.active === false ? "source inactive in data/sources.json" : null });
    addFrom(r, "sources");
    fill(r, "source_id", s.id);
    if (!r.watch_status && !s.instagram) { r.status = s.active === false ? "dropped" : r.status === "dropped" ? "dropped" : r.status; if (s.active === false) r.dropped_reason = "source inactive in data/sources.json"; }
    place(r, { city: s.home_city, state: s.home_state });
    if (s.schedule_url) addChannel(r, channelOf(s.schedule_url, s.schedule_kind === "ics" ? "ics" : "brand"), "data/sources.json");
    if (s.website) addChannel(r, channelOf(s.website, "brand"), "data/sources.json");
    if (s.tiktok) addChannel(r, { type: "tiktok", handle: s.tiktok }, "data/sources.json");
  }
  // 4. Brand-socials records (tools/brand-socials.js): every channel a brand has proved.
  for (const b of socials) {
    const ig = b.channels?.instagram?.value;
    const src = b.source_id ? srcById.get(b.source_id) : null;
    const handle = ig || src?.instagram || b.source_id || b.id;
    const r = by.get(keyOf(handle)) || (b.source_id && rows.find((x) => x.source_id === b.source_id)) || get(handle, { name: b.brand, kind: "brand", platform: ig ? "instagram" : "web", city: b.city, state: b.state, how_found: "hand", found_from: "data/brand-socials.json", source_id: b.source_id });
    addFrom(r, "brand-socials");
    place(r, { city: b.city, state: b.state });
    const c = b.channels || {};
    if (c.website?.value) addChannel(r, channelOf(c.website.value, r.kind === "brand" ? "brand" : r.kind), "data/brand-socials.json");
    if (c.link_in_bio?.value) addChannel(r, channelOf(c.link_in_bio.value), "data/brand-socials.json");
    if (c.luma?.value || c.luma?.ics) { const l = channelOf(c.luma.value || c.luma.ics) || { type: "luma", url: c.luma.value }; addChannel(r, { ...l, type: "luma", ics: c.luma.ics || l.ics || null }, "data/brand-socials.json"); }
    if (c.mato?.value) addChannel(r, { type: "mato", url: `https://ma.to/venue/${c.mato.value}`, slug: c.mato.value }, "data/brand-socials.json");
    if (c.eventbrite?.value) addChannel(r, channelOf(c.eventbrite.value), "data/brand-socials.json");
    if (c.tiktok?.value) addChannel(r, { type: "tiktok", handle: c.tiktok.value }, "data/brand-socials.json");
  }
  // 5. Events on file per row (by handle or source id): the running total starts from what data/events.json holds, never goes down.
  const count = new Map(), last = new Map(), where = new Map();
  for (const e of events) {
    // A row with no place takes the place of its latest event (the watch does the same for its accounts, ingest/lib/watchlist.js placeIndex).
    const hk = keyOf(e.handle);
    if (hk && e.city && e.state && (!where.has(hk) || String(e.start) > where.get(hk).start)) where.set(hk, { city: e.city, state: e.state, lat: e.lat, lng: e.lng, start: String(e.start) });
    for (const k of new Set([keyOf(e.handle), e.source_id ? `src:${e.source_id}` : null].filter(Boolean))) {
      count.set(k, (count.get(k) || 0) + 1);
      const d = day(e.start);
      if (d && (!last.has(k) || d > last.get(k))) last.set(k, d);
    }
  }
  for (const r of rows) {
    if (!r.city && where.has(r.handle)) { const w = where.get(r.handle); place(r, { city: w.city, state: w.state, lat: w.lat ?? null, lng: w.lng ?? null }); }
    const n = Math.max(count.get(r.handle) || 0, r.source_id ? count.get(`src:${r.source_id}`) || 0 : 0);
    if (n > (r.events_found || 0)) r.events_found = n;
    const d = [last.get(r.handle), r.source_id ? last.get(`src:${r.source_id}`) : null].filter(Boolean).sort().pop();
    if (d && (!r.last_event_found || d > r.last_event_found)) r.last_event_found = d;
    for (const t of ["eventbrite", "tiktok"]) if (r.channels?.[t]) r.channels[t].by = LEFT_TO[t];
    if (r.hand?.kind && KINDS.includes(r.hand.kind)) r.kind = r.hand.kind; // a kind set by hand wins over every record's
  }
  rows.sort((a, b) => a.handle.localeCompare(b.handle));
  return { added, updated };
}

// ---- the plan -------------------------------------------------------------------------------------------------------------------------
const ms = (iso) => (iso ? Date.parse(iso) || 0 : 0);
// The oldest last check among the channels --check reads (0 when one was never read), or null when the row has none.
export function oldestCheck(row) {
  const ch = readable(row);
  if (!ch.length) return null;
  return Math.min(...ch.map((c) => ms(c.last_checked)));
}
export function isDue(row, now = new Date()) {
  const t = new Date(now).getTime();
  if (!STATUSES.includes(row.status)) return false;
  const o = oldestCheck(row);
  if (o === null) return false;
  return t - o >= (row.status === "dropped" ? DROPPED_DAYS * 24 : DAILY_HOURS) * 3600e3;
}
// A row the watch reads in full: Graph-readable and active (its non-Graph channels are still read, after the rows the watch cannot see).
export const watchCovers = (row) => row.graph_readable === true && row.status === "active";
export const inScope = (row, metro) => !metro || metro === "all" || row.metro === metro;

// The tray account's follow list (docs/STORY-MENTIONS.md, "The tray"): every Instagram account behind pop-ups on the roster, in every status
// but dropped (an account Graph cannot read is exactly one whose stories only a follower sees), never a placeholder key; sorted by handle.
export const followList = (roster, metro = "all") => [...new Set((roster.accounts || []).filter((r) => (r.platform || "instagram") === "instagram" && r.status !== "dropped" && !isPlaceholder(r) && inScope(r, metro)).map((r) => r.handle))].sort();

// plan(roster, {metro, now}) -> {due: [row], waiting: [row], noChannel: [row], counts}. Due rows in check order: the Triangle first, then the
// longest unchecked first (never read before anything read), rows the watch cannot read before Graph-readable active ones, then by handle.
export function plan(roster, { metro = "all", now = new Date() } = {}) {
  const rows = (roster.accounts || []).filter((r) => inScope(r, metro));
  const due = [], waiting = [], noChannel = [];
  for (const r of rows) {
    if (oldestCheck(r) === null) { if (r.status !== "dropped") noChannel.push(r); continue; }
    (isDue(r, now) ? due : waiting).push(r);
  }
  due.sort((a, b) => (b.metro === "triangle") - (a.metro === "triangle") || oldestCheck(a) - oldestCheck(b) || watchCovers(a) - watchCovers(b) || a.handle.localeCompare(b.handle));
  noChannel.sort((a, b) => (b.metro === "triangle") - (a.metro === "triangle") || STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || a.handle.localeCompare(b.handle));
  const counts = { rows: rows.length, byStatus: {}, byKind: {}, due: due.length, waiting: waiting.length, noChannel: noChannel.length };
  for (const r of rows) { counts.byStatus[r.status] = (counts.byStatus[r.status] || 0) + 1; counts.byKind[r.kind] = (counts.byKind[r.kind] || 0) + 1; }
  return { due, waiting, noChannel, counts };
}

const fmtAt = (iso) => (iso ? String(iso).slice(0, 16).replace("T", " ") : "never");
export function channelLine(row) {
  return Object.entries(row.channels || {}).map(([k, c]) => {
    const t = channelType(k);
    if (t === "graph") return `graph ${row.graph_readable === false ? "unreadable" : row.graph_readable ? "readable" : "unknown"} (watch, ${fmtAt(c.last_checked)})`;
    if (t === "tiktok") return `tiktok @${c.handle} (never opened)`;
    if (t === "eventbrite") return `eventbrite ${c.url} (eventbrite-api finder)`;
    const u = t === "luma" ? c.ics || `${c.url} (no ICS known, not read)` : c.url;
    return `${t} ${String(u).replace(/^https?:\/\/(www\.)?/, "")} (${fmtAt(c.last_checked)}${c.last_status ? `, ${c.last_status}` : ""})`;
  }).join(" | ");
}
export function planLines(p, { metro = "all", limit = Infinity } = {}) {
  const st = Object.entries(p.counts.byStatus).map(([k, n]) => `${n} ${k}`).join(", ");
  const out = [`roster plan ${metro}: ${p.counts.rows} accounts (${st}); ${p.due.length} due now, ${p.waiting.length} checked within the day, ${p.noChannel.length} with no channel --check can read`];
  out.push("", "due (Triangle first, then the longest unchecked):");
  for (const r of p.due.slice(0, limit)) out.push(`  @${r.handle.padEnd(28)} ${r.kind.padEnd(7)} ${String(r.city || "?").padEnd(14)} ${r.status.padEnd(10)} ${channelLine(r)}`);
  if (p.due.length > limit) out.push(`  ... and ${p.due.length - limit} more`);
  out.push("", "no channel to read without Graph (the sweep's work: find their own site, Linktree or Beacons, Luma ICS, market page):");
  for (const r of p.noChannel.slice(0, limit)) out.push(`  @${r.handle.padEnd(28)} ${r.kind.padEnd(7)} ${String(r.city || "?").padEnd(14)} ${r.status.padEnd(10)} ${channelLine(r) || "no channel"}`);
  if (p.noChannel.length > limit) out.push(`  ... and ${p.noChannel.length - limit} more`);
  return out;
}

// ---- apply: the sweep's proposals ----------------------------------------------------------------------------------------------------
// Does the quoted line print the event's day and name its place? -> null when it does, else the reason (written as the event's hold).
export function quoteProof(ev) {
  // "01.09.27" (Littlefoot Matcha's own page, 2027-01-01) is a full date: read as 1/9/2027.
  const q = String(ev.quote || "").replace(/\s+/g, " ").trim().replace(/(?<![\d.])(0?[1-9]|1[0-2])\.(0?[1-9]|[12]\d|3[01])\.(?:20)?(2\d)(?![\d.])/g, "$1/$2/20$3");
  if (!q) return "no quoted line from the page";
  const d = day(ev.start);
  const ref = refDate(ev.start ? new Date(Date.parse(ev.start) - 20 * 86400000) : new Date(), ev.tz || "America/New_York");
  const ymd = (x) => `${x.y}-${String(x.mo).padStart(2, "0")}-${String(x.d).padStart(2, "0")}`;
  const hit = findDates(q, ref).some((g) => !["rel", "weekday", "weekend"].includes(g.kind) && g.dates.some((x) => ymd(x) === d));
  if (!hit) return `the quoted line does not print ${d}`;
  const ql = q.toLowerCase();
  const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !["the", "street", "avenue", "road", "suite"].includes(w));
  const venueHit = words(ev.venue).some((w) => ql.includes(w));
  const street = /^(\d{1,6})\s+(\S+)/.exec(String(ev.address || ""));
  const addrHit = street ? ql.includes(street[1]) && ql.includes(street[2].toLowerCase().replace(/[^a-z0-9]/g, "")) : false;
  if (!venueHit && !addrHit) return "the quoted line does not name the place";
  return null;
}

// One proposed roster row -> a clean row seed, or null with nothing usable.
// known (handle -> row on file): a placeholder key already on the roster (it has a hyphen; see Placeholders in docs/ROSTER.md) is
// accepted, so a channel can be added to that row; a new key must look like a handle.
export function rowFromProposal(p, now = new Date(), known = null) {
  const handle = keyOf(p.handle);
  if (!handle || !(/^[a-z0-9._]{2,30}$/.test(handle) || (known && known.has(handle) && /^[a-z0-9._-]{2,80}$/.test(handle)))) return null;
  return { handle, name: p.name || handle, kind: KINDS.includes(p.kind) ? p.kind : "brand", city: p.city || null, state: p.state || null, how_found: HOW_FOUND.includes(p.how_found) ? p.how_found : "sweep", found_from: p.found_from || null, notes: String(p.notes || "").slice(0, 300), channels: p.channels || {}, found_on: day(new Date(now).toISOString()) };
}

// The channel types an apply file may name (docs/ROSTER.md). Linktree, Beacons, Luma, ma.to and Eventbrite are known by their host, so
// the URL decides those; for the rest (own site, venue page, market page, ICS feed) the type the file names is kept, since only the
// sweep that read the page knows whether an organizer's page is a market's vendor roster or a venue's calendar.
export const APPLY_CHANNELS = ["ownsite", "linktree", "beacons", "luma", "mato", "eventbrite", "venue_page", "market_page", "ics"];
const BY_HOST = new Set(["linktree", "beacons", "luma", "mato", "eventbrite"]);
// One channel of an apply row ({type: url} or {type: {url, ics}}) -> the channel to add, or null (no URL, a Meta or TikTok page, not a page).
export function applyChannel(t, v, kind = "brand") {
  const url = typeof v === "string" ? v : v?.url || v?.ics || null;
  if (!url || forbidden(url)) return null;
  const auto = channelOf(url, kind === "brand" ? "brand" : kind);
  if (t === "luma" || auto?.type === "luma") return { type: "luma", url: auto?.url || null, ics: (typeof v === "object" && v?.ics) || auto?.ics || null };
  if (!auto) return null;
  if (BY_HOST.has(auto.type)) return auto;
  if (APPLY_CHANNELS.includes(t) && !BY_HOST.has(t)) return { type: t, url };
  return auto;
}

// A row the sweep proposes is checked when it carries a quoted proof from a source page: its own quote with its found_from page, or an
// event in the same file for the same handle whose quote prints the day and names the place (quoteProof) on a cited page.
// -> {source, quote} or null.
export function rowProof(p, events = []) {
  const isPage = (u) => /^https?:\/\//i.test(String(u || "")) && !forbidden(u);
  const q = String(p.quote || "").replace(/\s+/g, " ").trim();
  if (q && isPage(p.found_from)) return { source: p.found_from, quote: q };
  const h = keyOf(p.handle);
  const ev = (events || []).find((e) => e && h && keyOf(e.handle) === h && String(e.quote || "").trim() && isPage(e.validated_from || e.source_url) && !quoteProof(e));
  return ev ? { source: ev.validated_from || ev.source_url, quote: String(ev.quote).replace(/\s+/g, " ").trim() } : null;
}

// Merge proposed rows (no duplicate handles). Channels: {type: url}, {type: {url, ics}} or {type: [url, ...]}; the type the file names is kept (applyChannel),
// and several channels of one type with different URLs are all kept. A row with a quoted proof from a source page (rowProof) and no
// checked_by_hand gets checked_by_hand = checkedOn (the apply's day) with checked_note naming the page and the quote.
// A proposal keyed by a placeholder on file updates that row (or the row it was merged into). Then each placeholder whose name matches
// a proved row this apply brought is merged into it and removed (mergePlaceholders with only).
// -> {added: [handles], updated: [handles], checked: [handles], placeholders: [{from, into, by}]}.
export function mergeRows(roster, proposals, { now = new Date(), placeOf = () => null, events = [], checkedOn = null } = {}) {
  const rows = roster.accounts || (roster.accounts = []);
  const by = rowIndex(rows);
  const added = [], updated = [], checked = [], brought = new Set();
  for (const p0 of proposals || []) {
    const p = rowFromProposal(p0, now, by);
    if (!p) continue;
    let r = by.get(p.handle), isNew = false;
    if (r) p.handle = r.handle;
    if (!r) {
      r = newRow({ ...p, status: "candidate" }, now);
      if (r.city && r.lat == null) { const pl = placeOf(r.city, r.state); if (pl) { r.lat = pl.lat; r.lng = pl.lng; } }
      r.metro = metroOf(r);
      rows.push(r); by.set(p.handle, r); isNew = true;
    }
    const before = JSON.stringify(r);
    if (!r.from) r.from = [];
    if (!r.from.includes("sweep")) r.from.push("sweep");
    for (const k of ["name", "city", "state", "found_from"]) fill(r, k, p[k]);
    if (p.notes && !String(r.notes || "").includes(p.notes)) r.notes = [r.notes, `sweep ${day(new Date(now).toISOString())}: ${p.notes}`].filter(Boolean).join(" | ").slice(0, 600);
    // A type may list several pages: {"market_page": ["https://a/", "https://b/"]} (or keys "market_page#2").
    for (const [t, v0] of Object.entries(p.channels || {})) for (const v of Array.isArray(v0) ? v0 : [v0]) {
      const ch = applyChannel(channelType(t), v, r.kind);
      if (ch) addChannel(r, ch, "sweep", { multi: true });
    }
    const proof = checkedOn && !r.checked_by_hand ? rowProof(p0, events) : null;
    if (proof) {
      r.checked_by_hand = checkedOn;
      r.checked_note = `sweep --apply: quoted proof on ${proof.source}: "${proof.quote.slice(0, 160)}"`;
      checked.push(p.handle);
    }
    if (isNew) added.push(p.handle); else if (JSON.stringify(r) !== before) updated.push(p.handle);
    if (!isPlaceholder(r)) brought.add(r.handle);
  }
  const { merged: placeholders } = mergePlaceholders(roster, { now, only: brought });
  for (const m of placeholders) if (!added.includes(m.into) && !updated.includes(m.into)) updated.push(m.into);
  rows.sort((a, b) => a.handle.localeCompare(b.handle));
  return { added, updated, checked, placeholders };
}

// One line of data/sweeps/log.md.
export function logLine(s) {
  const ev = `events ${s.written || 0} written, ${s.merged || 0} merged, ${s.reproved || 0} reproved, ${s.unconfirmed || 0} unconfirmed, ${s.rejected || 0} rejected`;
  return `- ${s.at}: ${s.metros.length ? s.metros.join(", ") : "no metro named"}; ${s.checked} accounts checked, ${s.newAccounts} new accounts, ${s.candidates} new watch-list candidates, ${ev}${s.unchanged ? "; nothing changed (already applied)" : ""}`;
}

export const sourceIdFor = (handle, brand) => (handle ? handleSlug(handle) : `sweep:${String(brand || "event").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)}`);

// ---- placeholders ---------------------------------------------------------------------------------------------------------------------
// An Instagram or TikTok handle never has a hyphen, so a key with one is a placeholder: a brand record seeded by its data/sources.json id
// (or by hand) before its handle was proved. When a row with a proved handle matches a placeholder's name, the placeholder is merged into
// it (mergePlaceholder) and removed; its key stays on the real row in merged_keys, so a later sync of the same source finds the real row
// instead of seeding the placeholder again. A placeholder nothing matches stays, marked graph_readable: false with PLACEHOLDER_NOTE.
export const PLACEHOLDER_NOTE = "no handle proved; key is a placeholder";
export const isPlaceholder = (r) => String((r && typeof r === "object" ? r.handle : r) || "").includes("-");
const squash = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const bare = (s) => String(s || "").replace(/\([^)]*\)/g, " ");
// The names a placeholder answers to, case- and punctuation-insensitive: its key, its name, its name without a bracketed aside.
export function placeholderNames(p) {
  return new Set([squash(p.handle), squash(p.name), squash(bare(p.name))].filter((s) => s.length >= 3));
}
// A row whose handle is proved: a real (non-placeholder) Instagram or TikTok row that a person or the sweep's quoted proof went through
// (checked_by_hand), or one the watch reads through Graph and has not dropped.
export function provenHandle(r) {
  if (!r || isPlaceholder(r) || !["instagram", "tiktok"].includes(r.platform)) return false;
  if (r.checked_by_hand) return true;
  return r.graph_readable === true && r.status !== "dropped";
}
// The place must agree: the same metro, or, for a row a person or the sweep proved (checked_by_hand), one side with no place on record.
// A row proved only by Graph needs the same metro: a name like "Koicha" is a word, and a far-off account of that name is another brand.
// "other" (outside the 26 metros) also needs the same state.
const metroFits = (p, r) => (p.metro === r.metro && (p.metro !== "other" || String(p.state || "").toUpperCase() === String(r.state || "").toUpperCase())) || (!!r.checked_by_hand && [p.metro, r.metro].some((m) => !m || m === "unknown"));
// The proved rows a placeholder matches: handle or name equal to one of its names, in a place that fits.
export function placeholderMatches(p, rows) {
  const names = placeholderNames(p);
  return rows.filter((r) => r !== p && provenHandle(r) && metroFits(p, r) && [r.handle, r.name, bare(r.name)].some((x) => names.has(squash(x))));
}

const appendNote = (r, s) => { if (s && !String(r.notes || "").includes(s)) r.notes = [r.notes, s].filter(Boolean).join(" | "); };

// Merge placeholder p into the real row r (r changes, p is left for the caller to remove): every channel (one URL, one channel; a second
// page of a type goes under <type>#n), the notes, how_found and found_on/found_from from whichever was found first (the other how_found
// noted), checked_by_hand (with its note) and hand when r has none, the place, the source id and the event counts when r has none.
export function mergePlaceholder(r, p, now = new Date()) {
  r.channels = r.channels || {};
  for (const [k, c] of Object.entries(p.channels || {})) {
    if (!c || typeof c !== "object") continue;
    const type = channelType(k);
    const url = c.url || c.ics || null;
    const hit = url && Object.keys(r.channels).find((x) => { const y = r.channels[x]; return y && (y.url || y.ics) && sameUrl(y.url || y.ics) === sameUrl(url); });
    if (hit) { for (const [f, v] of Object.entries(c)) if (v != null && r.channels[hit][f] == null) r.channels[hit][f] = v; continue; }
    if (!url && r.channels[type]) continue; // a graph or tiktok channel: the real row's own wins
    let key = type, n = 2;
    while (r.channels[key]) key = `${type}#${n++}`;
    r.channels[key] = { ...c };
  }
  if (p.notes) appendNote(r, p.notes);
  const pFirst = p.found_on && (!r.found_on || p.found_on < r.found_on);
  const other = pFirst ? r.how_found : p.how_found;
  if (pFirst) { r.found_on = p.found_on; r.found_from = p.found_from || r.found_from; r.how_found = p.how_found || r.how_found; }
  if (other && other !== r.how_found) appendNote(r, `also found by: ${other}`);
  if (!r.checked_by_hand && p.checked_by_hand) { r.checked_by_hand = p.checked_by_hand; if (p.checked_note && !r.checked_note) r.checked_note = p.checked_note; }
  if (!r.hand && p.hand) r.hand = { ...p.hand };
  for (const k of ["city", "state", "address", "source_id"]) fill(r, k, p[k]);
  if (r.lat == null && p.lat != null) { r.lat = p.lat; r.lng = p.lng; }
  r.metro = metroOf(r);
  r.events_found = Math.max(r.events_found || 0, p.events_found || 0);
  if (p.last_event_found && (!r.last_event_found || p.last_event_found > r.last_event_found)) r.last_event_found = p.last_event_found;
  r.from = [...new Set([...(r.from || []), ...(p.from || [])])];
  r.merged_keys = [...new Set([...(r.merged_keys || []), p.handle, ...(p.merged_keys || [])])];
  appendNote(r, `placeholder row ${p.handle} merged in ${day(new Date(now).toISOString())}`);
  return r;
}

// Every placeholder of the roster against the proved rows. only (a set of handles): merge only into those rows (the rows an --apply just
// brought), so an apply touches no other placeholder. mark: a placeholder left as it is gets graph_readable false and PLACEHOLDER_NOTE.
// -> {merged: [{from, into, by}], ambiguous: [{key, candidates}], marked: [keys]}.
export function mergePlaceholders(roster, { now = new Date(), only = null, mark = false } = {}) {
  const rows = roster.accounts || (roster.accounts = []);
  const merged = [], ambiguous = [], marked = [];
  for (const p of rows.filter((x) => isPlaceholder(x))) {
    const m = placeholderMatches(p, rows);
    if (m.length === 1 && (!only || only.has(m[0].handle))) {
      const r = m[0];
      const names = placeholderNames(p);
      merged.push({ from: p.handle, into: r.handle, by: names.has(squash(r.handle)) ? "handle" : "name" });
      mergePlaceholder(r, p, now);
      rows.splice(rows.indexOf(p), 1);
      continue;
    }
    if (m.length > 1 && !only) ambiguous.push({ key: p.handle, candidates: m.map((x) => x.handle) });
    if (mark && (p.graph_readable !== false || !String(p.notes || "").includes(PLACEHOLDER_NOTE))) {
      p.graph_readable = false;
      appendNote(p, PLACEHOLDER_NOTE);
      marked.push(p.handle);
    }
  }
  rows.sort((a, b) => a.handle.localeCompare(b.handle));
  return { merged, ambiguous, marked };
}

// handle -> row, with every merged placeholder key pointing at the row it was merged into.
export function rowIndex(rows) {
  const by = new Map();
  for (const r of rows) for (const k of r.merged_keys || []) if (!by.has(k)) by.set(k, r);
  for (const r of rows) by.set(r.handle, r);
  return by;
}

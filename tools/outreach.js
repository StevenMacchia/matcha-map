// npm run outreach: the host outreach kit's data. Writes data/outreach/brands.csv (every brand with a brand page: handle, city, kind,
// last dated post we saw, claimed or not, a personal claim link) and data/outreach/top100.csv (the hundred most worth a first message).
// Brands are the ones gen-pages gives a page: every active source plus every named, not-dropped Instagram account on the watch list.
// Claims are read from the site's own moderator queue (GET /api/queue?kinds=claim, INTAKE_URL and INTAKE_TOKEN from .env) when the token
// exists; only the fact of a claim is kept (a brand slug or name matched), never an email. Without the token the column reads "unknown".
// Sending is Steven's, by hand, from his own accounts: nothing here messages anyone.
//
// The 2026-12 campaign (docs/OUTREACH-2026-12.md) keeps its own list, data/outreach/brands-2026-12.csv, and two commands turn replies into state:
//   node tools/outreach.js --mark <handle> <status> [--note "<text>"]   sets the row's status and status_on, and appends
//                                                                        "outreach <day>: <status>" to the roster row's notes
//   node tools/outreach.js --report                                     counts by metro and status
// Statuses: to send, sent, replied, switched, tagging. Neither command reads .env or the network.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { handleSlug } from "./gen-pages.js";
import { SITE_URL as SITE } from "./site-url.js";

export { SITE };
const DAY = 86400000;
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows, cols) => [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n") + "\r\n";

// The personal link: the claim form reads ?brand= and ?handle= into its two fields (site/add/add.js).
export const claimLink = (name, handle) => `${SITE}/claim/?brand=${encodeURIComponent(String(name).slice(0, 80))}${handle ? `&handle=${encodeURIComponent("@" + handle)}` : ""}`;

const day = (iso) => (iso ? String(iso).slice(0, 10) : "");
const later = (a, b) => (!a ? b : !b ? a : a >= b ? a : b);

// brands, events, watchlist, sources -> rows. now: ms.
export function buildRows({ sources, events, watchlist, claims = null, now = Date.now() }) {
  const brands = new Map();
  const srcById = new Map(sources.map((s) => [s.id, s]));
  for (const s of sources) {
    if (s.active === false) continue;
    const slug = handleSlug(s.instagram, s.id);
    if (!slug || brands.has(slug)) continue;
    brands.set(slug, { slug, name: s.brand, handle: s.instagram ? handleSlug(s.instagram) : "", platform: s.instagram ? "instagram" : s.tiktok ? "tiktok" : "", website: s.website || "", city: s.home_city || "", state: s.home_state || "", kind: s.kind || "", category: s.category || "", ids: new Set([s.id]), sourced: "sources.json", followers: "", watch: "", lastPost: "", events: [] });
  }
  for (const a of watchlist.accounts || []) {
    if (!a.name || a.status === "dropped" || (a.platform && a.platform !== "instagram")) continue;
    const slug = handleSlug(a.handle);
    if (!slug) continue;
    let b = brands.get(slug);
    if (!b) { b = { slug, name: a.name, handle: slug, platform: "instagram", website: a.website || "", city: "", state: "", kind: "", category: "", ids: new Set(a.source_id ? [a.source_id] : []), sourced: "watchlist", followers: "", watch: "", lastPost: "", events: [] }; brands.set(slug, b); }
    b.followers = a.followers_count || b.followers;
    b.watch = a.status || "";
    b.lastPost = later(b.lastPost, day(a.last_post_with_popup));
    b.website = b.website || a.website || "";
  }
  const bySource = new Map();
  for (const b of brands.values()) for (const id of b.ids) if (!bySource.has(id)) bySource.set(id, b);
  for (const e of events) {
    const h = e.handle || (srcById.get(e.source_id) || {}).instagram;
    const b = brands.get(handleSlug(h)) || bySource.get(e.source_id);
    if (b) b.events.push(e);
  }
  // upcoming pop-ups per city: where the map is thin comes first
  const upcoming = (e) => String(e.end || e.start || "").slice(0, 10) >= new Date(now).toISOString().slice(0, 10);
  const cityUp = new Map();
  for (const e of events) if (upcoming(e) && e.city) { const k = `${e.city}, ${e.state}`; cityUp.set(k, (cityUp.get(k) || 0) + 1); }
  const claimed = (b) => {
    if (!claims) return "unknown";
    const norm = (x) => String(x || "").toLowerCase().replace(/^@/, "").replace(/[^a-z0-9]+/g, "");
    return claims.some((c) => norm(c.handle) === norm(b.handle) && b.handle || norm(c.brand) === norm(b.name) || norm(c.brand) === norm(b.slug)) ? "yes" : "no";
  };
  const rows = [];
  for (const b of brands.values()) {
    const dated = b.events.map((e) => day(e.start)).sort();
    const lastSeen = later(b.lastPost, dated.length ? dated[dated.length - 1] : "");
    const up = b.events.filter(upcoming).length;
    const city = b.city || (b.events.find((e) => e.city) || {}).city || "";
    const state = b.state || (b.events.find((e) => e.state) || {}).state || "";
    const cityUpcoming = cityUp.get(`${city}, ${state}`) || 0;
    const ageDays = lastSeen ? Math.floor((now - Date.parse(lastSeen + "T12:00:00Z")) / DAY) : null;
    const popupish = ["popup", "organizer", "festival"].includes(b.kind) ? 1 : 0;
    const active = ageDays !== null && ageDays <= 60 || up > 0;
    // Score: active with dated posts first, then thin metros (fewer upcoming in the city), then pop-up kinds, then reach.
    const score = (active ? 100 : 0) + (up > 0 ? 25 : 0) + Math.max(0, 30 - Math.min(30, cityUpcoming * 3)) + popupish * 15 + (b.watch === "watching" ? 10 : 0) + Math.min(10, Math.log10(1 + (+b.followers || 0)) * 2) - (city && state ? 0 : 60);
    rows.push({
      brand: b.name, handle: b.handle, platform: b.platform, city, state, kind: b.kind || "unknown", category: b.category, website: b.website,
      instagram_url: b.handle && b.platform === "instagram" ? `https://www.instagram.com/${b.handle}/` : "", followers: b.followers, watch_status: b.watch,
      last_dated_post_seen: lastSeen, upcoming_events: up, city_upcoming: cityUpcoming, active: active ? "yes" : "no",
      has_claim: claimed(b), claim_link: claimLink(b.name, b.handle), brand_page: b.handle ? `${SITE}/brand/${b.slug}/` : "", score: Math.round(score * 10) / 10,
    });
  }
  return rows.sort((a, z) => z.score - a.score || String(a.brand).localeCompare(z.brand));
}

export const COLS = ["brand", "handle", "platform", "city", "state", "kind", "category", "website", "instagram_url", "followers", "watch_status", "last_dated_post_seen", "upcoming_events", "city_upcoming", "active", "has_claim", "claim_link", "brand_page", "score"];

export async function fetchClaims(env = process.env) {
  if (!env.INTAKE_URL || !env.INTAKE_TOKEN) return null;
  try {
    const r = await fetch(`${env.INTAKE_URL.replace(/\/$/, "")}/api/queue?kinds=claim`, { headers: { authorization: `Bearer ${env.INTAKE_TOKEN}`, "user-agent": "matcha-map-outreach/0.1" } });
    if (!r.ok) return null;
    const j = await r.json();
    const list = j.claim || j.items || j.claims || (Array.isArray(j) ? j : []);
    return list.map((x) => ({ brand: x.brand || x.data?.brand || "", handle: x.handle || x.data?.handle || "" }));
  } catch { return null; }
}

// ---- The 2026-12 campaign: --mark and --report ----

export const CAMPAIGN_CSV = "data/outreach/brands-2026-12.csv";
export const ROSTER_FILE = "data/roster.json";
export const STATUSES = ["to send", "sent", "replied", "switched", "tagging"];
export const CAMPAIGN_COLS = ["order", "handle", "name", "kind", "metro", "city", "state", "graph_readable", "last_event", "why_unread", "contact", "email", "form", "contact_source", "ask", "status", "status_on", "note"];

// RFC 4180: quoted cells may hold commas, quotes ("") and line breaks.
export function parseCsv(text) {
  const out = []; let row = []; let cell = ""; let q = false;
  const s = String(text).replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  const [head = [], ...body] = out.filter((r) => r.length > 1 || r[0] !== "");
  return { cols: head, rows: body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))) };
}

const keyOf = (h) => String(h || "").trim().replace(/^@/, "").toLowerCase();
export const etDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export function normStatus(s) {
  const v = String(s || "").trim().toLowerCase().replace(/[_-]+/g, " ");
  return STATUSES.includes(v) ? v : null;
}

// Sets one CSV row's status. -> the row, or null when the handle is not on the list.
export function markRow(rows, handle, status, { on, note = "" } = {}) {
  const r = rows.find((x) => keyOf(x.handle) === keyOf(handle));
  if (!r) return null;
  r.status = status; r.status_on = on;
  if (note) r.note = [r.note, `${on}: ${note}`].filter(Boolean).join(" | ");
  return r;
}

// Appends "outreach <day>: <status>[ (<note>)]" to the roster row's notes (the roster's own " | " join). The handle may be a merged placeholder key.
// -> the roster row, or null when no row has the handle.
export function markRoster(roster, handle, status, { on, note = "" } = {}) {
  const k = keyOf(handle);
  const r = (roster.accounts || []).find((x) => keyOf(x.handle) === k) || (roster.accounts || []).find((x) => (x.merged_keys || []).some((m) => keyOf(m) === k));
  if (!r) return null;
  const line = `outreach ${on}: ${status}${note ? ` (${note})` : ""}`;
  if (!String(r.notes || "").includes(line)) r.notes = [r.notes, line].filter(Boolean).join(" | ");
  return r;
}

// Counts by metro (in the list's own order: the Triangle, then metro size) and status, plus how each can be reached.
export function report(rows) {
  const metros = [];
  for (const r of rows) if (!metros.includes(r.metro)) metros.push(r.metro);
  const reach = (r) => (r.email ? "email" : r.form ? "form" : r.contact === "not looked up yet" ? "not looked up" : r.contact === "Instagram DM only" ? "dm only" : "no contact");
  const COLS2 = ["total", ...STATUSES, "email", "form", "dm only", "no contact", "not looked up"];
  const count = (list) => { const c = Object.fromEntries(COLS2.map((x) => [x, 0])); for (const r of list) { c.total++; c[normStatus(r.status) || "to send"]++; c[reach(r)]++; } return c; };
  const w = [14, ...COLS2.map((x) => Math.max(5, x.length))];
  const line = (name, c) => [String(name).padEnd(w[0]), ...COLS2.map((x, i) => String(c[x]).padStart(w[i + 1]))].join("  ");
  const out = [`outreach 2026-12: ${rows.length} accounts`, line("metro", Object.fromEntries(COLS2.map((x) => [x, x])))];
  for (const m of metros) out.push(line(m, count(rows.filter((r) => r.metro === m))));
  out.push(line("all", count(rows)));
  return out.join("\n");
}

function campaignCli(argv, { root = process.cwd(), csvFile, rosterFile, now = new Date(), log = console.log, err = console.error } = {}) {
  const csvPath = path.resolve(root, csvFile || flag(argv, "--csv") || CAMPAIGN_CSV);
  if (!fs.existsSync(csvPath)) { err(`outreach: ${csvPath} not found`); return 1; }
  const { cols, rows } = parseCsv(fs.readFileSync(csvPath, "utf8"));
  if (argv.includes("--report")) { log(report(rows)); return 0; }
  const i = argv.indexOf("--mark");
  const handle = argv[i + 1];
  const words = []; for (let j = i + 2; j < argv.length && !argv[j].startsWith("--"); j++) words.push(argv[j]);
  const status = normStatus(words.join(" "));
  if (!handle || !status) { err(`usage: node tools/outreach.js --mark <handle> <status> [--note "<text>"]; status is one of: ${STATUSES.join(", ")}`); return 2; }
  const note = flag(argv, "--note") || "";
  const on = etDay(now);
  const rPath = path.resolve(root, rosterFile || flag(argv, "--roster") || ROSTER_FILE);
  // The roster's own writers (ingest/roster.js --check, --apply) hold .cache/daily.lock; never write under them.
  const lockFile = path.join(path.dirname(path.dirname(rPath)), ".cache", "daily.lock");
  try { const l = JSON.parse(fs.readFileSync(lockFile, "utf8")); if (Date.now() - Date.parse(l.started) < 3 * 3600e3) { err(`outreach: a daily run holds ${lockFile} (pid ${l.pid}); try again when it ends`); return 3; } } catch { /* no lock */ }
  const row = markRow(rows, handle, status, { on, note });
  if (!row) { err(`outreach: ${handle} is not on ${path.relative(root, csvPath) || csvPath}`); return 1; }
  const eol = /\r\n/.test(fs.readFileSync(csvPath, "utf8")) ? "\r\n" : "\n";
  fs.writeFileSync(csvPath, toCsv(rows, cols).replace(/\r\n/g, eol));
  let rosterMsg = "roster not found";
  if (fs.existsSync(rPath)) {
    const roster = JSON.parse(fs.readFileSync(rPath, "utf8"));
    const rr = markRoster(roster, row.handle, status, { on, note });
    if (rr) { roster.updated = new Date(now).toISOString(); fs.writeFileSync(rPath, JSON.stringify(roster, null, 1) + "\n"); rosterMsg = `roster row ${rr.handle} noted`; } else rosterMsg = "no roster row with that handle";
  }
  log(`outreach: ${row.handle} is now "${status}" (${on}); ${rosterMsg}`);
  return 0;
}
const flag = (argv, name) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : null; };
export { campaignCli };

async function main() {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const argv = process.argv.slice(2);
  if (argv.includes("--mark") || argv.includes("--report")) { process.exitCode = campaignCli(argv, { root }); return; }
  await import("../ingest/lib/env.js"); // the claims queue token; only this path reads .env
  const rows = buildRows({ sources: read(path.join(root, "data/sources.json")), events: read(path.join(root, "data/events.json")).events, watchlist: read(path.join(root, "data/watchlist.json")), claims: await fetchClaims() });
  const out = path.join(root, "data/outreach");
  fs.mkdirSync(out, { recursive: true });
  // The hundred: active, a dated post or a coming pop-up, not claimed yet, a handle to message.
  const top = rows.filter((r) => r.active === "yes" && r.has_claim !== "yes" && r.handle).slice(0, 100).map((r, i) => ({ rank: i + 1, ...r }));
  fs.writeFileSync(path.join(out, "brands.csv"), toCsv(rows, COLS));
  fs.writeFileSync(path.join(out, "top100.csv"), toCsv(top, ["rank", ...COLS]));
  const n = (f) => rows.filter(f).length;
  console.log(`outreach: ${rows.length} brands, ${n((r) => r.active === "yes")} active, ${n((r) => r.has_claim === "yes")} claimed, claims ${rows[0]?.has_claim === "unknown" ? "unknown (no token)" : "read"}; top100 written (${top.length})`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();

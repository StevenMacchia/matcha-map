// Beacons pages (beacons.ai/<username>) of the brands we know: sources whose website or schedule_url is on beacons.ai, and `watching`
// accounts of data/watchlist.json (read-only) whose profile website is one. linktr.ee stays skipped (its robots.txt disallows every
// bot it does not name; ingest/lib/sites/linktree.js). https://beacons.ai/robots.txt (read 2026-11-29) is "User-agent: *" with nothing
// disallowed, so the gate lets the host through; the profile pages themselves answered HTTP 403 from Cloudflare ("Sorry, you have been
// blocked") to the project fetcher on 2026-11-29 for all three accounts on the list. We do not work around a bot check: the shared site
// budget stops the run at the first 403 and the yield record carries the zero (docs/DISCOVERY-YIELD.md).
//
// What is kept when a page does answer (the Linktree reader's rules, ingest/lib/sites/linktree.js): a link title or bio line with a date
// and a pop-up word is a RawItem for the brand (handle = its Instagram handle; a watch-list account with no source record gets the
// ownsites pseudo source); schedule-like links (MATO venue, Luma, Eventbrite organizer, Partiful, Posh, Shopify events pages) and
// ICS feeds are leads under the source id; a link to a site of the brand's own (not social, link-in-bio or marketplace) is written to
// .cache/beacons-sites.json so the own-site reader (ownsites.js) reads that host on its next run. Nothing here is a candidate account.
import fs from "node:fs";
import path from "node:path";
import { parseLinkPage, readPage, scheduleKind } from "./linktree.js";
import { siteUrl, pseudoFor, BEACONS_SITES_FILE } from "./ownsites.js";
import { siteBudget, gate, skipped } from "./common.js";

export const name = "beacons";
export const host = "beacons.ai";
export const SITES_FILE = BEACONS_SITES_FILE;
export const CAP = 60;
const HOST = /(^|\.)beacons\.ai$/i;

const onBeacons = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && HOST.test(x.hostname) ? x.href : null; } catch { return null; } };

// The pages a run reads: [{url, source, from}], one per page, sources first.
export function candidates({ sources = [], watchlist = [] } = {}) {
  const out = [], seen = new Set();
  const add = (url, source, from) => { const k = url.replace(/\/+$/, "").toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push({ url, source, from }); };
  for (const s of sources) {
    if (s.active === false) continue;
    const u = [s.schedule_url, s.website].map(onBeacons).find(Boolean);
    if (u) add(u, s, "source");
  }
  const byId = new Map(sources.map((s) => [s.id, s]));
  for (const a of watchlist) {
    if (a.status !== "watching" || a.role === "host") continue;
    const u = onBeacons(a.website);
    if (!u) continue;
    const s = (a.source_id && byId.get(a.source_id)) || null;
    if (s && s.active === false) continue;
    add(u, s || pseudoFor(a), s ? "source" : "watchlist");
  }
  return out;
}

// Links on a parsed page that lead to a site of the brand's own, or to an ICS feed. -> {sites:[url], ics:[url]}
export function ownLinks(parsed) {
  const sites = [], ics = [];
  for (const l of parsed.links || []) {
    const u = String(l.url || "");
    if (/\.ics(?:[?#]|$)|^webcal:/i.test(u)) { if (!ics.includes(u)) ics.push(u); continue; }
    if (scheduleKind(u)) continue; // a lead, read by readPage
    const own = siteUrl(u);
    if (own && !sites.includes(own)) sites.push(own);
  }
  return { sites, ics };
}

export function loadSites(file = SITES_FILE) { try { return JSON.parse(fs.readFileSync(file, "utf8")).sites || {}; } catch { return {}; } }
export function saveSites(sites, file = SITES_FILE) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ note: "own-site links read off Beacons pages (ingest/lib/sites/beacons.js); ownsites.js reads these hosts", sites }, null, 1)); } catch { /* cache only */ }
}

export function plan(ctx = {}) {
  const list = candidates({ sources: ctx.sources || [], watchlist: ctx.watchlist || [] });
  return { qualify: list.length, batch: list, pagesMax: list.length + 1 };
}
export const planLines = (p) => [`beacons: ${p.qualify} pages on beacons.ai, at most ${p.pagesMax} fetches (robots.txt + 1 a page)`, ...p.batch.map((c) => `  ${c.url.padEnd(44)} ${c.source.brand} (${c.source.id})`)];

export async function discover(ctx) {
  const { fetcher, sources = [], watchlist = [], now = new Date(), cap = CAP } = ctx;
  const list = candidates({ sources, watchlist });
  if (!list.length) return skipped("no source or watch-list account is on beacons.ai");
  const b = siteBudget(fetcher, name, cap);
  const items = [], leads = [];
  const stats = { tried: 0, answered: 0, ownSites: 0, skipped: [] };
  const g = await gate(b, "beacons.ai");
  if (!g.ok) stats.skipped.push(`beacons.ai: ${g.reason}`);
  const sites = loadSites(ctx.sitesFile || SITES_FILE);
  let changed = false;
  for (const c of g.ok ? list : []) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(c.url);
    stats.tried++;
    if (!r.ok) continue;
    stats.answered++;
    const parsed = parseLinkPage(r.text);
    const out = readPage(parsed, c.source, c.url, now);
    items.push(...out.items); leads.push(...out.leads);
    const own = ownLinks(parsed);
    for (const u of own.ics) leads.push({ source_id: c.source.id, url: u, kind: "ics", found_via: "search", found_from: `beacons:${c.source.id}`, evidence: `ICS feed linked on ${c.url}`.slice(0, 200) });
    for (const u of own.sites) {
      stats.ownSites++;
      const key = c.source.instagram || c.source.id;
      if (sites[key]?.url !== u) { sites[key] = { url: u, source_id: c.source.id, brand: c.source.brand, from: c.url, read: new Date(now).toISOString() }; changed = true; }
    }
  }
  if (changed && !fetcher?.noFetch && ctx.persist !== false) saveSites(sites, ctx.sitesFile || SITES_FILE);
  return { items, candidates: [], leads, stats: { ...stats, skipped: undefined, skippedHosts: stats.skipped, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover, plan };

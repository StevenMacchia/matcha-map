// Builder for data/brand-socials.json (docs/BRAND-SOCIALS.md).
//   node tools/brand-socials.js                 rebuild from data/sources.json + data/watchlist.json (no network), keep what read passes found
//   node tools/brand-socials.js --report        print coverage per channel only
//   node tools/brand-socials.js --read          rebuild, then the read pass (network, project fetcher: robots.txt, 1 request a second a host)
//        [--only <id>] [--no-events]            one record only; skip the finder pages of events already on the map
//
// The read pass, per brand:
//   1. its website (home page) and its link-in-bio page: every Instagram, TikTok, Eventbrite organizer, ma.to venue, Luma, newsletter and
//      link-in-bio link the page prints. The brand's own page names its own channels, so a link there is proof (one Instagram or TikTok
//      account only: a page that links several is ambiguous and proves none of them, unless one is the handle we already hold).
//   2. leads: a Luma page is read to tell a calendar from an event (a calendar the brand links is its calendar; an event counts only when
//      its calendar prints the brand's handle); an Eventbrite event page names its organizer, whose page counts when it prints the brand's
//      handle or site, or when the brand's own page linked the event and the organizer has the brand's name; a MATO event names its venue.
//   3. ma.to: the venue page of the slug we hold, or of the Instagram handle (slugs are usually the handle); it counts only when the venue
//      page links that same Instagram account.
//   4. finder pages of events already on the map (data/events.json): one Eventbrite event a organizer, one Luma event a calendar, and every
//      ma.to venue; a page that prints a brand's handle (or its site) gives that brand the finder.
// Every finder looked for and not found is written to `misses` with the pages read. Stops reading a host after its first HTTP 429.
import fs from "node:fs";
import { build, coverage, load, save, CHANNELS, FINDERS, FILE, classify, linksToChannels, pageLinks, pageHandles, lumaInfo, ebOrganizerInfo, ldOrganizerUrl, sameName, setChannel, same, handleFits, fitsBrand } from "../ingest/lib/brand-socials.js";

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith("--")));
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const lc = (s) => String(s || "").toLowerCase();

export function rebuild({ now = new Date(), file = FILE, write = true } = {}) {
  const sources = JSON.parse(fs.readFileSync("data/sources.json", "utf8"));
  const accounts = JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts || [];
  const data = build({ sources, accounts, prev: load(file), now });
  if (data && load(file)?.read_at) data.read_at = load(file).read_at;
  if (write) save(data, file);
  return data;
}

export function report(data) {
  const c = coverage(data);
  const lines = [`brand-socials: ${c.records} brands, ${c.anyFinder} with an event finder (eventbrite, luma or ma.to)`];
  for (const ch of CHANNELS) {
    const r = c.channels[ch];
    lines.push(`  ${ch.padEnd(12)} ${String(r.any).padStart(4)}  (${(100 * r.any / c.records).toFixed(0)}%)  page ${r.page}, graph ${r.graph}, hand-kept ${r.hand}`);
  }
  return lines;
}

// ---- read pass ----
export async function readPass(data, { fetcher, now = new Date(), only = null, events = true, log = console.log } = {}) {
  const { jsonLd } = await import("../ingest/lib/html.js");
  const today = new Date(now).toISOString().slice(0, 10);
  const dead = new Set(); // hosts that answered 429
  const stats = { pages: 0, robots: 0, failed: 0, found: {} };
  const bump = (k) => { stats.found[k] = (stats.found[k] || 0) + 1; };
  const pick = only == null ? null : new Set([].concat(only instanceof Set ? [...only] : only));
  const recs = data.brands.filter((b) => !pick || pick.has(b.id));
  const seen = new Map(); // url -> result (one fetch a url a run)
  async function get(rec, url) {
    const host = new URL(url).host;
    if (dead.has(host)) return { ok: false, status: 429, text: "" };
    if (!seen.has(url)) {
      let r;
      try { r = await fetcher.get(url); } catch (e) { r = { ok: false, status: 0, text: "", error: e.message }; }
      if (r.status === 429) dead.add(host);
      if (r.blocked) stats.robots++; else if (r.ok) stats.pages++; else stats.failed++;
      seen.set(url, r);
    }
    const r = seen.get(url);
    if (rec) { rec.read = rec.read || {}; rec.read[url] = { status: r.blocked ? "robots" : r.status || 0, checked: today }; }
    return r;
  }
  const handleOf = (rec) => rec.channels.instagram?.value || null;
  const set = (rec, ch, value, from, extra) => { if (setChannel(rec, ch, value, from, today, extra)) bump(ch); };
  const lead = (rec, kind, url, from) => { rec.leads = rec.leads || []; if (!rec.leads.some((l) => l.url === url)) rec.leads.push({ kind, url, from, checked: today }); };

  // 1. own pages
  async function ownPages(rec) {
    const pages = [rec.channels.website?.value, rec.channels.link_in_bio?.value, ...(rec.also || []).filter((x) => x.channel === "website" || x.channel === "link_in_bio").map((x) => x.value)].filter(Boolean);
    for (const url of [...new Set(pages)]) {
      const r = await get(rec, url);
      if (!r.ok) continue;
      const hs = pageHandles(r.text);
      const own = handleOf(rec);
      if (own && hs.instagram.includes(own)) set(rec, "instagram", own, url);
      else if (!own && hs.instagram.length === 1 && handleFits(hs.instagram[0], rec.brand)) set(rec, "instagram", hs.instagram[0], url);
      if (rec.channels.tiktok && hs.tiktok.includes(rec.channels.tiktok.value)) set(rec, "tiktok", rec.channels.tiktok.value, url);
      else if (hs.tiktok.length === 1 && fitsBrand(hs.tiktok[0], rec.brand, handleOf(rec))) set(rec, "tiktok", hs.tiktok[0], url);
      for (const c of linksToChannels(pageLinks(r.text))) {
        if (c.channel === "link_in_bio") { if (fitsBrand(c.value, rec.brand, handleOf(rec))) set(rec, c.channel, c.value, url); }
        else if (["eventbrite", "mato", "newsletter"].includes(c.channel)) set(rec, c.channel, c.value, url);
        else if (["luma_page", "eventbrite_event", "mato_event", "lead"].includes(c.channel)) lead(rec, c.channel, c.url, url);
      }
    }
  }

  // 2. leads
  async function resolveLeads(rec) {
    for (const l of rec.leads || []) {
      if (l.result && l.checked === today) continue;
      const fromOwn = /^https?:/.test(l.from) || /^graph:/.test(l.from); // printed by the brand itself
      if (l.kind === "luma_page") {
        const r = await get(rec, l.url);
        const info = r.ok ? lumaInfo(r.text) : null;
        if (!info) { l.result = r.ok ? "not a Luma calendar or event" : `HTTP ${r.blocked ? "robots" : r.status}`; continue; }
        const cal = info.calendar, own = handleOf(rec);
        const ok = (info.kind === "calendar" && (fromOwn || (own && cal.instagram === own))) || (own && cal.instagram === own);
        if (!ok) { l.result = `${info.kind} of calendar ${cal.url}${cal.instagram ? ` (@${cal.instagram})` : ""}, not the brand's`; continue; }
        set(rec, "luma", cal.url, cal.instagram && own && cal.instagram === own ? cal.url : l.from === "data/sources.json" ? cal.url : l.from, { ics: cal.ics, ...(cal.name ? { name: cal.name } : {}) });
        if (cal.instagram && (!own || cal.instagram === own)) set(rec, "instagram", cal.instagram, cal.url);
        if (cal.tiktok) set(rec, "tiktok", cal.tiktok, cal.url);
        l.result = `calendar ${cal.url}`;
      } else if (l.kind === "eventbrite_event") {
        const r = await get(rec, l.url);
        let org = r.ok ? ldOrganizerUrl(jsonLd(r.text), /eventbrite\.[a-z.]+\/o\//) : null;
        let info = null;
        if (!org && r.ok) { info = ebOrganizerInfo(r.text); org = info?.url || null; } // a vanity subdomain is the organizer page itself
        if (!org) { l.result = r.ok ? "no organizer on the page" : `HTTP ${r.blocked ? "robots" : r.status}`; continue; }
        if (!info) { const o = await get(rec, org); info = o.ok ? ebOrganizerInfo(o.text) : null; }
        if (!info) { l.result = `organizer ${org} unreadable`; continue; }
        const own = handleOf(rec);
        const byHandle = own && info.instagram.includes(own);
        const bySite = rec.channels.website && info.website && same(classify(info.website)?.value, rec.channels.website.value);
        const byName = fromOwn && /^https?:/.test(l.from) && sameName(info.name, rec.brand);
        if (byHandle || bySite || byName) { set(rec, "eventbrite", info.url, byHandle || bySite ? info.url : l.from, info.name ? { name: info.name } : {}); l.result = `organizer ${info.url}`; }
        else l.result = `organizer ${info.url} (${info.name}) does not name the brand`;
      } else if (l.kind === "mato_event") {
        const r = await get(rec, l.url);
        const v = r.ok ? ldOrganizerUrl(jsonLd(r.text), /ma\.to\/venue\//) : null;
        if (!v) { l.result = r.ok ? "no venue on the page" : `HTTP ${r.status}`; continue; }
        const slug = classify(v)?.value;
        if (slug) { const ok = await matoVenue(rec, slug, fromOwn ? l.from : null); l.result = ok ? `venue ${slug}` : `venue ${slug} does not link the brand`; }
      } else l.result = l.result || "kept as a lead";
    }
  }

  // 3. ma.to venue page; `vouch` is a brand page that linked the venue (then the venue counts without naming the handle).
  async function matoVenue(rec, slug, vouch = null) {
    const url = `https://ma.to/venue/${slug}`;
    const r = await get(rec, url);
    if (!r.ok) return false;
    const hs = pageHandles(r.text).instagram;
    const own = handleOf(rec);
    if (own && hs.includes(own)) { set(rec, "mato", slug, url); set(rec, "instagram", own, url); return true; }
    if (!own && hs.length === 1 && handleFits(hs[0], rec.brand) && rec.channels.mato && same(rec.channels.mato.value, slug)) { set(rec, "mato", slug, url); set(rec, "instagram", hs[0], url); return true; }
    if (vouch) { set(rec, "mato", slug, vouch); return true; }
    return false;
  }

  const t0 = Date.now();
  let n = 0;
  // Own pages and leads (many hosts) run beside the ma.to checks (one host), since the fetcher paces per host.
  const lanes = [
    (async () => { for (const rec of recs) { await ownPages(rec); await resolveLeads(rec); if (++n % 50 === 0) log(`  own pages: ${n}/${recs.length} (${Math.round((Date.now() - t0) / 1000)} s)`); } })(),
    (async () => {
      let m = 0;
      for (const rec of recs) {
        if (/^https?:/.test(rec.channels.mato?.from || "")) continue;
        const slugs = [...new Set([rec.channels.mato?.value, handleOf(rec)].filter(Boolean))];
        for (const s of slugs) if (await matoVenue(rec, s)) break;
        if (++m % 50 === 0) log(`  ma.to: ${m} brands (${Math.round((Date.now() - t0) / 1000)} s)`);
      }
    })(),
  ];
  if (events && !only) lanes.push(eventFinders());
  await Promise.all(lanes);

  // 4. finder pages of events already on the map
  async function eventFinders() {
    let evs = [];
    try { const e = JSON.parse(fs.readFileSync("data/events.json", "utf8")); evs = Array.isArray(e) ? e : e.events || []; } catch { /* none */ }
    const byHandle = new Map(), bySite = new Map();
    for (const b of data.brands) {
      if (b.channels.instagram) byHandle.set(b.channels.instagram.value, b);
      if (b.channels.website) bySite.set(classify(b.channels.website.value)?.value?.replace(/^https?:\/\/(www\.)?/, ""), b);
    }
    const brandFor = (handles, site) => handles.map((h) => byHandle.get(lc(h))).find(Boolean) || (site && bySite.get(classify(site)?.value?.replace(/^https?:\/\/(www\.)?/, ""))) || null;
    // Eventbrite: one event a pseudo-source organizer
    const ebOrgs = new Map();
    for (const e of evs) if (/eventbrite\./.test(e.source_url || "") && !ebOrgs.has(e.source_id)) ebOrgs.set(e.source_id, e.source_url);
    for (const url of ebOrgs.values()) {
      const r = await get(null, url);
      const org = r.ok ? ldOrganizerUrl(jsonLd(r.text), /eventbrite\.[a-z.]+\/o\//) : null;
      if (!org) continue;
      const o = await get(null, org);
      const info = o.ok ? ebOrganizerInfo(o.text) : null;
      const b = info && brandFor(info.instagram, info.website);
      if (b) { set(b, "eventbrite", info.url, info.url, info.name ? { name: info.name } : {}); b.read = { ...(b.read || {}), [info.url]: { status: 200, checked: today } }; }
    }
    // Luma: the calendar behind each event
    for (const e of evs) {
      if (!/(^|\/\/)(luma\.com|lu\.ma)\//.test(e.source_url || "")) continue;
      const r = await get(null, e.source_url);
      const info = r.ok ? lumaInfo(r.text) : null;
      const b = info?.calendar.instagram && byHandle.get(info.calendar.instagram);
      if (b) { set(b, "luma", info.calendar.url, info.calendar.url, { ics: info.calendar.ics, ...(info.calendar.name ? { name: info.calendar.name } : {}) }); if (info.calendar.tiktok) set(b, "tiktok", info.calendar.tiktok, info.calendar.url); }
    }
    // ma.to: every venue behind an event on the map
    const slugs = new Set();
    for (const e of evs) {
      const m = /^mato:(.+)$/.exec(e.source_id || "");
      if (m) slugs.add(m[1]);
    }
    for (const slug of slugs) {
      const url = `https://ma.to/venue/${slug}`;
      const r = await get(null, url);
      if (!r.ok) continue;
      for (const h of pageHandles(r.text).instagram) { const b = byHandle.get(h); if (b) { set(b, "mato", slug, url); break; } }
    }
  }

  // misses: every finder still missing, with the pages read
  for (const rec of recs) {
    const where = Object.keys(rec.read || {});
    for (const f of FINDERS) {
      rec.misses = rec.misses || {};
      if (rec.channels[f]) { delete rec.misses[f]; continue; }
      const w = where.filter((u) => /\/\/ma\.to\//.test(u) === (f === "mato"));
      rec.misses[f] = { checked: today, where: w.length ? w.map((u) => `${u} ${rec.read[u].status}`) : ["no page to read"] };
    }
    if (rec.misses && !Object.keys(rec.misses).length) delete rec.misses;
  }
  data.read_at = new Date(now).toISOString();
  return { stats, dead: [...dead], seconds: Math.round((Date.now() - t0) / 1000) };
}

// ---- wire: finders onto data/sources.json ----
// For every brand whose record holds an Eventbrite organizer, a Luma calendar or a ma.to venue proven by a page (or kept by hand on its
// source row), one fetch and a dry parse through the real adapter: how many upcoming dated events it gives today (all validated by the
// finder) and how many of those are not on the map yet. Then, with --apply:
//   - a source row whose schedule is manual or none gets the finder with the most upcoming events (a row that already reads a finder or
//     its own site keeps it; the other finder is reported);
//   - a watch-list brand with no source row gets a new row when its finder gives at least one upcoming event and a state is known (from
//     its Graph profile place or the finder's events). seedFromSources links the watch-list account to the row on the next watch.
export const FINDER_ROW = {
  eventbrite: (v) => ({ schedule_url: v, schedule_kind: "eventbrite", adapter: "eventbrite" }),
  luma: (v) => ({ schedule_url: v, schedule_kind: "website", adapter: "luma" }),
  mato: (v) => ({ schedule_url: `https://ma.to/venue/${v}`, schedule_kind: "website", adapter: "mato" }),
};
const proofOk = (ch) => ch && (/^https?:/.test(ch.from) || ch.from === "data/sources.json" || /^graph:/.test(ch.from));
const slugId = (h) => String(h).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
// The kind a new row gets. A brand whose name or handle says matcha is a pop-up brand: every event it lists is its pop-up. Anything else
// on the watch list (a hotel, a run club, a downtown association, a café that also pours matcha) is a venue: its finder lists every
// event it hosts, and a venue row keeps only the ones that say matcha (needsMatchaFilter in ingest/adapters/mato.js).
export async function newKind(brand, handle) {
  const { hasMatcha, slugHasMatcha } = await import("../ingest/adapters/mato.js");
  return hasMatcha(brand) || slugHasMatcha(handle || "") ? "popup" : "venue";
}
// "@Venue Name, City, ST" (MATO location names) -> {city, state} or null.
const placeOf = (venue) => { const m = /,\s*([^,]+),\s*([A-Z]{2})\s*$/.exec(String(venue || "")); return m ? { city: m[1].trim(), state: m[2] } : null; };

export async function wire(data, { fetcher, now = new Date(), apply = false, only = null, log = console.log } = {}) {
  const adapters = { eventbrite: (await import("../ingest/adapters/eventbrite.js")).default, luma: (await import("../ingest/adapters/luma.js")).default, mato: (await import("../ingest/adapters/mato.js")).default };
  const sources = JSON.parse(fs.readFileSync("data/sources.json", "utf8"));
  const accounts = JSON.parse(fs.readFileSync("data/watchlist.json", "utf8")).accounts || [];
  let evs = []; try { const e = JSON.parse(fs.readFileSync("data/events.json", "utf8")); evs = Array.isArray(e) ? e : e.events || []; } catch { /* none */ }
  const onMap = new Set(evs.map((e) => e.source_url).filter(Boolean));
  const onMapDay = new Set(evs.map((e) => `${lc(e.handle || "")}|${String(e.start || "").slice(0, 10)}`));
  const byId = new Map(sources.map((s) => [s.id, s]));
  const rows = [];
  const today = new Date(now).toISOString().slice(0, 10);
  for (const b of data.brands) {
    if (only && !only.has(b.id)) continue;
    const fins = FINDERS.filter((f) => proofOk(b.channels[f]));
    if (!fins.length) continue;
    const src = b.source_id ? byId.get(b.source_id) : null;
    const acc = accounts.find((a) => a.platform === "instagram" && b.channels.instagram && lc(a.handle) === b.channels.instagram.value);
    const tried = [];
    const kind = src?.kind || await newKind(b.brand, b.channels.instagram?.value || b.id);
    for (const f of fins) {
      const row = FINDER_ROW[f](b.channels[f].value);
      const probe = { id: src?.id || `brand:${b.id}`, brand: b.brand, kind, home_city: src?.home_city || b.city || "", home_state: src?.home_state || b.state || "", instagram: b.channels.instagram?.value || null, ...row };
      let items = [], err = null;
      try { items = await adapters[f].fetch(probe, { fetcher, now, env: {} }); } catch (e) { err = e.message; }
      const up = items.filter((r) => r.hints?.start && Date.parse(r.hints.start) >= now.getTime() - 6 * 3600e3);
      const fresh = up.filter((r) => !onMap.has(r.source_url) && !onMapDay.has(`${probe.instagram || ""}|${String(r.hints.start).slice(0, 10)}`));
      const places = items.map((r) => (r.hints?.state ? { city: r.hints.city, state: r.hints.state } : placeOf(r.hints?.venue))).filter((p) => p && /^[A-Z]{2}$/.test(p.state || ""));
      tried.push({ f, row, kind, upcoming: up.length, fresh: fresh.length, validated: up.filter((r) => r.validation === "finder").length, err, state: places[0]?.state || null, city: places[0]?.city || null, sample: up.slice(0, 3).map((r) => `${String(r.hints.start).slice(0, 16)} ${r.hints.title || r.text.slice(0, 60)}${fresh.includes(r) ? " (new)" : ""}`) });
      log(`  ${b.id}: ${f} ${err ? "ERR " + err : `${up.length} upcoming, ${fresh.length} new`}`);
    }
    tried.sort((x, y) => y.upcoming - x.upcoming || FINDERS.indexOf(y.f) - FINDERS.indexOf(x.f));
    const best = tried[0];
    let action = "none";
    if (src) {
      const curIsFinder = !!src.schedule_url && tried.some((t) => same(t.row.schedule_url, src.schedule_url));
      const idle = !src.schedule_url || src.adapter === "manual" || ["manual", "none"].includes(src.schedule_kind);
      // A row that reads one Luma event page (the adapter then falls back to whichever calendar id the page names first) moves to the
      // calendar the read pass proved for the brand.
      const lumaEvent = !curIsFinder && classify(src.schedule_url || "")?.channel === "luma_page" && tried.find((t) => t.f === "luma" && !t.err);
      // A row whose finder lists nothing today moves to the brand's other proven finder when that one has upcoming events (KinKa: its
      // ma.to venue is empty, its Eventbrite organizer lists its classes). One schedule a row, so the busier finder wins.
      const curT = curIsFinder ? tried.find((t) => same(t.row.schedule_url, src.schedule_url)) : null;
      if (curT && curT.upcoming === 0 && best !== curT && best.upcoming > 0 && !best.err) {
        action = `set ${best.f} (its ${curT.f} lists nothing today)`;
        if (apply) Object.assign(src, best.row, { notes: `${src.notes} Schedule moved from ${src.schedule_url} (no upcoming event) to the ${best.f} finder ${best.row.schedule_url} (${best.upcoming} upcoming), ${today}, brand-socials lane.`.trim() });
      } else if (curIsFinder) action = "already wired";
      else if (lumaEvent) { action = "set luma (calendar, was an event page)"; if (apply) Object.assign(src, lumaEvent.row, { notes: `${src.notes} Schedule moved from the event page ${src.schedule_url} to its calendar ${lumaEvent.row.schedule_url} (calendar prints @${b.channels.instagram?.value}), ${today}, brand-socials lane.`.trim() }); }
      else if (idle) action = best.err ? "none (finder failed)" : `set ${best.f}`;
      else action = `keeps ${src.adapter} (${src.schedule_url})`;
      if (action.startsWith("set") && apply) Object.assign(src, best.row, { notes: `${src.notes} Schedule: ${best.f} finder (${best.row.schedule_url}), proven on ${b.channels[best.f].from}, wired ${today} by the brand-socials lane.`.trim() });
    } else {
      // Home city: the first of (Graph profile place, the finder's events, the record) that is a listed city (data/cities.json), since a
      // source's home city must be one the site knows (test/cities.test.js).
      const { findCity } = await import("../ingest/lib/cities.js");
      const placeFrom = [[acc?.city, acc?.state, "its Graph profile place"], [best.city, best.state, "the finder's events"], [b.city, b.state, "its record"]]
        .map(([c, s, w]) => { const hit = c && /^[A-Z]{2}$/.test(s || "") ? findCity(c, s) : null; return hit && hit.state === s ? { city: hit.name, state: s, w } : null; }).find(Boolean);
      const state = placeFrom?.state || null, city = placeFrom?.city || "";
      // Every proven finder is wired, with or without an event today (the daily discover and the watch read it from now on).
      if (best.err) action = `no row (finder failed: ${best.err})`;
      else if (!placeFrom) action = "no row (no listed home city)";
      else {
        let id = slugId(b.channels.instagram?.value || b.id.replace(/^(ig|tt):/, ""));
        if (byId.has(id)) id = `${id}-ig`;
        action = `new row ${id} (${best.f}, ${kind})`;
        if (apply) {
          const { displayName } = await import("../ingest/lib/names.js");
          const row = {
            id, brand: displayName(b.brand), kind, category: "matcha",
            kind_note: kind === "venue" ? "Watch-list account whose finder lists every event it hosts; only its matcha events are kept." : null,
            home_city: city, home_state: state,
            website: b.channels.website?.value || null, instagram: b.channels.instagram?.value || null, tiktok: b.channels.tiktok?.value || null,
            ...best.row, active: true,
            notes: `Watch-list brand with an event finder: ${best.f} ${best.row.schedule_url} (proven on ${b.channels[best.f].from}); ${best.upcoming} upcoming dated events on ${today}. City and state from ${placeFrom.w}. Added by the brand-socials lane (data/brand-socials.json).`,
            added: today, verified: today,
          };
          sources.push(row);
          byId.set(id, row);
        }
      }
    }
    rows.push({ id: b.id, brand: b.brand, action, tried });
  }
  if (apply) fs.writeFileSync("data/sources.json", JSON.stringify(sources, null, 2) + "\n");
  return rows;
}

// ---- refresh: keep the records current from what the hourly watch read ----
// ingest/watch.js calls this after it saves data/watchlist.json (never on --dry). No Graph call: it rebuilds from the watch list's stored
// profile fields (website, bio, place) and the sources, then reads (project fetcher, no Instagram page) only the brands that are new or
// whose Graph website or bio changed, at most REFRESH_MAX a run (the rest wait for the next hour, since they stay "changed" against the
// file until they are read), and wires any finder that read proves. --no-fetch: rebuild only.
export const REFRESH_MAX = 15;
export async function refresh({ now = new Date(), noFetch = false, max = REFRESH_MAX, file = FILE, log = () => {} } = {}) {
  const { changedIds } = await import("../ingest/lib/brand-socials.js");
  const prev = load(file);
  const data = rebuild({ now, file, write: false });
  const changed = prev ? changedIds(prev, data) : [];
  if (noFetch || !changed.length) {
    // nothing to read: write only when a record moved (a name, a place, a hand-kept field), never for the timestamp alone
    if (JSON.stringify(prev?.brands) !== JSON.stringify(data.brands)) save(data, file);
    return { changed: changed.length, read: 0, wired: [], line: `brand-socials: ${data.brands.length} brands, ${changed.length} changed${noFetch && changed.length ? " (not read: --no-fetch)" : ""}` };
  }
  const { createFetcher } = await import("../ingest/lib/fetch.js");
  const fetcher = createFetcher();
  const batch = new Set(changed.slice(0, max));
  const before = new Map(data.brands.filter((b) => batch.has(b.id)).map((b) => [b.id, FINDERS.filter((f) => b.channels[f]).join(",")]));
  await readPass(data, { fetcher, now, only: batch, events: false, log });
  save(data, file);
  // Wire only the brands whose finders this read changed (a new finder, or a first one).
  const fresh = new Set([...batch].filter((id) => { const b = data.brands.find((x) => x.id === id); return b && FINDERS.some((f) => b.channels[f]) && FINDERS.filter((f) => b.channels[f]).join(",") !== before.get(id); }));
  const wired = fresh.size ? (await wire(data, { fetcher, now, apply: true, only: fresh, log })).filter((r) => /^(set|new row)/.test(r.action)) : [];
  if (wired.length) rebuild({ now, file }); // fold the new rows' watch-list records into them
  return { changed: changed.length, read: batch.size, wired: wired.map((r) => `${r.id}: ${r.action}`), line: `brand-socials: ${data.brands.length} brands, ${changed.length} changed, ${batch.size} read, ${wired.length} wired${wired.length ? ` (${wired.map((r) => r.action).join("; ")})` : ""}` };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("tools/brand-socials.js")) {
  if (flags.has("--refresh")) { const r = await refresh({ noFetch: flags.has("--no-fetch"), log: console.log }); console.log(r.line); for (const w of r.wired) console.log(`  ${w}`); process.exit(0); }
  if (flags.has("--report")) { for (const l of report(load())) console.log(l); }
  else if (flags.has("--wire")) {
    const { createFetcher } = await import("../ingest/lib/fetch.js");
    const rows = await wire(load(), { fetcher: createFetcher(), apply: flags.has("--apply") });
    fs.writeFileSync(opt("--out") || ".cache/brand-socials-wire.json", JSON.stringify(rows, null, 1));
    for (const r of rows) console.log(`${r.id.padEnd(30)} ${r.action.padEnd(36)} ${r.tried.map((t) => `${t.f}: ${t.err ? "ERR " + t.err : `${t.upcoming} upcoming, ${t.fresh} new`}`).join("; ")}`);
    const sum = (k, rs = rows) => rs.reduce((n, r) => n + (r.tried[0]?.[k] || 0), 0);
    const by = (re) => rows.filter((r) => re.test(r.action));
    console.log(`wire: ${rows.length} brands with a finder; best finder gives ${sum("upcoming")} upcoming dated events (${sum("validated")} marked validation: finder), ${sum("fresh")} not on the map`);
    for (const [label, re] of [["already wired", /^already/], ["set on a source row", /^set/], ["new source row", /^new row/], ["kept another schedule", /^keeps/], ["not wired", /^(no row|none)/]]) { const rs = by(re); console.log(`  ${label.padEnd(22)} ${String(rs.length).padStart(3)} brands, ${sum("upcoming", rs)} upcoming, ${sum("fresh", rs)} new`); }
    process.exit(0);
  }
  else if (flags.has("--read")) {
    const { createFetcher } = await import("../ingest/lib/fetch.js");
    const data = rebuild({ write: false });
    const before = coverage(data);
    const r = await readPass(data, { fetcher: createFetcher(), only: opt("--only"), events: !flags.has("--no-events") });
    save(data);
    rebuild(); // fold watch-list records into source records a page just gave a handle
    console.log(`read pass: ${r.stats.pages} pages read, ${r.stats.robots} closed by robots.txt, ${r.stats.failed} failed, ${r.seconds} s; 429 from: ${r.dead.join(", ") || "none"}`);
    console.log(`channels set or proven: ${JSON.stringify(r.stats.found)}; brands with a finder ${before.anyFinder} -> ${coverage(load()).anyFinder}`);
    for (const l of report(load())) console.log(l);
    process.exit(0);
  } else for (const l of report(rebuild())) console.log(l);
}

// New pop-up brands from the event finders' own public listings (docs/BRAND-SOCIALS.md, "Finding new brands").
//   node tools/brand-discover.js --collect [--only mato,luma,eventbrite]   read the listings -> .cache/brand-discover.json
//   node tools/brand-discover.js --prove                                  read each candidate's finder page and site -> proofs in the same file
//   node tools/brand-discover.js --apply                                  add proven brands: watch-list candidates (rows added only) and
//                                                                         source rows wired to their finder
//   node tools/brand-discover.js --fill [--apply]                         fill missing Instagram handles on known brands
//
// Where candidates come from (all public, project fetcher, robots.txt, 1 request a second a host; no Instagram, Facebook or TikTok page):
//   ma.to       the US city pages (ingest/lib/mato-city.js crawlMato, no sitemap): matcha events and the venue behind each.
//   Luma        luma.com/discover places and their public event lists (ingest/lib/sites/luma.js discover): matcha events and the calendar
//               behind each, with the handle the calendar itself declares.
//   Eventbrite  the matcha search page of each of the 50 largest cities and the event pages it lists (ingest/lib/sites/eventbrite.js
//               discover with an exact city list: no crawl beyond those pages), then each new organizer's page.
// What counts as proof (the brand-socials rules): a finder page that names the handle (a ma.to venue page's Instagram link, a Luma
// calendar's own instagram_handle, an Eventbrite organizer's social block or bio), or the brand's own site that links it; a handle must
// fit the brand's name (fitsBrand, the distinctive-word check). A candidate with a site and no handle gets a source row only.
import fs from "node:fs";
import { createFetcher } from "../ingest/lib/fetch.js";
import { classify, pageHandles, textHandles, lumaInfo, ebOrganizerInfo, fitsBrand, setChannel, save, load as loadSocials, FILE as SOCIALS_FILE } from "../ingest/lib/brand-socials.js";
import { hasMatcha, slugHasMatcha } from "../ingest/adapters/mato.js";
import { findCity, crawlCities } from "../ingest/lib/cities.js";
import { newAccount, slug as slugOf } from "../ingest/lib/watchlist.js";
import { displayName } from "../ingest/lib/names.js";

export const STATE = ".cache/brand-discover.json";
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const lc = (s) => String(s || "").toLowerCase();
const today = () => new Date().toISOString().slice(0, 10);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

// ---- collect ----
async function collect(fetcher, which) {
  const sources = readJson("data/sources.json", []);
  const out = readJson(STATE, { candidates: {} });
  const add = (key, c) => { const cur = out.candidates[key]; out.candidates[key] = cur ? { ...cur, events: [...cur.events, ...c.events].slice(0, 12) } : c; };
  const ev = (r) => ({ title: r.hints?.title || String(r.text || "").slice(0, 80), start: r.hints?.start || null, city: r.hints?.city || null, state: r.hints?.state || null, url: r.source_url });
  if (which.has("mato")) {
    const { crawlMato } = await import("../ingest/lib/mato-city.js");
    const r = await crawlMato(fetcher, { sources, sitemap: false, cap: 400, cityFile: ".cache/mato-cities.json" });
    console.log(`ma.to: ${r.stats.usCities} US cities, ${r.stats.cityPages} city pages, ${r.stats.matchaCards} matcha cards, ${r.stats.kept} kept events`);
    for (const k of r.kept) {
      const f = k.found;
      add(`mato:${lc(f.venueSlug)}`, { finder: "mato", url: `https://ma.to/venue/${f.venueSlug}`, slug: f.venueSlug, name: f.venueName || f.venueSlug, city: f.city, state: f.state, events: [{ title: f.ld?.name || "", start: f.ld?.startDate || null, city: f.city, state: f.state, url: k.url }] });
    }
  }
  // ma.to beyond the nearest 18 a city page shows: the matcha event slugs the daily run's sitemap scan cached (ingest/lib/mato-city.js
  // writes .cache/mato-sitemap.json in the checkout that runs it; read here, never written), one event page each, upcoming only.
  if (which.has("mato-sitemap")) {
    const { parseEventPage } = await import("../ingest/lib/mato-city.js");
    const { slugDate } = await import("../ingest/adapters/mato.js");
    const file = [opt("--sitemap-cache"), ".cache/mato-sitemap.json", "../../../.cache/mato-sitemap.json"].filter(Boolean).find((f) => fs.existsSync(f));
    const slugs = (readJson(file, { slugs: [] }).slugs || []).filter((s) => { const d = slugDate(s); return d === null || d >= Date.now() - 86400000; });
    let kept = 0;
    for (const s of slugs) {
      const url = `https://ma.to/event/${s}`;
      const r = await fetcher.get(url);
      if (r.status === 429) { console.log("ma.to answered 429; stopping"); break; }
      const f = r.ok ? parseEventPage(r.text, null) : null;
      if (!f?.venueSlug || (f.country && f.country !== "US") || !f.state) continue;
      if (!hasMatcha(f.ld?.name, f.ld?.description, f.venueName) && !slugHasMatcha(s)) continue;
      kept++;
      add(`mato:${lc(f.venueSlug)}`, { finder: "mato", url: `https://ma.to/venue/${f.venueSlug}`, slug: f.venueSlug, name: f.venueName || f.venueSlug, city: f.city, state: f.state, events: [{ title: f.ld?.name || "", start: f.ld?.startDate || null, city: f.city, state: f.state, url }] });
    }
    console.log(`ma.to sitemap: ${slugs.length} upcoming matcha slugs from ${file}, ${kept} US events kept`);
  }
  // Eventbrite event pages, slowly (the site answers 429 after about 40 fast fetches): the matcha events of the cached city listings,
  // one page every EB_GAP_MS, stopping at the first 429; pages already read are remembered, so a later run continues.
  if (which.has("eventbrite-pages")) {
    const { parseListing, parseEventPage: ebEvent, cityUrl } = await import("../ingest/lib/sites/eventbrite.js");
    const gap = +(opt("--gap") || 4000), max = +(opt("--max") || 60);
    out.eb_read = out.eb_read || {};
    const top = crawlCities().filter((c) => c.name !== "Brooklyn").slice(0, 50);
    const events = new Map();
    for (const c of top) {
      const r = await fetcher.get(cityUrl(c));
      if (!r.ok) continue;
      for (const h of parseListing(r.text)) if (!events.has(h.url)) events.set(h.url, { city: c.name, state: c.state });
    }
    let n = 0;
    for (const [url, city] of events) {
      if (out.eb_read[url] || n >= max) continue;
      await new Promise((res) => setTimeout(res, gap));
      const r = await fetcher.get(url);
      if (r.status === 429) { console.log(`eventbrite answered 429 after ${n} event pages; run again later to continue`); break; }
      n++;
      out.eb_read[url] = r.status || 0;
      const raw = r.ok ? ebEvent(r.text, url, city) : null;
      const org = raw?.organizer?.url;
      if (!org || !/\/o\//.test(org)) continue;
      add(`eventbrite:${/(\d{6,})$/.exec(org.replace(/\/+$/, ""))?.[1] || lc(org)}`, { finder: "eventbrite", url: org.replace(/[?#].*$/, ""), name: raw.organizer.name || "", city: raw.hints.city, state: raw.hints.state, events: [ev(raw)] });
    }
    console.log(`eventbrite: ${events.size} matcha events listed in ${top.length} cities, ${Object.keys(out.eb_read).length} event pages read so far (${n} this run)`);
  }
  if (which.has("luma")) {
    const luma = (await import("../ingest/lib/sites/luma.js")).default;
    const r = await luma.discover({ fetcher, sources, cap: 400, pages: 3 });
    console.log(`luma: ${JSON.stringify(r.stats)}; ${r.items.length} matcha events`);
    for (const raw of r.items) {
      const url = raw.organizer?.url;
      if (!url) continue;
      add(`luma:${lc(url.split("/").pop())}`, { finder: "luma", url, name: raw.organizer.name || "", handle: raw.handle || null, city: raw.hints.city, state: raw.hints.state, events: [ev(raw)] });
    }
  }
  if (which.has("eventbrite")) {
    const eb = (await import("../ingest/lib/sites/eventbrite.js")).default;
    const top = crawlCities().filter((c) => c.name !== "Brooklyn").slice(0, 50); // city entries (cityOf passes objects through)
    const r = await eb.discover({ fetcher, sources, cap: 300, only: top });
    console.log(`eventbrite: ${JSON.stringify(r.stats)}; ${r.items.length} matcha events`);
    for (const raw of r.items) {
      const url = raw.organizer?.url;
      if (!url || !/\/o\//.test(url)) continue;
      add(`eventbrite:${/(\d{6,})$/.exec(url.replace(/\/+$/, ""))?.[1] || lc(url)}`, { finder: "eventbrite", url: url.replace(/[?#].*$/, ""), name: raw.organizer.name || "", city: raw.hints.city, state: raw.hints.state, events: [ev(raw)] });
    }
  }
  out.collected = new Date().toISOString();
  fs.mkdirSync(".cache", { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(out, null, 1));
  return out;
}

// ---- known brands: handles, finder pages and sites we already hold ----
function known() {
  const sources = readJson("data/sources.json", []);
  const wl = readJson("data/watchlist.json", { accounts: [] }).accounts;
  const socials = loadSocials(SOCIALS_FILE) || { brands: [] };
  const handles = new Set([...wl.map((a) => lc(a.handle)), ...sources.map((s) => lc(s.instagram)).filter(Boolean), ...socials.brands.map((b) => lc(b.channels.instagram?.value)).filter(Boolean)]);
  // An Eventbrite organizer is the same page under any slug: compare by its id.
  const norm = (u) => { const id = /eventbrite\.[a-z.]+\/o\/(?:[^/?#]*-)?(\d{6,})/i.exec(String(u || ""))?.[1]; return id ? `eventbrite:${id}` : lc(u).replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, ""); };
  const urls = new Set();
  for (const s of sources) for (const u of [s.schedule_url, s.website]) if (u) urls.add(norm(u));
  for (const b of socials.brands) {
    for (const [ch, v] of Object.entries(b.channels)) {
      if (ch === "mato") urls.add(norm(`ma.to/venue/${v.value}`));
      else if (/^https?:/.test(v.value)) urls.add(norm(v.value));
    }
  }
  return { handles, urls, norm, sources, wl };
}

// ---- prove ----
const SITE_SKIP = /(^|\.)(instagram\.com|facebook\.com|tiktok\.com|threads\.net|ma\.to|luma\.com|lu\.ma|eventbrite\.[a-z.]+)$/i;
async function siteHandle(fetcher, url, name) {
  const r = await fetcher.get(url).catch(() => ({ ok: false }));
  if (!r.ok) return { status: r.blocked ? "robots" : r.status || 0, all: [] };
  const all = pageHandles(r.text).instagram;
  const hs = all.filter((h) => fitsBrand(h, name));
  return { status: r.status, handle: hs.length === 1 ? hs[0] : null, many: hs.length > 1 ? hs : null, all };
}

async function prove(fetcher) {
  const st = readJson(STATE, { candidates: {} });
  const k = known();
  let n = 0;
  for (const [key, c] of Object.entries(st.candidates)) {
    if (c.proof && c.proof.checked === today()) continue;
    const p = { checked: today(), handle: null, from: null, site: null, site_from: null, why: null, pages: [] };
    if (k.urls.has(k.norm(c.url))) { p.why = "finder already on a known brand"; c.proof = p; continue; }
    let name = c.name;
    if (c.finder === "mato") {
      const r = await fetcher.get(c.url);
      p.pages.push(`${c.url} ${r.blocked ? "robots" : r.status}`);
      if (r.ok) {
        const hs = pageHandles(r.text).instagram;
        const fit = hs.filter((h) => fitsBrand(h, name) || fitsBrand(h, c.slug));
        if (fit.length === 1) { p.handle = fit[0]; p.from = c.url; }
        else if (hs.length) p.why = `venue page links ${hs.map((h) => "@" + h).join(", ")}, none fits "${name}"`;
        const site = pageSites(r.text)[0];
        if (site) { p.site = site; p.site_from = c.url; }
      }
    } else if (c.finder === "luma") {
      const r = await fetcher.get(c.url);
      p.pages.push(`${c.url} ${r.blocked ? "robots" : r.status}`);
      const info = r.ok ? lumaInfo(r.text) : null;
      if (info?.kind === "calendar") {
        name = info.calendar.name || name;
        c.ics = info.calendar.ics;
        if (info.calendar.instagram && fitsBrand(info.calendar.instagram, name)) { p.handle = info.calendar.instagram; p.from = info.calendar.url; }
        else if (info.calendar.instagram) p.why = `calendar declares @${info.calendar.instagram}, which does not fit "${name}"`;
        if (info.calendar.website) { const w = classify(info.calendar.website); if (w?.channel === "website") { p.site = w.value; p.site_from = info.calendar.url; } else if (w?.channel === "instagram" && !p.handle && fitsBrand(w.value, name)) { p.handle = w.value; p.from = info.calendar.url; } }
        if (info.calendar.tiktok) c.tiktok = info.calendar.tiktok;
      } else p.why = r.ok ? "not a calendar page" : `HTTP ${r.status}`;
    } else if (c.finder === "eventbrite") {
      await new Promise((res) => setTimeout(res, 4000)); // Eventbrite answers 429 to a faster pace
      const r = await fetcher.get(c.url);
      p.pages.push(`${c.url} ${r.blocked ? "robots" : r.status}`);
      if (r.status === 429) { console.log("eventbrite answered 429; stopping its organizer reads"); c.proof = null; break; }
      const info = r.ok ? ebOrganizerInfo(r.text) : null;
      if (info) {
        name = info.name || name;
        const fit = info.instagram.filter((h) => fitsBrand(h, name));
        if (fit.length === 1) { p.handle = fit[0]; p.from = info.url; }
        if (info.website) { p.site = info.website; p.site_from = info.url; }
      }
    }
    // The brand's own site, when a finder page named one: its Instagram link (one, fitting the name).
    if (!p.handle && p.site && !SITE_SKIP.test(new URL(p.site).hostname)) {
      const s = await siteHandle(fetcher, p.site, name);
      p.pages.push(`${p.site} ${s.status}`);
      p.site_handles = s.all; // every account the site links: a known brand's handle among them makes the organizer that brand's
      if (s.handle) { p.handle = s.handle; p.from = p.site; }
      else if (s.many) p.why = `site links ${s.many.map((h) => "@" + h).join(", ")}`;
    }
    if (p.handle && k.handles.has(lc(p.handle))) p.why = `@${p.handle} already on the watch list or a source`;
    // A site that names a known brand's handle when no handle fit the organizer's name (Vale Matcha's organizer "Vale Matcha & Coffee"
    // links valenow.com, which links @valematcha).
    if (!p.handle && p.site_handles?.length) { const kh = p.site_handles.filter((h) => k.handles.has(lc(h))); if (kh.length) p.known_handles = kh; }
    if (!p.handle && !p.site && !p.why) p.why = "no handle or site on the finder page";
    c.name = name;
    c.proof = p;
    if (++n % 25 === 0) { console.log(`  proved ${n}`); fs.writeFileSync(STATE, JSON.stringify(st, null, 1)); }
  }
  fs.writeFileSync(STATE, JSON.stringify(st, null, 1));
  return st;
}

// Own-site links on a finder page (not social, not a finder, not ma.to's own).
function pageSites(html) {
  const out = [];
  for (const m of String(html).matchAll(/href="(https?:\/\/[^"]+)"/g)) {
    const c = classify(m[1]);
    if (c?.channel === "website" && !/(^|\.)(ma\.to|mato\.app|apple\.com|google\.com|vercel\.app)$/i.test(new URL(c.value).hostname) && !out.includes(c.value)) out.push(c.value);
  }
  return out;
}

// The watch list is a state file the hourly run rewrites: write it in the indent and line endings it has, so the diff is the rows added.
function writeKeepingFormat(file, data) {
  const text = fs.readFileSync(file, "utf8");
  const indent = /\n( +)"/.exec(text)?.[1].length || 2;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  fs.writeFileSync(file, JSON.stringify(data, null, indent).replace(/\n/g, eol) + eol);
}

// ---- apply ----
const FINDER_ROW = {
  mato: (c) => ({ schedule_url: c.url, schedule_kind: "website", adapter: "mato" }),
  luma: (c) => ({ schedule_url: c.url, schedule_kind: "website", adapter: "luma" }),
  eventbrite: (c) => ({ schedule_url: c.url, schedule_kind: "eventbrite", adapter: "eventbrite" }),
};
function apply() {
  const st = readJson(STATE, { candidates: {} });
  const k = known();
  const wlFile = readJson("data/watchlist.json", null);
  const sources = k.sources;
  const ids = new Set(sources.map((s) => s.id));
  const added = { watch: [], sources: [], skipped: [], known: [], hosts: [] };
  const seenHandle = new Set();
  // (a) A known brand's finder: its handle is printed on the organizer page, or the organizer's site links the brand's handle, or the
  // organizer's site is the brand's site. The finder joins the brand's record (the wiring step decides whether a source reads it).
  const socials = loadSocials(SOCIALS_FILE);
  const byHandle = new Map(socials.brands.filter((b) => b.channels.instagram).map((b) => [lc(b.channels.instagram.value), b]));
  const bySite = new Map(socials.brands.filter((b) => b.channels.website).map((b) => [k.norm(b.channels.website.value), b]));
  for (const c of Object.values(st.candidates)) {
    const p = c.proof;
    if (!p || k.urls.has(k.norm(c.url))) continue;
    // A site match alone is not enough (moodymatcharitual's Graph website is jiarencafe.com, the cafe that hosts it): the brand must
    // also fit the organizer's name.
    const siteRec = p.site ? bySite.get(k.norm(p.site)) : null;
    const rec = (p.handle && byHandle.get(lc(p.handle))) || (p.known_handles || []).map((h) => byHandle.get(lc(h))).find(Boolean)
      || (siteRec && fitsBrand(siteRec.channels.instagram?.value || siteRec.brand, c.name || "") ? siteRec : null);
    if (!rec) continue;
    const value = c.finder === "mato" ? c.slug : c.url;
    if (setChannel(rec, c.finder, value, c.url, today(), c.ics ? { ics: c.ics } : {})) added.known.push({ id: rec.id, finder: c.finder, url: c.url, via: p.handle ? `@${p.handle} on ${p.from}` : p.known_handles ? `site ${p.site} links @${p.known_handles.join(", @")}` : `site ${p.site}` });
    c.proof.why = `finder of the known brand ${rec.id}`;
  }
  if (added.known.length) save(socials, SOCIALS_FILE);
  // (b) New brands. An organizer that hosted one matcha event (a pilates studio, a ceramics studio, a museum, a hotel) is a host, not a
  // pop-up brand: it joins only when its name or handle reads as food or drink, and never a brand-wide hotel or gym account.
  const FOOD = /matcha|\btea\b|\bteas\b|tea ?house|cafe|café|coffee|bakery|boba|dessert|sweets|patisserie|creamery|kitchen|\bbar\b/i;
  const CHAIN = /hilton|sonesta|marriott|hyatt|equinox|museum|university|library/i;
  for (const [key, c] of Object.entries(st.candidates)) {
    const p = c.proof;
    if (!p || (!p.handle && !p.site) || /known brand/.test(p.why || "")) continue;
    const label = `${c.name || ""} ${p.handle || ""}`;
    if (!FOOD.test(label) || CHAIN.test(label)) { if (p.handle || p.site) added.hosts.push(`${c.name} (${p.handle ? "@" + p.handle : p.site}, ${c.city}, ${c.state}): ${c.events[0]?.title || ""}`); continue; }
    if (p.handle && (k.handles.has(lc(p.handle)) || seenHandle.has(lc(p.handle)))) continue;
    if (k.urls.has(k.norm(c.url)) || (p.site && k.urls.has(k.norm(p.site)))) continue;
    const ev = c.events.find((e) => e.state) || {};
    const place = [[c.city, c.state], [ev.city, ev.state]].map(([ci, s]) => { const hit = ci && s ? findCity(ci, s) : null; return hit && hit.state === s ? { city: hit.name, state: s } : null; }).find(Boolean);
    const brand = displayName(c.name || p.handle || key);
    const matchaName = hasMatcha(brand) || slugHasMatcha(p.handle || "") || slugHasMatcha(c.slug || "");
    const note = `Found by the brand-socials lane on ${c.finder} (${c.url}); ${p.handle ? `handle printed on ${p.from}` : `site printed on ${p.site_from}`}. Matcha events seen: ${c.events.slice(0, 2).map((e) => `${e.title} (${String(e.start || "").slice(0, 10)})`).join("; ")}.`;
    if (p.handle) {
      seenHandle.add(lc(p.handle));
      const row = newAccount({ handle: p.handle, status: "candidate", found_via: "search", found_from: p.from, notes: note.slice(0, 300), ...(place ? { city: place.city, state: place.state, place_from: "event" } : {}) });
      wlFile.accounts.push(row);
      added.watch.push({ handle: p.handle, finder: c.finder, city: place?.city || c.city, state: place?.state || c.state });
    }
    if (!place) { added.skipped.push(`${brand}: no listed home city (${c.city}, ${c.state})`); continue; }
    let id = slugOf(p.handle || brand);
    if (ids.has(id)) id = `${id}-${c.finder}`;
    if (ids.has(id)) { added.skipped.push(`${brand}: id ${id} taken`); continue; }
    ids.add(id);
    const kind = matchaName ? "popup" : "venue";
    sources.push({
      id, brand, kind, category: "matcha", kind_note: kind === "venue" ? "Found through a finder's matcha listing; only its matcha events are kept." : null,
      home_city: place.city, home_state: place.state, website: p.site || null, instagram: p.handle || null, tiktok: c.tiktok || null,
      ...FINDER_ROW[c.finder](c), active: true, notes: note, added: today(), verified: today(),
    });
    added.sources.push({ id, brand, finder: c.finder, kind, city: place.city, state: place.state, handle: p.handle || null });
  }
  if (added.watch.length) writeKeepingFormat("data/watchlist.json", wlFile);
  if (added.sources.length) fs.writeFileSync("data/sources.json", JSON.stringify(sources, null, 2) + "\n");
  fs.writeFileSync(".cache/brand-discover-applied.json", JSON.stringify(added, null, 1));
  return added;
}

// ---- fill: missing Instagram handles on known brands ----
// For each brand record with no handle: the public pages its source row cites in `notes` (articles, guides, market pages), the event
// pages of its events on the map, and its schedule page. A page proves a handle when it links or prints exactly one handle that fits the
// brand's name (fitsBrand); a handle another brand already holds is left alone. --apply writes the handle on the record (a page proof)
// and on the source row, whose next watch then seeds it onto the watch list.
const NOT_PAGE = /(^|\.)(instagram\.com|facebook\.com|fb\.com|tiktok\.com|threads\.net|yelp\.com|google\.[a-z.]+|goo\.gl|x\.com|twitter\.com|linktr\.ee)$/i;
async function fill(fetcher, write) {

  const socials = loadSocials(SOCIALS_FILE);
  const sources = readJson("data/sources.json", []);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const evs = [].concat(readJson("data/events.json", [])?.events || readJson("data/events.json", []));
  const held = new Set([...sources.map((s) => lc(s.instagram)).filter(Boolean), ...socials.brands.map((b) => lc(b.channels.instagram?.value)).filter(Boolean)]);
  const res = { tried: 0, filled: [], ambiguous: [], none: 0 };
  for (const b of socials.brands) {
    if (b.channels.instagram) continue;
    const s = b.source_id ? byId.get(b.source_id) : null;
    const urls = new Set();
    for (const m of String(s?.notes || "").matchAll(/https?:\/\/[^\s)"',;]+/g)) urls.add(m[0].replace(/[.]+$/, ""));
    for (const e of evs) if (s && e.source_id === s.id && e.source_url) urls.add(e.source_url);
    for (const u of [s?.schedule_url, s?.website]) if (u) urls.add(u);
    const pages = [...urls].filter((u) => { try { return !NOT_PAGE.test(new URL(u).hostname); } catch { return false; } }).slice(0, 5);
    if (!pages.length) { res.none++; continue; }
    res.tried++;
    const found = new Map(); // handle -> page
    for (const u of pages) {
      const r = await fetcher.get(u).catch(() => ({ ok: false }));
      b.read = b.read || {};
      b.read[u] = { status: r.blocked ? "robots" : r.status || 0, checked: today() };
      if (!r.ok) continue;
      const visible = r.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
      for (const h of [...pageHandles(r.text).instagram, ...textHandles(visible)]) if (fitsBrand(h, b.brand) && !found.has(h)) found.set(h, u);
    }
    const hs = [...found.keys()];
    if (hs.length === 1 && !held.has(hs[0])) {
      res.filled.push({ id: b.id, brand: b.brand, handle: hs[0], from: found.get(hs[0]) });
      if (write) {
        setChannel(b, "instagram", hs[0], found.get(hs[0]), today());
        held.add(hs[0]);
        if (s && !s.instagram) { s.instagram = hs[0]; s.notes = `${s.notes} Instagram @${hs[0]} printed on ${found.get(hs[0])} (brand-socials lane, ${today()}).`.trim(); }
      }
    } else if (hs.length > 1) res.ambiguous.push(`${b.id}: ${hs.join(", ")}`);
    else if (hs.length === 1) res.ambiguous.push(`${b.id}: @${hs[0]} is already another brand's`);
  }
  if (write) { save(socials, SOCIALS_FILE); fs.writeFileSync("data/sources.json", JSON.stringify(sources, null, 2) + "\n"); }
  return res;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("tools/brand-discover.js")) {
  if (has("--fill")) {
    const r = await fill(createFetcher(), has("--apply"));
    console.log(`fill: ${r.tried} brands with pages to read, ${r.none} with none; ${r.filled.length} handles found${has("--apply") ? " and written" : ""}`);
    for (const f of r.filled) console.log(`  ${f.id.padEnd(30)} @${f.handle.padEnd(24)} ${f.from}`);
    for (const a of r.ambiguous) console.log(`  not taken: ${a}`);
    process.exit(0);
  }
  const fetcher = createFetcher();
  if (has("--collect")) await collect(fetcher, new Set((opt("--only") || "mato,luma,eventbrite").split(",")));
  if (has("--prove")) {
    const st = await prove(fetcher);
    const cs = Object.values(st.candidates);
    const by = (f) => cs.filter((c) => c.finder === f);
    for (const f of ["mato", "luma", "eventbrite"]) console.log(`${f}: ${by(f).length} candidates, ${by(f).filter((c) => c.proof?.handle && !/already/.test(c.proof.why || "")).length} new handles proven, ${by(f).filter((c) => !c.proof?.handle && c.proof?.site).length} site only`);
  }
  if (has("--apply")) { const a = apply(); console.log(`apply: ${a.watch.length} watch-list candidates, ${a.sources.length} source rows, ${a.known.length} finders joined known brands, ${a.hosts.length} hosts left out, ${a.skipped.length} skipped`); console.log(JSON.stringify(a, null, 1)); }
  process.exit(0);
}

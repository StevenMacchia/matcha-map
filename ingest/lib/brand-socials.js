// Brand socials: one record per matcha pop-up brand in the US with every channel it publishes (data/brand-socials.json,
// schema data/schema/brand-socials.schema.json, builder tools/brand-socials.js, docs/BRAND-SOCIALS.md).
//
// Who gets a record: every row of data/sources.json, and every account of data/watchlist.json that is not a host (role "host" is
// data/hosts.json's) and is either `watching` (proven) or has produced a pop-up (`hits` > 0). An account whose source_id or handle
// matches a source row joins that row's record; the rest get the id `ig:<handle>` (or `tt:<handle>` for a TikTok-only account).
//
// Channels: instagram, tiktok, website, link_in_bio, eventbrite (organizer page), luma (calendar page and its public ICS), mato (venue
// slug) and newsletter. Each is {value, from, checked}: `from` is the public page that prints it (an http URL), or `graph:website` /
// `graph:bio` / `graph:username` (the account's Instagram Graph profile fields as the watch last read them), or `data/sources.json` /
// `data/watchlist.json` (a row an earlier lane checked by hand; the read pass upgrades it to a page when one prints it). A channel is
// never guessed: a handle that only looks right (a ma.to slug equal to the Instagram handle) counts only when the finder page links that
// same Instagram account.
//
// This file is pure (no network, no disk) apart from load/save; the read pass (tools/brand-socials.js --read) fetches pages through
// the project fetcher and hands the html to the readers here.
import fs from "node:fs";

export const FILE = "data/brand-socials.json";
export const CHANNELS = ["instagram", "tiktok", "website", "link_in_bio", "eventbrite", "luma", "mato", "newsletter"];
export const FINDERS = ["eventbrite", "luma", "mato"];

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const lc = (s) => String(s || "").trim().toLowerCase();
// Two values of one channel are the same when they differ only in scheme, "www." or a trailing slash.
export const same = (a, b) => { const n = (x) => lc(x).replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, ""); return n(a) === n(b); };

// Link-in-bio hosts (a page of links, not a site of the brand's own).
const LINK_IN_BIO = /(^|\.)(linktr\.ee|beacons\.ai|linkin\.bio|hoo\.be|bio\.site|lnk\.bio|tap\.bio|campsite\.bio|stan\.store|komi\.io|milkshake\.app|solo\.to|snipfeed\.co|linkfly\.to|msha\.ke|link\.me|allmylinks\.com|linkpop\.com|withkoji\.com|later\.com|flow\.page|direct\.me|bento\.me|carrd\.co|taplink\.cc|linkr\.bio|biolinky\.co|shor\.by|lynx\.bio)$/i;
// Hosts that are neither the brand's own site nor a channel we keep (social, marketplaces, ordering, payment, forms, maps, shorteners).
const NOT_OWN = /(^|\.)(instagram\.com|facebook\.com|fb\.com|fb\.me|threads\.net|threads\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|pinterest\.com|snapchat\.com|spotify\.com|discord\.gg|discord\.com|twitch\.tv|linkedin\.com|tiktok\.com|partiful\.com|posh\.vip|eventeny\.com|sweatpals\.com|meetup\.com|allevents\.in|marketspread\.com|amazon\.com|a\.co|etsy\.com|shop\.app|shopmy\.us|hotplate\.com|toasttab\.com|doordash\.com|ubereats\.com|grubhub\.com|squareup\.com|square\.link|sevenrooms\.com|opentable\.com|resy\.com|calendly\.com|venmo\.com|cash\.app|paypal\.com|paypal\.me|zelle\.com|ko-fi\.com|patreon\.com|gofundme\.com|forms\.gle|docs\.google\.com|google\.com|goo\.gl|maps\.app\.goo\.gl|g\.page|tally\.so|jotform\.com|typeform\.com|tinyurl\.com|bit\.ly|wa\.me|t\.me|getpie\.app|getpie\.at|apple\.com|yelp\.com|crowdwork\.com|tockhq\.com|exploretock\.com|wixsite\.com)$/i;
const NEWSLETTER = /(^|\.)(substack\.com|mailchi\.mp|list-manage\.com|beehiiv\.com|buttondown\.email|buttondown\.com|kit\.com|convertkit\.com|ck\.page|flodesk\.com|mailerlite\.com|eepurl\.com|tinyletter\.com|ghost\.io)$/i;
// Paths on instagram.com that are not an account.
const IG_NOT_USER = /^(p|reel|reels|tv|explore|stories|accounts|about|direct|legal|developer|web|s|share|_u|ar)$/i;
const HANDLE = /^[a-z0-9._]{1,30}$/i;

// One url -> {channel, value, url} or null. channel is one of CHANNELS, or "eventbrite_event" / "luma_page" / "mato_event" (a page that
// the read pass resolves to an organizer, calendar or venue) or "lead" (partiful, posh: kept as leads, not channels).
export function classify(raw) {
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(String(raw)) ? String(raw) : `https://${raw}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.replace(/^www\./, "").toLowerCase();
  if (!/\.[a-z]{2,}$/.test(h)) return null;
  if (/^(assets|cdn|static|js|fonts|img|images|media|scripts?)\d*\./.test(h)) return null; // a script or an image a page loads, not a link
  const seg = u.pathname.split("/").filter(Boolean);
  if (/(^|\.)instagram\.com$/.test(h)) {
    const s = (seg[0] || "").replace(/^@/, "");
    return s && !IG_NOT_USER.test(s) && HANDLE.test(s) ? { channel: "instagram", value: s.toLowerCase(), url: `https://www.instagram.com/${s.toLowerCase()}/` } : null;
  }
  if (/(^|\.)tiktok\.com$/.test(h)) {
    const s = seg[0] || "";
    return /^@[a-z0-9._]{2,24}$/i.test(s) ? { channel: "tiktok", value: s.slice(1).toLowerCase(), url: `https://www.tiktok.com/${s.toLowerCase()}` } : null;
  }
  if (h === "ma.to") {
    if (seg[0] === "venue" && seg[1]) return { channel: "mato", value: seg[1], url: `https://ma.to/venue/${seg[1]}` };
    if (seg[0] === "event" && seg[1]) return { channel: "mato_event", value: seg[1], url: `https://ma.to/event/${seg[1]}` };
    return null;
  }
  if (h === "luma.com" || h === "lu.ma") {
    if (!seg[0] || /^(discover|signin|login|create|home|calendar|explore|pricing|user|u|event|e|embed|join|check-in|ios|android|terms|privacy)$/i.test(seg[0])) {
      if (seg[0] === "embed" && seg[1] === "calendar" && /^cal-/.test(seg[2] || "")) return { channel: "luma_page", value: seg[2], url: `https://luma.com/embed/calendar/${seg[2]}` };
      return null;
    }
    return { channel: "luma_page", value: seg[0], url: `https://luma.com/${seg[0]}` };
  }
  if (h === "api.lu.ma" || h === "api2.luma.com") {
    const id = u.searchParams.get("id");
    return /^cal-/.test(id || "") ? { channel: "luma_page", value: id, url: `https://api.lu.ma/ics/get?entity=calendar&id=${id}` } : null;
  }
  const eb = /^(?:([a-z0-9-]+)\.)?eventbrite\.(?:com|ca|co\.uk|com\.au)$/.exec(h);
  if (eb) {
    const sub = eb[1] && !/^(www|help|blog|m)$/.test(eb[1]) ? eb[1] : null;
    if (seg[0] === "o" && /\d{6,}$/.test(seg[1] || "")) return { channel: "eventbrite", value: `https://www.eventbrite.com/o/${seg[1]}`, url: `https://www.eventbrite.com/o/${seg[1]}` };
    if (seg[0] === "e" && /\d{6,}$/.test(seg[1] || "")) return { channel: "eventbrite_event", value: seg[1], url: `https://www.eventbrite.com/e/${seg[1]}` };
    if (sub && !seg.length) return { channel: "eventbrite_event", value: sub, url: `https://${sub}.eventbrite.com/` }; // vanity organizer page: resolve to /o/
    return null;
  }
  if (h === "partiful.com" || h === "posh.vip") return { channel: "lead", value: u.href, url: u.href };
  if (/(^|\.)substack\.com$/.test(h)) {
    if (h === "substack.com") return /^@[a-z0-9_-]+$/i.test(seg[0] || "") ? { channel: "newsletter", value: `https://substack.com/${seg[0]}`, url: `https://substack.com/${seg[0]}` } : null;
    return { channel: "newsletter", value: `https://${h}`, url: `https://${h}` };
  }
  if (NEWSLETTER.test(h)) return { channel: "newsletter", value: u.href.replace(/[?#].*$/, ""), url: u.href };
  if (LINK_IN_BIO.test(h)) {
    const p = seg.map((x) => { try { return decodeURIComponent(x); } catch { return x; } }).join("/").replace(/#.*$/, "");
    return p || /\.carrd\.co$/.test(h) ? { channel: "link_in_bio", value: `https://${h}${p ? "/" + p : ""}`, url: u.href } : null;
  }
  if (NOT_OWN.test(h)) return null;
  // A website is the brand's site, so its value is the origin; the page that was linked stays in url.
  return { channel: "website", value: `${u.protocol}//${u.hostname}`, url: u.href };
}

// Urls printed in free text (an Instagram bio): http(s) links and bare domains with a path or a known link-in-bio or finder host.
// Email addresses are not urls.
export function textUrls(text) {
  const t = String(text || "").replace(/\S+@\S+\.\S+/g, " ");
  const out = [];
  for (const m of t.matchAll(/\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s)\]"'<>|,]*)?)/gi)) {
    const s = m[1].replace(/[.!?:;]+$/, "");
    if (!/^https?:\/\//i.test(s) && !/\/|^(linktr\.ee|beacons\.ai|lu\.ma|luma\.com|ma\.to)$|\.(com|co|org|net|shop|store|cafe|tea|ma|me|io|app|bio)$/i.test(s)) continue;
    if (/^\d+(\.\d+)+$/.test(s)) continue;
    out.push(s);
  }
  return out;
}

// "TikTok: @handle", "tiktok @handle", "TT @handle" in a bio -> handle or null. Only when the platform word sits right before the handle.
export function bioTiktok(text) {
  const m = /\b(?:tik\s?tok|tt)\b\s*(?:[:\-–|]|is)?\s*@([a-z0-9._]{2,24})\b/i.exec(String(text || ""));
  return m ? m[1].replace(/\.$/, "").toLowerCase() : null;
}

// Every channel a set of links names -> [{channel, value, url}] (deduped, first wins per channel+value).
export function linksToChannels(urls) {
  const out = [], seen = new Set();
  for (const raw of urls) {
    const c = classify(raw);
    if (!c) continue;
    const k = `${c.channel}|${lc(c.value)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

// All absolute links in a page's html (href and src attributes, plus urls escaped inside JSON blobs).
export function pageLinks(html) {
  const t = String(html || "");
  const out = new Set();
  for (const m of t.matchAll(/\b(?:href|src|content)\s*=\s*["']([^"']+)["']/gi)) if (/^(https?:)?\/\//i.test(m[1])) out.add(m[1].replace(/^\/\//, "https://").replace(/&amp;/g, "&"));
  for (const m of t.matchAll(/https?:\\?\/\\?\/[^"'\s<>\\]+/gi)) out.add(m[0].replace(/\\\//g, "/"));
  return [...out];
}

// Which record ids the watch list and the sources give. Pure. -> [{id, source, accounts:[...]}]
export function groupBrands(sources = [], accounts = []) {
  const groups = new Map();
  const bySource = new Map(), byHandle = new Map();
  for (const s of sources) {
    const g = { id: s.id, source: s, accounts: [] };
    groups.set(s.id, g);
    bySource.set(s.id, g);
    if (s.instagram) byHandle.set(`instagram|${lc(s.instagram)}`, g);
    if (s.tiktok) byHandle.set(`tiktok|${lc(s.tiktok)}`, g);
  }
  for (const a of accounts) {
    if (a.role === "host") continue;
    if (!(a.status === "watching" || a.hits > 0)) continue;
    const g = (a.source_id && bySource.get(a.source_id)) || byHandle.get(`${a.platform}|${lc(a.handle)}`);
    if (g) { g.accounts.push(a); continue; }
    const id = `${a.platform === "tiktok" ? "tt" : "ig"}:${lc(a.handle)}`;
    if (!groups.has(id)) groups.set(id, { id, source: null, accounts: [] });
    groups.get(id).accounts.push(a);
  }
  // A source row's own Instagram account that the watch list holds under another status still names the Graph fields.
  const byHandleAll = new Map(accounts.filter((a) => a.role !== "host").map((a) => [`${a.platform}|${lc(a.handle)}`, a]));
  for (const g of groups.values()) {
    if (!g.source?.instagram || g.accounts.some((a) => a.platform === "instagram")) continue;
    const a = byHandleAll.get(`instagram|${lc(g.source.instagram)}`);
    if (a) g.accounts.push(a);
  }
  return [...groups.values()].sort((x, y) => x.id.localeCompare(y.id));
}

const keepFound = (ch) => ch && /^https?:\/\//.test(ch.from || "");

// Put one channel on a record: the first proof wins, except that a page proof replaces a hand-kept or Graph one for a finder channel and
// a fresher Graph read replaces an older Graph read. A different value for the same channel goes to `also` (never silently dropped).
export function setChannel(rec, channel, value, from, checked, extra = {}) {
  if (!CHANNELS.includes(channel) || !value) return false;
  const cur = rec.channels[channel];
  const next = { value, from, checked: checked || null, ...extra };
  if (!cur) { rec.channels[channel] = next; return true; }
  if (same(cur.value, value)) {
    const rank = (x) => (/^https?:/.test(x) ? 2 : /^graph:/.test(x) ? 1 : 0);
    const upgrade = rank(from) > rank(cur.from) || (cur.from === from && checked && checked > (cur.checked || ""));
    if (upgrade || (extra.ics && !cur.ics)) { rec.channels[channel] = { ...cur, ...next, ics: extra.ics || cur.ics }; return true; }
    return false;
  }
  rec.also = rec.also || [];
  if (!rec.also.some((x) => x.channel === channel && same(x.value, value))) { rec.also.push({ channel, value, from, checked: checked || null }); return true; }
  return false;
}

// Build (or refresh) the records from sources + watch list, keeping everything a read pass found before (`prev`, the old file).
// Pure: returns {updated, brands}. Graph-derived channels are recomputed from the watch list's current fields every build, so a new
// website or bio the hourly watch read shows up on the next build without a Graph call.
export function build({ sources = [], accounts = [], prev = null, now = new Date() } = {}) {
  const prevById = new Map((prev?.brands || []).map((b) => [b.id, b]));
  // A source row with no handle whose record a read pass gave one (a finder or site page printed it) groups with that account, so the
  // watch-list record ig:<handle> folds into the source's record instead of standing beside it.
  const proven = (s) => { const v = prevById.get(s.id)?.channels?.instagram; return !s.instagram && keepFound(v) ? { ...s, instagram: v.value } : s; };
  const brands = [];
  for (const g of groupBrands(sources.map(proven), accounts)) {
    const s = g.source;
    // A watch-list record that just got a source row (ig:<handle> -> the row's id) keeps what read passes found under its old id.
    const old = prevById.get(g.id) || g.accounts.map((a) => prevById.get(`${a.platform === "tiktok" ? "tt" : "ig"}:${lc(a.handle)}`)).find(Boolean);
    const ig = g.accounts.find((a) => a.platform === "instagram" && (!s?.instagram || lc(a.handle) === lc(s.instagram))) || g.accounts.find((a) => a.platform === "instagram");
    const rec = {
      id: g.id,
      brand: s?.brand || (ig?.name ? String(ig.name).trim() : null) || g.accounts[0]?.handle,
      source_id: s?.id || null,
      city: s?.home_city || ig?.city || null,
      state: s?.home_state || ig?.state || null,
      status: s ? (s.active === false ? "source-inactive" : "source") : (g.accounts[0]?.status || "watching"),
      channels: {},
    };
    const sDay = s ? day(s.verified || s.added) : null;
    // Identity: the handle the source row or the watch list names.
    if (s?.instagram) setChannel(rec, "instagram", lc(s.instagram), ig?.graph_checked_at && lc(ig.handle) === lc(s.instagram) ? "graph:username" : "data/sources.json", ig?.graph_checked_at ? day(ig.graph_checked_at) : sDay);
    for (const a of g.accounts) {
      const from = a.graph_checked_at ? "graph:username" : "data/watchlist.json";
      setChannel(rec, a.platform === "tiktok" ? "tiktok" : "instagram", lc(a.handle), a.platform === "tiktok" ? "data/watchlist.json" : from, day(a.graph_checked_at || a.last_checked || a.first_seen));
    }
    if (s?.tiktok) setChannel(rec, "tiktok", lc(s.tiktok).replace(/^@/, ""), "data/sources.json", sDay);
    // The source row's own links (hand-checked by an earlier lane), before the Graph fields: a Graph website sometimes points at a vote,
    // a menu or an order page, and the hand-checked site wins (the Graph one is kept in `also`).
    if (s) for (const u of [s.website, s.schedule_url, s.linktree].filter(Boolean)) for (const c of linksToChannels([u])) addFound(rec, c, "data/sources.json", sDay);
    // Graph profile fields of every Instagram account in the group (as the watch last read them).
    for (const a of g.accounts.filter((x) => x.platform === "instagram" && x.graph_checked_at)) {
      const d = day(a.graph_checked_at);
      if (a.website) for (const c of linksToChannels([a.website])) addFound(rec, c, "graph:website", d);
      if (a.bio) {
        for (const c of linksToChannels(textUrls(a.bio))) addFound(rec, c, "graph:bio", d);
        const tt = bioTiktok(a.bio);
        if (tt) setChannel(rec, "tiktok", tt, "graph:bio", d);
      }
      // A MATO find (watch list note "mato:<slug> ..."): the slug came off a MATO page.
      const mv = /\bmato:([a-z0-9._-]+)/i.exec(a.notes || "");
      if (mv && /^https:\/\/ma\.to\//.test(a.found_from || "")) setChannel(rec, "mato", mv[1], a.found_from, day(a.first_seen));
    }
    // Keep what earlier read passes proved, and their misses and page log.
    // A handle or link-in-bio page that an own page offered is re-checked on every build (the rule may have tightened since that read):
    // it stays only when it is the handle we already hold or it fits the brand (fitsBrand). Finder pages (ma.to, Luma, Eventbrite) name
    // the brand's own account, so their proofs are not re-checked.
    const stillFits = (ch, value, from) => {
      if (!["instagram", "tiktok", "link_in_bio"].includes(ch) || /^https:\/\/(ma\.to|luma\.com|www\.eventbrite\.)/.test(from)) return true;
      if (ch === "instagram" && rec.channels.instagram && same(rec.channels.instagram.value, value)) return true;
      return fitsBrand(value, rec.brand, rec.channels.instagram?.value);
    };
    if (old) {
      for (const [ch, v] of Object.entries(old.channels || {})) if (keepFound(v) && stillFits(ch, v.value, v.from)) setChannel(rec, ch, v.value, v.from, v.checked, v.ics ? { ics: v.ics } : {});
      for (const x of old.also || []) if (/^https?:/.test(x.from || "") && stillFits(x.channel, x.value, x.from)) setChannel(rec, x.channel, x.value, x.from, x.checked);
      if (old.misses) rec.misses = old.misses;
      if (old.leads?.length) rec.leads = old.leads;
      if (old.read) rec.read = old.read;
    }
    brands.push(rec);
  }
  return { updated: new Date(now).toISOString(), brands };
}

// A classified link -> a channel or a lead on the record. Finder pages that still need resolving (an Eventbrite event, a Luma page that
// may be an event, a MATO event) are leads until the read pass resolves them.
export function addFound(rec, c, from, checked) {
  if (CHANNELS.includes(c.channel)) {
    // A Graph website or bio that links another Instagram account is not the brand's own handle; keep it in `also` only.
    if (c.channel === "instagram" && rec.channels.instagram && lc(rec.channels.instagram.value) !== lc(c.value)) { setChannel(rec, "instagram", c.value, from, checked); return; }
    setChannel(rec, c.channel, c.value, from, checked);
    return;
  }
  rec.leads = rec.leads || [];
  if (!rec.leads.some((l) => l.url === c.url)) rec.leads.push({ kind: c.channel, url: c.url, from, checked });
}

// Which records a rebuild changed in a way a read pass should look at: a record that is new (a new handle on the watch list, a new source
// row), or whose channels from the Graph profile (website, bio links, a TikTok named in the bio) differ from what the old file held.
// Pure. -> [id]
export function changedIds(prev, next) {
  const old = new Map((prev?.brands || []).map((b) => [b.id, b]));
  const byHandle = new Map((prev?.brands || []).filter((b) => b.channels?.instagram).map((b) => [b.channels.instagram.value, b]));
  const sig = (b) => JSON.stringify([...Object.entries(b.channels || {}).filter(([, v]) => /^graph:(website|bio)$/.test(v.from)).map(([k, v]) => `${k}=${lc(v.value)}`),
    ...(b.also || []).filter((x) => /^graph:(website|bio)$/.test(x.from)).map((x) => `${x.channel}=${lc(x.value)}`), ...(b.leads || []).filter((l) => /^graph:/.test(l.from)).map((l) => l.url)].sort());
  const out = [];
  for (const b of next.brands) {
    const o = old.get(b.id) || (b.channels.instagram && byHandle.get(b.channels.instagram.value));
    if (!o || sig(o) !== sig(b)) out.push(b.id);
  }
  return out;
}

// Coverage per channel: {channel: {records, page, graph, hand}} plus totals.
export function coverage(file) {
  const out = { records: file.brands.length, channels: {} };
  for (const ch of CHANNELS) {
    const r = { any: 0, page: 0, graph: 0, hand: 0 };
    for (const b of file.brands) {
      const v = b.channels[ch];
      if (!v) continue;
      r.any++;
      if (/^https?:/.test(v.from)) r.page++; else if (/^graph:/.test(v.from)) r.graph++; else r.hand++;
    }
    out.channels[ch] = r;
  }
  out.anyFinder = file.brands.filter((b) => FINDERS.some((f) => b.channels[f])).length;
  return out;
}

// ---- Page readers for the read pass (pure: html in, facts out) ----

// Instagram accounts that belong to a platform or a site builder, not to the brand (ma.to prints its own account on every venue page).
const IG_PLATFORM = /^(mato_at_ma\.to|eventbrite|luma|lumahq|joinluma|partiful|posh\.vip|shopify|squarespace|wix|wixstudio|linktree_|linktr\.ee|beacons\.ai|toasttab|square|squareup|instagram|meta|facebook|godaddy|weebly|bigcartel|hotplate\.app|yelp)$/i;
export const ownHandle = (h) => !!h && !IG_PLATFORM.test(h);

// Distinct Instagram and TikTok accounts a page links (platform accounts left out).
export function pageHandles(html) {
  const ig = new Set(), tt = new Set();
  for (const c of linksToChannels(pageLinks(html))) {
    if (c.channel === "instagram" && ownHandle(c.value)) ig.add(c.value);
    if (c.channel === "tiktok") tt.add(c.value);
  }
  return { instagram: [...ig], tiktok: [...tt] };
}

// Handles printed as text ("@name", "instagram.com/name") in a bio or a description.
export function textHandles(text) {
  const t = String(text || "").replace(/<[^>]+>/g, " ").replace(/\S+@\S+\.\S+/g, " ");
  const out = new Set();
  for (const m of t.matchAll(/(?:^|[\s(,;:])@([a-z0-9._]{2,30})\b/gi)) out.add(m[1].replace(/\.+$/, "").toLowerCase());
  for (const m of t.matchAll(/instagram\.com\/([a-z0-9._]{2,30})/gi)) out.add(m[1].replace(/\.+$/, "").toLowerCase());
  return [...out].filter(ownHandle);
}

const nextData = (html) => { const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html || "")); if (!m) return null; try { return JSON.parse(m[1]); } catch { return null; } };

// A Luma page -> {kind: "calendar"|"event", calendar: {api_id, slug, name, instagram, tiktok, website, url, ics}} or null.
export function lumaInfo(html) {
  const d = nextData(html)?.props?.pageProps?.initialData?.data;
  const cal = d?.calendar;
  if (!cal?.api_id) return null;
  const slug = cal.slug || cal.api_id;
  return {
    kind: d.event ? "event" : "calendar",
    calendar: {
      api_id: cal.api_id, slug, name: cal.name || null,
      instagram: cal.instagram_handle ? lc(cal.instagram_handle).replace(/^@/, "") : null,
      tiktok: cal.tiktok_handle ? lc(cal.tiktok_handle).replace(/^@/, "") : null,
      website: cal.website || null,
      url: `https://luma.com/${slug}`,
      ics: `https://api.lu.ma/ics/get?entity=calendar&id=${cal.api_id}`,
    },
  };
}

// An Eventbrite organizer page -> {id, name, url, website, instagram:[...]} or null. Its social block and bio are the brand's own words.
export function ebOrganizerInfo(html) {
  const o = nextData(html)?.props?.pageProps?.organizer;
  if (!o?.profilePageUrl) return null;
  const s = o.socials || {};
  const ig = new Set(textHandles(o.bio || ""));
  for (const v of Object.values(s)) { const c = classify(v); if (c?.channel === "instagram" && ownHandle(c.value)) ig.add(c.value); }
  if (s.instagram && !/\//.test(s.instagram)) ig.add(lc(s.instagram).replace(/^@/, ""));
  const web = classify(s.website || "");
  return { id: String(o.id || ""), name: o.name || null, url: o.profilePageUrl.replace(/[?#].*$/, ""), website: web?.channel === "website" ? web.value : null, instagram: [...ig] };
}

// JSON-LD organizer url on an Eventbrite event page or a MATO event page, or null.
export function ldOrganizerUrl(lds, pattern) {
  for (const ld of lds || []) for (const o of [].concat(ld?.organizer || [])) if (o?.url && pattern.test(o.url)) return o.url.replace(/[?#].*$/, "");
  return null;
}

// Brand names that are the same once case, punctuation, "the" and a trailing "matcha", "co", "cafe" are set aside.
export function sameName(a, b) {
  const n = (x) => lc(x).normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|llc|inc|co|company)\b/g, " ").replace(/\s+/g, "").trim();
  const x = n(a), y = n(b);
  return x.length >= 4 && x === y;
}

// A handle a page offers for a brand that has none yet is taken only when it carries a distinctive word of the brand's name: a page
// also links its venue, a registry or its partners (Matcha Garden's Graph website is a zola.com registry page that links @zola, and
// But First, Matcha's ma.to slug is the venue cafilmlab). The site's own domain is no help there, so it is not used.
const GENERIC = new Set(["matcha", "cafe", "coffee", "market", "markets", "house", "studio", "shop", "club", "tea", "teas", "the", "and", "company", "kitchen", "bakery", "bar", "collective", "pop", "popup", "nyc", "atx", "htx", "first"]);
export function handleFits(handle, brand) {
  const sq = (x) => lc(x).normalize("NFKD").replace(/[^a-z0-9]+/g, "");
  const h = sq(handle);
  if (!h) return false;
  const words = lc(brand).normalize("NFKD").replace(/['’]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GENERIC.has(w));
  const whole = sq(brand);
  return words.some((w) => h.includes(w)) || (whole.length >= 5 && (h.includes(whole) || whole.includes(h)));
}

// Does a handle or link-in-bio page a page offers belong to this brand? Yes when it fits the brand's name (handleFits) or carries the
// brand's Instagram handle (TikTok @4bidden4ruit4 for Instagram @4bidden4ruit). A site that is not the brand's own (a news site, a
// registry, a shop that stocks it, a link-in-bio platform's home page) links its own accounts, and those fit neither.
export function fitsBrand(value, brand, igHandle = null) {
  const v = lc(value).replace(/\/+$/, "").split("/").pop();
  if (!v || !ownHandle(v)) return false;
  const sq = (x) => lc(x).replace(/[^a-z0-9]+/g, "");
  return handleFits(v, brand) || (!!igHandle && sq(igHandle).length >= 4 && (sq(v).includes(sq(igHandle)) || sq(igHandle).includes(sq(v))));
}

export function load(file = FILE) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } }
export function save(data, file = FILE) {
  const head = { note: "One record per matcha pop-up brand with every channel it publishes. Built by tools/brand-socials.js; see docs/BRAND-SOCIALS.md.", ...data };
  fs.writeFileSync(file, JSON.stringify(head, null, 1) + "\n");
}

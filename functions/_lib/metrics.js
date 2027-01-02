// Visit and feature counting (docs/METRICS.md). Pure helpers first, KV second. No cookies, no addresses stored.
// Design: every counted thing is ONE KV row with a random suffix, so two requests never write the same key and KV's eventual
// consistency cannot lose an increment. The row's facts ride in its list metadata, so a day is counted with list() alone
// (no get per row). Finished days are rolled up once into m:<day>:<dimension> rows; today is always counted live.
import { sha256 } from "./validate.js";

export const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|facebot|preview|headless|lighthouse|python-requests|python-urllib|curl|wget|httpclient|okhttp|go-http|java\/|libwww|scrapy|axios|node-fetch|undici|phantom|selenium|puppeteer|playwright|monitor|uptime|pingdom|validator|archive|fetch|check|scan|reader|feedly|mediapartners|bingpreview|ahrefs|semrush|dataprovider|petalbot|bytespider|gptbot|claudebot|perplexity/i;
export const ROW_TTL = 40 * 86400, VISITOR_TTL = 2 * 86400, STATES = /^[A-Z]{2}$/;
export const FEATURES = ["map_move", "zoom_in", "zoom_out", "pin_tap", "card_open", "going", "directions", "calendar", "share", "near_me", "search", "date_filter", "list_tap", "promote", "report", "alerts_signup", "theme_toggle", "nudge_shown", "nudge_show_cafes", "nudge_not_now", "serves_auto",
  "follow_shown", "follow_tap", "follow_later", "story_share", // the follow toast and Share to your story (2026-12-06)
  "near_strip_tap", "alerts_nudge_tap"]; // "N pop-ups today near you" and the alerts nudge (2026-12-06)

export const dayOf = (d = new Date()) => d.toISOString().slice(0, 10);
// Where a map visit came from, when one of our own pages says so: every link from a city page into the map carries ?from=city:<slug>
// (tools/city-v2.js). Only that exact shape is kept, so the field can never hold anything a visitor typed.
export const ENTRY = /^city:[a-z0-9-]{1,60}$/;
export const entryOf = (v) => (typeof v === "string" && ENTRY.test(v) ? v : "");
export function visitorClass(request) {
  const cf = request.cf || {}, ua = request.headers.get("user-agent") || "";
  if (cf.verifiedBotCategory) return "bot";
  if (!ua || BOT_UA.test(ua)) return "bot"; // no user agent at all is not a browser
  return "human";
}
export function deviceOf(ua = "") { return /ipad|tablet|kindle|silk/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "mobile" : "desktop"; }
export function pathGroup(path) {
  if (path === "/" || path === "/index.html") return "home";
  const m = /^\/(city|state|brand|e|weekend)(\/|$)/.exec(path);
  return m ? (m[1] === "e" ? "event" : m[1]) : "other";
}
export function refHost(request) {
  const r = request.headers.get("referer"); if (!r) return "direct";
  try { const h = new URL(r).hostname.replace(/^www\./, ""); return h === new URL(request.url).hostname.replace(/^www\./, "") ? "(this site)" : h.slice(0, 60); } catch { return "direct"; }
}
export const US_STATES = new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "));
export const countryOf = (request) => { const c = (request.cf || {}).country; return /^[A-Z]{2}$/.test(c || "") ? c : "??"; };
export function regionOf(request) {
  const cf = request.cf || {};
  if (cf.country === "US" && STATES.test(cf.regionCode || "")) return cf.regionCode;
  return /^[A-Z]{2}$/.test(cf.country || "") ? cf.country : "??";
}
export const saltOf = (env) => (env && (env.METRICS_SALT || env.INTAKE_TOKEN)) || "matchamap-metrics";
// Salted hash of address + user agent + day: only ever a key name, expires in two days, never the address.
export async function visitorKey(request, env, day) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  return `mv:${day}:${(await sha256(`${saltOf(env)}|${ip}|${request.headers.get("user-agent") || ""}|${day}`)).slice(0, 24)}`;
}
const rand = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

// True when this is a page a person could see: a GET answered 200 with HTML, not the API and not the dashboard itself.
export function countable(request, response) {
  if (request.method !== "GET" || !response || response.status !== 200) return false;
  if (/^i?frame$/.test(request.headers.get("sec-fetch-dest") || "")) return false; // a brand's dates list inside its own website: their visitor, not ours
  const p = new URL(request.url).pathname;
  if (p.startsWith("/api/") || p.startsWith("/m/")) return false;
  return /text\/html/i.test(response.headers.get("content-type") || "");
}

export async function recordPageview(kv, request, env, now = new Date()) {
  const day = dayOf(now), url = new URL(request.url), cls = visitorClass(request);
  const vk = await visitorKey(request, env, day);
  let fresh = false;
  try { if (!(await kv.get(vk))) { fresh = true; await kv.put(vk, "1", { expirationTtl: VISITOR_TTL }); } } catch { /* count the view anyway */ }
  const md = { c: cls === "bot" ? "b" : "h", s: regionOf(request), n: countryOf(request), v: deviceOf(request.headers.get("user-agent") || ""), g: pathGroup(url.pathname), p: url.pathname.slice(0, 90), r: refHost(request), u: fresh ? 1 : 0, h: now.getUTCHours() };
  const f = entryOf(url.searchParams.get("from")); if (f) md.f = f; // only on a map open from a city page; every other row is as before
  await kv.put(`mp:${day}:${rand()}`, "1", { expirationTtl: ROW_TTL, metadata: md });
  return md;
}
export async function recordFeature(kv, k, v, cls, now = new Date(), from = "") {
  if (!FEATURES.includes(k)) return false;
  const md = { k, v: String(v || "").slice(0, 60), c: cls === "bot" ? "b" : "h", h: now.getUTCHours() };
  const f = entryOf(from); if (f) md.f = f; // the tap came from a map visit that a city page opened
  await kv.put(`mf:${dayOf(now)}:${rand()}`, "1", { expirationTtl: ROW_TTL, metadata: md });
  return true;
}

// A real person: site/metrics.js sends "visit" once per page load, only after a trusted touch, mouse, wheel or key event in a browser that is not
// automated. Crawlers that pass as browsers load pages but do not do that, so this is the number to steer by. First sight of the day's salted hash
// marks the row u:1, exactly like a page view. r is where the page load came from, sent by the page as a host name only.
export const HOST = /^[a-z0-9.-]{1,60}$/;
export const visitRef = (v) => { const h = String(v || "").toLowerCase().replace(/^www\./, ""); return !h ? "direct" : h === "matchamap.app" ? "(this site)" : HOST.test(h) ? h : "direct"; };
export async function recordVisit(kv, request, env, { ref = "", path = "/" } = {}, now = new Date()) {
  const day = dayOf(now), vk = (await visitorKey(request, env, day)).replace(/^mv:/, "mr:");
  let fresh = false;
  try { if (!(await kv.get(vk))) { fresh = true; await kv.put(vk, "1", { expirationTtl: VISITOR_TTL }); } } catch { /* count the visit anyway */ }
  const md = { k: "visit", c: "h", h: now.getUTCHours(), u: fresh ? 1 : 0, r: visitRef(ref), g: pathGroup(String(path)), s: regionOf(request), n: countryOf(request), d: deviceOf(request.headers.get("user-agent") || "") };
  await kv.put(`mf:${day}:${rand()}`, "1", { expirationTtl: ROW_TTL, metadata: md });
  return md;
}

export async function listAll(kv, prefix) {
  const out = []; let cursor;
  do { const r = await kv.list({ prefix, limit: 1000, cursor }); out.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  return out;
}
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
// Folds a day's rows into counters: { views:{human,bot}, visitors:{human,bot}, state:{}, group:{}, path:{}, ref:{}, device:{}, feature:{}, item:{}, entry:{}, entryFeature:{} } (humans only except views/visitors).
// entry: map opens per city page (from=city:<slug>); entryFeature: feature taps made in a map visit that a city page opened.
export function rollup(pageRows, featureRows) {
  const d = { views: { human: 0, bot: 0 }, visitors: { human: 0, bot: 0 }, state: {}, country: {}, group: {}, path: {}, ref: {}, device: {}, feature: {}, item: {}, botref: {}, entry: {}, entryFeature: {}, real: { people: 0, visits: 0, ref: {}, state: {}, country: {}, group: {}, device: {} } };
  for (const r of pageRows) {
    const m = r.metadata; if (!m) continue;
    const c = m.c === "b" ? "bot" : "human";
    d.views[c]++; if (m.u) d.visitors[c]++;
    if (c === "bot") continue;
    // a US row counts under its state and under US; any other row counts under its country only. Rows from before "n" existed carry one mixed code in "s".
    if (m.n ? m.n === "US" : US_STATES.has(m.s)) { bump(d.state, m.s); bump(d.country, "US"); } else bump(d.country, m.n || m.s);
    bump(d.group, m.g); bump(d.path, m.p); bump(d.ref, m.r); bump(d.device, m.v);
    if (m.f) bump(d.entry, m.f);
  }
  for (const r of featureRows) {
    const m = r.metadata; if (!m || m.c === "b") continue;
    if (m.k === "visit") { // people, not a feature: where, from and on what are taken from their first page of the day
      d.real.visits++; bump(d.real.group, m.g);
      if (m.u) { d.real.people++; bump(d.real.ref, m.r); bump(d.real.country, m.n); if (m.n === "US") bump(d.real.state, m.s); bump(d.real.device, m.d); }
      continue;
    }
    bump(d.feature, m.k);
    if (m.f) bump(d.entryFeature, m.k);
    if (m.k === "card_open" && m.v) bump(d.item, m.v);
  }
  return d;
}
// One finished day, from its rollup rows if present, else counted from the raw rows and stored for next time.
export async function dayCounts(kv, day, today) {
  if (day !== today) {
    const hit = await kv.get(`m:${day}:all`, "json").catch(() => null);
    if (hit) return hit;
  }
  const d = rollup(await listAll(kv, `mp:${day}:`), await listAll(kv, `mf:${day}:`));
  if (day !== today) {
    await kv.put(`m:${day}:all`, JSON.stringify(d), { expirationTtl: ROW_TTL }).catch(() => {});
    for (const dim of ["state", "group", "feature"]) await kv.put(`m:${day}:${dim}`, JSON.stringify(d[dim]), { expirationTtl: ROW_TTL }).catch(() => {});
  }
  return d;
}

// ---- reading side: the numbers behind /api/metrics ----
export const lastDays = (n, today = dayOf()) => Array.from({ length: n }, (_, i) => dayOf(new Date(Date.parse(today + "T00:00:00Z") - (n - 1 - i) * 864e5)));
const addInto = (a, b) => { for (const [k, v] of Object.entries(b || {})) a[k] = (a[k] || 0) + v; return a; };
const top = (o, n = 10) => Object.entries(o || {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([name, count]) => ({ name, count }));

// Parses docs/DAILY.md (the latest daily run) into { date, outcome, failures, events, upcoming, shops, cities, minutes }.
export function parseDaily(text) {
  const t = String(text || ""), g = (re) => { const m = re.exec(t); return m ? m[1].trim() : null; }, n = (v) => (v == null ? null : Number(v.replace(/,/g, "")));
  const head = /^Daily run (\d{4}-\d{2}-\d{2}):\s*(.+)$/m.exec(t);
  const ev = /- Events: ([\d,]+) total, ([\d,]+) upcoming/.exec(t);
  return {
    date: head ? head[1] : null, outcome: head ? head[2].trim() : "unknown", failures: g(/^- Failures: (.+)$/m),
    events: ev ? n(ev[1]) : null, upcoming: ev ? n(ev[2]) : null, shops: n(g(/^- Shops shown: ([\d,]+)/m)), cities: n(g(/^- Cities with an upcoming pop-up: ([\d,]+)/m)), total: g(/Total ([^.]+)\./),
  };
}
// A rollup written before countries were kept has one mixed "state" map (US states and other countries' codes): split it here.
export function geoSplit(c) {
  if (c.country) return c;
  const state = {}, country = {};
  for (const [k, v] of Object.entries(c.state || {})) { if (US_STATES.has(k)) { state[k] = v; country.US = (country.US || 0) + v; } else country[k] = (country[k] || 0) + v; }
  return { ...c, state, country };
}
// Hour by hour, newest last, from the raw rows (the day rollups are not touched). Rows written before the "h" field existed cannot be
// placed in an hour, so every hour before the first row that has one is { t, none: true }: "no data", not zero.
// pageKeys / featKeys: list() entries ({ name: "mp:<day>:<id>", metadata }) covering the last hours' days.
const HR = 3600e3;
// The hour (ms since epoch, start of the UTC hour) a row was written in, or null for a row written before the "h" field existed.
const rowHour = (r) => { const m = r.metadata; if (!m || !Number.isInteger(m.h) || m.h < 0 || m.h > 23) return null; const t = Date.parse(r.name.split(":")[1] + "T00:00:00Z") + m.h * HR; return Number.isFinite(t) ? t : null; };
// The rows written in the last `hours` hours, this one included. Rows without an hour fall outside.
export function rowsInLast(rows, now = new Date(), hours = 24) {
  const end = Math.floor(now.getTime() / HR) * HR, start = end - (hours - 1) * HR;
  return rows.filter((r) => { const t = rowHour(r); return t != null && t >= start && t <= end; });
}
export function hourlySeries(pageKeys, featKeys, now = new Date(), hours = 24) {
  const end = Math.floor(now.getTime() / HR) * HR, start = end - (hours - 1) * HR, bucket = new Map();
  let first = Infinity;
  const at = rowHour;
  const cell = (t) => { let c = bucket.get(t); if (!c) bucket.set(t, (c = { human: 0, bot: 0, humanVisitors: 0, botVisitors: 0, taps: 0 })); return c; };
  for (const r of pageKeys) { const t = at(r); if (t == null) continue; first = Math.min(first, t); if (t < start || t > end) continue; const c = cell(t), k = r.metadata.c === "b" ? "bot" : "human"; c[k]++; if (r.metadata.u) c[k + "Visitors"]++; }
  for (const r of featKeys) { const t = at(r); if (t == null) continue; first = Math.min(first, t); if (t < start || t > end) continue; const c = cell(t); if (r.metadata.k === "visit") { if (r.metadata.u) c.people = (c.people || 0) + 1; } else if (r.metadata.c !== "b") c.taps++; }
  return Array.from({ length: hours }, (_, i) => { const t = start + i * HR, iso = new Date(t).toISOString().slice(0, 13) + ":00:00Z"; return t < first ? { t: iso, none: true } : { t: iso, ...(bucket.get(t) || { human: 0, bot: 0, humanVisitors: 0, botVisitors: 0, taps: 0 }) }; });
}
// perDay: [{ day, counts }] oldest first. Returns the whole payload except map size and run health (the caller adds those).
// last24: optional { counts, since } for the 24 hours window (counts from rollup() over rowsInLast(); since is an ISO time, the cutoff for RSVPs).
export function summarize(perDay, { names = {}, rsvp = { rows: [] }, windows = [7, 30], last24 = null } = {}) {
  if (last24) windows = [24, ...windows];
  const series = perDay.map(({ day, counts: c }) => ({ day, human: c.views.human, bot: c.views.bot, humanVisitors: c.visitors.human, botVisitors: c.visitors.bot, people: c.real ? c.real.people : null })); // people: null on days before real people were counted
  const out = { series, windows: {} };
  for (const w of windows) {
    const is24 = w === 24, days = is24 ? [{ day: String(last24.since).slice(0, 10), counts: last24.counts }] : perDay.slice(-w), agg = { state: {}, country: {}, group: {}, path: {}, ref: {}, device: {}, feature: {}, item: {}, entry: {}, entryFeature: {} };
    const real = { people: 0, visits: 0, ref: {}, state: {}, country: {}, group: {}, device: {} };
    let views = { human: 0, bot: 0 }, visitors = { human: 0, bot: 0 };
    for (const { counts: rolled } of days) {
      const c = geoSplit(rolled);
      for (const k of Object.keys(agg)) addInto(agg[k], c[k]);
      if (c.real) { real.people += c.real.people; real.visits += c.real.visits; for (const k of ["ref", "state", "country", "group", "device"]) addInto(real[k], c.real[k]); }
      views.human += c.views.human; views.bot += c.views.bot; visitors.human += c.visitors.human; visitors.bot += c.visitors.bot;
    }
    const cutoff = days.length ? days[0].day : "", rows = is24 ? rsvp.rows.filter((r) => Date.parse(r.at) >= Date.parse(last24.since)) : rsvp.rows.filter((r) => (r.at || "").slice(0, 10) >= cutoff), perEvent = {}, perDayR = {};
    for (const r of rows) { perEvent[r.event] = (perEvent[r.event] || 0) + 1; const d = r.at.slice(0, 10); perDayR[d] = (perDayR[d] || 0) + 1; }
    out.windows[w] = {
      real: { people: real.people, visits: real.visits, referrers: top(real.ref, 15), states: top(real.state, 60), countries: top(real.country, 40), groups: top(real.group, 10), devices: top(real.device, 5) },
      views, visitors, states: top(agg.state, 60), countries: top(agg.country, 40), groups: top(agg.group, 10), paths: top(agg.path, 12), referrers: top(agg.ref, 10), devices: top(agg.device, 5),
      features: FEATURES.map((k) => ({ name: k, count: agg.feature[k] || 0 })),
      clicked: top(agg.item, 15).map((x) => ({ ...x, label: names[x.name] || x.name.replace(/^[es]:/, "") })),
      // city page to map: city page views, map opens from a city page (all, and per page), and the taps made in those map visits
      fromCity: { cityViews: agg.group.city || 0, mapOpens: Object.values(agg.entry).reduce((a, b) => a + b, 0), pages: top(agg.entry, 15), features: FEATURES.map((k) => ({ name: k, count: agg.entryFeature[k] || 0 })) },
      rsvp: { total: rows.length, perDay: days.map((d) => ({ day: d.day, count: perDayR[d.day] || 0 })), top: top(perEvent, 10).map((x) => ({ count: x.count, id: x.name, label: names["e:" + x.name] || x.name })) },
    };
  }
  out.rsvp = { allTime: rsvp.rows.length, events: new Set(rsvp.rows.map((r) => r.event)).size };
  return out;
}

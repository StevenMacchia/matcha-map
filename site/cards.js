// Rich cards for Matcha Map: one module renders the pop-up card (sheet or popup), the compact list row, the brand
// card and the same card as a string for the static /e/<id>/ pages. ES module, no dependencies, no DOM needed for the
// string forms (Node runs cardHtml in tools/gen-event-pages.js and test/cards.test.js).
//
//   cardHtml(event, ctx)               -> HTML string, the card: the phone sheet (mock A: day, name, When and Where, quote,
//                                         menu, photo strip, posts, story, nearby, foot, then the pinned buttons and the
//                                         going strip under them), the desktop pop-up (mock C, no photo) or the static page (ctx.page)
//   renderCard(event, ctx)             -> HTMLElement (cardHtml + wired share button and image fallbacks)
//   rowHtml / renderRow(event, ctx)    -> the compact list row (a <button data-key="e:<id>">, or <a> with ctx.rowTag "a")
//   brandCardHtml / renderBrandCard(brand, events, ctx)
//   wire(root, ctx)                    -> attach share and image-error handlers to markup made by the string forms
//   verdict(event, ctx)                -> { kind, day, time, where, text }: "Today 1pm to 5pm, 1.2 mi", "Sat Dec 6, Brooklyn"
//   drinkArt(item, art)                -> art/drinks/<slug>.svg path for a menu item, by slug or catalogue alias, or ""
//   alsoNearby(event, ctx)             -> up to three other upcoming events within 10 km, soonest first
//
// ctx (every field optional): { now: Date, here: {lat,lng} | [lat,lng] | null, brands (brands.json: {brands:[]}, an array
// or a map by handle), sources (sources.json array or map by id), places (places.json), art (site/art/index.json),
// events (all events, for also-nearby), cityOf(e) -> string, distanceKm(a,b) with a,b = [lat,lng], base ("" in the app,
// "/" on static pages: prefix for site paths), cityHref(e) -> path of that event's city page, or { href, name }, or "" (a quiet "More in <city>" link in the foot),
// brandHref(handle) -> path of that brand's page or "" (the brand name links there), eventHref(id) (default "?event=<id>", "/e/<id>/" on static pages),
// dist (miles from the visitor, a number, when there is no here), phone (true: the sheet, mock A; false: the desktop pop-up, mock C),
// absolute: true (dates, never "Today", for pages built ahead), drawn (window.Drawn, for the drawn hero when there is no photo or event art), page: true (two-column page layout on wide
// screens), document (for render* outside a browser), fmt: { miles(mi) -> string } }
//
// Dates are venue-local ISO strings with an offset; day and time are read from the string, never converted.

import { menuSectionHtml, menuForBrand, ownerMenuFor } from "./shopcard.js"; // the brand card's Menu section, the same as the shop card's; owner menus by handle

const KIND = { popup: "Pop-up", cafe: "Cafe", organizer: "Class", festival: "Festival", venue: "Host", "tea-brand": "Tea brand", class: "Class" }; // sentence case beside "Likely" (C3, design review #21)
// A class (kind "class", data/KINDS.md: on the map from the day it is found, on the pages on its day only; a ticket on the map): the finder page that sells its seats is its
// "Tickets" line. Only a ticketing or booking host counts; anything else stays under "Where we saw it".
const TICKET_HOST = /(^|\.)(eventbrite\.[a-z.]+|lu\.ma|luma\.com|ma\.to|ticketmaster\.com|tixr\.com|dice\.fm|posh\.vip|partiful\.com|allevents\.in|meetup\.com)$/i;
export function ticketUrl(e) {
  if (!e || e.kind !== "class") return "";
  return [e.source_url, ...(Array.isArray(e.evidence) ? e.evidence : [])].map(safeUrl).find((u) => u && TICKET_HOST.test(domainOf(u))) || "";
}
// A class before its own day is on the map but has no /e/<id>/ page and no calendar file yet (tools/gen-event-pages.js, gen-feeds.js):
// its card shares the map link and offers neither.
function noPageYet(e) { const C = globalThis.MatchaClassDay; return !!(C && C.ahead && C.ahead(e)); }
function ticketHtml(e) {
  const u = ticketUrl(e);
  return u ? `<p class="mm-tix"><a href="${esc(u)}" target="_blank" rel="noopener">Tickets</a> <span class="mm-tix-on">on ${esc(domainOf(u))}</span></p>` : "";
}
export const CONFIDENCE = {
  confirmed: ["Confirmed", "Date, time and address come straight from the host."],
  likely: ["Likely", "The date is posted. A detail or two is missing or read between the lines."],
  unsure: ["Date not confirmed", "We could not confirm every detail. Check the post before you go."],
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NEAR_KM = 10, FAR_KM = 160, ID_RE = /^[a-z0-9]{6,32}$/i;

// ---- small helpers -------------------------------------------------------------------------------------------
export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);
}
// Only http(s) links ever reach an href or src.
export function safeUrl(u) { return typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : ""; }
const safeId = (id) => (typeof id === "string" && ID_RE.test(id) ? id : "");
const pad = (n) => (n < 10 ? "0" : "") + n;
export function slugify(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60); }
function titleCase(s) { return String(s).replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()); }
function hash(s) { let h = 5381; s = String(s || ""); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h; }
function cut(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/[\s,.;:-]+$/, "") + "…" : s; }
function domainOf(u) { const m = /^https?:\/\/(?:www\.)?([^/?#:]+)/i.exec(u || ""); return m ? m[1].toLowerCase() : ""; }
const join = (a, sep = " · ") => a.filter(Boolean).join(sep);

// ---- time ----------------------------------------------------------------------------------------------------
export function parts(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?)?/.exec(String(iso || ""));
  if (!m) return null;
  let off = null;
  if (m[6]) off = m[6] === "Z" ? 0 : (m[6][0] === "-" ? -1 : 1) * (+m[6].slice(1, 3) * 60 + +m[6].slice(-2));
  return { y: +m[1], mo: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, timed: !!m[4], off, key: `${m[1]}-${m[2]}-${m[3]}` };
}
const dayNum = (p) => Math.round(Date.UTC(p.y, p.mo - 1, p.d) / 864e5);
// Today's date where the event is: from the offset in its start string, else its IANA zone, else this machine's clock.
function todayAt(e, now, s) {
  if (s && s.off != null) { const t = new Date(now.getTime() + s.off * 60000); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }; }
  if (e.tz) {
    try {
      const o = {};
      new Intl.DateTimeFormat("en-US", { timeZone: e.tz, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now).forEach((x) => { o[x.type] = x.value; });
      return { y: +o.year, mo: +o.month, d: +o.day };
    } catch { /* unknown zone: fall through */ }
  }
  return { y: now.getFullYear(), mo: now.getMonth() + 1, d: now.getDate() };
}
export function clock(p) { const h = p.h % 12 || 12; return h + (p.mi ? ":" + pad(p.mi) : "") + (p.h < 12 ? "am" : "pm"); }
export function timeRange(e) {
  const s = parts(e.start);
  if (!s || e.all_day || !s.timed) return "";
  const en = parts(e.end);
  if (en && en.timed && en.key === s.key && (en.h * 60 + en.mi) > (s.h * 60 + s.mi)) return `${clock(s)} to ${clock(en)}`;
  return `from ${clock(s)}`;
}
function endMs(e) {
  const st = Date.parse(e.start), en = e.end ? Date.parse(e.end) : NaN;
  return !isNaN(en) && en > st ? en : st + (e.all_day ? 864e5 : 3 * 36e5);
}
export function dateLabel(s) { return `${DAYS[new Date(Date.UTC(s.y, s.mo - 1, s.d)).getUTCDay()]} ${MONTHS[s.mo - 1]} ${s.d}`; }
// The day word: now, today, tomorrow, this weekend, a weekday this week, a date, or past. absolute: always the date
// (static pages are built once and read for days, so "Today" would go stale).
export function dayWord(e, now = new Date(), absolute = false) {
  const s = parts(e.start);
  if (!s) return { kind: "unknown", word: "Date to come" };
  const t = now.getTime(), st = Date.parse(e.start), en = endMs(e);
  if (e.status === "cancelled") return { kind: "cancelled", word: "Cancelled, " + dateLabel(s) };
  if (!isNaN(st) && en < t) return { kind: "past", word: "Was " + dateLabel(s) };
  if (absolute) return { kind: "date", word: dateLabel(s) };
  if (!isNaN(st) && st <= t && !e.all_day) return { kind: "now", word: "Open now" };
  const dd = dayNum(s) - dayNum(todayAt(e, now, s));
  if (dd <= 0) return { kind: "today", word: "Today" };
  if (dd === 1) return { kind: "tomorrow", word: "Tomorrow" };
  const wd = new Date(Date.UTC(s.y, s.mo - 1, s.d)).getUTCDay();
  if (dd <= 6 && (wd === 0 || wd === 6)) return { kind: "weekend", word: "This " + DAYS_LONG[wd] };
  if (dd <= 6) return { kind: "week", word: DAYS_LONG[wd] };
  return { kind: "date", word: dateLabel(s) };
}

// ---- series --------------------------------------------------------------------------------------------------
// A series (events.json `series`: weekdays 0 Sunday to 6 Saturday, until "YYYY-MM-DD" or null) in plain words:
// "Every Tuesday", "Wed to Sun" (a run, read Monday first and round the week), "Sat and Sun", "Mon, Wed, Fri", "Every day".
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
export function seriesWords(series) {
  const raw = series && Array.isArray(series.weekdays) ? series.weekdays : [];
  const set = new Set(raw.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  const days = MON_FIRST.filter((d) => set.has(d));
  if (!days.length) return "";
  if (days.length === 7) return "Every day";
  if (days.length === 1) return "Every " + DAYS_LONG[days[0]];
  if (days.length === 2) return DAYS[days[0]] + " and " + DAYS[days[1]];
  // a run: exactly one day in the set whose day before is not in it, read round the week (Fri to Mon)
  const starts = days.filter((d) => !set.has((d + 6) % 7));
  if (starts.length === 1) return DAYS[starts[0]] + " to " + DAYS[(starts[0] + days.length - 1) % 7];
  return days.map((d) => DAYS[d]).join(", ");
}
// "until Jan 4" from series.until ("YYYY-MM-DD", or a full ISO time whose date part is read as written), or "".
export function seriesUntil(series) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:$|T)/.exec(String((series && series.until) || ""));
  return m && +m[2] >= 1 && +m[2] <= 12 ? `until ${MONTHS[+m[2] - 1]} ${+m[3]}` : "";
}
// 7 (design audit 3): a weekly repeat the list folds into one item (app.js, lane F: it.series = { every: "Sun", step: 7,
// until: ISO, dates: [ISO...] }, for dates with no series id of their own). The row's day line says the rhythm and the next
// date ("Sundays · next Dec 13"); the place line ends with "until Mar 7". Anything malformed is no group: a plain row.
const DAY_IX = (w) => { const k = String(w == null ? "" : w).trim().slice(0, 3).toLowerCase(); const i = DAYS.findIndex((d) => d.toLowerCase() === k); return i >= 0 ? i : Number.isInteger(w) && w >= 0 && w <= 6 ? w : -1; };
export function seriesGroup(g, e) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return null;
  const step = Number.isInteger(g.step) && g.step > 0 ? g.step : 7;
  const dates = Array.isArray(g.dates) ? g.dates.filter((d) => typeof d === "string" && parts(d)) : [];
  if (dates.length < 2 && !seriesUntil(g)) return null;
  let wd = DAY_IX(g.every);
  if (wd < 0) { const s = parts(e && e.start); if (s) wd = new Date(Date.UTC(s.y, s.mo - 1, s.d)).getUTCDay(); }
  const rule = wd < 0 ? (step === 7 ? "Weekly" : step === 14 ? "Every two weeks" : "") : step === 7 ? DAYS_LONG[wd] + "s" : step === 14 ? "Every other " + DAYS[wd] : "";
  if (!rule) return null;
  return { rule, until: seriesUntil(g), n: dates.length };
}
// "next Dec 13" for the group's leading date, or the near words (today, tomorrow, open now) when they are shorter.
function groupNext(v, e) {
  if (v.kind === "now") return "open now";
  if (v.kind === "today" || v.kind === "tomorrow") return v.kind;
  const s = parts(e.start);
  return s ? "next " + MONTHS[s.mo - 1] + " " + s.d : v.day;
}

// ---- place and distance --------------------------------------------------------------------------------------
export function isApprox(e) { return e.approx === true || (e.geocode_source === "none" && !e.address); }
const hasLL = (e) => typeof e.lat === "number" && typeof e.lng === "number" && isFinite(e.lat) && isFinite(e.lng);
function hereLL(h) {
  if (!h) return null;
  if (Array.isArray(h)) return h.length >= 2 && isFinite(h[0]) && isFinite(h[1]) ? [+h[0], +h[1]] : null;
  return isFinite(h.lat) && isFinite(h.lng) && h.lat != null && h.lng != null ? [+h.lat, +h.lng] : null;
}
export function haversineKm(a, b) {
  const R = 6371, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const kmOf = (ctx, a, b) => (typeof ctx.distanceKm === "function" ? ctx.distanceKm(a, b) : haversineKm(a, b));
function milesText(km, ctx) {
  const mi = km * 0.621371;
  if (ctx.fmt && typeof ctx.fmt.miles === "function") return ctx.fmt.miles(mi);
  return (mi < 0.1 ? "0.1" : mi < 10 ? String(Math.round(mi * 10) / 10) : String(Math.round(mi))) + " mi";
}
function cityOf(e, ctx) { return (typeof ctx.cityOf === "function" && ctx.cityOf(e)) || e.city || ""; }
const cityState = (e) => join([e.city, e.state], ", ");
function distanceText(e, ctx) {
  const h = hereLL(ctx.here);
  if (!h || !hasLL(e)) return "";
  const km = kmOf(ctx, h, [e.lat, e.lng]);
  if (!(km <= FAR_KM)) return ""; // far away: the city says more than "1371 mi"
  const t = milesText(km, ctx);
  return isApprox(e) ? "about " + t : t;
}

// The first line of every card and row.
export function verdict(e, ctx = {}) {
  const now = ctx.now || new Date(), dw = dayWord(e, now, !!ctx.absolute);
  let time = "";
  if (dw.kind === "now") { const en = parts(e.end); time = en && en.timed && e.end && Date.parse(e.end) > now.getTime() ? "until " + clock(en) : ""; }
  else if (dw.kind !== "cancelled") time = timeRange(e) || (e.all_day && e.hours ? cut(e.hours, 24) : "");
  const where = distanceText(e, ctx) || cityOf(e, ctx);
  const head = join([dw.word, time], " ");
  return { kind: dw.kind, day: dw.word, time, where, text: join([head, where], ", ") };
}

// ---- data lookups --------------------------------------------------------------------------------------------
const mapCache = new WeakMap();
function byKey(src, key, field) {
  if (!src || typeof src !== "object") return null;
  let m = mapCache.get(src);
  if (!m) {
    m = new Map();
    const list = Array.isArray(src) ? src : Array.isArray(src.brands) ? src.brands : Array.isArray(src.places) ? src.places : Array.isArray(src.sources) ? src.sources : null;
    if (list) list.forEach((r) => { if (r && r[field] != null) m.set(String(r[field]).toLowerCase(), r); });
    else Object.keys(src).forEach((k) => { if (src[k] && typeof src[k] === "object") m.set(k.toLowerCase(), src[k]); });
    mapCache.set(src, m);
  }
  return key ? m.get(String(key).toLowerCase()) || null : null;
}
const sourceOf = (e, ctx) => byKey(ctx.sources, e.source_id, "id");
export function handleOf(e, ctx = {}) {
  let h = e.handle || "";
  if (!h) { const m = /instagram\.com\/([A-Za-z0-9._]+)/.exec((e.links && e.links.instagram) || ""); if (m) h = m[1]; }
  if (!h) { const s = sourceOf(e, ctx); if (s && s.instagram) h = s.instagram; }
  return String(h).replace(/^@/, "").toLowerCase();
}
const brandOf = (e, ctx) => byKey(ctx.brands, handleOf(e, ctx), "handle");

// Drink art for a menu item: its slug, a catalogue alias, then the "<item> matcha" / "<item> latte" drinks.
const aliasCache = new WeakMap();
function aliases(art) {
  let m = aliasCache.get(art);
  if (m) return m;
  m = new Map();
  const add = (list) => (Array.isArray(list) ? list : []).forEach((c) => {
    if (!c || !c.slug) return;
    [c.name, ...(c.aliases || [])].forEach((a) => { const k = slugify(a); if (k && !m.has(k)) m.set(k, c.slug); });
  });
  add(art.catalog);
  if (art.families && typeof art.families === "object") Object.values(art.families).forEach(add);
  Object.keys(art.drinks || {}).forEach((slug) => { const t = art.drinks[slug] && art.drinks[slug].text; if (t && !m.has(slugify(t))) m.set(slugify(t), slug); });
  aliasCache.set(art, m);
  return m;
}
export function drinkSlug(item, art) {
  if (!art || !art.drinks) return "";
  const d = art.drinks, s = slugify(item);
  if (!s) return "";
  const ok = (k) => (k && d[k] && d[k].file ? k : "");
  return ok(s) || ok(aliases(art).get(s)) || ok(s + "-matcha") || ok(s + "-latte") || ok("matcha-" + s) || ok(s.replace(/s$/, "")) || "";
}
export function drinkArt(item, art, base = "") {
  const slug = drinkSlug(item, art);
  return slug ? base + "art/" + String(art.drinks[slug].file).replace(/^\/+/, "") : "";
}
function eventArt(e, ctx) {
  const a = ctx.art && ctx.art.events && safeId(e.id) && ctx.art.events[e.id];
  return a && a.file ? (ctx.base || "") + "art/" + String(a.file).replace(/^\/+/, "") : "";
}
function photoOf(e, ctx) {
  const im = e.image || {};
  if (im.local && /^img\/[A-Za-z0-9._/-]+$/.test(im.local)) return { src: (ctx.base || "") + im.local, remote: safeUrl(im.url) };
  const u = safeUrl(im.url) || safeUrl(e.image_url);
  return u ? { src: u, remote: "" } : null;
}

// ---- icons (inline, currentColor) ----------------------------------------------------------------------------
const I = (d, extra = "") => `<svg class="mm-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"${extra}>${d}</svg>`;
const ICON = {
  clock: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  tag: I('<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.2 6.2a1.4 1.4 0 0 1-2 0z"/><circle cx="8" cy="8" r="1.6"/>'),
  wallet: I('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 14.5h2"/>'),
  pin: I('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'),
  go: I('<path d="M12 2.8l9.2 9.2-9.2 9.2L2.8 12z"/><path d="M9 13.5v-2a1.5 1.5 0 0 1 1.5-1.5H15M13 7.8 15.2 10 13 12.2"/>'),
  map: I('<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z"/><path d="M9 4v14M15 6v14"/>'),
  cal: I('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13.5v4M10 15.5h4"/>'),
  share: I('<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 12v6.5A2 2 0 0 0 7 20.5h10a2 2 0 0 0 2-2V12"/>'),
  going: I('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.5 11 15l4.5-5.5"/>'),
  invite: I('<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M17.5 8v6M14.5 11h6"/>'),
  flag: I('<path d="M5 21V4M5 4.5h11l-2 4 2 4H5"/>'),
  ig: I('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor"/>'),
  tt: I('<path d="M14 3.5v11.2a3.8 3.8 0 1 1-3.8-3.8"/><path d="M14 3.5a5 5 0 0 0 5 4.6"/>'),
  eb: I('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.5h7a3.5 3.5 0 1 0-1 2.6"/>'),
  link: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>'),
  web: I('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.6 2.6 14.4 0 17M12 3.5c-2.6 2.6-2.6 14.4 0 17"/>'),
  dots: I('<circle cx="5.5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor"/>'),
  heart: I('<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>'),
};
// A small cup for menu items with no drawing yet.
const CUP = (tint) => `<svg class="mm-cup" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><path d="M10 13h20l-2.2 19a3 3 0 0 1-3 2.6h-9.6a3 3 0 0 1-3-2.6z" fill="#FFFDF7" stroke="#4B3426" stroke-width="2.4" stroke-linejoin="round"/><path d="M11.2 20h17.6l-1.2 11.6a2.4 2.4 0 0 1-2.4 2.1h-10.4a2.4 2.4 0 0 1-2.4-2.1z" fill="${tint}"/><path d="M8.5 13h23" stroke="#4B3426" stroke-width="2.6" stroke-linecap="round"/><path d="M23 13l3-8" stroke="#F6B7C7" stroke-width="3" stroke-linecap="round"/><circle cx="17" cy="26" r="1.1" fill="#4B3426"/><circle cx="23" cy="26" r="1.1" fill="#4B3426"/><path d="M18.6 28.4q1.4 1.2 2.8 0" fill="none" stroke="#4B3426" stroke-width="1.2" stroke-linecap="round"/></svg>`;
const TINTS = ["#9CCB7E", "#F4A9BD", "#F6C49A"];

function postKind(u) {
  const d = domainOf(u);
  if (/(^|\.)instagram\.com$/.test(d)) return ["ig", /\/(reel|reels)\//.test(u) ? "Instagram reel" : "Instagram post"];
  if (/(^|\.)tiktok\.com$/.test(d)) return ["tt", "TikTok"];
  if (/(^|\.)eventbrite\./.test(d)) return ["eb", "Eventbrite"];
  if (/(^|\.)(lu\.ma|luma\.com)$/.test(d)) return ["link", "Luma"];
  if (/(^|\.)meetup\.com$/.test(d)) return ["link", "Meetup"];
  return ["link", d || "Event page"];
}

// ---- sections ------------------------------------------------------------------------------------------------
function confBadge(c) {
  const k = CONFIDENCE[c] ? c : "unsure", [word, tip] = CONFIDENCE[k];
  return `<span class="mm-conf mm-conf-${k}" title="${esc(tip)}" aria-label="${esc(word + ": " + tip)}" tabindex="0" role="note">${esc(word)}</span>`;
}
function drinkThumb(item, i, ctx, cls = "mm-chip-art") {
  const src = drinkArt(item, ctx.art, ctx.base || "");
  return src ? `<img class="${cls}" src="${esc(src)}" alt="" width="40" height="48" loading="lazy" decoding="async">` : CUP(TINTS[(hash(item) + i) % 3]);
}
function heroHtml(e, ctx, v, name) {
  const art = eventArt(e, ctx), photo = photoOf(e, ctx);
  // On an event page the hero is the largest thing above the fold: load it first, not lazily. Everywhere else it is lazy.
  const lead = ctx.page ? ` fetchpriority="high"` : ` loading="lazy"`;
  let under = "";
  if (art) under = `<img class="mm-hero-art" src="${esc(art)}" alt=""${lead} decoding="async">`;
  else if (ctx.drawn && typeof ctx.drawn.card === "function") {
    let svg = "";
    try { svg = ctx.drawn.card(e, { mode: "card", when: v.day }); } catch { svg = ""; }
    if (svg) under = `<div class="mm-hero-drawn">${svg}</div>`;
  }
  if (!under) {
    const menu = (Array.isArray(e.menu) ? e.menu : []).slice(0, 3), items = menu.length ? menu : ["matcha latte"];
    under = `<div class="mm-hero-collage mm-t${hash(e.brand || e.id) % 3}"><span class="mm-cups">${items.map((m, i) => `<span class="mm-cupbox">${drinkThumb(m, i, ctx, "mm-cup-art")}</span>`).join("")}</span><span class="mm-sticker">${esc(cut(name, 28))}</span></div>`;
  }
  if (!photo) return `<div class="mm-hero mm-hero-${art ? "art" : "drawn"}" role="img" aria-label="${esc("Drawing for " + name)}">${under}</div>`;
  const dims = +(e.image||{}).width > 0 && +(e.image||{}).height > 0 ? ` width="${Math.round(+e.image.width)}" height="${Math.round(+e.image.height)}"` : "";
  const remote = photo.remote ? ` data-remote="${esc(photo.remote)}"` : "";
  const credit = e.image && e.image.credit ? `<span class="mm-credit">${esc(cut(e.image.credit, 40))}</span>` : "";
  return `<div class="mm-hero mm-hero-photo" role="img" aria-label="${esc("Photo from " + name + "'s post")}">${under}` +
    `<img class="mm-hero-blur" src="${esc(photo.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"${remote}>` +
    `<img class="mm-hero-img" src="${esc(photo.src)}" alt=""${dims}${lead} decoding="async" referrerpolicy="no-referrer"${remote}>${credit}</div>`;
}
// A picture on another site is written as data-pic and site/pics.js fetches it when it is on screen and the visitor has
// touched the page (a full size photo for a 40 to 68 px thumbnail); a path on this site keeps src. The drawn art or the
// initial under it shows until then.
// A list row shows a 68 px box: its pin copy (img/events/pins/<name>.webp, short side 192 px, npm run images) when the picture
// is one of ours; data-full keeps the full file for the error handler below, which tries it once if the copy is missing.
const thumbOf = (u) => { const m = /^(.*\/img\/events\/|img\/events\/)([^/]+\.(?:jpe?g|png|webp))$/i.exec(u); return m ? `${m[1]}pins/${m[2].replace(/\.[^.]+$/, "")}.webp` : ""; };
const isRemote = (u) => /^https:\/\//i.test(u);
const picAttr = (u) => (isRemote(u) ? `data-pic="${esc(u)}" fetchpriority="low"` : `src="${esc(u)}"`);
// under: what shows with no picture (or when it fails). The event card passes its drawn cup (C9: never a letter there).
function avatarHtml(name, pic, cls = "mm-avatar", under = "") {
  const ch = (String(name || "M").match(/[A-Za-z0-9]/) || ["M"])[0].toUpperCase();
  return `<span class="${cls} mm-t${hash(name) % 3}" aria-hidden="true">${under || `<span class="mm-initial">${esc(ch)}</span>`}${pic ? `<img ${picAttr(pic)} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}</span>`;
}
function brandRow(e, ctx, name, b) {
  const h = handleOf(e, ctx), kind = KIND[e.kind] || "";
  const brandTo = h && typeof ctx.brandHref === "function" ? ctx.brandHref(h) : "";
  // 14 (design audit 3): the handle and the kind are two items with a gap (no "·" left dangling when they wrap), and the
  // confidence word sits under the date in the page's top, so the name has the row to itself ("Matcha Moo Tea" on one line)
  const meta = join([h ? `<a href="https://www.instagram.com/${encodeURIComponent(h)}/" target="_blank" rel="noopener">@${esc(h)}</a>` : "", kind ? `<span class="mm-kind">${esc(kind)}</span>` : ""], "");
  const cup = `<span class="mm-avcup">${drinkThumb((Array.isArray(e.menu) && e.menu.find((m) => typeof m === "string" && m.trim())) || "matcha latte", 0, ctx, "mm-cup-art")}</span>`;
  return `<div class="mm-brandrow">${avatarHtml(name, b && safeUrl(b.picture), "mm-avatar", cup)}<div class="mm-btxt"><h3 class="mm-bname">${brandTo ? `<a class="mm-bname-link" href="${esc(brandTo)}">${esc(name)}</a>` : esc(name)}</h3>${meta ? `<p class="mm-bmeta">${meta}</p>` : ""}</div></div>`;
}
function chipsHtml(e, ctx) {
  const menu = (Array.isArray(e.menu) ? e.menu : []).filter((m) => typeof m === "string" && m.trim()).slice(0, 8);
  if (!menu.length) return "";
  // the sheet and the pop-up have no price box: the price rides on the heading ("On the menu · $6-9")
  const price = !ctx.page && e.price ? " · " + cut(e.price, 24) : "";
  return `<section class="mm-sec mm-menu" aria-label="On the menu"><h4 class="mm-h">On the menu${esc(price)}</h4><ul class="mm-chips">${menu.map((m, i) =>
    `<li class="mm-chip mm-t${(hash(m) + i) % 3}">${drinkThumb(m, i, ctx)}<span>${esc(titleCase(cut(m, 40)))}</span></li>`).join("")}</ul></section>`;
}
function factsHtml(e) {
  // an all-day flag alone gets no box: the verdict already carries the day, and most such flags are ingest fallbacks
  const hours = (e.hours && cut(e.hours, 48)) || timeRange(e).replace(/^from /, "From ");
  const f = [];
  if (hours) f.push(["clock", "Hours", hours]);
  if (e.price) f.push(["tag", "Price", cut(e.price, 32)]);
  if (e.pay) f.push(["wallet", "Pay with", cut(e.pay, 48)]);
  if (!f.length) return "";
  return `<dl class="mm-facts">${f.map(([i, k, v]) => `<div class="mm-fact">${ICON[i]}<dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
}
function mapsSearch(e) { return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(join([e.venue, e.address, e.city, e.state], ", ")); }
// A pop-up with no posted place, only its town (UX audit 2026-12-10, item 7): no Directions or map search that lands on the
// middle of town. The card says "Place not posted yet" and offers one way on, "Open the city map": the city page where one
// exists, else the map at this pop-up's town. In the app a click centres the map on the town instead (app.js, data-mm-city).
export function noPlace(e) { return isApprox(e) && !e.address && !(e.venue && !/^(tbd|tba)$/i.test(String(e.venue).trim())); }
function cityMapAct(e, ctx) {
  const id = safeId(e.id), ref = typeof ctx.cityHref === "function" ? ctx.cityHref(e) : "";
  const to = (ref && ref.href) || (typeof ref === "string" ? ref : "") || (id ? `${ctx.base || ""}?event=${id}` : `${ctx.base || ""}`);
  return `<a class="mm-act mm-act-city" href="${esc(to)}"${id ? ` data-mm-city="${id}"` : ""}>${ICON.map}<span>Open the city map</span></a>`;
}
function placeHtml(e, ctx, name) {
  const approx = isApprox(e), city = cityState(e);
  let lines;
  if (noPlace(e)) lines = `<p class="mm-pname">Place not posted yet</p>${city ? `<p class="mm-paddr">${esc(city)}</p>` : ""}`;
  else if (approx) lines = `<p class="mm-pname">${esc(e.venue && !/^(tbd|tba)$/i.test(e.venue) ? e.venue : "Near " + (cityOf(e, ctx) || "town"))}</p><p class="mm-paddr">${esc(city)}</p><p class="mm-approx">Exact spot not posted yet. The pin sits near the middle of ${esc(cityOf(e, ctx) || "town")}.</p>`;
  else lines = `<p class="mm-pname">${esc(e.venue || e.address || city || "Place to come")}</p>${e.venue && e.address ? `<p class="mm-paddr">${esc(e.address)}</p>` : ""}${city && (e.venue || e.address) ? `<p class="mm-paddr">${esc(join([e.city, join([e.state, e.zip], " ")], ", "))}</p>` : ""}`;
  // at a shop's address (app.js pairs them): the shop, a tap away
  if (ctx.shopAt && ctx.shopAt.name) lines += `<p class="mm-atshop">Inside <a href="?shop=${encodeURIComponent(String(ctx.shopAt.id || ""))}" data-shop="${esc(String(ctx.shopAt.id || ""))}">${esc(cut(String(ctx.shopAt.name), 60))}</a>, ${ctx.shopAt.tier === "serves" ? "matcha on the menu" : "matcha shop"}</p>`;
  // C10: the page uses the sheet's pinned-row buttons (one green Directions, then Calendar and Share as outline pills),
  // so the card speaks one button language everywhere; on a wide page the row sits under Where in the right column
  const live = !/^(past|cancelled)$/.test(dayWord(e, ctx.now || new Date()).kind), acts = actsHtml(e, ctx, name, live);
  return `<section class="mm-sec mm-place"><div class="mm-pwrap">${ICON.pin}<div>${lines}</div></div>${acts ? `<div class="mm-dock mm-dock-page">${acts}</div>` : ""}</section>`;
}
function postsHtml(e, ctx, b) {
  const P = e.posts || {}, seen = new Set(), list = [];
  const photo = photoOf(e, ctx), recent = new Map(((b && b.recent) || []).filter((r) => safeUrl(r.permalink) && safeUrl(r.image_url)).map((r) => [r.permalink, r.image_url]));
  [P.instagram, P.tiktok, P.other, e.source_url, ...(Array.isArray(e.evidence) ? e.evidence : [])].forEach((u) => {
    u = safeUrl(u);
    const k = u.replace(/[?#].*$/, "").replace(/\/+$/, "");
    if (u && !seen.has(k)) { seen.add(k); list.push(u); }
  });
  if (!list.length) return "";
  const firstSocial = list.find((u) => /instagram\.com|tiktok\.com/.test(u));
  return `<section class="mm-sec mm-posts"><h4 class="mm-h">Where we saw it</h4><ul class="mm-plist">${list.slice(0, ctx.compact ? 2 : 4).map((u) => {
    const [ic, label] = postKind(u), th = recent.get(u) || (u === firstSocial && photo ? photo.src : "");
    return `<li><a class="mm-post mm-post-${ic}" href="${esc(u)}" target="_blank" rel="noopener">${th ? `<span class="mm-pthumb"><img src="${esc(th)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>` : ""}<span class="mm-picon">${ICON[ic]}</span><span>${esc(label)}</span></a></li>`;
  }).join("")}</ul></section>`;
}
function followers(n) {
  if (typeof n !== "number" || !isFinite(n) || n <= 0) return "";
  return n >= 1e6 ? Math.round(n / 1e5) / 10 + "M followers" : n >= 1000 ? Math.round(n / 100) / 10 + "k followers" : n + " followers";
}
function storyHtml(e, ctx, name, b) {
  const s = sourceOf(e, ctx) || {}, L = e.links || {};
  const text = cut((b && b.bio) || s.about || s.bio || "", ctx.compact ? 140 : 240);
  const home = join([(b && b.home_city) || s.home_city, (b && b.home_state) || s.home_state], ", ");
  const meta = join([home ? "Based in " + home : "", followers(b && b.followers)]);
  const links = [];
  const web = safeUrl((b && b.website) || L.website || s.website), h = handleOf(e, ctx), tt = safeUrl(L.tiktok) || (s.tiktok ? "https://www.tiktok.com/@" + encodeURIComponent(String(s.tiktok).replace(/^@/, "")) : "");
  if (h) links.push(`<a href="https://www.instagram.com/${encodeURIComponent(h)}/" target="_blank" rel="noopener">${ICON.ig}<span>Instagram</span></a>`);
  if (tt) links.push(`<a href="${esc(tt)}" target="_blank" rel="noopener">${ICON.tt}<span>TikTok</span></a>`);
  if (web) links.push(`<a href="${esc(web)}" target="_blank" rel="noopener">${ICON.web}<span>${esc(domainOf(web))}</span></a>`);
  if (!text && !meta && !links.length) return "";
  return `<section class="mm-sec mm-story"><h4 class="mm-h">About ${esc(cut(name, 40))}</h4>${text ? `<p class="mm-bio">${esc(text)}</p>` : ""}${meta ? `<p class="mm-smeta">${esc(meta)}</p>` : ""}${links.length ? `<p class="mm-slinks">${links.join("")}</p>` : ""}</section>`;
}
export function alsoNearby(e, ctx = {}) {
  if (!hasLL(e) || !Array.isArray(ctx.events)) return [];
  const now = ctx.now || new Date();
  return ctx.events.filter((o) => o && o !== e && o.id !== e.id && hasLL(o) && o.status !== "cancelled" && !/^(past|cancelled)$/.test(dayWord(o, now).kind))
    .map((o) => ({ o, km: kmOf(ctx, [e.lat, e.lng], [o.lat, o.lng]) }))
    .filter((x) => x.km <= NEAR_KM)
    .sort((a, b) => (a.o.start < b.o.start ? -1 : a.o.start > b.o.start ? 1 : a.km - b.km))
    .slice(0, 3).map((x) => x.o);
}
function nearbyHtml(e, ctx) {
  const near = alsoNearby(e, ctx).slice(0, ctx.compact ? 2 : 3);
  if (!near.length) return "";
  return `<section class="mm-sec mm-nearby"><h4 class="mm-h">Also nearby</h4><ul class="mm-nlist">${near.map((o) => `<li>${rowHtml(o, { ...ctx, rowTag: "a", mini: true })}</li>`).join("")}</ul></section>`;
}
// a name that arrives as an Instagram display name ("Cookbook Courtyard | DC Events & Food Community") shows its first part
// (UX audit 2026-12-10, item 11); the data keeps the whole name
const nameOf = (e, b) => cut(String(e.brand || (b && b.name) || "Matcha pop-up").split(/\s+[|•]\s+/)[0] || "Matcha pop-up", 60);

// The going strip (social wave, S1 and S2): "I'm going" with the live count, and "Invite a friend". Rendered hidden;
// site/rsvp.js shows it once the API answers, so a page without the API has no half-working button. Not on static
// pages (their CSP has no connect-src) and not on past or cancelled pop-ups.
function goHtml(e, ctx, v, name, live) {
  const id = safeId(e.id);
  if (!id || !live || ctx.page) return "";
  const where = e.venue && !/^(tbd|tba)$/i.test(e.venue) ? e.venue : cityOf(e, ctx);
  const text = cut(join([name, join([v.day, v.time], " "), where], ", "), 160) + ". Come with me:";
  return `<div class="mm-go" data-mm-go="${id}" hidden><button type="button" class="mm-going" data-mm-going="${id}" aria-pressed="false">${ICON.going}<span>I'm going</span></button><span class="mm-gcount" aria-live="polite"></span>` +
    `<a class="mm-invite" href="${esc(ctx.base || "")}?event=${id}&amp;via=friend" data-mm-share data-title="${esc(name + " matcha pop-up")}" data-text="${esc(text)}">${ICON.invite}<span>Invite a friend</span></a></div>`;
}

// ---- the card ------------------------------------------------------------------------------------------------
// Three layouts from the same parts. ctx.page: the static /e/<id>/ page (verdict, picture, brand, facts, place, more).
// ctx.phone false (the desktop map's pop-up, .mm-compact): mock C, short enough to sit under its pin with no scrolling
// (day, name, when and where, one line of quote, menu, buttons, going, "Full details and photo"); the photo, posts, About
// and Also nearby live on the full page. Otherwise (the phone sheet, .mm-sheet): mock A, facts first, the photo as a strip,
// and the buttons pinned to the bottom of the sheet (.mm-dock) with the quieter going strip under them (UX audit 2026-12-10:
// Directions is the one green thing in reach).
const cap = (s) => String(s || "").replace(/^\s*([a-z])/, (m, a) => m.toUpperCase());
// When, in two lines: the time ("1pm to 5pm", "10am until sold out", "All day") and the date.
function whenLines(e, v) {
  const s = parts(e.start), hours = e.hours ? cut(e.hours, 44) : "", tr = timeRange(e);
  let main = tr ? cap(tr) : hours ? cap(hours) : e.all_day ? "All day" : "";
  if (tr && /sold out/i.test(hours) && !/sold out/i.test(main)) main += ", until sold out";
  const date = s ? dateLabel(s) : "";
  if (!main) return { main: date || v.day, sub: "" };
  return { main, sub: v.kind === "date" || v.kind === "unknown" ? "" : date };
}
function whereLines(e, ctx) {
  // some venues arrive as a whole Instagram bio ("Tulip Cafe | Coffee Shop | Catering ..."): the box keeps the first part
  const venue = e.venue && !/^(tbd|tba)$/i.test(e.venue) ? cut(String(e.venue).split(/\s+[|•·]\s+/)[0], ctx.compact ? 34 : 60) : "", approx = isApprox(e);
  const none = noPlace(e);
  const main = none ? "Place not posted yet" : approx ? venue || "Near " + (cityOf(e, ctx) || "town") : venue || e.address || cityState(e) || "Place to come";
  let dist = distanceText(e, ctx);
  if (!dist && typeof ctx.dist === "number" && isFinite(ctx.dist) && ctx.dist >= 0 && ctx.dist * 1.609344 <= FAR_KM) dist = (approx ? "about " : "") + milesText(ctx.dist * 1.609344, ctx);
  // 21 (design audit 2): "4.4" and "mi" never part ("New York, NY · 4.4" then "mi" alone in the pop-up's narrow box). The
  // distance is one unbreakable piece (boxesHtml), and the pop-up drops the state when a distance shares the line.
  const city = main === cityState(e) ? "" : ctx.compact && dist && e.city && !sameWords(main, e.city, true) ? e.city : cityState(e);
  return { main, city, dist, sub: join([city, dist]), approx: approx && !none, none };
}
function boxesHtml(e, ctx, v) {
  const w = whenLines(e, v), p = whereLines(e, ctx);
  return `<dl class="mm-boxes">` +
    `<div class="mm-box mm-box-when"><dt>When</dt><dd class="mm-box-main">${esc(w.main)}</dd>${w.sub ? `<dd class="mm-box-sub">${esc(w.sub)}</dd>` : ""}</div>` +
    `<div class="mm-box mm-box-where${p.none ? " mm-box-none" : ""}"><dt>Where</dt><dd class="mm-box-main">${ICON.pin}<span>${esc(p.main)}</span></dd>${p.sub ? `<dd class="mm-box-sub">${join([p.city ? esc(p.city) : "", p.dist ? `<span class="mm-dist">${esc(p.dist)}</span>` : ""])}</dd>` : ""}` +
    `${p.approx ? `<dd class="mm-note">Exact spot not posted yet</dd>` : ""}${atShopHtml(ctx, p.main)}</div></dl>`;
}
// At a shop's address (app.js pairs them): the shop, a tap away. When the venue already is the shop, just the way in.
function atShopHtml(ctx, main) {
  const s = ctx.shopAt;
  if (!s || !s.name) return "";
  const id = String(s.id || ""), kind = s.tier === "serves" ? "matcha on the menu" : "matcha shop", same = String(main || "").trim().toLowerCase() === String(s.name).trim().toLowerCase();
  const a = (text) => `<a href="?shop=${encodeURIComponent(id)}" data-shop="${esc(id)}">${text}</a>`;
  return `<dd class="mm-atshop">${same ? a("The shop: hours and menu") : `Inside ${a(esc(cut(String(s.name), 60)))}, ${kind}`}</dd>`;
}
// The day pill with the time beside it, then the name (its brand link, then the Featured pill's place) and one meta line.
function titleHtml(e, ctx, v, name) {
  const h = handleOf(e, ctx), kind = KIND[e.kind] || "";
  const brandTo = h && typeof ctx.brandHref === "function" ? ctx.brandHref(h) : "";
  const meta = join([kind ? `<span class="mm-kind">${esc(kind)}</span>` : "", h ? `<a href="https://www.instagram.com/${encodeURIComponent(h)}/" target="_blank" rel="noopener">@${esc(h)}</a>` : ""], "");
  const rule = seriesWords(e.series);
  // the time once (UX audit 2026-12-10, item 5): when the When box below already prints it, the day line carries the day only
  const w = whenLines(e, v), time = v.time && !String(w.main).toLowerCase().includes(String(v.time).toLowerCase()) ? v.time : "";
  return `<header class="mm-top"><p class="mm-dayline"><span class="mm-daypill">${esc(v.day)}</span>${rule ? `<span class="mm-serpill">${esc(rule)}</span>` : ""}${time ? `<span class="mm-daytime">${esc(time)}</span>` : ""}</p>` +
    `<h3 class="mm-bname">${brandTo ? `<a class="mm-bname-link" href="${esc(brandTo)}">${esc(name)}</a>` : esc(name)}</h3>` +
    `<p class="mm-bmeta">${meta}${confBadge(e.confidence)}</p>${ticketHtml(e)}</header>`;
}
// The quote: two lines in the sheet, one in the pop-up. In the sheet "more" goes to the full page, shown only when text
// was really cut: at render when cut() shortened it (data-cut), and after render when the two-line clamp hid a line
// (fitQuotes measures it; until then the link stays hidden, so a short quote never says "more").
function quoteHtml(plain, ctx, id, max) {
  if (!plain) return "";
  const t = cut(plain, max), wasCut = t !== plain;
  const more = id && !ctx.compact ? `<a class="mm-q-more" href="${esc(ctx.base || "")}e/${id}/"${wasCut ? " data-cut=\"1\"" : " hidden"}>more</a>` : "";
  return `<div class="mm-q"><p class="mm-q-text">${esc(t)}</p>${more}</div>`;
}
// Shows a quote's "more" link only when the clamp hid part of the text (or cut() already did). Call after the card is in the DOM.
export function fitQuotes(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll(".mm-strip .mm-hero-img").forEach((img) => { if (img.complete) tallStrip(img); });
  root.querySelectorAll(".mm-q").forEach((q) => {
    const t = q.querySelector(".mm-q-text"), a = q.querySelector(".mm-q-more");
    if (!t || !a) return;
    a.hidden = !(a.getAttribute("data-cut") === "1" || t.scrollHeight > t.clientHeight + 1);
  });
}
// The buttons: one filled (Directions, or Map when the spot is approximate), then Calendar and Share.
function actsHtml(e, ctx, name, live) {
  const approx = isApprox(e), base = ctx.base || "", id = safeId(e.id), a = [];
  if (noPlace(e)) a.push(cityMapAct(e, ctx));
  else if (!approx && hasLL(e)) a.push(`<a class="mm-act mm-act-go" href="https://www.google.com/maps/dir/?api=1&amp;destination=${e.lat},${e.lng}" target="_blank" rel="noopener">${ICON.go}<span>Directions</span></a>`);
  else if (e.venue || e.address || e.city) a.push(`<a class="mm-act mm-act-go" href="${esc(mapsSearch(e))}" target="_blank" rel="noopener">${ICON.map}<span>Map</span></a>`);
  const early = noPageYet(e);
  if (id && live && !early) a.push(`<a class="mm-act" href="${esc(base)}feeds/events/${id}.ics">${ICON.cal}<span>Calendar</span></a>`);
  if (id) a.push(`<a class="mm-act" href="${esc(base)}${early ? `?event=${id}` : `e/${id}/`}" data-mm-share data-title="${esc(name + (e.kind === "class" ? " matcha class" : " matcha pop-up"))}">${ICON.share}<span>Share</span></a>`);
  return a.length ? `<div class="mm-acts">${a.join("")}</div>` : "";
}
// The photo as a strip: the photo over the event art or the drawn card, or the art alone.
const TALL = 0.9;
// Marks a strip .mm-tall once its photo is known to be portrait-ish (height over 0.9 of the width).
function tallStrip(img) {
  const s = img && img.closest && img.closest(".mm-strip");
  if (s && img.naturalWidth > 0 && img.naturalHeight > img.naturalWidth * TALL) s.classList.add("mm-tall");
}
function stripHtml(e, ctx, v, name) {
  const art = eventArt(e, ctx), photo = photoOf(e, ctx);
  let under = art ? `<img class="mm-hero-art" src="${esc(art)}" alt="" loading="lazy" decoding="async">` : "";
  if (!under && ctx.drawn && typeof ctx.drawn.card === "function") {
    let svg = "";
    try { svg = ctx.drawn.card(e, { mode: "strip" }); } catch { svg = ""; }
    if (svg) under = `<div class="mm-hero-drawn">${svg}</div>`;
  }
  if (!under) {
    const menu = (Array.isArray(e.menu) ? e.menu : []).slice(0, 3), items = menu.length ? menu : ["matcha latte"];
    under = `<div class="mm-hero-collage mm-t${hash(e.brand || e.id) % 3}"><span class="mm-cups">${items.map((m, i) => `<span class="mm-cupbox">${drinkThumb(m, i, ctx, "mm-cup-art")}</span>`).join("")}</span></div>`;
  }
  if (!photo) return `<div class="mm-strip mm-hero mm-hero-${art ? "art" : "drawn"}" role="img" aria-label="${esc("Drawing for " + name)}">${under}</div>`;
  const remote = photo.remote ? ` data-remote="${esc(photo.remote)}"` : "";
  const credit = e.image && e.image.credit ? `<span class="mm-credit">${esc(cut(e.image.credit, 32))}</span>` : "";
  // C2: a portrait photo (most posts are 4:5 flyers) is shown whole on its own blurred copy instead of a cut middle band.
  // Known sizes decide here; otherwise tallStrip() decides when the photo loads. The box is 16:9 either way, so no jump.
  const W = +(e.image || {}).width, H = +(e.image || {}).height, tall = W > 0 && H > W * TALL;
  return `<div class="mm-strip mm-hero mm-hero-photo${tall ? " mm-tall" : ""}" role="img" aria-label="${esc("Photo from " + name + "'s post")}">${under}` +
    `<img class="mm-hero-blur" src="${esc(photo.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"${remote}>` +
    `<img class="mm-hero-img" src="${esc(photo.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"${remote}>${credit}</div>`;
}
// The foot: the host kit for an upcoming pop-up, "More in <city>" when that page exists, and Report a problem.
function cityLinkHtml(e, ctx) {
  const cityRef = typeof ctx.cityHref === "function" ? ctx.cityHref(e) : "";
  const cityTo = (cityRef && cityRef.href) || (typeof cityRef === "string" ? cityRef : ""), cityName = (cityRef && cityRef.name) || cityOf(e, ctx);
  return cityTo && cityName ? `<a class="mm-report mm-morecity" href="${esc(cityTo)}"><span>More in ${esc(cityName)}</span></a>` : "";
}
// lead: the pop-up's "Full details and photo" link, first in the same row (the pop-up has no room for two rows of links)
function footHtml(e, ctx, id, live, lead = "") {
  const promote = id && live ? `<a class="mm-report mm-promote" href="${esc(ctx.base || "")}promote/?event=${id}">${ICON.share}<span>Promote this pop-up</span></a>` : "";
  const cityLink = cityLinkHtml(e, ctx);
  // the desktop pop-up (C5): one line, "Full details" on the left and a ⋯ menu on the right holding the rest (Promote, the
  // story button app.js adds after Promote, More in <city>, Report a problem). A <details>, so it opens with no script;
  // wire() closes it on an outside click or Escape. The phone sheet and the page keep the plain foot.
  if (ctx.compact) {
    const rest = promote + cityLink.replace("><span>More in ", `>${ICON.pin}<span>More in `) + (id ? `<a class="mm-report" href="${esc(ctx.base || "")}report/?event=${id}">${ICON.flag}<span>Report a problem</span></a>` : "");
    if (!lead && !rest) return "";
    return `<div class="mm-foot mm-foot-c">${lead}${rest ? `<details class="mm-fmenu"><summary class="mm-fmore" aria-label="More for this pop-up">${ICON.dots}</summary><div class="mm-fpop">${rest}</div></details>` : ""}</div>`;
  }
  return id || cityLink ? `<p class="mm-foot">${lead}${promote}${cityLink}${id ? `<a class="mm-report" href="${esc(ctx.base || "")}report/?event=${id}">${ICON.flag}<span>Report a problem</span></a>` : ""}</p>` : "";
}
export function cardHtml(e, ctx = {}) {
  e = e || {};
  const compact = ctx.compact === true || (!ctx.page && ctx.phone === false);
  ctx = { ...ctx, compact };
  const v = verdict(e, ctx), b = brandOf(e, ctx), name = nameOf(e, b), id = safeId(e.id);
  const plain = String(e.description || "").replace(/[*_`#>]+/g, " ").replace(/\s+/g, " ").trim();
  const live = !/^(past|cancelled)$/.test(dayWord(e, ctx.now || new Date()).kind);
  const open = `<article class="mm-card${ctx.page ? " mm-page" : compact ? " mm-compact" : " mm-sheet"} mm-v-${v.kind}"${id ? ` data-id="${id}"` : ""}>`;
  if (ctx.page) {
    const desc = plain ? `<p class="mm-desc">${esc(cut(plain, 200))}</p>` : "";
    // 13 (design audit 3): what follows the card is two groups, .mm-e-side ("Where we saw it", About) and .mm-e-rest (Also nearby,
    // the foot). From 1100 px cards.css puts the first under the picture and the second under the main column; narrower, the
    // page reads top to bottom as before. The outer containers (.mm-top, .mm-media, .mm-main, .mm-more) stay as they were.
    const side = postsHtml(e, ctx, b) + storyHtml(e, ctx, name, b), rest = nearbyHtml(e, ctx) + footHtml(e, ctx, id, live);
    return open +
      `<header class="mm-top"><p class="mm-verdict"><span class="mm-vday">${esc(v.day)}</span>${v.time ? ` <span class="mm-vtime">${esc(v.time)}</span>` : ""}${v.where ? `<span class="mm-vwhere">${esc(v.where)}</span>` : ""}</p><p class="mm-vconf">${confBadge(e.confidence)}</p></header>` +
      `<div class="mm-media">${heroHtml(e, ctx, v, name)}</div>` +
      `<div class="mm-main">${brandRow(e, ctx, name, b)}${ticketHtml(e)}${goHtml(e, ctx, v, name, live)}${desc}${chipsHtml(e, ctx)}${factsHtml(e)}${placeHtml(e, ctx, name)}</div>` +
      `<div class="mm-more">${side ? `<div class="mm-e-side">${side}</div>` : ""}${rest ? `<div class="mm-e-rest">${rest}</div>` : ""}</div>` +
      `</article>`;
  }
  const go = goHtml(e, ctx, v, name, live), acts = actsHtml(e, ctx, name, live);
  if (compact) {
    const full = id && !noPageYet(e) ? `<a class="mm-full" href="${esc(ctx.base || "")}e/${id}/">Full details<span aria-hidden="true"> →</span></a>` : "";
    return open + titleHtml(e, ctx, v, name) + boxesHtml(e, ctx, v) + quoteHtml(plain, ctx, noPageYet(e) ? "" : id, 120) + chipsHtml(e, ctx) +
      `<div class="mm-dock">${acts}${go}</div>${footHtml(e, ctx, id, live, full)}</article>`;
  }
  return open + titleHtml(e, ctx, v, name) + boxesHtml(e, ctx, v) + quoteHtml(plain, ctx, noPageYet(e) ? "" : id, 160) + chipsHtml(e, ctx) +
    stripHtml(e, ctx, v, name) +
    `<div class="mm-more">${postsHtml(e, ctx, b)}${storyHtml(e, ctx, name, b)}${nearbyHtml(e, ctx)}${footHtml(e, ctx, id, live)}</div>` +
    `<div class="mm-dock">${acts}${go}</div></article>`;
}

// ---- the list row --------------------------------------------------------------------------------------------
function thumbHtml(e, ctx, name) {
  const photo = photoOf(e, ctx), art = eventArt(e, ctx);
  const under = art ? `<img class="mm-th-art" src="${esc(art)}" alt="" width="68" height="68" loading="lazy" decoding="async">` : `<span class="mm-th-cup mm-t${hash(e.brand || e.id) % 3}">${drinkThumb((e.menu && e.menu[0]) || "matcha latte", 0, ctx, "mm-cup-art")}</span>`;
  const tb = photo ? thumbOf(photo.src) : "";
  const img = photo ? `<img class="mm-th-img" ${tb ? `src="${esc(tb)}" data-full="${esc(photo.src)}"` : picAttr(photo.src)} alt="" width="68" height="68" loading="lazy" decoding="async" referrerpolicy="no-referrer"${photo.remote ? ` data-remote="${esc(photo.remote)}"` : ""}>` : "";
  // 12 (design audit 3): a class ticket's picture is fitted whole on cream (a logo is never cropped), and one that is a flat text
  // card gives way to the drawing under it (wire() samples it on load, with pins.js's flatShare), never a letter
  return `<span class="mm-th${photo && e.kind === "class" ? " mm-th-tk" : ""}" aria-hidden="true">${under}${img}</span>`;
}
// true when a loaded row thumb is a flat text card: about square, and most of a 16 x 16 sample one colour (pins.js's rule). A
// picture from another site cannot be sampled (the canvas is tainted): it is kept.
function flatCard(img) {
  const P = typeof window !== "undefined" ? window.MatchaPins : null, w = img.naturalWidth, h = img.naturalHeight;
  if (!P || typeof P.flatShare !== "function" || !w || !h || w / h < 0.6 || w / h > 1.6) return false;
  try {
    const c = img.ownerDocument.createElement("canvas"); c.width = c.height = 16;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0, 16, 16);
    return P.flatShare(x.getImageData(0, 0, 16, 16).data) >= (P.TK_FLAT || 0.72);
  } catch { return false; }
}
// 22 (design audit 2): the row's place line says nothing twice. "The Lobby Bar & Garden · The Lobby Bar & Garden" and
// "New York · New York" lose the copy. Two strings are the same when they match with punctuation, spacing, accents and
// "&"/"and" folded; case is folded only for place names (anyCase), never against the title, because a venue can differ
// from a brand by case alone and mean something else ("MoMA" for the brand "Moma").
const foldWords = (s, anyCase) => { const t = String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); return anyCase ? t.toLowerCase() : t; };
export function sameWords(a, b, anyCase = false) { const x = foldWords(a, anyCase); return !!x && x === foldWords(b, anyCase); }
function rowVenue(e, ctx, name) {
  const v = e.venue && !/^(tbd|tba)$/i.test(String(e.venue).trim()) ? String(e.venue) : "";
  return v && !sameWords(v, name) ? v : "";
}
// 19 (design audit 3): the row's distance pill says "~8.2 mi" (short enough to stay on the day line); a screen reader hears "about".
function distPill(d) {
  const m = /^about (.+)$/.exec(d);
  return m ? `<span class="mm-rd"><span aria-hidden="true">~${esc(m[1])}</span><span class="mm-sr">${esc(d)}</span></span>` : `<span class="mm-rd">${esc(d)}</span>`;
}
// ctx.series (a number, the dates it stands for): the row stands for the event's whole series (the list with no date
// filter): "<rule> at <venue> · until <Mon D>" under the name and a "series" word in the day line; it opens this date.
// ctx.group (or an object in ctx.series): a folded weekly repeat, { every, step, until, dates } (seriesGroup above): the day
// line reads "Sundays · next Dec 13" and the place line ends "until Mar 7"; it opens this date. Absent or malformed: a plain row.
export function rowHtml(e, ctx = {}) {
  e = e || {};
  const id = safeId(e.id), b = brandOf(e, ctx), name = nameOf(e, b), v = verdict(e, { ...ctx, here: null });
  const dist = distanceText(e, ctx), approx = isApprox(e);
  // a folded weekly repeat (7, design audit 3) first; then a series by id (ctx.series, a count); else one date
  const grp = !ctx.mini ? seriesGroup(ctx.group || (ctx.series && typeof ctx.series === "object" ? ctx.series : null), e) : null;
  const rule = !grp && typeof ctx.series === "number" && ctx.series > 0 ? seriesWords(e.series) : "";
  const venue = rowVenue(e, ctx, name), city = cityOf(e, ctx);
  const at = approx ? "Near " + (city || "town") : venue || city;
  const here = approx ? "Near " + (city || "town") : join([venue, sameWords(venue, city, true) ? "" : city]);
  const place = rule ? join([rule + (at ? (approx ? ", " + at.toLowerCase() : " at " + at) : ""), seriesUntil(e.series)]) : here;
  const dayText = grp ? join([grp.rule, groupNext(v, e)]) : join([v.day, v.time], " ");
  const menu = (Array.isArray(e.menu) ? e.menu : []).slice(0, 3);
  const kind = KIND[e.kind] && e.kind !== "popup" ? `<span class="mm-kind">${esc(KIND[e.kind])}</span>` : "";
  // a projected series date (read from the rule, not posted on its own) keeps its "likely" dot on the expanded rows
  const projected = !rule && e.confidence === "likely" && e.series && e.series.projected === true;
  const conf = e.confidence === "confirmed" ? `<span class="mm-dot mm-conf-confirmed" title="${esc(CONFIDENCE.confirmed[1])}"></span>` : e.confidence === "unsure" ? `<span class="mm-dot mm-conf-unsure" title="${esc(CONFIDENCE.unsure[1])}"></span>` :
    projected ? `<span class="mm-dot mm-conf-likely" title="${esc(CONFIDENCE.likely[1])}"></span>` : "";
  // three lines (C8): the day with the distance at its end, the name, then the kind word and the place on one cut line
  const inner = thumbHtml(e, ctx, name) +
    `<span class="mm-rt"><span class="mm-rv"><span class="mm-rvt">${esc(dayText)}</span>${rule ? `<span class="mm-rser">Series</span>` : ""}${dist ? distPill(dist) : ""}</span>` +
    `<span class="mm-rn"><span class="mm-rname">${esc(name)}</span>${conf}</span>` +
    // a folded repeat: the place may be cut, "until Mar 7" never is
    (grp && grp.until ? `<span class="mm-rp">${kind}<span class="mm-rpv">${esc(place)}</span><span class="mm-runtil">${esc(grp.until)}</span></span>` :
      place || kind ? `<span class="mm-rp">${kind}${esc(place)}</span>` : "") +
    (menu.length && !ctx.mini ? `<span class="mm-rm">${menu.map((m) => `<span>${esc(titleCase(cut(m, 24)))}</span>`).join("")}</span>` : "") + `</span>`;
  const cls = `mm-row${ctx.mini ? " mm-mini" : ""}${rule ? " mm-series" : ""}${grp ? " mm-grp" : ""} mm-v-${v.kind}`;
  if (ctx.rowTag === "a") {
    const href = id ? (typeof ctx.eventHref === "function" ? ctx.eventHref(id) : "?event=" + id) : "#";
    return `<a class="${cls}" href="${esc(href)}"${id ? ` data-event="${id}" data-id="${id}"` : ""}>${inner}</a>`;
  }
  return `<button type="button" class="${cls}"${id ? ` data-key="e:${id}" data-event="${id}" data-id="${id}"` : ""}>${inner}</button>`;
}

// ---- the brand card ------------------------------------------------------------------------------------------
// brand: a sources.json record ({id, brand, instagram, tiktok, website, home_city, home_state, kind}) or a brands.json record
// ({handle, name, picture, bio, followers, website, home_city, home_state, kind, recent}); events: that brand's events.
// brands.json (ctx.brands, matched on the handle) comes first for every field it has; the source record fills the rest.
// ctx.menus (data/menus.json): the brand's menu shows after its dates when its website host has one.
// (2026-11-23, after "Brands, no dates yet" read as six blank faces: the card and the row show the picture, one bio line,
// followers, the website and the two latest posts; "no dates" is one small line under them, never the headline.)
export function bioLine(s, max = 14) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const first = (/^(.+?[.!?])(\s|$)/.exec(s) || [null, s])[1];
  const words = first.split(" ").filter(Boolean);
  return words.length > max ? words.slice(0, max).join(" ").replace(/[\s,.;:|•·-]+$/, "") + "…" : first;
}
// The alerts page's city value ("raleigh-nc"), the same as site/add/add.js builds for its picker.
export function citySlug(city, state) {
  if (!city || !state) return "";
  const st = String(state).toLowerCase().replace(/[^a-z]/g, "");
  if (st === "dc") return "washington-dc";
  const c = String(city).toLowerCase().replace(/\./g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return c && st ? c + "-" + st : "";
}
// "12k followers", only over 500 (a smaller count says little next to the name)
export function followersWord(n) { return typeof n === "number" && n > 500 ? followers(n) : ""; }
function postDate(ts) {
  const t = Date.parse(ts || "");
  if (!isFinite(t)) return "";
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
function brandFacts(brand, ctx) {
  brand = brand || {};
  const h = String(brand.handle || brand.instagram || "").replace(/^@/, "").toLowerCase();
  const b = (h && byKey(ctx.brands, h, "handle")) || (brand.picture || brand.bio || brand.recent ? brand : null) || {};
  const name = cut(brand.brand || b.name || brand.name || h || "Matcha brand", 60);
  // the brand's own copy on this site (picture_local) first, then the Instagram picture
  const local = typeof b.picture_local === "string" && /^\/?[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(b.picture_local) && !/\.\.|\/\//.test(b.picture_local) ? b.picture_local : "";
  return { h, b, name, pic: local || safeUrl(b.picture), kind: KIND[brand.kind || b.kind] || "", bio: bioLine(b.bio || brand.bio),
    fol: followersWord(b.followers), web: safeUrl(brand.website || b.website),
    city: brand.home_city || b.home_city || "", state: brand.home_state || b.home_state || "" };
}
// "Photo: brand site" under a brand card whose picture is one kept from the brand's own website (picture_local under img/shops/), with the way to ask for it to go.
function ownPicCredit(b, h, base) {
  const page = safeUrl(b && b.picture_page);
  if (!page || !/^img\/shops\/t\/[0-9a-f]{12}\.webp$/.test(String(b.picture_local || ""))) return "";
  return `<p class="mm-piccredit"><a href="${esc(page)}" target="_blank" rel="noopener">Photo: brand site</a>${h ? ` <a class="mm-shop-remove" href="${esc(base)}report/?brand=${encodeURIComponent(h)}&amp;reason=remove-image" rel="nofollow">Remove my image</a>` : ""}</p>`;
}
export function brandCardHtml(brand, events = [], ctx = {}) {
  brand = brand || {};
  const F = brandFacts(brand, ctx), { h, b, name, pic, kind, web } = F, base = ctx.base || "/";
  const now = ctx.now || new Date();
  const up = (Array.isArray(events) ? events : []).filter((e) => e && !/^(past|cancelled)$/.test(dayWord(e, now).kind)).sort((x, y) => (x.start < y.start ? -1 : 1));
  const home = join([F.city, F.state], ", ");
  const next = up[0] ? verdict(up[0], ctx) : null;
  const ig = h ? `https://www.instagram.com/${encodeURIComponent(h)}/` : "";
  const meta = join([kind ? `<span class="mm-kind">${esc(kind)}</span>` : "", h ? `<a href="${esc(ig)}" target="_blank" rel="noopener">@${esc(h)}</a>` : ""]);
  const stats = [home ? `<span>${ICON.pin}<span>${esc(home)}</span></span>` : "", F.fol ? `<span>${ICON.heart}<span>${esc(F.fol)}</span></span>` : "",
    web ? `<a class="mm-webpill" href="${esc(web)}" target="_blank" rel="noopener">${ICON.web}<span>${esc(domainOf(web))}</span></a>` : ""].filter(Boolean);
  const tt = brand.tiktok ? "https://www.tiktok.com/@" + encodeURIComponent(String(brand.tiktok).replace(/^@/, "")) : "";
  const slug = citySlug(F.city, F.state);
  const links = [ig ? `<a class="mm-act mm-act-go" href="${esc(ig)}" target="_blank" rel="noopener">${ICON.ig}<span>Instagram</span></a>` : "",
    tt ? `<a class="mm-act" href="${esc(tt)}" target="_blank" rel="noopener">${ICON.tt}<span>TikTok</span></a>` : "",
    `<a class="mm-act" href="${esc(base)}alerts/${slug ? "?city=" + encodeURIComponent(slug) : ""}">${ICON.cal}<span>Get alerts</span></a>`].filter(Boolean);
  const recent = (Array.isArray(b.recent) ? b.recent : []).filter((r) => r && safeUrl(r.permalink) && safeUrl(r.image_url))
    .sort((x, y) => String(y.timestamp || "").localeCompare(String(x.timestamp || ""))).slice(0, 2);
  const claim = `${base}claim/?brand=${encodeURIComponent(name)}${h ? "&handle=" + encodeURIComponent(h) : ""}`;
  return `<article class="mm-brand"${h ? ` data-handle="${esc(h)}"` : ""}>` +
    (next ? `<header class="mm-top"><p class="mm-verdict"><span class="mm-vday">Next: ${esc(next.day)}</span>${next.time ? ` <span class="mm-vtime">${esc(next.time)}</span>` : ""}${next.where ? `<span class="mm-vwhere">${esc(next.where)}</span>` : ""}</p></header>` : "") +
    `<div class="mm-bhero mm-t${hash(name) % 3}">${avatarHtml(name, pic, "mm-avatar mm-avatar-xl")}</div>` +
    `<div class="mm-brandrow mm-brandrow-c"><div class="mm-btxt"><h3 class="mm-bname">${esc(name)}</h3>${meta ? `<p class="mm-bmeta">${meta}</p>` : ""}</div></div>` +
    (F.bio ? `<p class="mm-bio mm-bio1">${esc(F.bio)}</p>` : "") +
    (stats.length ? `<p class="mm-stats">${stats.join("")}</p>` : "") +
    (up.length ? `<section class="mm-sec"><h4 class="mm-h">Coming up</h4><ul class="mm-nlist">${up.slice(0, 5).map((e) => `<li>${rowHtml(e, { ...ctx, rowTag: "a", mini: true })}</li>`).join("")}</ul></section>` : "") +
    menuSectionHtml(menuForBrand({ website: web }, ctx.menus) || ownerMenuFor(h, ctx), ctx) +
    (recent.length ? `<section class="mm-sec mm-recent"><h4 class="mm-h">Latest posts</h4><ul class="mm-rposts">${recent.map((r) => {
      const d = postDate(r.timestamp), snip = cut(String(r.caption || "").split("\n")[0], 60) || "Post on Instagram";
      const label = cut(join(["Post by " + (h ? "@" + h : name), d, r.caption ? cut(r.caption, 60) : ""], ", "), 120);
      return `<li><a class="mm-rpost" href="${esc(r.permalink)}" target="_blank" rel="noopener" aria-label="${esc(label)}"><span class="mm-rpic"><span class="mm-rsnip">${esc(snip)}</span><img src="${esc(r.image_url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>${d ? `<span class="mm-rdate">${esc(d)}</span>` : ""}</a></li>`;
    }).join("")}</ul></section>` : "") +
    (up.length ? "" : `<p class="mm-nodates">No upcoming dates posted</p>`) +
    `<div class="mm-acts">${links.join("")}</div>` +
    ownPicCredit(b, h, base) +
    `<p class="mm-foot"><a class="mm-report mm-claim" href="${esc(claim)}">${ICON.flag}<span>Claim this page</span></a></p></article>`;
}
// The list row for a brand: picture (or the initial), name, kind, and the followers word or else the bio line.
export function brandRowHtml(brand, ctx = {}) {
  const F = brandFacts(brand, ctx), id = String((brand && brand.id) || "").replace(/[^A-Za-z0-9._-]/g, "");
  const line = F.fol || F.bio;
  const inner = `<span class="mm-th mm-th-b" aria-hidden="true">${avatarHtml(F.name, F.pic, "mm-avatar mm-avatar-row")}</span>` +
    `<span class="mm-rt"><span class="mm-rn"><span class="mm-rname">${esc(F.name)}</span>${F.kind ? `<span class="mm-kind">${esc(F.kind)}</span>` : ""}</span>` +
    (line ? `<span class="mm-rp">${esc(line)}</span>` : "") + `</span>` + (ctx.dist ? `<span class="mm-rd">${esc(ctx.dist)}</span>` : "");
  return `<button type="button" class="mm-row mm-brow"${id ? ` data-key="b:${esc(id)}" data-id="${esc(id)}"` : ""}>${inner}</button>`;
}

// The list's brand section (2026-11-23): "Brands near here" with the count, after the pop-ups and the shops, most
// followed first (brands.json), then by name; three rows until "Show all N" is pressed (ctx.open). items: the app's
// brand items ({ key, data: sources.json record }); ctx.row(item) draws a row (the app passes its own, with distance).
export const BRANDS_SHOWN = 3;
export function brandOrder(items, ctx = {}) {
  const fol = (it) => { const h = String((it.data && (it.data.instagram || it.data.handle)) || "").replace(/^@/, "").toLowerCase(), b = h && byKey(ctx.brands, h, "handle"); return b && typeof b.followers === "number" ? b.followers : -1; };
  const nm = (it) => String((it.data && (it.data.brand || it.data.name)) || "").toLowerCase();
  return items.map((it) => [it, fol(it), nm(it)]).sort((a, b) => b[1] - a[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0)).map((x) => x[0]);
}
export function brandSectionHtml(items, ctx = {}) {
  if (!Array.isArray(items) || !items.length) return "";
  const list = brandOrder(items, ctx), n = list.length, open = !!ctx.open || n <= BRANDS_SHOWN;
  const row = typeof ctx.row === "function" ? ctx.row : (it) => brandRowHtml(it.data, ctx);
  return `<li class="head brhead">Brands near here <span class="n">${n}</span></li>` +
    (open ? list : list.slice(0, BRANDS_SHOWN)).map((it) => `<li>${row(it)}</li>`).join("") +
    (n > BRANDS_SHOWN ? `<li class="brmore"><button type="button" class="brall" data-brands-all aria-expanded="${open}">${open ? "Show fewer" : "Show all " + n}</button></li>` : "");
}

// ---- DOM forms -----------------------------------------------------------------------------------------------
function toEl(html, ctx) {
  const doc = ctx.document || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("cards.js: render* needs a document (pass ctx.document outside a browser)");
  const box = doc.createElement("div");
  box.innerHTML = html;
  return wire(box.firstElementChild, ctx);
}
export const renderCard = (e, ctx = {}) => toEl(cardHtml(e, ctx), ctx);
export const renderRow = (e, ctx = {}) => toEl(rowHtml(e, ctx), ctx);
export const renderBrandCard = (brand, events, ctx = {}) => toEl(brandCardHtml(brand, events, ctx), ctx);

// Share (navigator.share, else copy the link) and image fallbacks: a photo that fails tries its remote copy once, then
// steps aside so the art underneath shows; a missing avatar leaves its initial; a missing drink drawing leaves a cup.
// Last-resort copy for pages without the async clipboard (plain http, old browsers): a hidden field and execCommand.
function legacyCopy(url, a, done, loc) {
  let ok = false;
  try {
    const d = a.ownerDocument, t = d.createElement("textarea");
    t.value = url; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    d.body.appendChild(t); t.select(); ok = !!d.execCommand("copy"); t.remove();
  } catch { ok = false; }
  if (ok) done("Link copied"); else if (loc) loc.href = url;
  return ok;
}
export function wire(root, ctx = {}) {
  if (!root || typeof root.addEventListener !== "function" || root.__mmWired) return root;
  root.__mmWired = true;
  root.addEventListener("click", (ev) => {
    const a = ev.target && ev.target.closest && ev.target.closest("[data-mm-share]");
    if (!a) return;
    const loc = typeof location !== "undefined" ? location : null;
    const url = loc ? new URL(a.getAttribute("href"), loc.href).href : a.getAttribute("href");
    const nav = typeof navigator !== "undefined" ? navigator : {};
    ev.preventDefault();
    const label = a.querySelector("span");
    const done = (t) => { if (label) { const was = label.textContent; label.textContent = t; setTimeout(() => { label.textContent = was; }, 1800); } };
    // data-text (the invite) goes with the link: the share sheet gets it as text, the clipboard gets "text link"
    const text = a.getAttribute("data-text") || "", copy = text ? text + " " + url : url;
    if (nav.share) nav.share(text ? { title: a.getAttribute("data-title") || "Matcha pop-up", text, url } : { title: a.getAttribute("data-title") || "Matcha pop-up", url }).catch(() => {});
    else if (nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(copy).then(() => done(text ? "Copied" : "Link copied"), () => legacyCopy(copy, a, done, loc));
    else if (legacyCopy(copy, a, done, null)) { /* copied */ }
    else if (loc) loc.href = url;
  });
  // the pop-up foot menu (C5): one open at a time, closed by a click outside it or Escape (focus goes back to its button)
  root.addEventListener("click", (ev) => {
    const keep = ev.target && ev.target.closest && ev.target.closest(".mm-fmenu");
    root.querySelectorAll(".mm-fmenu[open]").forEach((d) => { if (d !== keep) d.open = false; });
  });
  root.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    const d = ev.target && ev.target.closest && ev.target.closest(".mm-fmenu[open]");
    if (d) { d.open = false; const s = d.querySelector("summary"); if (s) s.focus(); ev.stopPropagation(); }
  });
  // 14 (design audit 2: a browser broken-image glyph on drawn row thumbs, and a hard swap): a row photo stays invisible
  // over its drawn cup until it has loaded, then fades in (.in); one that fails is removed below, so the drawing stays.
  root.addEventListener("load", (ev) => {
    const img = ev.target;
    if (!img || img.tagName !== "IMG") return;
    if (img.classList.contains("mm-hero-img")) tallStrip(img);
    else if (img.classList.contains("mm-th-img") && img.naturalWidth > 0) {
      if (img.closest(".mm-th-tk") && flatCard(img)) img.remove(); // 12: the drawing under it stays
      else img.classList.add("in");
    }
  }, true);
  root.addEventListener("error", (ev) => {
    const img = ev.target;
    if (!img || img.tagName !== "IMG" || !img.closest(".mm-card, .mm-row, .mm-brand")) return;
    const full = img.getAttribute("data-full");
    if (full) { img.removeAttribute("data-full"); img.src = full; return; }
    const remote = img.getAttribute("data-remote");
    if (remote) { img.removeAttribute("data-remote"); img.src = remote; return; }
    const hero = img.closest(".mm-hero-photo");
    if (hero) { hero.querySelectorAll(".mm-hero-img, .mm-hero-blur, .mm-credit").forEach((x) => x.remove()); hero.classList.remove("mm-hero-photo", "mm-tall"); hero.classList.add("mm-hero-art"); return; }
    if (img.matches(".mm-chip-art, .mm-cup-art")) { const s = img.ownerDocument.createElement("span"); s.innerHTML = CUP(TINTS[1]); img.replaceWith(s.firstChild); return; }
    const fig = img.closest(".mm-shop-fig"); // a shop photo that will not load takes its caption with it
    if (fig) { fig.remove(); return; }
    const pt = img.closest(".mm-pthumb");
    if (pt) { pt.remove(); return; }
    img.remove();
  }, true);
  return root;
}

// The bridge between app.js (a classic script) and cards.js (an ES module). Load with
//   <script type="module" src="cards-app.js"></script>
// It sets window.MatchaCards = { render(item, ctx), row(item, ctx), ready } for app.js's renderCard hook:
// render returns the rich card's HTML for an event item ("e:<id>") or a brand item ("b:<source id>"), and null for
// anything else (shops), so app.js keeps its built-in card there. The data cards.js needs (art index, brands, sources,
// places) is fetched here once; until it lands the cards still render, with less on them.
// Share buttons, picture fallbacks and "Also nearby" links are handled by delegated listeners on the document, so the
// app does not need to call anything after it sets innerHTML. Set window.MatchaCards.open = function (key) {...} to
// open an also-nearby pop-up in place (key "e:<id>"); without it the link is a normal deep link (?event=<id>).
import { cardHtml, rowHtml, brandCardHtml, brandRowHtml, brandSectionHtml, wire, fitQuotes, dayWord } from "./cards.js";
import { shopCardHtml, menuForBrand, hoursTodayHtml } from "./shopcard.js"; // the storefront card ("s:<id>"); the brand card's menu

const data = { art: null, brands: null, sources: null, places: null, menus: null };
let pages = null; // data/pages.json: which city and brand pages exist (written by npm run pages)
const get = (u) => (window.mmJSON ? window.mmJSON(u) : fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })).catch(() => null); // one fetch per file for the page (theme.js mmJSON)
const ready = Promise.all([get("art/index.json"), get("data/brands-map.json"), get("data/sources.json"), get("data/places.json"), get("data/pages.json"), get("data/menus.json")])
  .then(([art, brands, sources, places, idx, menus]) => { Object.assign(data, { art, brands, sources, places, menus }); pages = idx && Array.isArray(idx.cities) ? { cities: idx.cities, brands: new Set(idx.brands || []) } : null; });

// "More in <city>" and the brand name link only to a page that exists, by the same rules as tools/gen-pages.js: the city
// page by name and state, else the nearest one in the state within 25 km; the brand page by handle.
const norm = (x) => String(x || "").toLowerCase().replace(/\./g, "").replace(/[^a-z0-9]+/g, " ").trim();
function km(a, la, lo) {
  const rad = Math.PI / 180, dl = (a.la - la) * rad, dn = (a.lo - lo) * rad;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(la * rad) * Math.cos(a.la * rad) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function cityHref(e) {
  if (!pages || !e) return "";
  const same = pages.cities.filter((c) => c.s === e.state);
  let hit = same.find((c) => norm(c.n) === norm(e.city));
  if (!hit && isFinite(e.lat) && isFinite(e.lng) && e.lat != null && e.lng != null) {
    let bd = 25;
    for (const c of same) { const d = km(c, e.lat, e.lng); if (d < bd) { bd = d; hit = c; } }
  }
  return hit ? { href: "/city/" + hit.p + "/", name: hit.n } : "";
}
export function brandHref(h) {
  const slug = String(h || "").replace(/^@/, "").toLowerCase().replace(/[^a-z0-9._-]/g, "");
  return pages && slug && pages.brands.has(slug) ? "/brand/" + slug + "/" : "";
}

function hook() { return window.__matcha && window.__matcha.state ? window.__matcha.state : null; }
// The event records behind the items. The list draws every row in one go, and each row asks: the array is built once per task
// (rows times events otherwise) and dropped right after, since app.js swaps the records in place when the full data lands.
let evFrom = null, evList = null;
function eventsOf(items) {
  if (evFrom !== items) {
    if (!evFrom) queueMicrotask(() => { evFrom = evList = null; });
    evFrom = items;
    evList = items.map((it) => (it && it.data ? it.data : it)).filter(Boolean);
  }
  return evList;
}
function context(ctx) {
  const st = hook();
  const items = (ctx && ctx.events) || (st && st.events) || [];
  return {
    now: new Date(),
    phone: !!(ctx && ctx.phone), // the desktop pop-up renders the compact card (mock C); the phone sheet mock A
    dist: ctx && typeof ctx.dist === "number" ? ctx.dist : null, // miles from the visitor, from app.js (the Where box)
    here: (st && st.userLoc) || null,
    shopAt: (ctx && ctx.shopAt) || null, // the shop at this pop-up's address (app.js)
    popsHere: Array.isArray(ctx && ctx.popsHere) ? ctx.popsHere : [], // the pop-ups at this shop's address
    events: eventsOf(items),
    drawn: window.Drawn || null,
    eventHref: (id) => "?event=" + id,
    cityHref,
    brandHref,
    ...data,
  };
}

function render(item, ctx) {
  if (!item || !item.data) return null;
  const c = context(ctx);
  if (item.kind === "e") return cardHtml(item.data, c);
  if (item.kind === "b") {
    const b = item.data;
    return brandCardHtml({ ...b, handle: b.instagram || b.handle }, c.events.filter((e) => e.source_id === b.id), c);
  }
  if (item.kind === "s") return shopCardHtml(item.data, { ...c, popsHere: c.popsHere.map((e) => ({ id: e.id, brand: e.brand, when: dayWord(e, c.now).word })) });
  return null;
}
function row(item, ctx) {
  if (item && item.kind === "b" && item.data) return brandRowHtml(item.data, { ...context(ctx), dist: ctx && ctx.distText ? ctx.distText : "" });
  if (!item || item.kind !== "e" || !item.data) return null;
  // ctx.series: the row stands for a series of that many dates (app.js, the list with no date filter). item.series: a weekly
  // repeat app.js folded into this row ({ every, step, until, dates }, design wave 3 finding 7), drawn by cards.js as a group.
  const grp = item.series && typeof item.series === "object" && !Array.isArray(item.series) ? item.series : null;
  return rowHtml(item.data, { ...context(ctx), series: ctx && ctx.series > 0 ? ctx.series : 0, group: grp });
}

// The list's "Brands near here" section (app.js renderList): ctx { open, row(item) }.
function brandSection(list, ctx) { return brandSectionHtml(list, { ...context(ctx), ...(ctx || {}) }); }
// open now, from the shop's own hours in its own time zone (the shop pin's green dot)
function openNow(s) { return !!s && typeof s.opening_hours === "string" && /mm-shop-open/.test(hoursTodayHtml(s)); }
window.MatchaCards = Object.assign(window.MatchaCards || {}, { render, row, ready, brandSection, openNow });
wire(document.documentElement);
// the quote's "more" link shows only when the clamp really hid text: measure once the card is in the DOM
document.addEventListener("mm:card", (ev) => { try { fitQuotes(ev.detail && ev.detail.root); } catch (e) { /* no quote */ } });
document.addEventListener("click", (ev) => {
  const a = ev.target && ev.target.closest && ev.target.closest(".mm-card a[data-event], .mm-brand a[data-event], .mm-card a[data-shop]");
  const open = window.MatchaCards && window.MatchaCards.open;
  if (!a || typeof open !== "function" || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
  ev.preventDefault();
  open(a.hasAttribute("data-shop") ? "s:" + a.getAttribute("data-shop") : "e:" + a.getAttribute("data-event"));
});
// A shared link (?event=<id>) can open its card before this module has loaded, and app.js then draws its plain built-in
// card, which stayed up for good (seen by the card gate, 2026-11-23). If that happened, open the card again now.
(function reopen() {
  if (typeof location === "undefined" || typeof document.querySelector !== "function") return;
  const id = /^[a-z0-9]{6,32}$/i.test(new URLSearchParams(location.search).get("event") || "") ? new URLSearchParams(location.search).get("event") : "";
  const open = window.MatchaCards && window.MatchaCards.open;
  if (id && typeof open === "function" && document.querySelector("#sheet:not([hidden]) #sheet-body > .ecard, .mm-pop .maplibregl-popup-content .ecard")) open("e:" + id);
})();
// A brand card opened before data/menus.json landed (a shared ?brand= link) has no Menu section; seen by the card gate on
// 2026-11-23. Once the data is in, open it again when its brand has a menu.
ready.then(() => {
  if (typeof document.querySelector !== "function") return;
  const el = document.querySelector("#sheet:not([hidden]) #sheet-body .mm-brand[data-handle], .mm-pop .maplibregl-popup-content .mm-brand[data-handle]");
  const open = window.MatchaCards && window.MatchaCards.open;
  if (!el || el.querySelector(".mm-menu-sec") || typeof open !== "function") return;
  const h = el.getAttribute("data-handle"), list = Array.isArray(data.sources) ? data.sources : [];
  const s = list.find((x) => x && String(x.instagram || "").replace(/^@/, "").toLowerCase() === h);
  if (s && s.id && menuForBrand(s, data.menus)) open("b:" + s.id);
});

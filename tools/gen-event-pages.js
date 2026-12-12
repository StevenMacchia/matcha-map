// npm run event-pages: one page per pop-up, upcoming or ended within PAST_DAYS, at site/e/<event-id>/index.html, so a shared link has its own
// title, description and preview image, and the full card from site/cards.js rendered server-side (verdict, picture,
// drinks, hours, place, calendar and share, posts, brand story, also nearby), so the link works with no JavaScript. A
// button opens the pop-up on the map (/?event=<id>). Runs at the end of `npm run ingest`, after pages.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "./site-url.js";
import { cardHtml } from "../site/cards.js";
import { titleName, withMatcha, STATE_NAMES, stateHref, PAST_DAYS as PAST_DAYS_, keepsEventPage, esc, shortDayOf, makeCityLocator, cityPath, ldScript, eventLd, isUpcoming, isApprox, timeText, dayLabel, dayKey, brandNameOf, eventHandle, eventArtSizes, newestDay, km, weekendWindow, inWindow, handleSlug, parseOpeningHours, hoursText } from "./gen-pages.js";
import { patchState, readState, updateRegistry, writeRedirects, dirsWithIndex, stampOf } from "./seo-lib.js";
import { readSiteShops } from "../ingest/lib/site-shops.js";
import { shopImageRefs } from "../ingest/lib/shops/image-refs.js";
import { eventOgOnDisk } from "./og-events.js";
import { spawnSync } from "node:child_process";
import { pagedNow } from "../ingest/lib/classday.js"; // what the pages publish: every event, an unvalidated one marked unconfirmed, a class only on its day (owner 2026-12-03; data/KINDS.md)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSP = "default-src 'none'; script-src 'self' https://static.cloudflareinsights.com; img-src 'self' https: data:; style-src 'self'; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; base-uri 'self'; form-action 'none'";

// og:image, only ever a file on this site (2026-12-10): 906 event pages pointed at a signed Instagram or Facebook address that expires
// within days (a blank card in a DM), and some at AVIF hotlinks that Facebook and X do not draw. In order: the event's own photo copied
// here, its drawn scene (site/art/events/<id>.svg), the brand's own picture hosted here (site/img/shops), the city's share card
// (site/og/city-<slug>-<st>.png), the site card.
// 2026-12-10, later: the drawn scene as a PNG (site/og/e/<id>.png, tools/og-events.js), since Facebook and X do not draw an SVG. The
// SVG itself is never the first image; it follows as a second og:image (ogImages).
export function ogImage(e, { hasArt = () => false, brandPic = () => "", cityOg = () => "", png = () => false } = {}) {
  if (e.image && e.image.local) return `${SITE_URL}/${e.image.local}`;
  if (hasArt(e.id) && png(e.id)) return `${SITE_URL}/og/e/${e.id}.png`;
  const b = brandPic(e);
  if (b) return `${SITE_URL}/${b}`;
  const c = cityOg(e);
  if (c) return `${SITE_URL}/${c}`;
  return `${SITE_URL}/og.png`;
}
// Every og:image, first one first: the one above, then the drawn scene as SVG when the page has one (for the readers that draw SVG).
export function ogImages(e, o = {}) {
  const first = ogImage(e, o), out = [first];
  if (o.hasArt && o.hasArt(e.id)) { const svg = `${SITE_URL}/art/events/${e.id}.svg`; if (svg !== first) out.push(svg); }
  return out;
}

// ---- what we know, below the card (docs/SEO-2026-12.md) ----
// Only the event's own fields and what our own files hold about its place: the drinks as posted, the hours and the flyer's notes,
// the collaborators printed on it, the venue with its address and a line from data/roster.json or site/data/shops.json, the brand's
// other dates, three validated pop-ups this weekend within 25 miles, and the city page. Nothing is written that the data does not say.
// The parts about other pop-ups carry data-near: they reshuffle as the calendar moves, so they are set aside when the page's lastmod
// is decided (tools/seo-lib.js ownInput); a page's own lastmod moves with its own facts.
const KM_PER_MI = 1.609344;
const WEEKEND_KM = 25 * KM_PER_MI;
const miles = (k) => { const m = Math.max(1, Math.round(k / KM_PER_MI)); return `${m} ${m === 1 ? "mile" : "miles"}`; };
const normName = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const andList = (a) => (a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/[\s,.;:-]+\S*$/, "") + "…" : s; };
const cap = (s) => String(s || "").replace(/^\s*([a-z])/, (m, a) => a.toUpperCase());
const hasLL = (e) => typeof e.lat === "number" && typeof e.lng === "number" && isFinite(e.lat) && isFinite(e.lng);
const ROSTER_KIND = { venue: "a venue", market: "a market", host: "a host", organizer: "an event organizer" };
// a name that arrives as a whole Instagram bio ("Cookbook Courtyard | DC Events & Food Community") keeps its first part, as the card does
const shortName = (s) => String(s || "").split(/\s+[|•·]\s+/)[0].trim();
const venueOf = (e) => (e.venue && !/^(tbd|tba)$/i.test(e.venue) ? String(e.venue).split(/\s+[|•·]\s+/)[0].trim() : "");

// An ended pop-up's date as a reader writes it, with the year ("November 15, 2026"), and the brand's next pop-up (2026-12-10).
export const endedDate = (e) => { const st = Date.parse(e.start); return isNaN(st) ? "" : new Intl.DateTimeFormat("en-US", { timeZone: e.tz || "America/New_York", month: "long", day: "numeric", year: "numeric" }).format(st); };
export function nextOf(e, upcoming, srcById) {
  const h = eventHandle(e, srcById);
  if (!h) return null;
  return upcoming.filter((o) => o.id !== e.id && eventHandle(o, srcById) === h && !isNaN(Date.parse(o.start))).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0] || null;
}
const nextText = (o, tz) => `${shortDayOf(o, o.tz || tz)}${o.city || o.state ? ` in ${[o.city, o.state].filter(Boolean).join(", ")}` : ""}`;
// x: { srcById, brandHref(h), cityRef(e) -> { href, name } | "", weekendHref(e) -> href | "", shops: verified rows with a point,
//      roster: Map("st|name" -> account), venueCount: Map("st|city|venue" -> n), upcoming: every upcoming event paged, now }
export function moreHtml(e, x) {
  const brand = shortName(brandNameOf(e, x.srcById)), handle = eventHandle(e, x.srcById), tz = e.tz || "America/New_York";
  const approx = isApprox(e), venue = venueOf(e), place = [e.city, e.state].filter(Boolean).join(", ");
  const st = Date.parse(e.start), day = isNaN(st) ? "" : dayLabel(dayKey(st, tz));
  const t = e.all_day ? "all day" : timeText(e, tz), time = /^time not posted$/i.test(t) ? "" : t;
  const out = [];
  // about this pop-up
  const where = approx ? `in ${place || "town"}` : venue ? `at ${[venue, e.address && normName(e.address) !== normName(venue) ? e.address : "", place].filter(Boolean).join(", ")}` : e.address ? `at ${[e.address, place].filter(Boolean).join(", ")}` : `in ${place || "town"}`;
  const kind = e.kind === "class" ? "matcha class" : e.kind === "market" ? "matcha stall at a market" : "matcha pop-up";
  const ps = [`${brand} has a ${kind} ${where}${day ? ` on ${day}` : ""}${time ? `, ${time}` : ""}.${approx ? " The exact spot is not posted yet." : ""}`];
  // an unvalidated event is published as unconfirmed and has no pin (owner, 2026-12-03); the card's badge carries the same label
  // an ended pop-up says so first; its next dates and the weekend nearby follow (2026-12-06, see PAST_DAYS)
  // 2026-12-10: the date with its year, and the brand's next date when it has one
  if (!isUpcoming(e, x.now.getTime())) { const nx = nextOf(e, x.upcoming, x.srcById); ps.unshift(`Ended ${endedDate(e)}. This ${e.kind === "class" ? "class" : "pop-up"} was on ${day}${place ? ` in ${place}` : ""}. ${nx ? `The next ${brand} pop-up is on ${nextText(nx, tz)}.` : `No next date from ${brand} is posted yet.`}`); }
  if (e.validated === false) ps.push("Not confirmed yet: we could not confirm the date and place from the post, so this pop-up has no pin on the map. Check the post before you go.");
  if (e.hours && !/^all day$/i.test(e.hours)) ps.push(`Hours as posted: ${cut(e.hours, 80)}.`.replace(/\.\.$/, "."));
  const notes = [...new Set(((e.flyer && e.flyer.notes) || []).map((n) => String(n).trim()).filter(Boolean))].filter((n) => !String(e.hours || "").toLowerCase().includes(n.toLowerCase()));
  if (notes.length) ps.push(`The flyer also says: ${andList(notes.map((n) => cut(n, 60)))}.`);
  if (e.price) ps.push(`Price as posted: ${cut(e.price, 60)}.`.replace(/\.\.$/, "."));
  const menu = [...new Map((Array.isArray(e.menu) ? e.menu : []).filter((m) => typeof m === "string" && m.trim()).map((m) => [normName(m), cap(cut(m, 60))])).values()];
  if (menu.length) ps.push(`On the menu, as posted: ${andList(menu.slice(0, 16))}${menu.length > 16 ? ` and ${menu.length - 16} more` : ""}.`);
  const collab = [...new Set(((e.flyer && e.flyer.collaborators) || []).map((h) => handleSlug(h)).filter((h) => h && h !== handle))].slice(0, 6);
  let collabHtml = "";
  if (collab.length) collabHtml = `<p>With ${andList(collab.map((h) => { const to = x.brandHref(h); return to ? `<a href="${esc(to)}">@${esc(h)}</a>` : `<a href="https://www.instagram.com/${esc(h)}/" rel="noopener">@${esc(h)}</a>`; }))}, as printed on the flyer.</p>`;
  out.push(`<section class="pg-evsec"><h2>About this ${e.kind === "class" ? "class" : "pop-up"}</h2>\n${ps.map((p) => `<p>${esc(p)}</p>`).join("\n")}\n${collabHtml}</section>`);

  // the place: its address, and what our own files say about it
  if (!approx && (venue || e.address)) {
    const lines = [`<p><strong>${esc(venue || e.address)}</strong>${venue && e.address ? `, ${esc(e.address)}` : ""}${place ? `, ${esc([e.city, [e.state, e.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "))}` : ""}.</p>`];
    const vn = normName(venue);
    // a verified shop of the same name within 2 km (never one that only sits nearby: a shopping centre is not the bakery inside it)
    let shop = null, best = Infinity;
    if (hasLL(e)) for (const s of x.shops) {
      const d = km(e, s), same = vn && vn.length > 3 && (normName(s.name) === vn || normName(s.name).startsWith(vn + " ") || vn.startsWith(normName(s.name) + " "));
      if (same && d <= 2 && d < best) { best = d; shop = s; }
    }
    if (shop) {
      const rules = parseOpeningHours(shop.opening_hours);
      const hrs = rules ? hoursText(rules) : "";
      const drinks = [...new Set((shop.menu_matcha || []).map((m) => cap(cut(m && m.name, 40))).filter((n) => /matcha/i.test(n) && !/[&/]/.test(n)))].slice(0, 5);
      const what = shop.tier === "shop" ? "a matcha shop" : "a cafe with matcha on its menu";
      lines.push(`<p>${esc(`${shop.name} is ${what}${shop.address ? ` at ${shop.address}${shop.city && shop.city !== e.city ? `, ${shop.city}` : ""}` : ""}.${hrs ? ` Its usual hours: ${hrs}.` : ""}${drinks.length ? ` Its matcha menu lists ${andList(drinks)}.` : ""}`)}</p>`);
    }
    const acct = vn ? x.roster.get(`${String(e.state || "").toLowerCase()}|${vn}`) : null;
    const n = vn ? x.venueCount.get(`${String(e.state || "").toLowerCase()}|${normName(e.city)}|${vn}`) || 0 : 0;
    if (acct && ROSTER_KIND[acct.kind] && !shop) {
      const to = acct.handle ? x.brandHref(handleSlug(acct.handle)) : "";
      lines.push(`<p>${to ? `<a href="${esc(to)}">${esc(acct.name || venue)}</a>` : esc(acct.name || venue)} ${esc(`is ${ROSTER_KIND[acct.kind]}${acct.city ? ` in ${acct.city}` : ""} that hosts matcha pop-ups.`)}</p>`);
    }
    if (n >= 2) lines.push(`<p data-near>${esc(`Matcha Map has ${n} pop-ups on file at ${venue}.`)}</p>`);
    out.push(`<section class="pg-evsec"><h2>Where</h2>\n${lines.join("\n")}\n</section>`);
  }

  // the brand's other dates, soonest first (they move with the brand's calendar: data-near)
  const others = x.upcoming.filter((o) => o.id !== e.id && eventHandle(o, x.srcById) === handle && handle).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 4);
  const brandTo = handle ? x.brandHref(handle) : "";
  if (others.length || brandTo) {
    const li = others.map((o) => `<li><a href="/e/${esc(o.id)}/">${esc(shortDayOf(o, o.tz || tz))}</a> <span class="pg-dim">${esc(isApprox(o) || !venueOf(o) ? [o.city, o.state].filter(Boolean).join(", ") : [venueOf(o), o.city].filter(Boolean).join(", "))}</span></li>`);
    out.push(`<section class="pg-evsec" data-near><h2>More from ${esc(brand)}</h2>\n${li.length ? `<ul class="pg-list">\n${li.join("\n")}\n</ul>\n` : ""}${brandTo ? `<p><a href="${esc(brandTo)}">Every ${esc(brand)} pop-up on Matcha Map</a></p>` : ""}</section>`);
  }

  // three validated pop-ups this weekend within 25 miles
  if (hasLL(e)) {
    const win = weekendWindow(x.now.getTime(), tz);
    // validated only, never the same brand, and never a row whose brand is a placeholder ("Event", from a hashtag read)
    const near = x.upcoming.filter((o) => o.id !== e.id && o.validated !== false && hasLL(o) && eventHandle(o, x.srcById) !== handle && !/^(event|a matcha brand)$/i.test(shortName(brandNameOf(o, x.srcById))) && inWindow(o, win.keys, o.tz || tz))
      .map((o) => ({ o, d: km(e, o) })).filter((r) => r.d <= WEEKEND_KM).sort((a, b) => a.d - b.d || Date.parse(a.o.start) - Date.parse(b.o.start)).slice(0, 3);
    if (near.length) out.push(`<section class="pg-evsec" data-near><h2>Also this weekend near here</h2>\n<ul class="pg-list">\n${near.map(({ o, d }) => `<li><a href="/e/${esc(o.id)}/">${esc(shortName(brandNameOf(o, x.srcById)))}</a> <span class="pg-dim">${esc(`${shortDayOf(o, o.tz || tz)}, ${[o.city, o.state].filter(Boolean).join(", ")}, ${miles(d)}`)}</span></li>`).join("\n")}\n</ul></section>`);
  }

  // the city page, and its weekend page when there is one
  const c = x.cityRef(e), wk = x.weekendHref(e);
  if (c) out.push(`<p class="pg-evcity"><a href="${esc(c.href)}">Matcha pop-ups and shops in ${esc(c.name)}</a>${wk ? `<span data-near> · <a href="${esc(wk)}">This weekend in ${esc(c.name)}</a></span>` : ""}</p>`);
  return `<div class="pg-evmore">\n${out.join("\n")}\n</div>`;
}

// card: extra context for cardHtml ({ art, brands, events, now }); base, page layout and links are set here.
// tag: { title, desc } suffixes for the rare pop-up whose title or description another page repeats (docs/SEO-RULES.md, rule 4).
// The title leads with the brand (its name before any "|" of an Instagram bio, 2026-12-05), then the day and the town.
// 2026-12-10: the brand as titleName() writes it ("Glimpse Matcha pop-up", no emoji or handles); a placeholder brand ("Event", from a
// hashtag read) gives way to the venue, else to "Matcha pop-up".
export function eventTitle(e, sources = new Map()) {
  const place = [e.city, e.state].filter(Boolean).join(", ");
  let name = titleName(shortName(brandNameOf(e, sources)));
  if (/^(event|a matcha brand)$/i.test(name)) name = titleName(venueOf(e)) || "";
  const head = name ? withMatcha(name, "pop-up") : "Matcha pop-up";
  return `${head}, ${shortDayOf(e, e.tz || "America/New_York")}, ${e.city || place}`;
}
// The description, at most 158 characters with any uniqueness tag (docs/SEO-2026-12.md): the brand and the place, the day and time,
// then the menu and the price as posted while they fit. Before 2026-12-05 it was the day, the place, menu and price cut at 280.
export const DESC_MAX = 158;
// ended: { next } for a pop-up that has ended (2026-12-10): "<brand> matcha pop-up at <place>. Ended November 15, 2026. Next from <brand>:
// Fri Dec 11 in Arlington, VA." The menu and price follow as they fit, as for an upcoming one.
export function eventDesc(e, { brand, day, time, room = DESC_MAX, ended = null }) {
  const place = [e.city, e.state].filter(Boolean).join(", "), v = venueOf(e);
  const at = isApprox(e) ? `in ${place || "town"} (place not posted yet)` : v ? `at ${[v, place].filter(Boolean).join(", ")}` : e.address ? `at ${[e.address, place].filter(Boolean).join(", ")}` : `in ${place || "town"}`;
  if (ended) {
    let s = cut(`${shortName(brand)} ${e.kind === "class" ? "matcha class" : "matcha pop-up"} ${at}. Ended ${endedDate(e)}.`, room);
    if (ended.next) for (const t of [` Next from ${shortName(brand)}: ${nextText(ended.next, e.tz)}.`, ` Next: ${nextText(ended.next, e.tz)}.`]) if ((s + t).length <= room) { s += t; break; }
    return s;
  }
  let s = cut(`${shortName(brand)} ${e.kind === "class" ? "matcha class" : "matcha pop-up"} ${at}. ${day}, ${e.all_day ? "all day" : time}.`, room);
  const menu = (Array.isArray(e.menu) ? e.menu : []).filter((m) => typeof m === "string" && m.trim()).map((m) => m.replace(/\s+/g, " ").trim());
  for (let n = Math.min(5, menu.length); n > 0; n--) { const t = `${s} Menu: ${menu.slice(0, n).join(", ")}.`; if (t.length <= room) { s = t; break; } }
  if (e.price) { const t = `${s} Price: ${String(e.price).replace(/\s+/g, " ").trim().replace(/\.$/, "")}.`; if (t.length <= room) s = t; }
  return s;
}
// The trail above the card and its BreadcrumbList (2026-12-10): Matcha Map › state hub › city page › this pop-up, each step only when
// that page exists. trail: [[name, path], ...] without the home and the pop-up itself.
function crumbOf(trail, title, canonical) {
  const steps = [["Matcha Map", "/"], ...trail];
  const html = `<nav class="pg-crumb" aria-label="Breadcrumb">${steps.map(([n, h]) => `<a href="${esc(h)}">${esc(n)}</a> <span aria-hidden="true">›</span> `).join("")}<span>${esc(title)}</span></nav>`;
  const ld = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [...steps.map(([name, h]) => [name, SITE_URL + h]), [title, canonical]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) };
  return { html, ld };
}
export function eventPage(e, { sources = new Map(), hasArt = () => false, card = {}, tag = {}, more = "", trail = [], og = {} } = {}) {
  const brand = brandNameOf(e, sources);
  const day = dayLabel(dayKey(Date.parse(e.start), e.tz || "America/New_York"));
  const time = timeText(e, e.tz);
  const title = eventTitle(e, sources) + (tag.title || "");
  const ended = card.now && !isUpcoming(e, card.now.getTime()) ? { next: nextOf(e, card.events || [], sources) } : null;
  const desc = eventDesc(e, { brand, day, time, room: DESC_MAX - (tag.desc || "").length, ended }) + (tag.desc || "");
  const canonical = `${SITE_URL}/e/${e.id}/`;
  const imgs = ogImages(e, { hasArt, ...og }), img = imgs[0];
  const s = sources.get(e.source_id) || {};
  const handle = eventHandle(e, sources);
  const site = /^https?:\/\//i.test(s.website || "") ? s.website : "";
  const ld = { "@context": "https://schema.org", ...eventLd(e, { brand, insta: e.handle ? `https://www.instagram.com/${e.handle}/` : s.instagram ? `https://www.instagram.com/${String(s.instagram).replace(/^@/, "")}/` : "", website: site, brandPage: handle && card.brandHref && card.brandHref(handle) ? `${SITE_URL}/brand/${handle}/` : "", art: hasArt, png: /\/og\/e\/[^/]+\.png$/.test(img) ? img : "" }), url: canonical };
  const go = e.validated === false ? "/" : `/?event=${e.id}`; // an unvalidated event has no pin (owner, 2026-12-03): the button opens the map
  const crumb = crumbOf(trail, title, canonical);
  return `<!doctype html>
<html lang="en" class="pg">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<script defer src="/metrics.js"></script>
<title>${esc(title)} | Matcha Map</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Matcha Map">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
${imgs.map((u) => `<meta property="og:image" content="${esc(u)}">`).join("\n")}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<script src="/theme.js"></script>
<link rel="preload" href="/fonts/mplus-rounded-1c-latin-500.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/mplus-rounded-1c-latin-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/pages.css">
<link rel="stylesheet" href="/cards.css">
${ldScript(ld)}
${ldScript(crumb.ld)}
</head>
<body class="pg">
<header class="pg-top"><a class="pg-home" href="/"><svg class="pg-mark" viewBox="0 0 64 64" aria-hidden="true"><use href="/characters.svg#m-base"/></svg><span>Matcha Map</span></a><a class="pg-map" href="${go}">${e.validated === false ? "Open the map" : "See it on the map"}</a></header>
<main class="pg-main pg-card">
${crumb.html}
<h1 class="pg-sr">${esc(title)}</h1>
${cardHtml(e, { ...card, sources: card.sources || [...sources.values()], base: "/", page: true, absolute: true, eventHref: (id) => `/e/${id}/` })}
${more}</main>
<script type="module" src="/cards-page.js"></script>
</body>
</html>
`;
}

// A page outlives its pop-up (2026-12-06). Search Console showed a third of the site's impressions landing on event pages that
// became 301s the morning after the pop-up (Glimpse Matcha in Portland: 112 impressions, then a redirect to the city page), and the
// site's impressions fell by 95% the day the Thanksgiving-weekend pages redirected. A pop-up that ended within PAST_DAYS keeps its
// page, title and address, says it has ended, and points at the brand's next dates and this weekend nearby. Older than that, or
// cancelled, it leaves the way it always did: a 301 to its city page (docs/SEO-RULES.md, rule 3).
// The rule itself sits in gen-pages.js (keepsEventPage) since 2026-12-10, so the city, brand and weekend pages link exactly these pages.
export const PAST_DAYS = PAST_DAYS_;
export const keepsPage = keepsEventPage;

// known: { cities: Set of "st/slug" for city pages that exist, brands: Set of handles with a brand page, locate(e) -> city or null }
// brandPics: Map(handle -> path under site/ of the brand's own picture); cityOgs: Set of "<slug>-<st>" with a share card in site/og.
// pngs: Set of event ids whose scene is drawn as a PNG share card in site/og/e (tools/og-events.js).
export function buildEventPages({ events, sources = [], now = new Date(), hasArt = () => false, art = null, brands = null, known = null, prev = {}, gate = {}, cap = "", shops = [], roster = [], allEvents = null, brandPics = new Map(), cityOgs = new Set(), pngs = new Set() }) {
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const og = {
    png: (id) => pngs.has(id),
    brandPic: (e) => brandPics.get(eventHandle(e, srcById)) || "",
    cityOg: (e) => { const c = known && known.locate && known.locate(e), k = c && `${c.slug}-${c.state.toLowerCase()}`; return k && cityOgs.has(k) ? `og/city-${k}.png` : ""; },
  };
  const card = { now, art, brands, sources, events: events.filter((e) => isUpcoming(e, now.getTime())) };
  if (known) {
    card.cityHref = (e) => { const c = known.locate && known.locate(e); return c && known.cities.has(`${c.state.toLowerCase()}/${c.slug}`) ? { href: "/" + cityPath(c), name: c.name } : ""; };
    card.brandHref = (h) => (known.brands.has(h) ? `/brand/${h}/` : "");
  }
  // what the section below the card reads (moreHtml): the roster's venues, markets and hosts by state and name, and how many
  // pop-ups each venue has on file (every event we hold, past ones too)
  const rosterMap = new Map();
  for (const a of roster || []) if (a && a.name && a.state && ROSTER_KIND[a.kind]) { const k = `${String(a.state).toLowerCase()}|${normName(a.name)}`; if (!rosterMap.has(k)) rosterMap.set(k, a); }
  const venueCount = new Map();
  for (const o of allEvents || events) { const v = normName(venueOf(o)); if (!v || isApprox(o)) continue; const k = `${String(o.state || "").toLowerCase()}|${normName(o.city)}|${v}`; venueCount.set(k, (venueCount.get(k) || 0) + 1); }
  const mx = {
    srcById, now, upcoming: card.events, roster: rosterMap, venueCount,
    shops: (shops || []).filter((s) => s && s.verified && s.name && hasLL(s)),
    brandHref: (h) => (card.brandHref ? card.brandHref(h) : ""),
    cityRef: (e) => (card.cityHref ? card.cityHref(e) : ""),
    weekendHref: (e) => { const c = known && known.locate && known.locate(e); const k = c && `${c.slug}-${c.state.toLowerCase()}`; return k && known.weekends && known.weekends.has(k) ? `/weekend/${k}/` : ""; },
  };
  const files = new Map(), stamps = {}, registry = {};
  const listed = events.filter((e) => e.id && /^[a-z0-9]{6,32}$/i.test(e.id) && keepsPage(e, now.getTime()));
  // the breadcrumb's state hub and city page, each only when its page exists (known.states, known.cities)
  const trailOf = (e) => {
    const c = known && known.locate && known.locate(e), out = [];
    const st = String((c && c.state) || e.state || "").toUpperCase();
    if (STATE_NAMES[st] && known && known.states && known.states.has(st.toLowerCase())) out.push([STATE_NAMES[st], "/" + stateHref(st)]);
    const ref = card.cityHref ? card.cityHref(e) : "";
    if (ref) out.push([`${ref.name}, ${c.state}`, ref.href]);
    return out;
  };
  // titles and descriptions must be unique across pages: a repeat gets the venue, the time or the id's first six letters
  const bump = (list, base, tags) => {
    const seen = new Map();
    for (const e of list) { const k = base(e); seen.set(k, (seen.get(k) || 0) + 1); }
    const used = new Set(), out = new Map();
    for (const e of list) {
      let t = "";
      if (seen.get(base(e)) > 1) for (const cand of tags(e)) if (cand && !used.has(base(e) + cand)) { t = cand; break; }
      used.add(base(e) + t);
      out.set(e.id, t);
    }
    return out;
  };
  const tTitle = bump(listed, (e) => eventTitle(e, srcById), (e) => [titleName(e.venue) ? ` at ${titleName(e.venue)}` : "", ` (${timeText(e, e.tz)})`, ` (${e.id.slice(-6)})`]);
  const descOf = (e) => eventPage(e, { sources: srcById, hasArt, card, tag: { title: tTitle.get(e.id) } }).match(/<meta name="description" content="([^"]*)"/)[1];
  const tDesc = bump(listed, descOf, (e) => [` Ref ${e.id.slice(-6)}.`]);
  for (const e of listed) {
    const html = eventPage(e, { sources: srcById, hasArt, card, tag: { title: tTitle.get(e.id), desc: tDesc.get(e.id) }, more: moreHtml(e, mx), trail: trailOf(e), og });
    const key = `e/${e.id}`, computed = newestDay([e], cap || now.toISOString().slice(0, 10));
    stamps[key] = stampOf({ key, html, computed, prev, gate });
    files.set(`e/${e.id}/index.html`, html);
    const c = known && known.locate && known.locate(e);
    registry[e.id] = c && known.cities.has(`${c.state.toLowerCase()}/${c.slug}`) ? `${c.state.toLowerCase()}/${c.slug}` : "";
  }
  return { files, counts: { pages: files.size }, stamps, registry: { events: registry } };
}

// What buildEventPages reads from the tree (run() and the tests share it, so a test can build every page in memory).
export function eventInputs({ root = ROOT, now = new Date() } = {}) {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
  const ev = read("site/data/events.json");
  const sources = read("data/sources.json");
  const opt = (p) => { try { return read(p); } catch { return null; } };
  const arts = eventArtSizes(path.join(root, "site", "art", "events"));
  const hasArt = (id) => arts.get(id) || false;
  const listDirs = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name) : []);
  const cityDirs = new Set(); for (const st of listDirs(path.join(root, "site", "city"))) for (const sl of listDirs(path.join(root, "site", "city", st))) cityDirs.add(`${st}/${sl}`);
  // a weekend page that earned its index (an empty weekend is noindex and is not linked)
  const weekends = new Set(listDirs(path.join(root, "site", "weekend")).filter((d) => { const f = path.join(root, "site", "weekend", d, "index.html"); return fs.existsSync(f) && !/<meta name="robots" content="noindex/.test(fs.readFileSync(f, "utf8")); }));
  const known = { states: new Set(listDirs(path.join(root, "site", "state"))), cities: cityDirs, brands: new Set(listDirs(path.join(root, "site", "brand"))), locate: makeCityLocator(read("data/cities.json").cities), weekends };
  const prev = opt("data/pages-lastmod.json") || {};
  // the brands' own pictures hosted here (data/shop-images.json, the photo else the logo) and the city share cards on disk
  const brandPics = new Map([...shopImageRefs(root).brands].map(([h, r]) => [h, `img/shops/${r.photo || r.logo}`]));
  const cityOgs = new Set(fs.existsSync(path.join(root, "site/og")) ? fs.readdirSync(path.join(root, "site/og")).filter((n) => /^city-.*\.png$/.test(n)).map((n) => n.slice(5, -4)) : []);
  return { brandPics, cityOgs, pngs: eventOgOnDisk(root), events: pagedNow(ev.events, now), allEvents: ev.events, sources, now, hasArt, art: opt("site/art/index.json"), brands: opt("site/data/brands.json"), known, prev, gate: (readState(root) || {}).pages || {}, cap: String(ev.generated || "").slice(0, 10),
    shops: (() => { try { return readSiteShops(root).shops || []; } catch { return []; } })(), roster: (opt("data/roster.json") || {}).accounts || [] };
}
export function run({ root = ROOT, now = new Date() } = {}) {
  const site = path.join(root, "site");
  const onDisk = dirsWithIndex(path.join(site, "e")); // published before this run: an event page missing now gets a 301 (rule 3)
  let inp = eventInputs({ root, now });
  // the share cards first (a child process, so run() stays synchronous for its callers), then the pages read which exist
  if (process.env.MATCHA_NO_OG !== "1") {
    const ids = inp.events.filter((e) => keepsPage(e, now.getTime()) && inp.hasArt(e.id)).map((e) => e.id);
    const r = spawnSync(process.execPath, [path.join(ROOT, "tools", "og-events.js")], { cwd: root, env: { ...process.env, OG_ROOT: root }, input: ids.join("\n"), encoding: "utf8", timeout: 30 * 60000 });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.status !== 0) console.warn("event share images: " + (r.error ? r.error.message : (r.stderr || "").trim().split("\n").pop()));
    inp = { ...inp, pngs: eventOgOnDisk(root) };
  }
  const prev = inp.prev;
  const out = buildEventPages(inp);
  fs.rmSync(path.join(site, "e"), { recursive: true, force: true });
  for (const [p, text] of out.files) { const f = path.join(site, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  // the event pages' {hash, lastmod} sit in data/pages-lastmod.json beside the city pages' (gen-pages.js keeps these keys when it rewrites the file)
  const all = Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith("e/")));
  fs.writeFileSync(path.join(root, "data/pages-lastmod.json"), JSON.stringify({ ...all, ...out.stamps }) + "\n");
  writeRedirects(root, patchState(root, (s) => updateRegistry(s, "events", out.registry.events, onDisk)));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = run();
  console.log(`event pages: ${o.counts.pages}`);
}

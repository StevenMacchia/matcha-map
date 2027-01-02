// The city page in direction A, Editorial (owner's pick, 2026-12-01; mock: qa/mocks/city-2026-12/a-editorial). A real crop of the
// live map is the hero (tools/city-crops.js), the city's name set large in Fraunces italic on a Cream wash, Mattie at the map's edge;
// the pop-ups set like a poster listing by day; the dedicated matcha shops first, as a city-guide entry with their own photo and
// logo from their own site; the cafés that also pour it after, each with the drink engine's drawing of a drink it pours. Brands,
// nearby pop-ups, the questions, the calls to action, nearby cities and "How this map works" come from gen-pages.js word for word.
// Styles: site/city-assets/editorial.css; motion: site/city-assets/motion.css and reveal.js. No inline style or script, no new host.
import { miniMapSvg, toMap } from "./city-v2.js";

const SHOP_ID = /^(?:osm:(?:node|way|relation)\/\d{1,15}|brand:[a-z0-9._-]{1,60})$/i;
const EVENT_ID = /^[a-z0-9]{6,32}$/i;
const igOf = (url) => (/instagram\.com\/([^/?#]+)/.exec(String(url || "")) || [, ""])[1].toLowerCase();
const shopHref = (H, key, s) => (SHOP_ID.test(String(s.id || "")) ? toMap(H.esc(key), "shop=" + H.esc(s.id)) : "");
const isCore = (s) => String(s.tier || "") === "shop";
// The owner's rule (2026-12-01): "I like the view that shows cafés with matcha, but they CAN'T be chain cafés." A shop row marked
// chain: true (tools/mark-chains.js, data/chains.json) never appears in the café list, a café count or a drink drawing; a dedicated
// matcha place is never a chain. The page lists the nearest places that are not chains, as many as it listed before.
export const notChain = (r) => isCore(r.s) || !r.s.chain;

// "Friday, Dec 4" -> the weekday in italic over the date; a label with no comma ("Started earlier, still on" has one) stays whole.
function dayHead(H, label) {
  const m = /^([A-Za-z]+), (.+)$/.exec(label);
  return m && /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/.test(m[1]) ? `<span class="wd">${H.esc(m[1])},</span> <span class="dt">${H.esc(m[2])}</span>` : `<span class="wd">${H.esc(label)}</span>`;
}

function eventRow(H, x, it) {
  const e = it.e, link = H.eventLink(e);
  const approx = H.isApprox(e) || !e.venue;
  const where = approx ? "Place not posted yet" : `${H.esc(e.venue)}${e.address ? ` <span>· ${H.esc(e.address)}</span>` : ""}`;
  const menu = Array.isArray(e.menu) && e.menu.length ? `<p class="menu">Menu: ${H.esc(e.menu.slice(0, 8).join(", "))}</p>` : "";
  // UX audit 2026-12-10, item 9: the "check the post" sentence sits once under Upcoming pop-ups; a row whose date is not confirmed
  // keeps three quiet words, the same as the app's list says (it was the whole sentence on 20 of 32 rows in Washington, DC)
  const note = e.confidence === "unsure" ? `<p class="note">Date not confirmed</p>` : "";
  const head = it.handle ? `<a href="/brand/${H.esc(it.handle)}/">${H.esc(it.brand)}</a>` : H.esc(it.brand);
  const map = EVENT_ID.test(String(e.id || "")) ? `<a href="${toMap(H.esc(x.key), "event=" + encodeURIComponent(e.id))}">See on the map</a>` : "";
  // the pop-up's own page, named by brand and day (2026-12-10), when it has one
  const page = x.nowMs != null && H.keepsEventPage(e, x.nowMs) ? H.eventPageLink(e, it.brand, x.c.tz) + " " : "";
  return `<li class="ev">
<p class="t">${H.esc(H.timeText(e, x.c.tz))}</p>
<div class="who"><h4>${head}</h4><p class="where">${where}</p>${menu}${note}</div>
<p class="go">${page}${link ? `<a href="${H.esc(link)}" rel="noopener">See the post</a> ` : ""}${map}</p>
</li>`;
}

// A brand's own photo (data/shop-images.json, from its own site) beside one of its days, once per page; credited under it.
function dayPhoto(H, items, used) {
  for (const it of items) {
    const ig = igOf(it.insta), r = ig && !used.has(ig) && H.brandImages(ig);
    if (!r || !r.photo) continue;
    used.add(ig);
    return `<figure class="pic" data-rv="wipe"><img src="/img/shops/${H.esc(r.photo)}" alt="" width="640" height="800" loading="lazy" decoding="async"><figcaption>${H.esc(it.brand)}. Photo: ${H.esc(r.credit.host)}</figcaption></figure>`;
  }
  return "";
}

function hoursOf(H, s) {
  const rules = H.parseOpeningHours(s.opening_hours);
  return rules ? H.hoursText(rules) : String(s.opening_hours || "").trim().slice(0, 120);
}
// The drinks on its menu, as a reader would write them: the drink engine's cleaning first (tools/social/drinks.js cleanDrink: menu
// furniture, prices, "NEW", non-matcha lines such as Coffee), then only what reads as one drink's name. A menu line that is a section
// ("Matcha & Teas"), a run ("Seltzer, lavender, matcha"), a choice ("latte or matcha"), a how-to or a note ("available iced") is left
// out rather than shown as scraped text, and so is one with signs in it ("Matcha ↗", "Pistachio + Matcha") or a size first ("16oz
// iced matcha"). A name set in capitals is shown in title case (the same words). Each name once (a plural counts as the same), at
// most three; none left, no line at all.
const titleCase = (n) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()) : n);
export function drinkNames(raw, clean = (n) => n) {
  const seen = new Set(), out = [];
  for (const r of raw) {
    const n = titleCase(clean(String(r || "")).replace(/\s+/g, " ").trim());
    if (!n || n.length > 30 || !/^\p{Lu}[\p{L}\p{M}0-9 '’.-]*$/u.test(n) || /\s(or|and|with)\s/i.test(n) || /^(how|what|our|order|menu|available|ask|add)\b/i.test(n)) continue;
    const k = n.toLowerCase().replace(/s\b/g, "");
    if (seen.has(k)) continue;
    seen.add(k); out.push(n);
    if (out.length === 3) break;
  }
  return out;
}
const drinksOf = (H, s) => drinkNames((Array.isArray(s.menu_matcha) ? s.menu_matcha : []).map((m) => (m && typeof m.name === "string" ? m.name : "")), H.cleanDrink);
function shopGo(H, x, s) {
  const dir = isFinite(s.lat) && isFinite(s.lng) ? `<a href="https://www.google.com/maps/dir/?api=1&amp;destination=${s.lat},${s.lng}" rel="noopener">Directions</a>` : "";
  const h = shopHref(H, x.key, s), map = h ? `<a href="${h}" data-tomap data-boiler>See on the map</a>` : "";
  return dir || map ? `<p class="go">${dir}${dir && map ? " " : ""}${map}</p>` : "";
}
function shopName(H, s) {
  const w = H.safeUrl(s.website);
  return w ? `<a href="${H.esc(w)}" rel="noopener">${H.esc(s.name)}</a>` : H.esc(s.name);
}
const miles = (H, dd) => `<span class="mi">${Math.round(dd / H.KM_PER_MI)} mi</span>`;

// A dedicated matcha shop, set like a city-guide entry: its own photo (wiped in), its logo, the name large.
function featureShop(H, x, { s, km: dd }) {
  const r = H.ownImages(s.id) || {}, hours = hoursOf(H, s), drinks = drinksOf(H, s);
  const pic = r.photo ? `<figure data-rv="wipe"><img src="/img/shops/${H.esc(r.photo)}" alt="" width="640" height="360" loading="lazy" decoding="async"><figcaption>Photo: ${H.esc(r.credit.host)}</figcaption></figure>` : "";
  return `<article class="feature${pic ? "" : " nopic"}">
${pic}<div class="ftext" data-rv>
${r.logo ? `<img class="logo" src="/img/shops/${H.esc(r.logo)}" alt="" width="132" height="132" loading="lazy" decoding="async">` : ""}<h4>${shopName(H, s)} ${miles(H, dd)}</h4>
<p class="addr">${H.esc(s.address || "")}</p>
${hours ? `<p class="hours">Hours: ${H.esc(hours)}</p>\n` : ""}${drinks.length ? `<p class="pour"><span>What they pour</span> ${H.esc(drinks.join(", "))}</p>\n` : ""}${shopGo(H, x, s)}
</div>
</article>`;
}
// A café that also pours it: the drink engine's drawing of the first drink on its menu, when it has one (nothing drawn otherwise).
function cafeRow(H, x, { s, km: dd }, drawn = true) {
  const hours = hoursOf(H, s), drinks = drinksOf(H, s), first = drawn && drinks.length && H.drinkFor(drinks);
  return `<li class="cafe">
${first ? `<img class="drink" src="${first}" alt="" width="64" height="65" loading="lazy" decoding="async">\n` : ""}<h4>${shopName(H, s)} ${miles(H, dd)}</h4>
<p class="addr">${H.esc(s.address || "")}</p>
${hours ? `<p class="hours">Hours: ${H.esc(hours)}</p>\n` : ""}${drinks.length ? `<p class="pour"><span>What they pour</span> ${H.esc(drinks.join(", "))}</p>\n` : ""}${shopGo(H, x, s)}
</li>`;
}

// Every other verified place within the city's reach, past the nearest that the tiers above show (2026-12-05, docs/SEO-2026-12.md):
// grouped by the town on its row, the page's own town first, then the towns with the most places, each place nearest first, set like
// a café row without the drink drawing (the same name, miles, address, hours and "What they pour"). chains: how many chain cafés
// within reach are left off, so the lead's count of matcha shops (every verified place) still adds up. The plain template and the
// editorial one carry this same block, so a page's lastmod moves when the list does (tools/gen-pages.js cityPage).
export function moreShopsHtml(H, x, rows, chains = 0) {
  if (!rows.length && !chains) return "";
  // a row with no town of its own goes last under "Town not listed", never under the page's town
  const own = x.c.name, NONE = "Town not listed", byTown = new Map();
  // the town on the row counts only when it agrees with the map (H.townOf: a listed city of that name within 20 km of the row's point)
  for (const r of rows) { const t = String((H.townOf ? H.townOf(r.s) : r.s.city) || "").trim() || NONE; if (!byTown.has(t)) byTown.set(t, []); byTown.get(t).push(r); }
  const towns = [...byTown].sort((a, b) => (a[0] === NONE) - (b[0] === NONE) || (b[0] === own) - (a[0] === own) || b[1].length - a[1].length || a[1][0].km - b[1][0].km || a[0].localeCompare(b[0]));
  let b = rows.length ? `<p class="dim more-lead">${rows.length === 1 ? "One more matcha place" : `${rows.length} more matcha places`} within ${H.NEAR_MI} miles of ${H.esc(own)}, by town:</p>\n` : "";
  for (const [t, list] of towns) b += `<h3 class="town">${H.esc(t)}</h3>\n<ul class="cafes more">\n${list.map((r) => cafeRow(H, x, r, false)).join("\n")}\n</ul>\n`;
  if (chains) b += `<p class="dim">${chains === 1 ? "One chain café" : `${chains} chain cafés`} within ${H.NEAR_MI} miles ${chains === 1 ? "pours" : "pour"} matcha and ${chains === 1 ? "is" : "are"} left off this list.</p>\n`;
  return b;
}

// x: everything cityPage holds. Returns the page body (inside <main>).
export function cityBodyEditorial(H, x) {
  const { c, key, label, lead, intro, indexable, ups, groups, wk, sh, shown, home, nearby, faqHtml, crumb, mapLinkHtml, ctaHtml, weekendHtml, nearbyCitiesHtml, howHtml } = x;
  const cityHref = toMap(H.esc(key), "city=" + H.esc(key));
  const crop = H.crop(c);
  // "Get alerts for <city>" sits under the lead, beside the map link, as a quieter second button (UX audit 2026-12-10, item 8: it was
  // at the foot of a 14,600 px page). Same link and words as gen-pages.js writes in the calls to action; the rest of that row stays below.
  const ALERTS_A = /\s?<a class="pg-btn" href="\/alerts\/[^"]*">[^<]*<\/a>/;
  const alertsA = (ALERTS_A.exec(ctaHtml) || [""])[0].trim().replace('class="pg-btn"', 'class="pg-btn door-alerts"');
  const restCta = ctaHtml.replace(ALERTS_A, "").replace(/(<p class="pg-cta"[^>]*>)\s+/, "$1");
  const pool = sh.filter(notChain), list = shown.length < sh.length ? pool.slice(0, shown.length) : pool;
  let art = "";
  if (crop) art = `<a class="hero-map" href="${cityHref}" aria-label="Open ${H.esc(c.name)} on the map" data-tomap><img src="${crop}" alt="" width="1080" height="1350" fetchpriority="high" decoding="async"></a>`;
  else {
    // no crop yet: the drawn map of the same pins, each dot a link into the live map (as before)
    const brandOf = new Map(ups.map((it) => [it.e.id, it.brand]));
    const dotLink = (o, k) => {
      if (k === "s") { const href = shopHref(H, key, o); return href ? { href, label: `${o.name} on the map` } : null; }
      return EVENT_ID.test(String(o.id || "")) ? { href: toMap(H.esc(key), "event=" + encodeURIComponent(o.id)), label: `${brandOf.get(o.id) || "Pop-up"}, ${H.shortDayOf(o, c.tz)}, on the map` } : null;
    };
    const mm = miniMapSvg(c, list.map((r) => r.s), ups.filter((it) => !H.isApprox(it.e)).map((it) => it.e).slice(0, 24), key, H, dotLink, { href: cityHref, label: `Open ${c.name} on the live map` });
    if (mm) art = `<div class="hero-map drawn">${mm.svg}</div>`;
  }
  const mattie = H.mattie("m-wave", "hero-mattie");
  let b = `<section class="lede${art ? "" : " nomap"}">
${art ? `<div class="hero${crop ? "" : " is-drawn"}">${art}${mattie}</div>\n` : ""}<div class="intro">
${crumb}
${art ? "" : mattie}<h1><span class="k">${H.esc(x.h1k || "Matcha pop-ups in")}</span> <span class="city">${H.esc(label)}</span></h1>
<p class="pg-lead">${H.esc(lead)}</p>
${intro ? `<p class="pg-intro">${H.esc(intro)}</p>\n` : ""}<p class="pg-sub door" data-boiler>${indexable && !ups.length ? `<span class="upd">Updated ${x.UPDATED}.</span> ` : ""}${mapLinkHtml}${alertsA ? " " + alertsA : ""}</p>
${!ups.length ? `<p class="dim" data-boiler>Dates come from each brand's own posts, so check the post before you go.</p>\n` : ""}</div>
</section>
`;
  if (wk.length) b += weekendHtml.replace(/^<section class="pg-wk">/, '<section class="pg-wk" data-rv>');

  if (ups.length) {
    const used = new Set();
    b += `<section class="sched"><h2>Upcoming pop-ups</h2>\n<p class="dim" data-boiler>Dates come from each brand's own posts, so check the post before you go.</p>\n`;
    for (const g of groups) {
      const pic = dayPhoto(H, g.items, used);
      b += `<div class="day${pic ? " withpic" : ""}" data-rv>\n<h3>${dayHead(H, g.label)}</h3>\n<ul>\n${g.items.map((it) => eventRow(H, x, it)).join("\n")}\n</ul>\n${pic}</div>\n`;
    }
    b += `</section>\n`;
  }
  b += (x.regHtml || "").replace(/^<section class="pg-reg">/, '<section class="pg-reg" data-rv>');

  if (sh.length) {
    // SEO 2026-12-10: the city's own places by tier, then the neighbours' under Nearby (gen-pages.js splitShops)
    const listIn = x.inSet ? list.filter((r) => x.inSet.has(r)) : list, listNear = x.inSet ? list.filter((r) => !x.inSet.has(r)) : [];
    const core = listIn.filter((r) => isCore(r.s)), cafes = listIn.filter((r) => !isCore(r.s));
    const featured = core.filter((r) => (H.ownImages(r.s.id) || {}).photo).slice(0, 3), listed = core.filter((r) => !featured.includes(r));
    b += `<section class="shops"><h2>Matcha cafes and shops in ${H.esc(c.name)}</h2>\n`;
    if (core.length) {
      b += `<h3 class="tier">${core.length === 1 ? "The matcha shop" : "The matcha shops"}</h3>\n${featured.map((r) => featureShop(H, x, r)).join("\n")}\n`;
      if (listed.length) b += `<ul class="cafes cores" data-rv-list>\n${listed.map((r) => cafeRow(H, x, r)).join("\n")}\n</ul>\n`;
    }
    if (cafes.length) b += `<h3 class="tier${core.length ? " tier2" : ""}">${core.length ? "Also pours matcha" : "Pours matcha"}</h3>\n<ul class="cafes" data-rv-list>\n${cafes.map((r) => cafeRow(H, x, r)).join("\n")}\n</ul>\n`;
    if (listNear.length) b += `<h3 class="town">Nearby</h3>\n<ul class="cafes" data-rv-list>\n${listNear.map((r) => cafeRow(H, x, r)).join("\n")}\n</ul>\n`;
    if (!list.length) b += `<p class="dim">The cafés near ${H.esc(c.name)} that pour matcha are chains, so they are not listed here. <a href="${cityHref}" data-tomap data-boiler>Open ${H.esc(c.name)} on the live map</a></p>\n`;
    else if (x.moreShops) b += x.moreShops; // every other place, by town (moreShopsHtml)
    else if (pool.length > list.length) b += `<p class="dim">The nearest ${list.length} of ${pool.length}. <a href="${cityHref}" data-tomap data-boiler>Open ${H.esc(c.name)} on the live map</a></p>\n`;
    b += `</section>\n`;
  }

  if (home.length) b += `<section class="brands" data-rv><h2>Brands based in ${H.esc(c.name)}</h2>\n<ul>\n${home.map((h) => `<li><a href="/brand/${H.esc(h.slug)}/">${H.esc(h.name)}</a>${h.instagram ? ` <a class="ig" href="https://www.instagram.com/${H.esc(h.instagram)}/" rel="noopener">@${H.esc(h.instagram)}</a>` : ""}${H.followersText(h.followers) ? ` <span class="f">${H.followersText(h.followers)}</span>` : ""}</li>`).join("\n")}\n</ul></section>\n`;
  b += nearby.length
    ? `<section class="near" data-rv><h2>Pop-ups near ${H.esc(c.name)}</h2>\n<ul>\n${nearby.map(({ it, km: dd }) => { const e = it.e, where = [e.city, e.state].filter(Boolean).join(", "); const href = H.eventPageId(e) ? `/e/${H.esc(e.id)}/` : toMap(H.esc(key), "event=" + encodeURIComponent(e.id)); return `<li><strong><a href="${href}">${H.esc(`${it.brand}, ${H.shortDayOf(e, c.tz)}`)}</a></strong> <span>${H.esc(where)} · ${H.esc(H.miText(dd))}</span></li>`; }).join("\n")}\n</ul></section>\n`
    : `<section class="near"><h2>Pop-ups near ${H.esc(c.name)}</h2><p data-boiler>Nothing listed yet within ${H.NEARBY_MI} miles.</p></section>\n`;
  b += (x.pastHtml || "") + faqHtml.replace(/^<section class="pg-faq">/, '<section class="pg-faq" data-rv>') + restCta + nearbyCitiesHtml.replace(/^<section>/, '<section class="cities" data-rv>') + (indexable ? howHtml.replace(/^<section class="pg-how" data-boiler>/, '<section class="pg-how" data-boiler data-rv>') : "");
  b += `<a class="cv-sticky" href="${cityHref}">Open the map</a>\n`;
  return b;
}

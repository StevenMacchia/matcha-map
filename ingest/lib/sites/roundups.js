// Newsletter and press roundups (data/roundups.json): weekly or monthly pieces that list many pop-ups in one body ("This week in Seattle
// pop-ups"). The feeds reader (feeds.js) keeps only items whose HEADLINE names a brand, so a roundup, whose headline names none, was dropped.
// This reader takes each item's whole body (RSS content, plus back issues from a Substack archive page), keeps the lines with a matcha word,
// finds the brand at the front of the line ("Nicho's Matcha Cafe at Hiroshi's, Sat 11/28") and hands the line, with the line before it for
// context, to the extractor with the issue's date as the reference day. A line with no brand, no future date or no US place is dropped:
// no event is invented. Pseudo-source `roundups:<brand-slug>`, confidence at most "likely" (a date and a place, rarely a street address);
// ingest promotes likely items; unsure ones wait in data/review/.
// The recall study (docs/DISCOVERY-RECALL.md) found local press and newsletters carried 22 of 44 pop-ups and caused the in-window misses
// (two Oct 31 pop-ups in an older Let It Simmer issue). robots.txt is read for every host; only public pages and feeds are fetched.
import fs from "node:fs";
import { parseFeed } from "../feed-xml.js";
import { htmlToLines, decode, metaContent } from "../html.js";
import { findDates, refDate, parseAddress } from "../extract.js";
import { explicitDate } from "../../adapters/website.js";
import { siteBudget, gate, finish, CAP, slugify, ldEvents, ldToRaw } from "./common.js";
import { usable, tagKinds } from "./textfind.js";
import { brandFromTitle } from "./feeds.js";
import { hasMatcha } from "../../adapters/mato.js";
import { debug, warn } from "../log.js";

export const name = "roundups";
export const host = "substack.com";

const MAX_AGE_DAYS = 120;
const GENERIC = /^(the|a|an|new|this|these|best|where|what|how|why|here|there|our|your|join|come|visit|see|plus|also|and|or|but|on|in|at|for|from|with|\d+)\b/i;
const FRONT = /^(?:[-•*▪●]\s*)?([A-Z][\p{L}0-9'’&.\- ]{2,44}?)\s*(?:\bat\b|@|—|–| - |:|,|\bpop[\s-]?up\b)/u;

// "Nicho's Matcha Cafe at Hiroshi's (Beacon Hill), Sat 11/28" -> "Nicho's Matcha Cafe"; null when the line gives no brand.
export function brandFromLine(line) {
  const t = String(line || "").replace(/\s+/g, " ").trim();
  const m = FRONT.exec(t);
  if (!m) return null;
  const b = m[1].trim().replace(/[.,]$/, "");
  const words = b.split(" ");
  if (!b || words.length > 6 || GENERIC.test(b) || /^(mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(b)) return null;
  return b;
}

// A roundup issue often arrives as one long paragraph of entries shaped "CATEGORY | NEIGHBORHOOD — Brand is popping up ... Sat 10/31,
// 11am-3pm at Venue ." Split on those headings; otherwise the lines are the entries.
const ENTRY = /(?<=[.!?])\s+(?=\*?[A-Z][A-Z0-9 &.,'\u2019*\/-]{2,48}\s\|\s[A-Z][A-Z0-9 .'\u2019&-]{2,34}\s\u2014\s)/u;
export function entries(lines) {
  const out = [];
  for (const l of lines) {
    const parts = l.length > 600 ? l.split(ENTRY) : [l];
    for (const p of parts) out.push(p.trim());
  }
  return out;
}

// "MATCHA & HOJICHA | FREMONT \u2014 Nicho's Matcha Cafe is popping up ..." -> "Nicho's Matcha Cafe"
export function brandFromEntry(entry) {
  const m = /\|\s[A-Z][A-Z0-9 .'\u2019&-]{2,34}\s\u2014\s(.+)$/su.exec(entry);
  if (!m) return null;
  const rest = m[1];
  // The verb after the name comes first ("Nicho’s Matcha Cafe is popping up"): a possessive would cut the name short.
  const v = /^(.{3,60}?)\s+(?:is|are|will be|serves?|hosts?|popping|pops|returns?|opens?|brings?|teams?|joins?|takes?|has|launche[sd]?)\b/u.exec(rest);
  if (v && !GENERIC.test(v[1]) && v[1].split(" ").length <= 6) return v[1].replace(/[.,]$/, "");
  return brandFromTitle(rest.slice(0, 160)) || brandFromLine(rest.slice(0, 160));
}

const WEEKLY = /\bevery (?:week|day|(?:mon|tues?|wednes|thurs?|fri|satur|sun)day)s?\b|\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\s*(?:-|\u2013|to|through)\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b(?:mon|tues?|wednes|thurs?|fri|satur|sun)days\b/i;

// ---- entries of a "things to do" letter (2026-12-24, find/press lane) ----------------------------------------------------------------
// The feed text used to arrive as one line per issue (feed-xml.js strips the tags), so only Let It Simmer's CATEGORY | PLACE entries were
// ever read. bodyLines keeps the markup's own lines: one per block, an inline link or bold run left inside its sentence, headings and bold
// leads marked. An entry is then read the way these letters print it: a day heading ("Saturday, December 5"), a title, a line with the day,
// time and address, a sentence. -> [{t, h: heading, lead: bold text the line starts with or null, links: [href]}]
export function bodyLines(html) {
  const links = [];
  const src = String(html || "")
    .replace(/<(script|style|noscript|svg|head|nav|footer|aside|figcaption|form|button)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<a\b[^>]*?\bhref\s*=\s*["']([^"']*)["'][^>]*>/gi, (_, u) => `\uE000${links.push(decode(u)) - 1}\uE001`)
    .replace(/<(?:strong|b)\b[^>]*>/gi, "\uE003").replace(/<\/(?:strong|b)>/gi, "\uE004").replace(/<h[1-6]\b[^>]*>/gi, "\n\uE002")
    .replace(/<\/?(?:p|div|li|ul|ol|br|h[1-6]|tr|td|section|article|header|main|blockquote|figure|hr|table)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ");
  const out = [];
  for (const l of decode(src).split(/\n+/)) {
    const own = [...l.matchAll(/\uE000(\d+)\uE001/g)].map((m) => links[+m[1]]).filter((u) => /^https?:/i.test(u));
    const marked = l.replace(/\uE000\d+\uE001/g, "").replace(/\uE004(\s*)\uE003/g, "$1");
    const t = marked.replace(/[\uE000-\uE004]/g, "").replace(/\s+([,.;:!?])/g, "$1").replace(/\s+/g, " ").trim();
    if (!t) continue;
    const lead = /^[\s\uE002\p{Extended_Pictographic}\uFE0F\u200D\u2022\u2661*-]*\uE003([^\uE004]{2,120})\uE004/u.exec(marked)?.[1].replace(/[\uE000-\uE004]/g, "").replace(/\s+/g, " ").trim() || null;
    out.push({ t, h: marked.includes("\uE002") || (!!lead && lead.length >= t.length - 4), lead, links: own });
  }
  return out;
}

const WD = "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?";
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*";
// A line that is only a day: "Saturday, December 5", "SATURDAY, 12/26:", "friday (11/27)", "Sunday 12/13", "Saturday".
const DAY_LINE = new RegExp(`^${WD}\\b[\\s,.(|\\u2013\\u2014-]*(?:(?:${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)(?:,?\\s*20\\d\\d)?)?[\\s):.!]*$|^${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*20\\d\\d)?[\\s:]*$`, "i");
const plain = (s) => String(s || "").replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D\u2661\u2665\u2192]/gu, " ").replace(/^[\s\u2022*\u00B7-]+/, "").replace(/\s+/g, " ").trim();
export const dayLine = (s) => { const t = plain(s); return t.length <= 40 && DAY_LINE.test(t) ? t.replace(/[()]/g, " ").replace(/[\s:.!]+$/, "").replace(/\s+/g, " ") : null; };

const STREET = /\b\d{1,5}\s+(?:[NSEW]\.?\s+)?[\p{L}\d.'\u2019-]+(?:\s+[\p{L}\d.'\u2019-]+){0,3}\s+(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|way|pl|place|pkwy|hwy|ct|sq|square|pike)\b/iu;
const TIME = /\b\d{1,2}(?::\d{2})?\s*(?:a|p)\.?m?\.?(?![a-z])|\bnoon\b/i;
const META = (t) => /^(?:\s*(?:\u{1F4C5}|\u{1F4CD}|\u{1F5D3}|\u23F0|\u{1F552}|\u{1F4B2}))/u.test(t) || /^(?:when|where|date|time|location|address|hours|details)\s*:/i.test(plain(t)) || (t.length <= 160 && (STREET.test(t) || TIME.test(t)) && !/[.!?]\s+[A-Z][a-z]+\s+[a-z]/.test(t));
// A line under an entry that belongs to it starts with the day, the time, the address or a pin; one that starts with a name is the next entry.
const FOLLOWS = (t) => META(t) && (/^\s*(?:\u{1F4C5}|\u{1F4CD}|\u{1F5D3}|\u23F0|\u{1F552}|\u{1F4B2})/u.test(t) || /^(?:when|where|date|time|location|address|hours|details)\s*:|^\d/i.test(plain(t)) || new RegExp(`^(?:${WD}|${MONTH})\\b`, "i").test(plain(t)));
const BUTTON = /^(?:more information|learn more|get tickets?|rsvp(?: here)?|read more|subscribe|share|tickets?|details|register)\b(?:.{0,12}$|\s*:)|^\u2192|^https?:|^photo\b|\bcredit:/i;

// Words that make a matcha line an event a visitor can walk up to, and the ones that make it something else.
const POPUPISH = /\bpop(?:s|ping)?[\s-]?ups?\b|\bpopups?\b|\btakeover\b|\bone[\s-]day(?:[\s-]only)?\b|\bmatcha[\s-](?:bar|cart|stand|truck|party|social|market|meetup)\b|\b(?:free|complimentary)\s+(?:[a-z]+\s+)?matcha\b|\bmarket\b|\bcollab|\bguest\b|\bmatcha (?:drinks |lattes )?(?:from|by)\b/i;
const NOT_AN_ENTRY = /\bpre-?order\b|\bgrand opening\b|\bnow open\b|\bhas opened\b|\bopened (?:in|its|their|a|on)\b|\bpermanent (?:home|location|shop)\b|\bphoto(?:graph)?s?:? (?:by|courtesy)\b|^credit\b|\bcredit:|\bvendors? wanted\b|\brecipe\b|\brecap\b|\blast (?:week|month|weekend)\b/i;
const SELF = /\bpop(?:s|ping)?[\s-]?ups?\b|\bpopups?\b|\btakeover\b|\bone[\s-]day\b|\bfor one day\b|\bcollab|\bmatcha[\s-](?:bar|cart|stand|truck)\b|\b(?:free|complimentary)\s+matcha\b/i;
const SERVES = /\b(?:pop[\s-]?up|popups?|cart|collab\w*)\b[^.!?]{0,60}\b(?:featuring|serving|serves|with|of)\b[^.!?]{0,60}\bmatcha\b/i;
// A pop-up's name is never one of these on its own ("Free Matcha", "a seasonal matcha pop-up").
const PLAIN_WORDS = new Set("a an the free complimentary seasonal iced hot ceremonial strawberry banana blueberry mango yuzu vanilla lavender coconut ube premium japanese uji organic first weekend weekly monthly holiday christmas winter spring summer fall autumn new year daily special limited one day only local pink your our their his her this that these every more best and or with of for from by at in on sip shop saturday sunday monday tuesday wednesday thursday friday morning mini signature hand whisked handcrafted specialty sparkling dirty fresh good coffee tea japan uji kyoto description about food drink drinks menu earl grey biscoff bread banana cranberry berry soft cookie cookies cream brown sugar lychee peach pumpkin spice cheesecake apple pistachio latte lattes photo credit ops brunch treats event events founder pop up popup community exclusive last final some great serious enjoy grab try get plus featuring custom hojicha black white all girls date night make join meet matcha".split(" "));
const generic = (b) => b.toLowerCase().replace(/[^\p{L}\d\s]/gu, " ").split(/\s+/).filter(Boolean).every((w) => PLAIN_WORDS.has(w));
const NAME = "[A-Z\\d][\\p{L}\\d'\\u2019.]*(?:\\s+(?:&\\s+|of\\s+|the\\s+|x\\s+)?[A-Z\\d][\\p{L}\\d'\\u2019.]*){0,4}";
const FROM = new RegExp(`\\b(?:matcha(?:\\s+[a-z]+){0,3}\\s+(?:from|by|courtesy of)|pop[\\s-]?up\\s+(?:from|by|with|featuring)|(?:drinks|lattes)\\s+(?:from|by))\\s+(${NAME})`, "u");
const NAMED = new RegExp(`(${NAME}\\s+(?:Matcha|MATCHA|Seicha)(?:\\s+(?:House|Bar|Cafe|Caf\\u00e9|Club|Co|Studio|Room|Cart))?)(?![\\p{L}])`, "u");
const LOWER = /\b(?:an?|the)\s+([a-z][a-z'\u2019]+) matcha pop[\s-]?up\b/;
const POPS = new RegExp(`(${NAME})\\s+(?:(?:is|are|will be)\\s+)?(?:popping up|pops up|pop up at)\\b`, "u");
const cleanName = (b) => {
  let n = b.replace(/\s+/g, " ").replace(/^(?:Join|Meet|Try|Sip|Free|Complimentary|The free|Founder of)\s+/i, "");
  n = n.replace(/(?<!\b(?:Bros|Co|Mr|Mrs|Dr|St|Vol))\.\s+\S.*$/, ""); // "Maza Matcha. Get": the next sentence is not the name
  if (!/\b(?:Matcha|Seicha)\b/i.test(n)) n = n.replace(/['\u2019]s\s+\S.*$/, ""); // "KEM's Asian": the possessive ends the name
  return n.replace(/\s+(?:Holiday|Weekend|Matcha)?\s*(?:Pop[\s-]?Ups?|Popups?|Takeover)\b.*$/i, (m) => (/\bMatcha\b/i.test(m) ? " Matcha" : "")).replace(/[\s.,:;]+$/, "").trim();
};
const NOT_NAME = new RegExp(`^(?:${WD}|${MONTH})\\b|^\\d+(?::\\d+)?\\s*(?:am|pm)?$|^(?:make|get|grab|stop|browse|enjoy|sip|photo|about)\\b`, "i");
const okName = (b) => (b && b.length >= 3 && b.length <= 50 && b.split(" ").length <= 6 && !generic(b) && !GENERIC.test(b) && !NOT_NAME.test(b) ? b : null);

// The brand of an entry: who the matcha is from, else a name with matcha in it, else the front of the title ("Montauk General at Noah LA").
export function brandOfEntry(title, line, venue = null) {
  const texts = [plain(title), plain(line)].filter(Boolean);
  for (const re of [POPS, FROM, NAMED]) for (const t of texts) { const m = re.exec(t); const b = m && okName(cleanName(m[1])); if (b) return b; }
  for (const t of texts) { const m = LOWER.exec(t); if (m && !PLAIN_WORDS.has(m[1])) return `${m[1][0].toUpperCase()}${m[1].slice(1)} Matcha`; }
  // Only an entry that is itself a pop-up, or says matcha is served as one, is credited to its title: a market that sells matcha among
  // twenty other things is not a matcha pop-up.
  if (!title || !(SELF.test(texts[0]) || (hasMatcha(texts[0]) && SELF.test(texts.join(" "))) || SERVES.test(texts.join(" ")))) return null;
  if (/^(?:(?:free|complimentary)\s+)?matcha\b/i.test(texts[0])) return venue ? okName(cleanName(venue)) : null;
  const front = /^(.{3,50}?)\s*(?:\s@|\bat\b|\s[xX]\s|\u00D7|\||\s[\u2014\u2013-]\s|:|,|\(|\bpop[\s-]?up\b|$)/iu.exec(texts[0])?.[1];
  return front && /^[A-Z\d]/.test(front) ? okName(cleanName(front)) : null;
}

// A long paragraph keeps its first sentence, the matcha sentences and the ones that print a day, a time or a street.
const trimLong = (t) => {
  if (t.length <= 700) return t;
  const parts = t.split(/(?<=[.!?])\s+(?=[A-Z@])/);
  return parts.filter((p, i) => i === 0 || hasMatcha(p) || STREET.test(p) || (TIME.test(p) && p.length < 200)).join(" ").slice(0, 900);
};
// "through January 18" prints when something ends, not a day to go.
const onlyEnds = (text, ref) => { const g = findDates(text, ref); return g.length > 0 && g.every((x) => /\b(?:through|thru|until|till|ends?|by|closes)\s*(?:on\s+)?(?:[a-z]+,?\s+)?$/i.test(text.slice(0, x.start))); };

// The entry around line i of an issue -> {title, text, brand, links} or null.
// What newsletters write that the date and place reader does not know: "10a\u20131p" is 10am\u20131pm, "@ Olio Vintage" is "at Olio Vintage", a
// curly apostrophe is a plain one, and an "@handle" beside a name is that person's or maker's, not the place.
const tidy = (t) => t.replace(/[\u2018\u2019]/g, "'")
  .replace(/\b(\d{1,2}(?::\d{2})?)\s?([ap])(?=\s*(?:[-\u2013\u2014|,]|$|\s))(?!\s+[a-z])/g, "$1$2m")
  .replace(/(\s)@\s+(?=[A-Z])/g, "$1at ")
  .replace(/\s*\((?:aka\s+)?@[\w.]+\s*\)/g, "").replace(/(?<!\bat)\s+@[\w.]*\w/g, "");

export function entryAt(lines, i, now = new Date()) {
  // "Glassell Park \u{1F4F2} Morihaus is popping up ...": a neighbourhood and an emoji before the sentence are not its title.
  const hood = /^([A-Z][\p{L}'\u2019. -]{2,28}?)\s*\p{Extended_Pictographic}\uFE0F?\s*(?=\S)/u.exec(lines[i].t);
  const L = hood && !hasMatcha(hood[1]) ? { ...lines[i], t: lines[i].t.slice(hood[0].length), lead: null, h: false } : lines[i], line = trimLong(L.t);
  const ref = refDate(now, "America/New_York");
  if (/\b(?:will be |is |are )closed\b|\bclosing\b/i.test(line) || NOT_AN_ENTRY.test(line)) return null;
  let title = null, from = i;
  const lead = L.lead && !dayLine(L.lead) && L.lead.length <= 90 ? L.lead : null;
  if (lead) title = lead;
  else if (L.h && !dayLine(L.t)) title = L.t;
  else if (!hood && !(line.length <= 160 && POPUPISH.test(line) && (explicitDate(line, ref) || TIME.test(line)))) {
    // (A short line with its own day or time, "Koya Matcha Popup @ AVA Ballston | 10a-1p", is whole: no line above or below is its.)
    // The title stands above the sentence, with at most the day, time and address lines between them.
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      if (dayLine(lines[k].t) || BUTTON.test(plain(lines[k].t))) break;
      if (lines[k].t.length <= 100 && !/[.!?]$/.test(lines[k].t) && !META(lines[k].t)) { title = lines[k].t; from = k; break; }
      if (!META(lines[k].t)) break;
    }
  }
  const parts = lines.slice(from, i).map((x) => x.t);
  parts.push(line);
  let last = i;
  const whole = !L.h && line.length <= 160 && explicitDate(line, ref) && (TIME.test(line) || STREET.test(line) || /\)$/.test(line));
  for (let k = i + 1; !whole && k < Math.min(lines.length, i + 4); k++) { if (lines[k].h || dayLine(lines[k].t) || BUTTON.test(plain(lines[k].t)) || !FOLLOWS(lines[k].t)) break; parts.push(lines[k].t); last = k; }
  let text = parts.map(plain).map(tidy).map((p) => (/[.!?:]$/.test(p) ? p : `${p}.`)).join(" ");
  if (!POPUPISH.test(text)) return null;
  let heading = false;
  if (!explicitDate(text, ref)) {
    // No day of its own: the day heading it stands under.
    for (let k = from - 1; k >= Math.max(0, from - 80); k--) {
      const d = dayLine(lines[k].t);
      if (d) { text = `${d}. ${text}`; heading = true; break; }
      if (lines[k].h && /\b(?:ongoing|all month|coming soon|next week|save the date|shops?|openings?)\b/i.test(lines[k].t)) return null;
    }
  }
  if (onlyEnds(text, ref) || (WEEKLY.test(text) && !explicitDate(text, ref))) return null;
  const pin = lines.slice(from, last + 1).map((x) => /^\s*\u{1F4CD}\s*([^,|\u2022]+)/u.exec(x.t)?.[1]).find(Boolean);
  const brand = brandOfEntry(title, line, pin);
  // A weekday inside a story ("a Friday-only pop-up") is not a day to go; one that heads the entry, or "this Saturday", is.
  const noRelative = !heading && !/\b(?:this (?:coming )?(?:sat|sun|mon|tue|wed|thu|fri|week)|tomorrow|tonight|today)/i.test(text);
  return brand ? { title: title ? plain(title) : null, text: text.slice(0, 1000), brand, noRelative, links: lines.slice(from, last + 1).flatMap((x) => x.links) } : null;
}

// One item's body -> raw items (one per matcha entry that names a brand).
export function bodyItems(body, item, source, now = new Date()) {
  const html = /<[a-z][\s\S]*>/i.test(body) ? body : `<p>${body}</p>`;
  const lines = bodyLines(html).flatMap((l) => { const p = entries([l.t]); return p.length > 1 ? p.map((t) => ({ t, h: false, lead: null, links: [] })) : [l]; });
  const out = [], seen = new Set();
  lines.forEach((L, i) => {
    const line = L.t;
    if (line.length < 12 || !hasMatcha(line)) return;
    // Events lane findings (2026-11-24): a closure range is not an event ("closed 11/25-11/29", "closed on Thanksgiving 11/26"); the issue's
    // own title or subtitle is not a brand ("Melon matcha, butternut kale ..."); a weekly residency line with no dated day is a shop, not an item.
    if (/\b(?:will be |is |are )?closed\b|\bclosing\b/i.test(line)) return;
    if (item.title && (line.startsWith(item.title.slice(0, 40)) || item.title.startsWith(line.slice(0, 40)))) return;
    const eb = line.length <= 600 ? brandFromEntry(line) : null;
    let e;
    if (eb) {
      if (WEEKLY.test(line) && !/\b\d{1,2}\/\d{1,2}\b/.test(line)) return;
      e = { brand: eb, text: line.slice(0, 900), title: null, links: L.links };
    } else {
      e = entryAt(lines, i, now);
      // "Nicho's Matcha Cafe at Hiroshi's (Beacon Hill), Sat 11/28": a brand, a venue and a date on one line, no pop-up word needed.
      const front = !e && line.length <= 200 && /(?:\bat\b|@)/.test(line) && explicitDate(line, refDate(now, "America/New_York")) && !NOT_AN_ENTRY.test(line) && !onlyEnds(line, refDate(now, "America/New_York")) ? brandFromLine(line) : null;
      if (front && !generic(front)) e = { brand: front, text: line, title: null, links: L.links };
    }
    if (!e) return;
    // The title line and the sentence under it both say matcha: one item, the longer text.
    const k = `${slugify(e.brand)}|${e.title || line}`;
    const dup = out.find((o) => o._k === k || o.text.includes(e.text) || e.text.includes(o.text));
    if (dup) { if (e.text.length > dup.text.length) Object.assign(dup, { text: e.text, description: line.slice(0, 300), links: e.links }); return; }
    if (seen.has(k)) return;
    seen.add(k);
    const raw = {
      source_url: item.link || source.url, text: e.text, description: line.slice(0, 300), image_url: null, published_at: item.published, maxAheadDays: 60, tags: null,
      organizer: { name: e.brand, url: null }, hints: { title: null }, feed: { name: source.name, city: source.city, state: source.state },
    };
    if (e.noRelative) raw.noRelative = true;
    Object.defineProperty(raw, "_k", { value: k, enumerable: false });
    Object.defineProperty(raw, "links", { value: e.links, enumerable: false, writable: true });
    out.push(raw);
  });
  return out;
}

// Lines of an issue that report a place closing for good ("Kaya Cafe has permanently closed", "closed its doors after 6 years"). They are not
// events, so bodyItems drops them; the shop liveness step (ingest/shops-liveness.js) matches them against our storefronts by name.
const CLOSURE = /\b(?:permanently closed|closed permanently|has closed|have closed|closed (?:its|their|our) doors|closing (?:its|their) doors|closed for good|shut(?:ting)? down|has shuttered|shuttered|going out of business|final day of business)\b/i;
export function closureLines(body, item = {}, source = {}) {
  const out = [];
  for (const line of entries(htmlToLines(/<[a-z][\s\S]*>/i.test(body) ? body : `<p>${body}</p>`).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean))) {
    if (line.length < 20 || line.length > 400 || !CLOSURE.test(line)) continue;
    out.push({ line: line.slice(0, 300), source: source.name || null, ...(source.state ? { state: source.state } : {}), source_url: item.link || source.url || null, published: item.published || null });
  }
  return out;
}

export function loadRoundups(file = "data/roundups.json") {
  try { return JSON.parse(fs.readFileSync(file, "utf8")).sources || []; } catch { return []; }
}

// Substack-style archive page -> post URLs (newest first).
export function archiveLinks(html, base) {
  const urls = [...String(html).matchAll(/href="((?:https?:\/\/[^"\/]+)?\/p\/[a-z0-9-]+)"/gi)].map((m) => (m[1].startsWith("http") ? m[1] : new URL(m[1], base).href));
  return [...new Set(urls)];
}

// Same-host pages an index page links whose address or link text matches: a listing of events ("/events/eastwest-artistry-free-matcha") or a
// recurring column ("/8-atlanta-pop-ups-you-cant-miss-this-week/"). -> [url], in page order.
export function matchLinks(html, base, match = "matcha|hojicha") {
  const re = new RegExp(match, "i"), host = new URL(base).host, out = [];
  for (const m of String(html).matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(decode(m[1]), base); } catch { continue; }
    if (u.host !== host || u.href === base || !(re.test(u.pathname) || re.test(m[2].replace(/<[^>]+>/g, " ")))) continue;
    if (/[?&](?:format=ical|share=)/.test(u.search)) continue;
    out.push(`${u.origin}${u.pathname}`);
  }
  return [...new Set(out)];
}

// One event page of a listing -> raw items: its JSON-LD Event, else its title with the lines that print the day, the time and the address.
export function eventPage(html, url, source, now = new Date()) {
  const place = { city: source.city, state: source.state };
  const ld = ldEvents(html).filter((e) => hasMatcha(`${e.name || ""} ${e.description || ""}`)).map((e) => ldToRaw(e, url, { cityHint: place })).filter(Boolean);
  if (ld.length) return ld.map((r) => ({ ...r, feed: { name: source.name, ...place } }));
  const title = plain((metaContent(html, "og:title") || /<title[^>]*>([^<]*)/i.exec(html)?.[1] || "").split(/\s+[|\u2014\u2013]\s+/)[0]);
  const lines = bodyLines(html);
  const at = lines.findIndex((l) => title && l.t.toLowerCase().startsWith(title.toLowerCase().slice(0, 40)));
  if (at < 0) return [];
  const block = lines.slice(at, at + 24).map((l) => plain(l.t)).filter((t) => t.length < 700);
  if (!hasMatcha(block.join(" "))) return [];
  const ref = refDate(now, "America/New_York");
  const day = block.find((t) => t.length <= 160 && explicitDate(t, ref)), when = block.find((t) => t.length <= 160 && TIME.test(t) && explicitDate(t, ref)) || day;
  const addr = block.map((t) => (t.length <= 160 ? parseAddress(t) : null)).find((a) => a?.address);
  const brand = brandOfEntry(title, block.find((t) => t !== title && FROM.test(t)) || block.find((t) => t !== title && hasMatcha(t)) || "");
  if (!when || !brand) return [];
  const about = block.find((t) => t !== title && t !== when && t.length > 40) || "";
  return [{
    source_url: url, text: `${title}. ${when}. ${about}`.slice(0, 900), description: (about || title).slice(0, 300), image_url: null, published_at: null, noRelative: true, maxAheadDays: 120, tags: null,
    organizer: { name: brand, url: null }, hints: { title: null, ...(addr ? { address: addr.address, city: addr.city || source.city, state: addr.state || source.state } : {}) }, feed: { name: source.name, ...place },
  }];
}

// The next pages of a WordPress feed (?paged=2 ...): how a letter with no archive page gives its back issues.
export const pagedUrl = (feed, n) => { const u = new URL(feed); u.searchParams.set("paged", String(n)); return u.href; };
const ROUNDUP_TITLE = /\bpop[\s-]?ups?\b|\bthings to do\b|\bweekend\b|\bthis week\b|\bmarkets?\b|\bevents?\b/i;
const EXCERPT = 1500; // a feed body shorter than this is an excerpt
const LANES = 6;
// Sources of one platform share a lane, one after the other (Substack answers HTTP 429 to a burst across its subdomains).
const laneKey = (url) => { const h = new URL(url).host; return /(^|\.)substack\.com$/.test(h) ? "substack.com" : h.replace(/^www\./, ""); };

export async function discover(ctx) {
  const { fetcher, sources = [], now = new Date(), cap = CAP, roundups = loadRoundups(), gapMs = 1200 } = ctx;
  const raws = [], closures = [], per = [];
  const stats = { sources: 0, skippedHosts: [], items: 0, kept: 0, back: 0, read: 0, entries: 0, past: 0 };
  const spent = { used: 0, pages: 0, hitCap: false, stopped: null };

  // One source, with its own budget: an HTTP 429 or 403 from one outlet must not stop the others.
  async function readSource(s) {
    const b = siteBudget(fetcher, name, cap), row = { name: s.name, city: s.city, state: s.state, issues: 0, entries: 0, kept: 0 }, done = new Set();
    const hosts = new Map();
    const gateFor = async (url) => { const h = new URL(url).host; if (!hosts.has(h)) { const g = await gate(b, h); hosts.set(h, g); if (!g.ok) stats.skippedHosts.push(`${h}: ${g.reason}`); } return hosts.get(h).ok; };
    const get = async (url) => { try { return (await gateFor(url)) ? await b.get(url) : { ok: false }; } catch { return { ok: false }; } };
    const old = (published) => { const t = Date.parse(published || ""); return Number.isFinite(t) && now.getTime() - t > MAX_AGE_DAYS * 86400000; };
    const take = async (items) => {
      for (const raw of items) {
        stats.entries++; row.entries++;
        // An entry that links to the letter's own event page gets that page's street address.
        const page = !STREET.test(raw.text) && (raw.links || []).find((u) => { try { return (s.follow || []).includes(new URL(u).host.replace(/^www\./, "")); } catch { return false; } });
        const src = { id: `${name}:${slugify(raw.organizer.name)}`, brand: raw.organizer.name, home_city: s.city || "", home_state: s.state || "" };
        if (!usable(raw, src, now)) { stats.past++; continue; }
        if (page) {
          const p = await get(page);
          const a = p.ok && eventPage(p.text, page, s, now)[0];
          if (a?.hints?.address) raw.hints = { ...raw.hints, address: a.hints.address, city: a.hints.city, state: a.hints.state };
        }
        raw.hints = { ...raw.hints, title: null };
        raws.push(raw);
        stats.kept++; row.kept++;
      }
    };
    const issue = async (html, it) => {
      stats.items++; row.issues++;
      closures.push(...closureLines(html, it, s));
      await take(bodyItems(html, it, s, now));
    };
    const article = async (link) => {
      const p = await get(link);
      if (!p.ok) return;
      const title = decode((/<title[^>]*>([^<]*)/i.exec(p.text) || [])[1] || ""), published = (/"datePublished":\s*"([^"]+)"/.exec(p.text) || /property="article:published_time" content="([^"]+)"/.exec(p.text) || [])[1] || null;
      if (old(published)) return;
      await issue(p.text, { link, published, title });
      return true;
    };
    let reads = s.read ?? 4;
    const feed = async (url) => {
      const r = await get(url);
      if (!r.ok) return null;
      const items = parseFeed(r.text).items;
      let fresh = 0;
      for (const it of items) {
        if (old(it.published)) continue;
        if (done.has(it.link)) continue;
        done.add(it.link); fresh++;
        const html = `<p>${it.title}</p>${/<[a-z]/i.test(it.html) ? it.html : `<p>${it.html}</p>`}`;
        // A feed that carries only an excerpt: the article itself is read when its headline is a roundup or its excerpt says matcha.
        if (it.html.length < EXCERPT && it.link && reads > 0 && (hasMatcha(`${it.title} ${it.html}`) || ROUNDUP_TITLE.test(it.title))) { reads--; if (await article(it.link)) { stats.read++; continue; } }
        await issue(html, it);
      }
      return fresh;
    };

    let ok = false;
    if (s.url) ok = (await feed(s.url)) !== null;
    // The outlet's own search feed for "matcha" (WordPress ?s=matcha&feed=rss2), only where its robots.txt allows it.
    if (s.search) ok = (await feed(s.search)) !== null || ok;
    // Back issues past the feed's window: pages 2.. of a WordPress feed, or a Substack archive page.
    if (ok && s.paged) for (let n = 2, left = s.back || 8; n <= 6 && left > 0 && !b.st.stopped; n++) { const f = await feed(pagedUrl(s.url, n)); if (!f) break; left -= f; stats.back += f; }
    if (s.archive && !b.st.stopped) {
      const a = await get(s.archive);
      if (a.ok) for (const link of archiveLinks(a.text, s.archive).filter((l) => !done.has(l)).slice(0, s.back || 8)) { if (b.st.stopped || b.left() <= 0) break; done.add(link); if (await article(link)) stats.back++; }
    }
    // A listing page: the linked event pages (or columns) whose address or text matches.
    for (const index of s.index || []) {
      const r = await get(index);
      if (!r.ok) continue;
      ok = true;
      for (const link of matchLinks(r.text, index, s.match).filter((l) => !done.has(l)).slice(0, s.back || 8)) {
        if (b.st.stopped || b.left() <= 0) break;
        done.add(link);
        if (s.column) { if (await article(link)) stats.read++; continue; }
        const p = await get(link);
        if (!p.ok) continue;
        stats.items++; row.issues++; stats.read++;
        await take(eventPage(p.text, link, s, now));
      }
    }
    if (ok) stats.sources++;
    row.status = ok ? "read" : b.st.stopped ? `HTTP ${b.st.stopped}` : [...hosts.values()].find((g) => !g.ok)?.reason || "no feed";
    per.push(row);
    spent.used += b.st.used; spent.pages += b.st.pages; spent.hitCap ||= b.st.hitCap; spent.stopped = b.st.stopped || spent.stopped;
    return { status: b.st.stopped, network: b.st.used > 0 };
  }

  const lanes = new Map();
  for (const s of roundups) { const u = s.url || s.index?.[0]; if (!u) continue; const k = laneKey(u); if (!lanes.has(k)) lanes.set(k, []); lanes.get(k).push(s); }
  const queue = [...lanes.entries()].sort((a, b) => b[1].length - a[1].length);
  await Promise.all(Array.from({ length: LANES }, async () => {
    while (queue.length) {
      const [key, list] = queue.shift();
      for (const s of list) {
        let r;
        try { r = await readSource(s); } catch (e) { warn(`${name}: ${s.name}: ${e.message}`); per.push({ name: s.name, city: s.city, state: s.state, status: `error: ${e.message}`, issues: 0, entries: 0, kept: 0 }); continue; } // one bad page never stops the others
        if (key === "substack.com" && r.status === 429) { stats.skippedHosts.push("substack.com: HTTP 429, the rest of its letters wait for the next run"); break; }
        if (list.length > 1 && r.network) await new Promise((z) => setTimeout(z, gapMs));
      }
    }
  }));
  for (const r of per) debug(name, `${r.state} ${r.city} | ${r.name} | ${r.status} | ${r.issues} issues, ${r.entries} entries, ${r.kept} dated ahead`);
  saveClosures(closures, now);
  const out = finish(name, dropRepeats(raws), sources);
  tagKinds(out.items);
  for (const r of out.items) if (!r.source_hint.home_city) { r.source_hint.home_city = r.feed?.city || ""; r.source_hint.home_state = r.feed?.state || ""; }
  return { ...out, stats: { ...stats, per, fetches: spent.used, pages: spent.pages, hitCap: spent.hitCap, stopped: spent.stopped } };
}

// Two issues of one letter print the same entry word for word: the newest issue's copy is kept.
export function dropRepeats(raws) {
  const by = new Map();
  for (const r of raws) { const k = `${slugify(r.organizer.name)}|${r.feed?.name}|${r.text}`; const p = by.get(k); if (!p || String(r.published_at || "") > String(p.published_at || "")) by.set(k, r); }
  return [...by.values()];
}

// data/roundup-closures.json: the closure lines seen so far (newest 300), merged by line; written only by this reader.
export function saveClosures(found, now = new Date(), file = "data/roundup-closures.json") {
  if (!found.length || process.env.MATCHA_NO_WRITE) return;
  let prev = []; try { prev = JSON.parse(fs.readFileSync(file, "utf8")).closures || []; } catch { /* first run */ }
  const by = new Map(prev.map((c) => [c.line, c]));
  for (const c of found) if (!by.has(c.line)) by.set(c.line, { ...c, seen: now.toISOString().slice(0, 10) });
  const all = [...by.values()].sort((a, b) => String(b.published || b.seen).localeCompare(String(a.published || a.seen))).slice(0, 300);
  fs.writeFileSync(file, JSON.stringify({ note: "Lines in press and newsletter roundups that report a place closing; read by ingest/shops-liveness.js.", closures: all }, null, 1) + "\n");
}

export default { name, host, discover };

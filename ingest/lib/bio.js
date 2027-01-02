// Pop-up dates a brand prints in its own Instagram biography ("NEXT POP UP: 12/26 @bslm.hq 12-8", "thurs. 12/31 @flighthousefitness 9-11AM").
// Every Graph read already returns the biography, so reading it costs no call. Found missing on 2026-12-29: about fifteen US pop-ups stood
// in bios that day and were in no post the extractor could date. Pure functions; no network.
//
// bioItems(acc, {now}) -> RawItem[] for the pipeline, one per dated line. Kept narrow on purpose:
//   - only an explicit month and day (never "Saturdays": a standing day is a series, docs/SERIES.md; never a range);
//   - only today to BIO_AHEAD_DAYS ahead: bios go stale, and "9/26" in December is last September;
//   - only a line that also names a place: an @handle that is not the account's own, a street, or a written name;
//   - never a line about closing, hours, a reopening, a preorder, a private or a sold-out day.
// The item is the brand's own words through the official API, so the publish gate treats it as a caption (media_type "PROFILE").
import { findDates, findTime, parseAddress, refDate } from "./extract.js";
import { tzFor } from "./tz.js";
import { isValidated } from "./validate.js";
import { homeFromText, usPlace } from "./hashtags.js";
import { findCity } from "./cities.js";

export const BIO_AHEAD_DAYS = 75;
export const BIO_MEDIA = "PROFILE";
const DAY = 864e5;
const MATCHA = /matcha|抹茶|hojicha/i;
const NOT_A_STOP = /\b(?:closed?|closing|closure|until|till|til|thru|through|re-?open(?:s|ing)?|(?:soft|grand) opening|hours|break|vacation|pre-?orders?|drops?|launch(?:es|ing)?|tickets?|est\.?|since|members[\s-]only|private|sold\s*out|tbd|tba|cancel+ed|ship(?:s|ping)?|giveaway|deadline)\b/i;
const GENERIC = /^(?:next|upcoming|up next|pop[\s-]?ups?|events?|dates?|schedule|matcha|see you|find us|catch us|location|coming soon|more|new|info|dm|link|book|bio|and|or|the|at|in|on|from|w)$/i;
const NOT_A_NAME = /\b(?:sign\s*up|rsvp|here|below|matcha|hojicha|social|class|workshop|order|menu|follow|email|inquir\w*|catering|bookings?|founded|birthday)\b/i;
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0F}\u{200D}\u{20E3}\u{1F3FB}-\u{1F3FF}]/gu;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LEAD = /\b(?:next|up next|upcoming|catch us|find us|see you|event|pop[\s-]?ups?)\b/i;

// The spellings bios use that the extractor leaves alone: "9:30a-1:30p", "12-8p", and a dotted date where only a date can stand ("Next : 1.3 @x").
export function normalizeBio(line) {
  let t = String(line || "").normalize("NFKC");
  t = t.replace(/(\d)\s?([ap])(?=\s*(?:[-–—|,)]|to\b|$|\s))/gi, (_, d, m) => `${d}${m.toLowerCase()}m`);
  t = t.replace(/(?<![\d.$/:])(1[0-2]|0?[1-9])\.(3[01]|[12]\d|0?[1-9])(?![\d.%])(?=\s*(?:[-–:|]\s*)?@)/g, "$1/$2");
  // "1/3" and "1/8" are a recipe's fractions to the extractor; in a bio beside a time, a weekday, a place or "next" they are days.
  if (LEAD.test(t) || findTime(t) || /^\W*\d{1,2}\/\d{1,2}\s*[•|:–—-]\s*[A-Za-z]/.test(t) || /@|\b(?:mon|tue|wed|thu|fri|sat|sun)/i.test(t)) t = t.replace(/(?<![\d/$.])(1[0-2]|0?[1-9])\/(3[01]|[12]\d|0?[1-9])(?![\d/%]|\s*(?:cups?|oz|off|price|lbs?|tsp|tbsp|g\b))/gi, (_, m, d) => `${MONTHS[m - 1]} ${+d}`);
  if (LEAD.test(t)) t = t.replace(/((?:next|upcoming|pop[\s-]?ups?|event)[^\d]{0,14})(1[0-2]|0?[1-9])\.(3[01]|[12]\d|0?[1-9])(?![\d.%])/gi, "$1$2/$3");
  // "Jan 10, 16, 17, 23 @pizzakaijusd": every later number is a day of the same month (rising, and never the start of hours or a street).
  t = t.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})((?:\s*(?:,|&)\s*\d{1,2}(?![\d:/]))+)(?=\s*(?:[@|)•·📍]|$))/gu, (all, mon, first, rest) => {
    const days = [first, ...rest.match(/\d{1,2}/g)].map(Number);
    return days.every((d, i) => d >= 1 && d <= 31 && (!i || d > days[i - 1])) ? days.map((d) => `${mon} ${d}`).join(", ") : all;
  });
  return t.replace(/\s+/g, " ").trim();
}

// A city the map's own list does not hold ("Annapolis, MD"), and the names bios use for a metro.
const METRO = [[/\bDFW\b/, "Dallas", "TX"], [/\bPNW\b/, "Seattle", "WA"], [/\bCLT\b/, "Charlotte", "NC"], [/\bRDU\b/, "Raleigh", "NC"], [/\bDMV\b/i, "Washington", "DC"], [/\bindy\b/i, "Indianapolis", "IN"], [/\bO['’]?ahu\b/i, "Honolulu", "HI"]];
function cityIn(text) {
  const p = usPlace(text);
  if (p?.city && p.state && p.from !== "host") return { city: p.city.replace(/^(?:serving|based in|based|in|from)\s+/i, ""), state: p.state };
  const m = METRO.find(([re]) => re.test(String(text || "")));
  return m ? { city: m[1], state: m[2] } : null;
}
// "dallas, texas", "📍 san antonio", "matcha pop-up in boston": a city in small letters. With its state, any city; alone, only after a pin or "in",
// and only a big city whose name is no other place's (findCity answers null for a name two states share).
const STATE_OF = new Map("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming".split("|").map((x) => [x.slice(3).toLowerCase(), x.slice(0, 2)]));
const BIG = 200000;
export function looseCity(text) {
  for (const line of String(text || "").normalize("NFKC").split(/\n/)) {
    for (const m of line.matchAll(/([A-Za-z][A-Za-z.' ]{2,30}?)(?=,\s*([A-Za-z]+(?: [A-Za-z]+)?))/g)) {
      const words = m[2].toLowerCase().split(" "), st = STATE_OF.get(words.join(" ")) || STATE_OF.get(words[0]);
      if (!st) continue;
      const w = m[1].trim().split(/\s+/);
      for (let i = Math.max(0, w.length - 3); i < w.length; i++) { const c = findCity(w.slice(i).join(" "), st); if (c) return { city: c.name, state: c.state }; }
    }
    const one = /(?:📍|\bin\b|\bbased in\b)\s*([a-z][a-z.' ]{2,24}?)\s*(?:$|[|•·(/&]|\s-\s)/iu.exec(line);
    const c = one && findCity(one[1].trim());
    if (c && c.pop >= BIG) return { city: c.name, state: c.state };
  }
  return null;
}
const iso = (d) => `${d.y}-${String(d.mo).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
const isStreet = (t) => !!parseAddress(t)?.address;

// The place a dated line names, once its date and time are taken out: "@handle", or a written name. null when it names none.
export function bioPlace(text, own = []) {
  const mine = new Set(own.filter(Boolean).map((h) => String(h).toLowerCase()));
  for (const m of text.matchAll(/(?<![\w.])@\s?([A-Za-z0-9._]{3,30})/g)) {
    const h = m[1].replace(/\.+$/, "");
    if (text[m.index + 1] === " " && !/[._\d]/.test(h)) continue; // "@ kitty corner cafe" is a written name
    if (!mine.has(h.toLowerCase())) return { venue: "@" + h, handle: h.toLowerCase() };
  }
  let t = text.replace(EMOJI, " ")
    .replace(/\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b\.?/gi, " ")
    .replace(/\b\d{1,2}(?::\d\d)?\s*(?:am|pm)?\s*(?:-|–|—|to)\s*\d{1,2}(?::\d\d)?\s*(?:am|pm)?\b/gi, " ")
    .replace(/\b\d{1,2}(?::\d\d)?\s*(?:am|pm)\b/gi, " ")
    .replace(/\b(?:up\s+next|next|upcoming|catch us|find us|see you|events?|pop[\s-]?ups?|location|when|where)\b\s*(?:at\b|:)?/gi, " ")
    .replace(/[^\p{Script=Latin}\p{N}\s'’&.,:@#/-]+/gu, " ").replace(/(?:\s[.:,°*・-]+)+(?=\s|$)/g, " ").replace(/^\P{L}+(?=\p{L})|(?<=\s)[^\p{L}\p{N}&](?=\s)/gu, " ").replace(/\s+/g, " ").replace(/^(?:\s|[-–—:,.@&+]|at\b|in\b|on\b)+|(?:\s|[-–—:,.@&+])+$/gi, "").trim();
  if (t.length < 4 || t.length > 60 || !/[A-Za-z]{3}/.test(t) || GENERIC.test(t) || t.split(" ").every((w) => GENERIC.test(w)) || NOT_A_NAME.test(t)) return null;
  return { venue: t };
}

// The state of a town a bio pins with no state: the brand's own, unless the name is a bigger city just over the line. HerCafe is in Overland Park,
// KS, and its "📍Kansas City" stop is in Missouri (2026-12-31).
const OVER_LINE_KM = 60;
function townState(town, home) {
  const c = findCity(town), h = findCity(home.city, home.state);
  if (!c || !h || c.state === home.state) return home.state;
  const km = Math.hypot((c.lat - h.lat) * 111, (c.lng - h.lng) * 111 * Math.cos((h.lat * Math.PI) / 180));
  return km <= OVER_LINE_KM ? c.state : home.state;
}

// cityOf(handle) -> {city, state} | null: where the venue's own account is, when the watch list or the hosts know it.
export function bioItems(acc, { now = new Date(), cityOf = () => null, brand = null } = {}) {
  const bio = String(acc?.bio || "");
  if (!bio || !MATCHA.test([acc.handle, acc.name, bio].join(" "))) return [];
  // Where the brand is: the watch list's place for it, else the city its bio or name prints. A date with no city at all is not usable.
  const home = acc.city && acc.state ? { city: acc.city, state: acc.state } : homeFromText(bio) || homeFromText(acc.name) || cityIn(bio) || cityIn(acc.name) || cityIn(String(acc.handle || "").replace(/[._]+/g, " ")) || looseCity(bio);
  const tz = tzFor({ state: home?.state, city: home?.city }) || "America/New_York";
  const today = refDate(now, tz), t0 = Date.parse(iso(today));
  const raws = bio.split(/\n/).filter((l) => normalizeBio(l)), lines = raws.map(normalizeBio);
  const explicit = (t) => findDates(t, today).filter((g) => !["rel", "weekday", "weekend"].includes(g.kind));
  const out = [];
  lines.forEach((line, i) => {
    const dates = explicit(line);
    // "@fishcake 11-3pm (Jan 2, Jan 5)": dates with nothing between them share the line's one place and hours.
    const shared = dates.length > 1 && dates.every((g, k) => !k || /^[\s,&+/]*(?:and)?[\s,&+/]*$/i.test(line.slice(dates[k - 1].end, g.start)));
    dates.forEach((g, k) => {
      if (g.dates.length !== 1 || g.dates[0].range) return;
      const day = iso(g.dates[0]), ahead = (Date.parse(day) - t0) / DAY;
      if (ahead < 0 || ahead > BIO_AHEAD_DAYS) return;
      // One date: the whole line. Several: from this one to the next.
      let seg = dates.length === 1 ? line : shared ? line.slice(0, dates[0].start) + line.slice(g.start, g.end) + line.slice(dates[dates.length - 1].end) : line.slice(g.start, dates[k + 1]?.start ?? line.length);
      if (NOT_A_STOP.test(seg)) return;
      // The hours and the street often stand on the next lines ("Yoga House Jan. 09" / "8:30am-2pm" / "6421 N 10th St").
      if (k === dates.length - 1) for (let j = i + 1; j < lines.length && j <= i + 2; j++) {
        const n = lines[j];
        if (explicit(n).length || NOT_A_STOP.test(n)) break;
        if ((!findTime(seg) && findTime(n) && n.length <= 24) || (!isStreet(seg) && isStreet(n))) seg += ` ${n}`; else break;
      }
      const said = seg.replace(line.slice(g.start, g.end), " ").replace(/\(\s*\)/g, " ");
      const street = parseAddress(said);
      const place = bioPlace(street?.address ? said.slice(0, Math.max(0, said.indexOf(street.address))) : said, [acc.handle]);
      if (!place && !street?.address) return;
      // "NEXT: JAN 1st @charm.city.links" / "📍Catonsville 11am-2pm": the pinned line under the date names the town.
      const town = home && k === dates.length - 1 && raws[i + 1] && !explicit(lines[i + 1]).length ? /^\s*📍\s*([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s*(?:$|[|,]?\s*\d)/u.exec(raws[i + 1])?.[1] : null;
      const at = (place?.handle && cityOf(place.handle)) || (town ? { city: town, state: townState(town, home) } : home);
      if (!at?.city || !at.state) return;
      const name = brand || acc.name || acc.handle, where = place ? place.venue.replace(/^@/, "") : street.address;
      out.push({
        source_url: `https://www.instagram.com/${acc.handle}/`, text: seg.slice(0, 300), handle: acc.handle, media_type: BIO_MEDIA, via: "graph",
        published_at: new Date(now).toISOString(),
        hints: { ...(place ? { venue: place.venue } : {}), city: at.city, state: at.state, title: `${name}${MATCHA.test(name) ? "" : " matcha"} pop-up at ${where}` },
        bio_day: day,
      });
    });
  });
  return out;
}

export const isBioEvent = (e) => /^https?:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._]+\/?$/i.test(String(e?.source_url || ""));
const slot = (e) => `${String(e.handle || e.source_id || "").toLowerCase()}|${String(e.start).slice(0, 10)}`;
// A bio names a day in a few words; a post about the same day says more. So a bio row never stands beside another row of its account on that
// day: `rows` without the bio rows a fuller reading covers.
export function dropCoveredBios(rows, others = rows) {
  const full = new Set(others.filter((e) => !isBioEvent(e) && isValidated(e)).map(slot));
  return rows.filter((e) => !isBioEvent(e) || !full.has(slot(e)));
}

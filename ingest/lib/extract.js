// Rule extractor: RawItem -> event candidates. No network. Pure functions.
import { STATES, tzFor, zonedIso, parts } from "./tz.js";
import { normCountry, sourceTz } from "./country.js";

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MON = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const monthNum = (s) => MONTHS[s.slice(0, 4).toLowerCase() === "sept" ? "sept" : s.slice(0, 3).toLowerCase()];
const NOT_TIME = "(?!\\s*(?::\\d|am\\b|pm\\b|a\\.m|p\\.m))";
const SEP = "(-|\\u2013|\\u2014|to|through|thru|&|and|\\+)";

const RE_MD = new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b${NOT_TIME}(?:\\s*${SEP}\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b${NOT_TIME})?(?:,?\\s*(20\\d\\d)\\b)?`, "gi");
const RE_DM = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(-|\\u2013|\\u2014|to|&|and)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s+(?:of\\s+)?${MON}\\b\\.?(?:,?\\s*(20\\d\\d)\\b)?`, "gi");
const RE_NUM = /(?<![\d/$.:])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?:\s*[-–]\s*(\d{1,2}))?(?![\d/])/g;
const RE_REL = /\b(today|tonight|tomorrow|this weekend|next weekend|(?:this|next|on)?\s*(?:sun|mon|tues|wednes|thurs|fri|satur)day(?!s)|(?:this|next)\s+(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)(?![a-z]))\b/gi;
// "this Sat", "next Fri" (2026-12-04): the short weekday after this or next, read like the full name.
const SHORT_DAY = { sun: "sunday", mon: "monday", tue: "tuesday", tues: "tuesday", wed: "wednesday", thu: "thursday", thur: "thursday", thurs: "thursday", fri: "friday", sat: "saturday" };
// A dotted month and day ("Sat 12.6", "on 12.6", "Saturday, 12.06"), only right after a weekday or "on": a bare 12.6 is a price or a size.
const RE_DOT = /(?<=\b(?:(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)(?:day|urday|nesday|sday)?\.?,?|on)\s{1,2})(\d{1,2})\.(\d{1,2})(?![\d.%]|\s*(?:%|oz|ml|lbs?|k\b|stars?))/gi;
// Holidays and sale days that carry a weekday's name: not a relative date.
const NAMED_DAY = /\b(?:black\s+friday|good\s+friday|cyber\s+monday|giving\s+tuesday|fat\s+tuesday|small\s+business\s+saturday)\b/gi;
// A weekday range ("Tuesday to Friday", "Wed-Sat", "Mon thru Fri") and a weekday right after "hours": a schedule. ("open Saturday" alone
// stays a date: a pop-up says that too.)
const WD_NAME = "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?\\.?";
const WEEKDAY_RANGE = new RegExp(`\\b${WD_NAME}\\s*(?:-|\\u2013|\\u2014|to|through|thru)\\s*${WD_NAME}(?![a-z])`, "gi");
const OPEN_HOURS = new RegExp(`\\bhours?\\s*[:\\-]?\\s*${WD_NAME}(?![a-z])`, "gi");
// A range that prints the month on both ends ("Dec 19 - Dec 21", "Fri Dec 19 through Sun Dec 21", "Nov 30 - Dec 2"): one span, read
// like "Dec 19-21" (triangle follow-ups, 2026-12-05: it was two unrelated dates, Dec 19 and Dec 21, with Dec 20 lost).
const RANGE_SEP = "(-|\\u2013|\\u2014|to|through|thru|until|till)";
const RE_MDMD = new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b${NOT_TIME}(?:,?\\s*(20\\d\\d)\\b)?\\s*${RANGE_SEP}\\s*(?:${WD_NAME},?\\s*)?${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b${NOT_TIME}(?:,?\\s*(20\\d\\d)\\b)?`, "gi");
// Words that say a range's hours hold on each of its days ("Dec 19-21, 10am-4pm daily"): its days are each a pop-up day, not a held span.
const DAILY = /\b(?:daily|each day|every day|both days|all (?:two|three|four|five|six|seven|[2-7]) days|everyday(?=\s*(?:$|[^\sa-z]|(?:at|from|in|until|till|through|thru|this)\b)))(?![a-z])/i;
// A numeric "m/d" that is a recipe measure or a rating, not a date (accuracy-audit, 2026-12-01: Caribe & Co's and More Than Matcha's
// recipe reels became Jan 2, Jan 4, Jan 8 and Mar 4 from 1/2, 1/4, 1/8 and 3/4; "nexo cafe perfect matcha 4/5" became April 5).
const FRACTIONS = new Set(["1/2", "1/3", "2/3", "1/4", "3/4", "1/8", "3/8", "5/8", "7/8"]);
const UNIT_AFTER = /^\s*(?:cups?|c\.?(?![a-z])|tsp|tbsp|teaspoons?|tablespoons?|oz|ounces?|fl\.?\s*oz|ml|l(?![a-z])|liters?|shots?|scoops?|pumps?|lbs?|pounds?|g(?![a-z])|grams?|kg|inch(?:es)?|in\.(?![a-z])|stars?|out of|rating|⭐|★)/i;
const RATING_BEFORE = /\b(?:rate[sd]?|rating|ratings|score[sd]?|scored|perfect|overall|verdict|review|taste|tastes|flavou?r|sweetness|texture|honestly|solid|easily|would give|i give|gave it)\b[^.!?\n\d]{0,24}$/i;
const DATE_CONTEXT_BEFORE = new RegExp(`(?:\\b${WD_NAME}|\\bon|\\bdate|\\bdates|\\bthrough|\\buntil|\\bthru|\\bfrom|\\bopen)[\\s,:]*$`, "i");
// What a date is followed by and a fraction is not: a weekday ("01/02 Sat 10:00am"), a time, "@" or "at".
const DATE_CONTEXT_AFTER = new RegExp(`^\\s*(?:@|at\\s|[,(|]?\\s*${WD_NAME}(?![a-z-])|[,|]?\\s*\\d{1,2}(?::\\d\\d|\\s*(?:am|pm)))`, "i");
export function notNumericDate(text, m) {
  const md = `${+m[1]}/${+m[2]}`;
  const after = text.slice(m.index + m[0].length, m.index + m[0].length + 14);
  const before = text.slice(Math.max(0, m.index - 40), m.index);
  if (UNIT_AFTER.test(after)) return true;
  // A zero-padded month or day ("01/02", "1/08") is a calendar's: nobody pads a fraction or a rating (Kettl's class page, 2026-12-24).
  if (/^0?\d{1,2}\/0\d|^0\d\//.test(m[0])) return false;
  if (!m[3] && (+m[2] === 5 || +m[2] === 10) && +m[1] <= +m[2] && (RATING_BEFORE.test(before) || /^\s*(?:\/|stars?|⭐|★)/.test(after))) return true;
  if (!m[3] && !m[4] && FRACTIONS.has(md) && !DATE_CONTEXT_BEFORE.test(before) && !DATE_CONTEXT_AFTER.test(after)) return true;
  return false;
}
// A date with no year that lands more than this many days ahead of the post is last season's (a July date read in November rolled to next July).
export const DEFAULT_MAX_AHEAD_DAYS = 150;

// Recurring talk: "weekly", "every Saturday", "each week", "every other weekend"; "every single time" is not.
const RECURRING = /\bweekly\b|\b(?:every|each)\s+(?:other\s+|single\s+)?(?:sun|mon|tue|wed|thu|fri|sat|week|day|weekend|month|first|second|third|fourth|last|1st|2nd|3rd|4th)/i;

const pad = (n) => String(n).padStart(2, "0");
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const validMD = (m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31;

// Add days to a {y,mo,d} date.
function addDays({ y, mo, d }, n) {
  const t = new Date(Date.UTC(y, mo - 1, d + n));
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const dowOf = ({ y, mo, d }) => new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
const cmpDays = (a, b) => Math.round((Date.UTC(a.y, a.mo - 1, a.d) - Date.UTC(b.y, b.mo - 1, b.d)) / 86400000);
const cmp = (a, b) => a.y - b.y || a.mo - b.mo || a.d - b.d;

// Next occurrence of month/day on or after ref (never in the past).
function inferYear(m, d, ref) {
  let y = ref.y;
  if (cmp({ y, mo: m, d }, ref) < 0) y += 1;
  return y;
}

// An ISO date or timestamp: "2026-12-28", "2026-12-28T07:00:00-06:00" (a brand site's calendar JSON). The day and the time are read as
// printed: a local time carries its own offset. A UTC stamp ("...Z", "+00:00") prints another zone's day, so it is read only when the
// caller names the zone (opts.tz). Never part of a longer word, a path or a file name, and never a page's own publish or update stamp.
const RE_ISO = /(?<![\w/.-])(20\d\d)-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?(?:\s?(Z|[+-]\d\d:?\d\d)(?!\d))?)?(?![\w/-]|\.\w)/g;
const STAMP_BEFORE = /\b(?:published|updated|posted|created|modified|generated|uploaded)(?:[\s_-]?(?:at|on|time|date))?["'\s:]*$/i;
// Between a start stamp and its end stamp: "-", "to", or the calendar's own "end" key.
const ISO_END = /^\s*(?:-|\u2013|\u2014|\/|to|until)\s*$|\bend(?:s|Date|_date|_time|Time)?\b/i;

// ---- closed days ---------------------------------------------------------------------------------------------------------------------
// A date a text prints as closed or excepted is not a pop-up day (2026-12-24): "open every day until December 27th (except for 12/25)",
// "Dec 25 | CLOSED", "we will be closed on Christmas Eve & Christmas Day (Dec 24-25th)", "close the cafe, starting december 25th",
// "closing for good on Jan 5". markClosed sets closed: true on those mentions. "Closing at 3pm" and "closes early" are short hours, not a
// closed day; "closing party" and "close to" are not closures.
const CLOSE_WORD = "clos(?:ed|ing|es?|ure)(?!\\s+(?:to\\b|by\\b|out\\b|party|night|celebration|ceremony|reception|event|weekend|market|pop|early|at\\s+\\d|at\\s+noon|@))";
const EXCEPT_WORD = "(?:except(?:ing|ion)?|excluding|other than|not open|won['\\u2019]?t be open|will not be open|no pop[\\s-]?up|no market)";
const CLOSED_BEFORE = new RegExp(`(?:\\b(?:${CLOSE_WORD})|\\b${EXCEPT_WORD})\\b([^.!?;|\\n]{0,60})$`, "i");
// Words between the closing word and the date that say the date is something else: a reopening, a pop-up, a time, a standing weekday.
const CLOSED_BREAK = /\b(?:open(?:ing|s)?|re-?open\w*|back|return\w*|but|then|pop[\s-]?ups?|market|catch|find|see|join|come|visit|serving|last day|instead|(?:sun|mon|tues|wednes|thurs|fri|satur)days)\b|\d\s*(?:am|pm)\b|\d:\d\d|@/i;
const HOLIDAY = "(?:christmas|xmas|x-mas|new year['\\u2019]?s?|thanksgiving|boxing)(?:\\s+(?:day|eve))?";
const DAY_WORD = `(?:${WD_NAME}|${HOLIDAY}|on|for|the)`;
// After a comma only what leads to this same date may stand: "starting", "from", a weekday or holiday ("closed Friday, Dec 25").
const COMMA_OK = new RegExp(`^\\s*(?:(?:and|&|starting|beginning|effective|from|on|including|as of|${DAY_WORD})[\\s,(]*)*$`, "i");
const PLAIN_DAY_BEFORE_COMMA = new RegExp(`(?:${WD_NAME}|${HOLIDAY})\\s*$`, "i");
const LIST_SEP = "[|:()\\u00b7\\u2022\\u2013\\u2014-]";
const CLOSED_AFTER = new RegExp(`^(?:\\s*${LIST_SEP}?\\s*(?:${WD_NAME}(?![a-z])|${HOLIDAY})?\\s*${LIST_SEP}*\\s*(?:(?:we(?:['\\u2019]re| are| will be|['\\u2019]ll be)|is|are|will be)\\s+)?)(${CLOSE_WORD})\\b(?!\\s+(?:on\\s+)?(?:${HOLIDAY}|${WD_NAME}(?![a-z]))(?!,?\\s*(?:\\d|${MON})))`, "i");
const OPEN_BEFORE = /\b(?:open|closed)\s*:?\s*$/i;
const DAY_STATUS = new RegExp(`^\\s*${LIST_SEP}*\\s*(?:(?:${WD_NAME}|${HOLIDAY})\\s*${LIST_SEP}*\\s*)?(?:open|clos|\\d{1,2}(?::\\d\\d)?\\s*(?:am|pm|-|\\u2013))`, "i");
const CLOSED_JOIN = new RegExp(`^[\\s)]*(?:-|\\u2013|\\u2014|to\\b|through\\b|thru\\b|,|&|\\+|and\\b|or\\b|,\\s*and\\b)\\s*(?:${DAY_WORD}[\\s,(]*)*$`, "i");
function markClosed(text, found) {
  const spent = new Set(); // the closing words a date before them owns ("Dec 25 | CLOSED Dec 26 | OPEN": 26 is open)
  const wordAt = (m) => m.index + m[0].search(/clos|except|exclud|other than|not |won|no /i);
  found.forEach((g, i) => {
    const next = found[i + 1], hi = next ? next.start : text.length;
    const a = CLOSED_AFTER.exec(text.slice(g.end, hi + 24)); // past the next date, so a weekday before it is seen as its own
    if (!a || g.end + a[0].length > hi) return;
    const word = g.end + a.index + a[0].length - a[1].length;
    // "Pop-up Dec 24 Closed Dec 25": with nothing but a space before it, and only a space between it and the next date, the word is the
    // next date's, unless that date has a status of its own (a list of days, each with its state).
    const bare = !/[|:()\u00b7\u2022\u2013\u2014-]|\b(?:is|are|be|re)\b/i.test(a[0].slice(0, a[0].length - a[1].length));
    // "Open 12/17 - 12/24 Closed 12/25 Open 12/26": here each state stands before its days.
    let k = i;
    while (k > 0 && CLOSED_JOIN.test(text.slice(found[k - 1].end, found[k].start))) k--;
    const lead = text.slice(k ? found[k - 1].end : Math.max(0, found[k].start - 12), found[k].start), lw = OPEN_BEFORE.exec(lead);
    const leads = !!lw && !spent.has(found[k].start - lead.length + lw.index);
    if (bare && next && /^\s*(?:on\s+)?$/i.test(text.slice(word + a[1].length, next.start)) && (leads || !DAY_STATUS.test(text.slice(next.end, next.end + 24)))) return;
    g.closed = true;
    spent.add(word);
  });
  found.forEach((g, i) => {
    if (g.closed) return;
    const lo = i ? found[i - 1].end : 0;
    const seg = text.slice(Math.max(lo, g.start - 90), g.start), off = g.start - seg.length;
    const m = CLOSED_BEFORE.exec(seg);
    if (m && !spent.has(off + wordAt(m))) {
      const gap = m[1], c = gap.lastIndexOf(",");
      const commaOk = c < 0 || (COMMA_OK.test(gap.slice(c + 1)) && (/\S/.test(gap.slice(c + 1).replace(/\(/g, "")) || PLAIN_DAY_BEFORE_COMMA.test(gap.slice(0, c))));
      if (commaOk && !CLOSED_BREAK.test(gap)) { g.closed = true; return; }
    }
    // "closed Dec 25 & Jan 1": a date joined to a closed one, with no state or hours of its own.
    if (i && found[i - 1].closed && CLOSED_JOIN.test(text.slice(found[i - 1].end, g.start)) && !DAY_STATUS.test(text.slice(g.end, g.end + 24))) g.closed = true;
  });
  // "Dec 25 & Jan 1: closed": the date before, joined to one whose state follows it.
  for (let i = found.length - 2; i >= 0; i--) if (!found[i].closed && found[i + 1].closed && CLOSED_JOIN.test(text.slice(found[i].end, found[i + 1].start)) && CLOSED_AFTER.test(text.slice(found[i + 1].end))) found[i].closed = true;
  // A span that covers a closed day ("Dec 22-27, closed Dec 25") loses that day; a day named on its own elsewhere keeps its own state.
  const shut = new Set(found.filter((g) => g.closed).flatMap((g) => g.dates.map((d) => `${d.y}-${d.mo}-${d.d}`)));
  if (shut.size) for (const g of found) if (!g.closed && g.dates.length > 2) g.dates = g.dates.filter((d) => !shut.has(`${d.y}-${d.mo}-${d.d}`));
  return found;
}

// Find every date mention a pop-up could be on: closed and excepted days are left out (readDates keeps them, marked closed). Returns
// [{start,end,dates:[{y,mo,d}],kind}] in text order. An ISO timestamp also carries time: {start, end}.
export const findDates = (text, ref, opts = {}) => readDates(text, ref, opts).filter((g) => !g.closed && g.dates.length);

// Find every date mention. Returns [{start,end,dates:[{y,mo,d}],kind}] in text order. An ISO timestamp also carries time: {start, end}.
export function readDates(text, ref, opts = {}) {
  const found = [];
  const taken = [];
  const free = (s, e) => !taken.some(([a, b]) => s < b && e > a);
  const push = (m, dates, kind) => {
    taken.push([m.index, m.index + m[0].length]);
    found.push({ start: m.index, end: m.index + m[0].length, dates, kind });
  };
  // Range separators (- to through) fill every day; list separators (& and +) keep just the two.
  const isList = (sep) => /^(&|and|\+)$/i.test(sep || "");
  const make = (mo, d1, sep, d2, yr) => {
    if (!validMD(mo, d1)) return null;
    const y = yr ? +yr : inferYear(mo, d1, ref);
    const dates = [{ y, mo, d: d1, inferred: !yr }];
    if (d2 && validMD(mo, d2) && d2 > d1) {
      if (isList(sep) || d2 - d1 > 6) dates.push({ y, mo, d: d2, inferred: !yr });
      else for (let d = d1 + 1; d <= d2; d++) dates.push({ y, mo, d, inferred: !yr });
      // A range of three days or more ("Dec 1-6", "Dec 1 - 12") names a span, not each day a pop-up is there (docs/VALIDATION.md):
      // its days are marked so the publish gate holds them for a person. Two days ("Dec 5-6") and lists ("Dec 5 & 7") name each day.
      if (!isList(sep) && d2 - d1 >= 2) for (const x of dates) x.range = true;
    }
    return { dates };
  };
  // The same rule across two printed months: every day of a span up to a week, the two ends of a longer one, and three days or more
  // marked as a range. A span that runs backwards or past two months is not a range; its ends are left to the single-date readers.
  const span = (mo1, d1, y1, mo2, d2, y2) => {
    if (!validMD(mo1, d1) || !validMD(mo2, d2)) return null;
    const yr = y1 || y2;
    // With no year, the end decides it: a span still running on the post's day ("Nov 20 - Dec 27" posted Nov 29) is this year's.
    let a, b;
    if (y1) {
      a = { y: +y1, mo: mo1, d: d1 };
      b = { y: y2 ? +y2 : a.y, mo: mo2, d: d2 };
      if (!y2 && cmp(b, a) < 0) b = { ...b, y: a.y + 1 }; // Dec 30, 2026 - Jan 2
    } else {
      b = { y: y2 ? +y2 : inferYear(mo2, d2, ref), mo: mo2, d: d2 };
      a = { y: b.y, mo: mo1, d: d1 };
      if (cmp(a, b) > 0) a = { ...a, y: b.y - 1 }; // Dec 30 - Jan 2
    }
    const n = cmpDays(b, a);
    if (n < 1 || n > 62 || d1 > daysIn(a.y, mo1) || d2 > daysIn(b.y, mo2)) return null;
    const days = n > 6 ? [a, b] : Array.from({ length: n + 1 }, (_, i) => addDays(a, i));
    return { dates: days.map((x) => ({ ...x, inferred: !yr, ...(n >= 2 ? { range: true } : {}) })) };
  };

  for (const m of text.matchAll(RE_ISO)) {
    let at = { y: +m[1], mo: +m[2], d: +m[3] }, t = m[4] ? { h: +m[4], mi: +m[5] } : null;
    if (!validMD(at.mo, at.d) || at.d > daysIn(at.y, at.mo) || (t && (t.h > 23 || t.mi > 59))) continue;
    if (STAMP_BEFORE.test(text.slice(Math.max(0, m.index - 24), m.index))) continue;
    if (t && /^(?:Z|[+-]00:?00)$/.test(m[6] || "")) {
      if (!opts.tz) { taken.push([m.index, m.index + m[0].length]); continue; }
      const p = parts(opts.tz, Date.UTC(at.y, at.mo - 1, at.d, t.h, t.mi));
      at = { y: p.y, mo: p.mo, d: p.d }; t = { h: p.h, mi: p.mi };
    }
    const prev = found[found.length - 1];
    const gap = prev?.time ? text.slice(prev.end, m.index) : "";
    // The end stamp of the same event, on its day or past midnight: the first one's end, not a second event.
    if (t && prev?.time && !prev.time.end && gap.length <= 80 && ISO_END.test(gap) && [0, 1].includes(cmpDays(at, prev.dates[0]))) {
      prev.time.end = t; prev.end = m.index + m[0].length; taken.push([m.index, prev.end]);
      continue;
    }
    push(m, [{ ...at, inferred: false }], "num");
    if (t) found[found.length - 1].time = { start: t, end: null };
  }
  for (const m of text.matchAll(RE_MDMD)) {
    const r = span(monthNum(m[1]), +m[2], m[3], monthNum(m[5]), +m[6], m[7]);
    if (r && free(m.index, m.index + m[0].length)) push(m, r.dates, "md");
  }
  for (const m of text.matchAll(RE_MD)) {
    const r = make(monthNum(m[1]), +m[2], m[3], m[4] ? +m[4] : null, m[5]);
    if (r && free(m.index, m.index + m[0].length)) push(m, r.dates, "md");
  }
  for (const m of text.matchAll(RE_DM)) {
    if (!free(m.index, m.index + m[0].length)) continue;
    const r = make(monthNum(m[4]), +m[1], m[2], m[3] ? +m[3] : null, m[5]);
    if (r) push(m, r.dates, "dm");
  }
  for (const m of text.matchAll(RE_NUM)) {
    if (!free(m.index, m.index + m[0].length)) continue;
    const mo = +m[1], d = +m[2];
    if (!validMD(mo, d)) continue;
    if (notNumericDate(text, m)) continue;
    let yr = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
    const r = make(mo, d, "-", m[4] ? +m[4] : null, yr);
    if (r) push(m, r.dates, "num");
  }
  for (const m of text.matchAll(RE_DOT)) {
    if (!free(m.index, m.index + m[0].length)) continue;
    // a weekday as written on a flyer ("Sat", "Saturday") or "on", never "we sat 4.5 hours"
    if (!/(?:\b[A-Z][a-z]{2,}|\bon|\b[a-z]+day)\.?,?\s{1,2}$/.test(text.slice(Math.max(0, m.index - 12), m.index))) continue;
    if (/^\s*(?:hours?|hrs?|min(?:ute)?s?|miles?|mi\b|reviews?|ratings?|out of)/i.test(text.slice(m.index + m[0].length, m.index + m[0].length + 12))) continue;
    const r = make(+m[1], +m[2], null, null, null);
    if (r) push(m, r.dates, "num");
  }
  // Relative words only count when there is no explicit date elsewhere in the text.
  // Recurring talk ("every Saturday", "weekly") is not one dated event.
  if (!found.length && !RECURRING.test(text)) {
    const named = [...text.matchAll(NAMED_DAY)].map((n) => [n.index, n.index + n[0].length]);
    // Opening hours are a schedule, never a date (accuracy-audit, 2026-12-01): "open Tuesday to Friday 7am–4pm and weekends 9am–5pm"
    // put Jane's Matcha on Tue Dec 1 and Fri Dec 4, "Opened Wednesday-SAT 11-4.00pm!" put Bearly Awake on Wed Dec 2.
    const hours = [...text.matchAll(WEEKDAY_RANGE), ...text.matchAll(OPEN_HOURS)].map((n) => [n.index, n.index + n[0].length]);
    for (const m of text.matchAll(RE_REL)) {
      if (/every\s*$/i.test(text.slice(Math.max(0, m.index - 8), m.index))) continue;
      // "Black Friday weekend" names a sale, not the next Friday (2026-11-29: it put a Saikō pop-up on Dec 4 that nobody announced).
      if (named.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
      if (hours.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
      const w = m[1].trim().toLowerCase().replace(/\s+/g, " ").replace(/\b(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)$/, (x) => SHORT_DAY[x]);
      const dow = dowOf(ref);
      let date, kind = "rel";
      if (w === "today" || w === "tonight") date = ref;
      else if (w === "tomorrow") date = addDays(ref, 1);
      else if (w.endsWith("weekend")) {
        const toSat = dow === 0 ? 0 : (6 - dow + 7) % 7; // Sunday: the weekend is today
        date = addDays(ref, toSat + (w.startsWith("next") ? 7 : 0));
        kind = "weekend";
      } else {
        const target = WEEKDAYS.findIndex((x) => w.endsWith(x));
        const ahead = (target - dow + 7) % 7;
        date = addDays(ref, ahead + (w.startsWith("next") ? 7 : 0));
        kind = "weekday";
      }
      push(m, [date], kind);
    }
  }
  // A range whose hours are said to hold each day ("daily", "each day", "both days", "all three days", within the next 80 characters
  // or the 30 before it) names every day it covers: one pop-up per day, not a held span. Only a span of a week or less, whose days are
  // all listed; a longer one keeps its two ends marked, so it stays held rather than standing as two unrelated days.
  for (const g of found) {
    if (!g.dates.some((d) => d.range)) continue;
    if (g.dates.length - 1 !== cmpDays(g.dates[g.dates.length - 1], g.dates[0])) continue;
    if (DAILY.test(text.slice(Math.max(0, g.start - 30), g.end + 80))) for (const d of g.dates) delete d.range;
  }
  return markClosed(text, found.sort((a, b) => a.start - b.start));
}

// Hour/minute -> 24h with a meridiem ("am"/"pm"/null).
function to24(h, mi, mer) {
  let hh = h % 12;
  if (mer === "pm") hh += 12;
  return { h: hh, mi: mi || 0 };
}
const MER = "(am|pm|a\\.m\\.|p\\.m\\.)";
// What may stand between two dates that share one time: "&", "and", a comma, a weekday ("December 12 & Sunday, December 13").
const DATE_JOINER = /^[\s,&+]*(?:and\b)?[\s,&]*(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?)?\s*$/i;
// The calendar day after {y, mo, d}.
const nextDay = ({ y, mo, d }) => { const t = new Date(Date.UTC(y, mo - 1, d + 1)); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const mer = (s) => (s ? (s[0].toLowerCase() === "a" ? "am" : "pm") : null);

// Find a time (range or single) in a short segment. Returns {start,end,untilSoldOut} or null.
export function findTime(raw) {
  // "630am" is 6:30am, "1030pm" is 10:30pm (a compact time, 3 or 4 digits); without this "630am-Midnight" read only "12am" and the event started at local midnight.
  const text = raw.replace(/\bnoon\b/gi, "12pm").replace(/\bmidnight\b/gi, "12am")
    .replace(/(?<![\d/:.])(\d{1,2})(\d{2})\s*(am|pm|a\.m\.|p\.m\.)/gi, (m, h, mi, ap) => (+h >= 1 && +h <= 12 && +mi < 60 ? `${h}:${mi}${ap}` : m));
  const soldOut = /(until|till|til)\s+(we\s+)?(sold\s*out|sell\s*out)|while\s+supplies\s+last|sold\s*out/i.test(text);
  const range = new RegExp(`(?<![\\d/:])(\\d{1,2})(?::(\\d{2}))?\\s*${MER}?\\s*(?:-|\\u2013|\\u2014|to|until|till|til)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*${MER}`, "i").exec(text);
  if (range) {
    const [, h1, m1, mer1, h2, m2, mer2] = range;
    if (+h1 >= 1 && +h1 <= 12 && +h2 >= 1 && +h2 <= 12) {
      const endMer = mer(mer2);
      const e = to24(+h2, +m2, endMer);
      let s = to24(+h1, +m1, mer(mer1) || endMer);
      if (!mer1 && s.h * 60 + s.mi >= e.h * 60 + e.mi) s = to24(+h1, +m1, endMer === "pm" ? "am" : "pm"); // "11-3pm" -> 11am
      return { start: s, end: e, untilSoldOut: false };
    }
  }
  const from = new RegExp(`\\b(?:from|starts?(?:\\s+at)?|starting(?:\\s+at)?|at|doors(?:\\s+at)?|@)\\s+(\\d{1,2})(?::(\\d{2}))?\\s*${MER}?\\b(?!\\s+[A-Z][a-z])`, "i").exec(text);
  const single = new RegExp(`(?<![\\d/:])(\\d{1,2})(?::(\\d{2}))?\\s*${MER}`, "i").exec(text);
  const pick = single || from;
  if (pick && +pick[1] >= 1 && +pick[1] <= 12) {
    let m = mer(pick[3]);
    if (!m) m = +pick[1] === 12 ? "pm" : +pick[1] >= 7 ? "am" : "pm"; // "from 10" -> am, "at 3" -> pm
    return { start: to24(+pick[1], +pick[2], m), end: null, untilSoldOut: soldOut };
  }
  return null;
}

const SUFFIX = "(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pkwy|Parkway|Hwy|Highway|Ct|Court|Pl|Place|Sq|Square|Ter|Terrace|Expy|Expressway|Cir|Circle|Trl|Trail)";
// "25 4th St NE" (Minneapolis, Washington, Atlanta), "601 9th Ave S," (Nashville): the quadrant is part of the address; without it the geocoder picks another street.
const QUADRANT = "(?:\\s+(?:NE|NW|SE|SW|N\\.E\\.|N\\.W\\.|S\\.E\\.|S\\.W\\.)(?![A-Za-z])|\\s+[NSEW](?=\\s*(?:,|$)))?";
// "628 N Ave 64" (Highland Park, Los Angeles): an avenue named by its number; the number ends the street and is not a suite.
const NUMBERED = "(?:[NSEW]\\.?\\s+)?Ave(?:nue)?\\.?\\s+\\d{1,3}(?=\\s*(?:,|\\n|$))";
const RE_ADDR = new RegExp(`\\b(\\d{1,5})\\s+(${NUMBERED}|(?:[NSEW]\\.?\\s+)?(?:[A-Z0-9][A-Za-z0-9.'-]*\\s+){0,3}?${SUFFIX}\\b\\.?${QUADRANT})(?:,?\\s*((?:Suite|Ste|Unit|Apt|Bldg|Building|Floor|Fl)\\.?\\s*#?\\s*[A-Za-z0-9-]+|#\\s*[A-Za-z0-9-]+))?`);
const RE_TAIL = /^\s*,?\s*([A-Z][A-Za-z.'-]*(?:\s[A-Z][A-Za-z.'-]*){0,3}),?\s+([A-Z]{2})\b(?:\s+(\d{5}(?:-\d{4})?))?/;

// Parse a street address plus optional city, state, zip out of free text.
export function parseAddress(text) {
  const m = RE_ADDR.exec(text || "");
  if (!m) return null;
  const out = { address: `${m[1]} ${m[2].replace(/\.$/, "")}${m[3] ? " " + m[3] : ""}`.replace(/\s+/g, " "), city: null, state: null, zip: null };
  const t = RE_TAIL.exec(text.slice(m.index + m[0].length));
  if (t && STATES.includes(t[2])) { out.city = t[1]; out.state = t[2]; out.zip = t[3] || null; }
  return out;
}

// "Venue, City, ST" -> {venue, city, state}. Plain venue text stays venue.
export function splitPlace(s) {
  const parts_ = String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (parts_.length >= 3 && /^[A-Z]{2}$/.test(parts_.at(-1)) && STATES.includes(parts_.at(-1))) {
    return { venue: parts_.slice(0, -2).join(", "), city: parts_.at(-2), state: parts_.at(-1) };
  }
  if (parts_.length === 2 && /^[A-Z]{2}$/.test(parts_[1]) && STATES.includes(parts_[1])) return { venue: null, city: parts_[0], state: parts_[1] };
  return { venue: parts_[0] || null, city: null, state: null };
}

// A bare handle in a venue slot: Meta strips the "@" from the captions it returns, so "at @commonragshouse" is stored "at commonragshouse"
// and named no place (review triage, 2026-12-24: posts held as "no printed place" that print one). Read only right after "at", in lower
// case, and only with a handle's shape: a dot, an underscore or a leading number inside it ("shopkeiko_", "817vintagehype"), or a long
// word ending in a place word, with a two-letter state or city code allowed after it ("relicbakery", "truesoulboutiquewv"). An ordinary
// word ("the coffeehouse", "at farmersmarket") and a web address ("ensohtx.com") are not one.
const PLACE_END = "(?:house|market|shop|store|studios?|cafe|coffee|bakery|boutique|grocery|brewery|brewing|gallery|vintage|books|gardens?|kitchen|collective|mercantile|goods)";
const RE_BARE = new RegExp(`\\bat\\s+((?=[a-z0-9._]*[a-z]{3})(?:[a-z0-9]+(?:[._]+[a-z0-9]+)+_?|[a-z0-9]{3,}_|\\d{2,4}[a-z]{6,}|[a-z]{5,}${PLACE_END}(?:[a-z]{2})?))(?![\\w@/])`, "g");
const NOT_BARE_VENUE = /\.(?:com|net|org|us|io|edu|co|shop|store|site|app|me|info|biz|ly)$|^\d+(?:am|pm)|^(?:coffee|green|power|ware|farm|ranch|steak|court|field|green|store|play|club)house$|^(?:farmers?|super|hyper|street|night|holiday|christmas|winter|summer|spring|makers|craft|flea|vintage)market$|^(?:coffee|barber|flower|dessert|matcha|bubble)shop$|^(?:grocery|clothing|flagship|general|department|convenience)store$/;
function bareVenues(text, ownSet) {
  return [...text.matchAll(RE_BARE)].filter((m) => !NOT_BARE_VENUE.test(m[1]) && !ownSet.has(m[1])).map((m) => ({ venue: "@" + m[1], index: m.index, end: m.index + m[0].length, key: m[1] }));
}
const NOT_VENUE = new RegExp(`^(?:${MON}|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|The Matcha|Matcha)\\b`);
// Venue: the first "@mention" that is not the source's own handle, else "at Capitalized Words", else a bare handle after "at".
function findVenue(text, own) {
  const ownSet = new Set((own || []).filter(Boolean).map((h) => h.toLowerCase()));
  for (const m of text.matchAll(/(?<![\w.])@([A-Za-z0-9._]{2,30})/g)) {
    const h = m[1].replace(/\.+$/, "");
    if (!ownSet.has(h.toLowerCase())) return { venue: "@" + h, kind: "mention" };
  }
  const at = new RegExp(RE_AT.source).exec(text);
  if (at && !NOT_VENUE.test(at[1]) && !/^\d/.test(at[1])) return { venue: at[1].replace(/[.,]$/, ""), kind: "at" };
  const [bare] = bareVenues(text, ownSet);
  return bare ? { venue: bare.venue, kind: "mention" } : null;
}

// Every place a text names, with its position: @mentions that are not the source's own, "at Capitalized Words", street addresses.
// A month or weekday word ends the name: "at Village District Dec 5" is Village District. So does a sentence end: a word ending in "."
// is the name's last word unless it is an abbreviation or an initial ("St. James Market", "Dr. Tea", "M. Vincé"), so "at Admari.
// Consider ..." is Admari (quality audit, 2026-12-10: 30 venues like "Seasons. Every" and "Tea Loft. We").
const NAME_ABBR = "(?:St|Ste|Mt|Dr|Ft|Jr|Sr|Mr|Mrs|Ms|Co|Inc|Ltd|Bros|Ave|Blvd|Rd|No|[A-Z])";
const NAME_GOES_ON = `(?:(?<!\\.)|(?<=(?<![\\w.])${NAME_ABBR}\\.))`;
const RE_AT = new RegExp(`\\bat\\s+((?:[A-Z][\\w'&.-]*)(?:${NAME_GOES_ON}\\s+(?:&\\s+)?(?!${MON}\\b|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\\b)[A-Z][\\w'&.-]*){0,3})`, "g");

// A stored venue that ran on past a sentence end -> the name alone: "Admari. Consider" is "Admari", "Hotel Saint Augustine. An" is
// "Hotel Saint Augustine"; "St. Noir Cafe" and "M. Vincé Nail Spa" stay. It only shortens (the writer's tidy runs it on every row).
const RE_ABBR_END = new RegExp(`(?:^|[^\\w.])${NAME_ABBR}$`);
export function cutVenueFragment(v) {
  const s = String(v ?? "");
  for (const m of s.matchAll(/\.\s+/g)) {
    const head = s.slice(0, m.index);
    if (!RE_ABBR_END.test(head)) return head.trim();
  }
  return s;
}
function placesIn(text, own) {
  const ownSet = new Set((own || []).filter(Boolean).map((h) => h.toLowerCase()));
  const out = [];
  for (const m of text.matchAll(/(?<![\w.])@([A-Za-z0-9._]{2,30})/g)) {
    const h = m[1].replace(/\.+$/, "");
    if (!ownSet.has(h.toLowerCase())) out.push({ venue: "@" + h, index: m.index, end: m.index + m[0].length, key: h.toLowerCase() });
  }
  for (const m of text.matchAll(RE_AT)) {
    if (NOT_VENUE.test(m[1]) || /^\d/.test(m[1])) continue;
    const v = m[1].replace(/[.,]$/, "");
    out.push({ venue: v, index: m.index, end: m.index + m[0].length, key: v.toLowerCase().replace(/[^a-z0-9]+/g, "") });
  }
  if (!out.length) out.push(...bareVenues(text, ownSet)); // a written name or an @mention wins over a bare handle
  for (const m of text.matchAll(new RegExp(RE_ADDR.source, "g"))) out.push({ addr: parseAddress(text.slice(m.index)), index: m.index, end: m.index + m[0].length, key: m[0].toLowerCase().replace(/[^a-z0-9]+/g, "") });
  return out;
}

// A post with several stops ("an indoor session at Nail Serenity on Thursday December 3 ... followed by three dates at Maynard Crossing:
// Friday December 4, Saturday December 5, Sunday December 6"): each date takes the place nearest to it, before or after, up to the
// neighbouring dates; a date with none takes the previous date's (a list under one place). accuracy-audit, 2026-12-01: amatō, Shōgun,
// Celeste, Mellobun and Caribe gave every date the first stop.
function placeNear(text, places, g, prevEnd, nextStart) {
  const lo = Math.max(prevEnd, g.start - 80), hi = Math.min(nextStart, g.end + 140);
  let best = null, bestDist = Infinity;
  for (const p of places) {
    if (p.index >= g.end && p.end <= hi) { const d = p.index - g.end; if (d < bestDist) { best = p; bestDist = d; } }
    else if (p.end <= g.start && p.index >= lo) { const d = g.start - p.end; if (d < bestDist) { best = p; bestDist = d; } }
  }
  if (!best) return null;
  // The venue and the street of the side the nearest place sits on.
  const side = best.index >= g.end ? text.slice(g.end, hi) : text.slice(lo, g.start);
  const inSide = places.filter((p) => (best.index >= g.end ? p.index >= g.end && p.end <= hi : p.end <= g.start && p.index >= lo));
  const v = best.venue ? best : (best.index >= g.end ? inSide.find((p) => p.venue) : [...inSide].reverse().find((p) => p.venue));
  return { venue: v ? v.venue : "", addr: best.addr || parseAddress(side) };
}

// The time an Instagram post was made, from its shortcode (the media id's high bits are milliseconds since 2011-08-24): the upload time,
// hours before a scheduled post goes out, so it gives a year-less date its year (accuracy-audit, 2026-12-01: posts with no timestamp
// were read against the day of the run and rolled into 2027) but never places a relative day. null when the URL is not a post.
const SHORTCODE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function postTimeOf(url) {
  const m = /instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{8,12})(?:[/?#]|$)/.exec(String(url || ""));
  if (!m) return null;
  let n = 0n;
  for (const ch of m[1]) n = n * 64n + BigInt(SHORTCODE.indexOf(ch));
  const ms = Number(n >> 23n) + 1314220021721;
  return Number.isFinite(ms) && ms > Date.UTC(2012, 0, 1) && ms < Date.now() + 86400000 ? new Date(ms).toISOString() : null;
}

// A post about a sale, a giveaway or a drink leaving the menu, with no pop-up words, announces no event (accuracy-audit, 2026-12-01:
// "Take 25% off ... until 11:59 p.m. ET today", "Our biggest sale yet is here", "MATCHAFEST GA TICKETS GIVEAWAY!", "until the
// Lemon-Huckleberry Matcha Sour leaves the menu"). The pop-up words are write.js POPUP_INTENT's.
const NOT_AN_EVENT = /\b\d{1,2}\s?%\s*off\b|\bsale\b|\bgiveaway\b|\bwinners?\b|\bleaves? the menu\b|\blast day to (?:order|get|grab)\b|\bpre-?orders? (?:close|end)/i;
const POPUP_WORDS = /pop[\s-]?ups?\b|\bmarket\b|\bvendors?\b|\bbooth\b|\bstand\b|\bcart\b|catch us|find us|we['’]?ll be at|\bserving\b|come by|this weekend at/i;
export const notAnEventPost = (text) => NOT_AN_EVENT.test(text) && !POPUP_WORDS.test(text);

// The text around a date mention, at most SOURCE_TEXT_MAX characters cut at word boundaries: the whole text when it is that short.
export const SOURCE_TEXT_MAX = 300;
export function textAround(text, g) {
  if (text.length <= SOURCE_TEXT_MAX) return text;
  const room = Math.max(0, SOURCE_TEXT_MAX - (g.end - g.start));
  let a = Math.max(0, g.start - Math.floor(room / 2));
  let b = Math.min(text.length, a + SOURCE_TEXT_MAX);
  a = Math.max(0, b - SOURCE_TEXT_MAX);
  if (a > 0) { const sp = text.indexOf(" ", a); if (sp > 0 && sp < g.start) a = sp + 1; }
  if (b < text.length) { const sp = text.lastIndexOf(" ", b); if (sp > g.end) b = sp; }
  return text.slice(a, b).trim();
}

const CONF = ["unsure", "likely", "confirmed"];
const capConf = (c, max) => (CONF.indexOf(c) > CONF.indexOf(max) ? max : c);

// The ref "today" in a zone as {y,mo,d}.
export function refDate(when, tz) {
  const p = parts(tz, new Date(when).getTime());
  return { y: p.y, mo: p.mo, d: p.d };
}

// extract(raw, {source, now}) -> candidate[]. A candidate has the event fields minus ids/geo.
export function extract(raw, ctx = {}) {
  const source = ctx.source || {};
  const now = ctx.now ? new Date(ctx.now) : new Date();
  // Country (international lane, rung 4): a hint or the source's home_country, else US. Outside the US no state is needed and the clock is the source's own (source.tz, or the country's zone).
  const country = normCountry(raw.hints?.country) || normCountry(source.home_country) || "US";
  const homeTz = (country !== "US" && sourceTz(source, country)) || tzFor({ state: source.home_state, city: source.home_city }) || "America/New_York";
  const text = String(raw.text || "").replace(/\s+/g, " ").trim();
  const hints = raw.hints || {};
  // The post's day: its timestamp, else (a pasted or searched post) the time its shortcode carries, for the year of a year-less date only.
  const ref = refDate(raw.published_at || postTimeOf(raw.source_url) || now, homeTz);
  const today = refDate(now, homeTz);
  const own = [source.instagram, source.tiktok];
  if (!hints.start && notAnEventPost(text)) return [];

  // Where: hints win, then text.
  let place = hints.venue ? splitPlace(hints.venue) : { venue: null, city: null, state: null };
  const addr = parseAddress(hints.address || "") || parseAddress(text);
  let venue = place.venue;
  let venueKind = venue ? "hint" : null;
  if (!venue) { const v = findVenue(text, own); if (v) { venue = v.venue; venueKind = v.kind; } }
  let city = hints.city || addr?.city || place.city || null;
  let state = hints.state || addr?.state || place.state || null;
  let cityInferred = false;
  if (country !== "US") state = null; // outside the US the admin-1 region is not a state
  if (!city || (!state && country === "US")) { city = source.home_city || null; state = country === "US" ? source.home_state || null : null; cityInferred = true; }
  const tz = hints.tz || (country !== "US" ? homeTz : tzFor({ city, state }) || homeTz);
  const postAddr = addr, postVenue = venue, postCity = city, postState = state;

  // When: hints give an exact start; otherwise read dates and times from text.
  const slots = [];
  if (hints.start) {
    slots.push({ start: hints.start, end: hints.end || null, all_day: !!hints.all_day, explicit: true, timed: !hints.all_day, rel: false, from: "hint", quote: null, range: false });
  } else {
    const dates = readDates(text, ref, { tz }); // closed days stay in the list as borders (their hours and place are no other day's)
    const globalTime = dates.length === 1 ? findTime(text) : null;
    // Several dates and more than one place in the text (no place hint): each date reads its own place (placeNear).
    const places = !hints.venue && !hints.address && dates.length > 1 ? placesIn(text, own) : [];
    const multi = new Set(places.map((p) => p.key)).size > 1;
    let carry = null;
    dates.forEach((g, i) => {
      if (g.closed) return;
      const after = text.slice(g.end, dates[i + 1] ? dates[i + 1].start : g.end + 140);
      const before = text.slice(Math.max(i ? dates[i - 1].end : 0, g.start - 50), g.start);
      let t0 = g.time || findTime(after) || findTime(before) || globalTime;
      // "Saturday, December 12 & Sunday, December 13 ⏰ 12–4 PM": a date joined to the next by "&", "and" or a comma shares the time
      // printed after the last of them (quality audit, 2026-12-10: the first day was stored all day).
      for (let j = i; !t0 && dates[j + 1] && DATE_JOINER.test(text.slice(dates[j].end, dates[j + 1].start)); j++) {
        const nx = dates[j + 1];
        if (!DATE_JOINER.test(text.slice(nx.end, dates[j + 2] ? dates[j + 2].start : nx.end))) t0 = findTime(text.slice(nx.end, dates[j + 2] ? dates[j + 2].start : nx.end + 140));
        else if (!dates[j + 2]) t0 = findTime(text.slice(nx.end, nx.end + 140));
      }
      // A time that starts at local midnight ("ring in 2027 at midnight", "giveaway ends at midnight") is not when a pop-up opens: the
      // row is a date with no time (the data rule in test/enrich-events.test.js; ingest/lib/dedupe.js untimed reads it the same way).
      const t = t0 && (t0.start.h || t0.start.mi) ? t0 : null;
      let near = null;
      if (multi) { near = placeNear(text, places, g, i ? dates[i - 1].end : 0, dates[i + 1] ? dates[i + 1].start : text.length) || carry || { venue: "", addr: null }; carry = near.venue || near.addr ? near : carry; }
      for (const d of g.dates) {
        // Stale-page guard: a year-less date far ahead is more likely last season's.
        if (d.inferred && cmpDays(d, ref) > (raw.maxAheadDays || DEFAULT_MAX_AHEAD_DAYS)) continue;
        const rel = ["rel", "weekday", "weekend"].includes(g.kind);
        // A relative word ("tomorrow", "this Saturday") resolves against the post date (raw.published_at). Without a trusted post date
        // (raw.noRelative, or no raw.published_at at all: a paste or a page read against the day of the run) it is not used; and a
        // relative day that resolves before today is a past post, never an event.
        if (rel && (raw.noRelative || !raw.published_at || cmpDays(d, today) < 0)) continue;
        const base = { explicit: !rel, timed: !!t, rel, weak: g.kind === "weekday" || g.kind === "weekend", from: rel ? "relative" : "explicit", quote: text.slice(g.start, g.end), range: !!d.range, place: near, text: textAround(text, g) };
        if (t) {
          // An end at or before the start ("4PM-12AM", "8pm-2am") is on the next day.
          const e1 = t.end && t.end.h * 60 + t.end.mi <= t.start.h * 60 + t.start.mi ? nextDay(d) : d;
          slots.push({ ...base, start: zonedIso(tz, d.y, d.mo, d.d, t.start.h, t.start.mi), end: t.end ? zonedIso(tz, e1.y, e1.mo, e1.d, t.end.h, t.end.mi) : null, all_day: false });
        } else {
          slots.push({ ...base, start: zonedIso(tz, d.y, d.mo, d.d, 0, 0), end: null, all_day: true });
        }
      }
    });
  }

  // De-dupe slots by start. A day the text gives a time for is not also an all-day slot ("This Thursday ... See you this Thursday,
  // 10 AM–2 PM!" is one timed pop-up; quality audit, 2026-12-10).
  const seen = new Set();
  const timedDays = new Set(slots.filter((s) => !s.all_day).map((s) => s.start.slice(0, 10)));
  const out = [];
  for (const s of slots) {
    if (seen.has(s.start) || (s.all_day && timedDays.has(s.start.slice(0, 10)))) continue;
    seen.add(s.start);
    // A multi-stop post: this date's own place (its street's city and state when it prints them), else the post's.
    const addr = s.place ? s.place.addr : postAddr;
    const venue = s.place ? s.place.venue : postVenue;
    const ownCity = !!(s.place?.addr?.city && s.place.addr.state);
    const city = ownCity ? s.place.addr.city : postCity;
    const state = ownCity ? s.place.addr.state : postState;
    const ci = ownCity ? false : cityInferred;
    const hasAddr = !!(addr && addr.address);
    let conf;
    if (s.explicit && s.timed && hasAddr && !ci) conf = "confirmed";
    else if (s.explicit && (s.timed || hasAddr || (venue && !ci))) conf = "likely";
    else conf = "unsure";
    if (s.rel) conf = capConf(conf, s.weak ? "unsure" : "likely");
    if (!hasAddr && ci && !(hints.start && venue)) conf = "unsure";
    const title = hints.title || (venue ? `${source.brand || "Matcha"} pop-up at ${venue.replace(/^@/, "")}` : `${source.brand || "Matcha"} pop-up`);
    out.push({
      title: title.slice(0, 120),
      start: s.start, end: s.end, tz, all_day: s.all_day,
      venue: venue || "", address: addr?.address || "",
      city: city || "", state: country === "US" ? state || "" : null, country, zip: addr?.zip || null,
      source_url: raw.source_url, confidence: conf, extracted_by: "rule",
      cityInferred: ci, hasAddress: hasAddr, timed: s.timed,
      // Where the date came from, for the publish gate (ingest/lib/validate.js): "hint" (a finder's structured start), "explicit"
      // (a month and day or a numeric date printed in the text), "relative" (a weekday or "tomorrow" read against the post date).
      date_from: s.from, date_quote: s.quote, range: s.range,
      // The words the date was read from (accuracy-audit cause 9: no source text was kept, so 81 events could not be checked).
      source_text: s.text || null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rich fields: menu, price, description. Pure functions; each fills only what the text really says.
import { FLAVORS, ITEMS, SUFFIXES, NOT_ITEMS, NEEDS_SUFFIX } from "./menu-terms.js";

const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0F}\u{200D}\u{20E3}\u{1F3FB}-\u{1F3FF}]/gu;
const stripEmoji = (s) => String(s).replace(EMOJI, " ");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alt = (list) => list.flatMap((x) => x.split("|")).sort((a, b) => b.length - a.length).map((x) => esc(x).replace(/ /g, "\\s+")).join("|");
const canonOf = new Map();
for (const e of [...FLAVORS, ...ITEMS]) { const v = e.split("|"); for (const x of v) canonOf.set(x, v[0]); }
const SUFFIX_RE = alt(SUFFIXES);
const FLAVOR_RE = alt(FLAVORS), ITEM_RE = alt(ITEMS);
const RE_COMPOUND = new RegExp(`(?<![\\w-])(?:(${FLAVOR_RE})\\s+)?(${FLAVOR_RE})(?:\\s+(?:iced|hot))?\\s+(${SUFFIX_RE})(?![\\w-])`, "gi");
const RE_FLAVOR = new RegExp(`(?<![\\w-])(${FLAVOR_RE})(?![\\w-])`, "gi");
const RE_ITEM = new RegExp(`(?<![\\w-])(${ITEM_RE})(?![\\w-])`, "gi");
const RE_COMBO = new RegExp(`(?<![\\w-])(?:(${FLAVOR_RE})\\s*[x×+]\\s*matcha|matcha\\s*[x×+]\\s*(${FLAVOR_RE}))(?![\\w-])`, "gi");
const RE_VOCAB = new RegExp(`(?<![\\w-])(?:${FLAVOR_RE}|${ITEM_RE}|matcha)(?![\\w-])`, "i");
const HEADER = /(?:^|[\s(])(?:(?:on the )?menu(?:\s+(?:features|includes|offers|has|will include)(?:\s+[\w-]+){0,4}?)?|flavou?rs|we'?re (?:serving|pouring|offering)|serving|pouring|offering|featuring)(?:\s+(?:today|this week|include|includes))?\s*[:\-–—]\s*|\b(?:drinks|flavou?rs|treats|items)(?:\s+[\w'’-]+){0,4}?\s+(?:include|includes|featuring|feature)\s+/gi;
const BULLET = /^\s*(?:[-*•·▪◦‣–—]|\p{Extended_Pictographic}|\p{Regional_Indicator})/u;
const NOT_MENU_LINE = /(?:^|\s)(?:when|where|date|time|address|location|rsvp)\b|https?:|@|#|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:mon|tues?|wednes|thurs?|fri|satur|sun)day\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d/i;

const canon = (s) => { const k = s.toLowerCase().replace(/\s+/g, " "); return canonOf.get(k) || k; };

// Clean one candidate list item: no emoji, prices, brackets, hashtags. Returns "" if it is not a menu item.
function cleanItem(s) {
  let t = stripEmoji(s).replace(/\([^)]*\)/g, " ").replace(/\$\s?\d[\d.,]*/g, " ").replace(/[*_~"“”]/g, " ")
    .replace(/^[\s\-–—•·.:;!?]+|[\s\-–—•·.:;!?]+$/g, "").replace(/\s+/g, " ").toLowerCase();
  t = t.replace(/^(?:and|or|plus|our|the|a|an)\s+/, "");
  if (!t || t.length > 40 || t.split(" ").length > 5 || /[@#]|https?:|\d/.test(t) || NOT_ITEMS.test(t)) return "";
  if (!/[a-z]{3}/.test(t)) return "";
  return t;
}
const splitItems = (s) => s.split(/[,;·•|\n]|\s&\s|\s\+\s|\sand\s|\s\/\s/).map(cleanItem).filter(Boolean);

// menuFromText(text) -> string[] (lowercase, source order, deduped, at most 8). [] when the text names nothing.
export function menuFromText(text) {
  const src = String(text || "").replace(/\r/g, "");
  if (!src.trim()) return [];
  const hits = []; // {i, e, t}
  const add = (i, e, t) => hits.push({ i, e, t });

  // 1. Header lists: "Menu: a, b, c" or a header line followed by short lines.
  const claimed = [];
  for (const m of src.matchAll(HEADER)) {
    const from = m.index + m[0].length;
    let end = src.length;
    const nl = src.indexOf("\n", from);
    const sentence = /[.!?](?:\s|$)/g; sentence.lastIndex = from;
    const se = sentence.exec(src);
    let body;
    if (nl === from || (nl > from && !src.slice(from, nl).trim())) {
      // header alone on its line: take the following short lines until a blank line
      const lines = []; let pos = nl + 1;
      for (let n = 0; n < 8 && pos <= src.length; n++) {
        const e2 = src.indexOf("\n", pos); const line = src.slice(pos, e2 < 0 ? src.length : e2);
        if (!line.trim() || line.length > 60) break;
        lines.push(line); pos = e2 < 0 ? src.length + 1 : e2 + 1;
      }
      body = lines.join("\n"); end = Math.max(from, pos - 1);
    } else {
      end = Math.min(nl < 0 ? src.length : nl, se ? se.index : src.length);
      body = src.slice(from, end);
    }
    claimed.push([m.index, end]);
    let off = from;
    for (const part of body.split(/(?<=[,;·•|\n])|\s&\s|\s\+\s|\sand\s|\s\/\s/)) {
      const it = splitItems(part)[0];
      if (it) add(off, off + part.length, it);
      off += part.length;
    }
  }
  const taken = (i, e) => claimed.some(([a, b]) => i < b && e > a);

  // 2. Bullet or emoji-led runs of two or more short lines, kept when the line names a known item.
  const lines = []; let pos = 0;
  for (const l of src.split("\n")) { lines.push({ l, i: pos }); pos += l.length + 1; }
  for (let k = 0; k < lines.length; k++) {
    const run = [];
    while (k < lines.length && BULLET.test(lines[k].l) && lines[k].l.length <= 70 && !NOT_MENU_LINE.test(lines[k].l)) run.push(lines[k++]);
    if (run.length >= 2) for (const { l, i } of run) {
      const it = splitItems(l)[0];
      if (it && RE_VOCAB.test(it) && !taken(i, i + l.length)) { add(i, i + l.length, it); claimed.push([i, i + l.length]); }
    }
  }

  // 3. Vocabulary, longest reading first, never overlapping a list item.
  const vocab = [];
  const push = (m, text, flavorOnly) => {
    if (flavorOnly && NEEDS_SUFFIX.has(canon(m[1]))) return;
    vocab.push({ i: m.index, e: m.index + m[0].length, t: text });
  };
  for (const m of src.matchAll(RE_COMBO)) push(m, `${canon(m[1] || m[2])} matcha`);
  for (const m of src.matchAll(RE_COMPOUND)) push(m, [m[1] && canon(m[1]), canon(m[2]), m[3].toLowerCase().replace(/\s+/g, " ")].filter(Boolean).join(" "));
  for (const m of src.matchAll(RE_FLAVOR)) push(m, canon(m[1]), true);
  for (const m of src.matchAll(RE_ITEM)) push(m, canon(m[1]));
  vocab.sort((a, b) => a.i - b.i || (b.e - b.i) - (a.e - a.i));
  const kept = [];
  for (const v of vocab) {
    if (taken(v.i, v.e)) continue;
    if (kept.some((k) => v.i < k.e && v.e > k.i)) continue;
    kept.push(v);
  }
  for (const v of kept) add(v.i, v.e, v.t);

  // 4. Source order, dedupe, drop an item that sits whole inside a longer one, cap at 8.
  hits.sort((a, b) => a.i - b.i);
  const seen = [];
  for (const h of hits) if (!seen.includes(h.t)) seen.push(h.t);
  const out = seen.filter((t) => !seen.some((o) => o !== t && o.length > t.length && new RegExp(`(?<![\\w-])${esc(t)}(?![\\w-])`).test(o)));
  return out.slice(0, 8);
}

// priceFromText(text) -> "$7", "$6–9", "from $5", "free" or null.
export function priceFromText(text) {
  const t = String(text || "");
  const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  const found = [];
  let from = false;
  const rangeRe = /(?<![\w$])(from\s+|starting\s+at\s+|starts?\s+at\s+)?\$\s?(\d{1,3}(?:\.\d{2})?)(?:\s*(?:-|–|—|to)\s*\$?\s*(\d{1,3}(?:\.\d{2})?))?(?![\d,])/gi;
  for (const m of t.matchAll(rangeRe)) {
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 12), before = t.slice(Math.max(0, m.index - 24), m.index);
    if (/^\s*(?:off|gift|credit|donat)/i.test(after) || /^\s*(?:from|of|per)\s+(?:every|each|all|the)\b/i.test(after) || /(?:worth|win|giveaway|prize|gift\s*card|raffle|donat\w*)\s*(?:of|:)?\s*$/i.test(before)) continue;
    const a = parseFloat(m[2]), b = m[3] ? parseFloat(m[3]) : null;
    if (b !== null && b < a) continue;
    if (m[1]) from = true;
    found.push(a); if (b !== null) found.push(b);
  }
  if (found.length) {
    const lo = Math.min(...found), hi = Math.max(...found);
    if (from) return `from $${fmt(lo)}`;
    return lo === hi ? `$${fmt(lo)}` : `$${fmt(lo)}–${fmt(hi)}`;
  }
  if (/\bit'?s\s+free\b|\bfree\s+(?:entry|admission|event|rsvp|to\s+(?:attend|join|enter)|samples?|drinks?|matcha|pop-?ups?)\b|\bfree!/i.test(t)) return "free";
  return null;
}

// descriptionFromText(text) -> first line of a caption or description, cleaned, at most 200 chars, or null.
export function descriptionFromText(text, max = 200) {
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    let l = stripEmoji(raw)
      .replace(/https?:\/\/\S+|www\.\S+/gi, " ").replace(/(?<![\w])#[\w]+/g, " ").replace(/(?<![\w.])@[\w.]+/g, " ")
      .replace(/\s+/g, " ").replace(/^[\s\-–—•·|:;,.]+|[\s\-–—•·|:;,]+$/g, "").trim();
    if ((l.match(/[A-Za-z]/g) || []).length < 8) continue;
    if (l.length > max) {
      const sentences = l.match(/[^.!?]+[.!?]+(?:\s|$)/g) || [];
      let acc = "";
      for (const s of sentences) { if ((acc + s).trim().length > max) break; acc += s; }
      l = acc.trim() || l.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[\s,;:-]+$/, "") + "…";
    }
    return l;
  }
  return null;
}

export const SOCIAL_POST = /^https?:\/\/(?:www\.)?(instagram|tiktok)\.com\/(?:(?:[A-Za-z0-9_.]+\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]+|@[\w.]+\/video\/\d+|t\/[A-Za-z0-9]+)/i;

// postsFrom(urls[], otherUrl) -> {instagram, tiktok, other}
export function postsFrom(urls, otherUrl = null) {
  const posts = { instagram: null, tiktok: null, other: null };
  for (const u of urls.filter(Boolean)) {
    const m = SOCIAL_POST.exec(u);
    if (m) { const k = m[1].toLowerCase(); if (!posts[k]) posts[k] = u.split(/[?#]/)[0]; }
  }
  if (otherUrl && !/^https?:\/\/(?:www\.)?(?:instagram|tiktok)\.com\//i.test(otherUrl)) posts.other = otherUrl;
  return posts;
}

export const socialProfile = (kind, h) => (h ? (kind === "instagram" ? `https://www.instagram.com/${h}/` : `https://www.tiktok.com/@${h}`) : null);

// richFields(raw, source) -> { image, posts, menu, price, description, links } for a candidate.
export function richFields(raw, source = {}) {
  const text = [raw.text, raw.description].filter(Boolean).join("\n");
  const host = (() => { try { return new URL(raw.source_url).host.replace(/^www\./, ""); } catch { return null; } })();
  const handle = raw.handle || source.instagram || source.tiktok || null;
  const image = raw.image_url ? { url: raw.image_url, local: null, credit: handle ? `@${handle}` : host, width: null, height: null } : null;
  // A caption (manual paste, Graph, TikTok) or an event description is the brand's own words; a scraped date line is not.
  const descSrc = raw.description || (raw.manual || raw.media_type ? raw.text : null);
  const price = raw.price_hint === "free" ? "free" : priceFromText(raw.price_hint) || priceFromText(text);
  const inText = text.match(/https?:\/\/(?:www\.)?(?:instagram|tiktok)\.com\/\S+/i)?.[0];
  const posts = postsFrom([raw.source_url, inText, ...Object.values(raw.posts || {})], raw.source_url);
  for (const k of ["instagram", "tiktok", "other"]) if (raw.posts?.[k]) posts[k] = raw.posts[k];
  return {
    image, posts, menu: menuFromText(text), price,
    description: descSrc ? descriptionFromText(descSrc) : null,
    links: { website: source.website || null, instagram: socialProfile("instagram", source.instagram), tiktok: socialProfile("tiktok", source.tiktok) },
    pay: raw.pay_hint || payFromText(text), hours: raw.hours_hint || hoursFromText(text),
    evidence: [...new Set([raw.source_url, ...(raw.evidence || [])].filter((u) => String(u || "").startsWith("http")))],
  };
}

// How to pay, as the text says it: "cash, Venmo", "card only". -> string|null
const PAY = [["cash only", /\bcash[\s-]only\b/i], ["card only", /\b(?:card|cashless)[\s-]only\b/i], ["cash", /\bcash\b(?! ?app)/i], ["card", /\b(?:credit|debit) cards?\b|\bcards? (?:accepted|welcome)\b|\bwe take cards?\b/i], ["Venmo", /\bvenmo\b/i], ["Zelle", /\bzelle\b/i], ["Cash App", /\bcash ?app\b/i], ["Apple Pay", /\bapple ?pay\b/i], ["PayPal", /\bpaypal\b/i], ["tap to pay", /\btap to pay\b/i]];
export function payFromText(text) {
  const t = String(text || "");
  const found = PAY.filter(([, re]) => re.test(t)).map(([w]) => w);
  if (found.includes("cash only")) return "cash only";
  if (found.includes("card only")) return "card only";
  return found.length ? found.join(", ") : null;
}
// Opening hours, only when the text labels them ("Hours: 11am-3pm", "open 10 to 2", "until sold out"). -> string|null
export function hoursFromText(text) {
  const t = String(text || "").replace(/\s+/g, " ");
  const m = /\b(?:hours|open)\s*[:\-–]?\s*((?:from\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:-|–|to|until|till)\s*(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?|sold out|close))/i.exec(t);
  if (m) return m[1].trim().slice(0, 40);
  return /\buntil (?:we )?sell out\b|\buntil sold out\b|\bwhile supplies last\b/i.test(t) ? "until sold out" : null;
}

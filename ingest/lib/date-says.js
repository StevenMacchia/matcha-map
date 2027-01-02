// What the words beside a date say the date is for. The caption reader (extract.js) takes any date in a post by a brand we follow, and a
// post by a brand prints many dates that are not a pop-up: shop hours, a winner drawn, tickets going on sale, a restock, a job ad
// (accuracy check, 2026-12-31: of 119 upcoming rows read from captions about 25 were one of these, all live, and one was a pop-up the
// same sentence cancelled). Each rule reads only the words tied to the date, never the whole post, because a real stop and a giveaway
// deadline often share one caption ("Winner will be chosen on Jan 7th & prize can be redeemed at my 01/16 pop-up": the 16th is real).
// notAPopupDate(e) -> a short reason, or null. write.js keepEvent() removes a row that gets one; only rows the rules read (extracted_by
// "rule") are judged, never a hand entry or a finder listing.

const SENT = /(?<=[.!?])\s+|\n+|[•⏳⏰📅🗓📍🎟]/u;

// Before the date, ending at it.
const BEFORE = [
  ["a winner is drawn that day", /\bwinners?\b[^.!?\n]{0,50}\b(?:announc\w+|chosen|drawn|picked|selected|revealed)\b[^.!?\n]{0,24}$/i],
  ["tickets go on sale that day", /\btickets?\s+(?:drop|release|go\s+(?:live|on\s+sale)|(?:are\s+)?on\s+sale)\b[^.!?\n]{0,16}$/i],
  ["an online restock", /\brestock\w*\b[^.!?\n]{0,40}$/i],
  ["orders ship that day", /\b(?:shipp?(?:s|ed|ing)?|ship\s+out)\b(?:\s+(?:out|on|by|starting))*\s*$/i],
  ["an offer ends that day", /\b(?:available|valid|deals?|offers?|special)\b[^.!?\n]{0,24}\b(?:through|thru|until|till?)\s*$/i],
  ["an offer ends that day", /\bnow\s+(?:through|thru|until|till?)\s*$/i],
  ["a new menu starts that day", /\bavailable\s+(?:starting|beginning)\s+(?:on\s+)?$/i],
  ["a break or a closure", /\b(?:winter|holiday|short|little)?\s*(?:break|closure|vacation)\s+(?:from|until|till?|through|thru)\b[^.!?\n]{0,14}$/i],
  ["the shop is closed", /\b(?:we(?:['’]re| are| will be|['’]ll be)\s+)?closed\s+(?:on\s+|for\s+)?$/i],
  ["shop hours", /\b(?:regular|normal|usual)\s+(?:opening\s+|business\s+|store\s+)?hours\b[^.!?\n]{0,24}$/i],
];
// Anywhere in the sentence the date is in.
const CANCELLED = /\b(?:cancel(?:l?ed|l?ing)|postpon(?:ed|ing)|called off|(?:will not|won['’]?t|not going to) (?:have (?:service|a pop[\s-]?up)|be (?:at|popping up|serving)))\b/i;
const NOT_CANCELLED = /\b(?:not|never|isn['’]?t|won['’]?t be)\s+(?:being\s+)?(?:cancel|postpon)|\bcancel\w*\s+(?:polic|fee)|\b(?:re-?scheduled|moved|postponed|new date)\b[^.!?\n]{0,20}\b(?:to|for|is|:)/i;
// A job ad: the "date" is a weekday shift.
const JOB = /\$\s?\d+(?:\.\d+)?\s*(?:\/|an?\s+|per\s+)h(?:ou)?r\b[^\n]{0,120}\b(?:experience|handler|resume|apply|availability)\b|\b(?:part|full)[- ]time\b[^\n]{0,120}\bshifts?\b/i;
// A list of holiday hours: "New Year's Eve (12/31): 9 AM - 4 PM - New Year's Day (01/01): 9 AM - 4 PM", with no pop-up word at all.
const HOLIDAY = /\b(?:christmas|new year['’]?s?|thanksgiving)\b(?:\s+(?:eve|day))?/gi;
const POPUP = /pop[\s-]?ups?\b|\bpopping up\b|\bmarket\b|\bvendors?\b|\bbooth\b|\bcatch us\b|\bfind us\b|\bwe['’]?ll be at\b|\bjoin us\b/i;
const HOURS = /\b(?:regular|normal|usual|holiday)\s+(?:opening\s+|business\s+|store\s+)?hours\b|\bwe(?:['’]re| are)\s+open\b|\bclosed\b/i;

// quote: the date as the post prints it; write.js finds it for a row that stores none (a held row).
export function notAPopupDate(e, quote = e && e.validated_quote) {
  if (!e || e.extracted_by !== "rule") return null;
  const text = String(e.source_text || "").replace(/[ \t]+/g, " ");
  const q = String(quote || "").trim();
  if (!text) return null;
  if (JOB.test(text) && !POPUP.test(text)) return "a job ad";
  const clock = (text.match(/\d{1,2}(?::\d{2})?\s*[ap]\.?m/gi) || []).length;
  const holidays = new Set((text.match(HOLIDAY) || []).map((s) => s.toLowerCase())).size;
  const hoursPost = !POPUP.test(text) && clock >= 2 && ((holidays >= 1 && HOURS.test(text)) || holidays >= 3);
  if (!q) return null;
  // Every place the post prints this date: one of them free of these words keeps the row ("Cancelled 1/3 ... back 1/3 at noon" is a person's call).
  const low = text.toLowerCase(), spots = [];
  for (let i = low.indexOf(q.toLowerCase()); i >= 0; i = low.indexOf(q.toLowerCase(), i + q.length)) spots.push(i);
  if (!spots.length) return null;
  const why = spots.map((i) => {
    const before = text.slice(Math.max(0, i - 110), i);
    const hit = BEFORE.find(([, re]) => re.test(before));
    if (hit && !(hit[0] === "shop hours" && /pop[\s-]?ups?\b|\bmarket\b|\bbooth\b/i.test(text))) return hit[0]; // "normal hours on Saturday" at a market booth is a stop
    // A line of an hours list prints its time right after the day; a date with none beside it is something else the post announces.
    if (hoursPost && /^[^.!?\n]{0,60}?(?:\d{1,2}(?::\d{2})?\s*[ap]\.?m|\bclosed\b|\d{1,2}\s*(?:to|-|–)\s*\d{1,2})/i.test(text.slice(i + q.length))) return "shop hours";
    const a = before.split(SENT).pop(), b = text.slice(i).split(SENT)[0];
    const sent = a + b;
    return CANCELLED.test(sent) && !NOT_CANCELLED.test(sent) ? "the post cancels it" : null;
  });
  return why.every(Boolean) ? why[0] : null;
}

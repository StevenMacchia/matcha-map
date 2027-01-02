// One definition of a validated pop-up event. No fs, no network: tools/ and ingest/ both import it.
// Where it filters (owner, 2026-12-03: "even if the pins dont show up we need them on the site and have pages"): the map's pins
// (tools/slim-events.js -> site/data/events-slim.json, and site/app.js), the social outbox and the flyers show only validated
// events. Every other publisher (the event, city, state, brand, world and weekend pages, the feeds, the sitemap, site/data/events.json)
// carries every event that passed the ingest's junk rules, an unvalidated one shown as unconfirmed through asPublished() below (the
// existing "Date not confirmed" treatment of confidence "unsure"). data/events.json and site/data/events.json both carry every event
// with `validated: true|false` written on each. From 2026-12-01 to 12-03 every publisher filtered on it; that rule is gone.
//
// The owner's rule (2026-12-01): "Should never post ANYWHERE including Triangle for pop up events unless it's validated in
// Instagram / OCR in the image or event finders." An event is validated only when its evidence is one of:
//   (a) the text of an Instagram post read through the Graph API that names the date and the place   (via "graph")
//   (b) OCR of that post's image that names them                                                     (via "graph-ocr"; no reader sets it
//       yet: there is no OCR step in the repo, so this branch is dead until one lands)
//   (c) an event finder or publisher: ma.to, Eventbrite, Luma, allevents, Meetup and the other listing sites, a host-published
//       feed or page (data/feeds.json, Shop Local Raleigh, market rosters, a brand's own site or calendar), or a newsletter or
//       brand page read by the sweep or by hand (via "sweep", "manual", "paste" count only when a page that is not a social
//       post backs the event: its source_url or one of its evidence URLs).
// Not validated: anything "unsure"; a series-rule projection with no fresh post (via "series"); a hashtag sighting alone
// ("hashtag"); a TikTok or Instagram search result alone ("social-search", "brave"; reddit, mastodon, bluesky the same);
// a model reading ("llm"); anything whose reader cannot be told (via null) or is not in the list (gnews and roundups press
// reads, permits, yelpevents); anything with no venue and no street address (a city alone is a guessed place).
// "Date or place guessed or filled from a bio" is already "unsure": the extractor marks a reading unsure when the city came
// from the source's home city and no address was read (ingest/lib/extract.js), and the review promoter marks hedged notes unsure.
//
// `validated_by` (caption, ocr, finder or manual), when the ingest gate wrote it where status is set, decides the evidence: the gate
// wrote it only because a source prints the date (docs/VALIDATION.md), so the event is validated whatever its confidence or status
// say; "unsure" is then a label a card or feed can show (gen-feeds STATUS:TENTATIVE, gen-weekend's note), not a filter (command
// center, 2026-12-01: the rule is about evidence of the event, not the classifier's confidence). No venue or street is required
// either: a city-only event publishes, and the map lists it in the sheet's "N without a place yet" row with no pin (command center,
// 2026-12-01). Without validated_by the evidence comes from `via` below, and there "unsure" (the extractor's mark for a place
// or date filled from the home city) and a missing venue or street still fail.
// `via` is the reader that produced the event's reading. ingest/lib/pipeline.js, review.js and series.js record it when the
// candidate is made; readerOf() derives it from the stored fields for records written before the field existed.

export const CAPTION = new Set(["graph"]);
export const IMAGE = new Set(["graph-ocr"]);
export const FINDER = new Set(["mato", "luma", "eventbrite", "eventbrite-api", "allevents", "meetup", "dostuff", "ticketmaster", "ics", "website", "marketspread", "gcaljson", "shopify", "markets", "feeds", "ownsites", "beacons", "linktree"]);
// A listing site that writes its own listings from other people's posts. Its word alone is a lead, not proof: an event that cites only its page
// is shown as not confirmed, with no pin, until the brand's own post or the venue's page backs it (owner's rule, applied 2027-01-01).
const LISTING_HOST = /^https?:\/\/(?:www\.)?(?:popabout\.app|popupped\.com)(?:[/?#]|$)/i;
export const listingOnly = (url) => LISTING_HOST.test(String(url || ""));
// A site whose terms forbid automated reading (popupped.com, terms read 2027-01-01): do not open it, and no event is kept with it as the
// source. The morning sweep brought in twelve dates from it on 2027-01-02. One the brand's own account or the venue's page also prints is
// kept with that page as its source (data/overrides.json validated_from; write.js keepEvent and ownSource). Any host added here is a
// listing site too (LISTING_HOST), so it never counts as proof.
const REFUSED_HOST = /^https?:\/\/(?:www\.)?popupped\.com(?:[/?#]|$)/i;
export const refusedSite = (url) => REFUSED_HOST.test(String(url || ""));
export const HAND = new Set(["sweep", "manual", "paste"]);
export const PROJECTION = new Set(["series"]);
export const HASHTAG = new Set(["hashtag"]);
export const SEARCH = new Set(["social-search", "brave", "reddit", "mastodon", "bluesky"]);
// A picture that came to us through one of the doors of ingest/mentions.js (docs/STORY-MENTIONS.md): an Instagram mention of
// @matcha.map.app (the account's own story or post, read through the webhook and the Graph API, or a screenshot of that story), a picture
// or share sent by direct message ("dm"), a flyer sent through the site's form ("intake"), or a story screenshot from the tray ("tray").
// Its class is what printed the date: the picture (read_from.date_on "flyer": image, branch b) or the words (caption, branch a). The
// evidence rules are the same for every door: a printed date and place, else unconfirmed with the reason. A fifth door, "connected"
// (ingest/connected.js, docs/CONNECT.md): a story the account itself posted, read with the token it gave us at matchamap.app/connect/;
// its username is the account's own, so a picture that prints a date and a place is validated by ocr like a tagged story.
export const MENTION = new Set(["mention", "dm", "intake", "tray", "connected"]);
export const mentionClass = (e) => (e && e.read_from && e.read_from.date_on === "flyer" ? "image" : "caption");

// Hosts whose pages are social posts or bio pages, never a publisher's page.
export const SOCIAL_HOST = /(^|\.)(instagram\.com|tiktok\.com|facebook\.com|fb\.com|fb\.me|threads\.net|x\.com|twitter\.com|reddit\.com|bsky\.app|youtube\.com|youtu\.be|linktr\.ee|beacons\.ai)$/i;
// Picture hosts only the Graph API hands out (media_url / thumbnail_url); pipeline.js keeps image_url only for Graph media.
const GRAPH_CDN = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;

const hostOf = (u) => { try { return new URL(String(u)).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const isHttp = (u) => /^https?:\/\//i.test(String(u || ""));
export const isSocialUrl = (u) => SOCIAL_HOST.test(hostOf(u));
export const fromGraph = (e) => GRAPH_CDN.test(hostOf(e && e.image_url));

// A finder by its page host, for readings from an adapter that leaves no site name.
const FINDER_HOST = [[/(^|\.)ma\.to$/, "mato"], [/(^|\.)eventbrite\.[a-z.]+$/, "eventbrite"], [/(^|\.)(lu\.ma|luma\.com)$/, "luma"], [/(^|\.)allevents\.in$/, "allevents"], [/(^|\.)meetup\.com$/, "meetup"]];
const PREFIX_VIA = { tiktok: "social-search", review: "manual" };

// The reader of a stored event, from its fields. null when the fields cannot tell (a social post with no Graph picture).
export function readerOf(e) {
  if (!e) return null;
  const id = String(e.source_id || "");
  const pre = id.includes(":") ? id.split(":")[0] : "";
  if (e.series && e.extracted_by === "manual") return "series"; // seriesItemsOf() writes its dates as manual readings
  if (pre === "hashtag") return "hashtag";
  if (e.extracted_by === "sweep") return "sweep";
  if (e.extracted_by === "manual") return "manual";
  if (pre === "instagram") return fromGraph(e) ? "graph" : null; // a host account's Graph post, or a search snippet
  if (PREFIX_VIA[pre]) return PREFIX_VIA[pre];
  if (pre) return pre; // the pseudo-source of a site: mato, luma, eventbrite, allevents, meetup, dostuff, markets, feeds ...
  const url = e.source_url || "";
  if (isSocialUrl(url)) return /instagram\.com$/i.test(hostOf(url)) && fromGraph(e) ? "graph" : null;
  if (!isHttp(url)) return null;
  const h = hostOf(url);
  for (const [re, via] of FINDER_HOST) if (re.test(h)) return via;
  return "website"; // a brand's or host's own page or feed read by an adapter
}

// The reader of a raw item at candidate time, from what only the raw item knows; null to fall back to readerOf(candidate).
export function readerOfRaw(raw, source) {
  if (raw && raw.via) return raw.via;
  if (String(source?.id || "").startsWith("hashtag:")) return "hashtag";
  if (raw && raw.media_type) return "graph"; // only Graph media carry media_type (instagram-graph.js, hashtags.js)
  if (raw && raw.manual) return "paste"; // data/inbox, --paste, approved submissions (ingest/adapters/manual.js)
  return null;
}

const pageBacked = (e) => [e.source_url, ...(Array.isArray(e.evidence) ? e.evidence : [])].some((u) => isHttp(u) && !isSocialUrl(u));
const hasPlace = (e) => !!(String(e.venue || "").trim() || String(e.address || "").trim());

// `validated_by`: written by the ingest gate where status is set (the capture lane's validation-gate work), one of these; when a
// record carries the field, it alone decides (the via derivation below is the fallback for records without it). An unknown value is
// not evidence.
export const VALIDATED_BY = { caption: "caption", ocr: "image", finder: "finder", manual: "finder" };
const hasValidatedBy = (e) => e.validated_by !== undefined && e.validated_by !== null && e.validated_by !== "";

// Why an event is not validated, or null when it is. The first failing check wins, in this order. With validated_by: a known word,
// nothing else.
export const REASONS = ["held", "unsure", "projection", "hashtag-only", "search-only", "model-read", "unknown-evidence", "no-place"];
export function whyNot(e) {
  if (!e || typeof e !== "object") return "unknown-evidence";
  if (hasValidatedBy(e) && listingOnly(e.validated_from)) return "held";
  if (hasValidatedBy(e)) return Object.hasOwn(VALIDATED_BY, e.validated_by) ? null : "unknown-evidence";
  // The ingest gate held it (ingest/lib/validate.js gateEvents writes `hold`, the reason, on an unvalidated event it keeps): its
  // reader cannot validate it here either, or a row the gate held would reach the map's pins by the derivation below.
  if (String(e.hold || "").trim()) return "held";
  if (e.confidence === "unsure") return "unsure";
  const via = e.via || readerOf(e);
  if (PROJECTION.has(via)) return "projection";
  if (HASHTAG.has(via)) return "hashtag-only";
  if (SEARCH.has(via)) return "search-only";
  if (e.extracted_by === "llm") return "model-read";
  const ok = CAPTION.has(via) || IMAGE.has(via) || MENTION.has(via) || FINDER.has(via) || (HAND.has(via) && pageBacked(e));
  if (!ok) return "unknown-evidence";
  if (!hasPlace(e)) return "no-place";
  return null;
}

// Which branch of the rule validates it: "caption" (a), "image" (b), "finder" (c), or null.
export function evidenceClass(e) {
  if (whyNot(e)) return null;
  if (hasValidatedBy(e)) return VALIDATED_BY[e.validated_by];
  const via = e.via || readerOf(e);
  return CAPTION.has(via) ? "caption" : IMAGE.has(via) ? "image" : MENTION.has(via) ? mentionClass(e) : "finder";
}

export const validated = (e) => whyNot(e) === null;

// For writers: every event with `validated: true|false` (data/events.json and site/data/events.json).
export const markValidated = (events) => (events || []).map((e) => ({ ...e, validated: validated(e) }));

// For the page publishers (everything but the pins, the outbox and the flyers): the event as a page shows it. A validated event is
// itself; an unvalidated one is shown with confidence "unsure", so every page, card and feed gives it the existing unconfirmed
// treatment ("Date not confirmed" on a card, the "not confirmed" note on a city or weekend page, STATUS:TENTATIVE in the calendar
// feed). Nothing else about it changes, and nothing is added.
export const asPublished = (e) => (!e || validated(e) || e.confidence === "unsure" ? e : { ...e, confidence: "unsure" });
export const forPages = (events) => (events || []).map(asPublished);

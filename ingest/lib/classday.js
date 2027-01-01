// "Is this class visible now": the one rule for events of kind "class" (data/KINDS.md), next to validated() for the map's pins.
// The code lives in site/classday.js so the map runs the very same function with the visitor's clock; this module is its node face.
// A class is shown from local midnight of its own day (CLASS_OPENS_DAYS_BEFORE days before it; 0 = its own day), in the event's own
// zone, until its end, or until the end of that day when it has none. No fs, no network.
import "../../site/classday.js";
import { validated, forPages } from "./validated.js";

const C = globalThis.MatchaClassDay;
export const CLASS_KIND = C.KIND;
export const CLASS_OPENS_DAYS_BEFORE = C.OPENS_DAYS_BEFORE;
export const isClass = C.isClass;
export const classVisible = C.visible;
export const localDay = C.localDay;
// Everything but a class not on its day (now: a Date, ms or a date string).
export const shownNow = C.shown;
// Validated, and a class only on its day: the city crops and the card gate's fixtures. The map itself also shows an upcoming class
// before its day (owner, 2026-12-30; onMap in site/classday.js).
export const publishedNow = (e, now = new Date()) => validated(e) && C.shown(e, now);
// What the pages, listings and feeds publish at `now` (owner, 2026-12-03: every real event on the site, the pins aside): every event
// but a class off its day, an unvalidated one shown as unconfirmed (validated.js asPublished).
export const pagedNow = (events, now = new Date()) => forPages((events || []).filter((e) => C.shown(e, now)));

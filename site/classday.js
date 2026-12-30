// Classes on their day (Steven, 2026-12-02: "they can be temporary counts because some pop-ups are in class, but it should have a
// different icon like a ticket and only appear when the class date is"). An event of kind "class" (data/KINDS.md: a ticketed class,
// workshop, tasting, fitness session or social event) is shown from local midnight of its own day, in the event's own zone, until its
// end, or until the end of that day when it has none. That is the rule of every generator in node (ingest/lib/classday.js
// imports this file). The map also shows a class ahead of its day since 2026-12-30 (onMap; app.js applies it with the visitor's clock when
// the data loads: the slim file is cached up to 600 s, so the page decides, not the generator). Pure functions, no network.
(function (root) {
  "use strict";
  var KIND = "class";
  // The window: a class is shown from local midnight this many days before its own day (0: its own day only).
  var OPENS_DAYS_BEFORE = 0;

  // One formatter per zone, kept: making one takes milliseconds on a phone.
  var FMT = Object.create(null);
  function fmtOf(tz) {
    return FMT[tz] || (FMT[tz] = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }));
  }
  // "YYYY-MM-DD" of instant t in zone tz, or null when the zone is unknown to this runtime.
  function localDay(t, tz) {
    try {
      var o = {};
      fmtOf(tz).formatToParts(new Date(t)).forEach(function (p) { o[p.type] = p.value; });
      return o.year && o.month && o.day ? o.year + "-" + o.month + "-" + o.day : null;
    } catch (e) { return null; }
  }
  // The start's written offset in ms ("-05:00" -> -18000000; "Z" or none -> 0): the fallback when the zone is unknown.
  function offsetMs(s) {
    var m = /([+-])(\d{2}):?(\d{2})$/.exec(String(s || ""));
    return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) * 60000 : 0;
  }
  function addDays(ymd, n) {
    var d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n));
    return d.toISOString().slice(0, 10);
  }
  function isClass(e) { return !!e && e.kind === KIND; }
  // Is this class on now? now: a Date, a time in ms or a date string (default: this moment).
  function visible(e, now) {
    var start = String((e && e.start) || ""), day = start.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    var t = now == null ? Date.now() : +new Date(now);
    if (!isFinite(t)) return false;
    // Zones run from UTC-12 to UTC+14, so a class days away is settled without asking its zone (the map loads hundreds of them).
    var day0 = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)), H = 36e5;
    if (t + 14 * H < day0 - OPENS_DAYS_BEFORE * 24 * H) return false;
    var over = t - 12 * H >= day0 + 24 * H; // its day is over in every zone
    var today = over ? "" : localDay(t, e.tz || "America/New_York") || new Date(t + offsetMs(start)).toISOString().slice(0, 10);
    if (!over && today < addDays(day, -OPENS_DAYS_BEFORE)) return false;
    var end = e.end ? Date.parse(e.end) : NaN, from = Date.parse(start);
    if (isFinite(end) && !(isFinite(from) && end <= from)) return t < end; // an end at or before the start says nothing
    return !over && today <= day;
  }
  // Is this class still to come, before its own day? (Not on now, and it has not started.)
  function ahead(e, now) {
    var t = now == null ? Date.now() : +new Date(now), from = Date.parse(e && e.start);
    return isClass(e) && isFinite(t) && isFinite(from) && t < from && !visible(e, now);
  }
  // The map's own rule (owner, 2026-12-30: "Show them ahead of time"): a class from the day it is found until it is over. The pages,
  // listings and feeds stay on shown().
  function onMap(e, now) { return shown(e, now) || ahead(e, now); }
  // Everything but a class not on its day.
  function shown(e, now) { return !isClass(e) || visible(e, now); }

  root.MatchaClassDay = { KIND: KIND, OPENS_DAYS_BEFORE: OPENS_DAYS_BEFORE, isClass: isClass, visible: visible, shown: shown, ahead: ahead, onMap: onMap, localDay: localDay };
})(typeof window !== "undefined" ? window : globalThis);

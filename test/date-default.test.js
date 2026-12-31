// The map opens on Any date, and a thin date says what lies past it (2026-12-29: a remembered Today showed 2 pop-ups of 206 dates).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const cut = (from, to) => { const a = APP.indexOf(from), b = APP.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return APP.slice(a, b); };

function open(type, chip) {
  const store = { "matchamap.filter": JSON.stringify({ chip }) };
  const ctx = {
    state: { chip: "any", day: "" }, wide: { matches: true }, syncChips() {},
    performance: { getEntriesByType: () => (type ? [{ type }] : []) },
    localStorage: { getItem: (k) => store[k] ?? null, removeItem: (k) => { delete store[k]; } },
  };
  vm.runInNewContext(cut("  try {\n    var navE", "  syncChips();"), ctx);
  return ctx.state.chip;
}

test("a new visit or a reload opens on Any date, whatever was tapped before", () => {
  for (const t of ["navigate", "reload", "prerender", ""]) assert.equal(open(t, "today"), "any", t);
});
test("a step back to the map keeps its date", () => assert.equal(open("back_forward", "today"), "today"));

function later(chip, n, counts, day = "") {
  const state = { chip, day };
  const ctx = { state, inView: () => true, visibleEvents: () => Array.from({ length: counts[state.chip] }, () => ({ ll: [0, 0], data: { status: "upcoming" } })) };
  vm.runInNewContext(cut("  var LATER_MIN", "  function rangeWords()") + "\nout = laterHTML(" + n + ");", ctx);
  assert.deepEqual([state.chip, state.day], [chip, day], "the filter is put back");
  return ctx.out;
}
test("a thin date offers the next 7 days, else any date, else nothing", () => {
  assert.match(later("today", 2, { week: 60, any: 206 }), /60 dates in the next 7 days.*data-later="week"/);
  assert.match(later("today", 2, { week: 2, any: 9 }), /9 dates coming up.*data-later="any"/);
  assert.match(later("week", 3, { week: 3, any: 9 }), /data-later="any"/);
  assert.match(later("any", 1, { week: 5, any: 9 }, "2026-12-29"), /data-later="week"/);
  assert.equal(later("today", 2, { week: 2, any: 2 }), "");
  assert.equal(later("today", 10, { week: 60, any: 206 }), "");
});

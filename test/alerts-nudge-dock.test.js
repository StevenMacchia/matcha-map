// The alerts nudge (site/app.js; design wave 3, finding 16, app half). At 900 px and up it covered the last list row from
// the map's corner: it now mounts as the list column's last child with .an-dock, for shell.css to make sticky. On a phone a
// sheet drag (html.mm-dragging, set by motion.js) or the open list takes it away for this visit; next visit offers it again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const block = APP.slice(APP.indexOf("  // ---------- the alerts nudge"), APP.indexOf("  // The open card's box in viewport px"));

test("wide: docked in #list-panel with .an-dock, never placed over the map", () => {
  assert.match(block, /var lp = wide\.matches \? \$\("list-panel"\) : null;\n\s+if \(lp\) \{ el\.classList\.add\("an-dock"\); lp\.appendChild\(el\); \}\n\s+else \{ document\.body\.appendChild\(el\); placeFollow\(el\); \}/);
});

test("a drag hides it for this visit and clears the seen mark; it waits while a drag or the list is up", () => {
  assert.match(block, /new MutationObserver\(function \(\) \{ if \(document\.documentElement\.classList\.contains\("mm-dragging"\)\) hideAlerts\(true\); \}\)/);
  assert.match(block, /if \(el\._mo\) el\._mo\.disconnect\(\);/);
  assert.match(block, /state\.view === "list" \|\| document\.documentElement\.classList\.contains\("mm-dragging"\)\) \{ setTimeout\(wait, 800\); return; \}/);
  assert.match(block, /if \(again === true\) \{ try \{ localStorage\.removeItem\(ALERTS_KEY\); \}/);
  assert.match(APP, /else \{ renderList\(true\); hideAlerts\(true\); \}/, "opening the list still hides it");
});

test("everything in it is escaped: the only value is the alerts address", () => {
  assert.match(block, /"<a class=\\"an-go\\" href=\\"" \+ esc\(href\) \+ "\\">/);
});

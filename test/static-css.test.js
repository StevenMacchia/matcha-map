// The static pages' own stylesheets (tools/gen-static-css.js, docs/PERFORMANCE.md, speed pass 3): site/static.css and
// site/static-cards.css are what the generator writes from today's style.css, pages.css and cards.css, and nothing a built
// static page contains is unknown to the generator (so no rule it uses can have been dropped).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { build, parseCss, needsOf, splitList, prune, presence, sourceWords, sourceClosure, htmlWords, BUILDERS, PAGE_SCRIPTS, PAGE_DIRS, OUT } from "../tools/gen-static-css.js";

const lf = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");

test("site/static.css and site/static-cards.css are current (run npm run static-css after changing style.css, pages.css or cards.css)", () => {
  const r = build();
  assert.equal(lf(OUT.base), r.base, OUT.base);
  assert.equal(lf(OUT.cards), r.cards, OUT.cards);
  assert.ok(r.base.length < 40000, `static.css ${r.base.length} B: it should be a small part of style.css`);
});

test("every class, id and element of the built static pages is one the generator knows", () => {
  const words = sourceWords(sourceClosure([...BUILDERS, ...PAGE_SCRIPTS]));
  const P = presence({ words }), h = htmlWords(PAGE_DIRS);
  if (!h.classes.size) return; // no built pages in this checkout
  assert.deepEqual([...h.classes].filter((c) => !P.cls(c)), [], "classes");
  assert.deepEqual([...h.ids].filter((c) => !P.id(c)), [], "ids");
  assert.deepEqual([...h.tags].filter((c) => !P.tag(c)), [], "tags");
});

test("pruning keeps a rule whose element can be there (hover, dark, :not) and drops one naming an unknown class", () => {
  assert.deepEqual(splitList(".a:not(.b, .c), .d"), [".a:not(.b, .c)", ".d"]);
  assert.deepEqual(needsOf('[data-theme="dark"] .pg-x:hover > a::before'), { classes: ["pg-x"], ids: [], tags: ["a"] });
  const css = `@font-face{font-family:x}\n:root{--a:1}\n.keep:hover{color:red}\n.gone{color:blue}\n@media (max-width:9px){.gone{x:1}.keep{animation:spin 1s}}\n@keyframes spin{to{x:1}}\n@keyframes unused{to{x:1}}\n[data-theme="dark"] .keep, .gone2{c:1}`;
  const P = presence({ words: new Set(["keep"]) });
  const out = prune(parseCss(css), P);
  const text = JSON.stringify(out);
  assert.match(text, /font-face/); assert.match(text, /:root/); assert.match(text, /\.keep:hover/);
  assert.match(text, /max-width/); assert.match(text, /keyframes spin/); assert.match(text, /\.gone2/, "a list keeps all its selectors");
  assert.doesNotMatch(text, /"\.gone"/); assert.doesNotMatch(text, /unused/);
});

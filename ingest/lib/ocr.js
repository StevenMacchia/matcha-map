// Local OCR for pop-up flyers and menu pictures (ocr-menus lane, 2026-12-01). docs/OCR-MENUS.md has the measurements.
//
// Engine: tesseract.js (WASM, runs in this process) with the English data shipped in node_modules/@tesseract.js-data/eng: no network call
// to load it, no cloud OCR, no model call of any kind. Pictures are read in memory and never written to disk; nothing read here is stored
// except the lines that pass the strict checks below (a date the extractor parses, a price shape, an item line).
//
// Shape of a reading: { lines: [{ text, conf, box: {x0,y0,x1,y1}, words: [{text, conf}] }], rows: [{ text, conf, y }], text, conf, ms }.
// rows are lines that share a baseline band joined left to right (a flyer's "SAT DEC 6" set in three boxes reads as one row).
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { findDates, refDate, menuFromText, parseAddress } from "./extract.js";
import { tzFor, STATES } from "./tz.js";
import { debug } from "./log.js";
import { FLAVORS, ITEMS } from "./menu-terms.js";
import { UA } from "./fetch.js";
import { flyerFields, compactFields, timeText } from "./flyer.js";
import { compactReading, rehydrate } from "./ocr-sample.js";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PIXELS = 60e6; // a picture bigger than this is not decoded at all
export const READ_PIXELS = 8e6; // what the reader is given at most
export const READ_TIMEOUT_MS = 30000; // one picture; the worker is restarted after a timeout
// The page segmentation mode used: 11 (sparse text) read every item name and price of the Saikō poster at 93-96%, where the default (3)
// merged the two columns and dropped prices into the wrong rows.
export const PSM = "11";
// Below this a line is not used for anything; a menu whose kept lines average below MENU_CONF is held for a person instead of shown.
export const LINE_CONF = 80;
export const MENU_CONF = 88;

// ---- engine ---------------------------------------------------------------------------------------------------------------------------------
let mods = null;
async function engine() {
  if (mods) return mods;
  const t = require("tesseract.js");
  let sharp = null;
  try { sharp = require("sharp"); } catch { sharp = null; } // optional: grey + upscale when it is there (it comes with wrangler)
  const langPath = path.join(path.dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int");
  mods = { t, sharp, langPath };
  return mods;
}
// True when the OCR packages are installed (a checkout that has not run `npm install` since tesseract.js was added has them missing).
export function ocrAvailable() {
  try { require.resolve("tesseract.js"); require.resolve("@tesseract.js-data/eng/package.json"); return true; } catch { return false; }
}

// One picture as the reader is given it: flattened onto white, at least 2000 px wide (small type reads better), at most READ_PIXELS in all
// (Kyo Matcha's 6000 px boards took 35 to 98 s a picture at full size), then one of the passes:
//   grey   greyscale, contrast stretched: dark type on a light ground (most menus)
//   blue   the blue channel alone: yellow or white type on green, and white type in a black pill, which grey loses (Mochi & Matcha Fest's
//          "SATURDAY, DECEMBER 5, 2026", Gifts of Grace's "SATURDAY DECEMBER 5TH" read only this way)
//   invert grey turned negative: light type on a dark ground
export const PASSES = ["grey", "blue", "invert"];
export const MENU_PASSES = ["grey", "blue"]; // blue only when grey gives no menu worth showing
export const FLYER_PASSES = ["grey", "blue", "invert"]; // in order, stopping at the first pass that reads a date
export async function prepare(buf, pass = "grey") {
  const { sharp } = await engine();
  if (!sharp) return buf;
  try {
    const img = sharp(buf, { limitInputPixels: MAX_PIXELS, animated: false });
    const m = await img.metadata();
    if (!m.width || !m.height) return buf;
    let k = Math.min(3, Math.max(1, 2000 / m.width));
    if (m.width * k * m.height * k > READ_PIXELS) k = Math.sqrt(READ_PIXELS / (m.width * m.height));
    const s = img.flatten({ background: "#ffffff" }).resize({ width: Math.max(1, Math.round(m.width * k)) });
    if (pass === "blue") return await s.extractChannel("blue").normalize().png().toBuffer();
    if (pass === "invert") return await s.greyscale().normalize().negate({ alpha: false }).png().toBuffer();
    return await s.greyscale().normalize().png().toBuffer();
  } catch { return buf; }
}

// Lines of several passes over one picture: where two lines cover the same place, the one read with more confidence stays.
export function mergeReadings(readings) {
  const all = readings.flatMap((r) => r.lines);
  const cover = (a, b) => { const cx = (a.box.x0 + a.box.x1) / 2, cy = (a.box.y0 + a.box.y1) / 2; return cx >= b.box.x0 && cx <= b.box.x1 && cy >= b.box.y0 && cy <= b.box.y1; };
  const keep = [];
  for (const l of all.sort((a, b) => b.conf - a.conf)) if (!keep.some((k) => cover(l, k) || cover(k, l))) keep.push(l);
  keep.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
  return { lines: keep, rows: rowsOf(keep), conf: Math.max(0, ...readings.map((r) => r.conf)) };
}

const cleanText = (s) => String(s || "").replace(/[“”„″"«»|{}\[\]<>~=_^`¢©®]+/g, " ").replace(/\s+/g, " ").trim();

// ---- per-word confidence (ocr-yield lane, 2026-12-05) ----------------------------------------------------------------------------------------
// A row's confidence used to be the mean of its lines, so a date read at 95 next to a flourish read at 40 ("✿ SAT DEC 5 ✿" -> "& SAT DEC 5 %")
// fell under LINE_CONF and was thrown away. Now a word read under JUNK_WORD is dropped from its row first when it is decoration: no letter
// or digit in it (anywhere in the row), or at either end of the row and four characters or fewer ("ee", "Qo", "WS", "sare"). A real word is
// never dropped (that would turn "at Blue Bottle" into "at Blue"): it stays and counts in the row's mean as before.
export const JUNK_WORD = 55;
const alnum = (w) => String(w.text).replace(/[^\p{L}\d]/gu, "");
const decor = (w) => w.conf < JUNK_WORD && (!alnum(w) || alnum(w).length <= 4);
// One row -> { text, conf } after the decoration is dropped (the row unchanged when its lines carry no words).
export function cleanRow(r) {
  const words = (r.lines || []).flatMap((l) => l.words || []).filter((w) => String(w.text || "").trim());
  if (!words.length) return { text: r.text, conf: r.conf };
  let list = words.filter((w) => !(w.conf < JUNK_WORD && !alnum(w)));
  // Peel short decoration off both ends repeatedly ("ee ✿ SAT DEC 5 Qo").
  while (list.length && decor(list[0])) list = list.slice(1);
  while (list.length && decor(list[list.length - 1])) list = list.slice(0, -1);
  const keep = list;
  if (!keep.length) return { text: "", conf: 0 };
  if (keep.length === words.length) return { text: r.text, conf: r.conf }; // nothing dropped: the row as read
  const chars = keep.reduce((n, w) => n + String(w.text).length, 0) || 1;
  return { text: cleanText(keep.map((w) => w.text).join(" ")), conf: Math.round(keep.reduce((n, w) => n + w.conf * String(w.text).length, 0) / chars) };
}
// The rows that pass LINE_CONF once decoration is dropped: [{ text, conf, lines, y }] with text and conf of the cleaned row.
export function usableRows(reading, minConf = LINE_CONF) {
  const out = [];
  for (const r of reading?.rows || []) {
    const c = cleanRow(r);
    if (c.conf >= minConf && c.text) out.push({ ...r, text: c.text, conf: c.conf });
  }
  return out;
}

// Tesseract's blocks -> lines and rows.
export function shapeReading(data) {
  const lines = [];
  for (const b of data?.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const text = cleanText(l.text);
    if (!text) continue;
    // size: the type size, top of the line to its baseline; the box height swings with descenders ("Cowgirl" 51, "Matcha Latte" 36) and so
    // does Tesseract's row height.
    const base = l.baseline && Number.isFinite(l.baseline.y0) ? Math.max(l.baseline.y0, l.baseline.y1 ?? l.baseline.y0) : null;
    const size = base != null && base > l.bbox.y0 && base <= l.bbox.y1 + 2 ? Math.round(base - l.bbox.y0) : (l.bbox.y1 - l.bbox.y0);
    lines.push({ text, conf: Math.round(l.confidence), box: l.bbox, size, words: (l.words || []).map((w) => ({ text: w.text, conf: Math.round(w.confidence) })) });
  }
  return { lines, rows: rowsOf(lines), conf: Math.round(data?.confidence || 0) };
}

// Lines whose vertical middles fall inside each other's band make one row, read left to right.
export function rowsOf(lines) {
  const sorted = [...lines].sort((a, b) => a.box.y0 - b.box.y0);
  const rows = [];
  for (const l of sorted) {
    const mid = (l.box.y0 + l.box.y1) / 2;
    const r = rows.find((x) => mid >= x.y0 && mid <= x.y1 && (x.y1 - x.y0) < 2.2 * (l.box.y1 - l.box.y0));
    if (r) { r.items.push(l); r.y0 = Math.min(r.y0, l.box.y0); r.y1 = Math.max(r.y1, l.box.y1); } else rows.push({ y0: l.box.y0, y1: l.box.y1, items: [l] });
  }
  return rows.map((r) => {
    const it = r.items.sort((a, b) => a.box.x0 - b.box.x0);
    const chars = it.reduce((n, l) => n + l.text.length, 0) || 1;
    return { text: it.map((l) => l.text).join(" "), conf: Math.round(it.reduce((n, l) => n + l.conf * l.text.length, 0) / chars), y: r.y0, lines: it };
  });
}

// createOcr() -> { read(buffer, {passes, until}) -> reading, close() }. One worker; close() ends it (a live worker keeps the process running).
export async function createOcr({ psm = PSM, timeoutMs = READ_TIMEOUT_MS } = {}) {
  const { t, langPath } = await engine();
  const start = async () => {
    const w = await t.createWorker("eng", 1, { langPath, cacheMethod: "none", gzip: true, logger: () => {}, errorHandler: () => {} });
    await w.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: "1", user_defined_dpi: "300" });
    return w;
  };
  let worker = await start();
  let closed = false;
  const once = async (input) => {
    let timer;
    return Promise.race([
      worker.recognize(input, {}, { text: true, blocks: true }),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("ocr timeout")), timeoutMs); }),
    ]).catch(async (e) => {
      if (e.message === "ocr timeout") { await worker.terminate().catch(() => {}); worker = closed ? null : await start(); curPsm = String(psm); }
      throw e;
    }).finally(() => clearTimeout(timer));
  };
  let curPsm = String(psm);
  const setPsm = async (p) => { p = String(p || psm); if (p !== curPsm && worker) { await worker.setParameters({ tessedit_pageseg_mode: p }); curPsm = p; } };
  return {
    // passes: which preprocessing passes to run, in order (PASSES); until(reading) -> true stops after a pass whose merged reading is enough.
    // plan (ocr-yield lane): [[pass, psm], ...] instead of passes, each step one pass read with one page segmentation mode; a step whose
    //   pass is "invert" or "blue" is skipped when the first step read no text at all and textless says so (a photo, not a flyer), except
    //   the invert step (light type on a dark photo).
    // bands: true re-reads the rows that look like a date, a time or a street but were read under LINE_CONF, each cut out of the picture on
    //   its own, upscaled and read as one line (psm 7); the better read of the row stays.
    // -> { lines, rows, text, conf, ms, passes: [names run], bands: n }; throws Error("ocr timeout") when one step takes longer than timeoutMs.
    async read(buf, { passes = ["grey"], plan = null, until = null, bands = false, textless = null } = {}) {
      const t0 = Date.now();
      const steps = plan || passes.map((p) => [p, psm]);
      const got = [], ran = [], prepared = new Map();
      let merged = null;
      for (const [p, ps] of steps) {
        if (got.length === 1 && textless && textless(got[0]) && p !== "invert") continue;
        if (!prepared.has(p)) prepared.set(p, await prepare(buf, p));
        await setPsm(ps);
        const out = await once(prepared.get(p));
        const r = shapeReading(out.data);
        for (const l of r.lines) l.pass = p;
        got.push(r); ran.push(String(ps) === String(psm) ? p : `${p}/${ps}`);
        merged = got.length === 1 ? got[0] : mergeReadings(got);
        if (until && until(merged)) break;
      }
      await setPsm(psm);
      let nb = 0;
      if (bands && merged) nb = await rereadBands(merged, prepared, once, setPsm);
      if (nb) merged = { ...merged, rows: rowsOf(merged.lines) };
      return { ...merged, text: merged.rows.map((x) => x.text).join("\n"), ms: Date.now() - t0, passes: ran, bands: nb, byPass: got.length > 1 ? got : null };
    },
    async close() { if (!closed) { closed = true; await worker?.terminate().catch(() => {}); } },
  };
}

// Text bands (ocr-yield lane): a row that looks like a date, a time or a street (digits, a month or a weekday, am/pm) but was read under
// LINE_CONF is cut out of the prepared picture it was read from (padded by half its height), upscaled to at least 64 px tall and read as one
// line (psm 7). When the band reads with more confidence, its words replace the row's lines. At most BAND_MAX bands a picture.
export const BAND_MAX = 6;
const BANDY = /\d|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b(?:am|pm)\b/i;
async function rereadBands(merged, prepared, once, setPsm) {
  const { sharp } = await engine();
  if (!sharp) return 0;
  const rows = merged.rows.map((r) => ({ r, c: cleanRow(r) })).filter(({ r, c }) => c.conf < LINE_CONF && c.conf >= 30 && BANDY.test(r.text) && r.lines.every((l) => prepared.has(l.pass || "grey"))).slice(0, BAND_MAX);
  if (!rows.length) return 0;
  let n = 0;
  await setPsm("7");
  try {
    for (const { r, c: before } of rows) {
      const pass = r.lines[0].pass || "grey";
      const buf = prepared.get(pass);
      const m = await sharp(buf).metadata();
      const x0 = Math.min(...r.lines.map((l) => l.box.x0)), x1 = Math.max(...r.lines.map((l) => l.box.x1));
      const y0 = Math.min(...r.lines.map((l) => l.box.y0)), y1 = Math.max(...r.lines.map((l) => l.box.y1));
      const pad = Math.round((y1 - y0) / 2);
      const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
      const width = Math.min(m.width - left, x1 - x0 + 2 * pad), height = Math.min(m.height - top, y1 - y0 + 2 * pad);
      if (width < 24 || height < 12) continue;
      const k = Math.min(4, Math.max(1, 64 / height));
      const band = await sharp(buf).extract({ left, top, width, height }).resize({ width: Math.round(width * k) }).png().toBuffer();
      const out = await once(band);
      const b = shapeReading(out.data);
      const words = b.lines.flatMap((l) => l.words);
      if (!words.length) continue;
      const text = cleanText(b.lines.map((l) => l.text).join(" "));
      const conf = Math.round(words.reduce((s, w) => s + w.conf * String(w.text).length, 0) / (words.reduce((s, w) => s + String(w.text).length, 0) || 1));
      if (conf <= before.conf || !text) continue;
      // The band's read replaces the row: one line over the row's box, with the band's words.
      const line = { text, conf, box: { x0, y0, x1, y1 }, size: r.lines[0].size, words, pass, band: true };
      for (const l of r.lines) { const i = merged.lines.indexOf(l); if (i >= 0) merged.lines.splice(i, 1); }
      merged.lines.push(line);
      n++;
    }
  } finally { await setPsm(null); }
  merged.lines.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
  return n;
}

// ---- getting a picture ----------------------------------------------------------------------------------------------------------------------
// The biggest useful size of a hosted picture: Squarespace ?format=, Wix /v1/fill/ crops, Shopify width.
export function bestImageUrl(u) {
  let s = String(u || "").replace(/&amp;/g, "&");
  if (/images\.squarespace-cdn\.com/.test(s)) s = s.replace(/\?.*$/, "") + "?format=1500w";
  // Wix: the original can be 10 MB or more; its own resizer gives a 2000 px copy of the same picture.
  const wix = /^https:\/\/static\.wixstatic\.com\/media\/([^/?#]+)/.exec(s);
  if (wix) s = `https://static.wixstatic.com/media/${wix[1]}/v1/fit/w_2000,h_2000,q_90/${wix[1].replace(/~mv2/, "")}`;
  if (/\/cdn\/shop\/|cdn\.shopify\.com/.test(s)) s = s.replace(/([?&])width=\d+/, "$1width=1600");
  return s;
}
const IMAGE_SIG = (b) => (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50) || (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") || b.subarray(0, 3).toString() === "GIF" || /ftyp(avif|heic|mif1)/.test(b.subarray(4, 12).toString());
// One picture into memory. fetcher: the project fetcher (robots.txt and the per-host pace for a site's own pictures); robots: false for a
// picture an official API handed us (a Graph media_url). -> { ok, bytes } | { ok: false, why }. Nothing is written to disk.
export async function getImage(url, { fetcher = null, robots = true, http = fetch, maxBytes = MAX_IMAGE_BYTES, timeoutMs = 20000 } = {}) {
  try {
    if (robots && fetcher && !(await fetcher.allowed(url))) return { ok: false, why: "robots" };
    if (fetcher) await fetcher.throttle(new URL(url).host);
    const res = await http(url, { headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5" }, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
    if (!res.ok) return { ok: false, why: `http ${res.status}` };
    if (+res.headers?.get?.("content-length") > maxBytes) return { ok: false, why: "too big" };
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > maxBytes) return { ok: false, why: "too big" };
    if (!IMAGE_SIG(bytes)) return { ok: false, why: "not an image" };
    return { ok: true, bytes };
  } catch (e) { return { ok: false, why: String(e.cause?.code || e.name || e.message || e).slice(0, 40) }; }
}

// ---- strict checks ----------------------------------------------------------------------------------------------------------------------------
// A price as menus print it: $8, $8.50, 8.50, 7.5, +1.5, +.75, +$1.00, 2,9€, 4€. A bare whole number is not a price (sizes, ounces, grams, a
// superscript cent that the reader dropped: Matcha House's "7.50" reads "7") unless a dot leader points at it ("LATTE ...... 7"), and nothing
// followed by oz, g, ml or % is.
export const PRICE_RE = /(?<![\w.$+€£])(\+?[$€£]\s?\d{1,3}(?:[.,]\d{1,2})?|\+?\d{1,2}[.,]\d{1,2}(?:\s?[€£])?|\+?\d{1,2}\s?[€£]|\+\.\d{2})(?![\d%]|\s?(?:oz|g|ml|lb|ct)\b)/gi;
export const priceShape = (s) => { PRICE_RE.lastIndex = 0; return PRICE_RE.test(String(s || "")); };
// -> "$8.50", "+$0.75", "€2.90"; null for a zero price. cur: the reading's currency when the token prints none.
export const normPrice = (p, cur = "$") => {
  const plus = /^\+/.test(p);
  const sym = /€/.test(p) ? "€" : /£/.test(p) ? "£" : /\$/.test(p) ? "$" : cur;
  let n = p.replace(/[+$€£\s]/g, "").replace(",", ".");
  if (/^\./.test(n)) n = "0" + n;
  if (/\.\d$/.test(n)) n += "0";
  if (!(+n > 0)) return null;
  return (plus ? "+" : "") + sym + n;
};
const LEADER = /(?:\.{3,}|…+|_{3,})\s*(\d{1,2}(?:[.,]\d{1,2})?)(?![\d.,])/g;

// A word as a person reads it: letters with at most one inner apostrophe, hyphen or ampersand, no digits, no case flips inside
// ("OacMilk" fails), a vowel, and not five consonants in a row unless the word is on the menu vocabulary ("Rlkdjf" fails).
const VOCAB = new Set([...FLAVORS, ...ITEMS].flatMap((e) => e.split("|")).flatMap((e) => e.split(" ")).concat(["matcha", "latte", "tea", "hojicha", "iced", "hot", "cold", "foam", "milk", "oat", "cream", "syrup", "add-on", "seasonal", "special"])
  .filter((w) => !/^(?:and|or|of|the|with|a|an|x)$/.test(w)));
export function wordOk(w) {
  const s = w.replace(/^[^\p{L}]+|[^\p{L}.!]+$/gu, "").replace(/[.!]$/, "");
  if (!s) return false;
  if (/^(?:&|\+|x|w\/|or|of|de|la|le|a|i)$/i.test(s)) return true;
  if (!/^\p{L}[\p{L}'’&-]*$/u.test(s)) return false;
  if (s.length === 1) return /^[aAI&]$/.test(s);
  if (/\p{Ll}\p{Lu}/u.test(s.slice(1)) && !/^(?:Mc|Mac)/.test(s)) return false; // OacMilk
  if (!/[aeiouyāēīōūéèàüöäAEIOUYĀĒĪŌŪÉÈÀÜÖÄ]/.test(s)) return false;
  if (/[^aeiouyāēīōūéèàüöä'’&-]{5,}/i.test(s) && !VOCAB.has(s.toLowerCase())) return false;
  return true;
}
const STOP_NAME = /^(?:menu|our menu|drinks?|matcha|coffee|tea|teas|food|sweets|desserts?|pastries|snacks|add[\s-]?ons?|extras?|toppings?|milk options?|milks?|milk alternatives?|sizes?|sweetness(?: level)?|hot|iced|cold|specials?|seasonal(?: specials?| drinks?| menu)?|signature(?: drinks?)?|limited time(?: only)?|new|new items?|best ?seller|non[\s-]?dairy|dairy free|vegan|gluten free|ask us|thank you|follow us|order here|scan me|price|prices|small|medium|large|regular|reg|short|tall|grande|kids?|mini|sm|lg|oz|organic|ceremonial grade|other|others|origin of matcha)$/i;
// A heading: a plural menu word at the end ("ICED MATCHA LATTES", "HOT DRINKS", "MILK OPTIONS").
const HEADING = /\b(?:lattes|drinks|options|add[\s-]?ons|teas|specials|beverages|favorites|classics|sweets|treats|desserts|bites|pastries|menu|selections?|steamers|refreshers|sodas|frappes|floats|parfaits|teas)$/i;
// Words that open a description or an aside, never an item: "Starting at", "Choice of", "Available in", "Our matcha ...".
const DESC_START = /^(?:starting|starts|choice|choose|available|our|served|made|comes?|topped|includes?|upgrade|all|any|please|ask|sweetened|try|add|like|enjoy|remove|perfect|great|get|make|with|for|in|on|at|by|to|this|these|each|every|we|you|your|housemade|house-made|homemade)\b/i;
// An unpriced line ending in an ingredient is a description line ("Pumpkin Pie Syrup" under "Pumpkin Pie Matcha").
const INGREDIENT_END = /\b(?:syrup|pur[eé]e|drizzle|filling|powder|paste|sauce|zest)$/i;
const CONNECTOR_END = /\s(?:with|w\/|and|&|of|or|a|an|the|in|on|for|to|de|la|y)$/i;
const MILK_WORDS = /\b(?:oat|soy|almond|coconut|macadamia|whole|skim|lactose|dairy|2%)\b/gi;
// A food or drink noun that ends a complete name: "O-Matcha" + "Cappuccino" stay two items, "Classic Cowgirl" + "Matcha Latte" make one.
export const NOUN_END = /(?:latte|lattes|tea|matcha|lemonade|soda|chai|frapp[eé]|float|cake|cookie|roll|mochi|parfait|ice|cream|coffee|americano|cortado|espresso|cappuccino|macchiato|matchiato|refresher|brew|cloud|boba|danish|croissant|tonic|milk|scone|shot|water|special)$/i;

// A token that is decoration the reader turned into letters: "ee", "oo", "(YY)", "1 J", "000", "4", a lone capital.
const junkToken = (w) => {
  const s = w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "");
  if (!s) return true;
  if (!/\p{L}/u.test(s)) return true;
  if (/^[\p{Ll}]{1,3}$/u.test(s) && !/^(?:of|or|and|de|la|le|w|x|oz)$/.test(s)) return true;
  if (/^\p{Lu}$/u.test(s) && !/^[AI]$/.test(s)) return true;
  if (/^(\p{L})\1+$/u.test(s)) return true; // "YY", "OOO"
  if (/\(|\)/.test(w) && s.length <= 3) return true;
  return false;
};
const capW = (w) => /^[\p{Lu}&+]/u.test(w) || /^(?:of|and|with|w\/|de|la|le|or|x|a|the|on|in|y)$/i.test(w);
// Is a piece of a line an item name? -> the cleaned name or null. lower: the piece is set in a bigger type than the body text, so an
// all-lower-case name ("matcha latte" on Jin Jin's board) may pass when it is short and a menu word.
export function nameOf(text, { lower = false } = {}) {
  const toks = cleanText(text).replace(PRICE_RE, " ").split(" ").filter(Boolean);
  while (toks.length && junkToken(toks[0])) toks.shift();
  while (toks.length && junkToken(toks[toks.length - 1])) toks.pop();
  let t = toks.join(" ").replace(/^[\s\-–—•·*+.:;,'’!?()/\\]+|[\s\-–—•·*+:;,'’(/\\.]+$/g, "").trim();
  if (/^[^(]*\)$/.test(t)) t = t.slice(0, -1).trim();
  if (lower && /^[\p{Ll}\s'’&-]+$/u.test(t) && t.split(" ").length <= 5 && vocabHit(t)) t = t.replace(/(^|[\s-])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(Of|And|With|Or|The|On|In)\b/g, (w) => w.toLowerCase());
  // "Matcha Cold Foam iced", "Matcha Latte iced/hot": a capitalised name followed by up to three lower-case serving words keeps the name.
  const ws0 = t.split(" ");
  const k = ws0.findIndex((w) => !capW(w));
  if (k >= 1 && ws0.length - k <= 3 && ws0.slice(k).every((w) => /^[\p{Ll}/]+$/u.test(w))) t = ws0.slice(0, k).join(" ");
  if (t.length < 3 || t.length > 48 || !/\p{L}{3}/u.test(t)) return null;
  const words = t.split(" ");
  if (words.length > 7) return null;
  if (!words.every(wordOk)) return null;
  if (!/^[\p{Lu}0-9+]/u.test(t)) return null; // descriptions start lower case ("milk of choice, ...")
  if (/[,;:]/.test(t) || /[.!?]$/.test(t)) return null;
  if (words.filter(capW).length < words.length) return null; // Title Case or ALL CAPS only
  if (STOP_NAME.test(t) || HEADING.test(t) || DESC_START.test(t)) return null;
  if ((t.match(MILK_WORDS) || []).length >= 3) return null; // "Oat Soy Macadamia Nut Almond Coconut": a list of milks
  return t;
}
const tidyName = (s) => (s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/(^|[\s(&/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(Of|And|With|Or|The|On|In)\b/g, (w) => w.toLowerCase()) : s);
const vocabHit = (s) => s.toLowerCase().split(/[\s-]+/).some((w) => VOCAB.has(w));

// The confidence of a name: the mean and the lowest of the reader's word confidences for the words the name kept (a junk glyph beside it
// does not count).
function nameConf(name, line) {
  const keep = new Set(name.toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\d]/gu, "")).filter(Boolean));
  const ws = (line.words || []).filter((w) => keep.has(String(w.text).toLowerCase().replace(/[^\p{L}\d]/gu, "")));
  if (!ws.length) return { mean: line.conf, min: line.conf };
  return { mean: Math.round(ws.reduce((s, w) => s + w.conf, 0) / ws.length), min: Math.min(...ws.map((w) => w.conf)) };
}
export const NAME_WORD_MIN = 70;
const SIZE_TOKEN = /^(?:[SMLR]|sm|md|lg|reg|small|medium|large|regular|hot|iced|cold|ice|12\s?oz|16\s?oz|20\s?oz|24\s?oz|\d{2}\s?oz|\(\d{2}\s?oz\)|[o0]z:?|\d{1,2}\s?[o0]z:?|half gallon|\/|or|and)$/i;
// ref: the middle of the last line of a name (a two-line name measures its price from its second line).
const ofBox = (b, size, ref = null) => { const h = Math.max(8, size || b.y1 - b.y0); return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, h, cy: (b.y0 + b.y1) / 2, cx: (b.x0 + b.x1) / 2, ref: ref ?? b.y0 + h / 2 }; };

// Lines -> menu items {name, price, note}.
//  1. Each line is cut at its prices. The text before a price is that price's name; more prices with only size marks between them ("M $5.50
//     L $6.00", "$6.5 / $6.8") stay together as one price. "starting at $7.75" is a price ("from $7.75"), not a name.
//  2. Two name lines stacked tight in one column make one name ("Classic Cowgirl" / "Matcha Latte"), unless the first already ends in a food
//     or drink noun, or three or more lines are stacked that tight (a list).
//  3. A name with no price takes the nearest free price on its row or below it (within five of its line heights), never across another
//     name, never from a column to its left. Prices found on another row are kept only when the menu sets them at the same offset every
//     time (Saikō: just under each name, right side); otherwise those names keep no price.
//  4. Without a price a name stays only when it is two words or more, a menu word (matcha, latte, flavours), read at MENU_CONF, not a
//     collab credit ("PAVLO x MATCHA HOUSE") and not set much bigger than the other names (a title).
export function menuFromReading(reading, { minConf = LINE_CONF } = {}) {
  const L0 = (reading?.lines || []).filter((l) => l.conf >= 50);
  const all = L0.map((l) => l.text).join(" ");
  const cur = /€/.test(all) ? "€" : /£/.test(all) ? "£" : "$";
  const bodyH = (() => { const hs = L0.filter((l) => l.conf >= minConf).map((l) => l.size).sort((a, b) => a - b); return hs[Math.floor(hs.length / 2)] || 0; })();
  let names = [];
  const prices = [];
  for (const l of L0) {
    const text = l.text.replace(LEADER, (m, n) => ` ${cur}${n}`);
    const ms = [...text.matchAll(PRICE_RE)];
    const pieces = [];
    let from = 0;
    for (const m of ms) { pieces.push({ text: text.slice(from, m.index), price: normPrice(m[1], cur) }); from = m.index + m[0].length; }
    pieces.push({ text: text.slice(from), price: null });
    const lower = bodyH && l.size >= 1.3 * bodyH;
    let cur_ = null; // the name or loose price group the next size-marked price joins
    for (const p of pieces) {
      const bare = p.text.trim().split(/\s+/).filter(Boolean);
      const sizeOnly = bare.every((w) => SIZE_TOKEN.test(w) || junkToken(w));
      const fromWord = /^(?:starting at|starts at|start at|from|only)$/i.test(p.text.trim());
      if (p.price && cur_ && (sizeOnly || !bare.length)) { if (!cur_.prices.includes(p.price)) cur_.prices.push(p.price); continue; }
      const n = fromWord ? null : nameOf(p.text, { lower });
      if (n) {
        const c = nameConf(n, l);
        if (c.min >= NAME_WORD_MIN && c.mean >= minConf) { cur_ = { name: n, line: l, b: ofBox(l.box, l.size), prices: p.price ? [p.price] : [], conf: c.mean, from: false }; names.push(cur_); continue; }
      }
      if (p.price && l.conf >= minConf - 15 && (fromWord || p.text.replace(/[^\p{L}]/gu, "").length < 4 || sizeOnly)) {
        cur_ = { line: l, b: ofBox(l.box, l.size), prices: [p.price], from: fromWord, used: false };
        prices.push(cur_);
      } else cur_ = null;
    }
  }
  // A line printed three times or more is a description or a label ("Iced Ceremonial Matcha" under each of Matcha Darlin's six drinks), and
  // smaller type right under a bigger name is that name's description ("Pumpkin Pie Syrup" under "Pumpkin Pie Matcha").
  // (the repetition is counted after two-line names are joined: "Matcha Latte" is the second line of four of Matcha Darlin's names).
  const under = (a, b) => b.b.y0 > a.b.y0 && b.b.y0 - a.b.y1 < 1.6 * a.b.h && b.b.h < 0.8 * a.b.h && b.b.x0 < a.b.x1 && b.b.x1 > a.b.x0;
  names = names.filter((b) => !names.some((a) => a !== b && under(a, b)));
  // 2. Two-line names.
  // The gap is measured from the first line's baseline (its top plus its type size): a box bottom sits lower when the line has a descender
  // ("Classic Cowgirl" stacked as tight as "Banana Bread" but its box ended 15 px lower).
  const tight = (a, b) => b.b.y0 > a.b.y0 && b.b.y0 - (a.b.y0 + a.b.h) < 0.9 * a.b.h && (Math.abs(b.b.x0 - a.b.x0) < 1.2 * a.b.h || Math.abs(b.b.cx - a.b.cx) < 1.5 * a.b.h) && b.b.h / a.b.h > 0.75 && b.b.h / a.b.h < 1.33;
  names.sort((a, b) => a.b.y0 - b.b.y0);
  const merged = new Set();
  for (const a of names) {
    if (merged.has(a) || a.prices.length) continue;
    const below = names.filter((b) => b !== a && !merged.has(b) && tight(a, b));
    if (below.length !== 1) continue;
    const b = below[0];
    if (names.some((z) => z !== a && tight(z, a)) || names.some((z) => z !== b && tight(b, z))) continue; // a list of three or more
    if (NOUN_END.test(a.name) && !CONNECTOR_END.test(a.name)) continue;
    // A list that prints a price on each row is one item a row ("Cherry Almond +$.75" over "Butterscotch +$.75" on Redhawks' board).
    const rowPriced = (x) => prices.some((p) => Math.abs(p.b.cy - x.b.cy) < 0.6 * x.b.h) || L0.some((l) => l !== x.line && priceShape(l.text) && Math.abs((l.box.y0 + l.box.y1) / 2 - x.b.cy) < 0.6 * x.b.h);
    if (rowPriced(a) || rowPriced(b)) continue;
    if (/^\s*[+•·*▪◦‣–-]\s/.test(b.line.text)) continue; // a bullet starts a new item ("+ Cherry Almond" / "+ Butterscotch")
    const name = `${a.name} ${b.name}`;
    if (name.length > 48) continue;
    a.name = name; a.prices = b.prices; a.conf = Math.min(a.conf, b.conf);
    a.b = ofBox({ x0: Math.min(a.b.x0, b.b.x0), y0: a.b.y0, x1: Math.max(a.b.x1, b.b.x1), y1: b.b.y1 }, a.b.h, b.b.ref);
    merged.add(b);
  }
  names = names.filter((n) => !merged.has(n) && !CONNECTOR_END.test(n.name));
  const count = new Map();
  for (const n of names) count.set(n.name.toLowerCase(), (count.get(n.name.toLowerCase()) || 0) + 1);
  names = names.filter((n) => count.get(n.name.toLowerCase()) < 3);
  // A title (type much bigger than the other names: "MAISON MATCHA" across the top) is not an item and must not shadow the prices under it.
  const sizes = names.map((n) => n.b.h).sort((a, b) => a - b);
  const medS = sizes[Math.floor(sizes.length / 2)] || 0;
  if (names.length >= 4) names = names.filter((n) => n.b.h <= 1.6 * medS);
  // 3. Pair the rest with prices.
  const pairs = [];
  for (const n of names) {
    if (n.prices.length) continue;
    const h = n.b.h;
    for (const p of prices) {
      const dy = p.b.cy - n.b.ref;
      if (dy < -0.6 * h || dy > 5 * h) continue;
      if (p.b.x1 < n.b.x0) continue; // a price to the left belongs to another column
      const between = (o) => o !== n && o.b.cy > n.b.y0 + h && o.b.cy < p.b.cy - 0.5 * h && o.b.x0 < p.b.x1 && o.b.x1 > n.b.x0;
      const beside = (o) => o !== n && o.b.x0 >= n.b.x1 && o.b.x1 <= p.b.x0 + h && o.b.y1 > n.b.y0 && o.b.y0 < p.b.y1;
      if (names.some((o) => between(o) || beside(o))) continue;
      // A price belongs to the text on its own row when another line there sits between it and the name, or in the name's column
      // (Redhawks: "Dirty Latte" took the "$6.5" printed beside "MATCHA*" under it; "Mac Lemonade" the "$3.5" beside "CATALYTE").
      // (Only item-like lines: a capital first and no comma. Saikō prints its price beside the name's lower-case description.)
      const rowText = (l) => l !== p.line && l !== n.line && /\p{L}{3}/u.test(l.text) && /^[^\p{Ll}]*\p{Lu}/u.test(l.text) && !l.text.includes(",") && Math.abs((l.box.y0 + l.box.y1) / 2 - p.b.cy) < 0.5 * p.b.h;
      if (L0.some((l) => rowText(l) && ((l.box.x0 >= n.b.x1 - 2 && l.box.x1 <= p.b.x0 + 2) || (l.box.x0 < n.b.x1 && l.box.x1 > n.b.x0)))) continue;
      const crossRow = Math.abs(dy) > 0.6 * h;
      // A one-word name takes a price on its own row only (Zen Cha's headings "Purposeful", "Minimal" sit over a row of prices).
      if (crossRow && n.name.split(" ").length < 2) continue;
      // A price that does not sit under the name must not sit under another name either (Magick's Pink Dream, on the same row as the Cold
      // Brew prices in the next column).
      if (!(p.b.x0 < n.b.x1 && p.b.x1 > n.b.x0) && names.some((o) => o !== n && o.b.x0 <= p.b.x1 && o.b.x1 >= p.b.x0 && o.b.cy < p.b.cy && p.b.cy - o.b.cy < 3 * o.b.h)) continue;
      pairs.push({ n, p, dy, d: Math.abs(dy) * 3 + Math.max(0, p.b.x0 - n.b.x1) / 10, cross: Math.abs(dy) > 0.6 * h, r: dy / h });
    }
  }
  const taken = [];
  for (const pr of pairs.sort((a, b) => a.d - b.d)) if (!pr.n.prices.length && !pr.p.used) { pr.p.used = true; pr.n.prices = pr.p.prices.map((x) => (pr.p.from ? `from ${x}` : x)); pr.n.pair = pr; taken.push(pr); }
  const cross = taken.filter((x) => x.cross).map((x) => x.r).sort((a, b) => a - b);
  const consistent = cross.length >= 2 && cross[cross.length - 1] - cross[0] <= 1.5;
  if (!consistent) for (const pr of taken) if (pr.cross) pr.n.prices = [];
  // A price more than five times the menu's median (or under a fifth of it, add-ons with + aside) is a misread ("7,7 €" read "77 €").
  const val = (s) => +String(s).replace(/^from /, "").replace(/[^\d.]/g, "");
  const vals = names.flatMap((n) => n.prices.filter((x) => !/^\+/.test(x)).map(val)).filter((v) => v > 0).sort((a, b) => a - b);
  const med = vals[Math.floor(vals.length / 2)] || 0;
  // An add-on ("+") over three times the median is a misread too ("+$2.00" read "+$52.00" on 40lbs Coffee's board).
  if (vals.length >= 3) for (const n of names) n.prices = n.prices.filter((x) => (/^\+/.test(x) ? val(x) <= 3 * med : val(x) <= 5 * med && val(x) >= med / 5));
  // 4. Keep.
  const nh = names.map((n) => n.b.h).sort((a, b) => a - b);
  const medH = nh[Math.floor(nh.length / 2)] || 0;
  const items = [], seen = new Set();
  for (const n of names.sort((a, b) => a.b.y0 - b.b.y0 || a.b.x0 - b.b.x0)) {
    const price = n.prices.length ? n.prices.join(" / ") : null;
    if (!price && INGREDIENT_END.test(n.name)) continue;
    if (!price && !(vocabHit(n.name) && n.conf >= MENU_CONF && n.name.split(" ").length >= 2 && !/\sx\s/i.test(n.name) && !(medH && n.b.h > 1.6 * medH))) continue;
    const name = tidyName(n.name);
    const k = name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ name, price, note: null, conf: n.conf });
  }
  const conf = items.length ? Math.round(items.reduce((s, x) => s + x.conf, 0) / items.length) : 0;
  return { items: items.map(({ conf: _c, ...x }) => x), conf, priced: items.filter((x) => x.price).length, currency: cur };
}

// A menu worth showing: three items or more and the kept lines average MENU_CONF. Otherwise { review: why } for a person.
export function judgeMenu(m) {
  if (!m || m.items.length < 3) return { ok: false, why: `${m?.items.length || 0} items pass the check` };
  if (m.conf < MENU_CONF) return { ok: false, review: true, why: `line confidence ${m.conf} under ${MENU_CONF}` };
  if (!m.items.some((x) => /matcha|hojicha|latte|tea\b|chai|cha\b/i.test(x.name))) return { ok: false, review: true, why: "no matcha, tea or latte item read" };
  return { ok: true };
}

// Dates printed on a picture: explicit dates only (a month and day, or 12/6), from rows read at LINE_CONF or better, whose date words
// themselves were read at 80 or better. Relative words ("this Saturday") on a picture are never used: a flyer has no date to resolve them against.
// ref: {y, mo, d} the post's day (refDate). -> [{ row, dates: [{y,mo,d,inferred}], conf }]
// The reader's usual slips next to a month name, put right before any date is read: "December ist" -> "December 1st", "Dec l2" -> "Dec 12",
// "Dec 1O" -> "Dec 10", "2O26" -> "2026". Nothing else is changed.
const MON_RE = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
export function fixDigits(s) {
  return String(s || "")
    .replace(new RegExp(`\\b${MON_RE}\\.?\\s+[Il|i](st)\\b`, "gi"), "$1 1$2")
    .replace(new RegExp(`\\b${MON_RE}\\.?\\s+[Il|]([0-9])`, "gi"), "$1 1$2")
    .replace(new RegExp(`\\b${MON_RE}\\.?\\s+([0-9])[Oo]\\b`, "gi"), "$1 $20")
    .replace(/\b2[Oo](2\d)\b/g, "20$1");
}
// Date lists and ranges as flyers print them, put in the shapes the extractor's findDates reads (ocr-yield lane):
//   "12/6-12/9" -> "12/6-9" (a range inside one month; across months the two dates stay two dates)
//   "Dec 3, 10 and 17", "DEC 5TH, 6TH & 7TH" -> "Dec 3, Dec 10 and Dec 17" (every day of a list gets its month)
//   "Sat Dec 5 | Sun Dec 6" reads as is (the bar is cleaned to a space), "Dec 6 & 7" and "Dec 5-6" read as is.
export function normalizeDates(s) {
  return String(s || "")
    .replace(new RegExp(`\\b${MON_RE}(\\.?)(\\d{1,2}(?:st|nd|rd|th)?)\\b`, "gi"), (m, mon, dot, d) => `${mon}${dot} ${d}`) // "DEC12" -> "DEC 12"
    .replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})\s*[-–—]\s*(\d{1,2})\/(\d{1,2})(?![\d/])/g, (m, a, b, c, d) => (a === c && +d > +b ? `${a}/${b}-${d}` : `${a}/${b} & ${c}/${d}`))
    .replace(new RegExp(`\\b${MON_RE}\\.?\\s+(\\d{1,2}(?:st|nd|rd|th)?)((?:\\s*,\\s*\\d{1,2}(?:st|nd|rd|th)?)+)(\\s*,?\\s*(?:&|and|\\+)\\s*)(\\d{1,2}(?:st|nd|rd|th)?)\\b`, "gi"),
      (m, mon, d1, mid, sep, dn) => `${mon} ${d1}${mid.replace(/(\d{1,2}(?:st|nd|rd|th)?)/gi, `${mon} $1`)}${sep}${mon} ${dn}`);
}
const WEEKDAY_RE = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|s|n|nes|r|rs|urday|sday|nesday)?\.?\b/gi;
const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
export const DATE_WORD_MIN = 70;
// Dates printed on a picture: explicit dates only (a month and day, or 12/6), from rows read at LINE_CONF or better whose date words were
// read at DATE_WORD_MIN or better. When the row also prints a weekday ("SATURDAY, DECEMBER 5, 2026") the date must fall on it, or the row is
// not used (a misread digit nearly always breaks that). Relative words ("this Saturday") on a picture are never used: a flyer has no date to
// resolve them against. ref: {y, mo, d} the post's day (refDate). -> [{ row, dates: [{y,mo,d,inferred}], conf, weekday: true|false }]
export function datesFromReading(reading, ref, opts = {}) {
  // Several passes: each is read on its own and the dates are joined (a merged picture can lose a row one pass read whole).
  if (reading?.byPass) {
    const seen = new Set(), all = [];
    for (const r of [reading, ...reading.byPass]) for (const d of datesFromReading({ rows: r.rows }, ref, opts)) {
      const k = d.dates.map((x) => `${x.y}-${x.mo}-${x.d}`).join() + "|" + d.row;
      if (!seen.has(k)) { seen.add(k); all.push(d); }
    }
    return all;
  }
  const { minConf = LINE_CONF } = opts;
  const out = [];
  for (const r of usableRows(reading, minConf)) {
    const text = normalizeDates(fixDigits(r.text));
    const found = findDates(text, ref).filter((g) => ["md", "dm", "num"].includes(g.kind));
    if (!found.length) continue;
    const words = r.lines.flatMap((l) => l.words || []).map((w) => ({ ...w, t: fixDigits(w.text).replace(/[^\p{L}\d/]/gu, "").toLowerCase() }));
    const days = [...text.matchAll(WEEKDAY_RE)].map((m) => DOW[m[1].toLowerCase()]);
    let checked = false;
    const ok = found.filter((g) => {
      const span = text.slice(g.start, g.end).split(/\s+/).map((x) => x.replace(/[^\p{L}\d/]/gu, "").toLowerCase()).filter((x) => /\d|\p{L}{3}/u.test(x));
      if (!span.every((s) => { const w = words.find((x) => x.t && (x.t === s || x.t.includes(s) || s.includes(x.t)) && x.t.length > 1); return !w || w.conf >= DATE_WORD_MIN; })) return false;
      if (!days.length) return true;
      const d0 = g.dates[0];
      const dow = new Date(Date.UTC(d0.y, d0.mo - 1, d0.d)).getUTCDay();
      checked = true;
      return days.includes(dow);
    });
    // A printed year more than a year before or two after the post's is a misread ("2026" read "2086" on an Eventbrite flyer).
    const dates = ok.flatMap((g) => g.dates).filter((d) => d.inferred || (d.y >= ref.y - 1 && d.y <= ref.y + 2));
    if (dates.length) out.push({ row: text, dates, conf: r.conf, weekday: checked });
  }
  return out;
}

// The text handed to the extractor: the rows read at LINE_CONF or better, in reading order, with fixDigits applied. Noise rows never reach it.
export function trustedText(reading, minConf = LINE_CONF, ref = null) {
  const rows = usableRows(reading, minConf).filter((r) => /\p{L}{2}|\d/u.test(r.text)).map((r) => fixDigits(r.text));
  // A date row another pass read whole joins the text, so the extractor sees the date this module checked.
  if (ref && reading?.byPass) for (const d of datesFromReading(reading, ref)) if (!rows.includes(d.row)) rows.push(d.row);
  return rows.join("\n");
}

// ---- post pictures inside the Graph read (rung 2) ---------------------------------------------------------------------------------------------
// The full business_discovery read (ingest/adapters/instagram-graph.js MEDIA_FULL) already returns each post's media_url (a video's
// thumbnail_url). A post whose caption announces a pop-up but names no explicit date often prints the date on the picture. That picture is read
// here in memory (never saved, never shown) and the text that passes the checks goes to the extractor as raw.ocr_text, with
// raw.validation = "ocr" when the date comes from the picture. No Graph call is made here: the picture is fetched from the address Graph
// already gave, and the light read (no picture fields) is never read. The run's time and picture caps hold however many accounts are read.
// ocr-yield lane, 2026-12-05: every picture post is read (no caption gate), each carousel picture too, and a picture read once is never
// read again: its text is kept in the local sample (ingest/lib/ocr-sample.js, 14 days) and replayed from there. So a run reads only the new
// pictures since the last run, and the caps below bind only on a backlog (the first runs after this change, or a burst of new posts).
export const POST_OCR = {
  runMs: 180000, // OCR time the account reads of one watch run may spend (download plus reading); measured 2026-12-05: 5.4 s a picture on average
  perRun: 60, // pictures read in one run
  perAccount: 25, // posts read from one account's answer, newest first (the full read returns 25)
  perPost: 6, // pictures read from one carousel
  maxAgeDays: 30, // older posts are history: their flyers print days gone by
  idleMs: 4000, // the reader is closed this long after its last picture (a live worker keeps the process running)
};
// The steps a flyer is read with: grey with sparse text (psm 11, the menus' mode), grey as one column of text of any size (psm 4, which
// keeps a poster's lines whole where 11 cuts them), then the blue channel and the negative (light type on a dark or coloured ground).
// Reading stops once a date and a place are read; a picture whose first step reads no text (a photo) goes on to the negative only.
export const FLYER_PLAN = [["grey", "11"], ["grey", "4"], ["blue", "11"], ["invert", "11"]];
export const textless = (r) => (r?.lines || []).flatMap((l) => l.words || []).filter((w) => w.conf >= 60).map((w) => String(w.text).replace(/[^\p{L}\d]/gu, "")).join("").length < 6;
// Caption words that say "this post is about a pop-up" or point at the picture for details. A superset of ingest/lib/write.js POPUP_INTENT.
export const FLYER_HINT = /pop[\s-]?ups?\b|popping up|\bmarkets?\b|\bvendors?\b|\bbooth\b|\bstand\b|\bcart\b|\bfair\b|\bbazaar\b|\bfest(?:ival)?\b|catch us|find us|come (?:see|find|visit|say hi to) us|we['’]?ll be (?:at|there|back|popping)|we['’]?re (?:back|popping|coming|heading)|see you (?:at|there|this|next|on|soon)|\bserving\b|\bslinging\b|\bpouring\b|(?:swing|stop|come) by|\bjoin us\b|save the date|mark your calendars?|(?:details|info|dates?|times?|location) (?:on|in|below|above)|(?:see|check(?: out)?) (?:the )?(?:flyer|poster|graphic|pic|photo|image|slide)|\bflyer\b|upcoming|this (?:weekend|week|sat(?:urday)?|sun(?:day)?|fri(?:day)?)|next (?:weekend|week)|tomorrow|tonight/i;
// A recap of a past day: the picture is of that day, not of a date to come.
export const RECAP = /thank(?:s| you)(?: so much)? (?:to )?(?:everyone|all|y['’]?all|for (?:coming|stopping|a |an |such|the support))|what a (?:day|weekend|turnout|night)|\byesterday\b|last (?:night|weekend|week)|\brecap\b|sold out (?:today|yesterday|in)/i;
const EXPLICIT = ["md", "dm", "num"];

// Why a post's pictures are read, or null. now: Date; ref: {y,mo,d} the post's day. Since 2026-12-05 every picture post is read (the
// caption gate is gone: a caption that says only "see flyer", or nothing about a pop-up, often sits under a flyer that prints everything).
// Not read: a video (Graph gives only its thumbnail, a frame), a post with no picture address (the light read), a post over maxAgeDays old.
//   DATE_AND_MENU  the caption prints no explicit date: the picture's date, time, place, brand and drinks (validation "ocr" for its date)
//   CAPTION_DATED  the caption prints its date: the picture's time, place, brand and drinks fill what the caption leaves out
//   RECAP          a thank-you or a recap: read for the sample, its dates are never used
export function postOcrReason(item, { now = new Date(), ref = null, maxAgeDays = POST_OCR.maxAgeDays } = {}) {
  if (!imagesOf(item).length || !item.published_at || item.media_type === "VIDEO") return null;
  const age = now.getTime() - Date.parse(item.published_at);
  if (!(age >= -86400000 && age <= maxAgeDays * 86400000)) return null;
  const cap = String(item.text || "");
  if (RECAP.test(cap)) return RECAP_POST;
  if (findDates(cap, ref || refDate(item.published_at, "America/New_York")).some((g) => EXPLICIT.includes(g.kind))) return MENU_HINT.test(cap) && !menuFromText(cap).length ? MENU_ONLY : CAPTION_DATED;
  return DATE_AND_MENU;
}
export const DATE_AND_MENU = "pop-up post, no date in the caption";
export const MENU_ONLY = "pop-up post that points at a menu it does not list";
export const PLACE_ONLY = "post whose caption names its date but no place of its own";
export const CAPTION_DATED = "post whose caption names its date";
export const RECAP_POST = "a recap or a thank-you";
// The pictures of a post: a carousel's photos (raw.images, the full read's children), else its one picture.
export const imagesOf = (item) => (Array.isArray(item?.images) && item.images.length ? item.images : item?.image_url ? [item.image_url] : []);

// Round 4, the hashtag harvest (ingest/lib/hashtags.js): why a hashtag post's picture is read, or null. The harvest has already kept only matcha
// posts with a brand and a US place, and dropped recaps (pastNote). placeSoft: the place came from a hashtag or the account's home, not the caption.
//   no explicit date in the caption -> DATE_AND_MENU (date, place and drinks; validation "ocr" when the date is the picture's)
//   a date, but a soft place        -> PLACE_ONLY (the venue or street the picture prints)
//   a date and a place, menu pointer -> MENU_ONLY
// Since 2026-12-05 every hashtag photo post is read too, the same way (postOcrReason); placeSoft only names the reason.
export function hashtagOcrReason(item, { now = new Date(), ref = null, maxAgeDays = POST_OCR.maxAgeDays, placeSoft = false } = {}) {
  const r = postOcrReason(item, { now, ref, maxAgeDays });
  if (r === CAPTION_DATED && placeSoft && !parseAddress(String(item.text || ""))) return PLACE_ONLY;
  return r;
}

// The place a picture prints, from the rows read at LINE_CONF or better (digit slips fixed): a street address (the extractor's parseAddress, on
// a capitalised copy of an all-caps row: "2454 SOUTH BERETANIA STREET"), a Utah-style grid address ("125 W 7200 S"), a "City, ST 12345" row,
// or a venue line led by @, "at", "location:" or "where:". The next row joins when it carries the city and state. -> { line, address?, city?,
// state?, zip?, venue? } or null. The line is what the picture prints; nothing is looked up.
const GRID = /\b\d{1,5}\s?[NSEW]\.?\s+\d{1,5}\s?[NSEW]\b/;
const CITY_ST_ZIP = /\b([A-Z][A-Za-z'-]+(?:\s[A-Z][A-Za-z'-]+){0,3})[.,]?\s+([A-Z]{2})\.?\s+(\d{5})\b/;
const VENUE_LEAD = /^\s*(?:@\s+|at\s+|location\s*[:\-]\s*|where\s*[:\-]\s*|venue\s*[:\-]\s*)([A-Za-z][\w'’&.\-]*(?:\s+[A-Za-z0-9&][\w'’&.\-]*){0,5})/i;
const NOT_VENUE = /^(?:\d|noon|midnight|night|the door|your|our|my|home|work|least|most|all|any|once|first|last|this|next|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b)/i;
// (a two-letter state after a comma or before a ZIP stays capital: "DURHAM, NC 27701" -> "Durham, NC 27701")
const titleCase = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/(,\s*|\s)([A-Z][a-z])\b(?=\.?\s*(?:\d{5}|,|$))/g, (m, a, st) => (STATES.includes(st.toUpperCase()) ? a + st.toUpperCase() : m)) : s);
export function placeFromReading(reading, minConf = LINE_CONF) {
  // A row ends at its ZIP code: anything after it is the next column or decoration ("... CA 92802 sare" on the Ponderosa flyer).
  const cutZip = (s) => { const m = CITY_ST_ZIP.exec(titleCase(s)); return m ? s.slice(0, m.index + m[0].length) : s; };
  const rows = usableRows(reading, minConf).filter((r) => /\p{L}{2}/u.test(r.text)).map((r) => cutZip(fixDigits(r.text).replace(/\s+/g, " ").trim()));
  const withNext = (i) => (rows[i + 1] && CITY_ST_ZIP.test(titleCase(rows[i + 1])) ? `${rows[i].replace(/[,\s]+$/, "")}, ${rows[i + 1]}` : rows[i]);
  for (let i = 0; i < rows.length; i++) {
    const a = parseAddress(titleCase(rows[i]));
    if (a) { const line = a.city ? rows[i] : withNext(i); const b = parseAddress(titleCase(line)) || a; return { line, address: b.address, city: b.city || undefined, state: b.state || undefined, zip: b.zip || undefined }; }
    if (GRID.test(rows[i])) { const line = withNext(i); const m = CITY_ST_ZIP.exec(titleCase(line)); return { line, ...(m ? { city: m[1], state: m[2], zip: m[3] } : {}) }; }
  }
  for (const row of rows) { const m = CITY_ST_ZIP.exec(titleCase(row)); if (m) return { line: row, city: m[1], state: m[2], zip: m[3] }; }
  for (const row of rows) { const m = VENUE_LEAD.exec(row); if (m && !NOT_VENUE.test(m[1]) && m[1].replace(/[^\p{L}]/gu, "").length >= 4) return { line: row, venue: m[1].trim() }; }
  return null;
}
// Caption words that point at a menu: "menu", "drinks", "flavors", "what we're serving", "swipe".
export const MENU_HINT = /\bmenus?\b|\bdrinks?\b|\bflavou?rs?\b|\bspecials?\b|\blineup\b|what we['’]?(?:re| will be| ll be) (?:serving|pouring|making|bringing)|\bswipe\b/i;

// The drinks and food a pop-up flyer prints, in the event schema's menu shape: lower case, at most 8, each at most 40 characters. Only names
// that pass menuFromReading's checks; three or more of them, read at MENU_CONF on average, one a matcha, tea or drink word. -> string[] ([] when not).
export function eventMenuFromReading(reading) {
  const m = menuFromReading(reading);
  // Three names or more: two read off product labels ("Tea Blend", "Tea Time" on Dream Tea NYC's tins) are not a pop-up's drinks.
  if (m.items.length < 3 || m.conf < MENU_CONF) return [];
  const names = [...new Set(m.items.map((x) => x.name.toLowerCase().replace(/\s+/g, " ").trim()).filter((n) => n.length <= 40))];
  if (!names.some((n) => /matcha|hojicha|houjicha|latte|tea\b|chai|lemonade|soda|tonic|cold brew|coffee|boba|float/.test(n))) return [];
  return names.slice(0, 8);
}

// What a post's pictures gave, put on the raw item (changed in place). f: flyerFields; readings: the pictures' readings; reason: postOcrReason's.
//   raw.ocr_fields  every field with the row that printed it (flyer.js compactFields)
//   raw.ocr_text    the trusted rows (date rows other passes read whole included)
//   raw.ocr_place   the first place line (legacy shape: a street, a grid address, "City, ST 12345" or a venue lead), when the caption has no street
//   raw.ocr_menu    the drinks the picture prints
//   raw.validation  "ocr", with raw.ocr {dates, rows, weekday, passes, quotes}, only when the caption prints no explicit date, the post is not
//                   a recap or a sale, and the flyer prints a date that passed the checks (validate.js then needs a printed place too)
//   raw.ocr_stage   {images, text, date, time, place, brand, menu} for the counters
export function applyFlyer(it, f, { reason, readings = [], ref = null } = {}) {
  const cap = String(it.text || "");
  it.ocr_fields = compactFields(f);
  const text = readings.map((r) => trustedText(r, LINE_CONF, ref)).filter(Boolean).join("\n");
  if (text) it.ocr_text = text;
  if (!parseAddress(cap)) { for (const r of readings) { const p = placeFromReading(r); if (p) { it.ocr_place = p.line; break; } } }
  if (f.menu.length && !it.ocr_menu) it.ocr_menu = f.menu;
  const days = f.dates.map((d) => d.day);
  if (days.length && reason === DATE_AND_MENU) {
    it.validation = "ocr";
    it.ocr = { dates: days, rows: [...new Set(f.dates.map((d) => d.row))], weekday: f.dates.some((d) => d.weekday), passes: [...new Set(readings.flatMap((r) => r.passes || []))], quotes: Object.fromEntries(f.dates.filter((d) => d.quote).map((d) => [d.day, d.quote])) };
  }
  it.ocr_stage = { images: readings.length, text: f.rows.length > 0, date: days.length > 0, time: f.times.length > 0, place: !!(f.venue || f.address || f.city), brand: !!f.brand && f.brand.how !== "posting account", menu: f.menu.length > 0 };
  return it;
}

// The sample key of a post's picture: its shortcode and the picture's place in a carousel.
export const pictureKey = (it, i = 0) => `${shortcodeOf(it.source_url || it.posts?.instagram) || String(it.source_url || "").slice(-40)}#${i}`;
const shortcodeOf = (u) => /instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/.exec(u || "")?.[1] || null;

// createPostOcr({ limits, http, now, makeOcr, sample }) -> { apply(items, source, {reasonOf, from}), stats, close() }. One per watch run
// (ctx.postOcr), one per hashtag harvest. sample: ocr-sample.js openSample(), or null for none (tests): a picture it holds is replayed, not
// read again, and every picture read is added to it (text and word confidences only).
export function createPostOcr({ limits = {}, http = fetch, now = () => new Date(), makeOcr = createOcr, sample = null, index = undefined } = {}) {
  const L = { ...POST_OCR, ...limits };
  const stats = { considered: 0, posts: 0, images: 0, cached: 0, read: 0, text: 0, dated: 0, timed: 0, places: 0, brands: 0, menus: 0, failed: 0, capped: 0, unavailable: 0, ms: 0, byFrom: {} };
  // busy: an apply is running. The idle close never ends the reader under a read (before 2026-12-05 the timer of one account's apply could
  // fire inside the next account's read and terminate the worker mid-picture).
  let ocr = null, opening = null, timer = null, busy = 0;
  const open = async () => { if (ocr) return ocr; opening ||= makeOcr().then((o) => { ocr = o; opening = null; return o; }); return opening; };
  const close = async () => { clearTimeout(timer); timer = null; const o = ocr || (opening && (await opening)); ocr = null; opening = null; if (o) await o.close(); };
  const idle = () => { clearTimeout(timer); timer = setTimeout(() => { if (!busy) close().catch(() => {}); }, L.idleMs); };
  const count = (from, k) => { const o = (stats.byFrom[from] ||= {}); o[k] = (o[k] || 0) + 1; };
  const api = {
    stats,
    close,
    // items: RawItem[] from mapBusinessDiscovery or the hashtag harvest (changed in place). source: the source row (its home city and state give
    // the date's zone; its handle and brand are the posting account). reasonOf: why to read a picture (postOcrReason by default). from:
    // "account:<handle>" or "tag:<tag>", for the counters and the sample.
    async apply(items, source = {}, opts = {}) {
      clearTimeout(timer); timer = null;
      busy++;
      try { return await api._apply(items, source, opts); } finally { busy--; idle(); }
    },
    async _apply(items, source = {}, { reasonOf = null, from = null, account = undefined } = {}) {
      const at = now();
      const tz = tzFor({ state: source.home_state, city: source.home_city }) || "America/New_York";
      const fromKey = from || (source.instagram ? `account:${String(source.instagram).toLowerCase()}` : "unknown");
      const picks = items.map((it) => ({ it, ref: it.published_at ? refDate(it.published_at, tz) : null }))
        .map((x) => ({ ...x, reason: (reasonOf || postOcrReason)(x.it, { now: at, ref: x.ref, maxAgeDays: L.maxAgeDays }) })).filter((x) => x.reason)
        .sort((a, b) => String(b.it.published_at).localeCompare(String(a.it.published_at)));
      stats.considered += picks.length;
      if (!picks.length) return items;
      if (!ocrAvailable()) { stats.unavailable += picks.length; return items; }
      const acct = account !== undefined ? account : source.instagram ? { handle: source.instagram, name: source.brand || null } : null;
      for (const { it, ref, reason } of picks.slice(0, L.perAccount)) {
        const urls = imagesOf(it).slice(0, L.perPost);
        const readings = [];
        let capped = false;
        for (let i = 0; i < urls.length; i++) {
          const key = pictureKey(it, i);
          const hit = sample?.get(key);
          if (hit?.reading) { readings.push(rehydrate(hit.reading)); stats.cached++; stats.images++; continue; }
          if (stats.read >= L.perRun || stats.ms >= L.runMs) { capped = true; break; }
          const t0 = Date.now();
          try {
            // A Graph media_url: the address an official API handed us (robots.txt does not apply); read into memory only, never kept.
            const g = await getImage(urls[i], { robots: false, http, timeoutMs: 15000 });
            if (!g.ok) { stats.failed++; count(fromKey, "failed"); debug("post ocr fetch", it.source_url, g.why); continue; }
            const o = await open();
            const r = await o.read(g.bytes, { plan: FLYER_PLAN, until: (x) => datesFromReading(x, ref).length > 0 && !!placeFromReading(x), bands: true, textless });
            stats.read++; stats.images++; count(fromKey, "read");
            readings.push(r);
            sample?.put({ key, permalink: it.source_url, child: i, from: fromKey, handle: it.handle || source.instagram || null, timestamp: it.published_at || null, media_type: it.media_type || null, caption: String(it.text || "").slice(0, 2200), source: { id: source.id || null, brand: source.brand || null, home_city: source.home_city || null, home_state: source.home_state || null, instagram: source.instagram || null }, account: acct, reason, ms: r.ms, passes: r.passes, bands: r.bands || 0, reading: compactReading(r) });
          } catch (e) { stats.failed++; count(fromKey, "failed"); debug("post ocr failed", it.source_url, e.message); } finally { stats.ms += Date.now() - t0; }
        }
        if (capped) { stats.capped++; count(fromKey, "capped"); }
        if (!readings.length) continue;
        stats.posts++;
        const f = flyerFields(readings, { ref, caption: it.text, published_at: it.published_at, tz, account: acct, index });
        applyFlyer(it, f, { reason, readings, ref });
        const s = it.ocr_stage;
        if (s.text) { stats.text++; count(fromKey, "text"); }
        if (s.date) { stats.dated++; count(fromKey, "date"); }
        if (s.time) { stats.timed++; count(fromKey, "time"); }
        if (s.place) { stats.places++; count(fromKey, "place"); }
        if (s.brand) { stats.brands++; count(fromKey, "brand"); }
        if (s.menu) { stats.menus++; count(fromKey, "menu"); }
        debug("post ocr", fromKey, it.source_url, s.date ? `dated ${f.dates.map((d) => d.day).join(",")}` : "no date", f.venue ? `venue ${f.venue.name}` : "", f.address ? `street ${f.address.address}` : "", f.times.length ? `time ${timeText(f.times[0])}` : "", f.menu.length ? `menu ${f.menu.join(", ")}` : "");
      }
      idle();
      return items;
    },
  };
  return api;
}

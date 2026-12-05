// Phone screenshots of Instagram stories (docs/STORY-MENTIONS.md, "The tray"). A story screenshot carries the posting account at the top
// left (avatar, handle, and the story's age: "5h", "23m", "1d") over the story picture; at the bottom is the reply bar. This module finds
// the header, reads it, and cuts the story picture out for the flyer reader. No network; the picture is only ever in memory.
import { createOcr } from "./ocr.js";
import { nameKey } from "./flyer.js";

export const STORY_RATIO = 1.7; // height / width at or above this: a phone screenshot (a story is 9:16, 1.78; a modern phone 2.1 to 2.2)
export const HEADER_BAND = [0.025, 0.14]; // the band, as fractions of the height, that holds the avatar, the handle and the age
export const FOOT_CUT = 0.1; // the reply bar at the bottom, cut off the flyer
const UNIT = { m: 60e3, h: 3600e3, d: 86400e3, w: 7 * 86400e3 };
const HANDLE = /^[a-z0-9._]{3,30}$/;

// "5h" -> 5 hours in ms; "just now" -> 0; anything else null.
export function ageMs(tok, prev = "") {
  const t = String(tok || "").toLowerCase();
  if (t === "now" && /^just$/i.test(prev)) return 0;
  const m = /^(\d{1,2})([mhdw])$/.exec(t);
  return m ? +m[1] * UNIT[m[2]] : null;
}
const clean = (w) => String(w || "").replace(/^[^a-z0-9._]+|[^a-z0-9._]+$/gi, "");

// The rows of the header band -> { handle, age, age_ms, row } or null. The handle is the handle-shaped word just before the age (a verified
// badge or a dot may sit between them); a row with no age is not a story header.
export function parseHeader(rows) {
  for (const r of rows || []) {
    const words = String(r.text || r || "").split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const a = ageMs(clean(words[i]), clean(words[i - 1]));
      if (a == null) continue;
      for (let j = i - 1 - (a === 0 && clean(words[i]).toLowerCase() === "now" ? 1 : 0); j >= 0 && j >= i - 3; j--) {
        const raw = clean(words[j]), h = raw.toLowerCase();
        // Instagram prints handles in lower case: a word in capitals ("SATURDAY 3D") is flyer type, not a header.
        if (/[A-Z]/.test(raw) && raw === raw.toUpperCase()) continue;
        if (HANDLE.test(h) && /[a-z]/.test(h) && h !== "just") return { handle: h, age: clean(words[i]).toLowerCase(), age_ms: a, row: String(r.text || r).trim().slice(0, 120) };
      }
    }
  }
  return null;
}

let sharpMod = null;
const sharpOf = async () => (sharpMod ||= (await import("sharp")).default);

// bytes -> { story, width, height, header (the band, upscaled, PNG) | null, flyer (the story picture without header and reply bar, PNG) | null }.
// Not a phone shape: story false, and the caller reads the whole picture.
export async function splitStory(bytes) {
  const sharp = await sharpOf();
  const img = sharp(bytes, { failOn: "none" }).rotate();
  const m = await img.metadata();
  const width = m.autoOrient?.width || m.width, height = m.autoOrient?.height || m.height;
  if (!width || !height) throw new Error("not a picture");
  if (height / width < STORY_RATIO) return { story: false, width, height, header: null, flyer: null };
  const top = Math.round(height * HEADER_BAND[0]), bandH = Math.round(height * (HEADER_BAND[1] - HEADER_BAND[0]));
  const header = await sharp(bytes, { failOn: "none" }).rotate().extract({ left: 0, top, width, height: bandH }).resize({ width: Math.min(2400, width * 2) }).png().toBuffer();
  const fTop = top + bandH, fH = Math.round(height * (1 - FOOT_CUT)) - fTop;
  const flyer = await sharp(bytes, { failOn: "none" }).rotate().extract({ left: 0, top: fTop, width, height: fH }).png().toBuffer();
  return { story: true, width, height, header, flyer };
}

// A reader for header bands, with its own OCR worker (closed with close()). read(band) -> the header or null; light type on a dark story
// is read from the negative when the grey pass finds no header.
export function createHeaderReader({ makeOcr = createOcr } = {}) {
  let ocr = null;
  return {
    async read(band) {
      ocr ||= await makeOcr({ psm: "11" });
      const r = await ocr.read(band, { plan: [["grey", "11"], ["invert", "11"], ["grey", "6"]], until: (x) => !!parseHeader(x.rows) });
      return parseHeader(r.rows) || null;
    },
    async close() { if (ocr) await ocr.close(); ocr = null; },
  };
}

// Handles as OCR may read them: case, dots and underscores, and the letters it confuses (l, i, 1; o, 0).
export const loose = (h) => String(h || "").toLowerCase().replace(/[._]/g, "").replace(/[1i|]/g, "l").replace(/0/g, "o");

// A header's handle -> { handle, by } against data/sources.json, the watch list and the roster: the exact handle, then the handle read
// loosely (one account only), then an account whose name is that word (one account only); null when none matches.
export function matchAccount(token, { sources = [], wl = { accounts: [] }, roster = { accounts: [] } } = {}) {
  const t = String(token || "").replace(/^@/, "").toLowerCase();
  if (!t) return null;
  const rows = [
    ...sources.filter((s) => s.instagram).map((s) => ({ handle: String(s.instagram).toLowerCase(), name: s.brand })),
    ...wl.accounts.filter((a) => a.platform === "instagram").map((a) => ({ handle: a.handle.toLowerCase(), name: a.name })),
    ...roster.accounts.filter((r) => (r.platform || "instagram") === "instagram" && !String(r.handle).includes("-")).map((r) => ({ handle: r.handle, name: r.name })),
  ];
  if (rows.some((r) => r.handle === t)) return { handle: t, by: "handle" };
  const uniq = (list) => [...new Set(list.map((r) => r.handle))];
  const byLoose = uniq(rows.filter((r) => loose(r.handle) === loose(t)));
  if (byLoose.length === 1) return { handle: byLoose[0], by: "handle, read loosely" };
  const key = nameKey(t).replace(/ /g, "");
  const byName = key.length >= 4 ? uniq(rows.filter((r) => r.name && loose(nameKey(r.name).replace(/ /g, "")) === loose(key))) : [];
  if (byName.length === 1) return { handle: byName[0], by: "name" };
  return null;
}

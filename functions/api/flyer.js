// POST /api/flyer: "Send us a pop-up flyer and it goes on the map" (the /add/ page). multipart/form-data with one or more pictures in
// `files` (at most FLYER_MAX_FILES, each at most 8 MB: a flyer, a post or a phone screenshot of a story) and optional `handle`, `url` and
// `note`; `company` is the honeypot. Each picture is kept as flyer:<id> in the INTAKE namespace (30 days) with the form's fields as its
// metadata; ingest/mentions.js reads it (functions/api/flyers.js) through the same OCR and write path as a story mention, as via "intake",
// and then deletes the picture. Nothing here is published: an event is written unconfirmed until the picture prints a date and a place
// or a moderator validates it. 10 sends per IP a day.
import { kvOf, json, withinLimit, methodNot, NOT_SET_UP } from "../_lib/http.js";
import { normHandle, str, isUrl, makeId } from "../_lib/validate.js";
import { FLYER, FLYER_TTL, FLYER_MAX_FILES, FLYER_MAX_BYTES, FLYER_MAX_TOTAL, FLYER_DAILY, imageType } from "../_lib/mentions.js";

export const THANKS = "Thank you. Mattie will read the flyer and put it on the map.";

export async function onRequestPost({ request, env }) {
  const kv = kvOf(env);
  if (!kv) return json({ error: NOT_SET_UP }, 503);
  if (Number(request.headers.get("content-length") || 0) > FLYER_MAX_TOTAL) return json({ error: "That is too much in one go. Send fewer pictures." }, 413);
  if (!/^multipart\/form-data/i.test(request.headers.get("content-type") || "")) return json({ error: "Send the pictures as a form." }, 400);
  let form;
  try { form = await request.formData(); } catch { return json({ error: "Hmm, that did not go through. Reload and try again." }, 400); }
  if (str(form.get("company"))) return json({ ok: true, stored: 0, message: THANKS }); // the honeypot: look like success, keep nothing
  const files = form.getAll("files").filter((f) => f && typeof f === "object" && typeof f.arrayBuffer === "function");
  if (!files.length) return json({ ok: false, errors: { files: "Add a picture of the flyer." } }, 422);
  if (files.length > FLYER_MAX_FILES) return json({ ok: false, errors: { files: `At most ${FLYER_MAX_FILES} pictures at once.` } }, 422);
  const handleRaw = str(form.get("handle"), 200), urlRaw = str(form.get("url"), 400);
  const handle = handleRaw ? normHandle(handleRaw) : "";
  if (handleRaw && !handle) return json({ ok: false, errors: { handle: "That does not look like a handle." } }, 422);
  if (urlRaw && !isUrl(urlRaw)) return json({ ok: false, errors: { url: "That link does not look right." } }, 422);
  const pics = [];
  for (const f of files) {
    if (f.size > FLYER_MAX_BYTES) return json({ ok: false, errors: { files: "Each picture must be under 8 MB." } }, 422);
    const bytes = await f.arrayBuffer();
    const type = imageType(bytes);
    if (!type) return json({ ok: false, errors: { files: "Only pictures, please (JPEG, PNG, WebP or HEIC)." } }, 422);
    pics.push({ bytes, type, name: str(f.name || "", 80) });
  }
  if (!(await withinLimit(kv, request, "flyer", FLYER_DAILY))) return json({ error: "That is plenty for today. Come back tomorrow." }, 429);
  const batch = makeId(), at = new Date().toISOString(), note = str(form.get("note"), 300);
  const ids = [];
  for (const [i, p] of pics.entries()) {
    const id = makeId();
    // KV metadata is at most 1024 bytes: the fields are capped above (handle 30, url 400, note 300).
    const metadata = { at, batch, n: i, type: p.type, size: p.bytes.byteLength, name: p.name.slice(0, 60), handle: handle || null, url: urlRaw || null, note: note || null };
    await kv.put(FLYER + id, p.bytes, { expirationTtl: FLYER_TTL, metadata });
    ids.push(id);
  }
  return json({ ok: true, stored: ids.length, batch, message: THANKS });
}
export const onRequest = ({ request, env }) => (request.method === "POST" ? onRequestPost({ request, env }) : methodNot("POST"));

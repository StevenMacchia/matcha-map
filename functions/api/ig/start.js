// /api/ig/start: the "Connect your Instagram" button (site/connect/, docs/CONNECT.md). GET sends the brand to Instagram's own login and
// consent page (Business Login for Instagram, scope instagram_business_basic) with a signed state that is good for ten minutes.
// Instagram sends the brand back to /api/ig/callback. Environment (Pages secrets): INSTAGRAM_APP_ID, IG_STATE_SECRET.
import { methodNot } from "../../_lib/http.js";
import { signState, authorizeUrl, go, back } from "../../_lib/ig.js";

export async function onRequestGet({ request, env }) {
  if (!env || !env.INSTAGRAM_APP_ID || !env.IG_STATE_SECRET) return back(request, { error: "setup" });
  return go(authorizeUrl({ appId: env.INSTAGRAM_APP_ID, state: await signState(env.IG_STATE_SECRET) }));
}

export const onRequest = (ctx) => (ctx.request.method === "GET" ? onRequestGet(ctx) : methodNot("GET"));

import { authenticate } from "../../_lib/auth.js";
import { checkMutation, clearCookieHeader, json } from "../../_lib/http.js";

export async function onRequestPost({ request, env }) {
  const originError = checkMutation(request);
  if (originError) return originError;
  const auth = await authenticate(request, env);
  if (auth.response && (auth.response.status === 503 || request.headers.has("X-Moneta-User"))) return auth.response;
  if (auth.tokenHash) {
    try {
      if (new URL(request.url).searchParams.get("all") === "1" && auth.user) await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(auth.user.id).run();
      else await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(auth.tokenHash).run();
    } catch (error) {
      console.error("Could not invalidate session during sign-out.");
      return json({ error: "Could not sign out. Please try again." }, 503);
    }
  }
  return json({ ok: true }, 200, { "set-cookie": clearCookieHeader() });
}

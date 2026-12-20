import {configured} from "../../_lib/factor.js";
import { authenticate } from "../../_lib/auth.js";
import { json } from "../../_lib/http.js";
export async function onRequestGet({request,env}){
  const auth=await authenticate(request,env);
  if(auth.response)return auth.response;
  const owner=auth.user.id;
  const {results}=await env.DB.prepare("SELECT expires_at AS expires,token_hash=? AS current FROM sessions WHERE user_id=? AND expires_at>unixepoch() ORDER BY current DESC,expires DESC").bind(auth.tokenHash,owner).all();
  const account=await env.DB.prepare("SELECT verified_at FROM users WHERE id=?").bind(owner).first();
  const factor=await env.DB.prepare("SELECT 1 FROM authenticators WHERE user_id=?").bind(owner).first();
  return json({configured:configured(env),factor:!!factor,sessions:results,verified:!!account.verified_at});
}

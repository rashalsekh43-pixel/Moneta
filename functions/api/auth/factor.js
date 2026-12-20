import {Secret} from "otpauth";
import {authenticate,verifyPassword,sha256,randomHex} from "../../_lib/auth.js";
import {configured,consume,seal,step} from "../../_lib/factor.js";
import {json,fail,readJson,checkMutation} from "../../_lib/http.js";

export async function onRequestPost({env,request}){
  const denied=checkMutation(request);
  if(denied)return denied;
  const auth=await authenticate(request,env);
  if(auth.response)return auth.response;
  if(!configured(env))return fail("Authenticator setup is unavailable.",503);
  const {data,error}=await readJson(request);
  if(error)return error;
  const id=auth.user.id;
  const limit=await env.DB.prepare(`INSERT INTO api_rate_limits VALUES(?,1,?)
    ON CONFLICT(rate_key) DO UPDATE SET request_count=CASE WHEN window_started_at=excluded.window_started_at THEN request_count+1 ELSE 1 END,
    window_started_at=excluded.window_started_at RETURNING request_count`).bind("factor:"+id,Math.floor(Date.now()/900000)).first();
  if(limit.request_count>10)return fail("Try again in 15 minutes.",429);
  if(data.action==="setup")return json({secret:new Secret({size:20}).base32,recovery:randomHex(16)});
  const user=await env.DB.prepare("SELECT password_hash,password_salt FROM users WHERE id=?").bind(id).first();
  if(typeof data.password!=="string"||data.password.length>128||!await verifyPassword(data.password,user.password_salt,user.password_hash))return fail("Incorrect password.",403);
  let change;
  if(data.action==="enable"){
    if(!/^[A-Z2-7]{32}$/.test(data.secret)||!/^[a-f0-9]{32}$/.test(data.recovery))return fail("Restart setup.");
    const value=step(data.secret,data.code);
    if(value===null)return fail("Check your authenticator code.");
    change=env.DB.prepare("INSERT OR IGNORE INTO authenticators SELECT id,?,?,? FROM users WHERE id=? AND password_hash=?")
      .bind(await seal(env,id,data.secret),await sha256(data.recovery),value,id,user.password_hash);
  }else if(data.action==="disable"){
    const row=await env.DB.prepare("SELECT * FROM authenticators WHERE user_id=?").bind(id).first();
    if(!row||!await consume(env,row,data.code))return fail("Use a fresh code or your recovery code.");
    change=env.DB.prepare("DELETE FROM authenticators WHERE user_id=? AND sealed=?").bind(id,row.sealed);
  }else return fail("Choose a valid operation.");
  const [result]=await env.DB.batch([change,env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>? AND changes()=1").bind(id,auth.tokenHash)]);
  return result.meta.changes?json({ok:true}):fail("Account changed. Refresh to check the current state.",409);
}

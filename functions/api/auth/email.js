import {authenticate,passwordHash,passwordSalt,randomHex,sha256} from "../../_lib/auth.js";
import {checkMutation,fail,json,readJson} from "../../_lib/http.js";
import {email,validPassword} from "../../_lib/validation.js";

export async function onRequestGet({env}){
  return json({enabled:Boolean(env.RESEND_API_KEY&&env.MAIL_FROM)});
}
export async function onRequestPost({request,env,waitUntil}){
  const denied=checkMutation(request);
  if(denied) return denied;
  if(!env.RESEND_API_KEY||!env.MAIL_FROM) return fail("Email delivery is not configured.",503);
  const {data,error}=await readJson(request);
  if(error) return error;
  const {purpose,code,password}=data;
  if(!["reset","verify"].includes(purpose)) return fail("Unknown action.");
  const verify=purpose==="verify";
  const auth=verify?await authenticate(request,env):null;
  if(auth?.response) return auth.response;
  const address=verify?auth.user.email:email(data.email);
  if(!address) return fail("Enter a valid email address.");
  const db=env.DB;
  const now=Math.floor(Date.now()/1000);
  for(const [key,limit] of [["ip:"+ (request.headers.get("cf-connecting-ip")||"local"),30],["address:"+address,code?12:4]]){
    const row=await db.prepare(`INSERT INTO api_rate_limits VALUES(?,1,?)
      ON CONFLICT(rate_key) DO UPDATE SET request_count=CASE WHEN window_started_at=excluded.window_started_at THEN request_count+1 ELSE 1 END,
      window_started_at=excluded.window_started_at RETURNING request_count`).bind("mail:"+await sha256(key+(code?":use":":request")),Math.floor(now/900)*900).first();
    if(row.request_count>limit) return fail("Please try again in 15 minutes.",429);
  }
  const user=await db.prepare("SELECT id FROM users WHERE email=?").bind(address).first();
  if(!code){
    if(user) waitUntil((async()=>{
      const token=randomHex(16);
      await db.prepare(`INSERT INTO email_actions VALUES(?,?,?,?) ON CONFLICT(user_id,purpose)
        DO UPDATE SET digest=excluded.digest,expires=excluded.expires`).bind(user.id,purpose,await sha256(token),now+900).run();
      const response=await fetch("https://api.resend.com/emails",{
        method:"POST",headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({from:env.MAIL_FROM,to:[address],subject:verify?"Verify your Moneta email":"Reset your Moneta password",
          text:"Your single-use Moneta code expires in 15 minutes. Never share it. If you did not request this, ignore this email.\n\n"+token})
      });
      if(!response.ok) console.error("Email delivery failed.");
    })().catch(()=>console.error("Email delivery unavailable.")));
    return json({ok:true});
  }
  const invalid=()=>fail("Invalid or expired code.");
  if(!user || typeof code!=="string" || !/^[a-f0-9]{32}$/.test(code)) return invalid();
  const digest=await sha256(code);
  const condition="WHERE id=? AND email=? AND EXISTS(SELECT 1 FROM email_actions WHERE user_id=users.id AND purpose=? AND digest=? AND expires>unixepoch())";
  const bind=[user.id,address,purpose,digest];
  if(!verify&&!validPassword(password)) return fail("Use 10 to 128 characters.");
  const salt=passwordSalt();
  const update=verify?db.prepare("UPDATE users SET verified_at=unixepoch() "+condition).bind(...bind):
    db.prepare("UPDATE users SET password_hash=?,password_salt=? "+condition).bind(await passwordHash(password,salt),salt,...bind);
  const [result]=await db.batch([update,verify?
    db.prepare("DELETE FROM email_actions WHERE user_id=? AND digest=?").bind(user.id,digest):
    db.prepare("DELETE FROM sessions WHERE user_id=? AND changes()=1").bind(user.id)]);
  return result.meta.changes?json({ok:true}):invalid();
}

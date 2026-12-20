import {authenticate} from "../_lib/auth.js";
import {checkMutation,fail,json,readJson} from "../_lib/http.js";
import {amountCents,text,validDate} from "../_lib/validation.js";

export async function onRequest({request,env}) {
  const denied = checkMutation(request);
  if (denied) return denied;
  const auth = await authenticate(request,env);
  if (auth.response) return auth.response;
  const query = (sql,...args) => env.DB.prepare(sql).bind(auth.user.id,...args);
  if(request.method==="POST"){
    const {data:d,error}=await readJson(request);
    if(error) return error;
    if(d.action==="create"){
      const name=text(d.name,40);
      if(!name || !["Bank","Cash","Savings","Credit card","Digital wallet","Other"].includes(d.kind)
        || !/^#[a-f0-9]{6}$/i.test(d.color) || !Number.isFinite(d.opening) || Math.abs(d.opening)>1e10) return fail("Check account details.");
      const r=await query("INSERT OR IGNORE INTO wallets(user_id,id,name,kind,opening,color) VALUES(?,?,?,?,?,?)",crypto.randomUUID(),name,d.kind,Math.round(d.opening*100),d.color).run();
      if(!r.meta.changes) return fail("Choose a different account name.");
    } else if(d.action==="archive" && typeof d.id==="string"){
      await query("UPDATE wallets SET archived=1-archived WHERE user_id=? AND id=?",d.id).run();
    } else if(d.action==="transfer"){
      if(!amountCents(d.amount)||!validDate(d.day)||d.source===d.destination||!/^([a-f0-9-]{36})$/.test(d.id)) return fail("Check transfer details.");
      for(const id of [d.source,d.destination]){
        if(id!=="" && (typeof id!=="string" || !await query("SELECT id FROM wallets WHERE user_id=? AND id=? AND archived=0",id).first())) return fail("Choose active accounts.");
      }
      await query("INSERT OR IGNORE INTO transfers(user_id,id,source,destination,cents,day) VALUES(?,?,?,?,?,?)",d.id,d.source,d.destination,amountCents(d.amount),d.day).run();
    } else return fail("Invalid action.");
  } else if(request.method!=="GET") return fail("Unsupported method",405);
  const list=async sql=>(await query(sql)).all();
  const [wallets,transfers,history,trackers]=await Promise.all([
    list("SELECT id,name,kind,opening,color,archived FROM wallets WHERE user_id=? ORDER BY rowid"),
    list("SELECT id,source,destination,cents,day FROM transfers WHERE user_id=? ORDER BY day DESC"),
    list("SELECT goal,delta,recorded FROM goal_history WHERE user_id=? ORDER BY rowid DESC"),
    list("SELECT id,title,kind,details,revision FROM trackers WHERE user_id=? ORDER BY rowid DESC")
  ]);
  return json({wallets:wallets.results,transfers:transfers.results,history:history.results,trackers:trackers.results.map(t=>({...t,details:JSON.parse(t.details)}))});
}

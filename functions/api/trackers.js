import {authenticate} from "../_lib/auth.js";
import {checkMutation,fail,json,readJson} from "../_lib/http.js";
import {text,validDate} from "../_lib/validation.js";

const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=1e12;
function valid(kind,d){
  if(!d || typeof d!=="object" || !validDate(d.start)) return false;
  switch(kind){
    case "loan":
      return ["lent","borrowed"].includes(d.direction) && positive(d.cents) && (!d.due||validDate(d.due))
        && typeof d.notes==="string" && d.notes.length<=180 && Array.isArray(d.payments)
        && d.payments.every(p=>positive(p?.cents)&&validDate(p.day)) && d.payments.reduce((n,p)=>n+p.cents,0)<=d.cents;
    case "limit":
      return positive(d.cents)&&validDate(d.end)&&d.start<=d.end;
    case "challenge":
      return positive(d.days)&&d.days<=366&&typeof d.goal==="string"&&d.goal.length<=100&&Array.isArray(d.checks)
        && d.checks.every(validDate)&&new Set(d.checks).size===d.checks.length;
    case "group":
      return Array.isArray(d.members)&&d.members.length>=2&&d.members.length<=30&&d.members.every(m=>text(m,40))
        && Array.isArray(d.entries)&&d.entries.every(e=>text(e?.title,70)&&validDate(e.day)&&positive(e.cents)
          && Number.isInteger(e.payer)&&e.payer>=0&&e.payer<d.members.length&&Array.isArray(e.shares)
          && e.shares.length===d.members.length&&e.shares.every(v=>v===0||positive(v))&&e.shares.reduce((a,b)=>a+b,0)===e.cents);
  }
  return false;
}
export async function onRequestPost({request,env}){
  const denied=checkMutation(request);
  if(denied) return denied;
  const auth=await authenticate(request,env);
  if(auth.response) return auth.response;
  const {data,error}=await readJson(request,64000);
  if(error) return error;
  const {id,title,kind,revision,details}=data;
  if(typeof id!=="string"||!/^[a-f0-9-]{36}$/.test(id)) return fail("Invalid record.");
  const owner=auth.user.id;
  let result;
  if(data.remove===true && positive(revision)){
    result=await env.DB.prepare("DELETE FROM trackers WHERE id=? AND user_id=? AND revision=?").bind(id,owner,revision).run();
  } else {
    if(!text(title,70)||!valid(kind,details)) return fail("Check the dates, amounts and names.");
    result=revision===0
      ? await env.DB.prepare("INSERT OR IGNORE INTO trackers(id,user_id,kind,title,details) VALUES(?,?,?,?,?)").bind(id,owner,kind,title,JSON.stringify(details)).run()
      : await env.DB.prepare("UPDATE trackers SET details=?,revision=revision+1 WHERE id=? AND user_id=? AND kind=? AND revision=?").bind(JSON.stringify(details),id,owner,kind,revision).run();
  }
  return result.meta.changes?json({ok:true}):fail("This record changed. Sync before editing.",409);
}

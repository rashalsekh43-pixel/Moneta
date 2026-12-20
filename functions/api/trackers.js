import {authenticate} from "../_lib/auth.js";
import {checkMutation,fail,json,readJson} from "../_lib/http.js";
import {text,validDate} from "../_lib/validation.js";

import {positive,valid} from "../_lib/records.js";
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

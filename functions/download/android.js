import {release} from "../api/android.js";
export async function onRequestGet({env}){
  const apk=await release(env);
  return apk?Response.redirect(apk.url,302):new Response("Android release coming soon",{status:503,headers:{"Cache-Control":"no-store"}});
}

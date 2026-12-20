import {TOTP} from "otpauth";
import {sha256} from "./auth.js";
const codec=new TextEncoder();
export const configured=env=>/^[0-9a-f]{64}$/i.test(env.AUTHENTICATOR_KEY);
async function key(env){
  if(!configured(env))throw Error("Authenticator configuration unavailable");
  const bytes=Uint8Array.from(env.AUTHENTICATOR_KEY.match(/../g),v=>parseInt(v,16));
  return crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);
}
export async function seal(env,id,secret){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:codec.encode(id)},await key(env),codec.encode(secret));
  return btoa(String.fromCharCode(...iv,...new Uint8Array(cipher)));
}
export function step(secret,token){
  if(typeof token!=="string"||!/^\d{6}$/.test(token))return null;
  const timestamp=Date.now();
  const delta=new TOTP({secret}).validate({token,timestamp,window:1});
  return delta===null?null:Math.floor(timestamp/30000)+delta;
}
export async function consume(env,row,code){
  if(typeof code!=="string")return false;
  const bytes=Uint8Array.from(atob(row.sealed),v=>v.charCodeAt(0));
  const secret=new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:codec.encode(row.user_id)},await key(env),bytes.slice(12)));
  const value=step(secret,code);
  let result;
  if(value!==null){
    result=await env.DB.prepare("UPDATE authenticators SET last_step=? WHERE user_id=? AND sealed=? AND last_step<?")
      .bind(value,row.user_id,row.sealed,value).run();
  }else if(/^[a-f0-9]{32}$/.test(code)){
    result=await env.DB.prepare("UPDATE authenticators SET recovery='' WHERE user_id=? AND sealed=? AND recovery=?")
      .bind(row.user_id,row.sealed,await sha256(code)).run();
  }
  return !!result?.meta.changes;
}

import {json} from "../_lib/http.js";
export async function release(env){
  // Only serve bytes whose digest has been independently approved in Pages.
  const hash=env.ANDROID_RELEASE_SHA256;
  if(!/^[a-f0-9]{64}$/.test(hash))return null;
  try{
    const result=await fetch("https://api.github.com/repos/rashalsekh43-pixel/Moneta/releases/latest",{
      headers:{"User-Agent":"Moneta-Downloads",Accept:"application/vnd.github+json"},cf:{cacheTtl:300}});
    if(!result.ok)return null;
    const {tag_name:version,assets,published_at,body}=await result.json();
    const asset=assets.find(a=>a.name==="Moneta.apk"&&a.digest==="sha256:"+hash);
    if(!asset||!/^android-v[0-9.]+$/.test(version))return null;
    return {available:true,version,size:asset.size,hash,date:published_at.slice(0,10),notes:body,
      url:"https://github.com/rashalsekh43-pixel/Moneta/releases/download/"+version+"/Moneta.apk"};
  }catch{return null;}
}
export async function onRequestGet({env}){return json(await release(env)||{available:false});}

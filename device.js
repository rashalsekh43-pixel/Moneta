// Cloud cache, device ledger and sample data never share a storage slot.
const blankDevice=()=>({transactions:[],budgetsByMonth:{},currency:"INR",theme:"light",name:"",photos:{}});
let localWrites=Promise.resolve(),deviceDb,deviceKey,deviceRevision=0,lastDevice="",deviceReady=false;
const utf8=new TextEncoder();
const snapshot=()=>({version:3,state,books,plans});
function committed(tx){
  return new Promise((resolve,reject)=>{
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error||Error("Another tab changed this workspace. Reload before editing."));
  });
}
async function openDevice(){
  if(native||deviceDb)return;
  const request=indexedDB.open("moneta-device",1);
  request.onupgradeneeded=()=>request.result.createObjectStore("vault");
  const db=await dbRequest(request);
  const fresh=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const tx=db.transaction("vault","readwrite"),done=committed(tx),store=tx.objectStore("vault");
  const key=await dbRequest(store.get("key"));
  if(!key)store.add(fresh,"key");
  await done;
  deviceDb=db;deviceKey=key||fresh;
}
async function readDevice(slot="local"){
  await openDevice();
  if(native)return JSON.parse((await native.Vault.read({slot})).value||"null");
  const record=await dbRequest(deviceDb.transaction("vault").objectStore("vault").get(slot));
  if(!record)return null;
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",additionalData:utf8.encode(slot),iv:record.iv},deviceKey,record.payload);
  if(slot==="local")deviceRevision=record.revision;
  return JSON.parse(new TextDecoder().decode(plain));
}
async function writeDevice(value,slot="local"){
  await openDevice();
  if(native)return native.Vault.save({slot,value});
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:"AES-GCM",additionalData:utf8.encode(slot),iv},deviceKey,utf8.encode(value));
  const tx=deviceDb.transaction("vault","readwrite"),done=committed(tx),store=tx.objectStore("vault");
  const old=await dbRequest(store.get(slot)),revision=(old?.revision||0)+1;
  if(slot==="local"&&revision!==deviceRevision+1)tx.abort();
  else store.put({payload,iv,revision},slot);
  await done;
  if(slot==="local")deviceRevision=revision;
}
function persistLocal(){
  if(!deviceReady||!isGuest||demoMode)return Promise.resolve();
  const value=JSON.stringify(snapshot());
  const job=localWrites.catch(()=>{}).then(async()=>{
    if(value===lastDevice)return;
    await writeDevice(value);
    lastDevice=value;
    $("#save-warning").hidden=true;
  });
  job.catch(()=>$("#save-warning").hidden=false);
  return localWrites=job;
}
function asData(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function deviceReceipt(action,id,value){
  const photos=state.photos??={};
  if(action==="load")return photos[id]?dataBlob(photos[id]):undefined;
  if(action==="clear")state.photos={};
  if(action==="remove")delete photos[id];
  if(action==="save")photos[id]=await asData(value);
  await persistLocal();
}
function advanceBill(plan){
  const [year,month]=plan.due.split("-").map(Number);
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  plan.due=new Date(Date.UTC(year,month,Math.min(last,Number(plan.start.slice(-2))))).toISOString().slice(0,10);
}
function localPlan(body={}){
  const today=new Date().toISOString().slice(0,10);
  function pay(p,date){
    state.transactions.unshift({id:crypto.randomUUID(),title:p.title,type:"expense",category:p.category,
      amount:p.amount,date,notes:"Monthly expense",wallet:"",clock:"",payment:""});
    advanceBill(p);
  }
  if(body.action==="create"){
    if(!body.title.trim()||!(body.amount>0))throw Error("Enter a name and positive amount.");
    plans.push({...body,id:crypto.randomUUID(),saved:0,paused:0,start:body.due,monthly:Number(body.monthly||0)});
  }else if(body.id){
    const p=plans.find(p=>p.id===body.id);
    if(!p||body.due&&body.due!==p.due)throw Error("Schedule changed.");
    switch(body.action){
      case "remove":
        plans=plans.filter(t=>t!==p);books.history=books.history.filter(h=>h.goal!==p.id);break;
      case "pause":p.paused=1;break;
      case "resume":p.paused=0;while(p.due<today)advanceBill(p);break;
      case "pay":if(!p.paused)pay(p,today);break;
      case "progress":{
        const delta=Math.round((body.saved-p.saved)*100);
        if(delta)books.history.unshift({goal:p.id,delta,recorded:Math.floor(Date.now()/1000)});
        p.saved=body.saved;break;
      }
    }
  }
  for(const p of plans)if(p.kind==="bill"&&!p.paused)while(p.due<=today)pay(p,p.due);
}
function profileView(){
  const name=currentUser?.fullName||state.name||(demoMode?"Sample month":"Local profile");
  $("#sidebar-user-name").textContent=name;
  $("#sidebar-user-email").textContent=currentUser?.email|| (demoMode?"Sample data":"On this device");
  $("#local-name").value=state.name||"";
  $("#identity").textContent=translate(name);
  $("#device-label").hidden=!state.name;
  for(const avatar of $$(".avatar")) avatar.textContent=name.slice(0,1).toUpperCase();
  $("#device-profile").hidden=!isGuest||demoMode;
  $("#sample-bar").hidden=!demoMode;
  $("#security-info").hidden=isGuest;
  $("#security-info").textContent=currentUser?.email||"";
  initLayout();
}
async function sessionInfo(){
  const info=await api("/api/auth/sessions");
  setupFactor(info);
  $("#security-info").textContent=currentUser.email+" · "+(info.verified?"Verified":"Unverified")+" · "+info.sessions.length+" active sessions";
  $("#sessions").replaceChildren(...info.sessions.map(s=>{
    const row=document.createElement("p");
    row.textContent=(s.current?"This session":"Other session")+" · expires "+new Date(s.expires*1000).toLocaleString();
    return row;
  }));
}
function setupDevice(){
  if(native){
    document.body.classList.add("installed");
    for(const link of $$(".profile-panel a:not(.install)"))link.href=window.monetaOrigin+link.getAttribute("href");
  }
  window.addEventListener("storage",event=>{
    if(currentUser&&event.key==="cloud-closed"&&event.newValue){$("#app-shell").hidden=true;location.reload();}
  });
  $("#auth-close").onclick=()=>$("#auth-screen").close();
  $("#auth-screen").onclose=()=>{$("#login-form").reset();$("#register-form").reset();};
  for(const el of $$("[data-access]"))el.onclick=()=>{
    setAuthView(el.dataset.access);$("#auth-screen").showModal();
  };
  $("#show-password").onchange=e=>{
    for(const el of $$("#login-password,#register-password,#register-confirm"))el.type=e.target.checked?"text":"password";
  };
  $("#register-password").oninput=e=>{
    const v=e.target.value;
    $("#strength").value=Number(v.length>=10)+Number(v.length>=14)+Number(/[a-z]/i.test(v)&&/[^a-z]/i.test(v));
  };
  $("#edit-local").onsubmit=guard(async e=>{
    e.preventDefault();state.name=$("#local-name").value.trim();await persistLocal();profileView();renderAll();toast("Name saved.");
  });
  $("#setup-again").onclick=onboarding;
  $("#exit-sample").onclick=()=>location.reload();
  $("#recover").onclick=guard(async()=>{
    const data=await readDevice("recovery");
    if(!data)throw Error("No earlier recovery copy on this device.");
    previewBackup(data);
  });
  $("#merge-device").onclick=guard(()=>offerDevice(true));
  $("#retry").onclick=()=>location.reload();
}
async function enterCloud(user){
  await localWrites.catch(()=>{});
  sessionStorage.setItem("offer-device",user.id);
  location.reload();
}
async function startup(){
  let user;
  try{
    if(!navigator.onLine)throw Error("Offline");
    user=(await api("/api/auth/me",{auth:false})).user;
  }catch(e){
    if(e.status===401&&cached)localStorage.setItem("cloud-closed","yes");
    if((!e.status||e.status>=500)&&cached)await openOffline();
  }
  let first=false;
  if(user){
    await showAuthenticatedApp(user);
    localStorage.removeItem("cloud-closed");
    sessionInfo().catch(()=>{});
  }else if(!currentUser){
    const data=await readDevice();
    first=!data;
    if(data)({state,books,plans}=data);
    else state=blankDevice();
    isGuest=true;enhanced=true;deviceReady=true;
    document.body.classList.add("guest-mode");
    localPlan();
    await persistLocal();
    profileView();
    $("#app-shell").hidden=false;
    setTheme(state.theme,false);renderAll();refreshIcons();
    if(native)await reviewInbox().catch(()=>{});
  }
  const splash=$("#splash");
  splash.style.setProperty("--hold",Math.max(0,2100-performance.now())+"ms");
  splash.classList.add("ready");
  await Promise.allSettled(splash.getAnimations({subtree:true}).map(a=>a.finished));
  splash.remove();
  if(first)onboarding();
  await handleWidget();
  if(user&&sessionStorage.getItem("offer-device")===user.id){
    sessionStorage.removeItem("offer-device");
    offerDevice().catch(e=>toast(e.message,"error"));
  }
}
function startupFailure(){
  $("#app-shell").hidden=true;
  $("#splash")?.remove();
  $("#startup-error").hidden=false;
}
async function handleWidget(){
  if(native&&!document.body.classList.contains("locked")&&(await native.Vault.quickAdd()).add){
    if($("#onboarding").open)$("#onboarding").close();
    if(!$("dialog[open],.modal-backdrop.open"))openTransactionModal();
  }
}
function setupFactor(info){
  const btn=$("#factor"),dialog=$("#factor-dialog"),form=$("#factor-form");
  btn.hidden=!info.configured;
  btn.textContent=info.factor?"Disable two-factor authentication":"Enable two-factor authentication";
  btn.onclick=guard(async()=>{
    const setup=info.factor?{}:await api("/api/auth/factor",{method:"POST",body:{action:"setup"}});
    form.reset();$("output",form).textContent="";
    $("#factor-guide").textContent=info.factor?"Enter a fresh code to turn off two-factor sign-in. Other sessions will close.":
      "Add this time-based key in your authenticator app. "+setup.secret+" · Store this single-use recovery code separately before continuing. "+setup.recovery+" · Other sessions will close.";
    dialog.onclose=()=>{$("#factor-guide").textContent="";form.reset();form.onsubmit=null;};
    $("#factor-cancel").onclick=()=>dialog.close();
    form.onsubmit=async e=>{
      e.preventDefault();
      try{
        await api("/api/auth/factor",{method:"POST",body:{...setup,...Object.fromEntries(new FormData(form)),action:info.factor?"disable":"enable"}});
        dialog.close();await sessionInfo();toast("Security settings updated.");
      }catch(err){$("output",form).textContent=err.message;}
    };
    dialog.showModal();
  });
}

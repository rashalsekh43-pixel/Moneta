function dataBlob(url){
  const [prefix,body]=url.split(",");
  return new Blob([Uint8Array.from(atob(body),c=>c.charCodeAt(0))],{type:prefix.slice(5,-7)});
}
async function backupKey(pass,salt){
  const secret=await crypto.subtle.importKey("raw",utf8.encode(pass),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",iterations:600000,hash:"SHA-256",salt},secret,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function collectBackup(){
  if(demoMode)throw Error("Leave the sample workspace to export your records.");
  const data=structuredClone(snapshot());
  data.preferences={language,threshold:$("#threshold").value,system:$("#system").checked,layout:layoutPrefs()};
  if(!isGuest){
    data.state.photos={};
    for(const t of data.state.transactions){
      const photo=await receiptStore("load",t.id);
      if(photo)data.state.photos[t.id]=await asData(photo);
    }
  }
  return data;
}
async function exportJson(){
  let body=JSON.stringify(await collectBackup());
  if($("#encrypt-export").checked){
    const pass=prompt("Choose at least 12 characters. A lost backup password cannot be recovered.");
    if(pass===null)return;
    if(pass.length<12||prompt("Repeat backup password")!==pass)throw Error("Check password length and confirmation.");
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},await backupKey(pass,salt),utf8.encode(body));
    body=JSON.stringify({version:3,salt:[...salt],iv:[...iv],encrypted:(await asData(new Blob([encrypted]))).split(",")[1]});
  }
  await downloadFile("moneta-"+Finance.day()+".json",body,"application/json");
}
async function importJsonFile(file){
  if(!file)return;
  if(file.size>64000000)throw Error("Backup exceeds 64 MB.");
  let data=JSON.parse(await file.text());
  if(data.encrypted){
    const pass=prompt("Backup password");
    if(!pass)return;
    try{
      const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(data.iv)},await backupKey(pass,new Uint8Array(data.salt)),
        Uint8Array.from(atob(data.encrypted),c=>c.charCodeAt(0)));
      data=JSON.parse(new TextDecoder().decode(plain));
    }catch{throw Error("Incorrect password or damaged backup.");}
  }
  if((!data.version||data.version<=2)&&Array.isArray(data.transactions)){
    const legacy={...emptyBooks(),...data.accounts};
    for(const [i,t] of legacy.transfers.entries())if(!t.id){
      const hash=await crypto.subtle.digest("SHA-256",utf8.encode(JSON.stringify([i,t])));
      t.id=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
    }
    data={version:3,books:legacy,plans:data.plans||[],state:{...blankDevice(),currency:data.currency||"INR",theme:data.theme||"light",
      transactions:data.transactions,budgetsByMonth:data.budgetsByMonth||{[currentMonth]:data.budgets||{monthly:0,categories:{}}}}};
  }
  previewBackup(data);
}
function previewBackup(data,migration=false){
  if(demoMode||pending.length||syncing)throw Error("Finish sync or leave sample mode first.");
  if(data.version!==3)throw Error("Unsupported backup version.");
  validateBackup(data);
  const dialog=$("#restore"),{state:s,books:b,plans:p}=data;
  const lists=[s.transactions,b.wallets,p,b.transfers,b.trackers];
  const live=[state.transactions,books.wallets,plans,books.transfers,books.trackers];
  const matches=lists.map((list,i)=>{const ids=new Set(live[i].map(r=>r.id));return list.filter(r=>ids.has(r.id)).length;});
  $("#restore-heading").textContent=migration?"Your device contains existing financial records. Would you like to sync them to your account?":"Review backup";
  const count=kind=>p.filter(t=>t.kind===kind).length;
  const debts=b.trackers.filter(t=>t.kind==="loan").length;
  $("#counts").innerHTML=line("Transactions · "+s.currency,s.transactions.length)+line("Accounts",b.wallets.length)+line("Budget months",Object.keys(s.budgetsByMonth).length)+
    line("Goals",count("goal"))+line("Recurring bills",count("bill"))+line("Debt records",debts)+line("Other records",b.transfers.length+b.history.length+b.trackers.length-debts)+
    line("Receipts",Object.keys(s.photos||{}).length)+line("Matching IDs",matches.reduce((a,b)=>a+b,0));
  $("#review").textContent=lists.flat().map(r=>r.title||r.name||r.day).join("\n");
  $("#restore-info").textContent="Merge keeps matching records and existing limits. "+
    (isGuest?"Replace restores the file’s preferences too. An encrypted recovery copy stays here.":"Only financial records go to your cloud account. Receipts stay on this device. Your local profile stays separate.");
  $("#merge").textContent=isGuest?"Merge records":"Merge with cloud data";
  $("#replace").hidden=!isGuest;
  $("#cancel-import").textContent=migration?"Keep data separate":"Cancel";
  $("#cancel-import").onclick=()=>dialog.close();
  $("output",dialog).textContent="";
  async function apply(replace){
    if(replace&&!confirm("Replace all local records with this backup?"))return;
    if(!replace&&state.currency!==s.currency&&!confirm("Amounts will be shown in "+state.currency+" without conversion. Continue?"))return;
    for(const btn of $$("button",dialog))btn.disabled=true;
    try{
      if(isGuest){
        const old=await collectBackup();
        await localWrites;
        await writeDevice(JSON.stringify(old),"recovery");
        const next=replace?data:mergeRecords(old,data);
        validateBackup(next);
        await writeDevice(JSON.stringify(next));
        if(replace)restorePreferences(data.preferences);
      }else{
        if(migration)await writeDevice(JSON.stringify(data),"recovery");
        const {transactions,budgetsByMonth,currency,theme}=s;
        await api("/api/account/import",{method:"POST",body:{books:b,plans:p,state:{transactions,budgetsByMonth,currency,theme}}});
        for(const [id,url] of Object.entries(s.photos||{}))if(!await receiptStore("load",id))await receiptStore("save",id,dataBlob(url));
      }
      location.reload();
    }catch(e){
      $("output",dialog).textContent=e.message;
      for(const btn of $$("button",dialog))btn.disabled=false;
    }
  }
  $("#merge").onclick=()=>apply(false);$("#replace").onclick=()=>apply(true);
  dialog.showModal();
}
function mergeRecords(base,data){
  const add=(a,b)=>{
    const seen=new Set(a.map(r=>r.id));
    return a.concat(b.filter(r=>!seen.has(r.id)));
  };
  const {state:s,books:b}=base;
  const oldGoals=new Set(base.plans.map(p=>p.id));
  b.history.push(...data.books.history.filter(h=>!oldGoals.has(h.goal)));
  base.plans=add(base.plans,data.plans);
  for(const key of ["wallets","transfers","trackers"])b[key]=add(b[key],data.books[key]);
  s.transactions=add(s.transactions,data.state.transactions);
  s.photos={...data.state.photos,...s.photos};
  for(const [month,limit] of Object.entries(data.state.budgetsByMonth)){
    const old=s.budgetsByMonth[month];
    s.budgetsByMonth[month]={monthly:old?.monthly||limit.monthly,categories:{...limit.categories,...old?.categories}};
  }
  return base;
}
function restorePreferences(p){
  if(!p)return;
  if(["en","hi","bn"].includes(p.language))localStorage.setItem("language",p.language);
  if(["50","75","90","100"].includes(p.threshold))localStorage.setItem("threshold",p.threshold);
  if(p.system)localStorage.setItem("follow-system","yes");else localStorage.removeItem("follow-system");
  if(p.layout)localStorage.setItem(layoutKey(),JSON.stringify(p.layout));
}
async function offerDevice(manual=false){
  const data=await readDevice();
  if(data&&(data.state.transactions.length||data.books.wallets.length||data.books.trackers.length||data.plans.length||Object.keys(data.state.budgetsByMonth).length))previewBackup(data,true);
  else if(manual)toast("No local records to merge.");
}

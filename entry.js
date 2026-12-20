const dbRequest=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
async function receiptStore(action,id,value){
  if(!currentUser||isGuest) return;
  const owner=currentUser.id;
  const req=indexedDB.open("moneta-receipts",1);
  req.onupgradeneeded=()=>req.result.createObjectStore("images");
  const db=await dbRequest(req);
  const store=()=>db.transaction("images","readwrite").objectStore("images");
  const keyId=owner+":key", record=owner+":"+id;
  try {
    if(action==="clear") return await dbRequest(store().delete(IDBKeyRange.bound(owner+":",owner+":\uffff")));
    if(action==="remove") return await dbRequest(store().delete(record));
    let key=await dbRequest(store().get(keyId));
    const params={name:"AES-GCM",additionalData:new TextEncoder().encode(record)};
    if(action==="save"){
      if(!key){
        key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
        await dbRequest(store().add(key,keyId));
      }
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const payload=await crypto.subtle.encrypt({...params,iv},key,await value.arrayBuffer());
      if(owner!==currentUser?.id) return;
      await dbRequest(store().put({payload,iv,type:value.type},record));
    } else if(key){
      const data=await dbRequest(store().get(record));
      if(data) return new Blob([await crypto.subtle.decrypt({...params,iv:data.iv},key,data.payload)],{type:data.type});
    }
  } finally { db.close(); }
}
function showPhoto(blob){
  const img=$("#preview");
  if(img.src) URL.revokeObjectURL(img.src);
  img.removeAttribute("src");
  img.hidden=!blob;
  if(blob) img.src=URL.createObjectURL(blob);
}
function prepareReceipt(item){
  $("#receipt").open=false;$("#scan-status").textContent="";showPhoto(null);
  if(item?.id && !isGuest) receiptStore("load",item.id).then(blob=>{
    if(blob && $("#transaction-id").value===item.id && !$("#photo").files.length){
      showPhoto(blob);$("#receipt").open=true;
    }
  }).catch(()=>toast("Receipt storage unavailable.","error"));
}
function readReceipt(text){
  const lines=text.split(/\n/).map(s=>s.trim()).filter(Boolean);
  const money=pattern=>lines.filter(l=>pattern.test(l)).map(l=>l.replaceAll(",","").match(/\d+(?:\.\d{1,2})?/g)?.at(-1)).filter(Boolean).at(-1);
  const total=money(/grand total|amount due|net payable/i)||money(/^total\b/i);
  const tax=money(/\b(tax|gst)\b/i);
  const date=text.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b/);
  const merchant=lines.find(l=>/[a-z]{3}/i.test(l))?.slice(0,70);
  return {merchant,total,tax,date:date&&[date[3],date[2].padStart(2,"0"),date[1].padStart(2,"0")].join("-")};
}
async function scanReceipt(){
  const file=$("#photo").files[0];
  if(!file) throw Error("Select an image first.");
  const status=$("#scan-status");
  const id=$("#transaction-id").value;
  let worker;
  try {
    $("#scan").disabled=true;
    status.textContent="Reading receipt on device…";
    if(!window.Tesseract) await new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="tesseract.min.js";script.onload=resolve;script.onerror=()=>reject(Error("OCR unavailable."));document.head.append(script);
    });
    worker=await Tesseract.createWorker("eng",1,{workerBlobURL:false,workerPath:"worker.min.js",
      corePath:"tesseract-core-lstm.wasm.js",langPath:location.origin,gzip:!native,cacheMethod:"none"});
    const {data}=await worker.recognize(file);
    if($("#photo").files[0]!==file||$("#transaction-id").value!==id) return;
    const r=readReceipt(data.text);
    if(r.total) $("#transaction-amount").value=r.total;
    if(r.merchant) $("#transaction-title").value=r.merchant;
    if(r.date) $("#transaction-date").value=r.date;
    if(r.tax && !$("#transaction-notes").value) $("#transaction-notes").value="Tax "+r.tax;
    if(activeType==="expense") $("#transaction-category").value=Finance.parse("1 on "+data.text.replace(/\s+/g," "))?.category||"Other";
    status.textContent=r.total?"Review the amount, date and category before saving.":"Could not confirm a total. Enter it manually.";
  }catch{status.textContent="Scan failed. Try a clearer image or enter details manually.";}
  finally{worker?.terminate();$("#scan").disabled=false;}
}

function csvRows(raw){
  const rows=[];
  let cell="",row=[],quoted=false;
  for(let i=0;i<raw.length;i++){
    const c=raw[i];
    if(c==='"'){
      if(quoted && raw[i+1]==='"'){cell+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted && (c===","||c==="\n")){
      row.push(cell.trim());cell="";
      if(c==="\n"){if(row.some(Boolean)) rows.push(row);row=[];}
    }else cell+=c;
  }
  if(quoted) throw Error("Unclosed CSV quote.");
  return rows;
}
function setupEntry(){
  $("#photo").onchange=e=>{
    const file=e.target.files[0];
    if(file && (!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>6000000)){
      e.target.value="";toast("Choose a JPG, PNG or WebP under 6 MB.","error");return;
    }
    showPhoto(file);
  };
  $("#scan").onclick=guard(scanReceipt);
  $("#read-csv").onclick=()=>$("#csv").click();
  $("#csv").onchange=guard(async event=>{
    const file=event.target.files[0];event.target.value="";
    if(!file) return;
    if(file.size>2000000) throw Error("CSV limit is 2 MB.");
    const [header,...rows]=csvRows((await file.text()).replace(/^\uFEFF/,"")+"\n");
    if(header?.join(",")!=="Date,Type,Title,Category,Amount,Notes"||!rows.length||rows.length>1000) throw Error("Use Moneta's six-column CSV format with 1–1,000 rows.");
    const incoming=rows.map(([date,type,title,category,amount,notes])=>({id:crypto.randomUUID(),date,type,title,category,amount:Number(amount),notes:notes||""}));
    if(incoming.some(t=>!isValidTransaction(t)||t.title.length>70||t.notes.length>120)) throw Error("Check dates, categories and amounts. Nothing imported.");
    const unique=dedupeTransactions([...state.transactions,...incoming]).slice(dedupeTransactions(state.transactions).length);
    if(!unique.length) return toast("No new transactions.");
    requestConfirmation("Add "+unique.length+" transactions to Main? Amounts are in "+state.currency+".","Import",guard(async()=>{
      const owner=currentUser;
      if(syncing||pending.length) throw Error("Finish syncing first.");
      try {
        for(const t of unique){
          if(owner!==currentUser) throw Error("Session changed.");
          state.transactions.push(isGuest?t:await pushEntry(t,"POST"));
        }
        toast("CSV imported.");
      }finally{renderAll();}
    }));
  });
}

const language=Object.hasOwn(window.translations,localStorage.getItem("language"))?localStorage.getItem("language"):"en";
const locale={hi:"hi-IN",bn:"bn-IN",en:"en-IN"}[language];
const translate=text=>Object.hasOwn(window.translations[language],text)?window.translations[language][text]:text;
function setupLanguage(){
  document.documentElement.lang=language;
  // Translate only static template labels, before inserting any user content.
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const text=walker.currentNode;
    if(text.parentElement.matches("option,script,style")) continue;
    const key=text.nodeValue.trim();
    if(key) text.nodeValue=text.nodeValue.replace(key,translate(key));
  }
  for(const select of $$("[data-language]")){
    select.value=language;
    select.onchange=()=>{
      if(isGuest && !confirm("Changing language reloads the app and ends this guest session. Continue?")){
        select.value=language;return;
      }
      localStorage.setItem("language",select.value);
      location.reload();
    };
  }
}
let demoMode=false,guestBackup=null,lastBalance=null,animation,animationOwner;
function animateBalance(value){
  cancelAnimationFrame(animation);
  const display=$("#total-balance");
  const owner=currentUser?.id||"guest";
  const previous=lastBalance;
  lastBalance=value;
  if(masked||previous===null||animationOwner!==owner||previous===value||matchMedia("(prefers-reduced-motion:reduce)").matches){
    display.textContent=formatMoney(value);
  }else{
    const start=performance.now();
    const frame=now=>{
      const t=Math.min(1,Math.max(0,(now-start)/320));
      display.textContent=formatMoney(t===1?value:previous+(value-previous)*(1-(1-t)**3));
      if(t<1) animation=requestAnimationFrame(frame);
    };
    animation=requestAnimationFrame(frame);
  }
  animationOwner=owner;
}
function onboarding(){
  const dialog=$("#onboarding"),form=$("#first-steps");
  let step=0;
  const steps=$$("section",form);
  form.reset();
  form.elements.language.value=language;
  function finish(){
    dialog.close();
    if(language!==localStorage.getItem("language")&&localStorage.getItem("language")) location.reload();
  }
  function show(){
    steps.forEach((el,i)=>el.hidden=i!==step);
    $("#step-count").textContent="Step "+(step+1)+" of "+steps.length;
    $("#continue-setup").textContent=step===5?"Enter dashboard":"Continue";
  }
  $("#skip-setup").onclick=finish;
  form.onsubmit=async e=>{
    e.preventDefault();
    const data=Object.fromEntries(new FormData(form));
    $("#continue-setup").disabled=true;
    $("output",form).textContent="";
    try{
      if(step===1){
        state.currency=data.currency;await saveSettings();localStorage.setItem("language",data.language);
      }
      if(step===2 && data.opening) await walletAction({action:"create",name:"Opening account",kind:"Bank",color:"#10594d",opening:Number(data.opening)});
      if(step===3 && data.budget){
        const monthly=Number(data.budget);
        await api("/api/budgets",{method:"POST",body:{month:currentMonth,monthly,categories:{}}});
        state.budgetsByMonth[currentMonth]={monthly,categories:{}};
      }
      if(step===4 && (data.goal||data.target)){
        await api("/api/plans",{method:"POST",body:{action:"create",kind:"goal",title:data.goal,amount:Number(data.target)}});
        await syncPlans();
      }
      renderAll();
      if(++step===steps.length) return finish();
      show();
    }catch(e){$("output",form).textContent=e.message;}
    finally{$("#continue-setup").disabled=false;}
  };
  show();dialog.showModal();
}
function offerGuestImport(){
  if(!guestBackup) return;
  const file=guestBackup;
  guestBackup=null;
  importJsonFile(file);
}
function setupFlow(){
  $("#select-all").onchange=e=>{
    for(const c of $$(".selection")) c.checked=e.target.checked;
    $("#selected-csv").disabled=!$(".selection:checked");
  };
  $("#transaction-table-body").onchange=()=>{
    $("#selected-csv").disabled=!$(".selection:checked");
    $("#select-all").checked=!$(".selection:not(:checked)");
  };
  $("#selected-csv").onclick=()=>exportCsv(new Set($$(".selection:checked").map(el=>el.value)));
  $("#migrate").onclick=()=>{
    if(!isGuest||demoMode) return;
    requestConfirmation("Move transactions to Main and restore monthly budgets and preferences after signing in? Wallets, transfers and money tools are excluded. Export a backup before leaving if you need these records.","Sign in",()=>{
      guestBackup=new Blob([JSON.stringify(state)],{type:"application/json"});
      exitGuestMode();
    });
  };
  $("#demo").onclick=()=>{
    guestBackup=null;
    showGuestApp();demoMode=true;
    $("#migrate").hidden=true;
    $("#guest-notice strong").textContent="Demo · sample data";
    const today=Finance.day();
    state.transactions=[
      ["Freelance design",28000,"Freelancing","income"],["Market",750,"Food"],["Metro",120,"Transportation"],["Books",900,"Education"],["Internet",649,"Bills & Utilities"]
    ].map(([title,amount,category,type="expense"],i)=>({title,amount,category,type,date:shiftDay(today,-i),id:crypto.randomUUID(),notes:"Demo",wallet:"",payment:"UPI"}));
    state.budgetsByMonth[currentMonth]={monthly:12000,categories:{Food:3500}};
    renderAll();
  };
}

const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null;
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const emptyBooks = () => ({wallets:[],transfers:[],history:[],trackers:[]});
let books=emptyBooks(), masked=false, enhanced=false, syncing=false, pending=[], lastSync=0, detection=null;
const balance = id => Finance.balance(state.transactions,books.wallets,books.transfers,id);
const scoped = rows => rows.filter(t=>!$("#scope").value || $("#scope").value==="*" || t.wallet===$("#scope").value);
const allowance = () => Finance.safe(state.transactions,books.wallets,books.transfers,plans,budgetsFor(Finance.day().slice(0,7)).monthly);
const line = (title,value) => `<div class="line"><span>${escapeHtml(title)}</span><strong>${escapeHtml(value)}</strong></div>`;
const guard = fn => async event => {
  try { await fn(event); } catch(error) { toast(error.message,"error"); }
};

function renderHero(rows) {
  const hour=new Date().getHours();
  const first=(currentUser?.fullName||state.name)?.trim().split(/\s+/)[0];
  $("#dashboard-title").textContent=translate("Good "+(hour<12?"morning":hour<17?"afternoon":"evening"))+(first?", "+first:"");
  const prior=scoped(getMonthTransactions(previousMonths(dashboardMonth,2)[0]));
  const diff=(Finance.net(rows)-Finance.net(prior))/100;
  $("#delta").textContent=prior.length ? formatMoney(diff)+" change in net savings vs last month" : "Balance through today";
  const estimate=allowance();
  $("#daily").textContent=formatMoney(estimate.daily);
  $("#days").textContent="Estimate · "+estimate.days+" days left this month";
  $("#breakdown").innerHTML=line(translate("Remaining budget"),estimate.remaining===null?"No limit":formatMoney(estimate.remaining))
    +line(translate("Upcoming costs"),formatMoney(estimate.bills))+line(translate("Reserved savings"),formatMoney(estimate.reserved));
  $("#upcoming").innerHTML=plans.slice(0,5).map(p=>p.kind==="bill"?line(p.title+" · "+formatDate(p.due),formatMoney(p.amount)):
    line(p.title,Math.round(p.saved/p.amount*100)+"%")+`<progress value="${p.saved}" max="${p.amount}"></progress>`).join("")||
    '<p class="heading-subtitle">Set a savings target or schedule a monthly payment.</p>';
}

function cashFlow(){
  const period=$("#range").value;
  $("#dates").hidden=period!=="custom";
  let start=monthDate(dashboardMonth), end=new Date(start.getFullYear(),start.getMonth()+1,0,12);
  if(period==="custom"){
    start=new Date($("#from").value+"T12:00:00");
    end=new Date($("#until").value+"T12:00:00");
  } else if(period!=="month"){
    end=new Date();
    start=new Date(end);
    if(period.endsWith("m")){
      start.setDate(1);
      start.setMonth(start.getMonth()-parseInt(period)+1);
    } else start.setDate(start.getDate()-Number(period)+1);
  }
  const grouped=(end-start)>62*86400000;
  const buckets=new Map();
  if(start<=end && end-start<36600*86400000){
    for(let d=new Date(start); d<=end; grouped?d.setMonth(d.getMonth()+1,1):d.setDate(d.getDate()+1)){
      buckets.set(Finance.day(d).slice(0,grouped?7:10),{income:0,expense:0});
    }
  }
  const activeDays=scoped(state.transactions).filter(t=>t.date>=Finance.day(start)&&t.date<=Finance.day(end));
  for(const t of activeDays){
    const b=buckets.get(t.date.slice(0,grouped?7:10));
    if(b) b[t.type]+=t.amount;
  }
  const data=[...buckets.values()];
  return {labels:[...buckets.keys()].map(k=>grouped?monthLabel(k,{month:"short",year:"2-digit"}):formatDate(k,{month:"short",day:"numeric"})),
    income:data.map(b=>b.income),expenses:data.map(b=>b.expense),activeDays};
}

function accounts(){
  return [{id:"",name:"Main",kind:"Default",color:"#10594d"},...books.wallets];
}
function choices(select,selected,all=false){
  const list=accounts().filter(w=>all||!w.archived||w.id===selected);
  select.replaceChildren(...list.map(w=>new Option(w.name,w.id)));
  if(all) select.prepend(new Option(translate("All accounts"),"*"));
  select.value=[...select.options].some(o=>o.value===selected)?selected:select.options[0].value;
}
function renderBooks(){
  choices($("#scope"),$("#scope").value||"*",true);
  for(const select of $$("#move select")) choices(select,select.value);
  $("#move [name=day]").value ||= Finance.day();
  $("#accounts").innerHTML=accounts().map(w=>`<div class="line">
    <span><i class="category-color-dot" style="background:${w.color}"></i> ${escapeHtml(w.name)} · ${escapeHtml(w.kind)}</span>
    <strong>${formatMoney(balance(w.id))}</strong>
    ${w.id?`<button class="text-button" data-archive="${escapeHtml(w.id)}">${w.archived?"Restore":"Archive"}</button>`:""}</div>`).join("");
  const name=id=>accounts().find(w=>w.id===id)?.name||"Unknown";
  $("#moves").innerHTML=books.transfers.map(t=>line(formatDate(t.day)+" · "+name(t.source)+" → "+name(t.destination),formatMoney(t.cents/100))).join("")||"No transfers yet.";
  $("#wallet-create").hidden=$("#move").hidden=!enhanced;
  if(!enhanced) $("#accounts").append("Account tools require the updated Moneta server.");
}
async function walletAction(d){
  if(d.action==="transfer" && d.source===d.destination) throw Error("Choose two different accounts.");
  if(isGuest && d.action==="create" && books.wallets.some(w=>w.name===d.name)) throw Error("Choose a different account name.");
  if(!isGuest) books=await api("/api/wallets",{method:"POST",body:d});
  else if(d.action==="create") books.wallets.push({...d,id:crypto.randomUUID(),opening:Math.round(d.opening*100)});
  else if(d.action==="archive"){
    const w=books.wallets.find(w=>w.id===d.id);
    w.archived=!w.archived;
  } else books.transfers.unshift({...d,cents:Math.round(d.amount*100)});
  renderAll();
}
function fillEntry(item){
  prepareReceipt(item);
  detection=null;
  $("#transaction-id").dataset.revision=item?.revision??"";
  $("#duplicate").hidden=!item?.id;
  $("#transfer").hidden=!enhanced;
  const recent=[...state.transactions].sort((a,b)=>b.date.localeCompare(a.date)||String(b.clock).localeCompare(a.clock));
  $("#merchants").replaceChildren(...[...new Set(recent.map(t=>t.title))].slice(0,12).map(title=>new Option(title,title)));
  choices($("#wallet"),item?.wallet??($("#scope").value==="*"?recent[0]?.wallet:$("#scope").value));
  $("#payment").value=(item||recent[0])?.payment||"";
  $("#clock").value=item?.clock??new Date().toTimeString().slice(0,5);
  $("#payment").disabled=$("#clock").disabled=$("#wallet").disabled=!enhanced;
  if(!item){
    const common=recent.find(t=>t.type==="expense");
    if(common) $("#transaction-category").value=common.category;
  }
}
function calculateReply(question,month){
  const expenses=getMonthTransactions(month,"expense");
  const category=EXPENSE_CATEGORIES.find(c=>question.toLowerCase().includes(c.toLowerCase()));
  if(/spend today|safe to spend/i.test(question)) return "Estimated daily allowance after reserves and commitments · "+formatMoney(allowance().daily);
  if(category) return category+" · "+formatMoney(sum(expenses.filter(t=>t.category===category)));
  if(/subscription|bill/i.test(question)) return plans.filter(p=>p.kind==="bill").sort((a,b)=>b.amount-a.amount).map(p=>p.title+" · "+formatMoney(p.amount)).join("\n")||"No scheduled bills.";
  if(/most|highest|average|increas/i.test(question)){
    const top=EXPENSE_CATEGORIES.map(c=>[c,sum(expenses.filter(t=>t.category===c))]).sort((a,b)=>b[1]-a[1])[0];
    if(!top[1]) return "No recorded spending this month.";
    const d=monthDate(month);
    const elapsed=month===currentMonth?new Date().getDate():new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    const prev=sum(getMonthTransactions(previousMonths(month,2)[0],"expense"));
    return "Largest category · "+top[0]+" "+formatMoney(top[1])+"\nDaily average · "+formatMoney(sum(expenses)/elapsed)+"\nChange vs previous full month · "+formatMoney(sum(expenses)-prev);
  }
  if(/save|afford/i.test(question)){
    const value=Number(question.replaceAll(",","").match(/\d+(?:\.\d+)?/)?.[0]);
    if(!value) return "Include an amount to compare it with available funds.";
    const a=allowance();
    return "Estimated remaining funds this month after reserving "+formatMoney(value)+" · "+formatMoney(a.free-value)+"\nDaily contribution for that target · "+formatMoney(value/a.days);
  }
}

function renderCalendar(){
  const date=monthDate(reportMonth);
  const expenses=getMonthTransactions(reportMonth,"expense");
  const days=Array.from({length:new Date(date.getFullYear(),date.getMonth()+1,0).getDate()},(_,i)=>sum(expenses.filter(t=>+t.date.slice(-2)===i+1)));
  const max=Math.max(...days);
  const merchants=new Map();
  for(const t of expenses) merchants.set(t.title,(merchants.get(t.title)||0)+t.amount);
  const top=[...merchants].sort((a,b)=>b[1]-a[1])[0];
  $("#calendar").innerHTML='<h2>Spending calendar</h2><div class="heat">'+["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(x=>"<small>"+x+"</small>").join("")+
    days.map((v,i)=>`<button data-day="${i+1}" style="${!i?"grid-column:"+(date.getDay()+1)+";":""}background:rgba(16,185,129,${masked?0:0.05+.5*v/(max||1)})" title="${formatMoney(v)}">${i+1}</button>`).join("")+'</div><output id="day-total"></output>'+
    (top?line("Top merchant · "+top[0],formatMoney(top[1]))+line("Highest day · "+(days.indexOf(max)+1),formatMoney(max)):"");
}

function drawStory(){
  const period=$("#annual").checked?reportMonth.slice(0,4):reportMonth;
  const rows=state.transactions.filter(t=>t.date.startsWith(period)&&t.date<=Finance.day());
  const expenses=rows.filter(t=>t.type==="expense");
  const money=n=>$("#mask").checked||masked?"••••":formatMoney(n);
  const ctx=$("#story canvas").getContext("2d");
  ctx.fillStyle="#073d35";ctx.fillRect(0,0,720,1120);
  ctx.strokeStyle="#bef26455";
  for(let r=40;r<540;r+=15){ctx.beginPath();ctx.arc(670,30,r,0,7);ctx.stroke();}
  function label(text,y,size,color="#fff"){
    ctx.fillStyle=color;ctx.font="700 "+size+"px Manrope, sans-serif";ctx.fillText(text,54,y,610);
  }
  ctx.drawImage($(".brand img"),0,350,1254,550,54,34,180,79);label(period,156,26,"#bef264");
  label("Wrapped",235,96);
  const top=EXPENSE_CATEGORIES.map(c=>[c,sum(expenses.filter(t=>t.category===c))]).sort((a,b)=>b[1]-a[1])[0];
  const dates=[...new Set(expenses.map(t=>t.date))].sort((a,b)=>sum(expenses.filter(t=>t.date===b))-sum(expenses.filter(t=>t.date===a)));
  const start=new Date(period+(period.length===4?"-01-01":"-01")+"T00:00Z");
  const end=new Date(start);
  end.setUTCMonth(end.getUTCMonth()+(period.length===4?12:1));
  const elapsed=Math.max(0,(Math.min(+end,Date.parse(Finance.day())+86400000)-start)/86400000);
  [["Income",money(sum(rows.filter(t=>t.type==="income")))],["Spent",money(sum(expenses))],
    ["Net savings",money(Finance.net(rows)/100)],["Biggest expense",money(Math.max(0,...expenses.map(t=>t.amount)))],
    ["Top category",expenses.length?top[0]:"—"],["Highest spending day",dates[0]||"—"],["Days without logged spending",String(elapsed-dates.length)]]
    .forEach(([k,v],i)=>{label(k,340+i*99,25,"#bef264");label(v,386+i*99,38);});
  label("Money, made simple.",1080,25,"#bef264");
}

let cached, cacheWrites=Promise.resolve();
async function cacheWorkspace(){
  if(isGuest) return persistLocal();
  $("#sync-status").textContent=pending.length+" pending · "+(lastSync?"Last fetched "+new Date(lastSync).toLocaleString():"No sync yet");
  if(!native || !currentUser || isGuest || !enhanced) return;
  const value=JSON.stringify({state,user:currentUser,books,plans,pending,lastSync});
  cacheWrites=cacheWrites.catch(()=>{}).then(()=>native.Vault.save({value}));
  await cacheWrites;
}
async function clearCache(){
  await receiptStore("clear").catch(()=>toast("Could not clear local receipts.","error"));
  await cacheWrites.catch(()=>{});
  await native?.Vault.clear();
  if(native) await cancelReminders();
  cached=null;
}
async function loadBooks(user){
  pending=[];
  if(native){
    const copy=JSON.parse((await native.Vault.read()).value||"null");
    if(copy?.user.id===user.id) pending=copy.pending;
    else if(copy?.pending.length) throw Error("Pending offline changes exist. Sign back in to the original account to sync.");
    else if(copy) await clearCache();
  }
  try {
    books=await api("/api/wallets");
    enhanced=Array.isArray(books.wallets);
    if(!enhanced) books=emptyBooks();
  } catch(e){
    if(e.status && e.status!==404) throw e;
    books=emptyBooks(); enhanced=false;
    if(native && (cached || pending.length)) throw e;
  }
}
async function openOffline(){
  if(!cached || !native || (currentUser && currentUser.id!==cached.user.id)) return false;
  ({state,user:currentUser,books,plans,pending,lastSync}=cached);
  enhanced=true;
  overlayPending();
  showWorkspace(currentUser);
  toast("Offline copy · transactions will sync when online.");
  return true;
}
function overlayPending(){
  for(const {row,method} of pending){
    state.transactions=state.transactions.filter(t=>t.id!==row.id);
    if(method!=="DELETE") state.transactions.unshift(row);
  }
}
async function pushEntry(row,method){
  const path="/api/transactions"+(method==="POST"?"":"/"+encodeURIComponent(row.id))+
    (method==="DELETE"&&row.revision?"?revision="+row.revision:"");
  const response=await api(path,{method,body:method==="DELETE"?{}:{...row,clientId:row.id}});
  return response.transaction;
}
async function writeEntry(row,method){
  if(syncing) throw Error("Sync in progress. Try again shortly.");
  if(native && enhanced && !isGuest){
    const before=pending.slice(), oldRows=state.transactions;
    const old=pending.find(p=>p.row.id===row.id);
    pending=pending.filter(p=>p!==old);
    if(!(old?.method==="POST" && method==="DELETE")) pending.push({row,method:old?.method==="POST"?"POST":method});
    state.transactions=state.transactions.filter(t=>t.id!==row.id);
    overlayPending();
    try { await cacheWorkspace(); } catch(e){pending=before;state.transactions=oldRows;throw e;}
    if(navigator.onLine) synchronize();
  } else {
    const previous=state.transactions;
    const result=isGuest?row:await pushEntry(row,method);
    state.transactions=state.transactions.filter(t=>t.id!==row.id);
    if(method!=="DELETE") state.transactions.unshift(result);
    if(isGuest) try{await persistLocal();}catch(e){state.transactions=previous;throw e;}
    return result;
  }
}
async function synchronize(){
  if(!currentUser||syncing||document.body.classList.contains("locked")) return;
  syncing=true;
  try {
    while(pending.length){
      const {row,method}=pending[0];
      let result;
      try { result=await pushEntry(row,method); }
      catch(e){
        if(e.status!==409) throw e;
        let server;
        try { server=(await api("/api/transactions/"+encodeURIComponent(row.id))).transaction; }
        catch(err){if(err.status!==404) throw err;}
        const same=server && ["amount","type","category","title","date","notes","wallet","payment","clock"].every(k=>(server[k]??"")===(row[k]??""));
        if(!(method==="DELETE"?!server:same) && !confirm("Conflict for "+row.title+". Use the server version and discard your local change? Cancel keeps the change pending.")) return;
        result=server;
      }
      state.transactions=state.transactions.filter(t=>t.id!==row.id);
      if(result) state.transactions.unshift(result);
      pending.shift();
      await cacheWorkspace();
    }
    await syncPlans();
    const [ledger,accountsData,budgets]=await Promise.all([api("/api/transactions"),enhanced?api("/api/wallets"):books,api("/api/budgets")]);
    books=accountsData;
    state.transactions=ledger.transactions;
    state.budgetsByMonth={};
    for(const b of budgets.budgets){
      const target=state.budgetsByMonth[b.month]??={monthly:0,categories:{}};
      if(b.category) target.categories[b.category]=b.amount;
      else target.monthly=b.amount;
    }
    lastSync=Date.now();
    renderAll();
  } catch(e){toast(e.status?e.message:"Offline · sync will retry.","error");}
  finally { syncing=false; }
}
async function signOut(all){
  if(pending.length || syncing) throw Error("Finish syncing before signing out.");
  await api("/api/auth/logout"+(all?"?all=1":""),{method:"POST",body:{}});
  await exitCloud();
}
async function exitCloud(){
  localStorage.setItem("cloud-closed","yes");
  $("#app-shell").hidden=true;
  try{await clearCache();}finally{location.reload();}
}
const sources={"com.phonepe.app":"PhonePe","com.google.android.apps.nbu.paisa.user":"Google Pay","net.one97.paytm":"Paytm","in.org.npci.upiapp":"BHIM","com.sbi.lotusintouch":"SBI","com.snapwork.hdfc":"HDFC","com.csam.icici.bank.imobile":"ICICI"};
async function reviewInbox(dismiss){
  if(!native || demoMode || (!currentUser&&!isGuest)) return;
  const {items,apps}=await native.Vault.inbox({dismiss});
  const root=$("#detections");
  root.replaceChildren();
  for(const [pkg,label] of Object.entries(sources)){
    const el=document.createElement("label");
    const input=document.createElement("input");
    input.type="checkbox";input.value=pkg;input.checked=apps.includes(pkg);
    el.append(input," "+label+" ");
    root.append(el);
  }
  for(const item of items){
    const date=new Date(item.time);
    const row=document.createElement("div");row.className="line";
    row.textContent=sources[item.app]+" · "+item.title+" "+item.type+" "+formatMoney(item.amount)+" "+date.toLocaleString()+(item.ref?" ••"+item.ref:"");
    const button=document.createElement("button");
    button.className="text-button";button.textContent="Review";
    button.onclick=()=>{
      const payment=Object.keys(sources).indexOf(item.app)<4?"UPI · "+sources[item.app]:"";
      openTransactionModal({...item,id:null,category:Finance.parse(item.amount+" on "+item.title)?.category||"Other",payment,date:Finance.day(date),clock:date.toTimeString().slice(0,5)});
      detection=item.id;
    };
    const skip=button.cloneNode();skip.textContent="Dismiss";skip.onclick=guard(()=>reviewInbox(item.id));
    row.append(button,skip);root.append(row);
  }
  if(!dismiss && items.length) toast(items.length+" payments to review in Profile.");
}
async function cancelReminders(){
  const {notifications}=await native.LocalNotifications.getPending();
  if(notifications.length) await native.LocalNotifications.cancel({notifications});
}
async function scheduleBills(){
  const n=native.LocalNotifications;
  if((await n.requestPermissions()).display!=="granted") throw Error("Notifications are disabled.");
  await n.createChannel({id:"bills",name:"Monthly bills",importance:3});
  await cancelReminders();
  const notifications=plans.filter(p=>p.kind==="bill"&&!p.paused).map((p,i)=>({
    id:i+1,title:"Moneta",body:"A scheduled bill is due today.",channelId:"bills",schedule:{at:new Date(p.due+"T09:00:00")}
  })).filter(n=>n.schedule.at>new Date());
  if(notifications.length) await n.schedule({notifications});
  toast(notifications.length+" upcoming reminders scheduled.");
}
async function lockDevice(){
  document.body.classList.add("locked");
  try { await native.Vault.unlock(); document.body.classList.remove("locked"); }
  catch { $("#unlock").hidden=false;throw Error("Unlock to continue."); }
}
async function initializeNative(){
  if(!native) return;
  const retry=document.createElement("button");
  retry.id="unlock";retry.hidden=true;retry.textContent="Unlock Moneta";
  retry.onclick=()=>location.reload();document.body.append(retry);
  const locked=()=>localStorage.getItem("lock")==="on";
  if(locked()) await lockDevice();
  if(!localStorage.getItem("cloud-closed"))cached=JSON.parse((await native.Vault.read()).value||"null");
  $("#native-settings").hidden=false;

  $("#native-settings").insertAdjacentHTML("beforeend",`<details><summary>Payment detection and review</summary>
    <p>Optional. Android grants broad notification access. Moneta reads only selected apps while enabled, ignores authentication messages and stores up to 100 parsed results locally. No raw text is uploaded. Formats vary and duplicates or reversals may be missed. Check your statement before saving. Disable here to clear results and revoke access in Android Settings.</p>
    <div id="detections"></div><button class="button button-secondary" id="allow">Allow selected apps and open settings</button>
    <button class="text-button" id="disable">Disable and clear</button></details>`);
  $("#allow").onclick=guard(async()=>{
    const apps=$$("#detections input:checked").map(i=>i.value);
    if(!apps.length) throw Error("Select a payment app first.");
    await native.Vault.configure({apps});
  });
  $("#disable").onclick=guard(async()=>{await native.Vault.configure({apps:[]});await reviewInbox();});
  $("#check-update").onclick=guard(async()=>{
    const r=await api("/api/android",{auth:false});
    const installed=(await native.App.getInfo()).version;
    if(!r.available)return toast("Android release coming soon");
    if(r.version.slice(9).localeCompare(installed,undefined,{numeric:true})<=0)return toast("No newer release available.");
    if(confirm("Open the download page for "+r.version+"?"))window.open(window.monetaOrigin+"/download","_system");
  });
  $("#remind").onclick=guard(scheduleBills);
  $("#app-lock").textContent=locked()?"Disable device lock":"Lock on app background";
  $("#app-lock").onclick=guard(async()=>{
    await native.Vault.unlock();
    localStorage.setItem("lock",locked()?"off":"on");
    $("#app-lock").textContent=locked()?"Disable device lock":"Lock on app background";
  });
  native.App.addListener("backButton",()=>{
    const modal=$(".modal-backdrop.open");
    if($("dialog[open]")) $$("dialog[open]").at(-1).close();
    else if(modal) closeModal(modal);
    else if($("#sidebar").classList.contains("open")) $("#mobile-backdrop").click();
    else if(!$("#page-dashboard").classList.contains("active")) setPage("dashboard");
    else native.App.minimizeApp();
  });
  native.App.addListener("appStateChange",guard(async({isActive})=>{
    if(!isActive && locked()) document.body.classList.add("locked");
    if(isActive){
      if(locked()) await lockDevice();
      await handleWidget();
      await reviewInbox();
      if(pending.length) synchronize();
    }
  }));
  setInterval(()=>{if(!document.hidden && navigator.onLine && pending.length && !document.body.classList.contains("locked")) synchronize();},60000);
}
function setupWorkspace(){
  setupLanguage();
  setupRange();
  setupTools();
  setupEmail();
  setupEntry();
  setupFlow();
  $("#system").checked=!!localStorage.getItem("follow-system");
  $("#system").onchange=()=>{
    if($("#system").checked) localStorage.setItem("follow-system","yes");
    else localStorage.removeItem("follow-system");
    setTheme(state.theme,false);
  };
  systemTheme.onchange=()=>{if($("#system").checked) setTheme(state.theme,false);};
  $("#logout-all").onclick=guard(async()=>{await signOut(true);location.reload();});
  $("#sync").onclick=synchronize;
  window.addEventListener("online",synchronize);
  $("#scope").onchange=renderDashboard;
  $("#privacy").onclick=()=>{
    masked=!masked;
    $("#privacy").setAttribute("aria-label",masked?"Show amounts":"Hide amounts");
    $("#privacy").innerHTML=icon(masked?"eye-off":"eye");
    renderAll();
  };
  $("#from").value=currentMonth+"-01";$("#until").value=Finance.day();
  for(const el of $$("#range,#from,#until")) el.onchange=updateCharts;
  $("#accounts").onclick=guard(async e=>{
    const id=e.target.dataset.archive;
    if(id) await walletAction({action:"archive",id});
  });
  for(const form of $$("#wallet-create,#move")) form.onsubmit=guard(async event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(form));
    const button=$("button",form);
    button.disabled=true;
    try{
      if(form.id==="move") await walletAction({...data,amount:Number(data.amount),action:"transfer",id:crypto.randomUUID()});
      else await walletAction({...data,opening:Number(data.opening),action:"create"});
      form.reset();renderBooks();toast("Saved.");
    } finally {button.disabled=false;}
  });
  $("#add-mobile").onclick=()=>openTransactionModal();
  $("#transfer").onclick=()=>{closeModal($("#transaction-modal"));setPage("wallets");$("#move select").focus();};
  $("#duplicate").onclick=()=>{
    $("#transaction-id").value="";$("#transaction-id").dataset.revision="";$("#duplicate").hidden=true;
    $("#transaction-modal-title").textContent="Duplicate transaction";
    $("#save-transaction").textContent="Save copy";
  };
  $("#parse").onclick=()=>{
    const parsed=Finance.parse($("#phrase").value);
    if(!parsed) return showFormError("Try “Spent 120 on biryani through PhonePe”.");
    $(`[data-type="${parsed.type}"]`).click();
    for(const name of ["title","amount","category","date"]) $("#transaction-"+name).value=parsed[name];
    if(enhanced) $("#payment").value=parsed.payment;
    $("#form-error").textContent="";
    $("#transaction-modal-title").textContent="Review transaction";
  };
  $("#recent-transactions").onclick=e=>{
    const id=e.target.closest("[data-edit]")?.dataset.edit;
    if(id) openTransactionModal(state.transactions.find(t=>t.id===id));
  };
  $("#calendar").onclick=e=>{
    const day=e.target.dataset.day;
    if(day) $("#day-total").textContent="Day "+day+" · "+formatMoney(sum(getMonthTransactions(reportMonth,"expense").filter(t=>+t.date.slice(-2)===+day)));
  };
  $("#print").onclick=()=>window.print();
  $("#print").hidden=!!native;
  $("#wrapped").onclick=()=>{ $("#mask").checked=true;drawStory();$("#story").showModal(); };
  $("#mask").onchange=$("#annual").onchange=drawStory;
  $("#done").onclick=()=>$("#story").close();
  $("#png").onclick=guard(async()=>{
    const url=$("#story canvas").toDataURL();
    if(native){
      const file=await native.Filesystem.writeFile({directory:"CACHE",path:"Moneta.png",data:url.split(",")[1]});
      await native.Share.share({files:[file.uri]});
    } else {
      const link=document.createElement("a");link.download="Moneta.png";link.href=url;link.click();
    }
  });
  let touch;
  document.addEventListener("touchstart",e=>{touch={x:e.touches[0].clientX,y:e.touches[0].clientY,scroll:scrollY};},{passive:true});
  document.addEventListener("touchend",e=>{
    if(!touch || $(".modal-backdrop.open")) return;
    const dx=e.changedTouches[0].clientX-touch.x,dy=e.changedTouches[0].clientY-touch.y;
    const row=e.target.closest("#transaction-table-body tr");
    if(row && Math.abs(dx)>90 && Math.abs(dy)<35) $(dx<0?"[data-delete]":"[data-edit]",row)?.click();
    if(!touch.scroll && dy>120 && Math.abs(dx)<40 && $("#page-dashboard").classList.contains("active")) {if(isGuest)renderAll();else synchronize();}
    touch=null;
  },{passive:true});
}
function setupEmail(){
  const dialog=$("#email-dialog"),form=$("#mail-form"),fields=form.elements;
  let purpose;
  api("/api/auth/email",{auth:false}).then(r=>{$("#forgot").hidden=$("#verify").hidden=!r.enabled;}).catch(()=>{});
  function open(verify){
    form.reset();purpose=verify?"verify":"reset";
    fields.email.value=verify?currentUser.email:$("#login-email").value;
    fields.email.readOnly=verify;
    fields.code.parentElement.hidden=fields.password.parentElement.hidden=true;
    fields.code.required=fields.password.required=false;
    $("#mail-heading").textContent=verify?"Verify your email":"Reset password";
    $("#mail-submit").textContent="Send code";
    $("output",form).textContent="";
    dialog.showModal();
  }
  $("#forgot").onclick=()=>open(false);
  $("#verify").onclick=()=>open(true);
  $("#cancel-mail").onclick=()=>dialog.close();
  form.onsubmit=async e=>{
    e.preventDefault();
    $("#mail-submit").disabled=true;
    try {
      await api("/api/auth/email",{method:"POST",auth:purpose==="verify",body:{purpose,...Object.fromEntries(new FormData(form))}});
      if(fields.code.required){
        form.reset();dialog.close();toast(purpose==="verify"?"Email verified.":"Password updated. Sign in again.");
      }else{
        fields.email.readOnly=true;
        fields.code.parentElement.hidden=false;fields.code.required=true;
        fields.password.parentElement.hidden=purpose==="verify";fields.password.required=purpose==="reset";
        $("output",form).textContent="If registered, check your email. The code expires after 15 minutes.";
        $("#mail-submit").textContent="Confirm";
      }
    }catch(e){$("output",form).textContent=e.message;}
    finally{$("#mail-submit").disabled=false;}
  };
}

function purchaseEstimate(purchase,row){
  if(!purchase) return "";
  const estimate=allowance();
  const available=Math.max(0,estimate.liquid-estimate.reserved-estimate.bills);
  const shortfall=Math.max(0,purchase-available);
  const days=(Date.parse($("#buy-date").value)-Date.parse(Finance.day()))/86400000;
  const full=previousMonths(currentMonth,4).slice(0,-1).map(m=>getMonthTransactions(m)).filter(r=>r.length);
  const monthly=full.length?Finance.net(full.flat())/100/full.length:0;
  const duration=monthly>0?Math.ceil(shortfall/monthly*30.44):Infinity;
  return '<p>Today, after scheduled bills and goal reserves</p>'+row("Unreserved funds",available)+row("Extra savings needed",shortfall)+
    row("Budget-aware headroom after purchase",estimate.free-purchase)+
    (days>0?row("Save per day",shortfall/days)+row("Monthly equivalent",shortfall/days*30.44):"")+
    (!shortfall?"<p>Already covered by liquid funds. Check the budget impact below.</p>":
    duration<36500?'<p>Estimated funding date · '+formatDate(shiftDay(Finance.day(),duration))+' assuming the average net savings of '+formatMoney(monthly)+' from '+full.length+' previous recorded months continues.</p>':
    '<p>No positive recent savings trend for a funding date.</p>');
}
function renderDonut(){
  const data=getMonthTransactions(dashboardMonth,"expense");
  const previous=getMonthTransactions(previousMonths(dashboardMonth,2)[0],"expense");
  const groups=EXPENSE_CATEGORIES.map(category=>{
    const total=rows=>sum(rows.filter(t=>t.category===category));
    return {category,value:total(data),prior:total(previous)};
  }).filter(g=>g.value>0).sort((a,b)=>b.value-a.value);
  $(".donut").hidden=!groups.length||masked;
  const inspect=category=>{reportMonth=dashboardMonth;inspectCategory(category);};
  drawChart("donut","donut","doughnut",{labels:groups.map(g=>g.category),datasets:[{data:groups.map(g=>g.value),backgroundColor:groups.map(g=>categoryColor(g.category)),borderWidth:1}]},
    {responsive:true,maintainAspectRatio:false,cutout:"72%",onClick:(_,hits)=>{if(hits.length) inspect(groups[hits[0].index].category);},plugins:{legend:{display:false}}},!!groups.length,"empty-donut");
  $("#dashboard-categories").innerHTML=groups.map(g=>`<button type="button" class="mini-category-row" data-spending="${escapeHtml(g.category)}"><span><i class="category-color-dot" style="background:${categoryColor(g.category)}"></i> ${escapeHtml(g.category)} · ${Math.round(g.value*100/sum(data))}%</span><span>${formatMoney(g.value)}${g.prior?`<small> ${Math.round((g.value/g.prior-1)*100)}% vs prior</small>`:""}</span></button>`).join("")||'<div class="empty-inline">No category spending this month.</div>';
  $("#dashboard-categories").onclick=e=>{const el=e.target.closest("[data-spending]");if(el) inspect(el.dataset.spending);};
}
function renderRange(){
  const scope=$("#account-report");
  choices(scope,scope.value||"*",true);
  const start=$("#begin").value,end=$("#end").value;
  const valid=start && end && start<=end;
  $("#range-export").disabled=!valid;
  if(!valid){$("#range-summary").textContent="Select a valid date range.";return;}
  const rows=state.transactions.filter(t=>t.date>=start&&t.date<=end&&(scope.value==="*"||t.wallet===scope.value));
  const income=sum(rows.filter(t=>t.type==="income")),expense=sum(rows.filter(t=>t.type==="expense"));
  const days=(Date.parse(end)-Date.parse(start))/86400000+1;
  $("#range-summary").innerHTML=line("Income",formatMoney(income))+line("Spent",formatMoney(expense))+line("Net",formatMoney(income-expense))+
    line("Savings rate",income?Math.round((income-expense)/income*100)+"%":"—")+line("Daily average",formatMoney(expense/days))+
    line("Closing balance including transfers",formatMoney(Finance.balance(state.transactions,books.wallets,books.transfers,scope.value,end)))+
    "<small>Assumes all opening balances existed before the reporting period.</small>";
  $("#range-export").onclick=()=>exportCsv(rows);
}
function setupRange(){
  $("#period").onchange=()=>{
    const today=Finance.day();
    if($("#period").value!=="custom"){
      $("#end").value=today;
      $("#begin").value=({day:today,week:shiftDay(today,-6),month:today.slice(0,7)+"-01",year:today.slice(0,4)+"-01-01"})[$("#period").value];
    }
    renderRange();
  };
  $("#period").onchange();
  $("#begin").onchange=$("#end").onchange=()=>{$("#period").value="custom";renderRange();};
  $("#account-report").onchange=renderRange;
}

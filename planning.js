function goalForecast(p){
  const months=p.monthly?Math.ceil(Math.max(0,p.amount-p.saved)/p.monthly):0;
  const finish=new Date();
  finish.setMonth(finish.getMonth()+months,1);
  return line((p.priority||"Normal")+" priority",p.target?formatDate(p.target):"No deadline")+
    (p.monthly?line("At "+formatMoney(p.monthly)+"/month",months?monthLabel(monthKey(finish)):"Funded"):"");
}
function forecast(){
  const budget=budgetsFor(budgetMonth).monthly;
  const spent=sum(getMonthTransactions(budgetMonth,"expense"));
  const date=monthDate(budgetMonth);
  const length=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
  const elapsed=budgetMonth===currentMonth?new Date().getDate():length;
  $("#forecast").innerHTML=(budgetMonth===currentMonth?line("Projected at today's pace",formatMoney(spent*length/elapsed)):"")+
    (budget?line("Daily allowance over remaining days",formatMoney(Math.max(0,budget-spent)/(budgetMonth<currentMonth?1:length-elapsed+1))):"Set a monthly limit to get alerts.")+
    (budget && spent/budget*100>=Number($("#threshold").value)?'<p class="insight-note">You have used '+Math.round(100*spent/budget)+'% of the budget.</p>':"");
  $("#rollover").hidden=!budget||budgetMonth>=currentMonth||spent>=budget;
}
const trackers = kind => (books.trackers||[]).filter(t=>t.kind===kind);
const toCents = n=>Math.round(Number(n)*100);
const shiftDay = (day,offset)=>new Date(Date.parse(day)+86400000*offset).toISOString().slice(0,10);
const amountField='<label>Amount<input type="number" required name="amount" min="0.01" step=".01"></label>';
const personOptions=d=>d.members.map((m,i)=>`<option value="${i}">${escapeHtml(m)}</option>`).join("");
const outstanding=d=>d.cents-d.payments.reduce((n,p)=>n+p.cents,0);
function settlements(d){
  const net=d.members.map(()=>0);
  for(const e of d.entries){
    net[e.payer]+=e.cents;
    e.shares.forEach((share,i)=>net[i]-=share);
  }
  const lines=[];
  for(let i=0;i<net.length;i++){
    if(net[i]>=0) continue;
    for(let j=0;j<net.length&&net[i]<0;j++){
      if(net[j]<=0) continue;
      const amount=Math.min(-net[i],net[j]);
      net[i]+=amount; net[j]-=amount;
      lines.push(d.members[i]+" → "+d.members[j]+" · "+formatMoney(amount/100));
    }
  }
  return lines.join("\n")||"All settled";
}
function splitShares(d,o,cents){
  const size=d.members.length;
  if(o.mode==="Settlement"){
    if(o.payer===o.receiver) throw Error("Choose different people.");
    return d.members.map((_,i)=>i===Number(o.receiver)?cents:0);
  }
  const weights=o.mode==="Equal"?d.members.map(()=>1):o.values.split(",").map(toCents);
  const total=weights.reduce((a,b)=>a+b,0);
  if(weights.length!==size || weights.some(x=>!Number.isSafeInteger(x)||x<0) ||
    (o.mode==="Percentage"&&total!==10000)||(o.mode==="Custom"&&total!==cents)) throw Error("Enter one value per participant adding up to 100% or the full amount.");
  if(o.mode==="Custom") return weights;
  const shares=weights.map(w=>Math.floor(cents*w/total));
  let left=cents-shares.reduce((a,b)=>a+b,0);
  for(let i=0;left && i<size;i++) if(weights[i]){shares[i]++;left--;}
  return shares;
}
async function storeTracker(t){
  if(!isGuest) await api("/api/trackers",{method:"POST",body:t});
  books.trackers=(books.trackers||[]).filter(item=>item.id!==t.id);
  if(!t.remove) books.trackers.unshift({...t,revision:t.revision+1});
  renderAll();
}
function renderTools(){
  const kind=$("#tool").value;
  const list=trackers(kind);
  $("#tracker").hidden=!enhanced;
  const sumLoans=direction=>list.filter(t=>t.details.direction===direction).reduce((n,t)=>n+outstanding(t.details),0)/100;
  $("#tool-summary").innerHTML=!enhanced?"Requires the updated Moneta server.":kind==="loan"?
    line("You owe",formatMoney(sumLoans("borrowed")))+line("You are owed",formatMoney(sumLoans("lent")))+line("Net",formatMoney(sumLoans("lent")-sumLoans("borrowed"))):"";
  $("#records").innerHTML=list.map(t=>{
    const d=t.details;
    let content="";
    if(kind==="loan"){
      content=line(d.direction==="lent"?"They owe":"You owe",formatMoney(outstanding(d)/100))+line(d.notes,d.due?formatDate(d.due):"No due date")+
        d.payments.map(p=>line(formatDate(p.day),formatMoney(p.cents/100))).join("")+
        (outstanding(d)?'<form class="stack">'+amountField+'<button class="button button-secondary">Log repayment</button></form>':"Settled");
    } else if(kind==="group"){
      content='<pre>'+escapeHtml(settlements(d))+'</pre><button class="text-button" data-copy>Copy settlement summary</button>'+
        d.entries.map(e=>line(e.title+" · "+d.members[e.payer],formatMoney(e.cents/100))).join("")+
        `<form class="stack"><label>Expense or payment<input name="title" maxlength="70" required></label>${amountField}
        <label>Paid by<select name="payer">${personOptions(d)}</select></label>
        <label>Split method<select name="mode"><option>Equal</option><option>Percentage</option><option>Custom</option><option>Settlement</option></select></label>
        <label hidden>Amounts or percentages for ${escapeHtml(d.members.join(", "))}<input name="values" placeholder="Comma-separated values"></label>
        <label hidden>Paid to<select name="receiver">${personOptions(d)}</select></label>
        <button class="button button-secondary">Record</button></form>`;
    } else if(kind==="limit"){
      const spent=sum(state.transactions.filter(t=>t.type==="expense"&&t.date>=d.start&&t.date<=d.end));
      content=line(formatDate(d.start),formatDate(d.end))+line("Remaining",formatMoney(d.cents/100-spent))+`<progress value="${toCents(spent)}" max="${d.cents}"></progress>`;
    } else {
      const end=shiftDay(d.start,d.days-1);
      let streak=0;
      for(let i=d.checks.length-1;i>=0 && d.checks[i]===shiftDay(d.checks.at(-1),-streak);i--) streak++;
      content=line(d.goal,formatDate(end))+line("Latest streak",streak+" days")+line(d.checks.length===d.days?"Completed ✓":d.checks.length>=7?"One week earned":"Days logged",d.checks.length+" / "+d.days)+
        `<progress value="${d.checks.length}" max="${d.days}"></progress>`+
        (Finance.day()<=end&&!d.checks.includes(Finance.day())?'<form><button class="button button-secondary">Mark today complete</button></form>':"");
    }
    return `<article class="card stack" data-record="${escapeHtml(t.id)}"><div class="line"><h2>${escapeHtml(t.title)}</h2><button class="text-button" data-drop>Remove</button></div>${content}</article>`;
  }).join("");
}
function setupTools(){
  $("#threshold").value=localStorage.getItem("threshold")||"75";
  $("#threshold").onchange=()=>{localStorage.setItem("threshold",$("#threshold").value);forecast();};
  $("#limits").onclick=()=>{$("#tool").value="limit";$("#tool").onchange();setPage("tools");};
  $("#rollover").onclick=()=>{
    const previous=budgetsFor(budgetMonth);
    const remainder=previous.monthly-sum(getMonthTransactions(budgetMonth,"expense"));
    const d=monthDate(budgetMonth);d.setMonth(d.getMonth()+1);
    budgetMonth=$("#budget-month").value=monthKey(d);
    renderBudgets();openBudgetModal();
    $("#monthly-budget-input").value=((budgetsFor(budgetMonth).monthly||previous.monthly)+remainder).toFixed(2);
    toast("Review the new limit before saving.");
  };
  $("#tool").onchange=()=>{
    const kind=$("#tool").value;
    const forms={
      loan:'<label>Direction<select name="direction"><option value="lent">I lent</option><option value="borrowed">I borrowed</option></select></label>'+amountField+'<label>Due date<input type="date" name="due"></label><label>Notes<input name="notes" maxlength="180"></label>',
      group:'<label>People, including yourself<input name="people" required placeholder="Names separated by commas"></label>',
      limit:amountField+`<label>Start<input name="start" type="date" value="${Finance.day()}" required></label><label>End<input name="end" type="date" value="${shiftDay(Finance.day(),6)}" required></label>`,
      challenge:'<label>Daily check-in goal<input name="goal" maxlength="100" list="ideas" required></label><datalist id="ideas"><option>Save 100 today</option><option>Skip unnecessary spending</option><option>Make a weekly deposit</option></datalist><label>Days<input name="days" type="number" min="1" max="366" value="30" required></label>'
    };
    $("#tracker").innerHTML='<label>'+(kind==="loan"?"Person":"Name")+'<input name="title" required maxlength="70"></label>'+forms[kind]+'<button class="button button-primary">Create</button>';
    renderTools();
  };
  $("#tool").onchange();
  $("#tracker").onsubmit=guard(async event=>{
    event.preventDefault();
    const form=event.target;
    const {title,amount,people,days,...fields}=Object.fromEntries(new FormData(form));
    const details={start:Finance.day(),...fields};
    if(amount) details.cents=toCents(amount);
    if(days) Object.assign(details,{days:Number(days),checks:[]});
    if(fields.direction) details.payments=[];
    if(people!==undefined){
      const members=people.split(",").map(m=>m.trim());
      if(members.length<2||new Set(members).size!==members.length||members.some(m=>!m||m.length>40)) throw Error("Enter at least two distinct names.");
      Object.assign(details,{members,entries:[]});
    }
    if(details.end<details.start) throw Error("End must be on or after start.");
    await storeTracker({id:crypto.randomUUID(),revision:0,kind:$("#tool").value,title,details});
    form.reset();
  });
  const record=el=>books.trackers.find(t=>t.id===el.closest("[data-record]").dataset.record);
  $("#records").onchange=e=>{
    if(e.target.name!=="mode") return;
    const els=e.target.form.elements;
    els.values.parentElement.hidden=!["Custom","Percentage"].includes(e.target.value);
    els.receiver.parentElement.hidden=e.target.value!=="Settlement";
  };
  $("#records").onclick=guard(async e=>{
    if(e.target.matches("[data-copy]")){
      await navigator.clipboard.writeText(settlements(record(e.target).details));toast("Copied.");
    }
    if(e.target.matches("[data-drop]")){
      const t=record(e.target);
      requestConfirmation("Remove this record and its history?","Remove",guard(()=>storeTracker({...t,remove:true})));
    }
  });
  $("#records").onsubmit=guard(async event=>{
    event.preventDefault();
    const t=structuredClone(record(event.target)),d=t.details;
    const data=Object.fromEntries(new FormData(event.target));
    const day=Finance.day(),cents=toCents(data.amount);
    if(t.kind==="loan"){
      if(cents>outstanding(d)) throw Error("Payment exceeds the outstanding amount.");
      d.payments.push({cents,day});
    } else if(t.kind==="group") d.entries.push({day,title:data.title,payer:Number(data.payer),shares:splitShares(d,data,cents),cents});
    else d.checks.push(day);
    await storeTracker(t);
  });
}

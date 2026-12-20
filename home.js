const layoutKey=()=>"home:"+(currentUser?.id||"device");
const actions={wallets:"Accounts",budgets:"Budgets",plans:"Goals & bills",tools:"Money tools",ai:"Assistant",reports:"Insights"};
const cards=["Cash flow","Monthly budget","Recent transactions","Goals & bills"];
function layoutPrefs(){
  const raw=JSON.parse(localStorage.getItem(layoutKey())||"null")||{};
  const clean=(values,allowed)=>Array.isArray(values)?[...new Set(values.filter(x=>allowed.includes(x)))]:[];
  const order=clean(raw.order,cards);
  return {order:order.concat(cards.filter(x=>!order.includes(x))),hidden:clean(raw.hidden,cards),
    links:raw.links?clean(raw.links,Object.keys(actions)):["wallets","budgets","plans"],chart:raw.chart==="bar"?"bar":"line"};
}
function initLayout(){
  let prefs=layoutPrefs();
  const nodes=$$(".dashboard-grid>article");
  function apply(){
    nodes.forEach((el,i)=>{el.hidden=prefs.hidden.includes(cards[i]);el.style.order=prefs.order.indexOf(cards[i]);});
    $("#quick-links").replaceChildren(...prefs.links.map(key=>{
      const button=document.createElement("button");button.className="text-button";button.textContent=translate(actions[key]);button.onclick=()=>setPage(key);return button;
    }));
  }
  function options(){
    $("#layout-options").innerHTML=prefs.order.map((name,i)=>`<div class="line"><label><input type="checkbox" data-card="${name}" ${prefs.hidden.includes(name)?"":"checked"}> ${translate(name)}</label>
      <button class="text-button" data-up="${i}" ${i?"":"disabled"}>Move up</button></div>`).join("")+
      '<label>Chart <select class="select-control" id="chart-style"><option value="line">Line</option><option value="bar">Bar</option></select></label><h3>Quick actions</h3>'+
      Object.entries(actions).map(([k,v])=>`<label><input type="checkbox" data-link="${k}" ${prefs.links.includes(k)?"checked":""}> ${translate(v)}</label>`).join("");
    $("#chart-style").value=prefs.chart;
  }
  apply();
  $("#customize").onclick=()=>{prefs=layoutPrefs();options();$("#layout-dialog").showModal();};
  $("#layout-options").onchange=()=>{
    prefs.chart=$("#chart-style").value;
    prefs.hidden=$$("[data-card]:not(:checked)").map(el=>el.dataset.card);
    prefs.links=$$("[data-link]:checked").map(el=>el.dataset.link);
  };
  $("#layout-options").onclick=e=>{
    const i=Number(e.target.dataset.up);
    if(i>0){prefs.order.splice(i-1,0,...prefs.order.splice(i,1));options();}
  };
  $("#defaults").onclick=()=>{prefs={order:cards.slice(),hidden:[],links:["wallets","budgets","plans"],chart:"line"};options();};
  $("#layout-done").onclick=()=>{
    if(!demoMode)localStorage.setItem(layoutKey(),JSON.stringify(prefs));
    apply();$("#layout-dialog").close();updateCharts();
  };
}
function renderInsights(){
  const today=Finance.day(),date=new Date();
  const out=getMonthTransactions(currentMonth,"expense").filter(t=>t.date<=today);
  const income=sum(getMonthTransactions(currentMonth,"income").filter(t=>t.date<=today));
  const spent=sum(out),limit=budgetsFor(currentMonth).monthly;
  const projection=spent*new Date(date.getFullYear(),date.getMonth()+1,0).getDate()/date.getDate();
  const median=out.map(t=>t.amount).sort((a,b)=>a-b)[Math.floor(out.length/2)];
  const unusual=out.filter(t=>t.amount>3*median);
  $("#prediction").innerHTML=out.length?line("Month-end at today’s pace",formatMoney(projection))+
    (out.length>=5&&unusual.length?line("Over 3× the median expense",unusual.length):"")+
    (limit&&projection>limit?line("Trim daily to stay on track",formatMoney((projection-limit)/allowance().days)):""):"";
  const bills=plans.filter(p=>p.kind==="bill"&&!p.paused).sort((a,b)=>a.due.localeCompare(b.due));
  $("#renewals").innerHTML=bills.length?"<h3>Next renewals</h3>"+bills.map(p=>line(formatDate(p.due),p.title)).join(""):"";
  const months=previousMonths(currentMonth,6);
  function worth(day){
    const loans=trackers("loan").map(t=>t.details).filter(d=>d.start<=day);
    const amount=direction=>loans.filter(d=>d.direction===direction).reduce((n,d)=>n+outstanding({...d,payments:d.payments.filter(p=>p.day<=day)}),0)/100;
    const accountsTotal=Finance.balance(state.transactions,books.wallets,books.transfers,"*",day);
    const lent=amount("lent"),owed=amount("borrowed");
    return {accountsTotal,lent,owed,total:accountsTotal+lent-owed};
  }
  const w=worth(today);
  $("#worth-summary").innerHTML=line("Account balances",formatMoney(w.accountsTotal))+line("Money owed to you",formatMoney(w.lent))+line("Outstanding debt",formatMoney(w.owed))+line("Estimated net worth",formatMoney(w.total));
  const prior=sum(getMonthTransactions(months[4],"expense"));
  const tests=[[income>0,"Saved at least 20% of income",spent<=income*.8],[!!limit,"Within budget",spent<=limit],
    [prior>0,"Savings wallets cover last month",books.wallets.filter(w=>w.kind==="Savings").reduce((n,w)=>n+balance(w.id),0)>=prior],
    [income>0,"Debt under a month’s income",w.owed<income],[prior>0&&spent>0,"Projected spending within 20% of last month",Math.abs(projection-prior)<=prior*.2]].filter(t=>t[0]);
  $("#health-result").innerHTML=tests.length?line("Current month",Math.round(100*tests.filter(t=>t[2]).length/tests.length)+" / 100")+tests.map(t=>line(t[1],t[2]?"Yes":"No")).join(""):"Record income or a budget to begin.";
  drawChart("worth","worth-chart","line",{labels:months,datasets:[{label:"Net worth",borderColor:"#10b981",data:months.map(m=>worth(m===currentMonth?today:Finance.day(new Date(+m.slice(0,4),+m.slice(5),0))).total)}]},chartOptions(),state.transactions.length||books.wallets.length||trackers("loan").length,"worth-empty");
}

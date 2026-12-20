(() => {
  const cents = value => Math.round(value * 100);
  const day = (date = new Date()) => [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
  const net = rows => rows.reduce((n,t) => n + cents(t.amount)*(t.type==="expense"?-1:1),0);
  function balance(rows, wallets, transfers, id="*", today=day()) {
    const match = key => id==="*" || (key||"")===id;
    return (wallets.reduce((n,w)=>n+(match(w.id)?w.opening:0),0)
      + net(rows.filter(t=>t.date<=today && match(t.wallet)))
      + transfers.reduce((n,t)=>n+(t.day<=today?t.cents*(Number(match(t.destination))-Number(match(t.source))):0),0))/100;
  }

  function safe(rows, wallets, transfers, plans, limit, today=day()) {
    const month=today.slice(0,7);
    const days=new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate()-Number(today.slice(-2))+1;
    const liquid=cents(balance(rows,wallets,transfers,"*",today))-wallets.filter(w=>w.kind==="Credit card")
      .reduce((n,w)=>n+Math.max(0,cents(balance(rows,wallets,transfers,w.id,today))),0);
    const spent=-net(rows.filter(t=>t.type==="expense" && t.date.startsWith(month) && t.date<=today));
    const reserved=plans.reduce((n,p)=>n+(p.kind==="goal"?cents(p.saved):0),0);
    const bills=plans.reduce((n,p)=>n+(p.kind==="bill" && !p.paused && p.due.slice(0,7)<=month?cents(p.amount):0),0)
      -net(rows.filter(t=>t.date>today && t.date.startsWith(month) && t.type==="expense"));
    const budget=limit?cents(limit)-spent:null;
    const free=Math.min(liquid-reserved,budget??Infinity)-bills;
    return {days, liquid:liquid/100, reserved:reserved/100, bills:bills/100,
      remaining:budget===null?null:budget/100, daily:Math.max(0,Math.floor(free/days))/100, free:free/100};
  }

  function parse(input) {
    const match=input.replaceAll(",","").trim().match(/^(?:(spent|paid|received|earned)\s+)?(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\s+(?:(?:on|at|for|from|to)\s+)?(.+?)(?:\s+(?:through|via|using|by|with)\s+(phonepe|google pay|gpay|bhim|paytm|upi|cash|debit card|credit card|bank transfer))?$/i);
    if(!match || !Number(match[2])) return null;
    const [,verb,amount,name,method]=match;
    const type=/received|earned/i.test(verb)?"income":"expense";
    const rules=type==="income"?{Salary:/salary|paycheck/i,Freelancing:/freelance/i,Gift:/gift/i}:
      {Food:/food|biryani|lunch|swiggy|zomato|dinner|tea|coffee|breakfast|grocer/i,Transportation:/uber|ola|bus|train|metro|fuel/i,
       Shopping:/amazon|flipkart|clothes/i,Healthcare:/medicine|hospital/i,"Bills & Utilities":/rent|recharge|electricity/i,Entertainment:/movie|netflix/i};
    const category=Object.keys(rules).find(k=>rules[k].test(name))||"Other";
    const payment=["Cash","UPI","UPI · PhonePe","UPI · Google Pay","UPI · Paytm","UPI · BHIM","Debit card","Credit card","Bank transfer"]
      .find(x=>method && x.toLowerCase().endsWith(method.toLowerCase().replace("gpay","google pay")))||"";
    return {type,amount:Number(amount),category,payment,title:name[0].toUpperCase()+name.slice(1),date:day()};
  }
  globalThis.Finance={balance,safe,parse,day,net};
})();

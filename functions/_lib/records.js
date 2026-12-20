import {text,validDate,validMonth,validTransaction,EXPENSE_CATEGORIES} from "./validation.js";
export const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=1e12;
export function valid(kind,d){
  if(!d || typeof d!=="object" || !validDate(d.start)) return false;
  switch(kind){
    case "loan":
      return ["lent","borrowed"].includes(d.direction) && positive(d.cents) && (!d.due||validDate(d.due))
        && typeof d.notes==="string" && d.notes.length<=180 && Array.isArray(d.payments)
        && d.payments.every(p=>positive(p?.cents)&&validDate(p.day)) && d.payments.reduce((n,p)=>n+p.cents,0)<=d.cents;
    case "limit":
      return positive(d.cents)&&validDate(d.end)&&d.start<=d.end;
    case "challenge":
      return positive(d.days)&&d.days<=366&&typeof d.goal==="string"&&d.goal.length<=100&&Array.isArray(d.checks)
        && d.checks.every(validDate)&&new Set(d.checks).size===d.checks.length;
    case "group":
      return Array.isArray(d.members)&&d.members.length>=2&&d.members.length<=30&&d.members.every(m=>text(m,40))
        && Array.isArray(d.entries)&&d.entries.every(e=>text(e?.title,70)&&validDate(e.day)&&positive(e.cents)
          && Number.isInteger(e.payer)&&e.payer>=0&&e.payer<d.members.length&&Array.isArray(e.shares)
          && e.shares.length===d.members.length&&e.shares.every(v=>v===0||positive(v))&&e.shares.reduce((a,b)=>a+b,0)===e.cents);
  }
  return false;
}

export function validateRecords({state:s,books:b,plans}){
  const check=(ok,what)=>{if(!ok)throw Error("Invalid backup · "+what);};
  const money=n=>Number.isFinite(n)&&n>=0&&n<=1e10;
  const id=v=>typeof v==="string"&&/^[a-z0-9-]{1,80}$/i.test(v)&&!Object.hasOwn(Object.prototype,v);
  const flag=v=>v==null||v===0||v===1||typeof v==="boolean";
  check(s&&b&&["INR","USD","GBP","EUR"].includes(s.currency)&&["dark","light"].includes(s.theme),"preferences");
  check(!s.name||text(s.name,80),"display name");
  for(const list of [s.transactions,b.wallets,b.transfers,b.trackers,plans]){
    check(Array.isArray(list)&&list.every(r=>id(r.id))&&new Set(list.map(r=>r.id)).size===list.length,"duplicate or missing IDs");
  }
  const wallets=new Set(["",...b.wallets.map(w=>w.id)]);
  for(const w of b.wallets)check(text(w.name,40)&&["Bank","Cash","Credit card","Digital wallet","Savings","Other"].includes(w.kind)
    &&Number.isSafeInteger(w.opening)&&/^#[a-f0-9]{6}$/i.test(w.color)&&flag(w.archived),"wallet");
  for(const t of s.transactions)check(validTransaction(t)&&wallets.has(t.wallet??"")&&
    (!t.clock||/^([01]\d|2[0-3]):[0-5]\d$/.test(t.clock))&&(!t.payment||text(t.payment,40)),"transaction");
  for(const t of b.transfers)check(wallets.has(t.source)&&wallets.has(t.destination)&&t.source!==t.destination&&positive(t.cents)&&validDate(t.day),"transfer");
  for(const p of plans)check(text(p.title,70)&&money(p.amount)&&p.amount>=.01&&money(p.saved)&&money(p.monthly||0)
    &&(!p.target||validDate(p.target))&&(!p.priority||["Low","Normal","High"].includes(p.priority))&&flag(p.paused)
    &&(p.kind==="goal"||p.kind==="bill"&&validDate(p.due)&&validDate(p.start||p.due)&&EXPENSE_CATEGORIES.includes(p.category)),"plan");
  check(Array.isArray(b.history)&&b.history.every(h=>plans.some(p=>p.id===h.goal&&p.kind==="goal")&&Number.isSafeInteger(h.delta)&&positive(h.recorded)),"goal history");
  for(const t of b.trackers)check(text(t.title,70)&&valid(t.kind,t.details)&&positive(t.revision),"money tools");
  check(s.budgetsByMonth&&typeof s.budgetsByMonth==="object"&&!Array.isArray(s.budgetsByMonth),"budgets");
  for(const [key,budget] of Object.entries(s.budgetsByMonth))check(validMonth(key)&&money(budget.monthly)&&budget.categories&&
    Object.entries(budget.categories).every(([c,v])=>EXPENSE_CATEGORIES.includes(c)&&money(v)),"budget");
  if(s.photos)for(const [key,value] of Object.entries(s.photos))check(s.transactions.some(t=>t.id===key)&&typeof value==="string"&&/^data:image\/(png|jpe?g|webp|heic|avif);base64,[a-z0-9+/]+=*$/i.test(value),"receipt");
}

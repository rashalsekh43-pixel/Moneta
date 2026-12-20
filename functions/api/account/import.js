import {authenticate} from "../../_lib/auth.js";
import {checkMutation,fail,readJson,json} from "../../_lib/http.js";
import {validateRecords} from "../../_lib/records.js";

// One D1 batch. Existing IDs win. A foreign owner's ID must abort the
// transaction, including dependent transfers or history, rather than skip.
export async function onRequestPost({request,env}){
  const denied=checkMutation(request);
  if(denied)return denied;
  const auth=await authenticate(request,env);
  if(auth.response)return auth.response;
  const {data,error}=await readJson(request,4000000);
  if(error)return error;
  try{validateRecords(data);}catch{return fail("Check backup amounts, dates and relationships.");}
  const {books:b,state:s,plans}=data,owner=auth.user.id;
  const writes=[], cents=v=>Math.round(v*100);
  const run=(sql,...args)=>writes.push(env.DB.prepare(sql).bind(...args));
  function insert(table,columns,rows){
    for(let i=0;i<rows.length;i+=250){
      const values=columns.split(",").map((_,j)=>"json_extract(value,'$["+j+"]')");
      run(`INSERT INTO ${table}(user_id,${columns}) SELECT ?,${values} FROM json_each(?) WHERE true
        ON CONFLICT(id) DO UPDATE SET user_id=NULL WHERE user_id<>excluded.user_id`,owner,JSON.stringify(rows.slice(i,i+250)));
    }
  }
  const now=Date.now();
  insert("wallets","id,name,kind,opening,color,archived",b.wallets.map(w=>[w.id,w.name,w.kind,w.opening,w.color,+!!w.archived]));
  insert("transactions","id,title,amount_cents,type,category,transaction_date,notes,wallet,payment,clock,created_at,updated_at",
    s.transactions.map(t=>[t.id,t.title,cents(t.amount),t.type,t.category,t.date,t.notes||"",t.wallet||"",t.payment||"",t.clock||"",Math.floor(now/1000),now]));
  insert("transfers","id,source,destination,cents,day",b.transfers.map(t=>[t.id,t.source,t.destination,t.cents,t.day]));
  insert("trackers","id,kind,title,details",b.trackers.map(t=>[t.id,t.kind,t.title,JSON.stringify(t.details)]));
  for(const p of plans){
    insert("plans","id,kind,title,amount_cents,saved_cents,category,start_date,next_date,priority,target_day,contribution,paused",
      [[p.id,p.kind,p.title,cents(p.amount),cents(p.saved),p.kind==="bill"?p.category:null,p.kind==="bill"?p.start||p.due:null,
        p.kind==="bill"?p.due:null,p.priority||"Normal",p.target||null,cents(p.monthly||0),+!!p.paused]]);
    const history=b.history.filter(h=>h.goal===p.id).reverse();
    if(history.length)run(`INSERT INTO goal_history(user_id,goal,delta,recorded)
      SELECT ?,?,json_extract(value,'$.delta'),json_extract(value,'$.recorded') FROM json_each(?) WHERE changes()=1`,owner,p.id,JSON.stringify(history));
  }
  for(const [month,limit] of Object.entries(s.budgetsByMonth)){
    for(const [category,amount] of Object.entries({...limit.categories,__monthly__:limit.monthly})){
      if(amount)run("INSERT INTO budgets VALUES(?,?,?,?,?,unixepoch(),unixepoch()) ON CONFLICT(user_id,month,category) DO NOTHING",crypto.randomUUID(),owner,month,category,cents(amount));
    }
  }
  try{
    const results=writes.length?await env.DB.batch(writes):[];
    return json({added:results.reduce((n,r)=>n+r.meta.changes,0)});
  }catch{return fail("Nothing merged. Check for conflicting wallet names, ownership or import size.",409);}
}

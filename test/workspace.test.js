import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

const moduleText = ["finance.js","planning.js","workspace.js","entry.js"]
  .map(name=>readFileSync(new URL("../"+name,import.meta.url),"utf8")).join("\n");
function client(extra={}) {
  const context={window:{translations:{en:{}}},localStorage:{getItem:()=>"en"},matchMedia:()=>({matches:false}),
    formatMoney:n=>String(n), $:()=>({}), ...extra};
  return runInNewContext(moduleText+`
    ;({readReceipt,splitShares,settlements,csvRows,writeEntry,synchronize,
      queue:()=>pending,enable:()=>{enhanced=true;}})`,context);
}
test("split totals conserve the last cent and settlements reverse the obligation",()=>{
  const {splitShares,settlements}=client();
  const g={members:["A","B","C"],entries:[]};
  const shares=splitShares(g,{mode:"Equal"},100);
  assert.deepEqual([...shares],[34,33,33]);
  assert.deepEqual([...splitShares(g,{mode:"Percentage",values:"25,25,50"},100)],[25,25,50]);
  assert.throws(()=>splitShares(g,{mode:"Custom",values:"1,2,3"},599));
  g.entries.push({payer:0,cents:100,shares});
  for(const payer of [1,2]) g.entries.push({payer,cents:33,shares:splitShares(g,{mode:"Settlement",payer,receiver:0},33)});
  assert.equal(settlements(g),"All settled");
});
test("receipt totals prefer grand total and CSV retains quoted commas and line breaks",()=>{
  const {readReceipt,csvRows}=client();
  const r=readReceipt("Merchant\n12/04/2026\nSubtotal 1,200\nGST 100\nGrand Total 1,300.00");
  assert.equal(r.total,"1300.00");assert.equal(r.tax,"100");assert.equal(r.date,"2026-04-12");
  assert.deepEqual([...csvRows('"Sale, Monday","Line 1\nLine 2"\n')[0]],["Sale, Monday","Line 1\nLine 2"]);
});
test("Android offline changes coalesce and conflicts preserve the local edit",async()=>{
  let snapshot;
  const state={transactions:[]};
  const app=client({window:{translations:{en:{}},Capacitor:{isNativePlatform:()=>true,
      Plugins:{Vault:{save:async ({value})=>{snapshot=JSON.parse(value);}}}}},
    document:{body:{classList:{contains:()=>false}}},currentUser:{id:"one"},isGuest:false,state,plans:[],navigator:{onLine:false},
    confirm:()=>false,api:async(path,options)=>{
      if(options) throw Object.assign(new Error("conflict"),{status:409});
      return {transaction:{id:"abc",amount:2,revision:3}};
    }});
  app.enable();
  const row={id:"abc",title:"Lunch",amount:1};
  await app.writeEntry(row,"POST");
  await app.writeEntry({...row,amount:4},"PUT");
  assert.equal(snapshot.pending.length,1);assert.equal(snapshot.pending[0].method,"POST");
  assert.equal(snapshot.state.transactions[0].amount,4);
  await app.writeEntry(row,"DELETE");
  assert.equal(app.queue().length,0);
  await app.writeEntry({...row,revision:1},"PUT");
  await app.synchronize();
  assert.equal(app.queue().length,1);
  assert.equal(state.transactions[0].amount,1);
});

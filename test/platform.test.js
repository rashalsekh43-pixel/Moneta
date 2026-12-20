import test from "node:test";
import assert from "node:assert/strict";
import "../finance.js";
const {safe,balance,parse}=globalThis.Finance;
test("reserves and unpaid bills are deducted once, including leap day",()=>{
 const rows=[{type:"income",amount:1000,date:"2024-02-01"},{type:"expense",amount:200,date:"2024-02-26"}];
 const plans=[{kind:"goal",saved:400},{kind:"bill",amount:100,due:"2024-02-29"}];
 const estimate=limit=>safe(rows,[],[],plans,limit,"2024-02-28");
 assert.equal(estimate(0).daily,150);
 assert.equal(estimate(500).daily,100);
 assert.equal(estimate(100).daily,0);
 assert.equal(estimate(0).days,2);
 assert.equal(safe(rows.slice(1),[],[],[],0,"2024-02-28").daily,0);
});
test("opening balances and transfers conserve cash",()=>{
 const args=[[],[{opening:50000,id:"a"}],[{source:"a",destination:"",day:"2024-01-01",cents:22334}]];
 assert.equal(balance(...args),500);
 assert.equal(balance(...args,"a"),276.66);
 assert.equal(balance(...args,""),223.34);
});
test("parse local payment and reject missing amount",()=>{
 assert.deepEqual(parse("Spent 120 on biryani through PhonePe"),{type:"expense",title:"Biryani",payment:"UPI · PhonePe",category:"Food",amount:120,date:Finance.day()});
 assert.equal(parse("biryani"),null);
});

import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {Secret,TOTP} from "otpauth";
import {validateRecords} from "../functions/_lib/records.js";
import {onRequestPost as merge} from "../functions/api/account/import.js";
import {onRequestPost as factor} from "../functions/api/auth/factor.js";
import {onRequestPost as login} from "../functions/api/auth/login.js";
import {passwordHash,passwordSalt,sha256,secureToken} from "../functions/_lib/auth.js";
import {release} from "../functions/api/android.js";

function fixture(){
  const sql=new DatabaseSync(":memory:");
  for(const file of readdirSync("migrations").sort())sql.exec(readFileSync("migrations/"+file,"utf8"));
  const DB={prepare(query){
    return {bind(...args){
      const stmt=sql.prepare(query);
      return {all:()=>({results:stmt.all(...args)}),first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})};
    }};
  },batch(items){
    sql.exec("BEGIN");
    try{const result=items.map(s=>s.run());sql.exec("COMMIT");return result;}
    catch(err){sql.exec("ROLLBACK");throw err;}
  }};
  const env={DB,AUTHENTICATOR_KEY:secureToken()};
  async function account(id){
    const token=secureToken(),password=secureToken(),salt=passwordSalt(),email=id+"@example.org";
    sql.prepare("INSERT INTO users(id,full_name,email,password_hash,password_salt,created_at) VALUES(?,?,?,?,?,1)")
      .run(id,"Test",email,await passwordHash(password,salt),salt);
    sql.prepare("INSERT INTO sessions VALUES(?,?,9999999999,1)").run(await sha256(token),id);
    const send=(fn,data)=>fn({env,request:new Request("https://example.org/api/",{method:"POST",headers:{
      "Content-Type":"application/json",cookie:"__Host-moneta_session="+token},body:JSON.stringify(data)})});
    return {send,password,email};
  }
  return {sql,account};
}
function backup(){
  const day="2026-01-02";
  return {version:3,state:{currency:"INR",theme:"dark",transactions:[
    {id:"sale",wallet:"bank",amount:83.97,type:"expense",date:day,title:"Lunch",category:"Food"}],
    budgetsByMonth:{"2026-01":{monthly:800,categories:{Food:700}}}},
    books:{wallets:[{id:"bank",name:"Savings",kind:"Savings",color:"#007720",opening:90000}],
      transfers:[{id:"move",source:"bank",destination:"",day,cents:100}],
      history:[{goal:"bike",recorded:1000,delta:100},{goal:"bike",recorded:1001,delta:-50}],
      trackers:[{id:crypto.randomUUID(),kind:"loan",revision:1,title:"Debt",details:{direction:"lent",cents:500,notes:"",start:day,payments:[{day,cents:50}]}}]},
    plans:[{id:"bike",kind:"goal",amount:100,saved:.5,title:"Bike"},
      {id:"rent",kind:"bill",amount:500,category:"Other",title:"Rent",saved:0,paused:1,due:day}]};
}
test("Repeat merge keeps existing rows, associations and history. Cross-owner conflicts roll back",async()=>{
  const {account,sql}=fixture();
  const {send}=await account("first"),other=await account("second");
  const data=backup();
  for(let i=0;i<2;i++){
    const response=await send(merge,data);
    assert.equal(response.status,200);
    data.state.transactions[0].amount=100;
  }
  const count=table=>sql.prepare("select count(*) AS n from "+table).get().n;
  for(const key of ["wallets","transactions","transfers","trackers"])assert.equal(count(key),1);
  for(const key of ["plans","goal_history","budgets"])assert.equal(count(key),2);
  assert.equal(sql.prepare("select amount_cents from transactions where wallet='bank'").get().amount_cents,8397);
  data.books.wallets.unshift({id:"new",name:"Checking",kind:"Bank",color:"#007720",opening:0});
  assert.equal((await other.send(merge,data)).status,409);
  assert.equal(count("wallets"),1);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(),[]);
});
test("Reject invalid relationships, dates, colors and duplicate IDs",()=>{
  for(const mutate of [b=>b.books.wallets.pop(),b=>b.plans[0].id='"',b=>b.books.wallets[0].color='red"',
    b=>b.plans[1].due="2026-02-30",b=>b.state.transactions.push(b.state.transactions[0])]){
    const data=backup();mutate(data);assert.throws(()=>validateRecords(data));
  }
});
test("Second factor requires password, rejects replay and accepts one recovery login",async()=>{
  const {account,sql}=fixture();
  const {send,email,password}=await account("secure");
  const secret=new Secret(),code=new TOTP({secret}).generate(),recovery=secureToken().slice(0,32);
  const body={action:"enable",secret:secret.base32,password,code,recovery};
  assert.equal((await send(factor,{...body,password:"wrong"})).status,403);
  assert.equal((await send(factor,body)).status,200);
  assert.ok(!sql.prepare("SELECT sealed FROM authenticators").get().sealed.includes(body.secret));
  assert.equal((await send(login,{email,password})).status,403);
  assert.equal((await send(login,{email,password,code})).status,401);
  assert.equal((await send(login,{email,password,code:recovery})).status,200);
  assert.equal((await send(login,{email,password,code:recovery})).status,401);
});
test("Only the pinned production APK is offered",async t=>{
  const hash="a".repeat(64);
  assert.equal(await release({}),null);
  t.mock.method(globalThis,"fetch",async()=>Response.json({tag_name:"android-v1.1",published_at:"2026-01-01",assets:[{name:"Moneta.apk",digest:"sha256:"+hash}]}));
  assert.equal(await release({ANDROID_RELEASE_SHA256:"b".repeat(64)}),null);
  assert.match((await release({ANDROID_RELEASE_SHA256:hash})).url,/android-v1\.1\/Moneta\.apk$/);
});

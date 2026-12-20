import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {onRequestPost} from "../functions/api/auth/email.js";
import {verifyPassword,sha256} from "../functions/_lib/auth.js";

test("migration preserves existing ledger, reset codes are single use and revoke sessions",async t=>{
  const sql=new DatabaseSync(":memory:");
  const migrations=readdirSync("migrations").sort();
  sql.exec(readFileSync("migrations/"+migrations.shift(),"utf8"));
  sql.exec(`INSERT INTO users VALUES('a','Test','test@example.com','old','salt',1);
    INSERT INTO sessions VALUES('session','a',9999999999,1);
    INSERT INTO transactions VALUES('x','a','Legacy',1234,'expense','Food','2025-01-01','',1,1);`);
  for(const file of migrations) sql.exec(readFileSync("migrations/"+file,"utf8"));
  assert.equal(sql.prepare("select amount_cents from transactions").get().amount_cents,1234);
  const DB={
    prepare(query){return {bind(...args){
      const stmt=sql.prepare(query);
      return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})};
    }};},
    batch:list=>list.map(s=>s.run())
  };
  let code,delivery;
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    code=JSON.parse(options.body).text.split("\n").pop();
    return new Response("{}");
  });
  const send=data=>onRequestPost({env:{DB,MAIL_FROM:"test@example.com",RESEND_API_KEY:"stub"},
    waitUntil:task=>{delivery=task;},request:new Request("https://localhost/api/auth/email",{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"test@example.com",purpose:"reset",...data})
    })});
  assert.equal((await send({})).status,200);
  await delivery;
  assert.equal(sql.prepare("SELECT digest FROM email_actions").get().digest,await sha256(code));
  const password=crypto.randomUUID();
  assert.equal((await send({code:"0".repeat(32),password})).status,400);
  assert.ok(sql.prepare("SELECT * FROM sessions").get());
  assert.equal((await send({code,password})).status,200);
  assert.equal(sql.prepare("SELECT * FROM sessions").get(),undefined);
  assert.equal((await send({code,password})).status,400);
  const row=sql.prepare("SELECT * FROM users").get();
  assert.ok(await verifyPassword(password,row.password_salt,row.password_hash));
  sql.close();
});

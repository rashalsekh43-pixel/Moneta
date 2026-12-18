import test from "node:test";
import assert from "node:assert/strict";

const port = Number(process.env.MONETA_TEST_PORT);
const base = `http://localhost:${port}`;
async function call(path, status, cookie = "", body, method = body ? "POST" : "GET", headers = {}) {
  const response = await fetch(base + "/api/" + path, {
    method, headers: { cookie, origin: base, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  assert.equal(response.status, status, path + " " + (data.error || ""));
  const set = response.headers.get("set-cookie");
  return { ...data, set, cookie: set?.split(";")[0] };
}

test("Pages sessions, isolation, monthly budgets and concurrent bill posting", { skip: !port }, async () => {
  const password = crypto.randomUUID();
  const account = () => ({ fullName: "Test", email: crypto.randomUUID()+"@example.com", password, confirmPassword: password });
  const a = account();
  const b = account();
  await call("auth/me", 401);
  await call("auth/register", 403, "", a, "POST", { origin: "https://example.org" });
  const first = await call("auth/register", 201, "", a);
  const other = await call("auth/register", 201, "", b);
  const login = await call("auth/login", 200, "", { ...a, email: a.email.toUpperCase(), rememberMe: true });
  const session = login.cookie;
  assert.match(login.set, /HttpOnly; Secure; SameSite=Strict; Max-Age=2592000/);
  await call("auth/me", 401, session, undefined, "GET", { "X-Moneta-User": other.user.id });
  await call("auth/logout", 401, session, {}, "POST", { "X-Moneta-User": other.user.id });
  await call("account", 403, session, { password: "wrong" }, "DELETE");
  const replacement = crypto.randomUUID();
  const change = { newPassword: replacement, confirmPassword: replacement };
  await call("auth/change-password", 403, session, { ...change, currentPassword: "wrong" });
  await call("auth/change-password", 200, session, { ...change, currentPassword: password });
  await call("auth/me", 401, first.cookie);
  await call("auth/me", 200, session);
  for (const month of ["2026-01","2026-02"]) {
    await call("budgets", 201, session, { month, monthly: 250, categories: { Food: 93.42 } });
  }
  assert.equal((await call("budgets",200,session)).budgets.length, 4);
  const sync = () => call("plans", 200, session, { action: "sync" });
  const plan = { action: "create", title: "Trip", amount: 100.01, kind: "goal" };
  await call("plans", 200, session, plan);
  const id = (await sync()).plans[0].id;
  await call("plans", 200, session, { action: "progress", id, saved: 22.15 });
  await call("plans", 200, other.cookie, { action: "remove", id });
  assert.equal((await sync()).plans[0].saved, 22.15);
  const due = new Date().toISOString().slice(0,10);
  await call("plans", 200, session, { ...plan, kind: "bill", category: "Food", due });
  await Promise.all([sync(),sync()]);
  await sync();
  assert.equal((await call("transactions",200,session)).transactions.length, 1);
  assert.equal((await call("transactions",200,other.cookie)).transactions.length, 0);
  await call("ai",401);
  const prompt = {message:"Review food spending",month:due.slice(0,7)};
  await call("ai",400,session,{...prompt,message:" "});
  const thread = await call("ai",200,session,prompt);
  assert.ok(thread.reply.length);
  const path = "ai?id="+thread.id;
  await call(path,404,other.cookie);
  await call(path,404,other.cookie,prompt);
  await call(path,404,other.cookie,undefined,"DELETE");
  assert.equal((await call("ai",200,other.cookie)).chats.length,0);
  await call(path,200,session,prompt);
  assert.deepEqual((await call(path,200,session)).messages.map(m=>m.role),["user","assistant","user","assistant"]);
  await call(path,200,session,undefined,"DELETE");
  await call(path,404,session);
  await call("auth/logout", 200, session, {});
  await call("auth/me", 401, session);
  const again = await call("auth/login", 200, "", { email: a.email, password: replacement });
  await call("account", 200, again.cookie, { password: replacement }, "DELETE");
  await call("auth/me", 401, again.cookie);
  await call("account", 200, other.cookie, { password }, "DELETE");
});

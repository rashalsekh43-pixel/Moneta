import { authenticate } from "../_lib/auth.js";
import { checkMutation, fail, json, readJson } from "../_lib/http.js";
import { text, validMonth } from "../_lib/validation.js";
import { snapshot, summary } from "../_lib/insights.js";

async function allowed(db, key, seconds, max) {
  const start = Math.floor(Date.now()/1000/seconds)*seconds;
  const row = await db.prepare(`INSERT INTO api_rate_limits(rate_key,request_count,window_started_at)
    VALUES (?,1,?) ON CONFLICT(rate_key) DO UPDATE SET
    request_count=CASE WHEN window_started_at < excluded.window_started_at THEN 1 ELSE request_count+1 END,
    window_started_at=excluded.window_started_at RETURNING request_count`).bind(key,start).first();
  return row.request_count <= max;
}

async function answer(env, data, question, recent) {
  if (env.AI && await allowed(env.DB, "moneta:inference", 86400, 50)) {
    try {
      const result = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
        messages: [
          { role: "system", content: `You are Moneta, a personal budgeting assistant. Reply in the user's language in under 110 words, plain text. Answer only personal finance questions. Give practical suggestions based on these recorded figures in major currency units. Never invent records, promise returns or claim to change anything. Upcoming bills are excluded from spending and included in afterBills, the monthly budget remaining after expenses and scheduled bills. Goal shortfall is current across all goals. Ask for missing facts. Snapshot ${JSON.stringify(data)}` },
          ...recent.map(m => ({role:m.role,content:m.content.slice(0,400)})),
          { role:"user", content:question }
        ],
        max_tokens: 240, temperature: 0.2
      });
      const reply = result?.response?.trim();
      if (reply) return reply.slice(0,4000);
    } catch {
      console.warn("Assistant inference unavailable");
    }
  }
  return "Calculated summary · AI unavailable\n\n" + summary(data,question);
}

export async function onRequest({ request, env }) {
  const method = request.method;
  if (!["GET","POST","DELETE"].includes(method)) return fail("Unsupported method.",405);
  if (method !== "GET") {
    const denied = checkMutation(request);
    if (denied) return denied;
  }
  const auth = await authenticate(request,env);
  if (auth.response) return auth.response;
  const owner = auth.user.id;
  const db = env.DB;
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  try {
    if (id && !await db.prepare("SELECT id FROM ai_conversations WHERE id=? AND user_id=?").bind(id,owner).first())
      return fail("Chat not found.",404);
    if (method === "DELETE") {
      if (!id) return fail("Choose a conversation.");
      await db.prepare("DELETE FROM ai_conversations WHERE id=? AND user_id=?").bind(id,owner).run();
      return json({ok:true});
    }
    if (method === "GET" && !id) {
      const rows = await db.prepare("SELECT id,title FROM ai_conversations WHERE user_id=? AND status='active' ORDER BY updated_at DESC,rowid DESC").bind(owner).all();
      return json({chats:rows.results});
    }
    const messages = async limit => {
      if (!id) return [];
      const rows = await db.prepare(`SELECT role,content FROM ai_messages WHERE conversation_id=?
        AND role IN ('user','assistant') ORDER BY created_at DESC,rowid DESC LIMIT ?`).bind(id,limit).all();
      return rows.results.reverse();
    };
    if (method === "GET") return json({messages:await messages(200)});
    const {data,error} = await readJson(request);
    if (error) return error;
    const question = text(data.message,600);
    if (!question || !validMonth(data.month)) return fail("Choose a month and enter a question of up to 600 characters.");
    if (!await allowed(db,"moneta:chat:"+owner,60,8)) return fail("Please wait a minute before asking another question.",429);
    const financials = await snapshot(db,owner,data.month);
    const reply = await answer(data.consent === true ? env : { DB: db },financials,question,await messages(4));
    const chat = id || crypto.randomUUID();
    const now = Math.floor(Date.now()/1000);
    const insert = (role,content) => db.prepare(`INSERT INTO ai_messages(id,conversation_id,role,content,created_at)
      VALUES (?,?,?,?,?)`).bind(crypto.randomUUID(),chat,role,content,now);
    await db.batch([
      id ? db.prepare("UPDATE ai_conversations SET updated_at=? WHERE id=? AND user_id=?").bind(now,id,owner)
        : db.prepare("INSERT INTO ai_conversations(id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)")
          .bind(chat,owner,question.slice(0,65),now,now),
      insert("user",question), insert("assistant",reply)
    ]);
    return json({id:chat,reply});
  } catch {
    return fail("Chat is temporarily unavailable. Please try again.",503);
  }
}

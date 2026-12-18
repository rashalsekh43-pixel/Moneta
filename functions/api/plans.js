import { authenticate } from "../_lib/auth.js";
import { checkMutation, fail, json, readJson } from "../_lib/http.js";
import { amountCents, nonNegativeCents, text, validDate, EXPENSE_CATEGORIES } from "../_lib/validation.js";

export function nextMonth(date, start) {
  const [year, month] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(last, Number(start.slice(-2))))).toISOString().slice(0, 10);
}

// Advance the cursor in the same D1 transaction as the conditional insert.
// A second tab with a stale cursor cannot post the same occurrence twice.
async function postDue(db, owner, today) {
  const { results } = await db.prepare(
    "SELECT id, start_date, next_date FROM plans WHERE user_id=? AND next_date<=? ORDER BY next_date LIMIT 20"
  ).bind(owner, today).all();
  const writes = [];
  for (const plan of results) {
    let date = plan.next_date;
    while (date <= today && writes.length < 40) {
      writes.push(db.prepare(`INSERT INTO transactions
        (id,user_id,title,amount_cents,type,category,transaction_date,notes,created_at,updated_at)
        SELECT ?,user_id,title,amount_cents,'expense',category,next_date,'Monthly expense',unixepoch(),unixepoch()
        FROM plans WHERE user_id=? AND id=? AND next_date=?`).bind(crypto.randomUUID(), owner, plan.id, date));
      const next = nextMonth(date, plan.start_date);
      writes.push(db.prepare("UPDATE plans SET next_date=? WHERE user_id=? AND id=? AND next_date=?")
        .bind(next, owner, plan.id, date));
      date = next;
    }
  }
  if (writes.length) await db.batch(writes);
  return writes.length === 40;
}

export async function onRequestPost({ request, env }) {
  const denied = checkMutation(request);
  if (denied) return denied;
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;
  const { data, error } = await readJson(request);
  if (error) return error;
  const owner = auth.user.id;
  const db = env.DB;
  try {
    if (data.action === "sync") {
      const today = new Date().toISOString().slice(0, 10);
      const more = await postDue(db, owner, today);
      const { results } = await db.prepare(`SELECT id,kind,title,amount_cents/100.0 AS amount,
        saved_cents/100.0 AS saved,category,next_date AS due FROM plans WHERE user_id=? ORDER BY next_date,title`).bind(owner).all();
      return json({ plans: results, more });
    }
    if (data.action === "remove" && typeof data.id === "string") {
      await db.prepare("DELETE FROM plans WHERE user_id=? AND id=?").bind(owner, data.id).run();
    } else if (data.action === "progress" && typeof data.id === "string") {
      const cents = nonNegativeCents(data.saved);
      if (cents === null) return fail("Enter a valid saved balance.");
      await db.prepare("UPDATE plans SET saved_cents=? WHERE user_id=? AND id=? AND kind='goal'")
        .bind(cents, owner, data.id).run();
    } else if (data.action === "create") {
      const title = text(data.title, 70);
      const amount = amountCents(data.amount);
      if (!title || !amount) return fail("Enter a name and a positive amount.");
      const bill = data.kind === "bill";
      if (!bill && data.kind !== "goal") return fail("Invalid plan.");
      if (bill && (!validDate(data.due) || !EXPENSE_CATEGORIES.includes(data.category) ||
          data.due < new Date(Date.now() - 366 * 86400000).toISOString().slice(0,10)))
        return fail("Choose a category and a first date within the last year or later.");
      const due = bill ? data.due : null;
      await db.prepare(`INSERT INTO plans(id,user_id,kind,title,amount_cents,category,start_date,next_date)
        VALUES (?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), owner, data.kind, title, amount,
          bill ? data.category : null, due, due).run();
    } else return fail("Unknown plan action.");
    return json({ ok: true });
  } catch {
    return fail("Plans unavailable. Check the D1 migrations and try again.", 503);
  }
}

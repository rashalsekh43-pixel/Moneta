import { authenticate } from "../../_lib/auth.js";
import { checkMutation, fail, json, readJson } from "../../_lib/http.js";
import { ledgerFields, validTransaction } from "../../_lib/validation.js";

export async function onRequestGet({ request, env, params }) {
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;
  const id = typeof params.id === "string" && params.id.length <= 64 ? params.id : "";
  if (!id) return fail("Transaction not found.", 404);
  try {
    const row = await env.DB.prepare(
      "SELECT id, title, amount_cents, type, category, transaction_date, notes, wallet, payment, clock, updated_at FROM transactions WHERE id = ? AND user_id = ? LIMIT 1"
    ).bind(id, auth.user.id).first();
    if (!row) return fail("Transaction not found.", 404);
    return json({ transaction: { id: row.id, title: row.title, amount: row.amount_cents / 100, type: row.type, category: row.category, date: row.transaction_date, notes: row.notes, wallet: row.wallet, payment: row.payment, clock: row.clock, revision: row.updated_at } });
  } catch (error) {
    console.error("Could not load user transaction.");
    return fail("Could not load this transaction right now.", 503);
  }
}

export async function onRequestPut({ request, env, params }) {
  const originError = checkMutation(request);
  if (originError) return originError;
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;
  const id = typeof params.id === "string" && params.id.length <= 64 ? params.id : "";
  if (!id) return fail("Transaction not found.", 404);
  const { data, error } = await readJson(request);
  if (error) return error;
  const transaction = validTransaction(data);
  if (!transaction) return fail("Transaction details are invalid.");
  const fields = await ledgerFields(env.DB, auth.user.id, data);
  if (!fields) return fail("Invalid account, method or time.");
  const now = Date.now();
  try {
    const result = await env.DB.prepare(
      "UPDATE transactions SET title = ?, amount_cents = ?, type = ?, category = ?, transaction_date = ?, notes = ?, wallet=?,payment=?,clock=?, updated_at = max(updated_at+1,?) WHERE id = ? AND user_id = ? AND (? IS NULL OR updated_at=?) RETURNING updated_at"
    ).bind(transaction.title, transaction.amountCents, transaction.type, transaction.category, transaction.date, transaction.notes, fields.wallet, fields.payment, fields.clock, now, id, auth.user.id,data.revision??null,data.revision??null).first();
    if (!result) return fail("Entry changed or deleted. Refresh to review.", 409);
    return json({ transaction: { id, title: transaction.title, amount: transaction.amountCents / 100, type: transaction.type, category: transaction.category, date: transaction.date, notes: transaction.notes, ...fields, revision: result.updated_at } });
  } catch (error) {
    console.error("Could not update user transaction.");
    return fail("Could not update this transaction right now.", 503);
  }
}

export async function onRequestDelete({ request, env, params }) {
  const originError = checkMutation(request);
  if (originError) return originError;
  const auth = await authenticate(request, env);
  if (auth.response) return auth.response;
  const id = typeof params.id === "string" && params.id.length <= 64 ? params.id : "";
  if (!id) return fail("Transaction not found.", 404);
  try {
    const revision = new URL(request.url).searchParams.get("revision");
    const result = await env.DB.prepare("DELETE FROM transactions WHERE id = ? AND user_id = ? AND (? IS NULL OR updated_at=?)").bind(id, auth.user.id,revision,revision).run();
    if (!result.meta || result.meta.changes === 0) return fail("Entry changed or deleted.", 409);
    return json({ ok: true });
  } catch (error) {
    console.error("Could not delete user transaction.");
    return fail("Could not delete this transaction right now.", 503);
  }
}

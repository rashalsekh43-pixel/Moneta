// Only aggregate data is used in model context. Exclude names, transaction
// descriptions, notes, goal titles, email addresses and account identifiers.
export async function snapshot(db, owner, month) {
  const [totals, budgets, goals, bills, settings] = await db.batch([
    db.prepare(`SELECT type, category, SUM(amount_cents) AS cents FROM transactions
      WHERE user_id=? AND transaction_date LIKE ? GROUP BY type, category ORDER BY cents DESC`)
      .bind(owner, month + "-%"),
    db.prepare("SELECT category,amount_cents AS cents FROM budgets WHERE user_id=? AND month=?").bind(owner, month),
    db.prepare("SELECT SUM(MAX(amount_cents-saved_cents,0)) AS remaining FROM plans WHERE user_id=? AND kind='goal'").bind(owner),
    db.prepare("SELECT SUM(amount_cents) AS due FROM plans WHERE user_id=? AND kind='bill' AND paused=0 AND next_date LIKE ?").bind(owner, month + "-%"),
    db.prepare("SELECT currency FROM user_settings WHERE user_id=?").bind(owner)
  ]);
  const income = totals.results.filter(t => t.type === "income").reduce((sum,t) => sum+t.cents,0);
  const expenses = totals.results.filter(t => t.type === "expense");
  const spent = expenses.reduce((sum,t) => sum+t.cents,0);
  const budget = budgets.results.find(b => b.category === "__monthly__")?.cents;
  const due = bills.results[0].due || 0;
  const byCategory = rows => Object.fromEntries(rows.map(r => [r.category,r.cents / 100]));
  return {
    month, currency: settings.results[0]?.currency || "INR", income: income/100, spent: spent/100,
    net: (income-spent)/100, upcoming: due/100, goalsRemaining: (goals.results[0].remaining || 0)/100,
    budget: budget ? budget/100 : null, afterBills: budget ? (budget-spent-due)/100 : null,
    expenses: byCategory(expenses), categoryLimits: byCategory(budgets.results.filter(b => b.category !== "__monthly__"))
  };
}

export function summary(s, question) {
  const money = n => new Intl.NumberFormat("en", { style:"currency", currency:s.currency }).format(n);
  const category = Object.keys(s.expenses).find(c => question.toLowerCase().includes(c.toLowerCase()));
  const top = Object.keys(s.expenses)[0];
  const lines = [`In ${s.month} you recorded ${money(s.income)} in income and ${money(s.spent)} in expenses. Net savings were ${money(s.net)}.`];
  if (category) lines.push(`${category} spending was ${money(s.expenses[category])}.`);
  if (top) lines.push(`${top} was the largest expense category at ${money(s.expenses[top])}. A 10% cut there would free up ${money(s.expenses[top]*0.1)}.`);
  if (s.goalsRemaining) lines.push(`You have ${money(s.goalsRemaining)} left to save across your goals.`);
  if (s.afterBills === null) lines.push("Set a monthly budget to see how much you can spend after bills.");
  else lines.push(`After ${money(s.upcoming)} in scheduled bills, you're ${money(Math.abs(s.afterBills))} ${s.afterBills < 0 ? "over" : "under"} budget.`);
  return lines.join("\n\n");
}

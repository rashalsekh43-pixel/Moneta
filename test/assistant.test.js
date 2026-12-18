import test from "node:test";
import assert from "node:assert/strict";
import {snapshot, summary} from "../functions/_lib/insights.js";

test("assistant totals include upcoming bills, goal shortfall and category limits", async () => {
  const db = {
    prepare: () => ({ bind: owner => assert.equal(owner,"one") }),
    batch: async () => [
      [{ type:"expense", category:"Food", cents:1234 }, {type:"income", cents:10000}],
      [{ category:"__monthly__", cents:5000 }, {category:"Food", cents:1100}],
      [{remaining:3456}],[{due:4000}],[{currency:"USD"}]
    ].map(results => ({results}))
  };
  const data = await snapshot(db,"one","2026-12");
  assert.equal(data.afterBills,-2.34);
  assert.equal(data.goalsRemaining,34.56);
  assert.equal(data.categoryLimits.Food,11);
  assert.equal(data.net,87.66);
  assert.match(summary(data,"Food"),/over budget/);
});

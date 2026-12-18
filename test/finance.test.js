import test from "node:test";
import assert from "node:assert/strict";
import { nextMonth } from "../functions/api/plans.js";
import { passwordHash } from "../functions/_lib/auth.js";
import { pbkdf2Sync } from "node:crypto";

test("monthly charges keep their original anchor across leap years and December", () => {
  assert.equal(nextMonth("2024-01-31","2024-01-31"), "2024-02-29");
  assert.equal(nextMonth("2024-02-29","2024-01-31"), "2024-03-31");
  assert.equal(nextMonth("2025-01-30","2024-01-30"), "2025-02-28");
  assert.equal(nextMonth("2025-12-31","2024-01-31"), "2026-01-31");
});

test("existing PBKDF2 records remain readable", async () => {
  const salt = "0123456789abcdef0123456789abcdef";
  assert.equal(await passwordHash("Example 123", salt),
    pbkdf2Sync("Example 123", Buffer.from(salt,"hex"), 310000, 32, "sha256").toString("hex"));
});

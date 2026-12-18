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

test("Workers limits and both untagged formats", async t => {
  const { passwordSalt, verifyPassword } = await import("../functions/_lib/auth.js");
  const derive = crypto.subtle.deriveBits.bind(crypto.subtle);
  t.mock.method(crypto.subtle, "deriveBits", (opts, ...args) => {
    if (opts.iterations > 100000) throw new DOMException("limit", "NotSupportedError");
    return derive(opts, ...args);
  });
  const salt = passwordSalt();
  const hash = await passwordHash("example", salt);
  assert.equal(await verifyPassword("example", salt, hash), true);
  assert.equal(await verifyPassword("wrong", salt, hash), false);
  const legacy = salt.slice(3);
  for (const rounds of [100000,310000]) {
    const old = pbkdf2Sync("example", Buffer.from(legacy,"hex"), rounds, 32, "sha256").toString("hex");
    assert.equal(await verifyPassword("example",legacy,old), true);
  }
});

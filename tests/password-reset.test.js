import { test } from "node:test";
import assert from "node:assert/strict";
import { createPasswordResetCode, hashResetCode, PASSWORD_RESET_TTL_MS } from "../bot/index.js";

test("kode reset sandi: acak, hanya hash yang disimpan, kode lama dihapus", async () => {
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; } };
  const a = await createPasswordResetCode(pool, 7);
  const b = await createPasswordResetCode(pool, 7);
  assert.match(a.code, /^[\w-]{32}$/);
  assert.notEqual(a.code, b.code);
  assert.ok(a.expiresAt - Date.now() <= PASSWORD_RESET_TTL_MS && a.expiresAt > Date.now());
  const insert = calls.find(c => c.sql.startsWith("INSERT"));
  assert.equal(insert.params[0], hashResetCode(a.code));
  assert.ok(!JSON.stringify(calls).includes(a.code), "kode mentah tidak boleh masuk DB");
  assert.ok(calls[0].sql.startsWith("DELETE FROM password_reset_codes WHERE user_id=$1"));
  assert.match(hashResetCode("x"), /^[0-9a-f]{64}$/);
});

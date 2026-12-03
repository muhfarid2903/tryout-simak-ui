import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Learner, makeClock, PROGRAMS } from "../bot/core.js";
import { rich, plain } from "../bot/text.js";

const content = JSON.parse(readFileSync(new URL("../public/contoh-import-bappenas.json", import.meta.url), "utf8"));
content.questions.forEach((q, i) => { q.id = "q" + i; });
const clock = typeof makeClock === "function" ? makeClock() : undefined;

test("ruangan Bappenas ada di bot", () => {
  assert.ok(PROGRAMS.includes("TPA Bappenas") && PROGRAMS.includes("TOEFL Bappenas"));
});

test("urutan opsi: Written Expression tidak diacak, bacaan ditemukan", () => {
  const L = new Learner(content, {}, clock);
  const we = content.questions.find(q => q.text.includes("{{A|improving}}"));
  for (let k = 0; k < 5; k++) assert.deepEqual(L.optionOrder(we), [0, 1, 2, 3]);
  const rd = content.questions.find(q => q.passageId);
  assert.equal(L.passageOf(rd).title, "Urban Trees");
});

test("audio Listening ditemukan", () => {
  const L = new Learner(content, {}, clock);
  const lq = content.questions.find(q => q.audio);
  assert.equal(L.audioOf(lq).src, "audio/contoh-listening-1.m4a");
  assert.equal(L.audioOf(content.questions.find(q => !q.audio && !q.passageId)), null);
});

test("kalibrasi per ruangan", () => {
  const L = new Learner(content, {}, clock);
  L.setProgram("TOEFL Bappenas");
  L.recordCalibration("sure", true);
  assert.equal(L.p.calib.sure.n, 1);
  assert.equal(L.roomCalib().sure.n, 1);
  L.setProgram("TPA Bappenas");
  assert.equal(L.roomCalib().sure.n, 0);
});

test("garis bawah Written Expression di Telegram", () => {
  assert.equal(rich("x {{B|have}} y"), "x <u>have</u> (B) y");
  assert.equal(plain("x {{B|have}} y"), "x [have](B) y");
});

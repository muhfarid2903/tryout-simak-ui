import test from "node:test";
import assert from "node:assert/strict";
import "../public/rules.js";

const R = globalThis.TSRules;
const TPA_SCALE = { type: "linear", min: 200, max: 800 };
const ITP_SCALE = { type: "toefl-itp", sections: {
  "Listening Comprehension": [31, 68], "Structure & Written Expression": [31, 68], "Reading Comprehension": [31, 67],
} };

test("skor mengikuti aturan ruangan", () => {
  assert.equal(R.scoreOf(6, 3, 1, { correct: 4, wrong: -1, empty: 0 }), 21);
  assert.equal(R.scoreOf(6, 3, 1, { correct: 1, wrong: 0, empty: 0 }), 6);
  assert.equal(R.scoreOf(6, 3, 1, null), 21); // bawaan = SIMAK
  assert.equal(R.maxScoreOf(10, { correct: 1, wrong: 0 }), 10);
  assert.equal(R.hasPenalty({ correct: 1, wrong: 0 }), false);
  assert.equal(R.hasPenalty(null), true);
});

test("persen dari akurasi", () => {
  assert.equal(Math.round(R.pctFromAccuracy(0.6, { correct: 4, wrong: -1 })), 50); // (5·0,6 − 1)/4
  assert.equal(Math.round(R.pctFromAccuracy(0.6, { correct: 1, wrong: 0 })), 60);
});

test("skala TPA linear 200–800", () => {
  assert.deepEqual(R.scaleRange(TPA_SCALE), [200, 800]);
  assert.equal(R.toScale(TPA_SCALE, { V: { correct: 6, total: 10 } }).total, 560);
  assert.equal(R.pctToScale(TPA_SCALE, 50), 500);
  assert.equal(R.scaleToPct(TPA_SCALE, 500), 50);
});

test("skala TOEFL ITP 310–677", () => {
  assert.deepEqual(R.scaleRange(ITP_SCALE), [310, 677]);
  const none = { "Listening Comprehension": { correct: 0, total: 50 }, "Structure & Written Expression": { correct: 0, total: 40 }, "Reading Comprehension": { correct: 0, total: 50 } };
  assert.equal(R.toScale(ITP_SCALE, none).total, 310);
  const all = { "Listening Comprehension": { correct: 50, total: 50 }, "Structure & Written Expression": { correct: 40, total: 40 }, "Reading Comprehension": { correct: 50, total: 50 } };
  assert.equal(R.toScale(ITP_SCALE, all).total, 677);
  const partial = R.toScale(ITP_SCALE, { "Reading Comprehension": { correct: 25, total: 50 } });
  assert.equal(partial.total, null);
  assert.equal(partial.complete, false);
  assert.equal(partial.parts["Reading Comprehension"], 49);
});

test("interval Wilson menyempit seiring data", () => {
  const a = R.wilson(6, 10), b = R.wilson(60, 100);
  assert.ok(a.lo < 0.6 && a.hi > 0.6);
  assert.ok(b.hi - b.lo < a.hi - a.lo);
});

test("acak opsi: paket, noShuffle, opsi berurutan", () => {
  const q = { text: "2 + 2 = ...", options: ["3", "4", "5", "6", "7"] };
  assert.equal(R.shouldShuffle(q, { shuffleOptions: true }), true);
  assert.equal(R.shouldShuffle(q, { shuffleOptions: false }), false);
  assert.equal(R.shouldShuffle({ ...q, noShuffle: true }, {}), false);
  assert.equal(R.shouldShuffle({ text: "x", options: ["a", "b", "Semua benar"] }, {}), false);
  assert.equal(R.shouldShuffle({ text: "x", options: ["$P > Q$", "$P < Q$", "$P = Q$", "Tidak dapat ditentukan"] }, {}), false);
  assert.equal(R.shouldShuffle({ text: "{{A|have}} been", options: ["have", "been"] }, {}), false);
  assert.equal(R.shouldShuffle({ text: "The number (A) have (B)", options: ["a", "b"] }, {}), false);
});

test("buang rujukan huruf kunci di pembahasan", () => {
  assert.equal(R.stripAnswerLetter("x = 12. Maka 3√12. Jawaban: C."), "x = 12. Maka 3√12.");
  assert.equal(R.stripAnswerLetter("Petani bertani. Jawaban: PETANI : BERTANI"), "Petani bertani. Jawaban: PETANI : BERTANI");
  assert.equal(R.stripAnswerLetter("seharusnya 'has'. Jawaban: B. Ingat aturan SVA."), "seharusnya 'has'. Ingat aturan SVA.");
});

test("nilai numerik opsi", () => {
  assert.ok(Math.abs(R.numericValue("$3\\sqrt{12}$") - R.numericValue("$6\\sqrt{3}$")) < 1e-9);
  assert.equal(R.numericValue("$\\frac{3}{4}$"), 0.75);
  assert.equal(R.numericValue("36"), 36);
  assert.equal(R.numericValue("Kuas"), null);
});

test("validator menangkap opsi setara, kembar, dan huruf kunci", () => {
  const bad = { options: ["$36$", "$\\sqrt{12}$", "$3\\sqrt{12}$", "$12$", "$6\\sqrt{3}$"], answer: 2, pembahasan: "Jawaban: C." };
  const issues = R.validateQuestion(bad, { options: 5 });
  assert.ok(issues.some(s => s.includes("bernilai sama")));
  assert.ok(issues.some(s => s.includes("huruf kunci")));
  assert.ok(R.validateQuestion({ options: ["a", "A ", "c", "d"], answer: 0 }, { options: 4 }).some(s => s.includes("kembar")));
  assert.ok(R.validateQuestion({ options: ["a", "b", "c", "d", "e"], answer: 0 }, { options: 4 }).some(s => s.includes("maksimal 4")));
  assert.deepEqual(R.validateQuestion({ options: ["a", "b", "c", "d"], answer: 0 }, { options: 5 }), []); // 4 opsi boleh di ruangan 5 opsi
  assert.deepEqual(R.validateQuestion({ options: ["a", "b", "c", "d"], answer: 1, subject: "Reading Comprehension" }, { options: 4, subjects: ["Reading Comprehension"] }), []);
});

test("validator audio Listening", () => {
  assert.ok(R.validateQuestion({ options: ["a", "b", "c", "d"], answer: 0, audio: {} }, { options: 4 }).some(s => s.includes("audio tanpa src")));
  assert.deepEqual(R.validateQuestion({ options: ["a", "b", "c", "d"], answer: 0, audio: { src: "audio/x.m4a" } }, { options: 4 }), []);
});

test("target tempo dari blueprint", () => {
  const bp = [{ subject: "Kemampuan Verbal", n: 90, minutes: 60 }];
  assert.equal(R.paceTargetSec(bp, "Kemampuan Verbal"), 40);
  assert.equal(R.paceTargetSec(bp, "Lain"), null);
});

test("skala TPA OTO per subtes 20–80, total = Σ × 10/3", () => {
  const sc = R.roomExam("TPA Bappenas").scale;
  assert.ok(R.isSectioned(sc));
  assert.deepEqual(R.scaleRange(sc), [200, 800]);
  const t = R.toScale(sc, { "Kemampuan Verbal": { correct: 45, total: 90 }, "Kemampuan Kuantitatif": { correct: 100, total: 100 }, "Kemampuan Penalaran": { correct: 0, total: 60 } });
  assert.deepEqual(t.parts, { "Kemampuan Verbal": 50, "Kemampuan Kuantitatif": 80, "Kemampuan Penalaran": 20 });
  assert.equal(t.total, 500);
  assert.equal(R.paceTargetSec(R.roomExam("TPA Bappenas").blueprint, "Kemampuan Kuantitatif"), 54);
});

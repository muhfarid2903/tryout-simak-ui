import test from "node:test";
import assert from "node:assert/strict";
import { Learner, makeClock, TSRules } from "../bot/core.js";
import { loadBanks } from "../banks/seed.js";
import * as X from "../bot/exam-views.js";
import { visibleLength } from "../bot/text.js";

const clock = makeClock("Asia/Jakarta");
const banks = loadBanks();
const content = { packages: banks.flatMap(b => b.packages), questions: banks.flatMap(b => b.questions) };

test("bank Bappenas: semua soal lolos validator & jumlahnya sesuai", () => {
  banks.forEach(b => assert.deepEqual(b.issues, [], b.file));
  const by = (prog) => content.questions.filter(q => content.packages.find(p => p.id === q.packageId).program === prog).length;
  assert.equal(by("TPA Bappenas"), 340);
  assert.equal(by("TOEFL Bappenas"), 320);
  content.questions.forEach(q => assert.ok(!/\bJawaban\s*:/.test(q.pembahasan), q.text));
});

test("bank TOEFL: rujukan 'line N' cocok dengan baris bacaan", () => {
  content.questions.filter(q => q.passageId).forEach(q => {
    const m = /"([^"]+)" in line (\d+)/.exec(q.text);
    if (!m) return;
    const pkg = content.packages.find(p => p.id === q.packageId);
    const lines = pkg.passages.find(p => p.id === q.passageId).text.split("\n");
    assert.ok(lines[Number(m[2]) - 1].includes(m[1]), `${m[1]} tidak ada di baris ${m[2]}`);
  });
});

test("tryout: susun sesi per mata uji dengan waktu sendiri", () => {
  const L = new Learner(content, {}, clock);
  L.setProgram("TPA Bappenas");
  const list = L.examPackages();
  assert.equal(list.length, 3);
  const now = 1_700_000_000_000;
  const exam = L.buildExam(list.find(x => x.pkg.id === "bank-tpa-bappenas-01").pkg, now);
  assert.deepEqual(exam.sections.map(s => [s.subject, s.qids.length, s.minutes]),
    [["Kemampuan Verbal", 15, 10], ["Kemampuan Kuantitatif", 15, 10], ["Kemampuan Penalaran", 15, 13]]);
  assert.equal(exam.sections[0].endsAt, now + 10 * 60000);
  assert.equal(exam.sections[1].endsAt, null);
  assert.deepEqual(exam.scoring, { correct: 1, wrong: 0, empty: 0 });
  // soal perbandingan kuantitatif tidak diacak opsinya
  const qi = exam.sections[1].qids.findIndex(id => L.byId.get(id).noShuffle);
  assert.deepEqual(exam.sections[1].orders[qi], [0, 1, 2, 3, 4]);
});

test("tryout: skor tanpa nilai minus, skala 200–800, rekor & pencapaian", () => {
  const progress = {};
  const L = new Learner(content, progress, clock);
  L.setProgram("TPA Bappenas");
  const pkg = L.examPackages().find(x => x.pkg.id === "bank-tpa-bappenas-01").pkg;
  const exam = L.buildExam(pkg);
  // jawab semua benar di sesi 1, semua salah di sesi 2, kosongkan sesi 3
  exam.sections[0].answers = exam.sections[0].qids.map((id, i) => exam.sections[0].orders[i].indexOf(L.byId.get(id).answer));
  exam.sections[1].answers = exam.sections[1].qids.map((id, i) => exam.sections[1].orders[i].findIndex(o => o !== L.byId.get(id).answer));
  const r = L.examResult(exam);
  assert.equal(r.correct, 15); assert.equal(r.wrong, 15); assert.equal(r.empty, 15);
  assert.equal(r.score, 15); assert.equal(r.maxScore, 45);
  // per subtes 20–80: Verbal 15/15 → 80, Kuantitatif 0 → 20, Penalaran kosong → 20; total = Σ × 10/3
  assert.deepEqual(r.scaled.parts, { "Kemampuan Verbal": 80, "Kemampuan Kuantitatif": 20, "Kemampuan Penalaran": 20 });
  assert.equal(r.scaled.total, Math.round((80 + 20 + 20) * 10 / 3));
  const comp = L.recordExam(r);
  assert.equal(comp.pct, 33);
  assert.equal(progress.records[pkg.id].attempts, 1);
  assert.equal(progress.records[pkg.id].history[0].scaled, r.scaled.total);
  assert.ok(comp.newly.some(a => a.id === "first_try"));
  assert.ok(comp.newly.some(a => a.id === "perfect_subject"));
  assert.equal(Object.keys(progress.qstats).length, 45);
  const wrongId = exam.sections[1].qids[0];
  assert.equal(progress.qstats[wrongId].lastResult, "wrong");
  // percobaan kedua lebih baik → rekor baru
  exam.sections[1].answers = exam.sections[1].qids.map((id, i) => exam.sections[1].orders[i].indexOf(L.byId.get(id).answer));
  const comp2 = L.recordExam(L.examResult(exam));
  assert.equal(comp2.isNewRecord, true);
});

test("tryout TOEFL: skor per bagian, total kosong karena tanpa Listening", () => {
  const L = new Learner(content, {}, clock);
  L.setProgram("TOEFL Bappenas");
  const exam = L.buildExam(L.examPackages()[0].pkg);
  const r = L.examResult(exam);
  assert.equal(r.scaled.total, null);
  assert.deepEqual(r.scaled.missing, ["Listening Comprehension"]);
  const v = X.examResultView(r, L.recordExam(r), { ...exam, sid: "abc123" });
  assert.match(v.text, /paket ini tanpa Listening\./);
});

test("tampilan tryout: kartu, daftar soal, konfirmasi, pembahasan — aman untuk Telegram", () => {
  const L = new Learner(content, {}, clock);
  L.setProgram("TOEFL Bappenas");
  const exam = Object.assign(L.buildExam(L.examPackages()[1].pkg), { sid: "abc123" });
  const allButtons = (rm) => rm.inline_keyboard.flat();
  const okData = (rm) => allButtons(rm).forEach(b => assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data));
  for (let si = 0; si < exam.sections.length; si++) {
    exam.si = si;
    for (let qi = 0; qi < exam.sections[si].qids.length; qi++) {
      exam.qi = qi;
      const v = X.examCardView(L, exam, { clock });
      assert.ok(visibleLength(v.text) < 4096);
      okData(v.reply_markup);
    }
    okData(X.examGridView(exam, { clock }).reply_markup);
    okData(X.examConfirmView(exam, { clock }).reply_markup);
  }
  exam.si = 0; exam.qi = 0;
  const intro = X.tryoutIntroView(L, L.examPackages()[1].pkg, 1);
  assert.match(intro.text, /^📝 <b>Paket Latihan 2<\/b> · /);
  assert.match(intro.text, /2\) Reading Comprehension — 10 soal · 11 mnt/);
  assert.equal((intro.text.match(/TOEFL Bappenas/g) || []).length, 1); // nama ruangan tidak berulang
  const items = L.examResult(exam).items;
  const rv = X.examReviewView(L, exam, items, { filter: "a", page: 0 });
  rv.messages.forEach(m => assert.ok(visibleLength(m) <= 3800));
  assert.match(rv.messages[0], /1\/\d+/);
  okData(rv.reply_markup);
});

test("bank TOEFL lanjutan: format mini-ITP (15 Structure + 25 Written Expression + 2 bacaan)", () => {
  ["bank-toefl-bappenas-03", "bank-toefl-bappenas-04"].forEach(id => {
    const qs = content.questions.filter(q => q.packageId === id);
    const sw = qs.filter(q => q.subject === "Structure & Written Expression");
    assert.equal(sw.filter(q => q.subtopic.startsWith("Structure")).length, 15);
    assert.equal(sw.filter(q => q.subtopic.startsWith("Written Expression")).length, 25);
    assert.equal(new Set(qs.filter(q => q.passageId).map(q => q.passageId)).size, 2);
    sw.filter(q => q.noShuffle).forEach(q => {
      const parts = [...q.text.matchAll(/\{\{([A-D])\|([^{}]+)\}\}/g)].map(m => m[2]);
      assert.deepEqual(parts, q.options, q.text); // opsi = bagian bergaris, urut A–D
    });
    // rujukan "Lines a–b" di soal lokasi informasi berada di dalam bacaan
    qs.filter(q => /Where in the passage/.test(q.text)).forEach(q => {
      const pkg = content.packages.find(p => p.id === id), n = pkg.passages.find(p => p.id === q.passageId).text.split("\n").length;
      q.options.forEach(o => { const last = Number(o.match(/(\d+)$/)[1]); assert.ok(last <= n, o); });
    });
  });
});

test("daftar tryout: label tombol ringkas tanpa nama ruangan & jumlah soal ganda", () => {
  assert.equal(X.shortPkgName({ name: "TOEFL Bappenas — Paket Latihan 3 (Structure & Reading, 60 soal)" }, "TOEFL Bappenas"), "Paket Latihan 3 · Structure & Reading");
  assert.equal(X.shortPkgName({ name: "TPA Bappenas — Paket Latihan 1 (45 soal)" }, "TPA Bappenas"), "Paket Latihan 1");
  assert.equal(X.shortPkgName({ name: "SIMAK UI Pascasarjana TO 1" }, "SIMAK UI"), "SIMAK UI Pascasarjana TO 1"); // bukan awalan ruangan
  assert.equal(X.shortPkgName({ name: "TOEFL Bappenas" }, "TOEFL Bappenas"), "TOEFL Bappenas");
  const L = new Learner(content, {}, clock);
  L.setProgram("TOEFL Bappenas");
  const labels = X.tryoutListView(L).reply_markup.inline_keyboard.flat().map(b => b.text).filter(t => /^\d+\./.test(t));
  assert.deepEqual(labels.slice(0, 2), ["1. Paket Latihan 1 · 30 soal · 24 mnt", "2. Paket Latihan 2 · 30 soal · 24 mnt"]);
  labels.forEach(t => assert.ok(t.length <= 40, t));
  // teks daftar tidak mengulang isi tombol
  const text = X.tryoutListView(L).text;
  assert.ok(!/Paket Latihan/.test(text) && text.split("\n").length <= 2, text);
});

test("Simulasi ITP 1: format penuh ITP (Listening 50/35, Structure 15 + WE 25 / 25 mnt, Reading 5 × 10 / 55 mnt)", () => {
  const L = new Learner(content, {}, clock);
  const pkg = content.packages.find(p => p.id === "bank-toefl-bappenas-05");
  const secs = L.examSections(pkg);
  assert.deepEqual(secs.map(s => [s.subject, s.qs.length, s.minutes]),
    [["Listening Comprehension", 50, 35], ["Structure & Written Expression", 40, 25], ["Reading Comprehension", 50, 55]]);
  const qs = L.questionsOf(pkg.id);
  assert.equal(qs.filter(q => q.subtopic.startsWith("Structure ·")).length, 15);
  assert.equal(qs.filter(q => q.subtopic.startsWith("Written Expression ·")).length, 25);
  const per = {}; qs.filter(q => q.passageId && q.subject === "Reading Comprehension").forEach(q => { per[q.passageId] = (per[q.passageId] || 0) + 1; });
  assert.deepEqual(Object.values(per), [10, 10, 10, 10, 10]);
  // tipe Reading yang sebelumnya belum ada
  ["Definition (Structural Clue)", "Transition (Paragraph Following)", "Vocabulary (Word Parts)", "Author's Attitude"]
    .forEach(t => assert.ok(qs.some(q => q.subtopic === t), t));
  // kata yang dikutip di soal "line N" muncul tepat sekali di baris itu
  qs.filter(q => /" in line \d+/.test(q.text)).forEach(q => {
    const [, w, n] = /"([^"]+)" in line (\d+)/.exec(q.text);
    const line = pkg.passages.find(p => p.id === q.passageId).text.split("\n")[Number(n) - 1];
    assert.equal((line.match(new RegExp(`\\b${w}\\b`, "gi")) || []).length, 1, `${w} @ ${n}: ${line}`);
  });
});

test("Listening Simulasi ITP 1: Part A/B/C, audio ada di public/, id soal lama tidak bergeser", async () => {
  const { existsSync } = await import("node:fs");
  const pkg = content.packages.find(p => p.id === "bank-toefl-bappenas-05");
  const qs = content.questions.filter(q => q.packageId === pkg.id);
  const lc = qs.filter(q => q.subject === "Listening Comprehension");
  assert.equal(lc.filter(q => q.subtopic.startsWith("Part A")).length, 30);
  assert.equal(lc.filter(q => q.subtopic.startsWith("Part B")).length, 8);
  assert.equal(lc.filter(q => q.subtopic.startsWith("Part C")).length, 12);
  // soal Listening di akhir berkas → id q091–q140; 90 soal lama tetap q001–q090
  assert.deepEqual(lc.map(q => q.id), Array.from({ length: 50 }, (_, i) => `${pkg.id}-q${String(91 + i).padStart(3, "0")}`));
  assert.equal(qs[0].id, `${pkg.id}-q001`); assert.equal(qs[0].subject, "Structure & Written Expression");
  const L = new Learner(content, {}, clock);
  lc.forEach(q => {
    const au = L.audioOf(q);
    assert.ok(au && /^\/audio\/toefl\/itp1\/[a-z0-9]+\.mp3$/.test(au.src), q.text);
    assert.ok(existsSync(new URL(`../public${au.src}`, import.meta.url)), au.src);
    assert.ok(au.durationSec > 3 && au.transcript.includes("[["), au.src);
  });
  // bacaan ber-audio (Part B/C) tidak dikirim sebagai teks bacaan; skor total ITP kini lengkap
  const exam = L.buildExam(pkg);
  exam.sections.forEach(s => { s.answers = s.qids.map((id, i) => s.orders[i].indexOf(L.byId.get(id).answer)); });
  const r = L.examResult(exam);
  assert.equal(r.scaled.total, 677);
});

test("semua soal Structure & WE TOEFL berlabel skill (statistik kelemahan per skill)", () => {
  content.questions.filter(q => q.subject === "Structure & Written Expression")
    .forEach(q => assert.match(q.subtopic, /^(Structure|Written Expression) · /, q.text));
  ["bank-toefl-bappenas-01", "bank-toefl-bappenas-02"].forEach(id =>
    assert.equal(content.packages.find(p => p.id === id).bankRev, 2));
});

test("format jam & rentang skala tetap sejalan dengan web", () => {
  assert.equal(X.fmtClock(61_000), "1:01");
  assert.equal(X.fmtClock(3_600_000 + 5_000), "1:00:05");
  assert.deepEqual(TSRules.scaleRange(TSRules.roomExam("TOEFL Bappenas").scale), [310, 677]);
  assert.equal(clock.hm(Date.UTC(2026, 0, 1, 12, 5)), "19.05");
});

/* ---------- Rapor skor (perkiraan skor tes sungguhan) ---------- */
function playExam(L, pkgId, acc, date) {
  const pkg = L.content.packages.find(p => p.id === pkgId);
  const exam = L.buildExam(pkg, date);
  let k = 0;
  exam.sections.forEach(sec => sec.qids.forEach((qid, i) => {
    const q = L.byId.get(qid), ok = (k++ % 100) < acc * 100; // deterministik: acc×100 dari tiap 100 soal benar
    const want = ok ? q.answer : (q.answer + 1) % q.options.length;
    sec.answers[i] = sec.orders[i].indexOf(want); sec.timeMs[i] = 30000;
  }));
  const r = L.examResult(exam), comp = L.recordExam(r, date);
  return { r, comp, exam, report: L.scoreReport(exam.program) };
}

test("scoreEstimate: TOEFL tanpa Listening ditandai, lengkap setelah Simulasi ITP; target & fokus", () => {
  const L = new Learner(content, { settings: { activeProgram: "TOEFL Bappenas", rooms: { "TOEFL Bappenas": { targetScore: 500 } } } }, clock);
  assert.equal(L.scoreReport().estimate, null, "tanpa data → tidak ada perkiraan");
  const t0 = Date.parse("2026-12-01T03:00:00Z");
  const a = playExam(L, "bank-toefl-bappenas-01", 0.6, t0);
  assert.deepEqual(a.report.estimate.missing, ["Listening Comprehension"]);
  assert.equal(a.report.estimate.complete, false);
  const b = playExam(L, "bank-toefl-bappenas-05", 1, t0 + 86400000);
  const e = b.report.estimate;
  assert.equal(e.complete, true);
  assert.ok(e.lo <= e.value && e.value <= e.hi && e.hi <= 677 && e.lo >= 310, JSON.stringify(e));
  assert.ok(e.value > 600, "tryout lengkap 100% terbaru mendominasi: " + e.value);
  assert.equal(b.report.target.value, 500); assert.ok(b.report.target.gap < 0);
  assert.equal(b.report.attempts, 2);
});

test("scoreEstimate: TPA skala 200–800, ruangan tanpa skala dalam persen, rentang menyempit seiring data", () => {
  const tpa = TSRules.roomExam("TPA Bappenas"), V = "Kemampuan Verbal", K = "Kemampuan Kuantitatif", P = "Kemampuan Penalaran";
  const h = (d, c) => ({ date: d, pct: 0, scaled: null, bySubject: { [V]: { correct: c, total: 20 }, [K]: { correct: c, total: 20 }, [P]: { correct: c, total: 20 } } });
  const one = TSRules.scoreEstimate({ exam: tpa, history: [h(1, 10)] }).estimate;
  const four = TSRules.scoreEstimate({ exam: tpa, history: [h(1, 10), h(2, 10), h(3, 10), h(4, 10)] }).estimate;
  assert.equal(one.value, 500); assert.equal(four.value, 500);
  assert.ok(four.hi - four.lo < one.hi - one.lo, "lebih banyak data → rentang lebih sempit");
  const pr = TSRules.scoreEstimate({ exam: tpa, practice: { [V]: { correct: 30, answered: 40 } } });
  assert.deepEqual(pr.estimate.missing, [K, P]); assert.equal(pr.estimate.source, "latihan");
  const simak = TSRules.scoreEstimate({ exam: {}, history: [{ date: 1, pct: 40, bySubject: { TPA: { correct: 30, total: 60 } } }, { date: 2, pct: 50, bySubject: { TPA: { correct: 33, total: 60 } } }], target: 60 });
  assert.equal(simak.unit, "%"); assert.ok(simak.estimate.value >= 40 && simak.estimate.value <= 50); assert.equal(simak.target.gap, 60 - simak.estimate.value);
});

test("hasil tryout bot: skor tryout ini + perkiraan tes sungguhan, ringkas; /skor merangkum semua ruangan", () => {
  const L = new Learner(content, { settings: { activeProgram: "TOEFL Bappenas" } }, clock);
  const t0 = Date.parse("2026-12-01T03:00:00Z");
  const b = playExam(L, "bank-toefl-bappenas-05", 0.7, t0);
  const v = X.examResultView(b.r, b.comp, b.exam, { report: b.report });
  assert.match(v.text, /Skor TOEFL Bappenas tryout ini: <b>\d{3}<\/b>/);
  assert.match(v.text, /Perkiraan tes sungguhan<\/b>: <b>\d{3}<\/b> \(\d{3}–\d{3}\)/);
  assert.match(v.text, /Listening — \d+\/50 \(\d+%\) · skor \d\d/);
  assert.ok(!/Skor per bagian/.test(v.text), "skor bagian tidak diulang di baris terpisah");
  assert.ok(v.text.split("\n").length <= 18, "hasil tetap ringkas: " + v.text.split("\n").length + " baris");
  assert.ok(v.reply_markup.inline_keyboard.flat().some(x => x.callback_data === "go:skor:n"));
  L.setProgram("TPA Bappenas");
  playExam(L, L.content.packages.find(p => p.program === "TPA Bappenas").id, 0.5, t0 + 86400000);
  const reps = L.reportPrograms();
  assert.deepEqual(reps.map(r => r.program), ["TPA Bappenas", "TOEFL Bappenas"]);
  const rv = X.raporView(reps, { activeProgram: "TPA Bappenas" });
  assert.match(rv.text, /TPA Bappenas · aktif/); assert.match(rv.text, /TOEFL Bappenas/);
  assert.equal((rv.text.match(/Perkiraan tes/g) || []).length, 2);
  assert.match(X.raporView([]).text, /Belum ada data/);
});

test("TPA Simulasi OTO 1: 250 soal format OTO (90/40, 100/90, 60/50), gambar & bacaan lengkap, skala per subtes", async () => {
  const { existsSync } = await import("node:fs");
  const pkg = content.packages.find(p => p.id === "bank-tpa-bappenas-03");
  const qs = content.questions.filter(q => q.packageId === pkg.id);
  assert.equal(qs.length, 250); assert.equal(pkg.durationMin, 180);
  const L = new Learner(content, {}, clock);
  L.setProgram("TPA Bappenas");
  const exam = L.buildExam(pkg, 1_700_000_000_000);
  assert.deepEqual(exam.sections.map(s => [s.subject, s.qids.length, s.minutes]),
    [["Kemampuan Verbal", 90, 40], ["Kemampuan Kuantitatif", 100, 90], ["Kemampuan Penalaran", 60, 50]]);
  const count = (sub) => qs.filter(q => q.subtopic === sub).length;
  assert.equal(count("Sinonim (Padanan Kata)"), 20); assert.equal(count("Antonim (Lawan Kata)"), 20);
  assert.equal(count("Analogi (Padanan Hubungan)"), 20); assert.equal(count("Pengelompokan Kata"), 20);
  assert.equal(count("Bilangan Berpola"), 20); assert.equal(count("Penalaran Analitis"), 20); assert.equal(count("Penalaran Gambar"), 20);
  // bacaan: 2 wacana × 5 soal
  const wac = qs.filter(q => q.passageId);
  assert.equal(wac.length, 10);
  wac.forEach(q => assert.ok(L.passageOf ? L.passageOf(q) : pkg.passages.find(p => p.id === q.passageId), q.passageId));
  // gambar: berkas ada, opsi berlabel A–E tidak diacak
  const img = qs.filter(q => q.image);
  assert.equal(img.length, 20);
  img.forEach(q => {
    assert.ok(existsSync(new URL(`../public${q.image}`, import.meta.url)), q.image);
    assert.deepEqual(q.options, ["A", "B", "C", "D", "E"]); assert.ok(q.noShuffle);
  });
  // semua benar → 800; skala per subtes
  exam.sections.forEach(sec => { sec.answers = sec.qids.map((id, i) => sec.orders[i].indexOf(L.byId.get(id).answer)); });
  const r = L.examResult(exam);
  assert.equal(r.correct, 250); assert.equal(r.scaled.total, 800);
  assert.deepEqual(Object.values(r.scaled.parts), [80, 80, 80]);
});

test("UTBK-SNBT Simulasi 1: 160 soal / 195 menit, 7 subtes berurutan, tanpa nilai minus, bacaan utuh", () => {
  const pkg = content.packages.find(p => p.id === "bank-snbt-01");
  const qs = content.questions.filter(q => q.packageId === pkg.id);
  assert.equal(qs.length, 160); assert.equal(pkg.durationMin, 195); assert.equal(pkg.program, "SBMPTN");
  const L = new Learner(content, {}, clock);
  L.setProgram("SBMPTN");
  assert.ok(L.examPackages().some(x => x.pkg.id === "bank-snbt-01"));
  const exam = L.buildExam(pkg, 1_700_000_000_000);
  const bp = TSRules.roomExam("SBMPTN").blueprint;
  assert.deepEqual(exam.sections.map(s => [s.subject, s.qids.length, s.minutes]), bp.map(b => [b.subject, b.n, b.minutes]));
  assert.equal(exam.sections[0].endsAt - 1_700_000_000_000, 30 * 60000);
  // soal satu bacaan tidak terpecah di urutan sesi
  const order = exam.sections.flatMap(s => s.qids.map(id => L.byId.get(id).passageId || null));
  const seen = new Set(); let last = null;
  order.forEach(pid => { if (pid && pid !== last) { assert.ok(!seen.has(pid), "bacaan terpecah: " + pid); seen.add(pid); } last = pid; });
  assert.equal(seen.size, pkg.passages.length);
  // tanpa nilai minus: salah semua = 0, bukan negatif
  assert.deepEqual(L.scoringFor(pkg), TSRules.normScoring({ correct: 1, wrong: 0, empty: 0 }));
  exam.sections.forEach(sec => { sec.answers = sec.qids.map((id, i) => (sec.orders[i].indexOf(L.byId.get(id).answer) + 1) % 5); });
  const wrong = L.examResult(exam);
  assert.equal(wrong.correct, 0); assert.ok(wrong.score >= 0, "skor tidak negatif: " + wrong.score);
  exam.sections.forEach(sec => { sec.answers = sec.qids.map((id, i) => sec.orders[i].indexOf(L.byId.get(id).answer)); });
  assert.equal(L.examResult(exam).correct, 160);
  assert.equal(TSRules.fmtMin(42.5), "42,5"); assert.equal(TSRules.fmtMin(40), "40");
});

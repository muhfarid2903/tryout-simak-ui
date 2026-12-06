// Tampilan tryout berwaktu di Telegram (setara renderExamIntro / renderExam / halaman hasil di web).
// Murni: menerima data, mengembalikan { text, reply_markup }. Tidak menyentuh DB / jaringan.
import { esc, rich, plain, packBlocks, fmtDur } from "./text.js";
import { OPT_KEYS, ROOM_ICONS, PROGRAM_OTHER, TSRules, programOf } from "./core.js";

const btn = (text, data) => ({ text, callback_data: data });
const kb = (rows) => ({ inline_keyboard: rows.filter(r => r && r.length) });
const roomLabel = (prog) => prog ? `${ROOM_ICONS[prog] || ROOM_ICONS[PROGRAM_OTHER]} ${esc(prog)}` : "🗂️ Semua ruangan";

export const GRID_PAGE = 40; // nomor soal per halaman di Daftar soal (Telegram: ≤100 tombol per pesan)
export const REVIEW_PAGE = 5; // soal per halaman pembahasan

// mm:ss (atau j:mm:ss) — sisa waktu
export function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0"), ss = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
function scoringText(sc) {
  sc = TSRules.normScoring(sc);
  if (!TSRules.hasPenalty(sc)) return `benar +${sc.correct}, salah &amp; kosong 0 (tanpa nilai minus) — <b>jawab semua soal</b>`;
  const n = (x) => (x > 0 ? `+${x}` : String(x).replace("-", "−"));
  return `benar ${n(sc.correct)}, salah ${n(sc.wrong)}, kosong ${n(sc.empty)} — ragu berat lebih baik dikosongkan`;
}
export function examRemainMs(exam, now = Date.now()) {
  const sec = exam.sections[exam.si];
  return sec && sec.endsAt ? sec.endsAt - now : 0;
}
function tally(sec) {
  const answered = sec.answers.filter(a => a != null).length;
  return { answered, empty: sec.answers.length - answered, flagged: sec.flags.filter(Boolean).length };
}
function totalTally(exam) {
  return exam.sections.reduce((a, s) => { const t = tally(s); return { answered: a.answered + t.answered, total: a.total + s.qids.length, flagged: a.flagged + t.flagged }; }, { answered: 0, total: 0, flagged: 0 });
}
const isSectioned = (exam) => exam.mode === "sections" && exam.sections.length > 1;

/* ---------- Daftar paket ---------- */
// Nama paket ringkas untuk daftar di dalam ruangan: buang awalan nama ruangan ("TOEFL Bappenas — ")
// dan jumlah soal di dalam kurung (sudah ditampilkan terpisah).
// "TOEFL Bappenas — Paket Latihan 3 (Structure & Reading, 60 soal)" → "Paket Latihan 3 · Structure & Reading"
export function shortPkgName(pkg, program) {
  let name = String((pkg && pkg.name) || "Paket").trim();
  if (program && name.toLowerCase().startsWith(program.toLowerCase())) {
    const rest = name.slice(program.length).replace(/^\s*[—–\-:·|]\s*/, "");
    if (rest && rest !== name.slice(program.length)) name = rest;
  }
  name = name.replace(/\s*\(([^()]*)\)\s*$/, (_, inner) => {
    const kept = inner.split(",").map(x => x.trim()).filter(x => x && !/^\d+\s*soal$/i.test(x)).join(", ");
    return kept ? ` · ${kept}` : "";
  });
  return name || "Paket";
}

export function tryoutListView(L, { active = null, now = Date.now() } = {}) {
  const list = L.examPackages();
  const lines = [`📝 <b>Tryout berwaktu</b> · ${roomLabel(L.program)}`];
  if (active) lines.push("", `▶️ Sedang berjalan: <b>${esc(shortPkgName({ name: active.pkgName }, active.program).split(" · ")[0])}</b> — sisa ${fmtClock(examRemainMs(active, now))} di sesi ini.`);
  // Paket di ruangan lain (daftar di atas hanya untuk ruangan aktif).
  const counts = {}, n = {};
  L.content.questions.forEach(q => { n[q.packageId] = (n[q.packageId] || 0) + 1; });
  L.content.packages.forEach(p => { const pr = programOf(p); if (L.program && pr !== L.program && n[p.id]) counts[pr] = (counts[pr] || 0) + 1; });
  const elsewhere = Object.entries(counts).map(([pr, c]) => `${esc(pr)} (${c})`).join(", ");
  if (!list.length) {
    lines.push("", "Belum ada paket tryout di ruangan ini. Pilih ruangan lain, atau minta admin mengimpor paket.");
    if (elsewhere) lines.push("", `Paket tersedia di ruangan: ${elsewhere}. Ketuk 🏠 Ganti ruangan.`);
    return { text: lines.join("\n"), reply_markup: kb([[btn("🏠 Ganti ruangan", "go:room"), btn("« Menu", "go:menu")]]) };
  }
  // Daftar paket cukup di tombol; teks hanya judul + satu baris aturan.
  lines.push("Pilih paket — waktu berjalan per sesi, pembahasan dibuka setelah selesai.");
  const label = ({ pkg, count }, i) => {
    const mins = L.examSections(pkg).reduce((a, s) => a + s.minutes, 0);
    const rec = L.p.records[pkg.id];
    const best = rec && rec.best ? ` · ⭐${rec.best.pct}%` : "";
    return `${i + 1}. ${shortPkgName(pkg, L.program).split(" · ")[0]} · ${count} soal · ${mins} mnt${best}`;
  };
  return {
    text: lines.join("\n"),
    reply_markup: kb([
      active ? [btn("▶️ Lanjutkan tryout", `x:${active.sid}:r`)] : null,
      ...list.slice(0, 30).map((it, i) => [btn(label(it, i), `t:i:${i}`)]),
      [btn("🏠 Ruangan", "go:room"), btn("« Menu", "go:menu")],
    ]),
  };
}

/* ---------- Layar aturan sebelum mulai (renderExamIntro) ---------- */
export function tryoutIntroView(L, pkg, idx) {
  const secs = L.examSections(pkg), total = secs.reduce((a, s) => a + s.qs.length, 0);
  const mins = secs.reduce((a, s) => a + s.minutes, 0);
  const sectioned = pkg.mode === "sections" && secs.length > 1;
  const title = shortPkgName(pkg, programOf(pkg)).split(" · ")[0];
  const lines = [`📝 <b>${esc(title)}</b> · ${roomLabel(programOf(pkg))}`,
    `${total} soal · ${mins} menit`];
  if (sectioned) secs.forEach((s, i) => lines.push(`${i + 1}) ${esc(s.subject)} — ${s.qs.length} soal · ${TSRules.fmtMin(s.minutes)} mnt`));
  lines.push("",
    `• Nilai: ${scoringText(L.scoringFor(pkg))}.`,
    sectioned ? "• Tiap sesi berwaktu sendiri; tidak bisa kembali ke sesi sebelumnya." : "• Satu waktu untuk seluruh soal.",
    "• Waktu tetap jalan walau chat ditutup; habis = dikumpulkan otomatis.",
    "• Pembahasan dibuka setelah selesai.");
  if (secs.some(s => s.qs.some(q => L.audioOf(q)))) lines.push("🎧 Audio Listening dikirim sebagai pesan audio — putar sekali saja agar seperti ujian.");
  return {
    text: lines.join("\n"),
    reply_markup: kb([[btn("▶️ Mulai tryout", `t:go:${idx}`)], [btn("« Daftar tryout", "go:tryout")]]),
  };
}

/* ---------- Kartu soal ---------- */
export function examHeader(exam, now, clock) {
  const sec = exam.sections[exam.si], t = tally(sec), remain = examRemainMs(exam, now);
  const where = isSectioned(exam) ? `Sesi ${exam.si + 1}/${exam.sections.length} · <b>${esc(sec.subject)}</b> · ` : "";
  const warn = remain <= 60000 ? "🔴" : remain <= 5 * 60000 ? "🟠" : "⏱";
  return [
    `📝 <b>${esc(shortPkgName({ name: exam.pkgName }, exam.program).split(" · ")[0])}</b>`,
    `${where}Soal <b>${exam.qi + 1}</b>/${sec.qids.length}`,
    `${warn} Sisa <b>${fmtClock(remain)}</b> (habis pukul ${clock.hm(sec.endsAt)}) · ✍️ ${t.answered}/${sec.qids.length}${t.flagged ? ` · 🚩 ${t.flagged}` : ""}`,
  ].join("\n");
}
export function examCardView(L, exam, { now = Date.now(), clock, withText = true } = {}) {
  const sec = exam.sections[exam.si], qi = exam.qi, q = L.byId.get(sec.qids[qi]);
  const order = sec.orders[qi], chosen = sec.answers[qi];
  const lines = [examHeader(exam, now, clock), ""];
  if (!q) lines.push("<i>Soal ini sudah dihapus admin — tidak dinilai. Lanjut ke soal berikutnya.</i>");
  else {
    const meta = [!isSectioned(exam) ? q.subject : null, q.subtopic].filter(Boolean).map(esc).join(" · ");
    if (meta) lines.push(`<i>${meta}</i>`);
    const passage = L.passageOf(q);
    if (passage && !(passage.audio && passage.audio.src)) lines.push(`<i>📖 Bacaan: ${esc(passage.title || "di atas")} (lihat pesan bacaan di atas ⬆️)</i>`);
    lines.push(withText ? rich(q.text) : "<i>(Teks soal ada di pesan di atas ⬆️)</i>", "");
    order.forEach((orig, d) => {
      let opt = plain(q.options[orig]);
      if (opt.length > 700) opt = opt.slice(0, 700) + "…";
      lines.push(`${d === chosen ? "👉 " : ""}<b>${OPT_KEYS[d]}.</b> ${esc(opt)}`);
    });
  }
  if (sec.flags[qi]) lines.push("", "🚩 <i>Ditandai ragu-ragu</i>");
  return { text: lines.join("\n"), reply_markup: examKeyboard(exam, q ? order.length : 0) };
}
export function examKeyboard(exam, nOpt) {
  const sec = exam.sections[exam.si], qi = exam.qi, pos = `${exam.si}:${qi}`, base = `x:${exam.sid}`;
  const chosen = sec.answers[qi], last = qi >= sec.qids.length - 1, lastSec = exam.si >= exam.sections.length - 1;
  const answerRow = Array.from({ length: nOpt }, (_, d) => btn(d === chosen ? `✓ ${OPT_KEYS[d]}` : OPT_KEYS[d], `${base}:a:${pos}:${d}`));
  return kb([
    answerRow,
    [qi > 0 ? btn("◀", `${base}:p:${pos}`) : btn("·", `${base}:noop`), btn(sec.flags[qi] ? "🚩 Ragu ✓" : "🚩 Ragu", `${base}:f:${pos}`),
      !last ? btn("▶", `${base}:n:${pos}`) : btn("·", `${base}:noop`)],
    [btn("🗂 Daftar soal", `${base}:g:${exam.si}:${Math.floor(qi / GRID_PAGE)}`),
      btn(lastSec ? "✅ Kumpulkan" : "⏭ Selesai sesi", `${base}:s:${exam.si}`)],
  ]);
}

/* ---------- Daftar nomor soal (navigasi) ---------- */
export function examGridView(exam, { page = 0, now = Date.now(), clock } = {}) {
  const sec = exam.sections[exam.si], n = sec.qids.length, base = `x:${exam.sid}`;
  const pages = Math.max(1, Math.ceil(n / GRID_PAGE));
  page = Math.min(Math.max(0, page), pages - 1);
  const from = page * GRID_PAGE, to = Math.min(n, from + GRID_PAGE);
  const rows = [];
  for (let i = from; i < to; i += 5) {
    rows.push(Array.from({ length: Math.min(5, to - i) }, (_, k) => {
      const j = i + k, ans = sec.answers[j] != null, fl = sec.flags[j];
      const label = `${j === exam.qi ? "•" : ""}${j + 1}${fl ? "🚩" : ans ? "✓" : ""}`;
      return btn(label, `${base}:j:${exam.si}:${j}`);
    }));
  }
  const t = tally(sec);
  const firstEmpty = sec.answers.findIndex(a => a == null), firstFlag = sec.flags.findIndex(Boolean);
  return {
    text: `${examHeader(exam, now, clock)}\n\n🗂 <b>Daftar soal</b>${pages > 1 ? ` (${from + 1}–${to})` : ""}\n✓ dijawab · 🚩 ragu · tanpa tanda = kosong\n` +
      `Dijawab ${t.answered}, kosong ${t.empty}, ragu ${t.flagged}.`,
    reply_markup: kb([
      ...rows,
      pages > 1 ? [page > 0 ? btn("« Nomor sebelumnya", `${base}:g:${exam.si}:${page - 1}`) : null, page < pages - 1 ? btn("Nomor berikutnya »", `${base}:g:${exam.si}:${page + 1}`) : null].filter(Boolean) : null,
      [firstEmpty >= 0 ? btn("⬜ Soal kosong pertama", `${base}:j:${exam.si}:${firstEmpty}`) : null, firstFlag >= 0 ? btn("🚩 Soal ragu pertama", `${base}:j:${exam.si}:${firstFlag}`) : null].filter(Boolean),
      [btn("« Kembali ke soal", `${base}:j:${exam.si}:${exam.qi}`)],
    ]),
  };
}

/* ---------- Konfirmasi selesai sesi / kumpulkan (confirmFinishSection / confirmFinish) ---------- */
function emptyAdvice(empty, scoring) {
  if (!empty) return "";
  return TSRules.hasPenalty(scoring) ? "" : ` Tidak ada nilai minus — <b>isi ${empty} soal kosong</b> walau menebak.`;
}
export function examConfirmView(exam, { now = Date.now(), clock, fromCommand = false } = {}) {
  const base = `x:${exam.sid}`, sec = exam.sections[exam.si];
  const lastSec = exam.si >= exam.sections.length - 1;
  const firstEmpty = sec.answers.findIndex(a => a == null), firstFlag = sec.flags.findIndex(Boolean);
  const review = [firstEmpty >= 0 ? btn("⬜ Cek soal kosong", `${base}:j:${exam.si}:${firstEmpty}`) : null,
    firstFlag >= 0 ? btn("🚩 Cek soal ragu", `${base}:j:${exam.si}:${firstFlag}`) : null].filter(Boolean);
  if (!lastSec && !fromCommand) {
    const t = tally(sec), next = exam.sections[exam.si + 1];
    return {
      text: `${examHeader(exam, now, clock)}\n\n⏭ <b>Selesaikan sesi ini?</b>\n${esc(sec.subject)}: ${t.answered} dijawab, ${t.empty} kosong, ${t.flagged} ragu.` +
        emptyAdvice(t.empty, exam.scoring) +
        `\nSetelah lanjut ke <b>${esc(next.subject)}</b> (${next.qids.length} soal, ${TSRules.fmtMin(next.minutes)} menit), kamu tidak bisa kembali. Sisa waktu sesi ini hangus.`,
      reply_markup: kb([[btn("Ya, lanjut sesi berikutnya", `${base}:S:${exam.si}`)], review, [btn("« Kembali ke soal", `${base}:j:${exam.si}:${exam.qi}`)]]),
    };
  }
  const t = totalTally(exam), empty = t.total - t.answered;
  return {
    text: `${examHeader(exam, now, clock)}\n\n✅ <b>Kumpulkan tryout sekarang?</b>\n${t.answered} dari ${t.total} soal dijawab, ${empty} kosong, ${t.flagged} ragu.` +
      emptyAdvice(empty, exam.scoring) + (lastSec ? "" : "\nSesi yang belum dikerjakan dihitung kosong.") +
      "\n\n<i>Atau batalkan tanpa nilai — tidak dicatat ke rekor &amp; statistik.</i>",
    reply_markup: kb([[btn("✅ Ya, kumpulkan", `${base}:F`)], review, [btn("« Kembali ke soal", `${base}:j:${exam.si}:${exam.qi}`)], [btn("🗑 Batalkan tanpa nilai", `${base}:D`)]]),
  };
}
export function examDiscardedView() {
  return { text: "🗑 Tryout dibatalkan — tidak ada yang dicatat.", reply_markup: kb([[btn("📝 Pilih tryout", "go:tryout:n"), btn("« Menu", "go:menu:n")]]) };
}

/* ---------- Hasil ---------- */
const SHORT_SEC = { "Listening Comprehension": "Listening", "Structure & Written Expression": "Structure", "Reading Comprehension": "Reading",
  "Kemampuan Verbal": "Verbal", "Kemampuan Kuantitatif": "Kuantitatif", "Kemampuan Penalaran": "Penalaran" };
const secName = (s) => esc(SHORT_SEC[s] || s);
const CONF = { tinggi: "keyakinan tinggi", sedang: "keyakinan sedang", rendah: "keyakinan rendah" };
const tone = (pct) => pct >= 75 ? "🟢" : pct >= 50 ? "🟡" : "🔴";
export function examResultView(r, comp, exam, { timedOut = false, report = null } = {}) {
  const base = `x:${exam.sid}`, pct = comp.pct;
  const lines = [`🏁 <b>Tryout selesai</b>${timedOut ? " — waktu habis" : ""}`, `<b>${esc(r.pkgName)}</b>`, ""];
  lines.push(`Skor: <b>${r.score}</b> / ${r.maxScore} (<b>${pct}%</b>)`);
  if (r.scale && r.scaled) {
    const [lo, hi] = TSRules.scaleRange(r.scale), name = esc(r.program || "ujian");
    if (r.scaled.total != null) lines.push(`📏 Skor ${name} tryout ini: <b>${r.scaled.total}</b> (skala ${lo}–${hi})`);
    if (TSRules.isSectioned(r.scale) && r.scaled.total == null && Object.keys(r.scaled.parts || {}).length)
      lines.push(`<i>Total ${lo}–${hi} butuh ketiga bagian; paket ini tanpa ${(r.scaled.missing || []).map(secName).join(", ")}.</i>`);
  }
  const partOf = (s) => (r.scaled && r.scaled.parts && r.scaled.parts[s] != null ? ` · skor ${r.scaled.parts[s]}` : "");
  lines.push(`✅ ${r.correct} benar · ❌ ${r.wrong} salah · ⬜ ${r.empty} kosong · ⏱ ${fmtDur(r.totalTimeMs)}`);
  const subs = Object.entries(r.bySubject);
  if (subs.length > 1 || (subs[0] && subs[0][0] !== "Lainnya")) {
    lines.push("", "<b>Per mata uji</b>");
    subs.forEach(([s, d]) => { const p = d.total ? Math.round((d.correct / d.total) * 100) : 0; lines.push(`${tone(p)} ${secName(s)} — ${d.correct}/${d.total} (${p}%)${partOf(s)} · ${fmtDur(d.total ? d.timeMs / d.total : 0)}/soal`); });
  }
  if (comp.isNewRecord && comp.prevBest) lines.push("", `📈 <b>Rekor baru!</b> Sebelumnya ${comp.prevBest.score} (${comp.prevBest.pct}%).`);
  else if (comp.attempts > 1 && comp.best) lines.push("", `🏅 Rekor terbaik paket ini: ${comp.best.score} (${comp.best.pct}%) · percobaan ke-${comp.attempts}.`);
  if (comp.newly.length) lines.push(`🎖 Pencapaian baru: ${comp.newly.map(a => `${a.icon} ${esc(a.name)}`).join(", ")}`);
  if (report && report.estimate) lines.push("", ...estimateLines(report, { title: "🎯 <b>Perkiraan tes sungguhan</b>", parts: false }));
  lines.push("", (r.scale || (report && report.estimate) ? "<i>Skor &amp; perkiraan = estimasi internal, bukan skor resmi. " : "<i>") +
    "Jawaban sudah masuk ke statistik &amp; review.</i>");
  const miss = r.wrong + r.empty;
  return {
    text: lines.join("\n"),
    reply_markup: kb([
      miss ? [btn(`🔍 Pembahasan salah & kosong (${miss})`, `${base}:v:w:0`)] : null,
      [btn(`📋 Pembahasan semua soal (${r.total})`, `${base}:v:a:0`)],
      [r.wrong ? btn("🎯 Latih soal yang salah", "p:wrong") : null, btn("📝 Tryout lain", "go:tryout:n")].filter(Boolean),
      [btn("🎯 Rapor skor", "go:skor:n"), btn("« Menu", "go:menu:n")],
    ]),
  };
}

/* ---------- Rapor skor (perkiraan skor ujian sungguhan) ---------- */
const fmtVal = (rep, v) => `${v}${rep.unit}`;
// Baris ringkas perkiraan skor: nilai + rentang, rincian bagian, target & fokus. Dipakai hasil tryout & /skor.
export function estimateLines(rep, { title, parts: showParts = true } = {}) {
  const e = rep.estimate, out = [];
  if (!e) return out;
  out.push(`${title || "🎯 Perkiraan tes"}: <b>${fmtVal(rep, e.value)}</b> (${fmtVal(rep, e.lo)}–${fmtVal(rep, e.hi)}) · ${CONF[e.confidence]}`);
  if (rep.sectioned) {
    const parts = rep.sections.filter(x => SHORT_SEC[x.subject]).map(x => `${secName(x.subject)} ${x.value != null ? x.value : "?"}`);
    if (showParts) out.push(parts.join(" · "));
    if (e.missing.length) out.push(`<i>${e.missing.map(secName).join(", ")} belum pernah diukur → diisi rata-rata bagian lain. Kerjakan simulasi lengkap agar perkiraan lengkap.</i>`);
  } else {
    const parts = rep.sections.filter(x => x.acc != null).map(x => `${secName(x.subject)} ${x.acc}%`);
    if (showParts && parts.length > 1) out.push(`Akurasi: ${parts.join(" · ")}`);
    if (e.missing.length) out.push(`<i>Belum ada data: ${e.missing.map(secName).join(", ")}.</i>`);
  }
  const tail = [];
  if (rep.target) tail.push(rep.target.gap <= 0 ? `target ${fmtVal(rep, rep.target.value)} ✅ tercapai` : `target ${fmtVal(rep, rep.target.value)} (kurang ${rep.target.gap}${rep.unit || " poin"})`);
  if (rep.weakest && rep.sections.length > 1) tail.push(`fokus: ${secName(rep.weakest)}`);
  if (tail.length) out.push(tail.join(" · "));
  return out;
}
export function raporView(reports, { activeProgram = "" } = {}) {
  const lines = ["🎯 <b>Rapor skor</b>"];
  if (!reports.length) {
    lines.push("", "Belum ada data. Kerjakan tryout atau latihan dulu — perkiraan skor muncul setelah ±20 jawaban.");
    return { text: lines.join("\n"), reply_markup: kb([[btn("📝 Tryout berwaktu", "go:tryout:n"), btn("« Menu", "go:menu:n")]]) };
  }
  reports.forEach(rep => {
    lines.push("", `${roomLabel(rep.program)}${rep.program === activeProgram ? " · aktif" : ""}`);
    const trend = rep.trend.filter(v => v != null);
    const last = rep.last && rep.last.value != null ? `Tryout terakhir: <b>${fmtVal(rep, rep.last.value)}</b>${trend.length > 1 ? ` · tren ${trend.map(v => fmtVal(rep, v)).join(" → ")}` : ""}` : null;
    if (last) lines.push(last);
    else if (rep.attempts) lines.push(`${rep.attempts}× tryout${rep.sectioned ? " (belum ada tryout lengkap semua bagian)" : ""}`);
    else lines.push("Belum tryout — perkiraan dari latihan.");
    lines.push(...estimateLines(rep, { title: "🎯 Perkiraan tes" }));
  });
  lines.push("", "<i>Perkiraan = tryout terbaru paling berpengaruh + latihan; rentang melebar bila data sedikit. Estimasi internal, bukan skor resmi.</i>");
  return {
    text: lines.join("\n"),
    reply_markup: kb([[btn("📝 Tryout berwaktu", "go:tryout:n"), btn("📊 Statistik", "go:stat:n")], [btn("« Menu", "go:menu:n")]]),
  };
}

/* ---------- Pembahasan setelah selesai ---------- */
// items = examResult().items; filter "w" = salah & kosong, "a" = semua.
export function examReviewView(L, exam, items, { filter = "w", page = 0 } = {}) {
  const list = items.map((it, n) => ({ ...it, n: n + 1 })).filter(it => filter === "a" || it.outcome !== "correct");
  const pages = Math.max(1, Math.ceil(list.length / REVIEW_PAGE));
  page = Math.min(Math.max(0, page), pages - 1);
  const slice = list.slice(page * REVIEW_PAGE, (page + 1) * REVIEW_PAGE);
  const blocks = [`🔍 <b>Pembahasan ${filter === "a" ? "semua soal" : "soal salah &amp; kosong"}</b> · ${page + 1}/${pages}`];
  if (!list.length) blocks.push("Semua soal benar — tidak ada yang perlu dibahas 🎉");
  slice.forEach(it => {
    const q = L.byId.get(it.qid);
    if (!q) { blocks.push(`<b>No. ${it.n}</b> — soal sudah dihapus admin.`); return; }
    const order = exam.sections[it.si].orders[it.i], d = exam.sections[it.si].answers[it.i];
    const keyD = order.indexOf(q.answer);
    let text = plain(q.text);
    if (text.length > 700) text = text.slice(0, 700) + "…";
    const passage = L.passageOf(q);
    const mark = it.outcome === "correct" ? "✅" : it.outcome === "wrong" ? "❌" : "⬜";
    const b = [`${mark} <b>No. ${it.n}</b> · <i>${esc([q.subject, q.subtopic].filter(Boolean).join(" · "))}</i>`];
    if (passage) b.push(`<i>📖 ${esc(passage.title || "Bacaan")}</i>`);
    b.push(esc(text).replace(/\[([^\]]+)\]\(([A-E])\)/g, "<u>$1</u> ($2)"));
    b.push(d == null ? "Jawabanmu: <i>kosong</i>" : `Jawabanmu: <b>${OPT_KEYS[d]}</b> — ${rich(q.options[order[d]])}`);
    b.push(`Kunci: <b>${OPT_KEYS[keyD >= 0 ? keyD : 0]}</b> — ${rich(q.options[q.answer])}`);
    const why = it.picked != null && it.outcome === "wrong" && q.optExplain && String(q.optExplain[it.picked] || "").trim();
    if (why) b.push(`❌ ${rich(why)}`);
    const pemb = TSRules.stripAnswerLetter(q.pembahasan);
    if (pemb) b.push(`💡 ${rich(pemb)}`);
    const au = L.audioOf(q);
    if (au && au.transcript) b.push(`🎧 <blockquote expandable>${rich(au.transcript).replace(/\[\[([^\]]+)\]\]/g, "<b>$1</b>")}</blockquote>`);
    blocks.push(b.join("\n"));
  });
  const base = `x:${exam.sid}:v:${filter}`;
  return {
    messages: packBlocks(blocks),
    reply_markup: kb([
      [page > 0 ? btn("◀ Sebelumnya", `${base}:${page - 1}`) : null, page < pages - 1 ? btn(`Berikutnya ▶ (${page + 2}/${pages})`, `${base}:${page + 1}`) : null].filter(Boolean),
      [btn("📝 Tryout lain", "go:tryout:n"), btn("« Menu", "go:menu:n")],
    ]),
  };
}

/* ---------- Tryout sedang berjalan (menghalangi latihan baru) ---------- */
export function examBusyView(exam, now = Date.now()) {
  return {
    text: `📝 Tryout <b>${esc(exam.pkgName)}</b> sedang berjalan (sisa ${fmtClock(examRemainMs(exam, now))} di sesi ini).\nSelesaikan atau kumpulkan dulu sebelum mulai latihan lain.`,
    reply_markup: kb([[btn("▶️ Lanjutkan tryout", `x:${exam.sid}:r`)], [btn("✅ Kumpulkan / batalkan…", `x:${exam.sid}:s:all`)]]),
  };
}
export function examWarnText(exam, mins, now = Date.now()) {
  const sec = exam.sections[exam.si], t = tally(sec);
  const where = isSectioned(exam) ? ` di sesi <b>${esc(sec.subject)}</b>` : "";
  return `⏰ <b>Sisa ${mins === 1 ? "1 menit" : `${mins} menit`}</b>${where} (habis ${fmtClock(examRemainMs(exam, now))} lagi).` +
    (t.empty ? ` ${t.empty} soal masih kosong.${TSRules.hasPenalty(exam.scoring) ? "" : " Tak ada nilai minus — isi semuanya."}` : " Semua soal sudah dijawab ✓");
}

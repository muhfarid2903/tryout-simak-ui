// Penyusun pesan bot (HTML Telegram) + papan tombol inline. Tidak menyentuh DB / jaringan.
import { esc, rich, plain, packBlocks, fmtDur } from "./text.js";
import { OPT_KEYS, DIFFICULTY, CONF_META, ROOM_ICONS, PROGRAM_OTHER, SRS_DAY, TSRules } from "./core.js";

const btn = (text, data) => ({ text, callback_data: data });
const kb = (rows) => ({ inline_keyboard: rows.filter(r => r && r.length) });
const webBtn = (webUrl, text = "🌐 Buka web") => (webUrl ? { text, url: webUrl } : null);
const roomLabel = (prog) => prog ? `${ROOM_ICONS[prog] || ROOM_ICONS[PROGRAM_OTHER]} ${esc(prog)}` : "🗂️ Semua ruangan";
const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

export const MODES = {
  due:      { icon: "📅", title: "Review hari ini" },
  micro:    { icon: "⚡", title: "Review 5 menit" },
  mix:      { icon: "🔀", title: "Campur cerdas" },
  wrong:    { icon: "🎯", title: "Soal yang salah" },
  new:      { icon: "✨", title: "Soal baru" },
  bookmark: { icon: "★", title: "Soal ditandai" },
  hcmiss:   { icon: "⚠️", title: "Yakin tapi salah" },
  leech:    { icon: "🧯", title: "Soal bandel" },
  weakness: { icon: "🩹", title: "Latih kelemahanku" },
  subject:  { icon: "📚", title: "Latihan" },
};
const EMPTY_MSG = { // sama dengan pesan toast startPractice() di web
  wrong: "Belum ada soal salah untuk diulang 🎉",
  bookmark: "Belum ada soal yang ditandai. Tekan ☆ Tandai saat latihan untuk menyimpan soal sulit.",
  due: "Tidak ada soal jatuh tempo hari ini 🎉",
  new: "Semua soal sudah pernah kamu coba 👍",
  leech: "Tidak ada soal bandel — kerja bagus! 🎉",
  hcmiss: "Tak ada soal 'yakin tapi salah' — kalibrasimu bagus! 🎯",
  micro: "Belum ada soal untuk direview. Coba kerjakan beberapa soal dulu 👍",
  weakness: "Kerjakan beberapa soal dulu — kelemahanmu akan terdeteksi otomatis 👍",
};
export function emptyPracticeView(mode) {
  return { text: EMPTY_MSG[mode] || "Belum ada soal di ruangan ini.", reply_markup: kb([[btn("🧩 Pilih latihan lain", "go:latihan"), btn("« Menu", "go:menu")]]) };
}

function goalLine(g) {
  return `🎯 Hari ini: <b>${g.done}/${g.target}</b> ${g.type === "minutes" ? "menit" : "soal"}${g.done >= g.target ? " ✅" : ""}`;
}

/* ---------- Belum terhubung / bantuan ---------- */
export function linkRequiredView({ textUrl = "", btnUrl = "" } = {}) {
  const where = textUrl ? `<b>${esc(textUrl.replace(/^https?:\/\//, ""))}</b>` : "aplikasi web Tryout Superr";
  return {
    text: "👋 Halo! Ini bot <b>Tryout Superr</b> — latihan soal, review jatuh tempo, dan pengingat belajar langsung di Telegram.\n\n" +
      "Hubungkan dulu akunmu agar progres di sini &amp; di web menyatu:\n" +
      `1. Buka ${where} lalu masuk.\n` +
      "2. Buka menu <b>Akun</b> → <b>Hubungkan Telegram</b>.\n" +
      "3. Tekan tombolnya — kamu akan kembali ke chat ini dan langsung terhubung.",
    reply_markup: btnUrl ? kb([[webBtn(btnUrl, "🌐 Buka Tryout Superr")]]) : undefined,
  };
}
export function helpView() {
  return {
    text: "<b>Perintah</b>\n" +
      "/menu — ringkasan &amp; menu utama\n" +
      "/review — langsung review soal jatuh tempo\n" +
      "/kilat — sesi kilat 7 soal prioritas\n" +
      "/latihan — pilih mode latihan\n" +
      "/tryout — tryout berwaktu seperti ujian sungguhan\n" +
      "/skor — rapor skor &amp; perkiraan skor tes sungguhan\n" +
      "/statistik — penguasaan, jadwal review, kalibrasi\n" +
      "/ruangan — ganti ruangan (program)\n" +
      "/pengaturan — mode keyakinan &amp; jam pengingat\n" +
      "/akhiri — akhiri sesi latihan / kumpulkan tryout\n" +
      "/sandi — lupa sandi web? minta tautan reset\n\n" +
      "<b>Saat latihan</b>\nTekan huruf jawaban (atau ketik A–E). Bila mode keyakinan aktif, nilai dulu " +
      "💪 Yakin / 🤔 Ragu / 🎲 Tebak sebelum kunci dibuka — ini melatih kesadaran apa yang benar-benar kamu kuasai.\n\n" +
      "<b>Saat tryout</b>\nWaktu berjalan per sesi seperti ujian asli (tetap berjalan walau chat ditutup). " +
      "Tekan huruf jawaban → otomatis ke soal berikutnya; ◀ ▶ pindah soal, 🚩 tandai ragu, 🗂 lompat ke nomor. " +
      "Kunci &amp; pembahasan dibuka setelah dikumpulkan.\n\n" +
      "Progres, jadwal review (spaced repetition), streak, bookmark, dan riwayat tryout menyatu dengan web.",
    reply_markup: kb([[btn("« Menu", "go:menu")]]),
  };
}

/* ---------- Menu utama ---------- */
export function mainMenuView(L, { webUrl, email, exam = null } = {}) {
  const total = L.roomQuestions().length;
  const lines = [`🎓 <b>Tryout Superr</b>${email ? ` · ${esc(email)}` : ""}`, `Ruangan: ${roomLabel(L.program)}`];
  if (!total) {
    lines.push("", "Belum ada soal di ruangan ini. Pilih ruangan lain lewat tombol di bawah.");
    return { text: lines.join("\n"), reply_markup: kb([[btn("🏠 Ganti ruangan", "go:room")], [webBtn(webUrl)].filter(Boolean)]) };
  }
  const due = L.dueIds().length, streak = L.streak(), goal = L.dailyGoal();
  lines.push("", `🔥 Streak: <b>${streak}</b> hari`, goalLine(goal), `📅 Review jatuh tempo: <b>${due}</b> soal`);
  if (!L.program) lines.push("", "<i>Tip: pilih ruangan agar latihan fokus ke satu program.</i>");
  return {
    text: lines.join("\n"),
    reply_markup: kb([
      exam ? [btn(`▶️ Lanjutkan tryout · ${exam.pkgName}`.slice(0, 60), `x:${exam.sid}:r`)] : null,
      due ? [btn(`📅 Review hari ini (${due})`, "p:due")] : null,
      [btn("⚡ Sesi kilat · 7 soal", "p:micro"), btn("🧩 Pilih latihan", "go:latihan")],
      [btn("📝 Tryout berwaktu", "go:tryout")],
      [btn("🎯 Rapor skor", "go:skor"), btn("📊 Statistik", "go:stat")],
      [btn("🏠 Ruangan", "go:room"), btn("⚙️ Pengaturan", "go:set")],
      webUrl ? [webBtn(webUrl)] : null,
    ]),
  };
}

/* ---------- Menu latihan (setara renderPractice di web) ---------- */
export function practiceMenuView(L) {
  const total = L.roomQuestions().length;
  if (!total) return { text: "Belum ada soal di ruangan ini.", reply_markup: kb([[btn("🏠 Ganti ruangan", "go:room"), btn("« Menu", "go:menu")]]) };
  const weak = L.weakestSubjects(3), due = L.dueIds().length, wrong = L.weakIds().length, bm = L.bookmarkIds().length;
  const fresh = L.newIds().length, leech = L.leechIds().length, hc = L.hcMissIds().length;
  const cal = L.p.settings.calibrate !== false;
  const text = `🧩 <b>Pilih latihan</b> · ${roomLabel(L.program)}\n` +
    `🧭 Mode keyakinan: <b>${cal ? "aktif" : "nonaktif"}</b>` + (cal ? " (Yakin/Ragu/Tebak sebelum kunci dibuka)" : "") +
    (weak.length ? `\n🩹 Terlemah: ${esc(weak.join(", "))}` : "");
  return {
    text,
    reply_markup: kb([
      weak.length ? [btn("🩹 Latih kelemahanku", "p:weakness")] : null,
      [btn("⚡ Review 5 menit · 7 soal", "p:micro")],
      due ? [btn(`📅 Review hari ini · ${due}`, "p:due")] : null,
      hc ? [btn(`⚠️ Yakin tapi salah · ${hc}`, "p:hcmiss")] : null,
      wrong ? [btn(`🎯 Soal yang salah · ${wrong}`, "p:wrong")] : null,
      leech ? [btn(`🧯 Soal bandel · ${leech}`, "p:leech")] : null,
      bm ? [btn(`★ Soal ditandai · ${bm}`, "p:bookmark")] : null,
      [btn(`🔀 Campur cerdas · ${total}`, "p:mix")],
      fresh ? [btn(`✨ Soal baru · ${fresh}`, "p:new")] : null,
      [btn("📚 Per mata uji →", "go:subj")],
      [btn(cal ? "🧭 Matikan mode keyakinan" : "🧭 Aktifkan mode keyakinan", cal ? "cal:0" : "cal:1"), btn("« Menu", "go:menu")],
    ]),
  };
}
export function subjectMenuView(L) {
  const subs = L.subjects();
  const count = s => L.roomQuestions().filter(q => (q.subject || "Lainnya") === s).length;
  return {
    text: `📚 <b>Latihan per mata uji</b> · ${roomLabel(L.program)}`,
    reply_markup: kb([...subs.map((s, i) => [btn(`${s} · ${count(s)}`, `p:subject:${i}`)]), [btn("« Kembali", "go:latihan")]]),
  };
}

/* ---------- Soal ---------- */
// state: "ask" (pilih jawaban) | "pending" (tunggu rating keyakinan) | "revealed" (sudah dijawab)
export function questionView(L, sess, q, { withText = true } = {}) {
  const cur = sess.cur, total = sess.qids.length;
  const state = cur.revealed ? "revealed" : cur.pending != null ? "pending" : "ask";
  const st = L.st(q.id);
  const meta = [q.subject, q.subtopic].filter(Boolean).map(esc).join(" · ");
  const diff = DIFFICULTY[q.difficulty];
  const lines = [
    `<b>${esc(sess.title)}</b> · Soal ${sess.idx + 1}/${total} · ✅ ${sess.correct} · ❌ ${sess.wrong}`,
    (meta || diff) ? `<i>${meta}${diff ? `${meta ? " · " : ""}${diff.icon} ${diff.label}` : ""}</i>` : null,
  ];
  if (state !== "revealed" && L.isLeech(q.id)) lines.push("🧯 <i>Sering salah — baca materinya, jangan cuma diulang.</i>");
  if (state !== "revealed" && st && st.hcFlag) lines.push("⚠️ <i>Terakhir kamu yakin tapi salah di soal ini — cermati.</i>");
  lines.push("", withText ? rich(q.text) : "<i>(Teks soal ada di pesan di atas ⬆️)</i>", "");
  cur.order.forEach((origIdx, d) => {
    let mark = "";
    if (state === "revealed") {
      if (origIdx === q.answer) mark = "✅ ";
      else if (d === cur.chosen) mark = "❌ ";
    } else if (state === "pending" && d === cur.pending) mark = "👉 ";
    let opt = plain(q.options[origIdx]);
    if (opt.length > 900) opt = opt.slice(0, 900) + "…"; // potong SEBELUM escape agar entity HTML utuh
    lines.push(`${mark}<b>${OPT_KEYS[d]}.</b> ${esc(opt)}`);
  });
  if (state === "ask") lines.push("", "<i>Pilih jawaban di bawah (atau ketik hurufnya).</i>");
  if (state === "pending") lines.push("", `Jawabanmu: <b>${OPT_KEYS[cur.pending]}</b> — seberapa yakin?`);
  return { text: lines.filter(l => l != null).join("\n"), reply_markup: questionKeyboard(L, sess, q) };
}
export function questionKeyboard(L, sess, q) {
  const cur = sess.cur, base = `q:${sess.sid}:${sess.idx}`;
  if (cur.revealed) return kb([]);
  if (cur.pending != null) return kb([
    [btn("💪 Yakin", `${base}:c:s`), btn("🤔 Ragu", `${base}:c:u`), btn("🎲 Tebak", `${base}:c:g`)],
    [btn("↩️ Ganti jawaban", `${base}:x`)],
  ]);
  return kb([
    cur.order.map((_, d) => btn(OPT_KEYS[d], `${base}:a:${d}`)),
    [btn("⏭ Lewati", `${base}:k`), btn(L.isBookmarked(q.id) ? "★ Ditandai" : "☆ Tandai", `${base}:b:q`), btn("⏹ Akhiri", `${base}:e`)],
  ]);
}

/* ---------- Umpan balik setelah menjawab (setara bagian "revealed" renderPracticeSession) ---------- */
export function feedbackView(L, sess, q, { outcome, timeMs, webUrl }) {
  const cur = sess.cur, keyD = cur.order.indexOf(q.answer);
  const keyLetter = OPT_KEYS[keyD >= 0 ? keyD : 0];
  const keyLine = `Kunci: <b>${keyLetter}</b> — ${rich(q.options[q.answer])}`;
  const blocks = [];
  if (outcome === "correct") blocks.push("✅ <b>Benar!</b>");
  else if (outcome === "wrong") blocks.push(`❌ <b>Belum tepat.</b> ${keyLine}`);
  else blocks.push(`⏭ <b>Dilewati.</b> ${keyLine}`);

  if (cur.conf && outcome !== "empty") {
    const cm = CONF_META[cur.conf], ok = outcome === "correct";
    blocks.push(`${cm.icon} Kamu merasa <b>${cm.label}</b> — ${ok ? "dan benar ✅" : "tapi salah ❌"}.` +
      (cur.conf === "sure" && !ok ? " Hati-hati terlalu percaya diri; cermati lagi soal seperti ini." :
       cur.conf === "guess" && ok ? " Tebakan tepat — perkuat dasarnya agar lain kali yakin." : ""));
  }
  if (outcome === "wrong") { const ek = L.errorKind(q, timeMs); if (ek) blocks.push(`${ek.icon} <b>${ek.label}.</b> ${ek.tip}`); }
  if (outcome !== "empty") {
    const sp = L.speedRatio(q, timeMs);
    if (sp) {
      const word = sp.ratio >= 1.6 ? `lebih lambat dari biasanya (≈${sp.ratio.toFixed(1)}×)` : sp.ratio <= 0.6 ? "lebih cepat dari biasanya" : "sesuai kecepatan biasamu";
      blocks.push(`⏱ ${fmtDur(timeMs)} — ${word} di ${esc(q.subject || "Lainnya")} (rata-rata ${fmtDur(sp.med)}/soal).`);
    }
  }
  const trap = L.recurringTrap(q);
  if (trap) {
    const why = q.optExplain && q.optExplain[trap.idx] && String(q.optExplain[trap.idx]).trim();
    blocks.push(`⚠️ <b>Jebakan langgananmu (${trap.n}×):</b> ${rich(q.options[trap.idx])}\n` +
      (why ? rich(why) : "Kamu berulang kali tergoda pilihan ini — cermati apa yang membedakannya dari kunci sebelum menjawab."));
  }
  // Umpan balik per-distraktor: kenapa pilihanmu keliru & kenapa kunci benar.
  const note = (i) => q.optExplain && q.optExplain[i] && String(q.optExplain[i]).trim();
  const chosenOrig = cur.chosen == null ? null : cur.order[cur.chosen];
  if (outcome === "wrong" && note(chosenOrig) && (!trap || trap.idx !== chosenOrig))
    blocks.push(`❌ <b>Kenapa ${OPT_KEYS[cur.chosen]} keliru:</b> ${rich(note(chosenOrig))}`);
  if (note(q.answer)) blocks.push(`✅ <b>Kenapa ${keyLetter} benar:</b> ${rich(note(q.answer))}`);
  const pemb = TSRules.stripAnswerLetter(q.pembahasan); // "Jawaban: C" basi setelah opsi diacak
  if (pemb) blocks.push(`💡 <b>Pembahasan</b>\n${rich(pemb)}`);
  const au = L.audioOf(q);
  if (au && au.transcript) // [[kalimat kunci]] → tebal
    blocks.push(`🎧 <b>Transkrip</b>\n<blockquote expandable>${rich(au.transcript).replace(/\[\[([^\]]+)\]\]/g, "<b>$1</b>")}</blockquote>`);
  const steps = Array.isArray(q.steps) ? q.steps.filter(s => String(s || "").trim()) : [];
  if (steps.length) blocks.push(`🪜 <b>Langkah penyelesaian (${steps.length})</b>\n<blockquote expandable>${steps.map((s, i) => `${i + 1}. ${rich(s)}`).join("\n")}</blockquote>`);
  if (outcome !== "correct") blocks.push(`📘 Perkuat ${q.subtopic ? "topik" : "mata uji"}: <b>${esc(q.subtopic || q.subject || "ini")}</b>` + (webUrl ? " — buka menu Materi di web." : "."));

  const messages = packBlocks(blocks);
  return { messages, reply_markup: feedbackKeyboard(L, sess, q, webUrl) };
}
export function feedbackKeyboard(L, sess, q, webUrl) {
  const base = `q:${sess.sid}:${sess.idx}`, last = sess.idx >= sess.qids.length - 1;
  return kb([
    [btn(last ? "Selesai ✓" : "Lanjut →", `${base}:n`), btn(L.isBookmarked(q.id) ? "★ Ditandai" : "☆ Tandai", `${base}:b:f`)],
    [!last ? btn("⏹ Akhiri sesi", `${base}:e`) : null, webBtn(webUrl, "📘 Materi (web)")].filter(Boolean),
  ]);
}

/* ---------- Ringkasan sesi ---------- */
export function summaryView(L, sess) {
  const ans = sess.correct + sess.wrong, acc = ans ? Math.round((sess.correct / ans) * 100) : 0;
  const lines = [`🏁 <b>Latihan selesai · ${esc(sess.title)}</b>`];
  if (ans) lines.push(`Akurasi <b>${acc}%</b> — ${sess.correct} benar dari ${ans} dijawab`);
  else lines.push("Belum ada soal yang dijawab di sesi ini.");
  lines.push(`✅ ${sess.correct} · ❌ ${sess.wrong} · ⏭ ${sess.skipped} dilewati`, "", goalLine(L.dailyGoal()));
  const due = L.dueIds().length;
  lines.push(`📅 Sisa review jatuh tempo: <b>${due}</b>`, `🔥 Streak: <b>${L.streak()}</b> hari`);
  const again = sess.mode === "subject" ? `p:subject:${Math.max(0, L.subjects().indexOf(sess.subject))}` : `p:${sess.mode}`;
  return {
    text: lines.join("\n"),
    reply_markup: kb([
      [btn("🔁 Latihan lagi", again), btn("🧩 Latihan lain", "go:latihan:n")],
      [due ? btn(`📅 Review (${due})`, "p:due") : null, btn("📊 Statistik", "go:stat:n"), btn("« Menu", "go:menu:n")].filter(Boolean),
    ]),
  };
}

/* ---------- Statistik ---------- */
const bar = (pct) => { const n = Math.round((pct || 0) / 10); return "▓".repeat(n) + "░".repeat(10 - n); };
const tone = (acc) => acc == null ? "⚪" : acc >= 75 ? "🟢" : acc >= 50 ? "🟡" : "🔴";
export function statsView(L) {
  const cov = L.coverage();
  const lines = [`📊 <b>Statistik</b> · ${roomLabel(L.program)}`, ""];
  lines.push(`🔥 Streak: <b>${L.streak()}</b> hari`, goalLine(L.dailyGoal()));
  const due = L.dueIds().length;
  lines.push(`📅 Review jatuh tempo: <b>${due}</b> soal`);
  lines.push(`✅ Akurasi: <b>${cov.accuracy == null ? "–" : cov.accuracy + "%"}</b>${cov.answered ? ` (${cov.answered} jawaban)` : ""}`);
  lines.push(`🧩 Dicoba ${cov.seen}/${cov.total} soal · dikuasai ${cov.mastered}`);

  const mastery = L.subjectMastery().filter(m => m.attempts > 0).sort((a, b) => (a.accuracy ?? 999) - (b.accuracy ?? 999));
  if (mastery.length) {
    lines.push("", "<b>Penguasaan per mata uji</b> (terlemah dulu)");
    mastery.forEach(m => lines.push(`${tone(m.accuracy)} ${esc(m.subject)}\n<code>${bar(m.accuracy)}</code> ${m.accuracy == null ? "–" : m.accuracy + "%"} · ${fmtDur(m.avgMs)}/soal`));
  }
  const fc = L.srsForecast(7);
  if (fc.some(Boolean)) {
    const now = Date.now();
    lines.push("", "<b>Jadwal review 7 hari</b>");
    lines.push(fc.map((n, i) => `${i === 0 ? "Hari ini" : i === 1 ? "Besok" : HARI[L.clock.weekday(now + i * SRS_DAY)]} ${n}`).join(" · "));
  }
  const cal = L.roomCalib(), totalCal = cal.sure.n + cal.unsure.n + cal.guess.n;
  if (totalCal >= 5) { // sama dengan kartu Kalibrasi Keyakinan di web
    const accOf = c => c.n ? Math.round((c.correct / c.n) * 100) : null;
    const sureAcc = accOf(cal.sure), guessAcc = accOf(cal.guess);
    let insight = "Kalibrasimu cukup baik — tingkat keyakinan sejalan dengan hasil. Pertahankan!";
    if (sureAcc != null && cal.sure.n >= 5 && sureAcc < 80)
      insight = `Kamu cenderung terlalu percaya diri: saat merasa "Yakin" kamu benar ${sureAcc}%. Biasakan cek ulang sebelum mengunci jawaban.`;
    else if (guessAcc != null && cal.guess.n >= 5 && guessAcc >= 60)
      insight = `Tebakanmu sering tepat (${guessAcc}%) — intuisimu bagus. Perkuat dasarnya agar berubah jadi "Yakin".`;
    lines.push("", "<b>Kalibrasi keyakinan</b>");
    lines.push([["sure", "💪 Yakin"], ["unsure", "🤔 Ragu"], ["guess", "🎲 Tebak"]]
      .map(([k, l]) => `${l} ${accOf(cal[k]) == null ? "–" : accOf(cal[k]) + "%"} (${cal[k].n})`).join(" · "));
    lines.push(`🧭 ${esc(insight)}`);
  }
  if (!cov.seen) lines.push("", "<i>Belum ada data — mulai latihan untuk melihat statistikmu.</i>");
  const weakest = mastery.find(m => m.accuracy != null && m.accuracy < 75);
  const wi = weakest ? L.subjects().indexOf(weakest.subject) : -1;
  return {
    text: lines.join("\n"),
    reply_markup: kb([
      wi >= 0 ? [btn(`🩹 Latih ${weakest.subject}`, `p:subject:${wi}`)] : null,
      due ? [btn(`📅 Review hari ini (${due})`, "p:due")] : null,
      [btn("🎯 Rapor skor", "go:skor"), btn("« Menu", "go:menu")],
    ]),
  };
}

/* ---------- Ruangan ---------- */
export function roomsView(L) {
  const progs = L.availablePrograms();
  const count = (p) => {
    const ids = new Set(L.content.packages.filter(x => (x.program || PROGRAM_OTHER) === p).map(x => x.id));
    return L.content.questions.filter(q => ids.has(q.packageId)).length;
  };
  return {
    text: `🏠 <b>Pilih ruangan</b>\nAktif: ${roomLabel(L.program)}\n\n<i>Ruangan aktif sama dengan di web — latihan, review, &amp; statistik akan fokus ke program ini.</i>`,
    reply_markup: kb([
      ...progs.map((p, i) => [btn(`${L.program === p ? "✓ " : ""}${ROOM_ICONS[p] || ROOM_ICONS[PROGRAM_OTHER]} ${p} · ${count(p)} soal`, `room:${i}`)]),
      [btn(`${L.program ? "" : "✓ "}🗂️ Semua ruangan`, "room:-")],
      [btn("« Menu", "go:menu")],
    ]),
  };
}

/* ---------- Pengaturan ---------- */
export const REMIND_HOURS = [5, 7, 12, 17, 19, 21];
export function settingsView(L, acc, tz) {
  const cal = L.p.settings.calibrate !== false, h = acc.remind_hour;
  const g = L.dailyGoal();
  const hh = (x) => `${String(x).padStart(2, "0")}.00`;
  return {
    text: "⚙️ <b>Pengaturan</b>\n\n" +
      `🧭 Mode keyakinan: <b>${cal ? "aktif" : "nonaktif"}</b>\n` +
      `🔔 Pengingat harian: <b>${h == null ? "mati" : hh(h)}</b> <i>(${esc(tz)})</i>\n` +
      `🎯 Target harian: <b>${g.target} ${g.type === "minutes" ? "menit" : "soal"}</b> <i>(ubah di web)</i>\n\n` +
      "<i>Pengingat hanya dikirim bila ada review jatuh tempo atau target hari ini belum tercapai.</i>",
    reply_markup: kb([
      [btn(cal ? "🧭 Matikan mode keyakinan" : "🧭 Aktifkan mode keyakinan", cal ? "cal:0:set" : "cal:1:set")],
      REMIND_HOURS.slice(0, 3).map(x => btn(`${h === x ? "✓ " : ""}🔔 ${hh(x)}`, `rem:${x}`)),
      REMIND_HOURS.slice(3).map(x => btn(`${h === x ? "✓ " : ""}🔔 ${hh(x)}`, `rem:${x}`)),
      [btn(h == null ? "✓ 🔕 Pengingat mati" : "🔕 Matikan pengingat", "rem:off")],
      [btn("🔌 Putuskan akun", "unlink:ask"), btn("« Menu", "go:menu")],
    ]),
  };
}

/* ---------- Pengingat ---------- */
export function reminderView(L) {
  const due = L.dueIds().length, g = L.dailyGoal(), streak = L.streak();
  const lines = ["🔔 <b>Waktunya belajar!</b>", ""];
  if (due) lines.push(`📅 <b>${due}</b> soal review jatuh tempo hari ini — ulang sekarang selagi ingatannya mulai pudar.`);
  lines.push(goalLine(g));
  if (streak) lines.push(`🔥 Streak <b>${streak}</b> hari — jaga terus!`);
  return {
    text: lines.join("\n"),
    reply_markup: kb([
      due ? [btn(`📅 Mulai review (${Math.min(due, 25)} soal)`, "p:due")] : null,
      [btn("⚡ Sesi kilat · 7 soal", "p:micro"), btn("« Menu", "go:menu:n")],
    ]),
  };
}

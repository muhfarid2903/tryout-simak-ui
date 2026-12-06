// Bot Telegram Tryout Superr — latihan soal, review spaced repetition, statistik, & pengingat harian.
// Berjalan di proses yang sama dengan server.js (long polling, tanpa webhook/domain tambahan).
// Data: konten dari tabel `content`, progres dari `user_data` (baris yang SAMA dengan web), jadi
// jawaban di Telegram langsung tercermin di web — dan sebaliknya.
import crypto from "crypto";
import { TelegramApi, startPolling } from "./telegram.js";
import { Learner, makeClock, normalizeContent, OPT_KEYS, TSRules } from "./core.js";
import { esc, plain, splitPlain, visibleLength } from "./text.js";
import * as V from "./views.js";
import * as X from "./exam-views.js";

const MAX_Q_MS = 5 * 60 * 1000; // waktu/soal dibatasi: di chat, soal sering ditinggal lalu dilanjut nanti
const EXAM_TICK_MS = 10 * 1000; // pengecek waktu tryout (peringatan & habis waktu)
const LINK_TTL_MS = 15 * 60 * 1000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let bot = null; // instance aktif (satu per proses)
export function telegramBotUsername() { return bot ? bot.me.username : null; }
export const TELEGRAM_LINK_TTL_MS = LINK_TTL_MS;
export async function telegramNotify(chatId, text) {
  if (!bot) return;
  try { await bot.send(chatId, text); } catch { /* best effort */ }
}

// Reset sandi: kode acak sekali pakai; DB hanya menyimpan hash-nya. Dipakai server (admin) & bot (/sandi).
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
export const hashResetCode = (code) => crypto.createHash("sha256").update(String(code)).digest("hex");
export async function createPasswordResetCode(pool, userId) {
  const code = crypto.randomBytes(24).toString("base64url"), expiresAt = Date.now() + PASSWORD_RESET_TTL_MS;
  await pool.query("DELETE FROM password_reset_codes WHERE user_id=$1 OR expires_at<$2", [userId, Date.now()]);
  await pool.query("INSERT INTO password_reset_codes (code_hash, user_id, expires_at) VALUES ($1,$2,$3)", [hashResetCode(code), userId, expiresAt]);
  return { code, expiresAt };
}

export async function startTelegramBot({ pool, token, tz = "Asia/Jakarta", webUrl = "", apiBase, defaultRemindHour = 19, log = console }) {
  if (bot) return bot;
  const api = new TelegramApi(token, { base: apiBase });
  let me;
  for (let i = 1; ; i++) { // token salah → gagal cepat; jaringan bermasalah → coba ulang sebentar
    try { me = await api.call("getMe"); break; }
    catch (e) { if (e.code === 401 || e.code === 404 || i >= 5) throw e; await sleep(3000 * i); }
  }
  const clock = makeClock(tz);
  const publicUrl = /^https?:\/\//.test(webUrl) ? webUrl.replace(/\/$/, "") : "";
  // Tombol URL di Telegram hanya untuk alamat https publik.
  const btnUrl = /^https:\/\//.test(publicUrl) && !/\/\/(localhost|127\.|0\.0\.0\.0)/.test(publicUrl) ? publicUrl : "";

  /* ---------- Telegram helpers ---------- */
  const send = (chatId, text, reply_markup) => api.call("sendMessage", {
    chat_id: chatId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup,
  });
  async function edit(chatId, messageId, text, reply_markup) {
    try {
      return await api.call("editMessageText", {
        chat_id: chatId, message_id: messageId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup,
      });
    } catch (e) { if (/not modified/i.test(e.description || "")) return null; throw e; }
  }
  async function editMarkup(chatId, messageId, reply_markup) {
    if (!messageId) return;
    try { await api.call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup }); }
    catch (e) { if (!/not modified|not found|can't be edited/i.test(e.description || "")) log.warn("⚠️  editMarkup:", e.message); }
  }
  const NO_KB = { inline_keyboard: [] };
  // Tampilkan view: dari tombol menu → ubah pesan itu (navigasi rapi); selain itu → pesan baru.
  async function reply(ctx, view, { fresh = false } = {}) {
    if (ctx.cq && ctx.cq.message && !fresh) {
      try { return await edit(ctx.chatId, ctx.cq.message.message_id, view.text, view.reply_markup); }
      catch { /* pesan lama / foto → kirim baru */ }
    }
    return send(ctx.chatId, view.text, view.reply_markup);
  }
  async function sendAudio(chatId, src) {
    try {
      let url = String(src);
      if (!/^https?:\/\//.test(url)) {
        if (!publicUrl) throw new Error("URL audio relatif butuh PUBLIC_URL");
        url = new URL(url, publicUrl + "/").href;
      }
      return await api.call("sendAudio", { chat_id: chatId, audio: url, title: "Listening" });
    } catch (e) {
      log.warn("⚠️  Audio soal gagal dikirim:", e.message);
      return send(chatId, `🎧 <i>Soal ini memakai audio yang tidak bisa diputar di Telegram${btnUrl ? " — kerjakan di web" : ""}.</i>`);
    }
  }
  async function sendImage(chatId, src) {
    try {
      const m = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(src);
      if (m) {
        const buffer = Buffer.from(m[2], "base64"), mime = m[1];
        if (mime === "image/svg+xml") return await api.upload("sendDocument", { chat_id: chatId }, "document", { buffer, filename: "gambar-soal.svg", mime });
        const ext = mime.split("/")[1].replace("jpeg", "jpg");
        return await api.upload("sendPhoto", { chat_id: chatId }, "photo", { buffer, filename: `gambar-soal.${ext}`, mime });
      }
      let url = String(src);
      if (!/^https?:\/\//.test(url)) {
        if (!publicUrl) throw new Error("URL gambar relatif butuh PUBLIC_URL");
        url = new URL(url, publicUrl + "/").href;
      }
      return await api.call("sendPhoto", { chat_id: chatId, photo: url });
    } catch (e) {
      log.warn("⚠️  Gambar soal gagal dikirim:", e.message);
      return send(chatId, `🖼️ <i>Soal ini memakai gambar yang tidak bisa ditampilkan di Telegram${btnUrl ? " — lihat di web" : ""}.</i>`);
    }
  }

  /* ---------- Data ---------- */
  let contentCache = { ts: -1, data: null };
  async function loadContent() {
    const { rows } = await pool.query("SELECT updated_at FROM content WHERE id=1");
    const ts = rows[0] ? Number(rows[0].updated_at) || 0 : 0;
    if (contentCache.data && contentCache.ts === ts) return contentCache.data;
    const r = await pool.query("SELECT data FROM content WHERE id=1");
    contentCache = { ts, data: normalizeContent((r.rows[0] && r.rows[0].data) || {}) };
    return contentCache.data;
  }
  async function readProgress(userId) {
    const { rows } = await pool.query("SELECT data FROM user_data WHERE user_id=$1", [userId]);
    return (rows[0] && rows[0].data) || {};
  }
  // Ubah progres secara atomik: baca baris TERBARU (dikunci), mutasi, tulis dgn updated_at baru
  // agar web menariknya saat sinkron berikutnya. fn boleh mengembalikan false = batal (tanpa tulis).
  async function mutateProgress(userId, fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("INSERT INTO user_data (user_id, data, updated_at) VALUES ($1, NULL, 0) ON CONFLICT DO NOTHING", [userId]);
      const { rows } = await client.query("SELECT data FROM user_data WHERE user_id=$1 FOR UPDATE", [userId]);
      const data = (rows[0] && rows[0].data) || {};
      if ((await fn(data)) === false) { await client.query("ROLLBACK"); return; }
      await client.query("UPDATE user_data SET data=$2::jsonb, updated_at=$3 WHERE user_id=$1", [userId, JSON.stringify(data), Date.now()]);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { client.release(); }
  }
  async function learnerFor(acc) {
    const [c, p] = await Promise.all([loadContent(), readProgress(acc.user_id)]);
    return new Learner(c, p, clock);
  }
  async function getAccount(chatId) {
    const { rows } = await pool.query(
      `SELECT ta.chat_id, ta.user_id, ta.remind_hour, ta.session, u.email
       FROM telegram_accounts ta JOIN users u ON u.id = ta.user_id WHERE ta.chat_id=$1`, [chatId]);
    const r = rows[0];
    if (!r) return null;
    return { chatId: Number(r.chat_id), user_id: r.user_id, email: r.email, session: r.session || null,
      remind_hour: r.remind_hour == null ? null : Number(r.remind_hour) };
  }
  async function saveSession(ctx, sess) {
    ctx.acc.session = sess || null;
    await pool.query("UPDATE telegram_accounts SET session=$2::jsonb WHERE chat_id=$1", [ctx.chatId, sess ? JSON.stringify(sess) : null]);
  }

  /* ---------- Antrian per chat: update satu chat diproses berurutan (anti dobel-klik) ---------- */
  const chains = new Map();
  function enqueue(chatId, job) {
    const prev = chains.get(chatId) || Promise.resolve();
    const next = prev.then(job).catch(e => log.error("❌ Bot Telegram:", e))
      .finally(() => { if (chains.get(chatId) === next) chains.delete(chatId); });
    chains.set(chatId, next);
    return next;
  }

  /* ---------- Penautan akun ---------- */
  async function linkWithCode(ctx, code) {
    let userId = null;
    if (/^[\w-]{10,64}$/.test(code)) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query("DELETE FROM telegram_link_codes WHERE code=$1 RETURNING user_id, expires_at", [code]);
        if (rows[0] && Number(rows[0].expires_at) >= Date.now()) {
          userId = rows[0].user_id;
          const old = await client.query("DELETE FROM telegram_accounts WHERE user_id=$1 OR chat_id=$2 RETURNING chat_id", [userId, ctx.chatId]);
          await client.query("INSERT INTO telegram_accounts (chat_id, user_id, tg_username, remind_hour) VALUES ($1,$2,$3,$4)",
            [ctx.chatId, userId, (ctx.from && ctx.from.username) || null, defaultRemindHour]);
          old.rows.map(r => Number(r.chat_id)).filter(id => id !== ctx.chatId)
            .forEach(id => send(id, "🔌 Akun Tryout Superr kamu kini terhubung ke chat Telegram lain.").catch(() => {}));
        }
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
      finally { client.release(); }
    }
    if (!userId) {
      return send(ctx.chatId, "⚠️ Tautan tidak valid atau sudah kedaluwarsa (berlaku 15 menit).\nBuat tautan baru di web: <b>Akun → Hubungkan Telegram</b>.",
        btnUrl ? { inline_keyboard: [[{ text: "🌐 Buka Tryout Superr", url: btnUrl }]] } : undefined);
    }
    ctx.acc = await getAccount(ctx.chatId);
    await send(ctx.chatId, `✅ Terhubung dengan akun <b>${esc(ctx.acc.email)}</b>.\n` +
      "Jawaban, jadwal review, streak, &amp; bookmark di sini menyatu dengan web.\n" +
      `🔔 Pengingat harian aktif pukul ${String(defaultRemindHour).padStart(2, "0")}.00 — ubah lewat /pengaturan.`);
    return showMenu(ctx, { fresh: true });
  }

  /* ---------- Layar ---------- */
  const runningExam = (acc) => (acc && acc.session && acc.session.kind === "exam" ? acc.session : null);
  async function showMenu(ctx, opt) { const L = await learnerFor(ctx.acc); return reply(ctx, V.mainMenuView(L, { webUrl: btnUrl, email: ctx.acc.email, exam: runningExam(ctx.acc) }), opt); }
  async function showPracticeMenu(ctx, opt) { return reply(ctx, V.practiceMenuView(await learnerFor(ctx.acc)), opt); }
  async function showSubjects(ctx, opt) { return reply(ctx, V.subjectMenuView(await learnerFor(ctx.acc)), opt); }
  async function showRapor(ctx, opt) {
    const L = await learnerFor(ctx.acc);
    return reply(ctx, X.raporView(L.reportPrograms(), { activeProgram: L.program }), opt);
  }
  async function showStats(ctx, opt) { return reply(ctx, V.statsView(await learnerFor(ctx.acc)), opt); }
  async function showRooms(ctx, opt) { return reply(ctx, V.roomsView(await learnerFor(ctx.acc)), opt); }
  async function showSettings(ctx, opt) { return reply(ctx, V.settingsView(await learnerFor(ctx.acc), ctx.acc, tz), opt); }

  /* ---------- Sesi latihan ---------- */
  async function startPractice(ctx, mode, opts = {}) {
    const running = runningExam(ctx.acc);
    if (running) return reply(ctx, X.examBusyView(running), { fresh: true });
    const L = await learnerFor(ctx.acc);
    if (!V.MODES[mode]) mode = "mix";
    const ids = L.pick(mode, opts);
    if (!ids.length) return reply(ctx, V.emptyPracticeView(mode), { fresh: true });
    await closeOpenQuestion(ctx);
    const sess = {
      sid: crypto.randomBytes(3).toString("hex"), mode, subject: opts.subject || null,
      title: mode === "subject" ? `Latihan ${opts.subject}` : V.MODES[mode].title,
      qids: ids, idx: 0, correct: 0, wrong: 0, skipped: 0, logged: false,
      calibrate: L.p.settings.calibrate !== false, startedAt: Date.now(), cur: null,
    };
    return presentQuestion(ctx, sess, L);
  }
  async function closeOpenQuestion(ctx) { // tombol soal sesi lama dimatikan agar tak membingungkan
    const old = ctx.acc.session;
    if (old && old.cur && !old.cur.revealed) await editMarkup(ctx.chatId, old.cur.msgId, NO_KB);
    if (old && old.cur && old.cur.fbMsgId) await editMarkup(ctx.chatId, old.cur.fbMsgId, NO_KB);
    if (old && old.kind === "exam" && old.msgId) await editMarkup(ctx.chatId, old.msgId, NO_KB);
  }
  async function presentQuestion(ctx, sess, L) {
    while (sess.idx < sess.qids.length && !L.byId.get(sess.qids[sess.idx])) sess.idx++; // soal dihapus admin
    if (sess.idx >= sess.qids.length) return finishSession(ctx, sess, L);
    const q = L.byId.get(sess.qids[sess.idx]);
    const order = L.optionOrder(q);
    const passage = L.passageOf(q), audio = L.audioOf(q);
    sess.passages = sess.passages || [];
    if (audio && !sess.passages.includes(audio.key)) { // Listening: kirim audio sekali per sesi (bisa diulang di Telegram)
      sess.passages.push(audio.key);
      await sendAudio(ctx.chatId, audio.src);
    }
    if (passage && !(passage.audio && passage.audio.src) && !sess.passages.includes(passage.id)) { // bacaan dikirim sekali per sesi, bernomor tiap 5 baris
      sess.passages.push(passage.id);
      const numbered = String(passage.text || "").split("\n").map((ln, i) => ((i + 1) % 5 === 0 ? String(i + 1).padStart(3) : "   ") + "  " + plain(ln)).join("\n");
      await send(ctx.chatId, `📖 <b>${esc(passage.title || "Bacaan")}</b>`);
      for (const part of splitPlain(numbered, 3500)) await send(ctx.chatId, `<pre>${esc(part)}</pre>`);
    }
    sess.cur = { qid: q.id, order, pending: null, revealed: false, chosen: null, conf: null, start: 0, msgId: null, fbMsgId: null, withText: true };
    if (q.image) await sendImage(ctx.chatId, q.image);
    let view = V.questionView(L, sess, q, { withText: true });
    if (visibleLength(view.text) > 3900) { // bacaan panjang: teks soal dikirim terpisah, lalu pilihan + tombol
      for (const part of splitPlain(plain(q.text), 3500)) await send(ctx.chatId, esc(part));
      sess.cur.withText = false;
      view = V.questionView(L, sess, q, { withText: false });
    }
    const msg = await send(ctx.chatId, view.text, view.reply_markup);
    sess.cur.msgId = msg.message_id;
    sess.cur.start = Date.now();
    await saveSession(ctx, sess);
  }
  async function rerenderQuestion(ctx, sess) {
    const L = await learnerFor(ctx.acc), q = L.byId.get(sess.cur.qid);
    if (!q) return;
    const v = V.questionView(L, sess, q, { withText: sess.cur.withText });
    await edit(ctx.chatId, sess.cur.msgId, v.text, v.reply_markup);
  }
  async function answer(ctx, sess, d) {
    if (sess.cur.revealed) return "Soal ini sudah dijawab.";
    if (!(d >= 0 && d < sess.cur.order.length)) return null;
    if (!sess.calibrate) return finalize(ctx, sess, d, null);
    sess.cur.pending = d; // mode keyakinan: tunggu rating Yakin/Ragu/Tebak dulu
    await saveSession(ctx, sess);
    await rerenderQuestion(ctx, sess);
    return null;
  }
  // Kunci jawaban: catat ke progres (SRS, statistik, kalibrasi), buka kunci, kirim umpan balik.
  async function finalize(ctx, sess, d, conf) {
    const timeMs = Math.min(Date.now() - (sess.cur.start || Date.now()), MAX_Q_MS);
    const content = await loadContent();
    let L, q, outcome;
    await mutateProgress(ctx.acc.user_id, (data) => {
      L = new Learner(content, data, clock);
      q = L.byId.get(sess.cur.qid);
      if (!q) return false;
      const orig = d == null ? null : sess.cur.order[d];
      outcome = d == null ? "empty" : orig === q.answer ? "correct" : "wrong";
      L.recordAnswer(q.id, outcome, timeMs, orig, conf);
      if (conf && d != null) L.recordCalibration(conf, outcome === "correct");
      if (!sess.logged) L.logPracticeSession(); // hitung ke streak sejak jawaban pertama sesi ini
    });
    if (!q) { sess.idx++; return presentQuestion(ctx, sess, L); }
    sess.logged = true;
    if (outcome === "correct") sess.correct++; else if (outcome === "wrong") sess.wrong++; else sess.skipped++;
    Object.assign(sess.cur, { revealed: true, chosen: d, conf: d == null ? null : conf, pending: null });
    await saveSession(ctx, sess);

    const qv = V.questionView(L, sess, q, { withText: sess.cur.withText });
    await edit(ctx.chatId, sess.cur.msgId, qv.text, qv.reply_markup);
    const fb = V.feedbackView(L, sess, q, { outcome, timeMs, webUrl: btnUrl });
    let last = null;
    for (let i = 0; i < fb.messages.length; i++)
      last = await send(ctx.chatId, fb.messages[i], i === fb.messages.length - 1 ? fb.reply_markup : undefined);
    sess.cur.fbMsgId = last ? last.message_id : null;
    await saveSession(ctx, sess);
    return d == null ? "Dilewati" : null;
  }
  async function finishSession(ctx, sess, L) {
    await saveSession(ctx, null);
    const v = V.summaryView(L, sess);
    return send(ctx.chatId, v.text, v.reply_markup);
  }
  async function endSession(ctx, { fromMsgId } = {}) {
    const sess = ctx.acc.session;
    if (sess && sess.kind === "exam") return reply(ctx, X.examConfirmView(sess, { clock, fromCommand: true }), { fresh: true });
    if (sess && sess.kind) return reply(ctx, { text: "Tidak ada sesi latihan yang sedang berjalan.", reply_markup: { inline_keyboard: [[{ text: "« Menu", callback_data: "go:menu:n" }]] } }, { fresh: true });
    if (!sess) return reply(ctx, { text: "Tidak ada sesi latihan yang sedang berjalan.", reply_markup: { inline_keyboard: [[{ text: "🧩 Pilih latihan", callback_data: "go:latihan:n" }, { text: "« Menu", callback_data: "go:menu:n" }]] } }, { fresh: true });
    await closeOpenQuestion(ctx);
    if (fromMsgId) await editMarkup(ctx.chatId, fromMsgId, NO_KB);
    return finishSession(ctx, sess, await learnerFor(ctx.acc));
  }
  async function onQuestionAction(ctx, [sid, idx, act, arg]) {
    const sess = ctx.acc.session;
    if (!sess || sess.sid !== sid || !sess.cur) return "Sesi ini sudah berakhir.";
    if (act === "e") { await endSession(ctx, { fromMsgId: ctx.cq.message.message_id }); return null; }
    if (Number(idx) !== sess.idx) return "Soal ini sudah lewat — lanjutkan dari pesan terbaru.";
    switch (act) {
      case "a": return answer(ctx, sess, Number(arg));
      case "c": {
        const conf = { s: "sure", u: "unsure", g: "guess" }[arg];
        if (!conf || sess.cur.revealed || sess.cur.pending == null) return null;
        return finalize(ctx, sess, sess.cur.pending, conf);
      }
      case "x":
        if (sess.cur.revealed) return null;
        sess.cur.pending = null;
        await saveSession(ctx, sess);
        await rerenderQuestion(ctx, sess);
        return null;
      case "k": return sess.cur.revealed ? null : finalize(ctx, sess, null, null);
      case "n": {
        if (!sess.cur.revealed) return "Jawab atau lewati dulu soal ini.";
        await editMarkup(ctx.chatId, ctx.cq.message.message_id, NO_KB);
        sess.idx++;
        const L = await learnerFor(ctx.acc);
        if (sess.idx >= sess.qids.length) { await finishSession(ctx, sess, L); return null; }
        await presentQuestion(ctx, sess, L);
        return null;
      }
      case "b": {
        const content = await loadContent();
        let L, on = false;
        await mutateProgress(ctx.acc.user_id, (data) => { L = new Learner(content, data, clock); on = L.toggleBookmark(sess.cur.qid); });
        const q = L.byId.get(sess.cur.qid);
        if (q) await editMarkup(ctx.chatId, ctx.cq.message.message_id,
          arg === "f" ? V.feedbackKeyboard(L, sess, q, btnUrl) : V.questionKeyboard(L, sess, q));
        return on ? "★ Ditandai — ada di latihan 'Soal ditandai'" : "Tanda dilepas";
      }
    }
    return null;
  }

  /* ---------- Tryout berwaktu ----------
     Sesi tryout disimpan di kolom session (kind "exam") agar bertahan saat server restart.
     Satu "kartu soal" diubah di tempat saat navigasi; bacaan/audio/gambar memicu kartu baru di bawahnya.
     Waktu dicek setiap interaksi + oleh examTick (EXAM_TICK_MS) untuk peringatan & habis waktu. */
  async function showTryouts(ctx, opt) {
    const L = await learnerFor(ctx.acc);
    return reply(ctx, X.tryoutListView(L, { active: runningExam(ctx.acc) }), opt);
  }
  async function tryoutPkgAt(ctx, idx) {
    const L = await learnerFor(ctx.acc), item = L.examPackages()[Number(idx)];
    return { L, pkg: item ? item.pkg : null };
  }
  async function startExam(ctx, idx) {
    const running = runningExam(ctx.acc);
    if (running) { await reply(ctx, X.examBusyView(running), { fresh: true }); return null; }
    const { L, pkg } = await tryoutPkgAt(ctx, idx);
    if (!pkg) { await showTryouts(ctx); return "Daftar tryout berubah — pilih lagi."; }
    const exam = L.buildExam(pkg);
    if (!exam) return "Paket ini belum punya soal.";
    await closeOpenQuestion(ctx);
    if (ctx.cq && ctx.cq.message) await editMarkup(ctx.chatId, ctx.cq.message.message_id, NO_KB);
    Object.assign(exam, { sid: crypto.randomBytes(3).toString("hex"), msgId: null, sent: [] });
    await showExamCard(ctx, exam, { fresh: true, L });
    return "Tryout dimulai — semangat!";
  }
  // Catat waktu yang dihabiskan pada soal yang sedang tampil (dibatasi MAX_Q_MS per kunjungan).
  function accrueExamTime(exam, now = Date.now()) {
    const v = exam.view;
    if (v && v.at && exam.sections[v.si] && exam.sections[v.si].timeMs[v.qi] != null)
      exam.sections[v.si].timeMs[v.qi] += Math.max(0, Math.min(now - v.at, MAX_Q_MS));
    exam.view = { si: exam.si, qi: exam.qi, at: now };
  }
  async function showExamCard(ctx, exam, { fresh = false, L } = {}) {
    L = L || await learnerFor(ctx.acc);
    accrueExamTime(exam);
    const sec = exam.sections[exam.si], q = L.byId.get(sec.qids[exam.qi]);
    exam.sent = exam.sent || [];
    const pre = []; // pesan pendahulu (audio/bacaan/gambar) → kartu harus dikirim ulang di bawahnya
    if (q) {
      const audio = L.audioOf(q), passage = L.passageOf(q);
      if (audio && !exam.sent.includes(audio.key)) pre.push(async () => { exam.sent.push(audio.key); await sendAudio(ctx.chatId, audio.src); });
      if (passage && !(passage.audio && passage.audio.src) && !exam.sent.includes("b:" + passage.id)) pre.push(async () => {
        exam.sent.push("b:" + passage.id);
        const numbered = String(passage.text || "").split("\n").map((ln, i) => ((i + 1) % 5 === 0 ? String(i + 1).padStart(3) : "   ") + "  " + plain(ln)).join("\n");
        await send(ctx.chatId, `📖 <b>${esc(passage.title || "Bacaan")}</b>`);
        for (const part of splitPlain(numbered, 3500)) await send(ctx.chatId, `<pre>${esc(part)}</pre>`);
      });
      if (q.image) pre.push(() => sendImage(ctx.chatId, q.image));
    }
    let view = X.examCardView(L, exam, { clock });
    const long = visibleLength(view.text) > 3900;
    if (long) view = X.examCardView(L, exam, { clock, withText: false });
    let done = false;
    if (!fresh && !pre.length && !long && exam.msgId) {
      try { await edit(ctx.chatId, exam.msgId, view.text, view.reply_markup); done = true; }
      catch { /* pesan tak bisa diubah → kirim baru */ }
    }
    if (!done) {
      if (exam.msgId) await editMarkup(ctx.chatId, exam.msgId, NO_KB);
      for (const f of pre) await f();
      if (long && q) for (const part of splitPlain(plain(q.text), 3500)) await send(ctx.chatId, esc(part));
      const msg = await send(ctx.chatId, view.text, view.reply_markup);
      exam.msgId = msg.message_id;
    }
    await saveSession(ctx, exam);
  }
  // Ganti isi kartu dengan layar lain (daftar soal / konfirmasi) tanpa memindah soal aktif.
  async function showExamPanel(ctx, exam, view) {
    try { if (exam.msgId) { await edit(ctx.chatId, exam.msgId, view.text, view.reply_markup); return; } }
    catch { /* kirim baru */ }
    if (exam.msgId) await editMarkup(ctx.chatId, exam.msgId, NO_KB);
    const msg = await send(ctx.chatId, view.text, view.reply_markup);
    exam.msgId = msg.message_id;
    await saveSession(ctx, exam);
  }
  // Waktu habis / lanjut sesi. Mengembalikan true bila sesi atau ujian berganti.
  async function enforceExamTime(ctx, exam, now = Date.now()) {
    let changed = false;
    while (exam.sections[exam.si].endsAt <= now) {
      const sec = exam.sections[exam.si];
      if (exam.si >= exam.sections.length - 1) { await finishExam(ctx, exam, { timedOut: true }); return true; }
      accrueExamTime(exam, sec.endsAt);
      exam.si++; exam.qi = 0;
      const next = exam.sections[exam.si];
      next.endsAt = now + next.minutes * 60000; // sesi berikutnya mulai saat habis waktu terdeteksi (seperti web)
      exam.view = null;
      if (exam.msgId) { await editMarkup(ctx.chatId, exam.msgId, NO_KB); exam.msgId = null; }
      await send(ctx.chatId, `⏰ <b>Waktu sesi ${esc(sec.subject)} habis.</b> Lanjut ke sesi ${exam.si + 1}/${exam.sections.length}: <b>${esc(next.subject)}</b> — ${next.qids.length} soal, ${TSRules.fmtMin(next.minutes)} menit.`);
      changed = true;
    }
    if (changed) await showExamCard(ctx, exam, { fresh: true });
    return changed;
  }
  async function advanceExamSection(ctx, exam) {
    accrueExamTime(exam);
    exam.si++; exam.qi = 0; exam.view = null;
    const next = exam.sections[exam.si];
    next.endsAt = Date.now() + next.minutes * 60000;
    if (exam.msgId) await editMarkup(ctx.chatId, exam.msgId, NO_KB);
    await send(ctx.chatId, `▶️ <b>Sesi ${exam.si + 1}/${exam.sections.length}: ${esc(next.subject)}</b> — ${next.qids.length} soal, ${TSRules.fmtMin(next.minutes)} menit. Waktu mulai berjalan.`);
    exam.msgId = null;
    await showExamCard(ctx, exam, { fresh: true });
  }
  async function finishExam(ctx, exam, { timedOut = false } = {}) {
    accrueExamTime(exam);
    exam.view = null;
    const content = await loadContent();
    let r, comp, report;
    await mutateProgress(ctx.acc.user_id, (data) => {
      const L = new Learner(content, data, clock);
      r = L.examResult(exam);
      comp = L.recordExam(r);
      report = L.scoreReport(exam.program);
    });
    if (exam.msgId) await editMarkup(ctx.chatId, exam.msgId, NO_KB);
    // Simpan versi selesai (tanpa kunci di layar sebelumnya) agar pembahasan bisa dibuka setelahnya.
    const done = { kind: "examDone", sid: exam.sid, pkgId: exam.pkgId, pkgName: exam.pkgName, program: exam.program,
      sections: exam.sections.map(s => ({ subject: s.subject, qids: s.qids, orders: s.orders, answers: s.answers })) };
    await saveSession(ctx, done);
    const v = X.examResultView(r, comp, exam, { timedOut, report });
    return send(ctx.chatId, v.text, v.reply_markup);
  }
  async function showExamReview(ctx, done, filter, page) {
    const L = await learnerFor(ctx.acc);
    const items = [];
    done.sections.forEach((sec, si) => sec.qids.forEach((qid, i) => {
      const q = L.byId.get(qid), d = sec.answers[i], picked = d == null ? null : sec.orders[i][d];
      items.push({ qid, si, i, picked, outcome: !q ? "empty" : d == null ? "empty" : picked === q.answer ? "correct" : "wrong" });
    }));
    if (ctx.cq && ctx.cq.message) await editMarkup(ctx.chatId, ctx.cq.message.message_id, NO_KB);
    const v = X.examReviewView(L, done, items, { filter, page });
    for (let i = 0; i < v.messages.length; i++) await send(ctx.chatId, v.messages[i], i === v.messages.length - 1 ? v.reply_markup : undefined);
  }
  async function answerExam(ctx, exam, si, qi, d) {
    const sec = exam.sections[exam.si];
    if (si !== exam.si || !(qi >= 0 && qi < sec.qids.length)) return "Soal itu sudah lewat.";
    const nOpt = sec.orders[qi].length;
    if (!(d >= 0 && d < nOpt)) return null;
    if (sec.answers[qi] === d && exam.qi === qi) { sec.answers[qi] = null; exam.qi = qi; await showExamCard(ctx, exam); return "Jawaban dihapus"; }
    sec.answers[qi] = d;
    exam.qi = qi < sec.qids.length - 1 ? qi + 1 : qi; // otomatis lanjut ke soal berikutnya
    await showExamCard(ctx, exam);
    const t = sec.answers.filter(a => a != null).length;
    return qi >= sec.qids.length - 1
      ? (t === sec.qids.length ? `${OPT_KEYS[d]} ✓ — semua soal sesi ini terjawab` : `${OPT_KEYS[d]} ✓ — ini soal terakhir; cek 🗂 Daftar soal`)
      : `${OPT_KEYS[d]} ✓`;
  }
  async function onExamAction(ctx, [sid, act, a1, a2, a3]) {
    const sess = ctx.acc.session;
    if (sess && sess.kind === "examDone" && sess.sid === sid && act === "v") { await showExamReview(ctx, sess, a1 === "a" ? "a" : "w", Number(a2) || 0); return null; }
    if (!sess || sess.kind !== "exam" || sess.sid !== sid) {
      if (ctx.cq && ctx.cq.message) await editMarkup(ctx.chatId, ctx.cq.message.message_id, NO_KB);
      return "Tryout ini sudah berakhir.";
    }
    const exam = sess;
    if (await enforceExamTime(ctx, exam)) return "Waktu sesi habis.";
    if (act === "noop") return null;
    if (act === "r") { await showExamCard(ctx, exam, { fresh: true }); return null; } // lanjutkan dari menu
    const fromCard = ctx.cq && ctx.cq.message && ctx.cq.message.message_id === exam.msgId;
    if (!fromCard && "anpf".includes(act)) { // tombol soal di pesan lama: kirim ulang kartu aktif
      if (ctx.cq && ctx.cq.message) await editMarkup(ctx.chatId, ctx.cq.message.message_id, NO_KB);
      await showExamCard(ctx, exam, { fresh: true });
      return "Pakai kartu soal terbaru di bawah ⬇️";
    }
    const si = Number(a1), qi = Number(a2), sec = exam.sections[exam.si];
    switch (act) {
      case "a": return answerExam(ctx, exam, si, qi, Number(a3));
      case "n": case "p": {
        if (si !== exam.si) return null;
        exam.qi = Math.max(0, Math.min(sec.qids.length - 1, qi + (act === "n" ? 1 : -1)));
        await showExamCard(ctx, exam);
        return null;
      }
      case "f": {
        if (si !== exam.si || !(qi >= 0 && qi < sec.qids.length)) return null;
        sec.flags[qi] = !sec.flags[qi];
        exam.qi = qi;
        await showExamCard(ctx, exam);
        return sec.flags[qi] ? "🚩 Ditandai ragu" : "Tanda ragu dilepas";
      }
      case "g": await showExamPanel(ctx, exam, X.examGridView(exam, { page: qi || 0, clock })); return null;
      case "j": {
        if (si !== exam.si) return "Sesi itu sudah berakhir.";
        exam.qi = Math.max(0, Math.min(sec.qids.length - 1, qi || 0));
        await showExamCard(ctx, exam);
        return null;
      }
      case "s": {
        const v = X.examConfirmView(exam, { clock, fromCommand: a1 === "all" });
        if (fromCard) await showExamPanel(ctx, exam, v); else await reply(ctx, v, { fresh: true });
        return null;
      }
      case "S": {
        if (si !== exam.si) return null;
        if (exam.si >= exam.sections.length - 1) { await finishExam(ctx, exam); return "Tryout dikumpulkan"; }
        await advanceExamSection(ctx, exam);
        return "Sesi berikutnya dimulai";
      }
      case "F": await finishExam(ctx, exam); return "Tryout dikumpulkan";
      case "D": {
        if (exam.msgId) await editMarkup(ctx.chatId, exam.msgId, NO_KB);
        await saveSession(ctx, null);
        await reply(ctx, X.examDiscardedView(), { fresh: true });
        return "Tryout dibatalkan";
      }
    }
    return null;
  }
  // Jawaban diketik saat tryout: A–E / 1–5 untuk soal yang sedang tampil.
  async function onExamText(ctx, exam, t) {
    if (await enforceExamTime(ctx, exam)) return;
    const sec = exam.sections[exam.si], n = sec.orders[exam.qi].length;
    let d = OPT_KEYS.indexOf(t);
    if (d < 0 && /^[1-5]$/.test(t)) d = Number(t) - 1;
    if (d >= 0 && d < n) {
      sec.answers[exam.qi] = d;
      if (exam.qi < sec.qids.length - 1) exam.qi++;
      return showExamCard(ctx, exam, { fresh: true }); // jawaban diketik → kartu baru di bawah agar tetap terlihat
    }
    return send(ctx.chatId, `📝 Tryout sedang berjalan. Pilih jawaban dengan tombol di kartu soal, atau ketik hurufnya (A–${OPT_KEYS[n - 1] || "E"}).`,
      { inline_keyboard: [[{ text: "▶️ Tampilkan soal aktif", callback_data: `x:${exam.sid}:r` }]] });
  }
  async function examTickFor(chatId) {
    const acc = await getAccount(chatId);
    const exam = runningExam(acc);
    if (!exam) return;
    const ctx = { chatId, acc, cq: null, from: null };
    const now = Date.now();
    if (await enforceExamTime(ctx, exam, now)) return;
    const sec = exam.sections[exam.si], remain = sec.endsAt - now;
    sec.warned = sec.warned || [];
    const mark = [5, 1].find(m => remain <= m * 60000 && !sec.warned.includes(m) && sec.minutes >= m * 2);
    if (!mark) return;
    [5, 1].filter(m => m >= mark).forEach(m => { if (!sec.warned.includes(m)) sec.warned.push(m); });
    await send(chatId, X.examWarnText(exam, mark, now));
    await showExamCard(ctx, exam, { fresh: true }); // kartu (dengan sisa waktu terbaru) dipindah ke bawah peringatan
  }
  async function examTick() {
    const { rows } = await pool.query("SELECT chat_id FROM telegram_accounts WHERE session->>'kind'='exam'");
    rows.forEach(r => { const id = Number(r.chat_id); if (!chains.has(id)) enqueue(id, () => examTickFor(id)); });
  }

  /* ---------- Router ---------- */
  async function onMessage(ctx, text) {
    const m = /^\/([a-zA-Z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(text);
    const cmd = m ? m[1].toLowerCase() : null, arg = m && m[2] ? m[2].trim() : "";
    if (cmd === "start" && arg) return linkWithCode(ctx, arg);
    if (cmd === "bantuan" || cmd === "help") return reply(ctx, V.helpView());
    if (!ctx.acc) return reply(ctx, V.linkRequiredView({ textUrl: publicUrl, btnUrl }));
    switch (cmd) {
      case "start": case "menu": return showMenu(ctx);
      case "latihan": return showPracticeMenu(ctx);
      case "tryout": case "ujian": return showTryouts(ctx);
      case "review": return startPractice(ctx, "due");
      case "kilat": return startPractice(ctx, "micro");
      case "statistik": case "stats": return showStats(ctx);
      case "skor": case "rapor": return showRapor(ctx);
      case "ruangan": return showRooms(ctx);
      case "pengaturan": case "pengingat": return showSettings(ctx);
      case "akhiri": return endSession(ctx);
      case "putus": return reply(ctx, unlinkConfirmView());
      case "sandi": { // lupa sandi web → tautan reset sekali pakai (chat ini sudah terbukti milik akun)
        const { code } = await createPasswordResetCode(pool, ctx.acc.user_id);
        const link = publicUrl ? `${publicUrl}/#/reset/${code}` : "";
        return send(ctx.chatId, "🔑 <b>Reset sandi web</b>\n" +
          (link ? `Buka tautan ini (berlaku 30 menit, sekali pakai):\n${link}` :
                  `Kode reset (berlaku 30 menit): <code>${code}</code>\nDi halaman masuk pilih <b>Lupa sandi?</b> → <b>Punya kode reset</b>.`) +
          "\n\nJangan bagikan tautan/kode ini ke siapa pun.");
      }
      case null: break;
      default: return send(ctx.chatId, "Perintah tidak dikenal. Ketik /bantuan untuk daftar perintah.");
    }
    // Jawaban diketik: A–E / 1–5, lalu Y/R/T untuk keyakinan.
    const sess = ctx.acc.session, t = text.toUpperCase();
    if (sess && sess.kind === "exam") return onExamText(ctx, sess, t);
    if (sess && sess.cur && !sess.cur.revealed) {
      const conf = { Y: "sure", R: "unsure", T: "guess" }[t];
      if (conf && sess.cur.pending != null) return finalize(ctx, sess, sess.cur.pending, conf);
      let d = OPT_KEYS.indexOf(t);
      if (d < 0 && /^[1-5]$/.test(t)) d = Number(t) - 1;
      if (d >= 0 && d < sess.cur.order.length) return answer(ctx, sess, d);
      return send(ctx.chatId, sess.cur.pending != null
        ? "Nilai keyakinanmu: tekan tombol di soal, atau ketik Y (Yakin) / R (Ragu) / T (Tebak)."
        : `Pilih jawaban dengan tombol, atau ketik hurufnya (A–${OPT_KEYS[sess.cur.order.length - 1] || "E"}).`);
    }
    return showMenu(ctx);
  }
  function unlinkConfirmView() {
    return {
      text: "🔌 <b>Putuskan akun dari Telegram?</b>\nProgres tetap aman di akunmu; bot hanya berhenti mengakses &amp; mengirim pengingat. Hubungkan lagi kapan saja dari web.",
      reply_markup: { inline_keyboard: [[{ text: "Ya, putuskan", callback_data: "unlink:yes" }, { text: "Batal", callback_data: "go:set" }]] },
    };
  }
  async function onCallback(ctx, data) {
    const [kind, ...rest] = data.split(":");
    if (!ctx.acc) { await reply(ctx, V.linkRequiredView({ textUrl: publicUrl, btnUrl }), { fresh: true }); return "Akun belum terhubung"; }
    const opt = { fresh: rest[1] === "n" };
    switch (kind) {
      case "go": {
        const target = rest[0];
        if (target === "menu") await showMenu(ctx, opt);
        else if (target === "latihan") await showPracticeMenu(ctx, opt);
        else if (target === "subj") await showSubjects(ctx, opt);
        else if (target === "stat") await showStats(ctx, opt);
        else if (target === "skor") await showRapor(ctx, opt);
        else if (target === "room") await showRooms(ctx, opt);
        else if (target === "set") await showSettings(ctx, opt);
        else if (target === "help") await reply(ctx, V.helpView(), opt);
        else if (target === "tryout") await showTryouts(ctx, opt);
        return null;
      }
      case "p": {
        if (rest[0] === "subject") {
          const L = await learnerFor(ctx.acc), subject = L.subjects()[Number(rest[1])];
          if (!subject) { await showSubjects(ctx); return "Daftar mata uji berubah — pilih lagi."; }
          await startPractice(ctx, "subject", { subject });
          return null;
        }
        await startPractice(ctx, rest[0]);
        return null;
      }
      case "q": return onQuestionAction(ctx, rest);
      case "x": return onExamAction(ctx, rest);
      case "t": {
        if (rest[0] === "i") {
          const { L, pkg } = await tryoutPkgAt(ctx, rest[1]);
          if (!pkg) { await showTryouts(ctx); return "Daftar tryout berubah — pilih lagi."; }
          await reply(ctx, X.tryoutIntroView(L, pkg, Number(rest[1])));
          return null;
        }
        if (rest[0] === "go") return startExam(ctx, rest[1]);
        return null;
      }
      case "room": {
        const L = await learnerFor(ctx.acc), progs = L.availablePrograms();
        const prog = rest[0] === "-" ? "" : progs[Number(rest[0])];
        if (prog === undefined) { await showRooms(ctx); return "Daftar ruangan berubah — pilih lagi."; }
        await mutateProgress(ctx.acc.user_id, (d) => { const LL = new Learner(L.content, d, clock); LL.setProgram(prog); });
        await showMenu(ctx);
        return `Ruangan: ${prog || "Semua ruangan"}`;
      }
      case "cal": {
        const on = rest[0] === "1";
        await mutateProgress(ctx.acc.user_id, (d) => { const LL = new Learner({}, d, clock); LL.p.settings.calibrate = on; });
        if (rest[1] === "set") await showSettings(ctx); else await showPracticeMenu(ctx);
        return on ? "Mode keyakinan aktif (berlaku di sesi berikutnya)" : "Mode keyakinan nonaktif (berlaku di sesi berikutnya)";
      }
      case "rem": {
        const h = rest[0] === "off" ? null : Number(rest[0]);
        if (h != null && !V.REMIND_HOURS.includes(h)) return null;
        await pool.query("UPDATE telegram_accounts SET remind_hour=$2 WHERE chat_id=$1", [ctx.chatId, h]);
        ctx.acc.remind_hour = h;
        await showSettings(ctx);
        return h == null ? "Pengingat dimatikan" : `Pengingat pukul ${String(h).padStart(2, "0")}.00`;
      }
      case "unlink": {
        if (rest[0] === "ask") { await reply(ctx, unlinkConfirmView()); return null; }
        if (rest[0] === "yes") {
          await closeOpenQuestion(ctx);
          await pool.query("DELETE FROM telegram_accounts WHERE chat_id=$1", [ctx.chatId]);
          await reply(ctx, { text: "🔌 Akun diputus. Hubungkan lagi kapan saja dari web: <b>Akun → Hubungkan Telegram</b>.", reply_markup: NO_KB });
          return "Terputus";
        }
        return null;
      }
    }
    return null;
  }
  async function handleUpdate(u, chat) {
    const msg = u.message, cq = u.callback_query;
    if (chat.type !== "private") {
      if (cq) await api.call("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => {});
      else if (msg && /^\/start/.test(msg.text || "")) await send(chat.id, "Gunakan bot ini lewat chat pribadi ya 🙂");
      return;
    }
    const ctx = { chatId: chat.id, from: (msg || cq).from, cq: cq || null, acc: await getAccount(chat.id) };
    if (cq) {
      let toastText = null;
      try { toastText = await onCallback(ctx, cq.data || ""); }
      catch (e) { toastText = "⚠️ Terjadi kesalahan, coba lagi."; throw e; }
      finally {
        await api.call("answerCallbackQuery", { callback_query_id: cq.id, text: typeof toastText === "string" ? toastText : undefined }).catch(() => {});
      }
      return;
    }
    if (msg && typeof msg.text === "string") {
      try { await onMessage(ctx, msg.text.trim()); }
      catch (e) { await send(chat.id, "⚠️ Terjadi kesalahan, coba lagi sebentar lagi.").catch(() => {}); throw e; }
    }
  }

  /* ---------- Pengingat harian ---------- */
  async function sendReminder(chatId) {
    const acc = await getAccount(chatId);
    if (!acc) return;
    const L = await learnerFor(acc);
    if (!L.roomQuestions().length) return;
    const g = L.dailyGoal();
    if (!L.dueIds().length && g.done >= g.target) return; // tak ada yang perlu dikejar hari ini
    const v = V.reminderView(L);
    try { await send(chatId, v.text, v.reply_markup); }
    catch (e) {
      if (e.code === 403) await pool.query("UPDATE telegram_accounts SET remind_hour=NULL WHERE chat_id=$1", [chatId]); // bot diblokir
      else throw e;
    }
  }
  async function reminderTick() {
    const now = Date.now(), hour = clock.hour(now), today = clock.dayKey(now);
    // Klaim atomik: tiap akun hanya diingatkan sekali per hari pada jam pilihannya.
    const { rows } = await pool.query(
      `UPDATE telegram_accounts SET last_remind_day=$2
       WHERE remind_hour=$1 AND (last_remind_day IS NULL OR last_remind_day<>$2) RETURNING chat_id`, [hour, today]);
    rows.forEach(r => { const id = Number(r.chat_id); enqueue(id, () => sendReminder(id)); });
  }

  /* ---------- Start ---------- */
  await api.call("setMyCommands", { commands: [
    { command: "menu", description: "Ringkasan & menu utama" },
    { command: "review", description: "Review soal jatuh tempo hari ini" },
    { command: "kilat", description: "Sesi kilat 7 soal prioritas" },
    { command: "latihan", description: "Pilih mode latihan" },
    { command: "tryout", description: "Tryout berwaktu seperti ujian sungguhan" },
    { command: "skor", description: "Rapor skor & perkiraan skor tes sungguhan" },
    { command: "statistik", description: "Penguasaan, jadwal review, kalibrasi" },
    { command: "ruangan", description: "Ganti ruangan (program)" },
    { command: "pengaturan", description: "Mode keyakinan & jam pengingat" },
    { command: "akhiri", description: "Akhiri sesi latihan berjalan" },
    { command: "sandi", description: "Lupa sandi web: minta tautan reset" },
    { command: "bantuan", description: "Cara pakai bot" },
  ] }).catch(e => log.warn("⚠️  setMyCommands:", e.message));

  const stopPolling = startPolling(api, (u) => {
    const cq = u.callback_query;
    const chat = u.message ? u.message.chat : cq && cq.message ? cq.message.chat : null;
    if (!chat) { if (cq) api.call("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => {}); return; }
    enqueue(chat.id, () => handleUpdate(u, chat));
  }, { log });
  const tick = () => reminderTick().catch(e => log.warn("⚠️  Pengingat:", e.message));
  const timer = setInterval(tick, 60 * 1000);
  timer.unref();
  setTimeout(tick, 5000).unref();
  const xtick = () => examTick().catch(e => log.warn("⚠️  Waktu tryout:", e.message));
  const examTimer = setInterval(xtick, EXAM_TICK_MS);
  examTimer.unref();

  bot = {
    me, send,
    stop() { stopPolling(); clearInterval(timer); clearInterval(examTimer); bot = null; },
    _test: { reminderTick, examTick, idle: () => Promise.all([...chains.values()]) }, // untuk pengujian
  };
  return bot;
}

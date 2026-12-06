// Logika belajar untuk bot Telegram — port murni (tanpa DOM / global `store`) dari public/app.js.
// PENTING: fungsi di sini sengaja sejalan dengan fungsi bernama sama di public/app.js
// (scheduleSrs, migrateSrs, recordQStat, srsPriority, dueQuestionIds, weakQuestionIds,
// leechQuestionIds, hcMissQuestionIds, interleaveBySubject, computeStreak, subjectMastery,
// subjectTimeRef, errorKind, speedHint, startPractice). Bila salah satunya diubah di web,
// ubah juga di sini — progres disimpan di baris user_data yang sama, jadi jadwal review
// harus dihitung dengan cara yang identik di kedua sisi.
// Aturan ujian murni (skor, acak opsi aman, buang "Jawaban: X") dipakai bersama lewat public/rules.js.
import "../public/rules.js";
export const TSRules = globalThis.TSRules;

export const OPT_KEYS = ["A", "B", "C", "D", "E"];
export const PROGRAMS = ["TPA Bappenas", "TOEFL Bappenas", "SIMAK UI", "SIMAK UI Pascasarjana", "TOEFL", "SBMPTN", "UKMPPD (Dokter)", "Latihan IQ"];
export const PROGRAM_OTHER = "Lainnya";
export const ROOM_ICONS = {
  "TPA Bappenas": "⚖️", "TOEFL Bappenas": "🗣️",
  "SIMAK UI": "🏛️", "SIMAK UI Pascasarjana": "🎓", "TOEFL": "🌐", "SBMPTN": "📚",
  "UKMPPD (Dokter)": "🩺", "Latihan IQ": "🧠", [PROGRAM_OTHER]: "📦",
};
export const DIFFICULTY = { 1: { label: "Mudah", icon: "🟢" }, 2: { label: "Sedang", icon: "🟡" }, 3: { label: "Sulit", icon: "🔴" } };
export const CONF_META = { sure: { label: "Yakin", icon: "💪" }, unsure: { label: "Ragu", icon: "🤔" }, guess: { label: "Tebak", icon: "🎲" } };
export const SRS_DAY = 86400000;
export const DEFAULT_SECTION_MIN = 30; // sama dengan DEFAULT_SECTION_MIN di app.js
// Sama dengan ACHIEVEMENTS di app.js (id & syarat dicek di recordExam, setara processCompletion).
export const ACHIEVEMENTS = [
  { id: "first_try",       icon: "🎯", name: "Langkah Pertama" },
  { id: "full_house",      icon: "✅", name: "Tuntas" },
  { id: "flawless",        icon: "✨", name: "Tanpa Cela" },
  { id: "perfect_subject", icon: "💯", name: "Spesialis" },
  { id: "high_scorer",     icon: "🏆", name: "Juara" },
  { id: "sharp_shooter",   icon: "🎓", name: "Nyaris Sempurna" },
  { id: "new_record",      icon: "📈", name: "Rekor Baru" },
  { id: "persistent",      icon: "🔥", name: "Gigih" },
  { id: "marathon",        icon: "🏃", name: "Maraton" },
];
// Urutan sesi: pkg.sectionOrder (opsional) bila ada, selain itu urutan kemunculan soal. Setara di app.js.
export function sortSections(order, pref) {
  if (!Array.isArray(pref) || !pref.length) return order;
  const rank = (s) => { const i = pref.indexOf(s); return i < 0 ? pref.length : i; };
  const pos = new Map(order.map((s, i) => [s, i]));
  return order.sort((a, b) => rank(a) - rank(b) || pos.get(a) - pos.get(b));
}
export function programOf(p) { return (p && p.program) ? p.program : PROGRAM_OTHER; }

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- Waktu di zona pengguna ----------
   Web memakai jam lokal browser (dayKey, endOfToday). Server bisa berada di zona lain,
   jadi bot menghitung "hari ini" pada zona BOT_TZ (default Asia/Jakarta) lewat Intl —
   tetap jalan di image Alpine tanpa tzdata karena ICU sudah dibundel di Node. */
export function makeClock(tz = "Asia/Jakarta") {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric",
  });
  const offset = (ts) => {
    const p = {};
    dtf.formatToParts(new Date(ts)).forEach(x => { p[x.type] = x.value; });
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
    return asUtc - Math.floor(ts / 1000) * 1000;
  };
  const local = (ts) => new Date(ts + offset(ts));
  return {
    tz,
    // Format kunci hari SAMA dengan app.js: `${tahun}-${bulan 0-11}-${tanggal}`.
    dayKey(ts) { const d = local(ts); return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`; },
    endOfToday(ts = Date.now()) {
      // Jam dinding 23:59:59.999 hari ini → instan; offset dihitung ulang di titik akhir hari
      // agar tetap tepat pada hari pergantian DST (bila BOT_TZ memakai DST).
      const wall = Math.floor((ts + offset(ts)) / SRS_DAY) * SRS_DAY + SRS_DAY - 1;
      return wall - offset(wall - offset(ts));
    },
    hour(ts = Date.now()) { return local(ts).getUTCHours(); },
    hm(ts = Date.now()) { const d = local(ts); return `${String(d.getUTCHours()).padStart(2, "0")}.${String(d.getUTCMinutes()).padStart(2, "0")}`; },
    weekday(ts = Date.now()) { return local(ts).getUTCDay(); }, // 0 = Minggu
  };
}

/* ---------- Normalisasi data (setara normalizeStore di app.js) ---------- */
export function normalizeContent(data) {
  const c = data && typeof data === "object" ? data : {};
  c.packages = Array.isArray(c.packages) ? c.packages : [];
  c.questions = Array.isArray(c.questions) ? c.questions : [];
  c.questions.forEach(q => {
    if (!Array.isArray(q.options)) q.options = [];
    if (q.subtopic == null) q.subtopic = "";
    if (q.difficulty !== 1 && q.difficulty !== 2 && q.difficulty !== 3) q.difficulty = null;
    if (typeof q.answer === "string") {
      const k = OPT_KEYS.indexOf(q.answer.trim().toUpperCase());
      q.answer = k >= 0 ? k : parseInt(q.answer, 10);
    }
    if (!Number.isInteger(q.answer)) q.answer = 0;
  });
  return c;
}

export function normalizeProgress(data) {
  const p = data && typeof data === "object" ? data : {};
  for (const k of ["records", "achievements", "qstats", "bookmarks", "daily", "dailyMs", "qnotes", "reports"])
    if (!p[k] || typeof p[k] !== "object") p[k] = {};
  if (!Array.isArray(p.practiceLog)) p.practiceLog = [];
  p.settings = p.settings && typeof p.settings === "object" ? p.settings : {};
  const s = p.settings;
  if (s.calibrate == null) s.calibrate = true;
  if (s.dailyGoal == null) s.dailyGoal = 20;
  if (s.dailyGoalType == null) s.dailyGoalType = "count";
  if (s.dailyGoalMin == null) s.dailyGoalMin = 15;
  if (s.activeProgram == null) s.activeProgram = "";
  if (!p.calib || typeof p.calib !== "object") p.calib = {};
  for (const k of ["sure", "unsure", "guess"]) if (!p.calib[k]) p.calib[k] = { n: 0, correct: 0 };
  if (!p.calibByRoom || typeof p.calibByRoom !== "object") p.calibByRoom = {}; // kalibrasi per ruangan (sama dgn web)
  Object.values(p.qstats).forEach(st => { if (st && typeof st === "object") migrateSrs(st); });
  return p;
}

/* ---------- Spaced repetition (identik dengan app.js) ---------- */
export function scheduleSrs(st, outcome, now = Date.now()) {
  st.ease = st.ease || 2.5;
  st.reps = st.reps || 0;
  st.interval = st.interval || 0;
  if (outcome === "correct") {
    st.reps += 1;
    if (st.reps === 1) st.interval = 1;
    else if (st.reps === 2) st.interval = 3;
    else st.interval = Math.max(1, Math.round(st.interval * st.ease));
    st.ease = Math.min(2.8, st.ease + 0.1);
    st.due = now + st.interval * SRS_DAY;
  } else {
    st.reps = 0;
    st.interval = 0;
    st.ease = Math.max(1.3, st.ease - (outcome === "wrong" ? 0.2 : 0.15));
    st.due = now;
  }
}
export function migrateSrs(st, now = Date.now()) {
  if (st.due != null) return;
  st.ease = 2.5; st.reps = 0; st.interval = 0;
  if (st.lastResult === "correct" && st.correct > st.wrong) {
    st.reps = Math.min(4, st.correct - st.wrong);
    st.interval = st.reps >= 2 ? 3 : 1;
    st.due = (st.lastSeen || now) + st.interval * SRS_DAY;
  } else {
    st.due = now;
  }
}

/* ---------- Learner: satu pengguna pada satu ruangan ----------
   content  = { packages, questions } (konten pusat)
   progress = isi user_data.data (dimutasi langsung oleh recordAnswer, dll.) */
export class Learner {
  constructor(content, progress, clock) {
    this.content = normalizeContent(content);
    this.p = normalizeProgress(progress);
    this.clock = clock;
    this.byId = new Map(this.content.questions.map(q => [q.id, q]));
    this._room = null;
  }
  get program() { return this.p.settings.activeProgram || ""; }
  setProgram(prog) { this.p.settings.activeProgram = prog || ""; this._room = null; }
  availablePrograms() {
    const have = new Set(this.content.packages.map(programOf));
    const list = PROGRAMS.filter(p => have.has(p));
    if (have.has(PROGRAM_OTHER)) list.push(PROGRAM_OTHER);
    return list;
  }
  // Soal di ruangan aktif ("" = semua ruangan), setara roomQuestions() di web.
  roomQuestions() {
    if (this._room) return this._room;
    const ap = this.program;
    const ids = new Set(this.content.packages.filter(p => !ap || programOf(p) === ap).map(p => p.id));
    this._room = this.content.questions.filter(q => ids.has(q.packageId));
    return this._room;
  }
  st(id) { return this.p.qstats[id]; }
  isDue(id) { const st = this.st(id); return !!(st && st.due != null && st.due <= this.clock.endOfToday()); }

  srsPriority(qId) {
    const st = this.st(qId);
    if (!st || !st.seen) return 100;
    let p = 0;
    if (st.lastResult === "wrong") p += 50;
    else if (st.lastResult === "empty") p += 30;
    p += Math.max(0, st.wrong - st.correct) * 12;
    const days = (Date.now() - st.lastSeen) / 86400000;
    p += Math.min(25, days * 3);
    if (st.correct >= 2 && st.lastResult === "correct" && st.wrong === 0) p -= 30;
    if (st.hcFlag) p += 35;
    if (st.due != null) {
      const overdue = (Date.now() - st.due) / SRS_DAY;
      p += overdue >= 0 ? Math.min(40, 20 + overdue * 4) : Math.max(-40, overdue * 4);
    }
    return p;
  }
  byPriority(ids) { return ids.sort((a, b) => this.srsPriority(b) - this.srsPriority(a)); }

  dueIds() { return this.byPriority(this.roomQuestions().filter(q => this.isDue(q.id)).map(q => q.id)); }
  newIds() { return this.roomQuestions().filter(q => !(this.st(q.id) && this.st(q.id).seen)).map(q => q.id); }
  weakIds() {
    return this.roomQuestions().filter(q => {
      const st = this.st(q.id);
      if (!st || !st.seen) return false;
      return st.lastResult === "wrong" || st.lastResult === "empty" || st.wrong > st.correct;
    }).map(q => q.id);
  }
  hcMissIds() { return this.byPriority(this.roomQuestions().filter(q => { const st = this.st(q.id); return st && st.hcFlag; }).map(q => q.id)); }
  isLeech(qId) {
    const st = this.st(qId);
    if (!st || st.seen < 3) return false;
    const fails = (st.wrong || 0) + (st.empty || 0);
    return fails >= 3 && fails > (st.correct || 0) && st.lastResult !== "correct";
  }
  leechIds() { return this.byPriority(this.roomQuestions().filter(q => this.isLeech(q.id)).map(q => q.id)); }
  bookmarkIds() {
    const room = new Set(this.roomQuestions().map(q => q.id));
    return Object.keys(this.p.bookmarks).filter(id => room.has(id));
  }
  subjects() { return [...new Set(this.roomQuestions().map(q => q.subject || "Lainnya"))]; }

  // Pilih & urutkan soal untuk satu sesi latihan — setara bagian awal startPractice() di web.
  pick(mode, opts = {}) {
    let ids;
    if (mode === "wrong") ids = this.weakIds();
    else if (mode === "bookmark") ids = this.bookmarkIds();
    else if (mode === "due") ids = this.dueIds();
    else if (mode === "new") ids = this.newIds();
    else if (mode === "leech") ids = this.leechIds();
    else if (mode === "hcmiss") ids = this.hcMissIds();
    else if (mode === "micro") {
      const set = new Set([...this.dueIds(), ...this.leechIds(), ...this.weakIds()]);
      if (set.size < 7) for (const id of this.newIds()) { set.add(id); if (set.size >= 7) break; }
      ids = [...set];
    } else if (mode === "subject") ids = this.roomQuestions().filter(q => (q.subject || "Lainnya") === opts.subject).map(q => q.id);
    else if (mode === "weakness") { const subs = new Set(this.weakestSubjects(3)); ids = this.roomQuestions().filter(q => subs.has(q.subject || "Lainnya")).map(q => q.id); }
    else ids = this.roomQuestions().map(q => q.id); // "mix" — campur cerdas

    let qs = ids.map(id => this.byId.get(id)).filter(Boolean);
    if (mode === "subject" || mode === "new") qs = shuffle(qs);
    else qs = interleaveBySubject(qs.slice().sort((a, b) => this.srsPriority(b.id) - this.srsPriority(a.id)));
    return qs.slice(0, mode === "micro" ? 7 : 25).map(q => q.id);
  }

  /* ----- Mencatat jawaban (setara recordQStat + recordCalibration) ----- */
  recordAnswer(qId, outcome, timeMs, pickedOrig, conf) {
    const now = Date.now();
    const st = this.p.qstats[qId] || { seen: 0, correct: 0, wrong: 0, empty: 0, lastResult: null, lastSeen: 0, timeMs: 0 };
    st.seen++;
    st[outcome] = (st[outcome] || 0) + 1;
    st.lastResult = outcome;
    st.lastSeen = now;
    st.timeMs += timeMs || 0;
    if (outcome === "wrong" && conf === "sure") { st.hcFlag = true; st.hcMiss = (st.hcMiss || 0) + 1; }
    else if (outcome === "correct") { st.hcFlag = false; }
    if (pickedOrig != null && pickedOrig >= 0) {
      if (!Array.isArray(st.picks)) st.picks = [];
      st.picks[pickedOrig] = (st.picks[pickedOrig] || 0) + 1;
    }
    scheduleSrs(st, outcome, now);
    this.p.qstats[qId] = st;
    const dk = this.clock.dayKey(now);
    this.p.daily[dk] = (this.p.daily[dk] || 0) + 1;
    this.p.dailyMs[dk] = (this.p.dailyMs[dk] || 0) + (timeMs || 0);
  }
  recordCalibration(conf, ok) {
    const c = this.p.calib[conf];
    if (!c) return;
    c.n++; if (ok) c.correct++;
    const prog = this.program;
    if (prog) { // per ruangan, sejalan dengan recordCalibration di web
      const rc = this.p.calibByRoom[prog] = this.p.calibByRoom[prog] || { sure: { n: 0, correct: 0 }, unsure: { n: 0, correct: 0 }, guess: { n: 0, correct: 0 } };
      rc[conf].n++; if (ok) rc[conf].correct++;
    }
  }
  // Kalibrasi ruangan aktif (tanpa ruangan → gabungan), setara roomCalib() di web.
  roomCalib() {
    const prog = this.program;
    if (!prog) return this.p.calib;
    return this.p.calibByRoom[prog] || { sure: { n: 0, correct: 0 }, unsure: { n: 0, correct: 0 }, guess: { n: 0, correct: 0 } };
  }
  pkgOf(q) { return this.content.packages.find(p => p.id === q.packageId) || null; }
  pkgById(id) { return this.content.packages.find(p => p.id === id) || null; }

  /* ----- Tryout berwaktu (setara buildSections/beginExam/finishExam/processCompletion di web) ----- */
  // Paket di ruangan aktif yang punya soal, urut sesuai urutan di konten.
  examPackages() {
    const ap = this.program, n = {};
    this.content.questions.forEach(q => { n[q.packageId] = (n[q.packageId] || 0) + 1; });
    return this.content.packages.filter(p => (!ap || programOf(p) === ap) && n[p.id]).map(p => ({ pkg: p, count: n[p.id] }));
  }
  questionsOf(pkgId) { return this.content.questions.filter(q => q.packageId === pkgId); }
  scoringFor(pkg) { return TSRules.normScoring((pkg && pkg.scoring) || TSRules.roomExam(programOf(pkg)).scoring); }
  examSections(pkg) {
    const qs = this.questionsOf(pkg.id);
    if (pkg.mode === "sections") {
      const order = [], map = {};
      qs.forEach(q => { const s = q.subject || "Lainnya"; if (!map[s]) { map[s] = []; order.push(s); } map[s].push(q); });
      sortSections(order, pkg.sectionOrder);
      const mins = pkg.sectionMinutes || {};
      return order.map(s => ({ subject: s, minutes: Number(mins[s]) || DEFAULT_SECTION_MIN, qs: map[s] }));
    }
    return [{ subject: null, minutes: Number(pkg.durationMin) || DEFAULT_SECTION_MIN, qs }];
  }
  // Sesi tryout yang bisa disimpan sebagai JSON (kolom telegram_accounts.session).
  buildExam(pkg, now = Date.now()) {
    const sections = this.examSections(pkg).map(sec => {
      const list = pkg.shuffleQuestions ? shuffle(sec.qs) : sec.qs;
      return {
        subject: sec.subject, minutes: sec.minutes,
        qids: list.map(q => q.id), orders: list.map(q => this.optionOrder(q)),
        answers: list.map(() => null), flags: list.map(() => false), timeMs: list.map(() => 0),
        endsAt: null, warned: [],
      };
    });
    if (!sections.length) return null;
    sections[0].endsAt = now + sections[0].minutes * 60000;
    return {
      kind: "exam", pkgId: pkg.id, pkgName: pkg.name || "Tryout", program: programOf(pkg), mode: pkg.mode === "sections" ? "sections" : "single",
      scoring: this.scoringFor(pkg), sections, si: 0, qi: 0, startedAt: now, view: null,
    };
  }
  // Hitung hasil tanpa menulis apa pun (setara bagian awal finishExam di web).
  examResult(exam) {
    let correct = 0, wrong = 0, empty = 0, totalTimeMs = 0;
    const bySubject = {}, items = [];
    exam.sections.forEach(sec => sec.qids.forEach((qid, i) => {
      const q = this.byId.get(qid);
      if (!q) return; // soal dihapus admin selama ujian
      const subj = q.subject || sec.subject || "Lainnya";
      const b = bySubject[subj] = bySubject[subj] || { correct: 0, wrong: 0, empty: 0, total: 0, timeMs: 0 };
      b.total++;
      const t = sec.timeMs[i] || 0;
      b.timeMs += t; totalTimeMs += t;
      const d = sec.answers[i], picked = d == null ? null : sec.orders[i][d];
      let outcome;
      if (d == null) { empty++; b.empty++; outcome = "empty"; }
      else if (picked === q.answer) { correct++; b.correct++; outcome = "correct"; }
      else { wrong++; b.wrong++; outcome = "wrong"; }
      items.push({ qid, si: exam.sections.indexOf(sec), i, picked, outcome, t });
    }));
    const scoring = TSRules.normScoring(exam.scoring);
    const total = correct + wrong + empty;
    const scale = TSRules.roomExam(exam.program).scale || null;
    return {
      pkgId: exam.pkgId, pkgName: exam.pkgName, program: exam.program, correct, wrong, empty, total,
      score: TSRules.scoreOf(correct, wrong, empty, scoring), maxScore: TSRules.maxScoreOf(total, scoring),
      bySubject, totalTimeMs, scoring, scale, scaled: scale ? TSRules.toScale(scale, bySubject) : null, items,
    };
  }
  // Tulis hasil ke progres: statistik per soal + rekor paket + pencapaian (setara processCompletion).
  recordExam(r, now = Date.now()) {
    r.items.forEach(it => this.recordAnswer(it.qid, it.outcome, it.t, it.picked, null));
    const pct = r.maxScore > 0 ? Math.round((r.score / r.maxScore) * 100) : 0;
    const rec = this.p.records[r.pkgId] || { best: null, attempts: 0, history: [] };
    if (!Array.isArray(rec.history)) rec.history = [];
    const prevBest = rec.best || null;
    rec.attempts = (rec.attempts || 0) + 1;
    let isNewRecord = false;
    if (prevBest == null || r.score > prevBest.score) {
      rec.best = { score: r.score, pct, maxScore: r.maxScore, date: now };
      if (prevBest != null) isNewRecord = true;
    }
    rec.lastScore = r.score;
    const subjSnap = {};
    Object.entries(r.bySubject).forEach(([s, d]) => { subjSnap[s] = { correct: d.correct, wrong: d.wrong, empty: d.empty, total: d.total }; });
    rec.history.push({ date: now, score: r.score, pct, correct: r.correct, wrong: r.wrong, empty: r.empty, maxScore: r.maxScore,
      durationMs: r.totalTimeMs || 0, bySubject: subjSnap, program: r.program || "", scoring: r.scoring || null,
      scaled: r.scaled && r.scaled.total != null ? r.scaled.total : null });
    if (rec.history.length > 20) rec.history = rec.history.slice(-20);
    this.p.records[r.pkgId] = rec;
    const totalAttempts = Object.values(this.p.records).reduce((a, x) => a + ((x && x.attempts) || 0), 0);
    const checks = {
      first_try: true,
      full_house: r.empty === 0,
      flawless: r.wrong === 0 && r.correct > 0,
      perfect_subject: Object.values(r.bySubject).some(d => d.total > 0 && d.correct === d.total),
      high_scorer: pct >= 80,
      sharp_shooter: pct >= 95,
      new_record: isNewRecord,
      persistent: totalAttempts >= 5,
      marathon: totalAttempts >= 10,
    };
    const newly = ACHIEVEMENTS.filter(a => checks[a.id] && !this.p.achievements[a.id]);
    newly.forEach(a => { this.p.achievements[a.id] = now; });
    return { isNewRecord, prevBest, best: rec.best, attempts: rec.attempts, pct, newly };
  }
  // Bacaan berkelompok (pkg.passages + q.passageId), setara passageOf() di web.
  passageOf(q) {
    if (!q || !q.passageId) return null;
    const pkg = this.pkgOf(q);
    return pkg && Array.isArray(pkg.passages) ? pkg.passages.find(p => p.id === q.passageId) || null : null;
  }
  // Audio Listening (q.audio atau pkg.passages[].audio), setara audioOf() di web.
  audioOf(q) {
    if (!q) return null;
    if (q.audio && q.audio.src) return { key: "q:" + q.id, ...q.audio };
    const p = this.passageOf(q);
    if (p && p.audio && p.audio.src) return { key: "p:" + (q.packageId || "") + ":" + p.id, ...p.audio };
    return null;
  }
  // Urutan opsi tampil: diacak kecuali paket/soal melarang atau opsinya berurutan (sama dgn web).
  optionOrder(q) {
    const imgs = Array.isArray(q.optionImages) ? q.optionImages : [];
    const order = q.options.map((o, i) => i).filter(i => String(q.options[i] == null ? "" : q.options[i]).trim() !== "" || String(imgs[i] || "").trim() !== "");
    return TSRules.shouldShuffle(q, this.pkgOf(q)) ? shuffle(order) : order;
  }
  logPracticeSession() { // dipakai streak (finishPractice di web)
    this.p.practiceLog.push(Date.now());
    if (this.p.practiceLog.length > 500) this.p.practiceLog = this.p.practiceLog.slice(-500);
  }
  isBookmarked(qId) { return !!this.p.bookmarks[qId]; }
  toggleBookmark(qId) {
    if (this.p.bookmarks[qId]) delete this.p.bookmarks[qId];
    else this.p.bookmarks[qId] = Date.now();
    return !!this.p.bookmarks[qId];
  }

  /* ----- Statistik ----- */
  streak() { // computeStreak di web: satu hari bolong dimaafkan
    const days = new Set();
    Object.values(this.p.records).forEach(r => ((r && r.history) || []).forEach(h => days.add(this.clock.dayKey(h.date))));
    this.p.practiceLog.forEach(ts => days.add(this.clock.dayKey(ts)));
    if (!days.size) return 0;
    // Langkah per hari dari ~tengah hari lokal, supaya mundur 24 jam selalu jatuh di hari kalender sebelumnya.
    let streak = 0, graceUsed = false, cur = this.clock.endOfToday() - SRS_DAY / 2;
    if (!days.has(this.clock.dayKey(cur))) cur -= SRS_DAY;
    while (true) {
      if (days.has(this.clock.dayKey(cur))) { streak++; cur -= SRS_DAY; }
      else if (!graceUsed && streak > 0) {
        graceUsed = true; cur -= SRS_DAY;
        if (!days.has(this.clock.dayKey(cur))) break;
      } else break;
    }
    return streak;
  }
  dailyGoal() {
    const s = this.p.settings, dk = this.clock.dayKey(Date.now());
    if (s.dailyGoalType === "minutes")
      return { type: "minutes", target: Math.max(1, s.dailyGoalMin || 15), done: Math.round((this.p.dailyMs[dk] || 0) / 60000) };
    return { type: "count", target: Math.max(1, s.dailyGoal || 20), done: this.p.daily[dk] || 0 };
  }
  /* Rapor skor: perkiraan skor ujian sungguhan per ruangan (logika di TSRules.scoreEstimate, sama dengan web). */
  scoreReport(prog = this.program) {
    const exam = TSRules.roomExam(prog);
    const pkgIds = new Set(this.content.packages.filter(p => programOf(p) === prog).map(p => p.id));
    const history = [];
    Object.entries(this.p.records || {}).forEach(([pkgId, rec]) => {
      const pkg = this.content.packages.find(p => p.id === pkgId);
      (rec.history || []).forEach(h => { if ((h.program || (pkg ? programOf(pkg) : "")) === prog) history.push(h); });
    });
    const practice = {};
    this.content.questions.forEach(q => {
      if (!pkgIds.has(q.packageId)) return;
      const st = this.p.qstats[q.id]; if (!st) return;
      const k = q.subject || "Lainnya", a = practice[k] || (practice[k] = { correct: 0, answered: 0 });
      a.correct += st.correct || 0; a.answered += (st.correct || 0) + (st.wrong || 0);
    });
    const rooms = this.p.settings.rooms || {}, target = rooms[prog] && rooms[prog].targetScore;
    // aturan nilai ruangan (sama dengan roomScoring() di web; kosong → bawaan +4/−1)
    return { program: prog, ...TSRules.scoreEstimate({ exam, scoring: exam.scoring, history, practice, target }) };
  }
  // Ruangan yang punya data (tryout atau latihan) — untuk rapor lintas ruangan.
  reportPrograms() {
    return this.availablePrograms().map(p => this.scoreReport(p)).filter(r => r.estimate || r.attempts);
  }
  subjectMastery() {
    const subjOf = new Map(this.roomQuestions().map(q => [q.id, q.subject || "Lainnya"]));
    const qBySubj = {};
    this.roomQuestions().forEach(q => { const s = q.subject || "Lainnya"; qBySubj[s] = (qBySubj[s] || 0) + 1; });
    const agg = {};
    Object.entries(this.p.qstats).forEach(([qId, st]) => {
      const s = subjOf.get(qId); if (!s) return;
      const a = agg[s] || (agg[s] = { subject: s, attempts: 0, correct: 0, wrong: 0, empty: 0, timeMs: 0, answered: 0 });
      a.attempts += st.seen; a.correct += st.correct; a.wrong += st.wrong; a.empty += st.empty;
      a.timeMs += st.timeMs; a.answered += st.correct + st.wrong;
    });
    return Object.values(agg).map(a => ({
      ...a, qCount: qBySubj[a.subject] || 0,
      accuracy: a.answered > 0 ? Math.round((a.correct / a.answered) * 100) : null,
      avgMs: a.attempts > 0 ? a.timeMs / a.attempts : 0,
    }));
  }
  weakestSubjects(limit = 3) {
    return this.subjectMastery().filter(m => m.attempts > 0 && m.accuracy != null)
      .sort((a, b) => a.accuracy - b.accuracy).slice(0, limit).map(m => m.subject);
  }
  srsForecast(days = 7) {
    const out = [], today = this.clock.endOfToday();
    for (let i = 0; i < days; i++) {
      const upper = today + i * SRS_DAY, lower = i === 0 ? -Infinity : today + (i - 1) * SRS_DAY;
      let n = 0;
      this.roomQuestions().forEach(q => { const st = this.st(q.id); if (st && st.due != null && st.due > lower && st.due <= upper) n++; });
      out.push(n);
    }
    return out;
  }
  coverage() { // bankCoverage di web: dicoba & dikuasai (reps ≥ 2 & terakhir benar)
    const qs = this.roomQuestions();
    let seen = 0, mastered = 0, correct = 0, answered = 0;
    qs.forEach(q => {
      const st = this.st(q.id); if (!st || !st.seen) return;
      seen++;
      if ((st.reps || 0) >= 2 && st.lastResult === "correct") mastered++;
      correct += st.correct; answered += st.correct + st.wrong;
    });
    return { total: qs.length, seen, mastered, answered, accuracy: answered ? Math.round((correct / answered) * 100) : null };
  }

  /* ----- Umpan balik per soal (errorKind, speedHint, recurringTrap) ----- */
  subjectTimeRef(subject) {
    const times = [];
    this.roomQuestions().forEach(q => {
      if ((q.subject || "Lainnya") !== subject) return;
      const st = this.st(q.id);
      if (st && st.seen) times.push(st.timeMs / st.seen);
    });
    if (times.length < 3) return 0;
    times.sort((a, b) => a - b);
    return times[Math.floor(times.length / 2)];
  }
  errorKind(q, timeMs) {
    const med = this.subjectTimeRef(q.subject || "Lainnya");
    if (!med || !timeMs) return null;
    if (timeMs <= med * 0.7)
      return { icon: "⚡", label: "Cepat tapi salah — kemungkinan ceroboh", tip: "Baca soal & semua pilihan sampai tuntas sebelum mengunci jawaban." };
    return { icon: "🐢", label: "Lambat & salah — konsepnya belum kuat", tip: "Buka materi mata uji ini, lalu ulangi soal serupa." };
  }
  speedRatio(q, timeMs) {
    const med = this.subjectTimeRef(q.subject || "Lainnya");
    if (!med || !timeMs) return null;
    return { med, ratio: timeMs / med };
  }
  recurringTrap(q) {
    const st = this.st(q.id);
    if (!st || !Array.isArray(st.picks)) return null;
    let idx = -1, n = 0;
    st.picks.forEach((c, k) => { if (k !== q.answer && (c || 0) > n) { n = c || 0; idx = k; } });
    return idx < 0 || n < 2 ? null : { idx, n };
  }
}

// Selang-seling antar mata uji (round-robin), urutan di dalam tiap mata uji tetap.
export function interleaveBySubject(qs) {
  const groups = new Map();
  qs.forEach(q => { const s = q.subject || "Lainnya"; if (!groups.has(s)) groups.set(s, []); groups.get(s).push(q); });
  if (groups.size <= 1) return qs;
  const buckets = [...groups.values()];
  const out = [];
  for (let any = true; any;) {
    any = false;
    for (const b of buckets) if (b.length) { out.push(b.shift()); any = true; }
  }
  return out;
}

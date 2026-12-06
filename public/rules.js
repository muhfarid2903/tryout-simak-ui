/* =========================================================================
   Aturan ujian murni (tanpa DOM, tanpa `store`) — satu sumber untuk:
   - web (dimuat sebagai <script> sebelum app.js → global `TSRules`),
   - bot Telegram (`import "../public/rules.js"` lalu `globalThis.TSRules`),
   - tes (`node --test`).
   Jangan pakai `export`/`import` di file ini: browser memuatnya sebagai skrip biasa.
   ========================================================================= */
(function () {
  "use strict";

  const OPT_KEYS = ["A", "B", "C", "D", "E"];
  // Aturan penilaian bawaan (SIMAK UI): benar +4, salah −1, kosong 0.
  const DEFAULT_SCORING = { correct: 4, wrong: -1, empty: 0 };

  /* ---------- Penilaian & skala ---------- */
  function normScoring(sc) {
    if (!sc || typeof sc !== "object" || !(Number(sc.correct) > 0)) return DEFAULT_SCORING;
    return { correct: Number(sc.correct), wrong: Number(sc.wrong) || 0, empty: Number(sc.empty) || 0 };
  }
  function scoreOf(correct, wrong, empty, scoring) {
    const sc = normScoring(scoring);
    return correct * sc.correct + wrong * sc.wrong + empty * sc.empty;
  }
  function maxScoreOf(total, scoring) { return total * normScoring(scoring).correct; }
  function hasPenalty(scoring) { const sc = normScoring(scoring); return sc.wrong < 0 || sc.empty < 0; }
  // Persen skor (0–100) bila akurasi p (0–1) dan SEMUA soal dijawab, menurut aturan penilaian.
  // SIMAK (+4/−1): (5p − 1)/4. Tanpa minus (+1/0): p.
  function pctFromAccuracy(p, scoring) {
    const sc = normScoring(scoring);
    const v = (sc.correct * p + sc.wrong * (1 - p)) / sc.correct;
    return Math.max(0, Math.min(100, v * 100));
  }
  // Interval Wilson untuk proporsi k/n (z = 1,2816 → 80%).
  function wilson(k, n, z) {
    z = z == null ? 1.2816 : z;
    if (!n) return { p: 0, lo: 0, hi: 1 };
    const p = k / n, z2 = z * z, den = 1 + z2 / n;
    const center = (p + z2 / (2 * n)) / den;
    const half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / den;
    return { p, lo: Math.max(0, center - half), hi: Math.min(1, center + half) };
  }
  // Skala per bagian: TOEFL ITP ("toefl-itp") & TPA OTO ("sections") → {sections:{nama:[lo,hi]}}, total = Σ × 10/3.
  function isSectioned(scale) { return !!scale && (scale.type === "toefl-itp" || scale.type === "sections"); }
  // Rentang skala: linear {min,max}; berbagian → Σ rentang bagian × 10/3.
  function scaleRange(scale) {
    if (!scale) return [0, 100];
    if (isSectioned(scale)) {
      let lo = 0, hi = 0;
      Object.values(scale.sections || {}).forEach(r => { lo += r[0]; hi += r[1]; });
      return [Math.round(lo * 10 / 3), Math.round(hi * 10 / 3)];
    }
    return [Number(scale.min) || 0, Number(scale.max) || 100];
  }
  function pctToScale(scale, pct) {
    const [a, b] = scaleRange(scale);
    return Math.round(a + (b - a) * Math.max(0, Math.min(100, pct)) / 100);
  }
  function scaleToPct(scale, value) {
    const [a, b] = scaleRange(scale);
    if (b <= a) return 0;
    return Math.max(0, Math.min(100, ((value - a) / (b - a)) * 100));
  }
  // Skor skala dari hasil per mata uji. bySubject: { nama: { correct, total } }.
  // Estimasi kasar: konversi resmi tidak dipublikasikan / berbeda per form ujian.
  function toScale(scale, bySubject) {
    if (!scale || !bySubject) return null;
    if (isSectioned(scale)) {
      const secs = scale.sections || {}, names = Object.keys(secs), parts = {};
      let sum = 0, have = 0;
      names.forEach(name => {
        const d = bySubject[name];
        if (!d || !d.total) return;
        const [lo, hi] = secs[name];
        const v = lo + (hi - lo) * (d.correct || 0) / d.total;
        parts[name] = Math.round(v); sum += v; have++;
      });
      if (!have) return null;
      const complete = have === names.length;
      return { total: complete ? Math.round(sum * 10 / 3) : null, parts, complete, missing: names.filter(n => parts[n] == null) };
    }
    let c = 0, t = 0;
    Object.values(bySubject).forEach(d => { c += d.correct || 0; t += d.total || 0; });
    if (!t) return null;
    return { total: Math.round((Number(scale.min) || 0) + ((Number(scale.max) || 100) - (Number(scale.min) || 0)) * c / t), parts: {}, complete: true, missing: [] };
  }

  /* ---------- Acak opsi yang aman ---------- */
  // Opsi yang urutannya bermakna (merujuk opsi lain / perbandingan kuantitatif) tak boleh diacak.
  const FIXED_OPT_RE = /^(semua\b|tidak ada\b|tidak dapat ditentukan|tak dapat ditentukan|hubungan\b.*tidak dapat|all of the above|none of the above|\(?[a-e]\)?\s*(,|dan|&|and)\s*\(?[a-e]\)?\b|[pq]\s*[<>=≤≥]|kuantitas\s+[pq]\b)/i;
  function hasFixedOrderOptions(q) {
    if (!q) return false;
    const text = String(q.text || "");
    if (/\([A-E]\)/.test(text) || /\{\{[A-E]\|/.test(text)) return true; // soal merujuk huruf (Written Expression)
    return (q.options || []).some(o => FIXED_OPT_RE.test(String(o == null ? "" : o).replace(/\$/g, "").trim()));
  }
  function shouldShuffle(q, pkg) {
    if (pkg && pkg.shuffleOptions === false) return false;
    if (q && q.noShuffle) return false;
    return !hasFixedOrderOptions(q);
  }

  /* ---------- Rujukan huruf di pembahasan ---------- */
  // "… Jawaban: C." tidak lagi benar setelah opsi diacak → buang; UI menampilkan kunci terhitung.
  const ANSWER_REF_RE = /\s*\bJawaban(?:nya)?(?:\s+yang\s+(?:benar|tepat))?(?:\s+adalah)?\s*:?\s*\(?[A-E]\)?\.?(?=\s|$)/g;
  function stripAnswerLetter(text) { return String(text == null ? "" : text).replace(ANSWER_REF_RE, "").trim(); }

  /* ---------- Validator soal (impor & simpan admin) ---------- */
  // Nilai numerik sederhana dari teks opsi: bilangan, pecahan a/b, \frac{a}{b}, a√b, a\sqrt{b}.
  function numericValue(raw) {
    let s = String(raw == null ? "" : raw).replace(/\$/g, "").replace(/\s+/g, "").replace(/,/g, ".");
    if (!s) return null;
    s = s.replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
      .replace(/\\sqrt\{([^{}]+)\}/g, "√($1)")
      .replace(/\\times|×/g, "*").replace(/\\cdot|·/g, "*");
    if (!/^[0-9.+\-*/()√]+$/.test(s) || !/\d/.test(s)) return null;
    // Parser kecil (tanpa eval): + − × ÷, kurung, √ prefiks, perkalian implisit (3√12, 2(3)).
    let i = 0;
    const peek = () => s[i];
    function primary() {
      const ch = peek();
      if (ch === "(") { i++; const v = expr(); if (peek() !== ")") throw 0; i++; return v; }
      if (ch === "√") { i++; const v = factor(); if (v < 0) throw 0; return Math.sqrt(v); }
      const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
      if (!m) throw 0;
      i += m[0].length; return parseFloat(m[0]);
    }
    function factor() {
      if (peek() === "-") { i++; return -factor(); }
      if (peek() === "+") { i++; return factor(); }
      let v = primary();
      while (peek() === "(" || peek() === "√") v *= primary(); // perkalian implisit
      return v;
    }
    function term() {
      let v = factor();
      while (peek() === "*" || peek() === "/") { const op = s[i++]; const r = factor(); v = op === "*" ? v * r : v / r; }
      return v;
    }
    function expr() {
      let v = term();
      while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = term(); v = op === "+" ? v + r : v - r; }
      return v;
    }
    try {
      const v = expr();
      return i === s.length && isFinite(v) ? v : null;
    } catch (e) { return null; }
  }
  function normOptText(o) { return String(o == null ? "" : o).replace(/\$/g, "").replace(/\s+/g, " ").trim().toLowerCase(); }
  // Kembalikan daftar masalah (string) untuk satu soal. room = { options, subjects }.
  function validateQuestion(q, room) {
    const issues = [];
    const opts = (q.options || []).map(o => String(o == null ? "" : o)).filter(o => o.trim() !== "");
    const want = room && room.options;
    if (opts.length < 2) issues.push("kurang dari 2 opsi");
    if (want && opts.length > want) issues.push(`jumlah opsi ${opts.length}, maksimal ${want} di ruangan ini`);
    const ans = Number(q.answer);
    if (!Number.isInteger(ans) || ans < 0 || ans >= (q.options || []).length || !String((q.options || [])[ans] || "").trim())
      issues.push("kunci jawaban di luar rentang opsi");
    const seen = new Map();
    opts.forEach((o, i) => {
      const k = normOptText(o);
      if (seen.has(k)) issues.push(`opsi ${OPT_KEYS[seen.get(k)]} dan ${OPT_KEYS[i]} kembar`);
      else seen.set(k, i);
    });
    const nums = opts.map(numericValue);
    for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++)
      if (nums[i] != null && nums[j] != null && Math.abs(nums[i] - nums[j]) < 1e-9 && normOptText(opts[i]) !== normOptText(opts[j]))
        issues.push(`opsi ${OPT_KEYS[i]} dan ${OPT_KEYS[j]} bernilai sama (${+nums[i].toFixed(6)})`);
    if (/\bJawaban(?:nya)?\s*:\s*\(?[A-E]\)?\.?(?=\s|$)/.test(String(q.pembahasan || "")))
      issues.push("pembahasan menyebut huruf kunci (\"Jawaban: X\") — huruf berubah saat opsi diacak");
    if (q.audio != null && (typeof q.audio !== "object" || !String(q.audio.src || "").trim()))
      issues.push("audio tanpa src (isi { src, durationSec, transcript })");
    if (room && Array.isArray(room.subjects) && room.subjects.length && q.subject && !room.subjects.includes(q.subject))
      issues.push(`mata uji "${q.subject}" tidak ada di ruangan ini`);
    return issues;
  }

  /* ---------- Tempo ---------- */
  // Menit untuk tampilan: 42.5 → "42,5" (SNBT punya subtes 42,5 menit), 40 → "40".
  function fmtMin(m) { const v = Math.round((Number(m) || 0) * 10) / 10; return String(v).replace(".", ","); }
  // Target detik per soal dari blueprint ruangan: { subject, n, minutes }.
  function paceTargetSec(blueprint, subject) {
    const b = (blueprint || []).find(x => x.subject === subject);
    return b && b.n > 0 ? (b.minutes * 60) / b.n : null;
  }

  /* ---------- Format ujian per ruangan ----------
     Satu sumber untuk web (ROOMS di app.js) & bot Telegram (tryout berwaktu):
     scoring = aturan nilai, scale = skala laporan, blueprint = format ujian asli, options = jumlah opsi.
     Ruangan yang tidak tercantum memakai DEFAULT_SCORING (SIMAK: +4/−1/0) tanpa skala. */
  const ROOM_EXAM = {
    "TPA Bappenas": {
      options: 5,
      scoring: { correct: 1, wrong: 0, empty: 0 },
      // TPA OTO Bappenas: tiap subtes berskala 20–80, total = (V + K + P) ÷ 3 × 10 → 200–800.
      scale: { type: "sections", sections: {
        "Kemampuan Verbal": [20, 80],
        "Kemampuan Kuantitatif": [20, 80],
        "Kemampuan Penalaran": [20, 80],
      } },
      // Komposisi TPA OTO: 250 soal, 180 menit (Verbal 90/40, Numerik 100/90, Penalaran 60/50).
      blueprint: [
        { subject: "Kemampuan Verbal", n: 90, minutes: 40 },
        { subject: "Kemampuan Kuantitatif", n: 100, minutes: 90 },
        { subject: "Kemampuan Penalaran", n: 60, minutes: 50 },
      ],
    },
    "TOEFL Bappenas": {
      options: 4,
      scoring: { correct: 1, wrong: 0, empty: 0 },
      scale: { type: "toefl-itp", sections: {
        "Listening Comprehension": [31, 68],
        "Structure & Written Expression": [31, 68],
        "Reading Comprehension": [31, 67],
      } },
      blueprint: [
        { subject: "Listening Comprehension", n: 50, minutes: 35 },
        { subject: "Structure & Written Expression", n: 40, minutes: 25 },
        { subject: "Reading Comprehension", n: 50, minutes: 55 },
      ],
    },
    // UTBK-SNBT (ruangan "SBMPTN"): penilaian IRT tanpa nilai minus — di sini dihitung benar = 1, salah/kosong = 0.
    // Komposisi SNBT 2024: 160 soal, 195 menit. Tanpa skala: konversi IRT resmi tidak bisa ditiru dari jumlah benar.
    "SBMPTN": {
      options: 5,
      scoring: { correct: 1, wrong: 0, empty: 0 },
      blueprint: [
        { subject: "Penalaran Umum", n: 30, minutes: 30 },
        { subject: "Pengetahuan dan Pemahaman Umum", n: 20, minutes: 15 },
        { subject: "Pemahaman Bacaan dan Menulis", n: 20, minutes: 25 },
        { subject: "Pengetahuan Kuantitatif", n: 20, minutes: 20 },
        { subject: "Literasi dalam Bahasa Indonesia", n: 30, minutes: 42.5 },
        { subject: "Literasi dalam Bahasa Inggris", n: 20, minutes: 20 },
        { subject: "Penalaran Matematika", n: 20, minutes: 42.5 },
      ],
    },
  };
  function roomExam(prog) { return ROOM_EXAM[prog] || {}; }

  /* ---------- Perkiraan skor ujian sungguhan (dipakai web & bot) ----------
     Masukan: { exam: roomExam(prog) (scale/blueprint/scoring), scoring, history: riwayat tryout ruangan
     [{date, pct, scaled, bySubject:{mapel:{correct,wrong,empty,total}}}], practice: {mapel:{correct,answered}},
     target: skor target (skala ruangan, atau persen bila tanpa skala) }.
     • Ruangan berskala (TPA 200–800, TOEFL ITP 310–677): diperkirakan PER BAGIAN — akurasi tiap bagian dari
       tryout terbaru (bobot 1,5^i, terbaru paling berat), ditambah latihan bila data tryout bagian itu sedikit.
       TOEFL: total hanya "lengkap" bila ketiga bagian pernah diukur; bagian yang belum ada diisi rata-rata
       bagian lain dan ditandai `assumed` (jujur, bukan ditebak diam-diam).
     • Ruangan tanpa skala (mis. SIMAK +4/−1): persen dari riwayat tryout (+ koreksi tren), jatuh ke latihan.
     Rentang = interval Wilson 80% ditambah ±3 poin persen untuk selisih tingkat kesulitan tryout vs tes asli.
     Semua estimasi internal — konversi resmi tidak dipublikasikan. */
  const MOCK_MARGIN = 0.03;
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function scoreEstimate(opts) {
    opts = opts || {};
    const exam = opts.exam || {}, scale = exam.scale || null, blueprint = exam.blueprint || [];
    const scoring = normScoring(opts.scoring || exam.scoring);
    const hist = (opts.history || []).filter(h => h && h.bySubject).slice().sort((a, b) => a.date - b.date);
    const practice = opts.practice || {};
    const subjects = [];
    const add = (s) => { if (s && !subjects.includes(s)) subjects.push(s); };
    blueprint.forEach(b => add(b.subject));
    if (isSectioned(scale)) Object.keys(scale.sections || {}).forEach(add);
    hist.forEach(h => Object.keys(h.bySubject).forEach(add));
    Object.keys(practice).forEach(s => { if (!blueprint.length || subjects.includes(s)) add(s); });

    const recent = hist.slice(-6);
    const sections = subjects.map(subject => {
      let wc = 0, wt = 0, nT = 0;
      recent.forEach((h, i) => {
        const d = h.bySubject[subject]; if (!d || !d.total) return;
        const w = Math.pow(1.5, i); wc += w * (d.correct || 0); wt += w * d.total; nT += d.total;
      });
      const pr = practice[subject] || { correct: 0, answered: 0 };
      let p = nT ? wc / wt : null, n = nT, source = nT ? "tryout" : null;
      if (pr.answered >= 5 && nT < 20) { // tryout bagian ini sedikit → tambah latihan (bobot ½)
        const pp = pr.correct / pr.answered, wP = 0.5 * pr.answered;
        p = nT ? (p * nT + pp * wP) / (nT + wP) : pp; n = nT + wP; source = nT ? "gabungan" : "latihan";
      }
      if (p == null) return { subject, acc: null, n: 0, source: null };
      const w = wilson(p * n, n);
      return { subject, p, acc: Math.round(p * 100), lo: clamp01(w.lo - MOCK_MARGIN), hi: clamp01(w.hi + MOCK_MARGIN),
               n: Math.round(n), tryoutQ: nT, practiceQ: pr.answered || 0, source };
    });
    const have = sections.filter(x => x.p != null);
    const attempts = hist.length;
    const last = hist.length ? hist[hist.length - 1] : null;
    const valueOf = (h) => (scale ? (h.scaled != null ? h.scaled : null) : h.pct);
    const out = { scaleType: scale ? scale.type : null, sectioned: isSectioned(scale), range: scale ? scaleRange(scale) : [0, 100], unit: scale ? "" : "%",
                  attempts, sections, last: last ? { date: last.date, pct: last.pct, value: valueOf(last), parts: scale ? (toScale(scale, last.bySubject) || {}).parts || {} : {} } : null,
                  trend: hist.slice(-5).map(h => (scale ? (h.scaled != null ? h.scaled : null) : h.pct)), estimate: null };
    if (!have.length) return out;

    const N = have.reduce((a, x) => a + x.n, 0);
    let est;
    if (isSectioned(scale)) {
      const secs = scale.sections || {}, names = Object.keys(secs), meanP = have.reduce((a, x) => a + x.p, 0) / have.length;
      const meanLo = have.reduce((a, x) => a + x.lo, 0) / have.length, meanHi = have.reduce((a, x) => a + x.hi, 0) / have.length;
      let v = 0, lo = 0, hi = 0; const parts = {}, missing = [];
      names.forEach(nm => {
        const [a, b] = secs[nm], x = sections.find(s => s.subject === nm && s.p != null);
        if (x) { parts[nm] = Math.round(a + (b - a) * x.p); x.value = parts[nm]; x.valueLo = Math.round(a + (b - a) * x.lo); x.valueHi = Math.round(a + (b - a) * x.hi); }
        else missing.push(nm);
        v += a + (b - a) * (x ? x.p : meanP); lo += a + (b - a) * (x ? x.lo : meanLo); hi += a + (b - a) * (x ? x.hi : meanHi);
      });
      est = { value: Math.round(v * 10 / 3), lo: Math.round(lo * 10 / 3), hi: Math.round(hi * 10 / 3), parts, missing, complete: !missing.length };
    } else if (scale) { // linear (skala kustom): bobot bagian = jumlah soal di blueprint
      const wOf = (s) => { const b = blueprint.find(x => x.subject === s.subject); return b ? b.n : s.n; };
      const W = have.reduce((a, x) => a + wOf(x), 0);
      const avg = (k) => have.reduce((a, x) => a + wOf(x) * pctFromAccuracy(x[k], scoring), 0) / W;
      const missing = blueprint.map(b => b.subject).filter(s => !have.some(x => x.subject === s));
      est = { value: pctToScale(scale, avg("p")), lo: pctToScale(scale, avg("lo")), hi: pctToScale(scale, avg("hi")), parts: {}, missing, complete: !missing.length };
    } else { // tanpa skala: persen dari riwayat tryout (algoritme lama web), jatuh ke latihan
      const fromEx = (() => {
        if (!hist.length) return null;
        const r = hist.slice(-6); let ws = 0, vs = 0;
        r.forEach((h, i) => { const w = Math.pow(1.5, i); ws += w; vs += w * h.pct; });
        let pred = vs / ws;
        if (hist.length >= 4) {
          const last3 = hist.slice(-3).reduce((a, h) => a + h.pct, 0) / 3, prev = hist.slice(Math.max(0, hist.length - 6), hist.length - 3);
          if (prev.length) { const pAvg = prev.reduce((a, h) => a + h.pct, 0) / prev.length; pred += Math.max(-5, Math.min(5, (last3 - pAvg) * 0.5)); }
        }
        pred = Math.max(0, Math.min(100, Math.round(pred)));
        const mean = r.reduce((a, h) => a + h.pct, 0) / r.length, sd = Math.sqrt(r.reduce((a, h) => a + (h.pct - mean) ** 2, 0) / r.length);
        const margin = Math.round(Math.max(4, sd) + (r.length < 3 ? 6 : r.length < 5 ? 3 : 0));
        return { value: pred, lo: Math.max(0, pred - margin), hi: Math.min(100, pred + margin) };
      })();
      const fromPr = (() => {
        let c = 0, a = 0; Object.values(practice).forEach(x => { c += x.correct || 0; a += x.answered || 0; });
        if (a < 20) return null;
        const w = wilson(c, a);
        return { value: Math.round(pctFromAccuracy(c / a, scoring)), lo: Math.round(pctFromAccuracy(w.lo, scoring)), hi: Math.round(pctFromAccuracy(w.hi, scoring)), n: a };
      })();
      if (hist.length >= 2 || (fromEx && !fromPr)) est = fromEx;
      else if (fromEx && fromPr) { const v = Math.round((fromEx.value + fromPr.value) / 2), m = Math.max(fromEx.hi - fromEx.value, fromPr.hi - fromPr.value); est = { value: v, lo: Math.max(0, v - m), hi: Math.min(100, v + m) }; }
      else est = fromPr;
      if (!est) return out;
      est = Object.assign({ parts: {}, missing: [], complete: true }, est);
    }
    const exams = hist.length;
    est.source = exams >= 2 ? "tryout" : exams === 1 ? "gabungan" : "latihan";
    est.confidence = !exams ? "rendah" : (N >= 150 && exams >= 2) ? "tinggi" : N >= 60 ? "sedang" : "rendah";
    est.pct = scale ? Math.round(scaleToPct(scale, est.value)) : est.value;
    out.estimate = est;
    if (opts.target != null && opts.target !== "") out.target = { value: Number(opts.target), gap: Number(opts.target) - est.value };
    // Fokus hanya bila satu bagian jelas tertinggal (≥5 poin persen di bawah rata-rata bagian lain).
    const cand = have.filter(x => x.n >= 5).sort((a, b) => a.p - b.p), weak = cand[0];
    const others = cand.slice(1), avgOthers = others.length ? others.reduce((a, x) => a + x.p, 0) / others.length : null;
    out.weakest = weak && avgOthers != null && avgOthers - weak.p >= 0.05 ? weak.subject : null;
    return out;
  }

  const TSRules = {
    ROOM_EXAM, roomExam,
    OPT_KEYS, DEFAULT_SCORING, normScoring, scoreOf, maxScoreOf, hasPenalty, pctFromAccuracy, wilson,
    scaleRange, pctToScale, scaleToPct, toScale, isSectioned,
    hasFixedOrderOptions, shouldShuffle, stripAnswerLetter,
    numericValue, validateQuestion, paceTargetSec, fmtMin, scoreEstimate,
  };
  globalThis.TSRules = TSRules;
})();

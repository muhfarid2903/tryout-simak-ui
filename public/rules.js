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
  // Rentang skala: linear {min,max}; toefl-itp {sections:{nama:[lo,hi]}} → total = Σ × 10/3.
  function scaleRange(scale) {
    if (!scale) return [0, 100];
    if (scale.type === "toefl-itp") {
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
    if (scale.type === "toefl-itp") {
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
      scale: { type: "linear", min: 200, max: 800 },
      blueprint: [
        { subject: "Kemampuan Verbal", n: 90, minutes: 60 },
        { subject: "Kemampuan Kuantitatif", n: 90, minutes: 60 },
        { subject: "Kemampuan Penalaran", n: 70, minutes: 60 },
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
  };
  function roomExam(prog) { return ROOM_EXAM[prog] || {}; }

  const TSRules = {
    ROOM_EXAM, roomExam,
    OPT_KEYS, DEFAULT_SCORING, normScoring, scoreOf, maxScoreOf, hasPenalty, pctFromAccuracy, wilson,
    scaleRange, pctToScale, scaleToPct, toScale,
    hasFixedOrderOptions, shouldShuffle, stripAnswerLetter,
    numericValue, validateQuestion, paceTargetSec,
  };
  globalThis.TSRules = TSRules;
})();

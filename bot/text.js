// Teks untuk Telegram: rumus $...$ → Unicode polos, escape HTML, & pemecah pesan panjang.
// Telegram tak bisa merender HTML/CSS rumus seperti web (lihat mathToHtml di public/app.js),
// jadi rumus diubah ke bentuk satu baris yang tetap terbaca: \frac{a}{b} → a/b, x^2 → x², √(x+1).

// Simbol LaTeX → karakter (sejajar MATH_SYM di public/app.js, versi teks polos).
const MATH_SYM = {
  times: "×", div: "÷", cdot: "·", pm: "±", mp: "∓", ast: "∗", star: "⋆",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", propto: "∝",
  lt: "<", gt: ">", ll: "≪", gg: "≫",
  pi: "π", theta: "θ", alpha: "α", beta: "β", gamma: "γ", Gamma: "Γ", delta: "δ", Delta: "Δ",
  epsilon: "ε", lambda: "λ", Lambda: "Λ", mu: "μ", nu: "ν", rho: "ρ", sigma: "σ", Sigma: "Σ",
  tau: "τ", phi: "φ", Phi: "Φ", omega: "ω", Omega: "Ω", varphi: "φ", varepsilon: "ε",
  infty: "∞", partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫",
  rightarrow: "→", Rightarrow: "⇒", to: "→", leftarrow: "←", Leftarrow: "⇐", leftrightarrow: "↔", mapsto: "↦",
  in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
  cup: "∪", cap: "∩", emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬",
  land: "∧", lor: "∨", angle: "∠", deg: "°", circ: "∘", perp: "⊥", parallel: "∥",
  ldots: "…", cdots: "⋯", dots: "…", quad: "  ", qquad: "    ",
};
const SUP = {
  0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹",
  "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
  a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ",
  n: "ⁿ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ",
};
const SUB = {
  0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉",
  "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎",
  a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ",
  r: "ᵣ", s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ",
};

// Baca grup {...} berimbang mulai dari posisi '{' di i (sama dengan readBraceGroup di app.js).
function readBraceGroup(s, i) {
  if (s[i] !== "{") return { content: s[i] || "", end: i }; // tanpa kurung: ambil satu karakter
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}") { depth--; if (depth === 0) return { content: s.slice(i + 1, j), end: j }; }
  }
  return { content: s.slice(i + 1), end: s.length - 1 };
}
// Bungkus dengan kurung bila bukan satu token sederhana (agar a+b/c tak ambigu).
function group(x) {
  if (/^[\p{L}\p{N}.,]+$/u.test(x)) return x;
  if (/^\(.*\)$/.test(x) && !/\).*\(/.test(x)) return x;
  return `(${x})`;
}
function mapScript(x, table, mark) {
  const chars = [...x];
  if (chars.length && chars.every(c => table[c])) return chars.map(c => table[c]).join("");
  return mark + (chars.length === 1 ? x : `(${x})`);
}

export function mathToText(s) {
  let out = "", i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      const m = /^\\([a-zA-Z]+)\*?/.exec(s.slice(i));
      if (m) {
        const cmd = m[1];
        let k = i + m[0].length;
        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          while (s[k] === " ") k++;
          const g1 = readBraceGroup(s, k); let k2 = g1.end + 1; while (s[k2] === " ") k2++;
          const g2 = readBraceGroup(s, k2);
          out += `${group(mathToText(g1.content))}/${group(mathToText(g2.content))}`;
          i = g2.end + 1; continue;
        }
        if (cmd === "sqrt") {
          let idx = "";
          if (s[k] === "[") { const e = s.indexOf("]", k); if (e > 0) { idx = mathToText(s.slice(k + 1, e)); k = e + 1; } }
          while (s[k] === " ") k++;
          const g = readBraceGroup(s, k);
          out += (idx ? mapScript(idx, SUP, "") : "") + "√" + group(mathToText(g.content));
          i = g.end + 1; continue;
        }
        if (cmd === "left" || cmd === "right") { i = k; continue; }
        if (cmd === "text" || cmd === "mathrm" || cmd === "mathbf" || cmd === "textbf") {
          while (s[k] === " ") k++;
          if (s[k] === "{") { const g = readBraceGroup(s, k); out += g.content; i = g.end + 1; continue; }
        }
        if (Object.prototype.hasOwnProperty.call(MATH_SYM, cmd)) { out += MATH_SYM[cmd]; i = k; continue; }
        out += cmd; i = k; continue; // perintah tak dikenal: tampilkan namanya (seperti web)
      }
      const nx = s[i + 1];
      if (nx === "," || nx === ";" || nx === ":" || nx === " ") { out += " "; i += 2; continue; }
      if (nx === "!") { i += 2; continue; }
      if (nx && "{}%$&#_".includes(nx)) { out += nx; i += 2; continue; }
      out += "\\"; i++; continue;
    }
    if (ch === "^" || ch === "_") {
      let k = i + 1, content;
      if (s[k] === "{") { const g = readBraceGroup(s, k); content = mathToText(g.content); i = g.end + 1; }
      else if (s[k] === "\\") {
        const m = /^\\([a-zA-Z]+)/.exec(s.slice(k));
        if (m) { content = mathToText(s.slice(k, k + m[0].length)); i = k + m[0].length; }
        else { content = s[k] || ""; i = k + 1; }
      } else { content = s[k] || ""; i = k + 1; }
      out += mapScript(content, ch === "^" ? SUP : SUB, ch);
      continue;
    }
    if (ch === "{" || ch === "}") { i++; continue; }
    out += ch; i++;
  }
  return out;
}

// Teks pengguna → teks polos: segmen $...$ diubah jadi rumus Unicode (pola sama dgn renderMath di web).
// Written Expression {{A|teks}}: teks polos → "teks₍A₎"; HTML (rich) → <u>teks</u> (A).
const WE_RE = /\{\{([A-E])\|([^{}]+?)\}\}/g;
function mathOnly(raw) { return String(raw == null ? "" : raw).replace(/\$([^$]+)\$/g, (_, m) => mathToText(m)); }
export function plain(raw) {
  return mathOnly(raw).replace(WE_RE, (_, k, t) => `[${t}](${k})`);
}
// Escape untuk parse_mode HTML Telegram.
export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}
// Teks pengguna siap tampil di pesan HTML Telegram (rumus + escape).
export function rich(raw) { return esc(mathOnly(raw)).replace(WE_RE, (_, k, t) => `<u>${t}</u> (${k})`); }

// Pecah teks POLOS (belum di-escape) menjadi potongan ≤ max karakter, memotong di batas
// paragraf → baris → spasi. Batas Telegram 4096 dihitung dari teks yang tampil.
export function splitPlain(text, max = 3500) {
  const out = [];
  let rest = String(text || "");
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

// Panjang teks yang tampil dari string HTML Telegram (tag dibuang, entity dihitung 1).
export function visibleLength(html) {
  return String(html).replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot);/g, "_").length;
}

// Kemas blok-blok HTML (masing-masing utuh, tag tidak terpotong) ke beberapa pesan ≤ max.
// Blok yang sendirian melebihi max dipotong teks polosnya agar tetap aman.
export function packBlocks(blocks, max = 3800) {
  const msgs = [];
  let cur = "", curLen = 0;
  for (let b of blocks.filter(Boolean)) {
    let len = visibleLength(b);
    if (len > max) { b = esc(b.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").slice(0, max - 1)) + "…"; len = max; }
    if (cur && curLen + 2 + len > max) { msgs.push(cur); cur = ""; curLen = 0; }
    cur += (cur ? "\n\n" : "") + b; curLen += (curLen ? 2 : 0) + len;
  }
  if (cur) msgs.push(cur);
  return msgs;
}

export function fmtDur(ms) { // sama dengan fmtDur di app.js
  ms = Math.max(0, Math.round(ms));
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} dtk`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m}m ${r}d` : `${m} mnt`;
}

// Bank soal bawaan → konten pusat (tabel `content`), dijalankan sekali saat server start.
// Tiap file banks/*.json berformat impor biasa ({ packages, questions }). Paket yang belum pernah
// ditanam digabung ke konten (soal diberi id stabil `<idPaket>-q001`, …), lalu dicatat di tabel
// content_seeds — jadi paket yang sengaja dihapus admin TIDAK muncul lagi pada deploy berikutnya.
// Konten yang sudah ada tidak pernah diubah. Matikan dengan SEED_BANKS=false.
// Soal yang gagal validator (kunci di luar rentang, opsi kembar, jumlah opsi salah) tidak ditanam.
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import "../public/rules.js";

const TSRules = globalThis.TSRules;
const OPT_KEYS = ["A", "B", "C", "D", "E"];
export const BANKS_DIR = path.dirname(fileURLToPath(import.meta.url));

// Setara prepareImported() di app.js, plus id soal yang stabil.
export function prepareBank(data, { now = Date.now() } = {}) {
  if (!data || !Array.isArray(data.packages) || !Array.isArray(data.questions)) throw new Error("format bank tidak valid");
  const counters = {}, issues = [], questions = [];
  const pkgIds = new Set(data.packages.map(p => p.id));
  data.questions.forEach((raw, i) => {
    const q = { ...raw };
    if (!pkgIds.has(q.packageId)) { issues.push(`soal #${i + 1}: packageId "${q.packageId}" tidak ada`); return; }
    if (typeof q.answer === "string") { const k = OPT_KEYS.indexOf(q.answer.trim().toUpperCase()); q.answer = k >= 0 ? k : parseInt(q.answer, 10); }
    if (!Number.isInteger(q.answer)) q.answer = -1;
    if (!Array.isArray(q.options)) q.options = [];
    q.image = q.image || "";
    q.subject = q.subject || "";
    q.subtopic = q.subtopic || "";
    if (q.difficulty !== 1 && q.difficulty !== 2 && q.difficulty !== 3) q.difficulty = null;
    q.pembahasan = q.pembahasan || "";
    if (!Array.isArray(q.optExplain)) q.optExplain = [];
    if (!Array.isArray(q.steps)) q.steps = [];
    if (q.noShuffle != null) q.noShuffle = !!q.noShuffle;
    const pkg = data.packages.find(p => p.id === q.packageId);
    const room = TSRules.roomExam(pkg.program);
    const bp = room.blueprint ? room.blueprint.map(b => b.subject) : null;
    const hard = TSRules.validateQuestion(q, { options: room.options, subjects: bp });
    if (hard.length) { issues.push(`soal #${i + 1} (${String(q.text).slice(0, 40)}…): ${hard.join("; ")}`); return; }
    counters[q.packageId] = (counters[q.packageId] || 0) + 1;
    q.id = `${q.packageId}-q${String(counters[q.packageId]).padStart(3, "0")}`;
    questions.push(q);
  });
  const packages = data.packages.map(p => ({ sectionMinutes: {}, ...p, createdAt: p.createdAt || now }));
  return { packages, questions, issues };
}

export function loadBanks(dir = BANKS_DIR) {
  return readdirSync(dir).filter(f => f.endsWith(".json")).sort()
    .map(f => ({ file: f, ...prepareBank(JSON.parse(readFileSync(path.join(dir, f), "utf8"))) }));
}

// Revisi penanaman. Paket yang tercatat dengan revisi lebih rendah dan TIDAK ada di konten pusat ditanam
// ulang sekali. Naikkan hanya untuk memulihkan paket yang hilang tanpa sengaja — paket yang memang dihapus
// admin juga akan kembali. Rev 2: memulihkan paket yang tertimpa tab admin lama (sebelum ada cek konflik).
export const SEED_REV = 2;

// Gabungkan paket bank yang belum pernah ditanam. Mengembalikan daftar paket yang ditambahkan.
export async function seedBanks(pool, { dir = BANKS_DIR, log = console } = {}) {
  const banks = loadBanks(dir);
  banks.forEach(b => b.issues.forEach(m => log.warn(`⚠️  Bank ${b.file}: ${m} — dilewati`)));
  const client = await pool.connect();
  const added = [], updated = [];
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO content (id, data, updated_at) VALUES (1, $1, 0) ON CONFLICT DO NOTHING", [{ packages: [], questions: [] }]);
    const { rows } = await client.query("SELECT data FROM content WHERE id=1 FOR UPDATE");
    const data = (rows[0] && rows[0].data) || {};
    data.packages = Array.isArray(data.packages) ? data.packages : [];
    data.questions = Array.isArray(data.questions) ? data.questions : [];
    const seeded = new Map((await client.query("SELECT package_id, rev FROM content_seeds")).rows.map(r => [r.package_id, Number(r.rev) || 1]));
    const have = new Set(data.packages.map(p => p.id)), haveQ = new Set(data.questions.map(q => q.id));
    const mark = [];
    // Pembaruan isi: paket bank yang sudah ada di konten dengan bankRev lebih rendah diganti versi file
    // (id soal tetap → statistik user aman). Edit admin pada paket bank itu ikut tertimpa — sengaja,
    // hanya terjadi saat bankRev di file dinaikkan.
    for (const b of banks) for (const pkg of b.packages) {
      const cur = data.packages.find(p => p.id === pkg.id);
      if (!cur || (Number(cur.bankRev) || 1) >= (Number(pkg.bankRev) || 1)) continue;
      const qs = b.questions.filter(q => q.packageId === pkg.id);
      data.packages[data.packages.indexOf(cur)] = { ...pkg, createdAt: cur.createdAt || pkg.createdAt };
      data.questions = data.questions.filter(q => q.packageId !== pkg.id).concat(qs);
      updated.push({ id: pkg.id, name: pkg.name, rev: pkg.bankRev, questions: qs.length });
    }
    for (const b of banks) for (const pkg of b.packages) {
      if (seeded.has(pkg.id) && seeded.get(pkg.id) >= SEED_REV) continue;
      mark.push(pkg.id);
      if (have.has(pkg.id)) continue; // sudah ada (mis. diimpor manual) → cukup dicatat
      const qs = b.questions.filter(q => q.packageId === pkg.id && !haveQ.has(q.id));
      data.packages.push(pkg);
      data.questions.push(...qs);
      added.push({ id: pkg.id, name: pkg.name, program: pkg.program, questions: qs.length });
    }
    if (added.length || updated.length) await client.query("UPDATE content SET data=$1::jsonb, updated_at=$2 WHERE id=1", [JSON.stringify(data), Date.now()]);
    for (const id of mark) await client.query(
      `INSERT INTO content_seeds (package_id, seeded_at, rev) VALUES ($1,$2,$3)
       ON CONFLICT (package_id) DO UPDATE SET rev=EXCLUDED.rev, seeded_at=EXCLUDED.seeded_at`, [id, Date.now(), SEED_REV]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally { client.release(); }
  added.forEach(a => log.log(`🌱 Bank soal ditanam: ${a.name} (${a.program}, ${a.questions} soal)`));
  updated.forEach(u => log.log(`🔄 Bank soal diperbarui: ${u.name} (rev ${u.rev}, ${u.questions} soal)`));
  return added;
}

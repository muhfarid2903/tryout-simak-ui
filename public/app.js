/* =========================================================================
   Tryout Superr — aplikasi web (vanilla JS, akun & sinkron via API)
   Mendukung: mode waktu global / per mata uji (sesi terkunci),
              acak urutan soal & acak pilihan jawaban.
   ========================================================================= */

const STORAGE_KEY = "tryout_simak_ui_ppds_2026_v1";
const EXAM_KEY = "tryout_simak_ui_ppds_2026_exam_v1"; // progress tryout berjalan (agar tahan reload)
const OPT_KEYS = ["A", "B", "C", "D", "E"];
const SCORE = { correct: 4, wrong: -1, empty: 0 };
const PRESET_SUBJECTS = ["Kemampuan Verbal", "Kemampuan Kuantitatif", "Kemampuan Penalaran", "Bahasa Inggris"];
// Program tryout yang didukung (kategori di atas paket). Urutan = urutan tampil di filter.
const PROGRAMS = ["TPA Bappenas", "TOEFL Bappenas", "SIMAK UI", "SIMAK UI Pascasarjana", "TOEFL", "SBMPTN", "UKMPPD (Dokter)", "Latihan IQ"];
const PROGRAM_OTHER = "Lainnya"; // label untuk paket tanpa program (data lama / impor)
function programOf(p) { return (p && p.program) ? p.program : PROGRAM_OTHER; }

// Konfigurasi tiap "ruangan" (program) — ikon, deskripsi, & fitur yang ditonjolkan.
// features.diagnostic: tampilkan Tes Diagnostik (cocok untuk TPA, kurang relevan untuk TOEFL/UKMPPD).
// Opsional per ruangan (dibaca lewat roomScoring/roomScale/roomExamName, fallback ke perilaku SIMAK):
//   examName  — nama ujian di teks UI ("Tanggal ujian TPA Bappenas")
//   scoring   — aturan nilai { correct, wrong, empty } (bawaan SCORE = +4/−1/0)
//   scale     — skala skor ujian asli: { type:"linear", min, max } | { type:"toefl-itp"|"sections", sections:{ nama:[lo,hi] } } (total = Σ × 10/3)
//   blueprint — [{ subject, n, minutes }] format ujian asli (target tempo, ringkasan format)
//   options   — jumlah opsi per soal (validator impor)
//   defaultTarget — target skor bawaan pada skala ruangan
//   short     — nama pendek untuk sidebar (opsional; nama penuh tetap di atribut title)
const ROOMS = {
  "TPA Bappenas": {
    icon: "⚖️", blurb: "Verbal, Kuantitatif, Penalaran · 250 soal · tanpa nilai minus", features: { diagnostic: true },
    examName: "TPA Bappenas", ...TSRules.roomExam("TPA Bappenas"), // options, scoring, scale, blueprint (rules.js)
    defaultTarget: 500,
  },
  "TOEFL Bappenas": {
    icon: "🗣️", blurb: "Listening, Structure & Written Expression, Reading · skala 310–677", features: { diagnostic: true },
    examName: "TOEFL Bappenas", ...TSRules.roomExam("TOEFL Bappenas"),
    defaultTarget: 500,
  },
  "SIMAK UI":              { icon: "🏛️", blurb: "TPA & Bahasa Inggris ala SIMAK UI",        features: { diagnostic: true } },
  "SIMAK UI Pascasarjana": { icon: "🎓", short: "SIMAK UI Pasca", blurb: "TPA & Bahasa Inggris untuk seleksi S2/S3", features: { diagnostic: true } },
  "TOEFL":                 { icon: "🌐", blurb: "Structure, Written Expression & Reading",   features: { diagnostic: false } },
  "SBMPTN": {
    icon: "📚", blurb: "UTBK-SNBT: TPS, Literasi, Penalaran Matematika · tanpa nilai minus", features: { diagnostic: true },
    examName: "UTBK-SNBT", ...TSRules.roomExam("SBMPTN"), // options, scoring, blueprint (rules.js)
  },
  "UKMPPD (Dokter)":       { icon: "🩺", blurb: "Ilmu klinik untuk uji kompetensi dokter",    features: { diagnostic: false } },
  "Latihan IQ":            { icon: "🧠", blurb: "Latihan penalaran untuk mengasah IQ",        features: { diagnostic: true } },
};
const ROOM_OTHER = { icon: "📦", blurb: "Paket lain yang belum dikategorikan", features: { diagnostic: true } };
function roomConfig(prog) { return ROOMS[prog] || ROOM_OTHER; }
// Aturan nilai/skala/nama ujian per ruangan (P0-2, P0-6). Tanpa konfigurasi → perilaku SIMAK lama.
function roomScoring(prog) { return TSRules.normScoring(roomConfig(prog).scoring || SCORE); }
function scoringFor(pkg) { return TSRules.normScoring((pkg && pkg.scoring) || roomScoring(programOf(pkg))); }
function roomScale(prog) { return roomConfig(prog).scale || null; }
function roomExamName(prog) { const c = ROOMS[prog]; return (c && c.examName) || prog || "ujian"; }
function examName() { return roomExamName(activeProgram()); }
function roomSubjects(prog) { const bp = roomConfig(prog).blueprint; return bp ? bp.map(b => b.subject) : null; }
function scoringLabel(sc) {
  const f = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v);
  return TSRules.hasPenalty(sc)
    ? `benar ${f(sc.correct)}, salah ${f(sc.wrong)}, kosong ${f(sc.empty)}`
    : `benar ${f(sc.correct)}, salah dan kosong 0 — tidak ada nilai minus, isi semua soal`;
}
const DEFAULT_SECTION_MIN = 30;
const SRS_DAY = 86400000; // 1 hari dalam ms (penjadwalan spaced repetition)
// Level kesulitan per soal (ditandai admin). null = belum ditandai.
const DIFFICULTY = { 1: { label: "Mudah", icon: "🟢" }, 2: { label: "Sedang", icon: "🟡" }, 3: { label: "Sulit", icon: "🔴" } };
const DIFFICULTY_LEVELS = [1, 2, 3];

/* Materi pembelajaran per jenis soal (mata uji). Ditautkan ke nama subject. */
const MATERI = {
  "Kemampuan Verbal": {
    icon: "🔤",
    intro: "Menguji penguasaan bahasa Indonesia: ketepatan makna kata, hubungan antar-kata, dan pemahaman bacaan. Skor verbal naik dari dua hal — kosakata yang luas dan kemampuan mengenali POLA HUBUNGAN, bukan menghafal jawaban. Pada SIMAK UI, kata yang diuji cenderung kata serapan dan istilah ilmiah/akademik, jadi biasakan membaca artikel ilmiah populer.",
    guide: [
      { h: "Skill apa yang diuji?",
        body: "Tes verbal mengukur seberapa kaya dan presisi penguasaan bahasamu. Empat kemampuan inti:",
        points: [
          "Kekayaan kosakata — tahu arti banyak kata, terutama kata serapan & istilah akademik.",
          "Pemahaman relasi makna — sinonim, antonim, dan hubungan logis antar-kata (analogi).",
          "Pemahaman bacaan — menangkap ide pokok, detail, dan simpulan dari teks.",
          "Ketelitian membaca perintah — banyak salah bukan karena tak tahu, tapi keliru baca (diminta antonim, dijawab sinonim)." ] },
      { h: "Fondasi 1 — Makna kata & relasinya",
        body: "Memahami bagaimana kata bermakna dan saling berhubungan adalah dasar semua soal sinonim, antonim, dan analogi.",
        points: [
          "Denotasi = makna lugas/kamus; konotasi = makna tambahan (positif/negatif). Contoh: 'kurus' (netral), 'ramping' (positif), 'ceking' (negatif).",
          "Sinonim jarang 100% sama — perhatikan nuansa & tingkat formalitas (mis. 'mati' vs 'wafat' vs 'tewas').",
          "Antonim ada tiga jenis: mutlak (hidup × mati), berderajat (panas × dingin), relasional (guru × murid).",
          "Hiponim–hipernim: hubungan kelas (mawar = hiponim; bunga = hipernim/kelas yang lebih luas).",
          "Polisemi = satu kata banyak makna berkaitan ('kepala' = anggota tubuh / pemimpin); homonim = sama bunyi beda makna ('bisa' = racun / dapat)." ] },
      { h: "Fondasi 2 — Pembentukan kata & ejaan baku",
        points: [
          "Morfologi: imbuhan (awalan me-, ber-, pe-, ter-; akhiran -kan, -i, -an; sisipan) mengubah makna & jenis kata — 'ajar' → pengajar, pelajaran, mengajari.",
          "Kata serapan: kenali pola asalnya (structure → struktur) dan akar Latin/Yunani agar mudah menebak makna.",
          "Bentuk baku KBBI sering jadi pengecoh — yang BENAR: apotek, atlet, izin, risiko, jadwal, sistem, kualitas, analisis (bukan apotik, atlit, ijin, resiko, jadual, sistim, kwalitas, analisa).",
          "Idiom & ungkapan: makna kelompok kata bukan makna harfiah ('kambing hitam' = pihak yang dipersalahkan, 'meja hijau' = pengadilan)." ] },
      { h: "Fondasi 3 — Membaca & wacana",
        points: [
          "Struktur paragraf: ada satu kalimat utama (gagasan pokok) yang dijelaskan kalimat-kalimat penjelas.",
          "Jenis paragraf: deduktif (pokok di awal), induktif (pokok di akhir), campuran.",
          "Bedakan fakta (dapat dibuktikan/diukur) dari opini (pendapat, mengandung kata 'sebaiknya', 'mungkin', 'terbaik').",
          "Ide pokok ≠ judul ≠ selalu kalimat pertama — cari gagasan yang dibahas seluruh kalimat.",
          "Simpulan/inferensi harus berdasar isi teks, bukan pengetahuan dari luar teks." ] },
      { h: "Cara meningkatkan kosakata",
        points: [
          "Membaca beragam: opini, sains populer, sastra — semakin variatif, semakin banyak kata baru bertemu konteks.",
          "Setiap menemui kata asing, cek KBBI; catat arti + 1 kalimat buatan sendiri.",
          "Pelajari akar & imbuhan kata serapan (mis. 'kon-' = bersama, 'a-/non-' = tidak) untuk menebak kata baru.",
          "Buat kelompok kata: kumpulkan sinonim & antonim dalam satu tema agar saling menguatkan.",
          "Spaced repetition: ulang daftar kata pada interval bertambah; gunakan kata baru saat menulis/berbicara.",
          "Target terukur: 10 kata baru/hari = ~300/bulan. Konsisten mengalahkan belajar musiman." ],
        example: "Dari satu akar 'graf/graph' (menulis/menggambar): bioGRAFI, GEOGRAFI, GRAFIK, paraGRAF, fotoGRAFI. Mengenali akar = paham puluhan kata sekaligus." },
      { h: "Cara meningkatkan pemahaman bacaan",
        points: [
          "Active reading: tiap selesai satu paragraf, rumuskan ide pokoknya dengan kata sendiri sebelum lanjut.",
          "Latih dua teknik: skimming (membaca cepat menangkap inti) dan scanning (mencari detail/kata kunci).",
          "Kenali jenis pertanyaan dulu (ide pokok / detail / simpulan / makna kata) agar strategi membaca tepat.",
          "Biasakan teks padat berargumen (editorial, artikel jurnal populer) supaya terlatih mengikuti alur penalaran penulis." ] },
      { h: "Rencana belajar 4 minggu (contoh)",
        points: [
          "Minggu 1 — Makna kata: denotasi/konotasi, sinonim & antonim. Mulai 10 kata baru/hari.",
          "Minggu 2 — Relasi kata & analogi: kuasai tipe-tipe hubungan + latihan analogi.",
          "Minggu 3 — Morfologi, ejaan baku, & pemahaman bacaan (1 teks/hari).",
          "Minggu 4 — Simulasi tryout ber-timer, lalu analisis kesalahan & ulang kata yang masih lemah." ] },
    ],
    topics: [
      { h: "Sinonim (Padanan Kata)", points: [
        "Sinonim = kata bermakna sama/mirip. Soal menuntut padanan yang PALING dekat, bukan sekadar 'agak mirip'.",
        "Strategi akar kata: pecah kata serapan. 'KONVERGEN' (con- = bersama, -verge = mengarah) → mengarah ke satu titik = MEMUSAT.",
        "Strategi konteks: bila ragu, taruh kata target dan tiap opsi dalam satu kalimat; yang tetap masuk akal itu jawabannya.",
        "Strategi eliminasi: buang dulu opsi yang jelas antonim atau tak berhubungan — sisa 2 opsi lebih mudah ditimbang.",
        "Jebakan: opsi yang 'sebunyi' atau seakar tapi beda makna (mis. sanksi vs sangsi)." ],
        example: "Soal: PROTEKSI ≈ ...\nOpsi: a) larangan  b) perlindungan  c) batasan  d) pengawasan  e) ancaman\nAnalisis: akar 'protect' = melindungi. 'Pengawasan' & 'batasan' menggoda tapi bukan inti makna.\nJawaban: b) perlindungan." },
      { h: "Antonim (Lawan Kata)", points: [
        "Antonim = kata berlawanan makna. BACA PERINTAH: soal antonim sering diselipkan di antara soal sinonim untuk menjebak.",
        "Jenis lawan kata: berkebalikan mutlak (hidup × mati), berderajat (panas × dingin), dan relasional (guru × murid).",
        "Teknik: temukan dulu arti kata soal, baru cari kebalikannya — jangan langsung 'merasa' tanpa memastikan arti.",
        "Jebakan: opsi yang merupakan SINONIM dari kata soal (sengaja dipasang agar tertukar)." ],
        example: "Soal: Lawan kata GANJIL adalah ...\nOpsi: a) aneh  b) langka  c) genap  d) ganja  e) tunggal\n'Ganjil' punya dua makna: (1) aneh, (2) bilangan tak habis dibagi 2. Opsi a & b justru SINONIM makna (1) — itu jebakan.\nLawan yang tegas hanya ada untuk makna (2).\nJawaban: c) genap." },
      { h: "Analogi (Padanan Hubungan)", points: [
        "Inti analogi: temukan JENIS HUBUNGAN pada pasangan pertama, lalu cari pasangan kedua dengan hubungan IDENTIK dan ARAH yang sama.",
        "Buat 'kalimat jembatan': mis. DOKTER : STETOSKOP → 'Dokter memakai stetoskop sebagai alat kerja utama.' Uji ke tiap opsi.",
        "Kenali tipe relasi umum: fungsi/alat (PELUKIS:KUAS), bagian–keseluruhan (RODA:MOBIL), sebab–akibat (API:ASAP), urutan/tahap (TELUR:ULAT), profesi–tempat (KOKI:DAPUR), benda–sifat (GULA:MANIS), lawan (TERANG:GELAP).",
        "Perhatikan ARAH: BESAR:KECIL ≠ KECIL:BESAR. Susunan kiri–kanan harus konsisten." ],
        example: "Soal: GURU : MENGAJAR = ... : ...\nJembatan: 'Guru melakukan aktivitas utama mengajar.'\nUji opsi: PETANI : BERTANI ✓  (KORUPTOR : PENJARA ✗ — itu sebab-akibat, bukan profesi-aktivitas)\nJawaban: PETANI : BERTANI." },
      { h: "Pengelompokan / Pengecualian", points: [
        "Soal 'manakah yang tidak sekelompok' menguji klasifikasi: cari kategori yang dimiliki SEMUA opsi kecuali satu.",
        "Coba beberapa dasar pengelompokan (fungsi, asal, sifat fisik) — satu opsi akan gugur di salah satunya.",
        "Hati-hati ada lebih dari satu dasar klasifikasi yang masuk akal; pilih yang membuat HANYA satu opsi berbeda." ],
        example: "Mana yang berbeda? mawar, melati, anggrek, bayam, tulip.\nKategori 'tanaman hias berbunga' dipenuhi semua kecuali BAYAM (sayuran).\nJawaban: bayam." },
      { h: "Pemahaman Wacana (Reading)", points: [
        "Bedakan jenis pertanyaan: ide pokok (global), detail (spesifik), simpulan/inferensi (tersirat), dan makna kata-dalam-konteks.",
        "Untuk ide pokok: baca kalimat pertama & terakhir tiap paragraf — di situ biasanya gagasan utama.",
        "Untuk detail: pakai scanning (cari kata kunci pertanyaan di teks), jangan baca ulang seluruhnya.",
        "Untuk inferensi: kesimpulan harus DIDUKUNG teks; tolak opsi yang 'benar di dunia nyata' tapi tidak disinggung bacaan.",
        "Jebakan klasik: opsi yang terlalu luas/sempit, atau yang memutarbalikkan (over-generalization & opini pribadi)." ],
        example: "Strategi 4 langkah: (1) baca pertanyaan dulu → tahu yang dicari. (2) skim teks untuk struktur. (3) scan kata kunci. (4) cocokkan opsi dengan kalimat sumber — tunjuk barisnya. Bila tak bisa menunjuk barisnya, opsi itu kemungkinan jebakan." },
    ],
  },
  "Kemampuan Kuantitatif": {
    icon: "🔢",
    intro: "Menguji penalaran angka dan kecepatan hitung: deret, aritmetika (pecahan/persen/rasio), aljabar & soal cerita, kecepatan-jarak-waktu, peluang, dan geometri dasar. Kuncinya bukan rumus sebanyak-banyaknya, tetapi MEMAHAMI konsep agar bisa memilih jalan tercepat — sering kali mencoba opsi jawaban (substitusi) lebih cepat daripada menyusun persamaan penuh.",
    guide: [
      { h: "Skill apa yang diuji?",
        body: "Tes kuantitatif menilai logika angka dan kecepatan, bukan matematika tingkat tinggi. Empat kemampuan inti:",
        points: [
          "Berhitung cepat & akurat — operasi dasar tanpa kalkulator, termasuk pecahan & persen.",
          "Pemahaman konsep — tahu KAPAN memakai rumus, bukan sekadar menghafalnya.",
          "Menerjemahkan soal cerita — mengubah kalimat menjadi persamaan/model.",
          "Manajemen waktu — memilih cara tercepat (sering: cek opsi/substitusi) dan tahu kapan melewati soal." ] },
      { h: "Fondasi 1 — Aritmetika",
        body: "Tanpa aritmetika yang lancar, semua tipe soal jadi lambat. Ini dasar paling sering dipakai.",
        points: [
          "Urutan operasi: kurung → pangkat/akar → kali/bagi → tambah/kurang.",
          "Pecahan: samakan penyebut untuk +/−; perkalian = pembilang×pembilang per penyebut×penyebut; pembagian = kali kebalikannya.",
          "Konversi pecahan ↔ desimal ↔ persen: 1/2 = 0,5 = 50%; 1/4 = 25%; 1/5 = 20%; 3/4 = 75%; 1/8 = 12,5%.",
          "KPK (kelipatan persekutuan terkecil) & FPB (faktor persekutuan terbesar) untuk soal 'bersamaan' atau pembagian.",
          "Sifat bilangan: ganjil/genap, prima, serta aturan tanda (negatif × negatif = positif)." ] },
      { h: "Fondasi 2 — Aljabar",
        points: [
          "Variabel & persamaan linear: 'pindah ruas, ganti tanda' (tambah ↔ kurang, kali ↔ bagi).",
          "Dua persamaan dua variabel: selesaikan dengan substitusi atau eliminasi.",
          "Perbandingan senilai (makin banyak ↔ makin banyak) vs berbalik nilai (makin banyak ↔ makin sedikit, mis. pekerja vs waktu).",
          "Pertidaksamaan: balik arah tanda saat mengali/membagi dengan bilangan NEGATIF." ] },
      { h: "Fondasi 3 — Geometri & pengukuran",
        points: [
          "Luas & keliling: persegi, persegi panjang, segitiga (½·a·t), lingkaran (π·r²), trapesium.",
          "Teorema Pythagoras + triple yang sering muncul: 3-4-5, 5-12-13, 8-15-17.",
          "Sudut: jumlah sudut segitiga 180°, segi empat 360°; berpenyiku = 90°, berpelurus = 180°.",
          "Konversi satuan: panjang (km–m–cm), luas, waktu (jam–menit–detik), kecepatan (km/jam ↔ m/detik)." ] },
      { h: "Fondasi 4 — Hafalan yang mempercepat",
        body: "Beberapa hal sebaiknya otomatis di kepala agar waktu habis untuk berpikir, bukan menghitung dasar.",
        points: [
          "Perkalian 1–12 dan kuadrat 1–20 (hingga 20² = 400).",
          "Akar kuadrat sempurna: √144 = 12, √169 = 13, √196 = 14, √225 = 15.",
          "Konversi pecahan-persen umum: 1/3 ≈ 33,3%, 2/3 ≈ 66,7%, 1/6 ≈ 16,7%.",
          "Ciri habis dibagi: 3 (jumlah digit ÷ 3), 4 (dua digit akhir ÷ 4), 9 (jumlah digit ÷ 9)." ] },
      { h: "Cara meningkatkan kecepatan & akurasi",
        points: [
          "Latih mental math harian; pakai pembulatan/estimasi untuk menyaring opsi yang mustahil.",
          "Latihan PER TIPE (15–20 soal sejenis), lalu campur (mixed) menjelang ujian agar terbiasa berpindah pola.",
          "Analisis kesalahan: tandai tiap salah sebagai salah konsep / salah hitung / salah baca — perbaiki sumbernya.",
          "Kuasai dua jalan pintas: 'cek opsi' (substitusi jawaban ke soal) dan 'eliminasi' bila buntu.",
          "Manajemen waktu: lewati soal yang macet, tandai, dan kembali di akhir — jangan terjebak satu soal." ],
        example: "Trik persen: 15% dari 240 = (10% = 24) + (5% = 12) = 36. Memecah persen jadi 10% + 5% jauh lebih cepat daripada 0,15 × 240." },
      { h: "Rencana belajar 4 minggu (contoh)",
        points: [
          "Minggu 1 — Aritmetika, pecahan & persen + hafalan dasar (perkalian, kuadrat).",
          "Minggu 2 — Aljabar, perbandingan, dan soal cerita.",
          "Minggu 3 — Geometri, peluang, kecepatan-jarak-waktu, dan deret.",
          "Minggu 4 — Simulasi tryout ber-timer, lalu analisis kesalahan & ulang tipe yang lemah." ] },
    ],
    topics: [
      { h: "Deret Angka & Pola", points: [
        "Langkah 1: hitung selisih antar suku. Selisih tetap → deret aritmetika (Un = a + (n−1)b).",
        "Langkah 2: bila selisih tak tetap, cek rasio (bagi suku). Rasio tetap → deret geometri (Un = a·r^(n−1)).",
        "Pola lain yang sering keluar: kuadrat/pangkat (1,4,9,16…), Fibonacci (suku = jumlah dua sebelumnya), dan selisih-bertingkat (selisihnya sendiri membentuk deret).",
        "Deret berselang (zig-zag): suku ganjil satu pola, suku genap pola lain — pisahkan dulu.",
        "Jangan terpaku satu hipotesis; uji pola pada SEMUA suku yang diketahui sebelum memilih." ],
        example: "Lengkapi: 2, 6, 12, 20, 30, ...\nSelisih: 4, 6, 8, 10 → selisih naik tetap +2 (selisih bertingkat).\nSelisih berikutnya = 12 → 30 + 12 = 42.\nJawaban: 42. (Pola lain: Un = n² + n.)" },
      { h: "Pecahan, Persen & Rasio", points: [
        "Persen = (bagian / total) × 100%. 'a% dari b' = a/100 × b.",
        "Diskon/kenaikan bertingkat dihitung BERTAHAP (dikalikan), tidak dijumlahkan. Naik 10% lalu turun 10% TIDAK kembali ke awal.",
        "Rasio: ubah ke 'bagian'. Jika A:B = 3:5 dan selisihnya diketahui, 1 bagian = selisih / (5−3).",
        "Trik persen cepat: 1% dari sebuah nilai = nilai ÷ 100; kalikan untuk persen lain (15% = 10% + 5%)." ],
        example: "Harga Rp200.000 naik 10%, lalu didiskon 10%. Harga akhir?\nNaik: 200.000 × 1,10 = 220.000.\nDiskon: 220.000 × 0,90 = 198.000.\nHasil Rp198.000 (< awal) — bukti naik-lalu-turun persen sama tidak balik ke semula." },
      { h: "Rata-rata & Statistik", points: [
        "Jumlah data = rata-rata × banyak data. Ini kunci membongkar hampir semua soal rata-rata.",
        "Rata-rata gabungan = (total semua nilai) ÷ (total semua data) — BUKAN rata-rata dari rata-rata bila jumlah datanya beda.",
        "Bila satu data ditamb/dihapus, bandingkan total sebelum dan sesudah.",
        "Median = nilai tengah data terurut; modus = paling sering. Bedakan dari mean saat soal menyebut 'nilai tengah'." ],
        example: "20 siswa rata-rata 70; 30 siswa rata-rata 80. Rata-rata gabungan?\nTotal = 20×70 + 30×80 = 1.400 + 2.400 = 3.800.\nGabungan = 3.800 ÷ 50 = 76 (bukan 75, karena kelompok 80 lebih banyak)." },
      { h: "Aljabar & Soal Cerita", points: [
        "Terjemahkan kalimat ke persamaan: tetapkan variabel untuk yang DITANYA (atau yang paling kecil agar bilangan rapi).",
        "'lebih tua/banyak dari' → tambah; 'kali' → kali; '… tahun lagi/lalu' → tambah/kurangi pada KEDUA pihak.",
        "Selalu cek ulang jawaban ke kalimat soal — banyak yang benar menghitung tapi salah menjawab yang ditanya.",
        "Jalan pintas: substitusi opsi ke soal; bila satu opsi memenuhi semua syarat, itu jawabannya (hemat waktu)." ],
        example: "Umur ayah 3× umur anak. 10 tahun lagi menjadi 2×. Umur ayah sekarang?\nMisal anak = a, ayah = 3a.\n3a + 10 = 2(a + 10) → 3a + 10 = 2a + 20 → a = 10.\nAyah = 3 × 10 = 30 tahun. (Cek: 10 thn lagi → 40 = 2×20 ✓)" },
      { h: "Kecepatan, Jarak, Waktu & Kerja", points: [
        "Jarak = kecepatan × waktu. Samakan satuan dulu (km/jam vs m/detik).",
        "Soal 'kerja bersama': laju = 1 ÷ waktu sendiri; jumlahkan laju, lalu waktu bersama = 1 ÷ (jumlah laju).",
        "Dua objek berlawanan arah → kecepatan dijumlah; searah → dikurangi (kecepatan relatif).",
        "Kecepatan rata-rata = total jarak ÷ total waktu, BUKAN rata-rata dua kecepatan." ],
        example: "A menyelesaikan tugas 4 jam, B 6 jam. Bila bekerja bersama?\nLaju A = 1/4, B = 1/6 per jam.\nTotal laju = 1/4 + 1/6 = 3/12 + 2/12 = 5/12 tugas/jam.\nWaktu = 1 ÷ 5/12 = 12/5 = 2,4 jam = 2 jam 24 menit." },
      { h: "Peluang & Kombinatorik Dasar", points: [
        "Peluang = (kejadian yang diharapkan) ÷ (semua kemungkinan), nilainya 0–1.",
        "Dua dadu → 36 kemungkinan; satu dadu → 6; satu koin → 2.",
        "'DAN' (kejadian berturut bebas) → kalikan peluang; 'ATAU' (saling lepas) → jumlahkan.",
        "Peluang TIDAK terjadi = 1 − peluang terjadi (sering lebih cepat dihitung lewat komplemen)." ],
        example: "Dua dadu dilempar. Peluang jumlah mata = 7?\nPasangan: (1,6)(2,5)(3,4)(4,3)(5,2)(6,1) = 6 cara.\nPeluang = 6/36 = 1/6." },
      { h: "Geometri Dasar", points: [
        "Hafal: luas persegi panjang p×l, segitiga ½·a·t, lingkaran π·r², keliling lingkaran 2π·r.",
        "Teorema Pythagoras (segitiga siku-siku): sisi miring² = sisi₁² + sisi₂². Kenali triple: 3-4-5, 5-12-13, 8-15-17.",
        "Sudut dalam segitiga = 180°, segi empat = 360°.",
        "Untuk bangun gabungan: pecah jadi bangun-bangun sederhana, hitung terpisah, lalu jumlah/kurangi." ],
        example: "Persegi panjang p = 12, l = 5. Panjang diagonalnya?\nDiagonal = √(12² + 5²) = √(144 + 25) = √169 = 13 (triple 5-12-13)." },
    ],
  },
  "Kemampuan Penalaran": {
    icon: "🧩",
    intro: "Menguji ketajaman logika: logika proposisi (jika–maka), silogisme kategoris, kuantifikasi (semua/sebagian) beserta negasinya, serta penalaran analitis (urutan, posisi, penjadwalan). Prinsip emas: kesimpulan yang benar adalah yang PASTI mengikuti premis — jangan menambah asumsi dari pengetahuan umum, dan waspadai over-generalisasi.",
    guide: [
      { h: "Skill apa yang diuji?",
        body: "Penalaran menguji cara berpikir, bukan pengetahuan. Yang dinilai:",
        points: [
          "Berpikir logis — menarik kesimpulan yang SAH (pasti benar) dari informasi yang diberikan.",
          "Memisahkan premis dari kesimpulan, dan membedakan 'sah' (logis) dari 'benar di dunia nyata'.",
          "Abstraksi — mengubah pernyataan menjadi simbol/diagram agar mudah diolah.",
          "Ketelitian terhadap kata kunci: 'semua/sebagian', 'jika/maka', 'tidak', 'kecuali'." ] },
      { h: "Fondasi 1 — Logika proposisi",
        body: "Proposisi adalah pernyataan yang bernilai benar/salah. Memahami operatornya kunci semua soal 'jika–maka'.",
        points: [
          "Konjungsi 'DAN' (P ∧ Q): benar HANYA jika keduanya benar.",
          "Disjungsi 'ATAU' (P ∨ Q): benar jika minimal satu benar.",
          "Implikasi 'jika P maka Q' (P → Q): setara dengan kontraposisinya 'jika bukan Q maka bukan P'.",
          "Penarikan SAH: Modus Ponens (P benar → Q benar) & Modus Tollens (Q salah → P salah).",
          "Penarikan TIDAK sah: konvers (Q → P) dan invers (¬P → ¬Q) — kekeliruan paling sering dalam soal." ] },
      { h: "Fondasi 2 — Kuantifikasi & negasi",
        points: [
          "Universal ('semua/setiap') vs eksistensial ('ada/sebagian/beberapa').",
          "'Semua A adalah B' tidak boleh dibalik menjadi 'semua B adalah A'.",
          "Negasi 'semua A adalah B' = 'ADA A yang bukan B' (cukup satu pengecualian).",
          "Negasi 'sebagian A adalah B' = 'tidak ada A yang B' (semua A bukan B).",
          "Negasi 'jika P maka Q' = 'P DAN tidak Q'." ] },
      { h: "Fondasi 3 — Validitas & sesat pikir (fallacy)",
        points: [
          "Valid ≠ benar: sebuah argumen bisa VALID (bentuknya logis) meski premisnya tak nyata. Yang dinilai bentuknya.",
          "'Pasti' vs 'mungkin': jawaban soal 'yang PASTI benar' harus berlaku di SEMUA kemungkinan, bukan sekadar bisa terjadi.",
          "Fallacy umum: afirmasi konsekuen (membalik implikasi), generalisasi terburu-buru, menyamakan korelasi dengan sebab-akibat, false dilemma (seolah hanya ada dua pilihan).",
          "Jangan menambah asumsi dari pengetahuan umum di luar premis — itu sumber kesalahan terbesar." ] },
      { h: "Fondasi 4 — Penalaran analitis (teknik)",
        points: [
          "Buat tabel/diagram; mulai isi dari syarat yang PASTI, baru syarat relatif.",
          "Terjemahkan syarat ke simbol: 'B di sebelah A' → blok [AB]/[BA]; 'C sebelum D' → C…D.",
          "Eliminasi: uji tiap opsi terhadap daftar syarat; buang yang melanggar minimal satu.",
          "Untuk soal himpunan, gunakan diagram Venn — isi bagian irisan lebih dulu." ] },
      { h: "Cara meningkatkan kemampuan",
        points: [
          "Latih menegasikan & mengontraposisikan pernyataan setiap hari sampai otomatis.",
          "Untuk soal premis, tuliskan ulang dalam bentuk simbol (A → B) sebelum menilai opsi.",
          "Selalu uji opsi dengan pertanyaan: 'Apakah ini PASTI dari premis, atau hanya MUNGKIN?'",
          "Untuk soal analitis, biasakan membuat tabel/diagram — jangan mengandalkan ingatan.",
          "Kerjakan teka-teki logika (sudoku, puzzle penjadwalan) untuk melatih penalaran sistematis.",
          "Analisis kesalahan: salah baca kuantor? membalik implikasi? menambah asumsi?" ],
        example: "Negasi cepat: 'Semua mahasiswa rajin' dinegasikan menjadi 'ADA mahasiswa yang TIDAK rajin' (cukup satu pengecualian) — bukan 'semua mahasiswa malas'." },
      { h: "Rencana belajar 4 minggu (contoh)",
        points: [
          "Minggu 1 — Proposisi, konjungsi/disjungsi, implikasi & kontraposisi.",
          "Minggu 2 — Kuantifikasi, negasi, & silogisme kategoris.",
          "Minggu 3 — Sesat pikir (fallacy) & penalaran analitis (tabel/diagram Venn).",
          "Minggu 4 — Simulasi tryout ber-timer, lalu analisis kesalahan & ulang tipe yang lemah." ] },
    ],
    topics: [
      { h: "Logika Proposisi (Jika–Maka)", points: [
        "Implikasi 'Jika P maka Q' (P→Q). Dua penarikan SAH: Modus Ponens (P benar → Q benar) & Modus Tollens (Q salah → P salah).",
        "Kontraposisi SELALU setara: 'Jika P maka Q' ≡ 'Jika bukan Q maka bukan P'.",
        "Dua kekeliruan umum (TIDAK sah): konvers (Q→P) dan invers (¬P→¬Q). Q terjadi tak menjamin P penyebabnya.",
        "Negasi implikasi: ingkaran dari 'Jika P maka Q' adalah 'P DAN tidak Q'." ],
        example: "Premis: 'Jika hujan, maka jalan basah.' Fakta: jalan TIDAK basah.\nModus Tollens → kesimpulan sah: 'maka tidak hujan'.\nJebakan: bila fakta 'jalan basah', TIDAK sah menyimpulkan 'pasti hujan' (bisa karena disiram) — itu konvers." },
      { h: "Silogisme Kategoris", points: [
        "Bentuk klasik: premis mayor + premis minor → kesimpulan yang menautkan keduanya.",
        "'Semua A adalah B' + 'C adalah A' → 'C adalah B' (sah).",
        "Periksa rantai: kesimpulan hanya sah bila ada term penghubung yang konsisten di kedua premis.",
        "Hati-hati premis dengan 'sebagian' — biasanya tidak menghasilkan kesimpulan universal yang pasti." ],
        example: "P1: Semua mamalia bernapas dengan paru-paru.\nP2: Paus adalah mamalia.\nKesimpulan sah: Paus bernapas dengan paru-paru." },
      { h: "Kuantifikasi & Negasinya", points: [
        "'Semua A adalah B' tidak berarti 'Semua B adalah A' (jangan dibalik).",
        "'Sebagian' = minimal satu, mungkin semua — tetapi tidak DIJAMIN semua.",
        "Negasi 'Semua A adalah B' = 'Ada (minimal satu) A yang BUKAN B' — bukan 'Semua A bukan B'.",
        "Negasi 'Sebagian A adalah B' = 'Tidak ada A yang B' (semua A bukan B)." ],
        example: "Pernyataan: 'Semua peserta lulus.'\nNegasi yang benar: 'Ada (paling sedikit satu) peserta yang TIDAK lulus.'\nKeliru: 'Semua peserta tidak lulus' (itu negasi yang berlebihan)." },
      { h: "Penalaran Analitis (Urutan & Posisi)", points: [
        "Buat sketsa/tabel. Tuliskan dulu syarat PASTI (mis. 'A di ujung'), baru syarat relatif.",
        "Terjemahkan syarat ke simbol: 'B di sebelah A' → blok [AB] atau [BA]; 'C sebelum D' → C…D.",
        "Eliminasi: untuk soal pilihan ganda, uji tiap opsi terhadap daftar syarat; buang yang melanggar ≥1 syarat.",
        "Bedakan 'harus' vs 'mungkin': pertanyaan 'pasti benar' menuntut yang berlaku di SEMUA susunan valid." ],
        example: "5 orang (A–E) berderet. Syarat: A di ujung; B bersebelahan A; C tidak bersebelahan B.\nMulai: A di posisi 1 → B di posisi 2 (menempel A). C tak boleh di posisi 3 (sebelah B) → C minimal posisi 4/5.\nUji opsi dengan aturan ini; opsi yang menaruh C di posisi 3 langsung gugur." },
      { h: "Penalaran Himpunan (Diagram Venn)", points: [
        "Gambar lingkaran beririsan untuk 'suka keduanya'. Isi irisan dulu, baru bagian 'hanya satu'.",
        "Hanya A = (total A) − (irisan). Salah satu (A atau B) = hanyaA + hanyaB + irisan.",
        "Yang di luar semua himpunan = total keseluruhan − (yang masuk salah satu himpunan).",
        "Untuk tiga himpunan, gunakan inklusi-eksklusi; kerjakan dari irisan paling dalam ke luar." ],
        example: "100 orang: 60 suka teh, 50 suka kopi, 20 suka keduanya.\nTeh saja = 60 − 20 = 40; kopi saja = 50 − 20 = 30.\nSuka salah satu = 40 + 30 + 20 = 90.\nTidak suka keduanya = 100 − 90 = 10." },
    ],
  },
  "Bahasa Inggris": {
    icon: "🇬🇧",
    intro: "Menguji Structure & Written Expression, Vocabulary, dan Reading Comprehension setara TOEFL. Soal structure menguji 'kerangka' kalimat (tense, agreement, paralelisme, kata depan) — jadi kuasai aturan inti, bukan menghafal kalimat. Untuk reading & vocabulary, perbanyak baca teks akademik agar peka konteks.",
    guide: [
      { h: "Skill apa yang sebenarnya diuji?",
        body: "Soal Bahasa Inggris akademik bertumpu pada empat kemampuan. Ketahui keempatnya agar belajarmu terarah, bukan sekadar mengerjakan banyak soal.",
        points: [
          "Grammar / Structure — mengenali kalimat yang secara tata bahasa benar: tense, subject-verb agreement, paralelisme, kata depan, dan struktur klausa.",
          "Vocabulary — memahami arti kata, sinonim/antonim, dan terutama makna kata SESUAI KONTEKS kalimat.",
          "Reading Comprehension — menangkap ide pokok, detail, dan menyimpulkan informasi tersirat dari teks.",
          "Kecepatan & ketelitian — menyelesaikan banyak soal dalam waktu terbatas tanpa terkecoh opsi pengecoh (distractor)." ] },
      { h: "Fondasi grammar yang WAJIB dikuasai",
        body: "Inilah 'kerangka' bahasa Inggris. Pelajari satu per satu sampai paham polanya — hampir semua soal structure berputar di sini.",
        points: [
          "Parts of speech (jenis kata): noun (kata benda), verb (kerja), adjective (sifat), adverb (keterangan), pronoun, preposition, conjunction, article. Tahu fungsi tiap jenis = bisa memilih 'word form' yang tepat.",
          "16 tenses inti — minimal kuasai: Simple Present/Past/Future, Present/Past Continuous, dan Present/Past Perfect. Kenali penanda waktunya (yesterday, since, by next year, already).",
          "Subject-Verb Agreement: kata kerja menyesuaikan subjek inti (is/are, was/were, has/have, V1/Vs).",
          "Articles (a/an/the) & quantifiers (much/many, little/few, some/any).",
          "Prepositions & kolokasi tetap (consistent with, depend on, capable of).",
          "Clauses & connectors: relative clause (who/which/that), conjunction (although, because, however), dan paralelisme.",
          "Conditionals (type 0–3), passive voice (be + V3), comparison (-er/more, the -est/most), serta gerund vs infinitive (enjoy + V-ing, want + to V)." ] },
      { h: "Fondasi vocabulary: cara kerja kata",
        body: "Menghafal daftar kata itu lambat. Lebih efektif memahami 'mesin' pembentuk kata sehingga kamu bisa MENEBAK ribuan kata baru.",
        points: [
          "Akar kata (root) Latin/Yunani: spect = melihat (inspect, spectator), port = membawa (export, portable), dict = berkata (predict, dictionary).",
          "Prefiks (awalan) mengubah makna: un-/in-/im- (tidak), re- (kembali), pre- (sebelum), mis- (salah), over- (berlebih).",
          "Sufiks (akhiran) menentukan jenis kata: -tion/-ment/-ness (noun), -ous/-ful/-al (adjective), -ly (adverb), -ize/-ate (verb).",
          "Word family: satu kata dalam berbagai bentuk — analyze (v), analysis (n), analytical (adj), analytically (adv).",
          "Academic Word List (AWL): prioritaskan kata akademik yang sering muncul — analyze, significant, consist, derive, approach, evident, concept, factor, method, occur." ],
        example: "Tahu root 'spect' (melihat) + prefiks → inSPECT (memeriksa), reSPECT (kembali melihat = menghargai), proSPECT (melihat ke depan = prospek), SPECTator (penonton). Satu akar membuka banyak kata." },
      { h: "Cara meningkatkan vocabulary (langkah nyata)",
        body: "Vocabulary tumbuh dari paparan berulang + pengolahan aktif, bukan dihafal sekali duduk.",
        points: [
          "Extensive reading: baca artikel berbahasa Inggris tiap hari (berita, sains populer, abstrak jurnal). Konteks membuat kata melekat.",
          "Catat kata baru dalam KALIMAT, bukan kata tunggal — tulis arti + 1 contoh pemakaian sendiri.",
          "Spaced repetition: ulang kata pada interval makin panjang (1 hari, 3 hari, 1 minggu). Kartu Anki/flashcard sangat membantu.",
          "Belajar per word family & per akar kata, bukan kata acak — sekali belajar dapat banyak.",
          "Pakai kata baru secara aktif: tulis kalimat, ucapkan, atau gunakan saat menjawab latihan.",
          "Target terukur: 10 kata akademik/hari = ~300/bulan. Konsisten lebih penting daripada banyak sekaligus." ] },
      { h: "Cara meningkatkan grammar & reading",
        points: [
          "Pelajari SATU topik grammar/hari (mis. hari ini 'present perfect'), lalu kerjakan 10–20 soal khusus topik itu.",
          "Bedah kalimat: tandai subjek, kata kerja, dan klausa — latih sampai otomatis melihat strukturnya.",
          "Active reading: tiap paragraf, rumuskan ide pokoknya dengan kata sendiri sebelum lanjut.",
          "Latihan dengan timer (timed practice) agar terbiasa kecepatan ujian; setelahnya ANALISIS kesalahan — di situ belajar sesungguhnya.",
          "Bangun 'telinga' bahasa: tonton film/video berbahasa Inggris dengan subtitle Inggris untuk memperkuat pola alami." ] },
      { h: "Rencana belajar 4 minggu (contoh)",
        points: [
          "Minggu 1 — Fondasi: parts of speech + tenses dasar. Mulai 10 kata AWL/hari.",
          "Minggu 2 — Structure: agreement, articles, prepositions, paralelisme + latihan per topik.",
          "Minggu 3 — Lanjutan: clauses, conditionals, passive, comparison + reading 1 teks/hari.",
          "Minggu 4 — Simulasi: kerjakan tryout penuh ber-timer, analisis kesalahan, ulang kata yang masih lemah." ] },
    ],
    topics: [
      { h: "Tenses & Verb Forms", points: [
        "Cocokkan kata kerja dengan PENANDA WAKTU: 'yesterday/ago' → past; 'since/for + now' → present perfect; 'by + waktu depan' → future perfect.",
        "Present perfect (have/has + V3) = aksi lampau yang relevan/berlanjut ke kini. Past simple = selesai dan terikat waktu lampau.",
        "Setelah modal (will, can, must) selalu pakai V1; setelah 'to' umumnya V1 (infinitive).",
        "Perhatikan kalimat pasif: be + V3 ('the report was written'), bukan V2." ],
        example: "Pilih bentuk: 'By next June, she ___ here for ten years.'\nPenanda 'by + waktu depan' + durasi → Future Perfect.\nJawaban: 'will have worked'." },
      { h: "Subject-Verb Agreement", points: [
        "Verb mengikuti SUBJEK inti, bukan kata yang menempel di belakangnya: 'The box of tools IS heavy.'",
        "Frasa penyela (of…, with…, as well as…) tidak mengubah jumlah subjek.",
        "'The number of …' = tunggal (is); 'A number of …' = jamak (are).",
        "Subjek dengan 'each/every/either/neither' → tunggal; 'both/several/many' → jamak." ],
        example: "Pilih: 'The number of applicants ___ rising each year.'\n'The number of' = tunggal → 'is'.\nBandingkan: 'A number of applicants ARE waiting' (jamak)." },
      { h: "Articles & Quantifiers", points: [
        "Countable jamak → few/fewer/many; uncountable → little/less/much.",
        "'little/few' (tanpa a) = nyaris tidak ada (nada NEGATIF); 'a little/a few' = ada sedikit (nada POSITIF).",
        "'a' sebelum bunyi konsonan, 'an' sebelum bunyi vokal (an hour — bunyi vokal; a university — bunyi 'yu').",
        "'the' untuk benda spesifik/sudah disebut; tanpa artikel untuk makna umum jamak/uncountable." ],
        example: "'The committee may take ___ more time to decide.'\n'Time' uncountable & bernada positif (masih ada sedikit waktu) → 'a little'." },
      { h: "Prepositions & Collocations", points: [
        "Banyak jawaban ditentukan pasangan tetap. Hafalkan: consistent WITH, depend ON, result IN, capable OF, interested IN, responsible FOR, similar TO, different FROM.",
        "Kata kerja + preposisi mengubah makna (look up/after/into) — kenali sebagai satu unit.",
        "Waktu: at (jam), on (hari/tanggal), in (bulan/tahun); tempat: at (titik), on (permukaan), in (ruang)." ],
        example: "'The results were not ___ with the hypothesis.'\nKolokasi tetap 'consistent with' (butuh adjektiva).\nJawaban: 'consistent' (bukan consist/consistence)." },
      { h: "Parallelism & Word Form", points: [
        "Unsur dalam satu daftar/perbandingan harus SEJAJAR bentuknya (semua -ing, atau semua infinitive, atau semua kata benda).",
        "Pilih bentuk kata (word form) sesuai fungsinya: subjek/objek → noun; menerangkan noun → adjective; menerangkan verb → adverb.",
        "Setelah preposisi, kata kerja jadi gerund (-ing): 'good at solving', 'before leaving'." ],
        example: "Salah: 'He is responsible for hiring, training, and to evaluate staff.'\nUnsur tak sejajar (to evaluate). Benar: '...hiring, training, and evaluating staff.'" },
      { h: "Conditionals (Pengandaian)", points: [
        "Type 1 (nyata/mungkin): If + present, … will + V1. ('If it rains, we will stay.')",
        "Type 2 (tidak nyata, kini): If + past, … would + V1. Gunakan 'were' untuk semua subjek ('If I WERE you…').",
        "Type 3 (penyesalan masa lalu): If + past perfect, … would have + V3.",
        "Perhatikan pergeseran: jenis pengandaian menentukan bentuk kata kerja di kedua klausa." ],
        example: "Type 3: 'If I ___ harder, I would have passed.'\nPola: If + had + V3.\nJawaban: 'had studied'." },
      { h: "Reading & Vocabulary in Context", points: [
        "Tentukan jenis soal dulu: main idea, detail, inference, reference (kata ganti merujuk apa), atau vocab-in-context.",
        "Vocab-in-context: abaikan arti kamus yang kamu hafal; pilih makna yang COCOK dengan kalimat sekitarnya.",
        "Inference: jawaban harus bisa ditelusuri ke teks; tolak yang sekadar 'terdengar benar'.",
        "Kelola waktu: untuk teks panjang, baca pertanyaan → scan kata kunci → baca kalimat sekitar temuan." ],
        example: "Kalimat: 'The novel was a watershed, changing how critics viewed the genre.'\n'watershed' di sini = titik balik/momen penting (bukan arti harfiah 'batas aliran air'), karena konteks 'changing how…'." },
    ],
  },
};

/* Daftar pencapaian (badge). Tiap badge dicek setelah tryout selesai. */
const ACHIEVEMENTS = [
  { id: "first_try",       icon: "🎯", name: "Langkah Pertama", desc: "Selesaikan tryout pertamamu." },
  { id: "full_house",      icon: "✅", name: "Tuntas",          desc: "Jawab semua soal dalam satu tryout (tidak ada yang kosong)." },
  { id: "flawless",        icon: "✨", name: "Tanpa Cela",      desc: "Selesaikan tryout tanpa satu pun jawaban salah." },
  { id: "perfect_subject", icon: "💯", name: "Spesialis",       desc: "Raih nilai sempurna di salah satu mata uji." },
  { id: "high_scorer",     icon: "🏆", name: "Juara",           desc: "Capai skor ≥ 80% dalam satu tryout." },
  { id: "sharp_shooter",   icon: "🎓", name: "Nyaris Sempurna", desc: "Capai skor ≥ 95% dalam satu tryout." },
  { id: "new_record",      icon: "📈", name: "Rekor Baru",      desc: "Pecahkan rekor skor tertinggimu di sebuah paket." },
  { id: "persistent",      icon: "🔥", name: "Gigih",           desc: "Selesaikan total 5 tryout." },
  { id: "marathon",        icon: "🏃", name: "Maraton",         desc: "Selesaikan total 10 tryout." },
];

/* ---------- Data layer ---------- */
function loadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeStore(JSON.parse(raw));
  } catch (e) { /* ignore */ }
  return normalizeStore(seedStore());
}
function saveStore() {
  store._updatedAt = Date.now();
  const rooms = store.settings && store.settings.rooms; // buang entri ruangan kosong (efek baca roomSettings)
  if (rooms) Object.keys(rooms).forEach(k => { if (rooms[k] && !Object.keys(rooms[k]).length) delete rooms[k]; });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    schedulePush();   // sinkron ke server jika sedang login
    return true;
  } catch (e) {
    // Umumnya QuotaExceededError — mis. gambar besar / data URI atau soal terlalu banyak.
    toast("⚠️ Penyimpanan penuh — perubahan terbaru mungkin tidak tersimpan. Kurangi gambar besar, atau Export lalu hapus sebagian data.");
    return false;
  }
}

/* ---- Progress tryout berjalan (tahan reload / tab tertutup tak sengaja) ---- */
function persistExam() {
  if (!examState) return;
  try { localStorage.setItem(EXAM_KEY, JSON.stringify(examState)); } catch (e) { /* abaikan */ }
}
function clearExam() {
  try { localStorage.removeItem(EXAM_KEY); } catch (e) { /* abaikan */ }
}
function tryRestoreExam() {
  try {
    const raw = localStorage.getItem(EXAM_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.sections) || saved.sections.length === 0) { clearExam(); return false; }
    saved.sections.forEach(sec => {
      if (!Array.isArray(sec.timeSpent) || sec.timeSpent.length !== sec.questions.length)
        sec.timeSpent = new Array(sec.questions.length).fill(0);
    });
    examState = saved;
    return true;
  } catch (e) { clearExam(); return false; }
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function normalizeStore(s) {
  s.packages = s.packages || [];
  s.questions = s.questions || [];
  s.records = s.records || {};       // rekor & riwayat per paket, keyed by pkgId
  s.achievements = s.achievements || {};  // { achievementId: timestamp terbuka }
  s.qstats = s.qstats || {};         // statistik per soal: { seen, correct, wrong, empty, lastResult, lastSeen, timeMs }
  s.bookmarks = s.bookmarks || {};   // soal ditandai: { qId: timestamp }
  s.practiceLog = s.practiceLog || []; // timestamp tiap sesi latihan (untuk streak)
  s.daily = s.daily || {};            // jumlah soal dijawab per hari: { "YYYY-M-D": n } (untuk target harian)
  s.dailyMs = s.dailyMs || {};        // total waktu belajar per hari (ms): untuk target harian berbasis menit
  s.qnotes = s.qnotes || {};          // catatan refleksi per soal (jurnal kesalahan): { qId: teks }
  s.reports = s.reports || {};        // soal dilaporkan user untuk QA admin: { qId: { reason, ts } }
  s.settings = s.settings || {};
  if (s.settings.calibrate == null) s.settings.calibrate = true; // mode rating keyakinan
  if (s.settings.dailyGoal == null) s.settings.dailyGoal = 20;   // target soal per hari
  if (s.settings.dailyGoalType == null) s.settings.dailyGoalType = "count"; // "count" (soal) | "minutes" (menit)
  if (s.settings.dailyGoalMin == null) s.settings.dailyGoalMin = 15;        // target menit per hari
  if (s.settings.activeProgram == null) s.settings.activeProgram = "";      // ruangan (program) aktif; "" = tampilkan Lobi
  s.calib = s.calib || { sure: { n: 0, correct: 0 }, unsure: { n: 0, correct: 0 }, guess: { n: 0, correct: 0 } };
  s.calibByRoom = s.calibByRoom || {}; // kalibrasi keyakinan per ruangan; s.calib tetap = gabungan (dipakai bot lama)
  if (!s.settings.rooms || typeof s.settings.rooms !== "object") s.settings.rooms = {}; // target & tanggal ujian per ruangan
  if (!s.settings.roomsMigrated) { // migrasi sekali: data global lama milik ruangan SIMAK UI Pascasarjana
    const legacy = "SIMAK UI Pascasarjana";
    const r = s.settings.rooms[legacy] = s.settings.rooms[legacy] || {};
    if (r.targetScore == null && s.settings.targetScore != null) r.targetScore = s.settings.targetScore;
    if (!r.examDate && s.settings.examDate) r.examDate = s.settings.examDate;
    if (!s.calibByRoom[legacy] && (s.calib.sure.n + s.calib.unsure.n + s.calib.guess.n) > 0) s.calibByRoom[legacy] = JSON.parse(JSON.stringify(s.calib));
    s.settings.roomsMigrated = true;
  }
  if (s._updatedAt == null) s._updatedAt = 0; // penanda versi untuk sinkron antar perangkat
  s.packages.forEach(p => {
    if (p.program == null) p.program = ""; // "" = belum dikategorikan (tampil sebagai "Lainnya")
    if (!p.mode) p.mode = "sections";
    if (p.durationMin == null) p.durationMin = 90;
    if (!p.sectionMinutes) p.sectionMinutes = {};
    if (p.shuffleQuestions == null) p.shuffleQuestions = true;
    if (p.shuffleOptions == null) p.shuffleOptions = true;
  });
  s.questions.forEach(q => { // sub-topik & kesulitan: default aman untuk soal lama
    if (q.subtopic == null) q.subtopic = "";
    if (q.difficulty !== 1 && q.difficulty !== 2 && q.difficulty !== 3) q.difficulty = null;
  });
  Object.values(s.qstats).forEach(migrateSrs); // beri jadwal SRS pada data lama
  return s;
}

/* Merapikan data hasil import yang ditulis tangan:
   - buat id paket/soal jika kosong
   - tautkan soal ke paket pertama jika packageId kosong/tak cocok
   - pastikan answer berupa angka 0–4 (mendukung "A".."E" juga) */
function prepareImported(data) {
  if (!data || !Array.isArray(data.packages) || !Array.isArray(data.questions))
    throw new Error("format");
  data.packages.forEach(p => { if (!p.id) p.id = uid(); });
  const ids = data.packages.map(p => p.id);
  const fallback = ids[0];
  data.questions.forEach(q => {
    if (!q.id) q.id = uid();
    if (!q.packageId || !ids.includes(q.packageId)) q.packageId = fallback;
    if (typeof q.answer === "string") {
      const k = OPT_KEYS.indexOf(q.answer.trim().toUpperCase());
      q.answer = k >= 0 ? k : parseInt(q.answer);
    }
    if (!Number.isInteger(q.answer)) q.answer = 0;
    if (!Array.isArray(q.options)) q.options = [];
    if (q.image == null) q.image = "";
    if (q.subject == null) q.subject = "";
    if (q.subtopic == null) q.subtopic = ""; // sub-topik dalam mata uji (opsional, "" = Umum/belum ditandai)
    if (q.difficulty !== 1 && q.difficulty !== 2 && q.difficulty !== 3) q.difficulty = null; // level kesulitan (null = belum ditandai)
    if (q.pembahasan == null) q.pembahasan = "";
    if (!Array.isArray(q.optExplain)) q.optExplain = []; // penjelasan per pilihan (kenapa salah)
    if (!Array.isArray(q.steps)) q.steps = []; // pembahasan langkah-demi-langkah (opsional)
    if (q.noShuffle != null) q.noShuffle = !!q.noShuffle; // urutan opsi tetap (Written Expression, "Semua benar")
  });
  return normalizeStore(data);
}

function seedStore() {
  const pkgId = uid();
  const toeflId = uid(), sbmptnId = uid(), ukmppdId = uid();
  return {
    packages: [{
      id: pkgId, name: "Tryout SIMAK UI PPDS 2026 — TPA & Bahasa Inggris",
      program: "SIMAK UI Pascasarjana",
      mode: "sections", durationMin: 150,
      sectionMinutes: { "Kemampuan Verbal": 30, "Kemampuan Kuantitatif": 30, "Kemampuan Penalaran": 30, "Bahasa Inggris": 60 },
      shuffleQuestions: true, shuffleOptions: true, createdAt: Date.now(),
    }, {
      id: toeflId, name: "Contoh Tryout TOEFL ITP — Structure & Reading",
      program: "TOEFL",
      mode: "sections", durationMin: 50,
      sectionMinutes: { "Structure & Written Expression": 25, "Reading Comprehension": 25 },
      shuffleQuestions: true, shuffleOptions: true, createdAt: Date.now(),
    }, {
      id: sbmptnId, name: "Contoh Tryout SBMPTN (UTBK) — TPS",
      program: "SBMPTN",
      mode: "sections", durationMin: 45,
      sectionMinutes: { "Penalaran Umum": 15, "Pengetahuan Kuantitatif": 20, "Pemahaman Bacaan dan Menulis": 10 },
      shuffleQuestions: true, shuffleOptions: true, createdAt: Date.now(),
    }, {
      id: ukmppdId, name: "Contoh Tryout UKMPPD — Ilmu Klinik",
      program: "UKMPPD (Dokter)",
      mode: "sections", durationMin: 40,
      sectionMinutes: { "Ilmu Penyakit Dalam": 15, "Ilmu Kesehatan Anak": 10, "Kardiologi": 15 },
      shuffleQuestions: true, shuffleOptions: true, createdAt: Date.now(),
    }],
    questions: [
      // ----- TPA: Kemampuan Verbal -----
      { id: uid(), packageId: pkgId, subject: "Kemampuan Verbal", subtopic: "Sinonim (Padanan Kata)", difficulty: 1,
        text: "Sinonim kata KONVERGEN adalah ...", image: "",
        options: ["Memusat", "Menyebar", "Melebar", "Berbeda", "Bercabang"], answer: 0,
        optExplain: ["Tepat — konvergen = mengumpul ke satu titik.", "Ini justru makna DIVERGEN, lawan katanya.", "Sama arah dengan 'menyebar' — menjauh dari satu titik.", "Terlalu umum; tidak menangkap arti 'memusat'.", "Bercabang = memencar, kebalikan dari konvergen."],
        pembahasan: "Konvergen berarti menuju satu titik pertemuan / memusat. Lawan katanya divergen (menyebar)." },
      { id: uid(), packageId: pkgId, subject: "Kemampuan Verbal", subtopic: "Analogi (Padanan Hubungan)", difficulty: 2,
        text: "DOKTER : STETOSKOP = PELUKIS : ...", image: "",
        options: ["Kanvas", "Warna", "Kuas", "Galeri", "Lukisan"], answer: 2,
        pembahasan: "Stetoskop adalah alat kerja utama dokter; alat kerja utama pelukis adalah kuas." },
      // ----- TPA: Kemampuan Kuantitatif -----
      { id: uid(), packageId: pkgId, subject: "Kemampuan Kuantitatif", subtopic: "Deret Angka & Pola", difficulty: 1,
        text: "Suku berikutnya dari deret 3, 6, 12, 24, ... adalah ...", image: "",
        options: ["30", "36", "42", "48", "54"], answer: 3,
        pembahasan: "Setiap suku dikali 2: 24 × 2 = 48." },
      { id: uid(), packageId: pkgId, subject: "Kemampuan Kuantitatif", subtopic: "Rata-rata & Statistik", difficulty: 2,
        text: "Jika rata-rata 5 bilangan adalah 14, dan satu bilangan dihapus sehingga rata-ratanya menjadi 12, maka bilangan yang dihapus adalah ...", image: "",
        options: ["18", "20", "22", "24", "26"], answer: 2,
        pembahasan: "Jumlah 5 bilangan $= 5 \\times 14 = 70$. Jumlah 4 bilangan $= 4 \\times 12 = 48$. Bilangan yang dihapus $= 70 - 48 = 22$." },
      { id: uid(), packageId: pkgId, subject: "Kemampuan Kuantitatif", subtopic: "Pecahan, Persen & Rasio", difficulty: 1,
        text: "Hasil dari $\\frac{3}{4} + \\frac{1}{6}$ adalah ...", image: "",
        options: ["$\\frac{11}{12}$", "$\\frac{4}{10}$", "$\\frac{5}{6}$", "$\\frac{7}{12}$", "$1$"], answer: 0,
        pembahasan: "Samakan penyebut ke 12: $\\frac{3}{4} = \\frac{9}{12}$ dan $\\frac{1}{6} = \\frac{2}{12}$. Jumlahnya $\\frac{9}{12} + \\frac{2}{12} = \\frac{11}{12}$." },
      { id: uid(), packageId: pkgId, subject: "Kemampuan Kuantitatif", subtopic: "Aljabar & Soal Cerita", difficulty: 3,
        text: "Jika $x^2 = 144$ dan $x > 0$, maka nilai $\\sqrt{x} \\times 3$ adalah ...", image: "",
        options: ["$36$", "$\\sqrt{12}$", "$3\\sqrt{12}$", "$12$", "$4\\sqrt{3}$"], answer: 2,
        pembahasan: "Dari $x^2 = 144$ dan $x>0$ diperoleh $x = 12$. Maka $\\sqrt{x} \\times 3 = 3\\sqrt{12}$." },
      // ----- TPA: Kemampuan Penalaran -----
      { id: uid(), packageId: pkgId, subject: "Kemampuan Penalaran", subtopic: "Silogisme Kategoris", difficulty: 2,
        text: "Semua dokter spesialis pernah menjadi dokter umum. Sebagian dokter umum mengambil PPDS. Kesimpulan yang PASTI benar adalah ...", image: "",
        options: [
          "Semua dokter umum menjadi spesialis",
          "Sebagian dokter umum berpotensi menjadi spesialis",
          "Tidak ada dokter umum yang menjadi spesialis",
          "Semua yang mengambil PPDS adalah spesialis",
          "Dokter spesialis tidak pernah menjadi dokter umum",
        ], answer: 1,
        pembahasan: "Hanya pernyataan B yang konsisten dengan premis; opsi lain overgeneralisasi atau bertentangan dengan premis." },
      // ----- Bahasa Inggris -----
      { id: uid(), packageId: pkgId, subject: "Bahasa Inggris", subtopic: "Articles & Quantifiers", difficulty: 2,
        text: "The committee has not yet reached a decision, and it may take ___ more time to do so.\n\nChoose the best option to complete the sentence.", image: "",
        options: ["little", "few", "a little", "a few", "fewer"], answer: 2,
        pembahasan: "'Time' adalah kata benda tak terhitung dan kalimatnya bermakna positif, sehingga dipakai 'a little'." },
      { id: uid(), packageId: pkgId, subject: "Bahasa Inggris", subtopic: "Parallelism & Word Form", difficulty: 2,
        text: "The patient's symptoms were ___ with the initial diagnosis, so no further tests were ordered.\n\nChoose the best word.", image: "",
        options: ["consistent", "consist", "consistence", "consisting", "consisted"], answer: 0,
        pembahasan: "'be consistent with' = sesuai/selaras dengan. Bentuk yang tepat adalah adjektiva 'consistent'." },

      // ===================== TOEFL ITP =====================
      // ----- Structure & Written Expression -----
      { id: uid(), packageId: toeflId, subject: "Structure & Written Expression", subtopic: "Subject–Verb Agreement", difficulty: 2,
        text: "Each of the students in the advanced class ___ required to submit a research proposal.\n\nChoose the option that best completes the sentence.", image: "",
        options: ["is", "are", "being", "have been"], answer: 0,
        pembahasan: "Subjek 'Each of the students' bersifat tunggal (each), sehingga verba tunggal 'is' yang tepat." },
      { id: uid(), packageId: toeflId, subject: "Structure & Written Expression", subtopic: "Error Identification", difficulty: 2,
        text: "The number of applicants (A) have (B) increased significantly (C) over the past decade (D).\n\nIdentify the underlined part that is incorrect.", image: "",
        options: ["(A) The number of", "(B) have", "(C) significantly", "(D) over the past decade"], answer: 1,
        pembahasan: "'The number of' menuntut verba tunggal → seharusnya 'has', bukan 'have'." },
      { id: uid(), packageId: toeflId, subject: "Structure & Written Expression", subtopic: "Reduced Clauses", difficulty: 3,
        text: "___ the lecture, the students asked several thoughtful questions.\n\nChoose the best option.", image: "",
        options: ["After listening to", "After they listened", "They listened to", "Listened to"], answer: 0,
        pembahasan: "Frasa pereduksi yang gramatikal adalah 'After listening to' (klausa direduksi menjadi frasa -ing)." },
      // ----- Reading Comprehension -----
      { id: uid(), packageId: toeflId, subject: "Reading Comprehension", subtopic: "Vocabulary in Context", difficulty: 2,
        text: "Coral reefs are remarkably diverse ecosystems, yet they are extremely fragile and vulnerable to even slight changes in water temperature.\n\nThe word \"fragile\" is closest in meaning to ___.", image: "",
        options: ["delicate", "colorful", "ancient", "enormous"], answer: 0,
        pembahasan: "'Fragile' = mudah rusak/rapuh, paling dekat dengan 'delicate'." },
      { id: uid(), packageId: toeflId, subject: "Reading Comprehension", subtopic: "Main Idea & Inference", difficulty: 2,
        text: "Coral reefs are remarkably diverse ecosystems, yet they are extremely fragile and vulnerable to even slight changes in water temperature.\n\nIt can be inferred from the passage that coral reefs ___.", image: "",
        options: ["can be harmed by small environmental changes", "are the largest ecosystems on Earth", "thrive in cold water only", "are not affected by temperature"], answer: 0,
        pembahasan: "Teks menyebut reef rentan terhadap perubahan suhu kecil, sehingga simpulan yang tepat: perubahan lingkungan kecil pun dapat merusaknya." },

      // ===================== SBMPTN (UTBK) — TPS =====================
      // ----- Penalaran Umum -----
      { id: uid(), packageId: sbmptnId, subject: "Penalaran Umum", subtopic: "Silogisme", difficulty: 2,
        text: "Semua siswa yang lulus seleksi mengikuti pembekalan. Sebagian peserta pembekalan mendapat beasiswa. Simpulan yang PASTI benar adalah ...", image: "",
        options: [
          "Semua siswa yang lulus seleksi mendapat beasiswa",
          "Sebagian siswa yang lulus seleksi mungkin mendapat beasiswa",
          "Semua penerima beasiswa lulus seleksi",
          "Tidak ada penerima beasiswa yang lulus seleksi",
          "Semua peserta pembekalan lulus seleksi",
        ], answer: 1,
        pembahasan: "Hanya pernyataan yang tidak melakukan overgeneralisasi yang pasti benar." },
      { id: uid(), packageId: sbmptnId, subject: "Penalaran Umum", subtopic: "Pola Bilangan", difficulty: 1,
        text: "Suku berikutnya dari deret 4, 9, 16, 25, ... adalah ...", image: "",
        options: ["30", "32", "36", "40", "49"], answer: 2,
        pembahasan: "Deret kuadrat: $2^2,3^2,4^2,5^2$, jadi berikutnya $6^2=36$." },
      // ----- Pengetahuan Kuantitatif -----
      { id: uid(), packageId: sbmptnId, subject: "Pengetahuan Kuantitatif", subtopic: "Aljabar", difficulty: 2,
        text: "Jika $2x + 3 = 11$, maka nilai dari $5x - 4$ adalah ...", image: "",
        options: ["12", "16", "18", "21", "24"], answer: 1,
        pembahasan: "Dari $2x+3=11$ diperoleh $x=4$. Maka $5x-4 = 20-4 = 16$." },
      { id: uid(), packageId: sbmptnId, subject: "Pengetahuan Kuantitatif", subtopic: "Persen & Perbandingan", difficulty: 2,
        text: "Sebuah toko menaikkan harga 25%, lalu memberi diskon 20% dari harga baru. Dibanding harga awal, harga akhir ...", image: "",
        options: ["naik 5%", "tetap sama", "turun 5%", "naik 10%", "turun 10%"], answer: 1,
        pembahasan: "Harga akhir $= 1{,}25 \\times 0{,}80 = 1{,}00$ dari harga awal, jadi tidak berubah." },
      // ----- Pemahaman Bacaan dan Menulis -----
      { id: uid(), packageId: sbmptnId, subject: "Pemahaman Bacaan dan Menulis", subtopic: "Kalimat Efektif", difficulty: 2,
        text: "Kalimat berikut yang paling efektif adalah ...", image: "",
        options: [
          "Para hadirin sekalian dimohon untuk berdiri.",
          "Hadirin dimohon berdiri.",
          "Kepada para hadirin sekalian dimohonkan agar supaya berdiri.",
          "Untuk para hadirin semuanya dimohon berdiri.",
          "Hadirin sekalian semua dimohon untuk berdiri.",
        ], answer: 1,
        pembahasan: "'Hadirin' sudah jamak, sehingga 'para/sekalian/semua' mubazir. Kalimat paling efektif: 'Hadirin dimohon berdiri.'" },

      // ===================== UKMPPD — Ilmu Klinik =====================
      // ----- Ilmu Penyakit Dalam -----
      { id: uid(), packageId: ukmppdId, subject: "Ilmu Penyakit Dalam", subtopic: "Endokrin", difficulty: 2,
        text: "Laki-laki 52 tahun datang dengan poliuria, polidipsia, dan penurunan berat badan. GDP 210 mg/dL dan GD2PP 320 mg/dL. Diagnosis yang paling tepat adalah ...", image: "",
        options: ["Diabetes melitus tipe 2", "Diabetes insipidus", "Hipertiroid", "Sindrom nefrotik", "Infeksi saluran kemih"], answer: 0,
        pembahasan: "Trias klasik (poliuria, polidipsia, BB turun) dengan GDP ≥126 dan GD2PP ≥200 menegakkan DM tipe 2." },
      { id: uid(), packageId: ukmppdId, subject: "Ilmu Penyakit Dalam", subtopic: "Gastroenterologi", difficulty: 2,
        text: "Pasien dengan nyeri ulu hati yang membaik setelah makan dan memburuk saat lapar, paling mungkin mengalami ...", image: "",
        options: ["Ulkus duodenum", "Ulkus gaster", "Pankreatitis akut", "Kolesistitis", "GERD"], answer: 0,
        pembahasan: "Nyeri yang mereda dengan makan dan timbul saat lapar khas untuk ulkus duodenum." },
      // ----- Ilmu Kesehatan Anak -----
      { id: uid(), packageId: ukmppdId, subject: "Ilmu Kesehatan Anak", subtopic: "Respirologi", difficulty: 2,
        text: "Anak 2 tahun demam, batuk menggonggong, dan stridor inspiratoir. Diagnosis yang paling mungkin adalah ...", image: "",
        options: ["Croup (laringotrakeobronkitis)", "Bronkiolitis", "Asma", "Pneumonia lobaris", "Epiglotitis"], answer: 0,
        pembahasan: "Batuk menggonggong (barking cough) + stridor inspiratoir pada balita khas untuk croup." },
      // ----- Kardiologi -----
      { id: uid(), packageId: ukmppdId, subject: "Kardiologi", subtopic: "Kegawatan", difficulty: 3,
        text: "Laki-laki 60 tahun nyeri dada menjalar ke lengan kiri sejak 30 menit, EKG menunjukkan elevasi segmen ST di sadapan II, III, aVF. Diagnosis yang paling tepat adalah ...", image: "",
        options: ["STEMI inferior", "STEMI anterior", "NSTEMI", "Perikarditis", "Angina pektoris stabil"], answer: 0,
        pembahasan: "Elevasi ST di II, III, aVF menandakan infark dinding inferior → STEMI inferior." },
    ],
  };
}

let store = loadStore();

/* ---------- Helpers ---------- */
function $(sel, root = document) { return root.querySelector(sel); }
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  (Array.isArray(children) ? children : [children]).forEach(c => {
    if (c == null) return;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  });
  return node;
}
/* ---------- Ikon garis (P2-4) ----------
   Emoji di teks antarmuka diganti ikon SVG Lucide (public/icons.js) secara terpusat lewat
   MutationObserver, jadi kode render tetap boleh menulis "🔖 Simpan". Isi soal/pembahasan
   dan emoji perayaan (tak ada di peta) tidak disentuh. Bot Telegram tetap memakai emoji. */
const ICON_SKIP = ".q-text, .choice .txt, .passage, .pembahasan, .steps-block, .transcript, .opt-explain, .rq-preview, " +
  "textarea, input, script, style, svg, pre, code, .keep-emoji, [contenteditable]";
const EMOJI_RE = window.TSIcons ? new RegExp("(?:" + Object.keys(TSIcons.emoji).sort((a, b) => b.length - a.length)
  .map(e => e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\uFE0F?", "gu") : null;
function svgIcon(name, cls = "ico") {
  const p = window.TSIcons && TSIcons.paths[name];
  if (!p) return null;
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", class: cls, "aria-hidden": "true", focusable: "false", fill: "none",
    stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })) s.setAttribute(k, v);
  s.innerHTML = p;
  return s;
}
function iconizeText(t) {
  const str = t.nodeValue;
  if (!str || !EMOJI_RE.test(str)) return;
  EMOJI_RE.lastIndex = 0;
  const parent = t.parentNode;
  if (!parent) return;
  if (parent.nodeName === "OPTION" || parent.nodeName === "TITLE") { t.nodeValue = str.replace(EMOJI_RE, "").replace(/^\s+/, ""); return; }
  const frag = document.createDocumentFragment();
  let last = 0;
  str.replace(EMOJI_RE, (m, off) => {
    if (off > last) frag.appendChild(document.createTextNode(str.slice(last, off)));
    const name = TSIcons.emoji[m] || TSIcons.emoji[m.replace(/\uFE0F$/, "")];
    frag.appendChild(svgIcon(name) || document.createTextNode(m));
    last = off + m.length;
    return m;
  });
  if (last < str.length) frag.appendChild(document.createTextNode(str.slice(last)));
  parent.replaceChild(frag, t);
}
function iconize(root) {
  if (!EMOJI_RE || !root) return;
  if (root.nodeType === 3) { const pe = root.parentElement; if (pe && !pe.closest(ICON_SKIP)) iconizeText(root); return; }
  if (root.nodeType !== 1 || root.closest(ICON_SKIP)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.nodeType === 1 ? (n.matches(ICON_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT,
  });
  const texts = [];
  while (w.nextNode()) texts.push(w.currentNode);
  texts.forEach(iconizeText);
}
if (EMOJI_RE) {
  new MutationObserver(muts => {
    for (const m of muts) { if (m.type === "characterData") iconize(m.target); else m.addedNodes.forEach(iconize); }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  iconize(document.body);
}

/* Angka skor yang "hidup": naik dari 0 ke nilai akhir saat hasil muncul.
   Menghormati prefers-reduced-motion (langsung tampilkan nilai final). */
function bigCount(value, suffix = "") {
  const node = el("div", { class: "big" }, "");
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) { node.textContent = String(value) + suffix; return node; }
  node.textContent = "0" + suffix;
  const dur = 900, t0 = performance.now();
  function step(now) {
    const p = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
    node.textContent = Math.round(value * eased) + suffix;
    if (p < 1) requestAnimationFrame(step);
    else node.textContent = String(value) + suffix;
  }
  requestAnimationFrame(step);
  return node;
}
function questionsOf(pkgId) { return store.questions.filter(q => q.packageId === pkgId); }
function pkgById(id) { return store.packages.find(p => p.id === id); }

/* ---------- Ruangan aktif (scoping per program) ----------
   activeProgram = program yang sedang dibuka. "" = belum memilih (tampilkan Lobi).
   Semua permukaan belajar (Beranda, Latihan, Statistik, Materi, Bank) membaca
   roomPackages()/roomQuestions() agar hanya menampilkan isi ruangan tsb. */
function activeProgram() { return (store.settings && store.settings.activeProgram) || ""; }
function setActiveProgram(prog) { store.settings.activeProgram = prog || ""; saveStore(); }
function roomPackages() { const ap = activeProgram(); return ap ? store.packages.filter(p => programOf(p) === ap) : store.packages; }
function roomPkgIds() { return new Set(roomPackages().map(p => p.id)); }
function roomQuestions() { const ids = roomPkgIds(); return store.questions.filter(q => ids.has(q.packageId)); }
// Daftar program yang benar-benar punya paket (untuk Lobi & switcher).
function availablePrograms() {
  const out = [];
  PROGRAMS.concat([PROGRAM_OTHER]).forEach(pr => { if (store.packages.some(p => programOf(p) === pr)) out.push(pr); });
  return out;
}
function subjectsOf(pkgId) {
  const order = [];
  questionsOf(pkgId).forEach(q => { const s = q.subject || "Lainnya"; if (!order.includes(s)) order.push(s); });
  const pkg = pkgById(pkgId);
  return sortSections(order, pkg && pkg.sectionOrder);
}
// Daftar sub-topik untuk sebuah mata uji = judul topik di materi (satu sumber kebenaran).
// Mata uji tanpa materi bawaan → [] (editor jatuh ke input teks bebas).
function subtopicsOf(subject) {
  const m = MATERI[subject];
  return m && Array.isArray(m.topics) ? m.topics.map(t => t.h) : [];
}
// Saran sub-topik otomatis dari kata kunci pada teks soal (pra-isi dropdown; admin bisa ubah).
// Cocokkan kata kunci ke salah satu judul topik yang valid bagi mata uji ini.
const SUBTOPIC_HINTS = [
  [/\bsinonim|padanan kata|≈|setara makna/i, "Sinonim"],
  [/\bantonim|lawan kata|kebalikan/i, "Antonim"],
  [/\banalogi|:\s*\w+\s*=|berhubungan dengan|seperti hubungan/i, "Analogi"],
  [/\bpengelompokan|tidak termasuk|bukan kelompok|kecuali/i, "Pengelompokan"],
  [/\bderet|barisan|suku berikut|pola angka/i, "Deret"],
  [/\bpersen|pecahan|rasio|perbandingan|%/i, "Pecahan"],
  [/\brata-rata|median|modus|statistik/i, "Rata-rata"],
  [/\baljabar|persamaan|jika\s+x|nilai\s+x|soal cerita/i, "Aljabar"],
  [/\bkecepatan|jarak|tempuh|debit|lama kerja|bersama/i, "Kecepatan"],
  [/\bpeluang|probabilitas|kombinasi|permutasi|kemungkinan/i, "Peluang"],
  [/\bgeometri|luas|keliling|volume|sudut|segitiga/i, "Geometri"],
  [/\bjika.*maka|implikasi|proposisi/i, "Proposisi"],
  [/\bsilogisme|semua.*adalah|premis/i, "Silogisme"],
  [/\bsemua|sebagian|tidak ada|negasi|kuantor/i, "Kuantifikasi"],
  [/\burutan|posisi|duduk|jadwal|lebih tinggi|sebelah/i, "Penalaran Analitis"],
  [/\bhimpunan|diagram venn|irisan|gabungan/i, "Himpunan"],
  [/\btense|verb|past|present|future|had been|has been/i, "Tenses"],
  [/\bagreement|subject.?verb|do(es)? not agree/i, "Agreement"],
  [/\barticle|a\b.*an\b.*the|quantifier|much|many/i, "Articles"],
  [/\bpreposition|collocation|\bin\b.*\bon\b.*\bat\b/i, "Preposition"],
  [/\bparallel|word form|paralelisme/i, "Parallelism"],
  [/\bif\b.*would|conditional|pengandaian/i, "Conditional"],
  [/\breading|passage|bacaan|wacana|paragraf|in context/i, "Reading"],
];
function suggestSubtopic(subject, text) {
  const topics = subtopicsOf(subject);
  if (!topics.length || !text) return "";
  const s = String(text);
  for (const [re, key] of SUBTOPIC_HINTS) {
    if (!re.test(s)) continue;
    const hit = topics.find(t => t.toLowerCase().includes(key.toLowerCase()));
    if (hit) return hit;
  }
  return "";
}
// Chip kecil untuk menandai sub-topik & kesulitan soal di daftar (null bila belum ditandai).
function subtopicChip(q) { return q && q.subtopic ? el("span", { class: "tag sub-tag" }, q.subtopic) : null; }
function difficultyChip(q) { const d = q && DIFFICULTY[q.difficulty]; return d ? el("span", { class: "tag diff-tag" }, `${d.icon} ${d.label}`) : null; }
// Ajakan remediasi saat jawab salah: tautan langsung ke materi topik soal ini
// (deep-link ke sub-topik bila tertandai). null bila mata uji tak punya materi.
function remediationLink(q) {
  if (!q || !MATERI[q.subject]) return null;
  const hasTopic = q.subtopic && subtopicsOf(q.subject).includes(q.subtopic);
  return el("div", { class: "remediation" }, [
    el("span", { class: "rem-ic" }, "📘"),
    el("span", { class: "rem-txt" }, hasTopic ? `Perkuat topik: ${q.subtopic}` : `Perkuat: ${q.subject}`),
    el("button", { class: "btn sm", onclick: () => go("materi", hasTopic ? { subject: q.subject, topic: q.subtopic } : { subject: q.subject }) }, "Buka materi →"),
  ]);
}
function truncate(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n) + "…" : s; }
/* Huruf kunci jawaban seperti yang tampil di ujian: pilihan kosong difilter,
   jadi huruf dihitung dari posisi di antara pilihan yang terisi. */
function answerLetter(q) {
  const nonEmpty = q.options.map((_, i) => i).filter(i => String(q.options[i]).trim() !== "");
  const pos = nonEmpty.indexOf(q.answer);
  return OPT_KEYS[pos >= 0 ? pos : q.answer];
}
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function fmtTime(ms) {
  const m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}
function fmtDur(ms) {
  ms = Math.max(0, Math.round(ms));
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} dtk`;
  const m = Math.floor(s / 60), r = s % 60;
  if (m >= 60) { const h = Math.floor(m / 60), mm = m % 60; return mm ? `${h} jam ${mm} mnt` : `${h} jam`; }
  return r ? `${m} mnt ${r} dtk` : `${m} mnt`;
}

/* ---------- Statistik & latihan: helpers ---------- */
// Catat hasil pengerjaan satu soal (dipakai tryout & latihan).
// pickedOrig = indeks opsi ASLI yang dipilih (0-based) untuk analitik distraktor; null bila kosong.
function recordQStat(qId, outcome, timeMs, pickedOrig, conf) {
  if (!qId) return;
  const st = store.qstats[qId] || { seen: 0, correct: 0, wrong: 0, empty: 0, lastResult: null, lastSeen: 0, timeMs: 0 };
  st.seen++;
  st[outcome] = (st[outcome] || 0) + 1;
  st.lastResult = outcome;
  st.lastSeen = Date.now();
  st.timeMs += timeMs || 0;
  // Flag "yakin tapi salah" (high-confidence miss): miskonsepsi paling berbahaya —
  // ditandai agar diprioritaskan & diberi peringatan saat ditinjau (hypercorrection).
  if (outcome === "wrong" && conf === "sure") { st.hcFlag = true; st.hcMiss = (st.hcMiss || 0) + 1; }
  else if (outcome === "correct") { st.hcFlag = false; } // sudah pulih → lepas tanda
  if (pickedOrig != null && pickedOrig >= 0) { // hitung berapa kali tiap opsi dipilih (analitik distraktor)
    if (!Array.isArray(st.picks)) st.picks = [];
    st.picks[pickedOrig] = (st.picks[pickedOrig] || 0) + 1;
  }
  scheduleSrs(st, outcome);
  store.qstats[qId] = st;
  if (!store.daily) store.daily = {};
  if (!store.dailyMs) store.dailyMs = {};
  const dk = dayKey(Date.now());
  store.daily[dk] = (store.daily[dk] || 0) + 1;            // progres target harian (jumlah soal)
  store.dailyMs[dk] = (store.dailyMs[dk] || 0) + (timeMs || 0); // progres target harian (waktu)
}

// Kalibrasi keyakinan (metakognisi): cocokkan rasa yakin dengan kebenaran jawaban.
const CONF_META = { sure: { label: "Yakin", icon: "💪" }, unsure: { label: "Ragu", icon: "🤔" }, guess: { label: "Tebak", icon: "🎲" } };
function emptyCalib() { return { sure: { n: 0, correct: 0 }, unsure: { n: 0, correct: 0 }, guess: { n: 0, correct: 0 } }; }
function recordCalibration(conf, ok) {
  const c = store.calib && store.calib[conf];
  if (!c) return;
  c.n++; if (ok) c.correct++;
  const prog = activeProgram();
  if (prog) { // per ruangan: yakin di Bahasa Inggris ≠ yakin di Kuantitatif
    store.calibByRoom = store.calibByRoom || {};
    const rc = store.calibByRoom[prog] = store.calibByRoom[prog] || emptyCalib();
    rc[conf].n++; if (ok) rc[conf].correct++;
  }
}
// Kalibrasi ruangan aktif (tanpa ruangan → gabungan).
function roomCalib() {
  const prog = activeProgram();
  if (!prog) return store.calib;
  return (store.calibByRoom && store.calibByRoom[prog]) || emptyCalib();
}
// qstats yang soalnya ada di ruangan aktif.
function roomQStats() {
  const ids = new Set(roomQuestions().map(q => q.id));
  return Object.keys(store.qstats).filter(id => ids.has(id)).map(id => store.qstats[id]);
}
// Pengaturan per ruangan (target skor & tanggal ujian).
function roomSettings(prog = activeProgram()) {
  const all = store.settings.rooms = store.settings.rooms || {};
  return all[prog] = all[prog] || {};
}

/* ---------- Spaced repetition: penjadwalan review nyata (gaya SM-2 ringan) ----------
   Tiap soal menyimpan jadwal: ease (faktor kemudahan), reps (benar beruntun),
   interval (hari sampai review berikutnya), due (timestamp jatuh tempo).
   Benar  → interval membesar (1 hari → 3 hari → interval × ease) → due makin jauh.
   Salah/kosong → reset, jatuh tempo lagi hari ini agar segera diulang. */
function endOfToday() { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); }
function scheduleSrs(st, outcome) {
  st.ease = st.ease || 2.5;
  st.reps = st.reps || 0;
  st.interval = st.interval || 0;
  if (outcome === "correct") {
    st.reps += 1;
    if (st.reps === 1) st.interval = 1;
    else if (st.reps === 2) st.interval = 3;
    else st.interval = Math.max(1, Math.round(st.interval * st.ease));
    st.ease = Math.min(2.8, st.ease + 0.1);
    st.due = Date.now() + st.interval * SRS_DAY;
  } else { // wrong / empty → ulangi hari ini
    st.reps = 0;
    st.interval = 0;
    st.ease = Math.max(1.3, st.ease - (outcome === "wrong" ? 0.2 : 0.15));
    st.due = Date.now();
  }
}
// Migrasi data lama (qstats tanpa jadwal) → beri due awal yang masuk akal.
function migrateSrs(st) {
  if (st.due != null) return;
  st.ease = 2.5; st.reps = 0; st.interval = 0;
  if (st.lastResult === "correct" && st.correct > st.wrong) {
    st.reps = Math.min(4, st.correct - st.wrong);
    st.interval = st.reps >= 2 ? 3 : 1;
    st.due = (st.lastSeen || Date.now()) + st.interval * SRS_DAY;
  } else {
    st.due = Date.now(); // belum dikuasai → perlu diulang sekarang
  }
}
function isDue(qId) { const st = store.qstats[qId]; return !!(st && st.due != null && st.due <= endOfToday()); }
// Soal yang sudah pernah dikerjakan & jatuh tempo untuk diulang hari ini (terurut prioritas).
function dueQuestionIds(pkgId) {
  return roomQuestions()
    .filter(q => (!pkgId || q.packageId === pkgId) && isDue(q.id))
    .map(q => q.id)
    .sort((a, b) => srsPriority(b) - srsPriority(a));
}
// Soal yang belum pernah dikerjakan sama sekali.
function newQuestionIds(pkgId) {
  return roomQuestions()
    .filter(q => (!pkgId || q.packageId === pkgId) && !(store.qstats[q.id] && store.qstats[q.id].seen))
    .map(q => q.id);
}
// Perkiraan jumlah soal jatuh tempo beberapa hari ke depan (untuk grafik jadwal).
// Indeks 0 = hari ini (termasuk yang sudah lewat jatuh tempo), 1 = besok, dst.
function srsForecast(days = 7) {
  const out = [];
  const today = endOfToday();
  for (let i = 0; i < days; i++) {
    const upper = today + i * SRS_DAY;
    const lower = i === 0 ? -Infinity : today + (i - 1) * SRS_DAY;
    let n = 0;
    roomQuestions().forEach(q => {
      const st = store.qstats[q.id];
      if (st && st.due != null && st.due > lower && st.due <= upper) n++;
    });
    out.push(n);
  }
  return out;
}
function dayKey(ts) { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }
function activityDays() {
  const days = new Set();
  Object.values(store.records).forEach(r => (r.history || []).forEach(h => days.add(dayKey(h.date))));
  (store.practiceLog || []).forEach(ts => days.add(dayKey(ts)));
  return days;
}
function computeStreak() {
  const days = activityDays();
  if (!days.size) return 0;
  let streak = 0, graceUsed = false;
  const cur = new Date();
  // mulai dari hari ini; jika hari ini belum ada aktivitas, izinkan mulai dari kemarin
  if (!days.has(dayKey(cur.getTime()))) cur.setDate(cur.getDate() - 1);
  // Streak "ramah": satu hari bolong dimaafkan agar pengguna sibuk tak langsung kehilangan
  // momentum. Dua hari kosong beruntun tetap memutus streak.
  while (true) {
    if (days.has(dayKey(cur.getTime()))) { streak++; cur.setDate(cur.getDate() - 1); }
    else if (!graceUsed && streak > 0) {
      graceUsed = true; cur.setDate(cur.getDate() - 1); // lewati 1 hari bolong (tak dihitung)
      if (!days.has(dayKey(cur.getTime()))) break;      // dua hari kosong → streak putus
    } else break;
  }
  return streak;
}
// Peta id soal -> subject (untuk agregasi statistik per mata uji).
function qSubjectMap() {
  const m = {};
  roomQuestions().forEach(q => { m[q.id] = q.subject || "Lainnya"; });
  return m;
}
// Penguasaan per mata uji dari qstats: { subject, attempts, correct, accuracy, avgMs, qCount }
function subjectMastery() {
  const map = qSubjectMap();
  const agg = {};
  const qBySubj = {};
  roomQuestions().forEach(q => { const s = q.subject || "Lainnya"; qBySubj[s] = (qBySubj[s] || 0) + 1; });
  Object.entries(store.qstats).forEach(([qId, st]) => {
    const s = map[qId]; if (!s) return; // soal sudah dihapus
    const a = agg[s] || (agg[s] = { subject: s, attempts: 0, correct: 0, wrong: 0, empty: 0, timeMs: 0, answered: 0 });
    a.attempts += st.seen; a.correct += st.correct; a.wrong += st.wrong; a.empty += st.empty;
    a.timeMs += st.timeMs; a.answered += st.correct + st.wrong;
  });
  return Object.values(agg).map(a => ({
    ...a,
    qCount: qBySubj[a.subject] || 0,
    accuracy: a.answered > 0 ? Math.round((a.correct / a.answered) * 100) : null,
    avgMs: a.attempts > 0 ? a.timeMs / a.attempts : 0,
  }));
}
// Mata uji terlemah (akurasi terendah, sudah pernah dikerjakan) untuk weakness drill.
function weakestSubjects(limit = 3) {
  return subjectMastery()
    .filter(m => m.attempts > 0 && m.accuracy != null)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, limit)
    .map(m => m.subject);
}
const MIN_SUBTOPIC_ATTEMPTS = 3; // ambang "cukup data" agar akurasi per sub-topik bermakna
// Penguasaan per sub-topik di dalam satu mata uji, plus rincian per level kesulitan.
// { subtopic, answered, correct, accuracy, qCount, byDiff: {1:{a,c},2:{a,c},3:{a,c}} }
function subtopicMastery(subject) {
  const qBy = {}, qCount = {};
  roomQuestions().forEach(q => {
    if ((q.subject || "Lainnya") !== subject) return;
    qBy[q.id] = q;
    const k = q.subtopic || "Umum"; qCount[k] = (qCount[k] || 0) + 1;
  });
  const agg = {};
  Object.entries(store.qstats).forEach(([qId, st]) => {
    const q = qBy[qId]; if (!q) return;
    const k = q.subtopic || "Umum";
    const a = agg[k] || (agg[k] = { subtopic: k, answered: 0, correct: 0, byDiff: { 1: { a: 0, c: 0 }, 2: { a: 0, c: 0 }, 3: { a: 0, c: 0 } } });
    const ans = st.correct + st.wrong;
    a.answered += ans; a.correct += st.correct;
    if (q.difficulty) { a.byDiff[q.difficulty].a += ans; a.byDiff[q.difficulty].c += st.correct; }
  });
  return Object.values(agg).map(a => ({
    ...a, qCount: qCount[a.subtopic] || 0,
    accuracy: a.answered > 0 ? Math.round((a.correct / a.answered) * 100) : null,
  }));
}
// Tipe celah berbasis kesulitan: bedakan "fondasi" (gagal di soal mudah → baca materi)
// dari "naik level" (mudah/sedang lancar, jatuh di sulit → latih soal sulit).
// Mengembalikan null bila data per level belum cukup untuk menyimpulkan.
function subtopicGapKind(s) {
  const acc = (d) => s.byDiff[d].a >= MIN_SUBTOPIC_ATTEMPTS ? (s.byDiff[d].c / s.byDiff[d].a) * 100 : null;
  const easy = acc(1), mid = acc(2), hard = acc(3);
  const lowBase = [easy, mid].filter(v => v != null);
  if (lowBase.length && lowBase.every(v => v < 60)) return "foundation"; // gagal bahkan di mudah/sedang
  if ((easy == null || easy >= 70) && (mid == null || mid >= 60) && hard != null && hard < 60) return "stretch"; // siap naik level
  return null;
}
// Heatmap sub-topik untuk satu mata uji (dipakai di Statistik). null bila belum ada data tertandai.
function subtopicHeat(subject) {
  const withData = subtopicMastery(subject)
    .filter(s => s.subtopic !== "Umum" && s.answered >= MIN_SUBTOPIC_ATTEMPTS)
    .sort((a, b) => (a.accuracy ?? 999) - (b.accuracy ?? 999));
  if (!withData.length) return null;
  const chips = el("div", { class: "sth-chips" }, withData.map(s =>
    el("button", { class: "sth-chip " + accTone(s.accuracy), title: `${s.correct}/${s.answered} benar — klik untuk latih topik ini`,
      onclick: () => startPractice("subtopic", { subject, subtopic: s.subtopic, title: s.subtopic }) },
      `${s.subtopic} · ${s.accuracy}%`)));
  const wrap = el("div", { class: "subtopic-heat" }, [el("div", { class: "sth-label" }, "Per sub-topik"), chips]);

  const weakest = withData[0];
  if (weakest.accuracy != null && weakest.accuracy < 65) {
    const kind = subtopicGapKind(weakest);
    if (kind === "stretch") {
      wrap.appendChild(el("div", { class: "sth-insight" }, [
        el("span", {}, `🚀 ${weakest.subtopic}: dasar sudah oke, jatuhnya di soal sulit — latih level Sulit.`),
        el("button", { class: "btn sm", onclick: () => startPractice("subtopic", { subject, subtopic: weakest.subtopic, difficulty: 3, title: weakest.subtopic + " · Sulit" }) }, "🔴 Latih sulit"),
      ]));
    } else { // "foundation" atau tak cukup data per level → arahkan ke materi (aman & paling membantu)
      wrap.appendChild(el("div", { class: "sth-insight" }, [
        el("span", {}, kind === "foundation"
          ? `🧱 ${weakest.subtopic}: lemah di dasar — kuatkan konsepnya dulu.`
          : `🎯 ${weakest.subtopic} paling lemah (${weakest.accuracy}%).`),
        el("button", { class: "btn sm", onclick: () => go("materi", { subject, topic: weakest.subtopic }) }, "📘 Buka materi"),
      ]));
    }
  }
  return wrap;
}
// Skor prioritas SRS: makin tinggi = makin perlu dilatih.
function srsPriority(qId) {
  const st = store.qstats[qId];
  if (!st || !st.seen) return 100; // soal baru → prioritas tinggi
  let p = 0;
  if (st.lastResult === "wrong") p += 50;
  else if (st.lastResult === "empty") p += 30;
  p += Math.max(0, st.wrong - st.correct) * 12;
  const days = (Date.now() - st.lastSeen) / 86400000;
  p += Math.min(25, days * 3);
  if (st.correct >= 2 && st.lastResult === "correct" && st.wrong === 0) p -= 30; // sudah dikuasai
  if (st.hcFlag) p += 35; // "yakin tapi salah" → dahulukan untuk koreksi
  if (st.due != null) { // dahulukan yang sudah jatuh tempo, tunda yang belum
    const overdue = (Date.now() - st.due) / SRS_DAY;
    p += overdue >= 0 ? Math.min(40, 20 + overdue * 4) : Math.max(-40, overdue * 4);
  }
  return p;
}
// Soal "yakin tapi salah" yang belum dipulihkan (untuk drill khusus & badge).
function hcMissQuestionIds() {
  return roomQuestions().filter(q => { const st = store.qstats[q.id]; return st && st.hcFlag; })
    .map(q => q.id).sort((a, b) => srsPriority(b) - srsPriority(a));
}
// Soal yang masih sering salah / belum dikuasai.
function weakQuestionIds() {
  return roomQuestions().filter(q => {
    const st = store.qstats[q.id];
    if (!st || !st.seen) return false;
    return st.lastResult === "wrong" || st.lastResult === "empty" || st.wrong > st.correct;
  }).map(q => q.id);
}
// Soal "bandel" (leech): sudah dilihat cukup sering tapi tetap lebih sering salah dan
// hasil terakhir belum benar. Latihan berulang tak produktif → arahkan baca materi.
function isLeech(qId) {
  const st = store.qstats[qId];
  if (!st || st.seen < 3) return false;
  const fails = (st.wrong || 0) + (st.empty || 0);
  return fails >= 3 && fails > (st.correct || 0) && st.lastResult !== "correct";
}
function leechQuestionIds() {
  return roomQuestions().filter(q => isLeech(q.id)).map(q => q.id)
    .sort((a, b) => srsPriority(b) - srsPriority(a));
}
// Interleaving (selang-seling antar mata uji): susun ulang round-robin agar soal dari
// mata uji yang sama tak menumpuk berurutan — melatih daya bedah & transfer (desirable difficulty).
// Urutan prioritas DALAM tiap mata uji tetap terjaga.
function interleaveBySubject(qs) {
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
// Acuan waktu/soal satu mata uji (median rata-rata waktu per soal yg pernah dikerjakan).
// Dipakai untuk klasifikasi error per-soal. 0 = data referensi belum cukup.
function subjectTimeRef(subject) {
  const times = [];
  roomQuestions().forEach(q => {
    if ((q.subject || "Lainnya") !== subject) return;
    const st = store.qstats[q.id];
    if (st && st.seen) times.push(st.timeMs / st.seen);
  });
  if (times.length < 3) return 0;
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)];
}
// Klasifikasi satu jawaban SALAH (metakognisi / error analysis):
// cepat & salah → kemungkinan ceroboh; selain itu → konsep belum kuat.
// Mengembalikan null bila referensi waktu belum cukup.
function errorKind(q, timeMs) {
  const med = subjectTimeRef(q.subject || "Lainnya");
  if (!med || !timeMs) return null;
  if (timeMs <= med * 0.7)
    return { icon: "⚡", label: "Cepat tapi salah — kemungkinan ceroboh", tip: "Baca soal & semua pilihan sampai tuntas sebelum mengunci jawaban." };
  return { icon: "🐢", label: "Lambat & salah — konsepnya belum kuat", tip: "Buka materi mata uji ini, lalu ulangi soal serupa." };
}
// Petunjuk kecepatan saat pembahasan: bandingkan waktu jawab dgn kebiasaan di mata uji ini.
function speedHint(q, timeMs) {
  const med = subjectTimeRef(q.subject || "Lainnya");
  if (!med || !timeMs) return null;
  const ratio = timeMs / med;
  const word = ratio >= 1.6 ? `lebih lambat dari biasanya (≈${ratio.toFixed(1)}×)`
    : ratio <= 0.6 ? "lebih cepat dari biasanya"
    : "sesuai kecepatan biasamu";
  return `⏱ ${fmtDur(timeMs)} — ${word} di ${q.subject || "Lainnya"} (rata-rata ${fmtDur(med)}/soal).`;
}
function isBookmarked(qId) { return !!store.bookmarks[qId]; }
function toggleBookmark(qId) {
  if (store.bookmarks[qId]) delete store.bookmarks[qId];
  else store.bookmarks[qId] = Date.now();
  saveStore();
  return isBookmarked(qId);
}

/* ---------- Rumus matematika (ringan, tanpa dependensi) & media ----------
   Pakai $...$ untuk menandai rumus. Dukungan: \frac{a}{b}, \sqrt{x}, \sqrt[n]{x},
   pangkat a^2 / a^{xy}, indeks a_1 / a_{ij}, dan simbol umum (\times, \pi, \leq, ...). */
const MATH_SYM = {
  times: "×", div: "÷", cdot: "·", pm: "±", mp: "∓", ast: "∗", star: "⋆",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", propto: "∝",
  lt: "&lt;", gt: "&gt;", ll: "≪", gg: "≫",
  pi: "π", theta: "θ", alpha: "α", beta: "β", gamma: "γ", Gamma: "Γ", delta: "δ", Delta: "Δ",
  epsilon: "ε", lambda: "λ", Lambda: "Λ", mu: "μ", nu: "ν", rho: "ρ", sigma: "σ", Sigma: "Σ",
  tau: "τ", phi: "φ", Phi: "Φ", omega: "ω", Omega: "Ω", varphi: "φ", varepsilon: "ε",
  infty: "∞", partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫",
  rightarrow: "→", Rightarrow: "⇒", to: "→", leftarrow: "←", Leftarrow: "⇐", leftrightarrow: "↔", mapsto: "↦",
  in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
  cup: "∪", cap: "∩", emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬",
  land: "∧", lor: "∨", angle: "∠", deg: "°", circ: "∘", perp: "⊥", parallel: "∥",
  ldots: "…", cdots: "⋯", dots: "…", quad: "&nbsp;&nbsp;", qquad: "&nbsp;&nbsp;&nbsp;&nbsp;",
};
function escapeHtml(s) { return String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); }
// Baca grup {...} berimbang mulai dari posisi '{' di i.
function readBraceGroup(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}") { depth--; if (depth === 0) return { content: s.slice(i + 1, j), end: j }; }
  }
  return { content: s.slice(i + 1), end: s.length - 1 };
}
function mathToHtml(s) {
  let out = "", i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      const m = /^\\([a-zA-Z]+)\*?/.exec(s.slice(i));
      if (m) {
        const cmd = m[1];
        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          let k = i + m[0].length; while (s[k] === " ") k++;
          const g1 = readBraceGroup(s, k); let k2 = g1.end + 1; while (s[k2] === " ") k2++;
          const g2 = readBraceGroup(s, k2);
          out += `<span class="frac"><span class="fr-n">${mathToHtml(g1.content)}</span><span class="fr-d">${mathToHtml(g2.content)}</span></span>`;
          i = g2.end + 1; continue;
        }
        if (cmd === "sqrt") {
          let k = i + m[0].length, idx = "";
          if (s[k] === "[") { const e = s.indexOf("]", k); if (e > 0) { idx = mathToHtml(s.slice(k + 1, e)); k = e + 1; } }
          while (s[k] === " ") k++;
          const g = readBraceGroup(s, k);
          out += `<span class="sqrt">${idx ? `<sup class="sqrt-i">${idx}</sup>` : ""}<span class="radic">√</span><span class="rad">${mathToHtml(g.content)}</span></span>`;
          i = g.end + 1; continue;
        }
        if (cmd === "left" || cmd === "right") { i += m[0].length; continue; }
        if (cmd === "text" || cmd === "mathrm") {
          let k = i + m[0].length; while (s[k] === " ") k++;
          if (s[k] === "{") { const g = readBraceGroup(s, k); out += `<span class="mtext">${g.content}</span>`; i = g.end + 1; continue; }
        }
        if (Object.prototype.hasOwnProperty.call(MATH_SYM, cmd)) { out += MATH_SYM[cmd]; i += m[0].length; continue; }
        out += cmd; i += m[0].length; continue; // perintah tak dikenal: tampilkan namanya
      }
      out += "\\"; i++; continue;
    }
    if (ch === "^" || ch === "_") {
      const tag = ch === "^" ? "sup" : "sub";
      let k = i + 1, content;
      if (s[k] === "{") { const g = readBraceGroup(s, k); content = mathToHtml(g.content); i = g.end + 1; }
      else if (s[k] === "\\") { const m = /^\\([a-zA-Z]+)/.exec(s.slice(k)); if (m) { content = mathToHtml(s.slice(k, k + m[0].length)); i = k + m[0].length; } else { content = s[k] || ""; i = k + 1; } }
      else { content = s[k] || ""; i = k + 1; }
      out += `<${tag}>${content}</${tag}>`; continue;
    }
    if (ch === "{" || ch === "}") { i++; continue; }
    out += ch; i++;
  }
  return out;
}
// Render teks pengguna: HTML diamankan, lalu segmen $...$ diubah jadi rumus.
function renderMath(raw) {
  return escapeHtml(raw)
    // Written Expression: {{A|have}} → teks bergaris bawah dengan label huruf di bawahnya.
    .replace(/\{\{([A-E])\|([^{}]+?)\}\}/g, (_, k, t) => `<span class="we-seg"><u>${t}</u><span class="we-k" aria-label="bagian ${k}">${k}</span></span>`)
    .replace(/\$([^$]+)\$/g, (_, m) => `<span class="math">${mathToHtml(m)}</span>`);
}
function escapeAttr(s) { return escapeHtml(s).replace(/"/g, "&quot;"); }
// Isi satu opsi: teks (+ rumus) dan gambar opsional dari q.optionImages[origIdx].
function optHtml(q, origIdx) {
  const img = Array.isArray(q.optionImages) ? String(q.optionImages[origIdx] || "").trim() : "";
  return renderMath(q.options[origIdx] || "") + (img ? `<img class="opt-img" src="${escapeAttr(img)}" alt="gambar opsi ${OPT_KEYS[origIdx] || ""}" loading="lazy">` : "");
}
// Bacaan berkelompok (P0-5): pkg.passages = [{ id, title, text, lang }], soal merujuk lewat q.passageId.
// Nomor baris mengikuti baris SUMBER (tiap 5 baris), agar soal "in line 12" tetap benar di layar sempit.
function passageOf(q) {
  if (!q || !q.passageId) return null;
  const pkg = pkgById(q.packageId);
  return pkg && Array.isArray(pkg.passages) ? pkg.passages.find(p => p.id === q.passageId) || null : null;
}
// Bahasa isi soal (P2-8): soal berbahasa Inggris ditandai lang="en" agar pembaca layar memakai lafal Inggris.
const EN_SUBJECT = /Listening|Structure|Written Expression|Reading Comprehension|Bahasa Inggris|English|Vocabulary|Grammar/i;
function qLang(q) {
  if (!q) return null;
  if (q.lang) return q.lang;
  return EN_SUBJECT.test(q.subject || "") ? "en" : null;
}
function withLang(node, q) { const l = qLang(q); if (node && l) node.setAttribute("lang", l); return node; }

function passageBlock(q, open = true) {
  const p = passageOf(q);
  if (!p || (p.audio && p.audio.src)) return null; // bacaan ber-audio = percakapan Listening: teksnya transkrip, jangan tampil
  const body = el("div", { class: "passage-lines", lang: p.lang || qLang(q) });
  String(p.text || "").split("\n").forEach((ln, i) => body.appendChild(el("div", { class: "pl" }, [
    el("span", { class: "pl-no", "aria-hidden": "true" }, (i + 1) % 5 === 0 ? String(i + 1) : ""),
    el("span", { class: "pl-t", html: renderMath(ln) || "&nbsp;" }),
  ])));
  return el("details", Object.assign({ class: "passage" }, open ? { open: "" } : {}), [
    el("summary", {}, p.title ? `Bacaan: ${p.title}` : "Bacaan"), body,
  ]);
}
// Pembuat node yang isinya mendukung rumus.
function mathText(tag, cls, raw, extra) { return el(tag, Object.assign({ class: cls, html: renderMath(raw) }, extra || {})); }

// Pengumuman untuk pembaca layar (wilayah aria-live tersembunyi di index.html).
function announce(msg) {
  const n = document.getElementById("srAnnounce");
  if (!n) return;
  n.textContent = "";
  setTimeout(() => { n.textContent = msg; }, 50);
}
function toast(msg) {
  let t = $(".toast");
  if (!t) { t = el("div", { class: "toast" }); document.body.appendChild(t); }
  t.textContent = msg;
  requestAnimationFrame(() => t.classList.add("show"));
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 2400);
}

// Dialog konfirmasi yang bisa diakses (P1-5): role="dialog", fokus terjaga di dalam, Esc = batal,
// fokus kembali ke pemicu. variant "danger" hanya untuk aksi merusak (hapus, reset, keluar akun).
// opts.extra(close) → node tambahan (mis. tombol "Periksa soal kosong").
let _modalSeq = 0;
function confirmModal(title, message, onYes, yesLabel = "Ya, hapus", opts = {}) {
  const variant = opts.variant || (/hapus|reset|putuskan|keluar dari akun/i.test(yesLabel + " " + title) ? "danger" : "primary");
  const opener = document.activeElement;
  const overlay = el("div", { class: "modal-overlay" });
  const titleId = "mdl-t-" + (++_modalSeq);
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); if (opener && opener.focus && document.contains(opener)) opener.focus(); };
  const cancelBtn = el("button", { class: "btn", onclick: close }, "Batal");
  const yesBtn = el("button", { class: "btn " + variant, onclick: () => { close(); onYes(); } }, yesLabel);
  const box = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId }, [
    el("h3", { id: titleId }, title),
    el("p", {}, message),
    opts.extra ? opts.extra(close) : null,
    el("div", { class: "btn-row", style: "justify-content:flex-end;margin-top:16px" }, [cancelBtn, yesBtn]),
  ]);
  overlay.appendChild(box);
  function onKey(e) {
    if (!document.contains(overlay)) { document.removeEventListener("keydown", onKey, true); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Tab") { // jaga fokus berputar di dalam dialog
      const f = [...box.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(x => !x.disabled);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener("keydown", onKey, true);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.body.appendChild(overlay);
  (variant === "danger" ? cancelBtn : yesBtn).focus(); // fokus awal ke tombol yang aman
}

/* =========================================================================
   ROUTER
   ========================================================================= */
const app = () => document.getElementById("app");
let examState = null;
let examTimer = null;
let practiceState = null;
let _activeQ = null, _tickStart = 0; // pelacakan waktu per soal saat ujian

const NAV_VIEWS = ["home", "practice", "stats", "input", "bank", "materi", "achievements", "adminresults", "adminusers", "account"];
const ADMIN_VIEWS = ["input", "bank", "adminusers", "adminresults", "tagbulk"];
let currentView = "home";
let homeProgramFilter = ""; // "" = semua program; selain itu = nama program yang dipilih di Beranda
function setNav(view) {
  document.querySelectorAll(".navbtn").forEach(b => b.classList.toggle("active", b.dataset.view === view));
}
/* ---------- Routing URL (P2-7) ----------
   Hash routing agar tombol Back (Android/browser) kembali ke layar sebelumnya, tiap layar punya
   judul tab sendiri, dan tautan #/latihan dsb. bisa dibuka langsung. go() menulis hash;
   popstate memanggil go(). Back saat ujian/latihan berjalan → konfirmasi dulu, tidak langsung keluar. */
const ROUTES = {
  lobby: ["lobi", "Pilih ruangan"], home: ["beranda", "Beranda"], practice: ["latihan", "Latihan"], stats: ["statistik", "Statistik"],
  input: ["input", "Input Soal"], tagbulk: ["tandai", "Tandai Massal"], bank: ["bank", "Bank Soal"], materi: ["materi", "Materi"],
  achievements: ["pencapaian", "Pencapaian"], examintro: ["persiapan", "Persiapan tryout"], exam: ["ujian", "Ujian"],
  result: ["hasil", "Hasil tryout"], account: ["akun", "Akun"], adminusers: ["admin-user", "Kelola User"], adminresults: ["admin-hasil", "Hasil Ujian"],
};
const ROOM_VIEWS = ["home", "practice", "stats", "materi", "achievements", "bank", "examintro", "exam", "result"];
let _fromPop = false, _lastResult = null;
function routeHash(view, arg) {
  const r = ROUTES[view];
  if (!r) return "";
  if (view === "examintro" && arg) return `#/${r[0]}/${encodeURIComponent(arg)}`;
  if (view === "exam" && examState) return `#/${r[0]}/${encodeURIComponent(examState.pkgId)}`;
  if (view === "practice" && practiceState) return "#/latihan/sesi";
  return `#/${r[0]}`;
}
function parseHash(h) {
  const m = /^#\/([\w-]+)(?:\/(.+))?$/.exec(h || "");
  if (!m) return null;
  const view = Object.keys(ROUTES).find(v => ROUTES[v][0] === m[1]);
  if (m[1] === "reset") return { view: "reset", arg: m[2] ? decodeURIComponent(m[2]) : "" };
  return view ? { view, arg: m[2] ? decodeURIComponent(m[2]) : null } : null;
}
function setDocTitle(view) {
  const r = ROUTES[view];
  const parts = [view === "account" && !isLoggedIn() ? "Masuk" : r ? r[1] : null, ROOM_VIEWS.includes(view) && activeProgram() ? activeProgram() : null, "Tryout Superr"];
  document.title = parts.filter(Boolean).join(" · ");
}
function syncRoute(view, arg) {
  setDocTitle(view);
  const h = routeHash(view, arg);
  if (!h || _fromPop || location.hash === h) return;
  // Layar login/lobi paksaan & entri pertama → ganti entri; selebihnya tambah entri riwayat.
  if (!history.state || view === "account" && !isLoggedIn()) history.replaceState({ v: view }, "", h);
  else history.pushState({ v: view }, "", h);
}
// Buka layar dari hash (dipakai popstate & saat boot). Kembalikan false bila hash tak dikenali.
function openRoute(r) {
  if (!r) return false;
  if (r.view === "reset") { renderPasswordReset(r.arg); return true; }
  if (r.view === "exam") { if (examState || tryRestoreExam()) go("exam"); else go("home"); return true; }
  if (r.view === "result") { if (_lastResult) go("result", _lastResult); else go("home"); return true; }
  if (r.view === "examintro") { if (r.arg && pkgById(r.arg)) go("examintro", r.arg); else go("home"); return true; }
  if (r.view === "practice") { practiceState = practiceState && r.arg === "sesi" ? practiceState : null; go("practice"); return true; }
  go(r.view);
  return true;
}
window.addEventListener("popstate", () => {
  const here = routeHash(currentView);
  // Dialog terbuka → Back menutupnya saja.
  const ov = document.querySelector(".modal-overlay");
  if (ov) { history.pushState({ v: currentView }, "", here); document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return; }
  if (examState && currentView === "exam") { history.pushState({ v: "exam" }, "", here); pauseExam(); return; }
  const r = parseHash(location.hash);
  if (practiceState && currentView === "practice" && !(r && r.view === "practice" && r.arg === "sesi")) {
    history.pushState({ v: "practice" }, "", here);
    confirmModal("Akhiri sesi latihan?", "Jawaban yang sudah dinilai tetap tersimpan.", () => finishPractice(), "Ya, akhiri", { variant: "primary" });
    return;
  }
  _fromPop = true;
  try { if (!openRoute(r)) go(isLoggedIn() ? "home" : "account"); } finally { _fromPop = false; }
});

function go(view, arg) {
  document.body.classList.remove("auth-screen"); // renderAccount akan menyalakannya lagi bila belum login
  // Wajib login: selain halaman akun, arahkan ke login bila belum masuk.
  if (!isLoggedIn() && view !== "account") { currentView = "account"; setNav(""); updateSidebar(); window.scrollTo(0, 0); renderAccount(); syncRoute("account"); return; }
  // Wajib pilih ruangan dulu: selain Akun & Lobi, arahkan ke Lobi bila belum memilih program.
  if (isLoggedIn() && !activeProgram() && view !== "account" && view !== "lobby" && view !== "exam" && view !== "examintro") view = "lobby";
  // Halaman admin hanya untuk admin.
  if (ADMIN_VIEWS.includes(view) && !isAdmin()) { toast("Khusus admin"); view = "home"; }
  currentView = view;
  document.body.classList.toggle("exam-mode", view === "exam"); // mode fokus ujian (P1-1)
  setNav(NAV_VIEWS.includes(view) ? view : "");
  updateSidebar();
  window.scrollTo(0, 0);
  if (view === "lobby") renderLobby();
  else if (view === "home") renderHome();
  else if (view === "practice") renderPractice(arg);
  else if (view === "stats") renderStats();
  else if (view === "input") renderInput(arg);
  else if (view === "tagbulk") renderTagBulk();
  else if (view === "bank") renderBank();
  else if (view === "materi") renderMateri(arg);
  else if (view === "achievements") renderAchievements();
  else if (view === "examintro") renderExamIntro(arg);
  else if (view === "exam") renderExam();
  else if (view === "result") renderResult(arg);
  else if (view === "account") renderAccount();
  else if (view === "adminusers") renderAdminUsers();
  else if (view === "adminresults") renderAdminResults();
  if (view === "result" && arg) _lastResult = arg;
  syncRoute(view, arg);
}
document.getElementById("mainnav").addEventListener("click", e => {
  const btn = e.target.closest(".navbtn");
  if (!btn) return;
  if (examState) {
    confirmModal("Keluar dari tryout?", "Jawabanmu tersimpan dan bisa dilanjutkan dari Beranda. Waktu tetap berjalan.",
      () => { stopTimer(); accrueTime(); persistExam(); examState = null; go(btn.dataset.view); }, "Ya, keluar", { variant: "primary" });
    return;
  }
  if (btn.dataset.view === currentView && !practiceState) return; // sudah di tab ini — tak perlu render ulang
  practiceState = null; // keluar dari sesi latihan jika sedang berjalan
  go(btn.dataset.view);
});

/* =========================================================================
   RUANGAN: Lobi & sidebar dinamis
   ========================================================================= */
// Perbarui header sidebar mengikuti ruangan aktif: logo+nama program, tombol
// "Ganti ruangan", dan sembunyikan menu nav saat belum memilih ruangan (Lobi).
function updateSidebar() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;
  const nav = document.getElementById("mainnav");
  const brand = sidebar.querySelector(".sidebar-head .brand");
  const logo = brand.querySelector(".logo");
  const bt = brand.querySelector(".brand-text");
  let switchBtn = document.getElementById("roomSwitch");
  const inRoom = isLoggedIn() && !!activeProgram();

  if (inRoom) {
    const cfg = roomConfig(activeProgram());
    logo.textContent = cfg.icon;
    bt.innerHTML = "";
    const cfgShort = cfg.short || activeProgram();
    bt.appendChild(el("div", { class: "brand-name", title: activeProgram() }, cfgShort));
    bt.appendChild(el("span", { class: "brand-sub" }, "Ruangan belajar"));
    if (nav) nav.style.display = "";
    if (!switchBtn && nav) {
      switchBtn = el("button", { id: "roomSwitch", class: "room-switch", onclick: () => go("lobby") }, "⇄ Ganti ruangan");
      nav.parentNode.insertBefore(switchBtn, nav);
    }
    if (switchBtn) switchBtn.style.display = "";
    const ln = document.getElementById("lobbyNav"); if (ln) ln.remove();
  } else {
    logo.textContent = "TS";
    bt.innerHTML = "";
    bt.appendChild(el("div", { class: "brand-name" }, "Tryout Superr"));
    if (nav) nav.style.display = "none";
    if (switchBtn) switchBtn.style.display = "none";
    // Sidebar Lobi (P1-12): ruangan tersemat + pintasan akun.
    let ln = document.getElementById("lobbyNav");
    if (ln) ln.remove();
    if (isLoggedIn() && nav) {
      const pins = pinnedRooms().filter(p => availablePrograms().includes(p));
      ln = el("nav", { id: "lobbyNav", class: "mainnav lobby-nav", "aria-label": "Ruanganku" }, [
        pins.length ? el("div", { class: "nav-section" }, "Ruanganku") : null,
        ...pins.map(p => el("button", { class: "navbtn", title: p, onclick: () => enterRoom(p) }, [el("span", { class: "nav-ico" }, roomConfig(p).icon), el("span", { class: "nav-label" }, roomConfig(p).short || p)])),
        el("div", { class: "nav-section" }, "Akun"),
        el("button", { class: "navbtn", onclick: () => go("account") }, [el("span", { class: "nav-ico" }, "👤"), el("span", { class: "nav-label" }, "Akun")]),
      ]);
      nav.parentNode.insertBefore(ln, nav.nextSibling);
    }
  }
}

// Masuk ke sebuah ruangan (program) lalu buka Beranda ruangan tsb.
function enterRoom(prog) {
  setActiveProgram(prog);
  homeProgramFilter = "";
  go("home");
}

// Jalankan fn seolah-olah ruangan `prog` aktif (untuk ringkasan per ruangan di Lobi).
function withProgram(prog, fn) {
  const prev = store.settings.activeProgram;
  store.settings.activeProgram = prog;
  try { return fn(); } finally { store.settings.activeProgram = prev; }
}
function pinnedRooms() { return Array.isArray(store.settings.pinnedRooms) ? store.settings.pinnedRooms : []; }
// Format ringkas dari blueprint: "250 soal · 3 subtes · 3 jam · tanpa minus".
function roomFormatLine(prog) {
  const cfg = roomConfig(prog);
  if (!cfg.blueprint) return cfg.blurb || "";
  const n = cfg.blueprint.reduce((a, b) => a + b.n, 0), m = cfg.blueprint.reduce((a, b) => a + b.minutes, 0);
  const dur = m % 60 === 0 ? `${m / 60} jam` : m > 60 ? `${Math.floor(m / 60)} jam ${m % 60} mnt` : `${m} menit`;
  return `${n} soal · ${cfg.blueprint.length} subtes · ${dur} · ${TSRules.hasPenalty(roomScoring(prog)) ? "ada nilai minus" : "tanpa minus"}`;
}
// Onboarding pertama (P1-12): pilih ujian yang disiapkan, lalu tanggal & target tiap ujian.
function renderRoomOnboarding(progs) {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, "Ujian apa yang sedang kamu siapkan?"));
  root.appendChild(el("p", { class: "page-sub" }, "Boleh pilih lebih dari satu. Ruangan pilihanmu tampil paling atas."));
  const chosen = new Set(pinnedRooms().filter(p => progs.includes(p)));
  const list = el("div", { class: "card onboard-pick", role: "group", "aria-label": "Pilih ujian" });
  const details = el("div");
  const inputs = {};
  const drawDetails = () => {
    details.innerHTML = "";
    [...chosen].forEach(prog => {
      const rs = withProgram(prog, () => roomSettings(prog)), sc = roomScale(prog);
      const [tMin, tMax] = sc ? TSRules.scaleRange(sc) : [1, 100];
      const d = el("input", { type: "date", value: rs.examDate || "" });
      const t = el("input", { type: "number", min: String(tMin), max: String(tMax), value: rs.targetScore != null ? String(rs.targetScore) : "",
        placeholder: roomConfig(prog).defaultTarget ? `mis. ${roomConfig(prog).defaultTarget}` : "mis. 75" });
      inputs[prog] = { d, t, tMin, tMax };
      details.appendChild(el("div", { class: "card mb-12" }, [
        el("h3", { class: "mt-0" }, `${roomConfig(prog).icon} ${prog}`),
        el("div", { class: "target-form" }, [
          el("label", {}, [el("span", {}, "Tanggal ujian"), d]),
          el("label", {}, [el("span", {}, sc ? `Target skor (${tMin}–${tMax})` : "Target skor (%)"), t]),
        ]),
      ]));
    });
  };
  progs.forEach(prog => {
    const cb = el("input", { type: "checkbox" }); cb.checked = chosen.has(prog);
    cb.addEventListener("change", () => { if (cb.checked) chosen.add(prog); else chosen.delete(prog); drawDetails(); });
    list.appendChild(el("label", { class: "pick-row" }, [cb, el("span", { class: "pick-ic", "aria-hidden": "true" }, roomConfig(prog).icon),
      el("span", { class: "f-1" }, [el("strong", {}, prog), el("div", { class: "mode-desc" }, roomFormatLine(prog))])]));
  });
  root.append(list, details, el("div", { class: "btn-row mt-8" }, [
    el("button", { class: "btn primary lg", onclick: () => {
      store.settings.pinnedRooms = progs.filter(p => chosen.has(p));
      store.settings.roomsOnboarded = true;
      Object.entries(inputs).forEach(([prog, x]) => {
        if (!chosen.has(prog)) return;
        const all = store.settings.rooms = store.settings.rooms || {};
        const rs = all[prog] = all[prog] || {};
        if (x.d.value) rs.examDate = x.d.value;
        const tv = parseInt(x.t.value, 10);
        if (tv >= x.tMin && tv <= x.tMax) rs.targetScore = tv;
      });
      saveStore(); updateSidebar(); renderLobby();
    } }, "Simpan & lanjut →"),
    el("button", { class: "btn ghost", onclick: () => { store.settings.roomsOnboarded = true; saveStore(); renderLobby(); } }, "Lewati"),
  ]));
  drawDetails();
}

function roomCard(prog, primary) {
  const cfg = roomConfig(prog);
  const info = withProgram(prog, () => {
    const d = daysUntilExam(), p = predictScore(), rs = roomSettings(prog);
    return { d, p: p ? `estimasi ${fmtPredValue(p.lo, prog)}–${fmtPredValue(p.hi, prog)}` : null, t: rs.targetScore };
  });
  const prog2 = [];
  if (info.d != null) prog2.push(info.d > 0 ? `H-${info.d}` : info.d === 0 ? "Hari ini" : "Ujian sudah lewat");
  if (info.t != null) prog2.push(`target ${info.t}${roomScale(prog) ? "" : "%"}`);
  if (info.p) prog2.push(info.p);
  return el("div", { class: "card room-card" + (primary ? " is-last" : "") }, [
    el("div", { class: "room-top" }, [el("span", { class: "room-icon", "aria-hidden": "true" }, cfg.icon), el("h3", {}, prog)]),
    el("p", { class: "room-blurb" }, roomFormatLine(prog)),
    prog2.length ? el("div", { class: "room-progress" }, prog2.join(" · ")) : null,
    el("button", { class: "btn  mt-auto" + (primary ? "primary" : ""), onclick: () => enterRoom(prog) }, primary ? "Lanjut belajar →" : "Masuk"),
  ]);
}
function renderLobby() {
  const root = app();
  root.innerHTML = "";
  const progs = availablePrograms();
  if (progs.length === 0) {
    root.appendChild(el("h1", { class: "page-title" }, "Ruangan belajar"));
    root.appendChild(isAdmin()
      ? emptyState("📦", "Belum ada paket", "Buat paket & soal di menu Input Soal (akan muncul sebagai ruangan di sini).",
          el("button", { class: "btn primary", onclick: () => { setActiveProgram(PROGRAMS[0]); go("input"); } }, "+ Buat Paket"))
      : emptyState("📦", "Belum ada ruangan", "Admin belum mengunggah paket soal. Cek lagi nanti ya."));
    return;
  }
  if (!store.settings.roomsOnboarded && !pinnedRooms().length) { renderRoomOnboarding(progs); return; }

  const last = activeProgram();
  const pins = pinnedRooms().filter(p => progs.includes(p));
  const others = progs.filter(p => !pins.includes(p));
  root.appendChild(el("h1", { class: "page-title" }, pins.length ? "Ruanganku" : "Mau belajar apa hari ini?"));
  root.appendChild(el("div", { class: "lobby-actions" }, [el("button", { class: "linkbtn", onclick: () => renderRoomOnboarding(progs) }, "Atur ujian yang kusiapkan")]));
  const primaryProg = pins.includes(last) ? last : (pins[0] || (progs.includes(last) ? last : null));
  if (pins.length) root.appendChild(el("div", { class: "grid lobby-grid" }, pins.map(p => roomCard(p, p === primaryProg))));
  if (others.length) {
    if (pins.length) root.appendChild(el("h3", { class: "section-title", style: "margin:26px 0 10px" }, "Ruangan lain"));
    root.appendChild(el("div", { class: "grid lobby-grid" + (pins.length ? " lobby-others" : "") }, others.map(p => roomCard(p, !pins.length && p === primaryProg))));
  }
}

/* =========================================================================
   VIEW: HOME
   ========================================================================= */
function emptyState(icon, title, sub, action) {
  return el("div", { class: "card empty-state" }, [
    el("div", { class: "icon" }, icon), el("h3", {}, title), el("p", {}, sub), action || null,
  ]);
}

function totalMinutes(p) {
  if (p.mode === "sections") return subjectsOf(p.id).reduce((sum, s) => sum + (p.sectionMinutes[s] || DEFAULT_SECTION_MIN), 0);
  return p.durationMin;
}

// Jumlah soal yang dijawab hari ini (latihan + ujian) untuk target harian.
function todayCount() { return (store.daily && store.daily[dayKey(Date.now())]) || 0; }
function dailyGoalValue() { return Math.max(1, store.settings.dailyGoal || 20); }
// Target harian berbasis waktu (menit) — alternatif ramah bagi pengguna sibuk.
function dailyGoalType() { return store.settings.dailyGoalType === "minutes" ? "minutes" : "count"; }
function todayMinutes() { return Math.round((((store.dailyMs && store.dailyMs[dayKey(Date.now())]) || 0)) / 60000); }
function dailyGoalMinValue() { return Math.max(1, store.settings.dailyGoalMin || 15); }

/* ---------- Pengingat review (notifikasi) ---------- */
function notifySupported() { return typeof Notification !== "undefined"; }
function notifyGranted() { return notifySupported() && Notification.permission === "granted"; }
function remindersOn() { return store.settings.remind === true && notifyGranted(); }
async function enableReminders() {
  if (!notifySupported()) { toast("Browser ini tidak mendukung notifikasi"); return; }
  let perm = Notification.permission;
  if (perm !== "granted") { try { perm = await Notification.requestPermission(); } catch (e) { perm = "denied"; } }
  if (perm !== "granted") { toast("Izin notifikasi ditolak — aktifkan lewat pengaturan browser"); return; }
  store.settings.remind = true; saveStore();
  // Best-effort: pengingat harian via periodic background sync (Chromium + PWA terpasang).
  try {
    const reg = await navigator.serviceWorker.ready;
    if (reg && reg.periodicSync) {
      const status = await navigator.permissions.query({ name: "periodic-background-sync" });
      if (status.state === "granted") await reg.periodicSync.register("review-reminder", { minInterval: 24 * 60 * 60 * 1000 });
    }
  } catch (e) { /* abaikan — pengingat tetap muncul saat aplikasi dibuka */ }
  toast("Pengingat review diaktifkan 🔔");
  renderHome();
}
function disableReminders() {
  store.settings.remind = false; saveStore();
  try { navigator.serviceWorker.ready.then(reg => reg.periodicSync && reg.periodicSync.unregister("review-reminder")).catch(() => {}); } catch (e) {}
  toast("Pengingat dimatikan");
  renderHome();
}
// Tampilkan notifikasi saat ada soal jatuh tempo (maks. sekali per hari).
function maybeRemindReviews() {
  if (!remindersOn()) return;
  const due = dueQuestionIds().length;
  if (!due) return;
  const today = dayKey(Date.now());
  if (store.settings.lastRemind === today) return;
  try {
    new Notification(`Review hari ini: ${due} soal 📅`, {
      body: "Ulang soal yang jatuh tempo agar tetap melekat. Buka Latihan → Review hari ini.",
      icon: "icon.svg", tag: "review-reminder",
    });
    store.settings.lastRemind = today; saveStore();
  } catch (e) { /* abaikan */ }
}

// Sheet sederhana (dialog) yang bisa diakses: judul + isi + tombol tutup; Esc menutup.
function openSheet(title, body, onClose) {
  const opener = document.activeElement;
  const overlay = el("div", { class: "modal-overlay" });
  const tid = "sheet-t-" + (++_modalSeq);
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); if (opener && opener.focus && document.contains(opener)) opener.focus(); if (onClose) onClose(); };
  function onKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }
  const box = el("div", { class: "modal sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": tid }, [
    el("div", { style: "display:flex;align-items:center;gap:8px;margin-bottom:8px" }, [
      el("h3", { id: tid, style: "margin:0;flex:1" }, title),
      el("button", { class: "btn sm ghost", "aria-label": "Tutup", onclick: close }, "✕"),
    ]),
    typeof body === "function" ? body(close) : body,
  ]);
  overlay.appendChild(box);
  document.addEventListener("keydown", onKey, true);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.body.appendChild(overlay);
  const f = box.querySelector("input, button:not([aria-label='Tutup'])"); if (f) f.focus();
  return close;
}
// Pengaturan target harian (P1-9): pilihan cepat + angka bebas, menggantikan prompt().
function openGoalSheet() {
  openSheet("Target belajar harian", close => {
    let byMin = dailyGoalType() === "minutes";
    const wrap = el("div");
    const draw = () => {
      wrap.innerHTML = "";
      const cur = byMin ? dailyGoalMinValue() : dailyGoalValue();
      const set = n => {
        if (!(n >= 1)) { toast("Masukkan angka minimal 1"); return; }
        store.settings.dailyGoalType = byMin ? "minutes" : "count";
        if (byMin) store.settings.dailyGoalMin = n; else store.settings.dailyGoal = n;
        saveStore(); close(); toast("Target harian disimpan"); if (currentView === "home") renderHome();
      };
      const numIn = el("input", { type: "number", min: "1", max: "500", value: String(cur), "aria-label": byMin ? "Menit per hari" : "Soal per hari", style: "width:110px" });
      wrap.append(
        el("div", { class: "seg", role: "group", "aria-label": "Satuan target" }, [
          el("button", { class: "seg-btn" + (!byMin ? " active" : ""), "aria-pressed": !byMin ? "true" : "false", onclick: () => { byMin = false; draw(); } }, "Jumlah soal"),
          el("button", { class: "seg-btn" + (byMin ? " active" : ""), "aria-pressed": byMin ? "true" : "false", onclick: () => { byMin = true; draw(); } }, "Menit belajar"),
        ]),
        el("div", { class: "quick-picks" }, (byMin ? [15, 30, 45, 60] : [10, 20, 30, 50]).map(n =>
          el("button", { class: "btn" + (n === cur ? " primary" : ""), onclick: () => set(n) }, `${n} ${byMin ? "menit" : "soal"}`))),
        el("div", { style: "display:flex;gap:8px;align-items:center;margin-top:12px" }, [
          el("span", { class: "q-meta m-0" }, "Atau angka lain:"), numIn,
          el("button", { class: "btn", onclick: () => set(parseInt(numIn.value, 10)) }, "Simpan"),
        ]),
      );
    };
    draw();
    return wrap;
  });
}
function openTargetSheet() {
  openSheet(`Ujian ${examName()}: tanggal & target`, () => el("div", {}, [
    el("p", { class: "q-meta" }, "Pelatih memakai tanggal dan target ini untuk menyusun porsi harian."),
    targetSetupForm(),
  ]));
}
// Baris ringkas "Hari ini" (P1-9): cincin target, streak, pengingat. Pengaturan lewat sheet.
function todayStrip() {
  const byMin = dailyGoalType() === "minutes";
  const goal = byMin ? dailyGoalMinValue() : dailyGoalValue();
  const done = byMin ? todayMinutes() : todayCount();
  const unit = byMin ? "menit" : "soal";
  const R = 15, C = 2 * Math.PI * R, off = C * (1 - Math.min(1, done / goal));
  const color = done >= goal ? "var(--green)" : "var(--ui-yellow-dark)";
  const streak = computeStreak();
  return el("div", { class: "today-strip" }, [
    el("button", { class: "ts-item", onclick: openGoalSheet, "aria-label": `Target harian ${done} dari ${goal} ${unit}. Ubah target` }, [
      el("span", { html: `<svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r="${R}" fill="none" stroke="var(--surface-mute)" stroke-width="5"/><circle cx="19" cy="19" r="${R}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 19 19)"/></svg>` }),
      el("span", {}, [el("b", {}, `${done}/${goal}`), ` ${unit} hari ini`]),
    ]),
    el("span", { class: "ts-item ts-static" }, streak ? `🔥 ${streak} hari beruntun` : "🔥 Mulai streak hari ini"),
    notifySupported()
      ? el("button", { class: "ts-item", onclick: remindersOn() ? disableReminders : enableReminders, "aria-pressed": remindersOn() ? "true" : "false" },
          remindersOn() ? "🔔 Pengingat aktif" : "🔕 Pengingat mati")
      : null,
  ]);
}
// Strip ruangan (P1-9): nama ujian · H-n · target · estimasi.
function roomStrip() {
  const bits = [el("b", {}, "Ujian")];
  const d = daysUntilExam(), rs = roomSettings(), pred = predictScore();
  if (d != null) bits.push(el("span", {}, d > 0 ? `H-${d}` : d === 0 ? "Hari ini!" : "Ujian sudah lewat"));
  if (rs.targetScore != null) bits.push(el("span", {}, `target ${roomScale(activeProgram()) ? rs.targetScore : rs.targetScore + "%"}`));
  if (pred) bits.push(el("span", {}, `estimasi ${fmtPredValue(pred.lo)}–${fmtPredValue(pred.hi)}`));
  if (d == null || rs.targetScore == null) bits.push(el("button", { class: "linkbtn", onclick: openTargetSheet }, "Atur tanggal & target"));
  return el("div", { class: "room-strip" }, bits);
}
// Satu langkah berikutnya (P1-9): tryout tertunda → aksi teratas pelatih.
function nextStepAction() {
  if (hasPausedExam()) {
    let saved = null; try { saved = JSON.parse(localStorage.getItem(EXAM_KEY)); } catch (e) { /* abaikan */ }
    const left = saved && saved.sections ? Math.max(0, (saved.sections[saved.si] || {}).endsAt - Date.now()) : 0;
    return { icon: "⏸", title: `Lanjutkan tryout: ${(saved && saved.pkgName) || "tryout"}`,
      reason: left > 0 ? `Sisa waktu sesi ${fmtTime(left)} — waktu tetap berjalan.` : "Waktu sesi sudah habis; jawabanmu akan dikumpulkan.",
      label: "Lanjutkan", run: () => { if (tryRestoreExam()) go("exam"); else renderHome(); },
      alt: { label: "Batalkan tryout", run: () => confirmModal("Batalkan tryout?", "Jawaban tryout yang tertunda akan dihapus.", () => { clearExam(); renderHome(); }, "Ya, hapus") } };
  }
  const a = coachActions()[0];
  if (!a) return null;
  return { icon: a.icon, title: a.title, reason: `${a.reason} ±${a.minutes} menit.`, label: "Mulai", run: a.run };
}

function renderHome() {
  const root = app();
  root.innerHTML = "";
  const cfg = roomConfig(activeProgram());
  const roomQs = roomQuestions();
  root.appendChild(el("h1", { class: "page-title" }, `${cfg.icon} ${activeProgram()}`));

  if (roomPackages().length === 0) {
    root.appendChild(isAdmin()
      ? emptyState("📦", "Ruangan ini masih kosong", "Buat paket untuk program ini di menu Input Soal.",
          el("button", { class: "btn primary", onclick: () => go("input") }, "+ Buat Paket"))
      : emptyState("📦", "Ruangan ini masih kosong", "Admin belum mengunggah paket untuk program ini. Coba ruangan lain.",
          el("button", { class: "btn", onclick: () => go("lobby") }, "⇄ Ganti ruangan")));
    return;
  }

  root.appendChild(roomStrip());

  // Satu kartu, satu tombol utama.
  const step = nextStepAction();
  if (step) {
    root.appendChild(el("div", { class: "next-step" }, [
      el("div", { class: "ns-label" }, "Langkah berikutnya"),
      el("div", { class: "ns-body" }, [
        el("span", { class: "ns-icon", "aria-hidden": "true" }, step.icon),
        el("div", { class: "f-1 min-0" }, [
          el("strong", { class: "ns-title" }, step.title),
          el("div", { class: "ns-reason" }, step.reason),
        ]),
      ]),
      el("div", { class: "btn-row" }, [
        el("button", { class: "btn primary lg", onclick: step.run }, step.label + " →"),
        step.alt ? el("button", { class: "btn ghost", onclick: step.alt.run }, step.alt.label) : null,
      ]),
    ]));
  }

  // Pengguna baru: onboarding tiga langkah, bukan "tidak ada review".
  const seen = roomQStats().reduce((a, s) => a + (s.seen || 0), 0);
  if (!seen && !hasPausedExam()) {
    const rs = roomSettings();
    const steps = [
      { done: !!(rs.examDate && rs.targetScore != null), text: `Tentukan tanggal ujian & target ${examName()}`, act: openTargetSheet, label: "Atur" },
      { done: !!store.settings.diagnosticDoneAt, text: "Kerjakan tes diagnostik (±15 menit)", act: () => startPractice("diagnostic", { title: "Tes Diagnostik" }), label: "Mulai",
        hide: !(cfg.features.diagnostic && roomQs.length >= 8) },
      { done: false, text: "Terima rencana harian dari pelatih", act: () => go("stats"), label: "Lihat" },
    ].filter(s => !s.hide);
    root.appendChild(el("div", { class: "card onboard" }, [
      el("h3", { class: "mt-0" }, "Mulai dalam 3 langkah"),
      el("ol", { class: "onboard-list" }, steps.map(s => el("li", { class: s.done ? "done" : "" }, [
        el("span", {}, (s.done ? "✓ " : "") + s.text),
        s.done ? null : el("button", { class: "btn sm", onclick: s.act }, s.label),
      ]))),
    ]));
  }

  root.appendChild(todayStrip());

  root.appendChild(el("h3", { class: "section-title sec-gap" }, "Simulasi di ruangan ini"));
  const grid = el("div", { class: "grid" });
  roomPackages().forEach(p => {
    const n = questionsOf(p.id).length;
    const subs = subjectsOf(p.id);
    const meta = [
      el("span", { class: "chip" }, `📝 ${n} soal`),
      el("span", { class: "chip" }, `⏱ ${totalMinutes(p)} menit`),
      el("span", { class: "chip" }, p.mode === "sections" ? `🗂 ${subs.length} sesi` : "🕐 timer global"),
    ];
    const rec = store.records[p.id];
    if (rec && rec.best) meta.push(el("span", { class: "chip record" }, `🏅 Rekor ${rec.best.score} (${rec.best.pct}%)`));
    grid.appendChild(el("div", { class: "card pkg-card" }, [
      el("h3", {}, p.name),
      el("div", { class: "pkg-meta" }, meta),
      subs.length ? el("div", { class: "pkg-meta" }, subs.map(s =>
        el("span", { class: "tag" }, p.mode === "sections" ? `${s} · ${TSRules.fmtMin(p.sectionMinutes[s] || DEFAULT_SECTION_MIN)}m` : s))) : null,
      el("div", { class: "btn-row mt-auto" }, [
        el("button", { class: "btn dark", onclick: () => startExam(p.id), disabled: n === 0 || hasPausedExam() ? "" : null,
          title: hasPausedExam() ? "Selesaikan atau batalkan tryout yang tertunda dulu" : null },
          n === 0 ? "Belum ada soal" : "▶ Mulai Tryout"),
        isAdmin() ? el("button", { class: "btn sm", onclick: () => go("input", p.id) }, "Edit") : null,
      ]),
    ]));
  });
  root.appendChild(grid);
}

/* =========================================================================
   VIEW: INPUT SOAL
   ========================================================================= */
function field(label, input, hint) {
  return el("div", { class: "field" }, [
    el("label", {}, [label, hint ? el("span", { class: "hint" }, "  — " + hint) : null]),
    input,
  ]);
}

function renderInput(focusPkgId) {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, "Input Soal"));

  const select = el("select", { id: "pkgSelect" });
  store.packages.forEach(p => select.appendChild(el("option", { value: p.id }, `${p.name} (${questionsOf(p.id).length} soal)`)));
  if (focusPkgId) select.value = focusPkgId;
  select.addEventListener("change", () => renderInputFor(select.value));

  root.appendChild(el("div", { class: "toolbar" }, [
    el("label", { style: "font-weight:600" }, "Paket:"),
    select,
    el("button", { class: "btn sm", onclick: () => newPackage() }, "+ Paket Baru"),
    el("span", { class: "spacer" }),
    el("button", { class: "btn sm", onclick: () => go("tagbulk") }, "🏷️ Tandai massal"),
    el("button", { class: "btn sm", onclick: exportJSON }, "⬇ Export"),
    el("button", { class: "btn sm", onclick: importJSON }, "⬆ Import"),
  ]));

  if (store.packages.length === 0) {
    root.appendChild(emptyState("📦", "Belum ada paket", "Buat paket dulu untuk menambahkan soal.",
      el("button", { class: "btn primary", onclick: () => newPackage() }, "+ Paket Baru")));
    return;
  }

  root.appendChild(el("div", { id: "inputContainer" }));
  renderInputFor(select.value);
}

function renderInputFor(pkgId) {
  const c = document.getElementById("inputContainer");
  if (!c) return;
  c.innerHTML = "";
  const pkg = pkgById(pkgId);
  if (!pkg) return;

  c.appendChild(buildPackageSettings(pkg));
  c.appendChild(buildQuestionForm(pkgId, null));

  // daftar soal
  const qs = questionsOf(pkgId);
  const list = el("div", { class: "card", style: "margin-top:18px;padding:0" });
  list.appendChild(el("div", { class: "card-head" }, `Daftar Soal (${qs.length})`));
  if (qs.length === 0) {
    list.appendChild(el("div", { class: "empty-state", style: "padding:30px" }, "Belum ada soal pada paket ini."));
  } else {
    qs.forEach((q, i) => {
      list.appendChild(el("div", { class: "bank-item" }, [
        el("div", { class: "qn" }, `${i + 1}.`),
        el("div", { class: "body" }, [
          q.subject ? el("span", { class: "tag" }, q.subject) : null,
          subtopicChip(q),
          difficultyChip(q),
          el("div", { style: "margin:6px 0 4px;white-space:pre-wrap" }, truncate(q.text, 160)),
          el("div", { class: "ans" }, `Kunci: ${answerLetter(q)}. ${truncate(q.options[q.answer], 60)}`),
        ]),
        el("div", { class: "btn-row" }, [
          el("button", { class: "btn sm", onclick: () => openEditForm(pkgId, q.id) }, "Edit"),
          el("button", { class: "btn sm danger", onclick: () => confirmModal("Hapus soal?", "Soal ini akan dihapus permanen.", () => {
            store.questions = store.questions.filter(x => x.id !== q.id);
            saveStore(); toast("Soal dihapus"); renderInputFor(pkgId);
          }) }, "Hapus"),
        ]),
      ]));
    });
  }
  c.appendChild(list);
}

function buildPackageSettings(pkg) {
  const modeSel = el("select", { id: "pkgMode" }, [
    el("option", { value: "sections" }, "Per mata uji (sesi terpisah & terkunci)"),
    el("option", { value: "global" }, "Satu timer global (bebas berpindah)"),
  ]);
  modeSel.value = pkg.mode;
  modeSel.addEventListener("change", () => { pkg.mode = modeSel.value; saveStore(); renderInputFor(pkg.id); });

  const subs = subjectsOf(pkg.id);
  let timingBlock;
  if (pkg.mode === "global") {
    timingBlock = field("Durasi total (menit)", el("input", { type: "number", id: "pkgDur", min: "1", value: pkg.durationMin }));
  } else {
    const rows = subs.length
      ? subs.map(s => el("div", { class: "option-row" }, [
          el("span", { style: "flex:1;font-weight:600" }, s),
          el("input", { type: "number", min: "1", step: "0.5", style: "max-width:120px", "data-subj": s, value: pkg.sectionMinutes[s] || DEFAULT_SECTION_MIN }),
          el("span", { style: "color:var(--ui-ink-soft);font-size:13px" }, "menit"),
        ]))
      : [el("div", { class: "note" }, "Tambahkan soal dengan mata uji dulu — durasi tiap mata uji akan muncul di sini.")];
    timingBlock = el("div", { class: "field" }, [
      el("label", {}, ["Durasi per mata uji ", el("span", { class: "hint" }, "— urutan sesi mengikuti urutan soal pertama tiap mata uji")]),
      ...rows,
    ]);
  }

  const progSel = el("select", { id: "pkgProgram" },
    PROGRAMS.map(pr => el("option", { value: pr }, pr)).concat([el("option", { value: "" }, "— Lainnya / belum dikategorikan —")]));
  progSel.value = PROGRAMS.includes(pkg.program) ? pkg.program : "";

  const shufQ = el("input", { type: "checkbox", id: "shufQ" }); if (pkg.shuffleQuestions) shufQ.checked = true;
  const shufO = el("input", { type: "checkbox", id: "shufO" }); if (pkg.shuffleOptions) shufO.checked = true;

  return el("div", { class: "card mb-18" }, [
    el("h3", { class: "mt-0" }, "⚙️ Pengaturan Paket"),
    field("Nama paket", el("input", { type: "text", id: "pkgName", value: pkg.name })),
    field("Program tryout", progSel, "kategori paket (mis. TPA Bappenas, TOEFL Bappenas, SIMAK UI)"),
    field("Mode waktu", modeSel),
    timingBlock,
    el("div", { class: "field" }, [
      el("label", {}, "Pengacakan tiap percobaan"),
      el("label", { style: "font-weight:400;display:flex;gap:8px;align-items:center;margin-bottom:6px" }, [shufQ, "Acak urutan soal"]),
      el("label", { style: "font-weight:400;display:flex;gap:8px;align-items:center" }, [shufO, "Acak urutan pilihan jawaban"]),
    ]),
    el("div", { class: "btn-row" }, [
      el("button", { class: "btn sm primary", onclick: () => {
        pkg.name = $("#pkgName").value.trim() || pkg.name;
        pkg.program = progSel.value;
        if (pkg.mode === "global") pkg.durationMin = Math.max(1, parseInt($("#pkgDur").value) || pkg.durationMin);
        else document.querySelectorAll("[data-subj]").forEach(inp => {
          pkg.sectionMinutes[inp.getAttribute("data-subj")] = Math.max(1, Math.round((parseFloat(inp.value) || DEFAULT_SECTION_MIN) * 2) / 2);
        });
        pkg.shuffleQuestions = shufQ.checked;
        pkg.shuffleOptions = shufO.checked;
        saveStore(); toast("Pengaturan paket disimpan"); renderInput(pkg.id);
      } }, "Simpan Pengaturan"),
      el("button", { class: "btn sm danger", onclick: () => deletePackage(pkg.id) }, "Hapus Paket"),
    ]),
  ]);
}

function openEditForm(pkgId, qId) {
  renderInputFor(pkgId);
  const c = document.getElementById("inputContainer");
  const oldForm = c.querySelector(".question-form");
  const q = store.questions.find(x => x.id === qId);
  const newForm = buildQuestionForm(pkgId, q);
  oldForm.replaceWith(newForm);
  newForm.scrollIntoView({ behavior: "smooth", block: "center" });
}

function buildQuestionForm(pkgId, existing) {
  const data = existing || { subject: "", text: "", image: "", options: ["", "", "", "", ""], answer: 0, pembahasan: "", optExplain: [] };
  let correctIdx = data.answer;

  const optionRows = OPT_KEYS.map((k, i) => {
    const keyBtn = el("button", { type: "button", class: "opt-key" + (i === correctIdx ? " correct" : ""), title: "Tandai sebagai kunci jawaban" }, k);
    const input = el("input", { type: "text", placeholder: `Pilihan ${k}`, value: data.options[i] || "" });
    const noteInput = el("input", { type: "text", class: "opt-explain-input", placeholder: `Kenapa ${k} salah / catatan (opsional)`, value: (data.optExplain && data.optExplain[i]) || "" });
    keyBtn.addEventListener("click", () => {
      correctIdx = i;
      form.querySelectorAll(".opt-key").forEach((b, bi) => b.classList.toggle("correct", bi === i));
    });
    return el("div", { class: "option-row-group" }, [el("div", { class: "option-row" }, [keyBtn, input]), noteInput]);
  });

  const subjectInput = el("input", { type: "text", placeholder: "mis. Kemampuan Verbal", value: data.subject || "", list: "subjlist" });
  const textInput = el("textarea", { placeholder: "Tulis pertanyaan di sini..." }, data.text || "");
  const imgInput = el("input", { type: "text", placeholder: "URL gambar (opsional)", value: data.image || "" });
  const pembInput = el("textarea", { placeholder: "Pembahasan / penjelasan jawaban (opsional) — jangan tulis \"Jawaban: C\"; huruf berubah saat opsi diacak" }, data.pembahasan || "");
  const noShufIn = el("input", { type: "checkbox" }); if (data.noShuffle) noShufIn.checked = true;
  const stepsInput = el("textarea", { placeholder: "Satu langkah per baris (opsional)\nmis. Diketahui rata-rata 5 bilangan = 14\nJumlah = 5 × 14 = 70\n…" }, (Array.isArray(data.steps) ? data.steps : []).join("\n"));

  const datalist = el("datalist", { id: "subjlist" });
  [...new Set([...PRESET_SUBJECTS, ...store.questions.map(q => q.subject).filter(Boolean)])]
    .forEach(s => datalist.appendChild(el("option", { value: s })));

  // Sub-topik: input + datalist yang mengikuti mata uji (sumber: judul topik materi).
  const subtopicInput = el("input", { type: "text", placeholder: "mis. Analogi (opsional)", value: data.subtopic || "", list: "subtoplist" });
  const subtopicDatalist = el("datalist", { id: "subtoplist" });
  function refreshSubtopics() {
    subtopicDatalist.innerHTML = "";
    subtopicsOf(subjectInput.value.trim()).forEach(t => subtopicDatalist.appendChild(el("option", { value: t })));
  }
  refreshSubtopics();
  subjectInput.addEventListener("input", refreshSubtopics);
  // Auto-suggest ringan: isi sub-topik saat selesai mengetik soal bila masih kosong.
  textInput.addEventListener("blur", () => {
    if (subtopicInput.value.trim()) return;
    const s = suggestSubtopic(subjectInput.value.trim(), textInput.value);
    if (s) subtopicInput.value = s;
  });

  // Tingkat kesulitan: segmented control 3 level, klik lagi untuk kosongkan.
  let diff = DIFFICULTY_LEVELS.includes(data.difficulty) ? data.difficulty : null;
  const diffWrap = el("div", { class: "diff-seg" }, DIFFICULTY_LEVELS.map(lv =>
    el("button", { type: "button", class: "diff-btn" + (diff === lv ? " active" : ""), onclick: function () {
      diff = (diff === lv) ? null : lv;
      diffWrap.querySelectorAll(".diff-btn").forEach((x, xi) => x.classList.toggle("active", DIFFICULTY_LEVELS[xi] === diff));
    } }, `${DIFFICULTY[lv].icon} ${DIFFICULTY[lv].label}`)));

  const isEdit = !!existing;
  const form = el("div", { class: "card question-form" }, [
    el("h3", { class: "mt-0" }, isEdit ? "✏️ Edit Soal" : "➕ Tambah Soal"),
    datalist,
    subtopicDatalist,
    field("Mata uji / kategori", subjectInput, "ketik atau pilih"),
    field("Sub-topik", subtopicInput, "ketik atau pilih — untuk evaluasi & latihan per topik (opsional)"),
    field("Tingkat kesulitan", diffWrap, "opsional — untuk prediksi skor & latihan zona tantangan"),
    field("Pertanyaan", textInput, "rumus: apit dengan $...$ — mis. $\\frac{a}{b}$, $x^2$, $\\sqrt{x}$, $\\pi$, $\\leq$"),
    field("Gambar", imgInput, "opsional, tempel link gambar"),
    el("label", { style: "font-weight:400;display:flex;gap:8px;align-items:center;margin:-4px 0 12px" }, [noShufIn,
      "Jangan acak urutan pilihan (wajib untuk Written Expression {{A|teks}} dan opsi seperti \"Semua benar\")"]),
    el("div", { class: "field" }, [
      el("label", {}, ["Pilihan jawaban ", el("span", { class: "hint" }, "— klik huruf untuk menandai kunci jawaban; isi catatan tiap pilihan untuk umpan balik kenapa salah")]),
      ...optionRows,
    ]),
    field("Pembahasan", pembInput),
    field("Langkah penyelesaian", stepsInput, "satu langkah per baris — tampil bernomor & bisa dilipat; mendukung rumus $...$"),
    el("div", { class: "btn-row" }, [
      el("button", { class: "btn primary", onclick: () => {
        const opts = optionRows.map(r => r.querySelector(".option-row input").value.trim());
        const optExplain = optionRows.map(r => r.querySelector(".opt-explain-input").value.trim());
        const text = textInput.value.trim();
        if (!text) { toast("Pertanyaan tidak boleh kosong"); return; }
        if (opts.filter(o => o).length < 2) { toast("Isi minimal 2 pilihan jawaban"); return; }
        if (!opts[correctIdx]) { toast("Pilihan yang ditandai kunci masih kosong"); return; }
        const steps = stepsInput.value.split("\n").map(s => s.trim()).filter(Boolean);
        const payload = { subject: subjectInput.value.trim(), subtopic: subtopicInput.value.trim(), difficulty: diff, text, image: imgInput.value.trim(), options: opts, answer: correctIdx, pembahasan: pembInput.value.trim(), optExplain, steps, noShuffle: noShufIn.checked || undefined };
        const pkgP = pkgById(pkgId), progP = pkgP ? programOf(pkgP) : "";
        const issues = TSRules.validateQuestion(payload, { options: roomConfig(progP).options, subjects: roomSubjects(progP) });
        const hard = issues.filter(isHardIssue);
        if (hard.length) { toast("Belum bisa disimpan: " + hard[0]); return; }
        if (issues.length) toast("Catatan: " + issues[0]);
        if (isEdit) { Object.assign(existing, payload); toast("Soal diperbarui"); }
        else { store.questions.push({ id: uid(), packageId: pkgId, ...payload }); toast("Soal ditambahkan"); }
        saveStore(); renderInputFor(pkgId);
      } }, isEdit ? "Simpan Perubahan" : "Tambahkan Soal"),
      isEdit ? el("button", { class: "btn", onclick: () => renderInputFor(pkgId) }, "Batal") : null,
    ]),
  ]);
  return form;
}

/* ---------- Tandai Massal (bulk-tag sub-topik & kesulitan) ---------- */
function isTagComplete(q) { return !!q.subtopic && DIFFICULTY_LEVELS.includes(q.difficulty); }

function tagBulkRow(q) {
  const listId = "stl-" + q.id;
  const dl = el("datalist", { id: listId }, subtopicsOf(q.subject).map(t => el("option", { value: t })));
  const suggested = q.subtopic ? "" : suggestSubtopic(q.subject, q.text);
  const sub = el("input", { type: "text", class: "tb-sub", list: listId, value: q.subtopic || "",
    placeholder: suggested ? `saran: ${suggested}` : "sub-topik (opsional)" });
  const row = el("div", { class: "tb-row" });
  function refresh() { row.classList.toggle("tb-done", isTagComplete(q)); }
  sub.addEventListener("change", () => { q.subtopic = sub.value.trim(); saveStore(); refresh(); });

  let diff = DIFFICULTY_LEVELS.includes(q.difficulty) ? q.difficulty : null;
  const diffWrap = el("div", { class: "diff-seg tb-diff" }, DIFFICULTY_LEVELS.map(lv =>
    el("button", { type: "button", class: "diff-btn" + (diff === lv ? " active" : ""), onclick: function () {
      diff = (diff === lv) ? null : lv; q.difficulty = diff; saveStore();
      diffWrap.querySelectorAll(".diff-btn").forEach((x, xi) => x.classList.toggle("active", DIFFICULTY_LEVELS[xi] === diff));
      refresh();
    } }, `${DIFFICULTY[lv].icon} ${DIFFICULTY[lv].label}`)));

  row.append(
    el("div", { class: "tb-text" }, truncate(q.text, 110)),
    el("div", { class: "tb-controls" }, [sub, diffWrap]),
    dl,
  );
  refresh();
  return row;
}

function renderTagBulk() {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, "Tandai Massal"));
  root.appendChild(el("button", { class: "btn sm mb-12", onclick: () => go("input") }, "← Kembali ke Input Soal"));

  const all = store.questions;
  const untagged = all.filter(q => !isTagComplete(q));
  const done = all.length - untagged.length;
  root.appendChild(el("div", { class: "note mb-14" },
    all.length ? `${done} dari ${all.length} soal sudah lengkap (sub-topik + kesulitan). Sisa ${untagged.length}.` : "Belum ada soal."));

  if (!untagged.length) {
    root.appendChild(emptyState("✅", "Semua soal sudah ditandai",
      "Sub-topik & tingkat kesulitan lengkap. Heatmap per topik akan terisi seiring kamu & user berlatih.",
      el("button", { class: "btn primary", onclick: () => go("stats") }, "Lihat Statistik")));
    return;
  }

  // Tombol percepat: terapkan saran sub-topik otomatis ke soal yang belum punya sub-topik.
  const canSuggest = untagged.filter(q => !q.subtopic && suggestSubtopic(q.subject, q.text)).length;
  if (canSuggest) {
    root.appendChild(el("div", { class: "btn-row mb-14" }, [
      el("button", { class: "btn primary", onclick: () => {
        let n = 0;
        store.questions.forEach(q => { if (!q.subtopic) { const s = suggestSubtopic(q.subject, q.text); if (s) { q.subtopic = s; n++; } } });
        saveStore(); toast(`${n} sub-topik terisi dari saran — cek & lengkapi kesulitan`); renderTagBulk();
      } }, `✨ Terapkan saran sub-topik (${canSuggest})`),
      el("span", { class: "hint self-center" }, "tetap bisa diubah manual"),
    ]));
  }

  // Kelompokkan per mata uji.
  const bySubject = {};
  untagged.forEach(q => { const s = q.subject || "Lainnya"; (bySubject[s] = bySubject[s] || []).push(q); });
  Object.entries(bySubject).forEach(([subject, qs]) => {
    const card = el("div", { class: "card mb-16" }, [el("h3", { class: "mt-0" }, `${subject} · ${qs.length} soal`)]);
    qs.forEach(q => card.appendChild(tagBulkRow(q)));
    root.appendChild(card);
  });
}

function newPackage() {
  const id = uid();
  store.packages.push({ id, name: `Paket Baru ${store.packages.length + 1}`, program: activeProgram() || PROGRAMS[0], mode: "sections", durationMin: 90, sectionMinutes: {}, shuffleQuestions: true, shuffleOptions: true, createdAt: Date.now() });
  saveStore(); go("input", id); toast("Paket baru dibuat");
}
function deletePackage(pkgId) {
  confirmModal("Hapus paket?", "Paket beserta semua soalnya akan dihapus permanen.", () => {
    store.packages = store.packages.filter(p => p.id !== pkgId);
    store.questions = store.questions.filter(q => q.packageId !== pkgId);
    saveStore(); toast("Paket dihapus"); go("input");
  });
}

/* ---------- Export / Import ---------- */
function exportJSON() {
  const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `tryout-superr-${(activeProgram() || "semua").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.appendChild(a); a.click(); a.remove(); toast("Data diekspor");
}
// Gabungkan data import ke store yang ada.
// Paket digabung (soal ditambahkan ke paket yang ada) bila `id` yang ditulis di file
// cocok dengan paket yang sudah ada, ATAU nama+program-nya sama — sehingga batch
// soal (mis. per mata uji, dengan id paket yang sama) menyatu jadi SATU paket.
// Bila tak ada yang cocok, paket dibuat baru (id dari file dipertahankan bila belum
// dipakai paket lain, selain itu diberi id unik agar tak bentrok).
function mergeImported(data) {
  const idMap = {};
  const firstOrigId = data.packages[0] ? data.packages[0].id : null;
  data.packages.forEach(p => {
    const origId = p.id;
    const existing = store.packages.find(x => x.id === origId)
      || store.packages.find(x => x.name === p.name && (x.program || "") === (p.program || ""));
    if (existing) {
      idMap[origId] = existing.id; // gabung ke paket yang sudah ada
      // Lengkapi durasi per mata uji yang belum ada di paket tujuan.
      if (p.sectionMinutes) for (const [k, v] of Object.entries(p.sectionMinutes))
        if (existing.sectionMinutes[k] == null) existing.sectionMinutes[k] = v;
      if (Array.isArray(p.passages)) { // bacaan baru ikut digabung (id sama = diperbarui)
        existing.passages = Array.isArray(existing.passages) ? existing.passages : [];
        p.passages.forEach(ps => { const i = existing.passages.findIndex(x => x.id === ps.id); if (i >= 0) existing.passages[i] = ps; else existing.passages.push(ps); });
      }
    } else {
      const newId = (origId && !store.packages.some(x => x.id === origId)) ? origId : uid();
      p.id = newId; idMap[origId] = newId;
      store.packages.push(p);
    }
  });
  const fallback = idMap[firstOrigId] || (store.packages[0] && store.packages[0].id) || null;
  data.questions.forEach(q => { q.id = uid(); q.packageId = idMap[q.packageId] || fallback; });
  store.questions.push(...data.questions);
}

/* Validator impor (P0-7): masalah "keras" (opsi kembar/setara, kunci di luar rentang, jumlah opsi)
   menolak impor; masalah "lunak" (huruf di pembahasan, mata uji di luar blueprint) hanya diperingatkan. */
function isHardIssue(msg) { return !/pembahasan menyebut|tidak ada di ruangan/.test(msg); }
function importIssues(data) {
  const out = [];
  data.questions.forEach((q, i) => {
    const pkg = data.packages.find(p => p.id === q.packageId);
    const prog = pkg ? programOf(pkg) : "";
    TSRules.validateQuestion(q, { options: roomConfig(prog).options, subjects: roomSubjects(prog) })
      .forEach(msg => out.push({ no: i + 1, msg, hard: isHardIssue(msg), text: truncate(q.text, 60) }));
  });
  return out;
}
function importJSON() {
  const input = el("input", { type: "file", accept: "application/json" });
  input.addEventListener("change", () => {
    const file = input.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = prepareImported(JSON.parse(reader.result));
        showImportChoice(data);
      } catch (e) { toast("File tidak valid"); }
    };
    reader.readAsText(file);
  });
  input.click();
}

function showImportChoice(data) {
  const np = data.packages.length, nq = data.questions.length;
  const overlay = el("div", { class: "modal-overlay" });
  const close = () => overlay.remove();
  const issues = importIssues(data), hard = issues.filter(x => x.hard);
  const issueList = issues.length ? el("div", { class: "note", style: "margin-bottom:12px;max-height:220px;overflow:auto" }, [
    el("strong", {}, hard.length ? `${hard.length} masalah harus diperbaiki dulu:` : `${issues.length} catatan (impor tetap bisa):`),
    el("ul", { style: "margin:6px 0 0;padding-left:18px" }, issues.slice(0, 40).map(x =>
      el("li", {}, `Soal #${x.no}: ${x.msg} — "${x.text}"`))),
  ]) : null;
  if (hard.length) {
    overlay.appendChild(el("div", { class: "modal", role: "dialog", "aria-modal": "true" }, [
      el("h3", {}, "Impor ditolak"),
      el("p", {}, `File berisi ${np} paket & ${nq} soal, tetapi ada soal yang belum sesuai aturan ruangannya (kunci bisa salah atau format tidak cocok). Perbaiki di file lalu impor ulang.`),
      issueList,
      el("div", { class: "btn-row jc-end" }, [el("button", { class: "btn primary", onclick: close }, "Mengerti")]),
    ]));
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
    return;
  }
  overlay.appendChild(el("div", { class: "modal" }, [
    el("h3", {}, "Import data"),
    el("p", {}, `File berisi ${np} paket & ${nq} soal. Pilih cara import:`),
    issueList,
    el("div", { class: "note mb-16" },
      "Tambahkan = paket baru digabung ke yang sudah ada (data lama aman). Ganti semua = seluruh data sekarang dihapus dan diganti isi file."),
    el("div", { class: "btn-row jc-end" }, [
      el("button", { class: "btn", onclick: close }, "Batal"),
      el("button", { class: "btn danger", onclick: () => {
        store = data; saveStore(); close(); toast("Data diganti seluruhnya"); go("input");
      } }, "Ganti semua"),
      el("button", { class: "btn primary", onclick: () => {
        mergeImported(data); saveStore(); close(); toast(`${np} paket ditambahkan`); go("input", store.packages[store.packages.length - 1].id);
      } }, "Tambahkan"),
    ]),
  ]));
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.body.appendChild(overlay);
}

/* =========================================================================
   VIEW: BANK SOAL
   ========================================================================= */
/* Blok "Materi & Pembahasan" untuk satu soal di Bank Soal. */
function questionMateri(q) {
  const m = MATERI[q.subject];
  const kids = [];

  kids.push(q.pembahasan
    ? el("div", { class: "pembahasan mt-0" }, [el("strong", {}, "Pembahasan: "), el("span", { html: renderMath(q.pembahasan) })])
    : el("div", { class: "note mt-0" }, "Belum ada pembahasan untuk soal ini. Tambahkan lewat menu Input Soal → Edit."));
  const sbBank = stepsBlock(q); if (sbBank) kids.push(sbBank);

  if (m) {
    kids.push(el("div", { class: "materi-ref" }, [
      el("div", { style: "font-size:13px;margin-bottom:6px" },
        [el("span", { class: "materi-ic", style: "font-size:18px;margin-right:6px" }, m.icon),
         el("strong", {}, "Materi terkait: "), q.subject]),
      el("ul", { class: "materi-list" }, m.topics.map(t => el("li", { class: q.subtopic === t.h ? "materi-li-active" : "" }, t.h))),
      el("button", { class: "btn sm", style: "margin-top:8px", onclick: () => go("materi", { subject: q.subject, topic: q.subtopic || null }) }, "📘 Buka materi lengkap →"),
    ]));
  }

  return el("details", { class: "bank-materi" }, [
    el("summary", {}, "📖 Materi & Pembahasan"),
    el("div", { class: "bank-materi-body" }, kids),
  ]);
}

// Analitik distraktor: distribusi pilihan jawaban per soal (dari qstats.picks).
// Bantu deteksi distraktor lemah (tak pernah dipilih) & opsi "menjebak" (lebih laris dari kunci).
function distractorBlock(q) {
  const st = store.qstats[q.id];
  if (!st || !Array.isArray(st.picks)) return null;
  const n = q.options.length;
  const picks = []; let total = 0;
  for (let k = 0; k < n; k++) { const c = st.picks[k] || 0; picks.push(c); total += c; }
  if (total < 3) return null; // data belum cukup untuk disimpulkan
  const keyCount = picks[q.answer] || 0;
  const rows = picks.map((c, k) => {
    const pct = Math.round((c / total) * 100), isKey = k === q.answer, tone = isKey ? "good" : "bad";
    const flags = [];
    if (isAdmin() && !isKey) {
      if (c === 0 && st.seen >= 8) flags.push("distraktor lemah");
      else if (c > keyCount) flags.push("menjebak");
    }
    return el("div", { class: "mastery-row" }, [
      el("div", { class: "mr-head" }, [
        el("strong", {}, `${OPT_KEYS[k]}${isKey ? " ✓ kunci" : ""}`),
        el("span", { class: "mr-acc " + tone }, `${pct}% (${c})`),
      ]),
      el("div", { class: "meter" }, [el("div", { class: "meter-fill " + tone, style: `width:${pct}%` })]),
      flags.length ? el("div", { class: "mr-meta" }, [el("span", { class: "chip yellow" }, "⚠️ " + flags.join(", "))]) : null,
    ]);
  });
  return el("details", { class: "bank-materi" }, [
    el("summary", {}, `📊 Distribusi jawaban (${total}×)`),
    el("div", { class: "bank-materi-body" }, rows),
  ]);
}
function renderBank() {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, `Bank Soal · ${activeProgram()}`));
  if (roomQuestions().length === 0) {
    root.appendChild(emptyState("🗂", "Bank soal ruangan ini kosong", "Belum ada soal untuk program ini.",
      isAdmin() ? el("button", { class: "btn primary", onclick: () => go("input") }, "Input Soal")
                : el("button", { class: "btn", onclick: () => go("lobby") }, "⇄ Ganti ruangan")));
    return;
  }
  roomPackages().forEach(p => {
    const qs = questionsOf(p.id);
    if (qs.length === 0) return;
    const card = el("div", { class: "card", style: "margin-bottom:18px;padding:0" });
    card.appendChild(el("div", { style: "padding:16px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px" }, [
      el("div", {}, [
        el("strong", {}, `${p.name} · ${qs.length} soal · ${totalMinutes(p)} menit`),
      ]),
      el("button", { class: "btn sm primary", onclick: () => startExam(p.id) }, "▶ Tryout"),
    ]));
    qs.forEach((q, i) => card.appendChild(el("div", { class: "bank-item" }, [
      el("div", { class: "qn" }, `${i + 1}.`),
      el("div", { class: "body" }, [
        q.subject ? el("span", { class: "tag" }, q.subject) : null,
        subtopicChip(q),
        difficultyChip(q),
        el("div", { style: "margin:6px 0;white-space:pre-wrap", html: renderMath(q.text) }),
        el("div", { class: "ans", html: `Kunci: ${answerLetter(q)}. ${renderMath(q.options[q.answer])}` }),
        questionMateri(q),
        distractorBlock(q),
      ]),
    ])));
    root.appendChild(card);
  });
}

/* =========================================================================
   VIEW: MATERI
   ========================================================================= */
function subjectCounts() {
  const counts = {};
  roomQuestions().forEach(q => { const s = q.subject || "Lainnya"; counts[s] = (counts[s] || 0) + 1; });
  return counts;
}

// Satu butir accordion (judul + isi yang dibangun lewat callback). Tertutup secara default.
function materiAcc(title, build) {
  const sum = el("summary", { class: "materi-acc-head" }, [el("span", { class: "materi-acc-title" }, title)]);
  const body = el("div", { class: "materi-acc-body" });
  build(body);
  return el("details", { class: "materi-acc" }, [sum, body]);
}

// Konten satu mata uji: intro + accordion pengetahuan dasar + accordion topik soal.
// openTopic (opsional): judul topik yang dibuka & disorot otomatis (deep-link dari Statistik).
function materiContent(subject, count, openTopic) {
  const m = MATERI[subject];
  const wrap = el("div", { class: "card materi-content" });
  wrap.appendChild(el("div", { class: "materi-content-head" }, [
    el("span", { class: "materi-ic" }, m ? m.icon : "📘"),
    el("div", { class: "materi-content-title" }, [
      el("h3", {}, subject),
      count != null ? el("span", { class: "chip yellow" }, `${count} soal`) : null,
    ]),
  ]));

  if (!m) {
    wrap.appendChild(el("p", { class: "materi-intro" },
      "Belum ada materi bawaan untuk jenis soal ini. Pelajari pola soalnya langsung di Bank Soal beserta kunci & pembahasan."));
    if (count != null && count > 0 && isAdmin())
      wrap.appendChild(el("button", { class: "btn sm mt-8", onclick: () => go("bank") }, "Lihat soal di Bank Soal →"));
    return wrap;
  }

  wrap.appendChild(el("p", { class: "materi-intro" }, m.intro));

  if (m.guide && m.guide.length) {
    wrap.appendChild(el("div", { class: "materi-section-label" }, "📚 Pengetahuan Dasar & Cara Belajar"));
    m.guide.forEach(g => wrap.appendChild(materiAcc(g.h, body => {
      if (g.body) body.appendChild(el("p", { class: "materi-guide-body" }, g.body));
      if (g.points) body.appendChild(el("ul", { class: "materi-list" }, g.points.map(p => el("li", {}, p))));
      if (g.example) body.appendChild(el("div", { class: "materi-example" }, [el("strong", {}, "Contoh: "), g.example]));
    })));
  }

  wrap.appendChild(el("div", { class: "materi-section-label" }, "🎯 Topik Soal & Strategi"));
  m.topics.forEach(t => {
    const acc = materiAcc(t.h, body => {
      body.appendChild(el("ul", { class: "materi-list" }, t.points.map(p => el("li", {}, p))));
      if (t.example) body.appendChild(el("div", { class: "materi-example" }, [el("strong", {}, "Contoh soal: "), t.example]));
    });
    if (openTopic && t.h === openTopic) { acc.setAttribute("open", ""); acc.classList.add("materi-acc-target"); }
    wrap.appendChild(acc);
  });

  if (count != null && count > 0 && isAdmin()) {
    wrap.appendChild(el("div", { class: "btn-row mt-16" }, [
      el("button", { class: "btn sm", onclick: () => go("bank") }, "Lihat soal di Bank Soal →"),
    ]));
  }
  return wrap;
}

let materiSubject = null; // mata uji yang sedang dibuka di tab Materi

function renderMateri(arg) {
  // Deep-link dari Statistik: { subject, topic } → buka tab & sorot topik tsb.
  let openTopic = null;
  if (arg && arg.subject) { materiSubject = arg.subject; openTopic = arg.topic || null; }
  const root = app();
  root.innerHTML = "";
  document.body.classList.remove("auth-screen");
  root.appendChild(el("h1", { class: "page-title" }, "Materi"));

  const counts = subjectCounts();
  const subjects = Object.keys(counts);

  // Daftar mata uji yang ditampilkan beserta jumlah soalnya.
  let list;
  if (subjects.length === 0) {
    root.appendChild(el("div", { class: "note mb-16" },
      `Bank soal masih kosong. Berikut materi umum jenis soal ${examName()}.`));
    list = Object.keys(MATERI).map(s => ({ subject: s, count: null }));
  } else {
    const ordered = [
      ...Object.keys(MATERI).filter(s => subjects.includes(s)),
      ...subjects.filter(s => !MATERI[s]),
    ];
    list = ordered.map(s => ({ subject: s, count: counts[s] }));
  }
  if (!list.length) return;

  // Pertahankan pilihan jika masih tersedia; jika tidak, ambil yang pertama.
  if (!list.some(x => x.subject === materiSubject)) materiSubject = list[0].subject;

  // Tab pemilih mata uji.
  root.appendChild(el("div", { class: "materi-tabs" }, list.map(x => {
    const m = MATERI[x.subject];
    return el("button", {
      class: "materi-tab" + (x.subject === materiSubject ? " active" : ""),
      onclick: () => { materiSubject = x.subject; renderMateri(); window.scrollTo(0, 0); },
    }, [el("span", { class: "mt-ic" }, m ? m.icon : "📘"), el("span", {}, x.subject)]);
  })));

  // Konten mata uji aktif.
  const active = list.find(x => x.subject === materiSubject);
  root.appendChild(materiContent(active.subject, active.count, openTopic));
  if (openTopic) {
    const target = root.querySelector(".materi-acc-target");
    if (target && target.scrollIntoView) setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  }
}

/* =========================================================================
   VIEW: PENCAPAIAN (Achievements & Rekor)
   ========================================================================= */
function fmtDate(ts) {
  try { return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }); }
  catch (e) { return ""; }
}

let statsTab = "ready"; // tab Statistik: "ready" | "weak" | "habit" | "journal" | "achievements"
// Re-render Pencapaian di konteks yang tepat (tab Statistik atau halaman tersendiri).
function rerenderAchievements() { if (statsTab === "achievements") renderStats(); else renderAchievements(); }
function renderAchievements() {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, "Pencapaian"));
  achievementsBody(root);
}
// Isi Pencapaian (badge + rekor) — bisa ditanam di tab Statistik atau halaman sendiri.
function achievementsBody(root) {
  const unlocked = ACHIEVEMENTS.filter(a => store.achievements[a.id]).length;
  const totalAttempts = Object.values(store.records).reduce((a, x) => a + (x.attempts || 0), 0);

  // ----- Ringkasan -----
  root.appendChild(el("div", { class: "ach-summary" }, [
    el("div", { class: "ach-stat" }, [el("b", {}, `${unlocked}/${ACHIEVEMENTS.length}`), el("span", {}, "Badge terbuka")]),
    el("div", { class: "ach-stat" }, [el("b", {}, String(totalAttempts)), el("span", {}, "Tryout selesai")]),
    el("div", { class: "ach-stat" }, [el("b", {}, String(Object.keys(store.records).length)), el("span", {}, "Paket dikerjakan")]),
  ]));

  // ----- Grid badge -----
  const grid = el("div", { class: "ach-grid" });
  ACHIEVEMENTS.forEach(a => {
    const at = store.achievements[a.id];
    grid.appendChild(el("div", { class: "ach-badge" + (at ? " unlocked" : " locked") }, [
      el("div", { class: "ach-ic" }, at ? a.icon : "🔒"),
      el("div", { class: "ach-info" }, [
        el("strong", {}, a.name),
        el("span", {}, a.desc),
        at ? el("span", { class: "ach-date" }, "Terbuka " + fmtDate(at)) : null,
      ]),
    ]));
  });
  root.appendChild(el("div", { class: "card mb-18" }, [
    el("h3", { class: "mt-0" }, "Badge"),
    grid,
  ]));

  // ----- Rekor per paket -----
  const recEntries = roomPackages().filter(p => store.records[p.id] && store.records[p.id].best);
  if (recEntries.length === 0) {
    root.appendChild(el("div", { class: "note" }, "Belum ada rekor. Selesaikan sebuah tryout di Beranda untuk mencatat skor tertinggi pertamamu."));
  } else {
    const card = el("div", { class: "card p-0" });
    card.appendChild(el("div", { class: "card-head" }, "🏅 Rekor Tertinggi per Paket"));
    const table = el("table", { class: "subj" });
    table.appendChild(el("tr", {}, [el("th", {}, "Paket"), el("th", {}, "Rekor"), el("th", {}, "%"), el("th", {}, "Percobaan"), el("th", {}, "Tanggal"), el("th", {}, "")]));
    recEntries.forEach(p => {
      const rec = store.records[p.id];
      table.appendChild(el("tr", {}, [
        el("td", {}, p.name),
        el("td", {}, String(rec.best.score)),
        el("td", {}, rec.best.pct + "%"),
        el("td", {}, String(rec.attempts)),
        el("td", {}, fmtDate(rec.best.date)),
        el("td", {}, el("button", { class: "btn sm danger", title: "Hapus rekor paket ini",
          onclick: () => confirmModal("Hapus rekor paket ini?",
            `Rekor & riwayat untuk "${p.name}" akan dihapus. Badge tidak terpengaruh.`, () => {
              delete store.records[p.id];
              saveStore(); toast("Rekor paket dihapus"); rerenderAchievements();
            }, "Ya, hapus") }, "Hapus")),
      ]));
    });
    card.appendChild(el("div", { class: "table-scroll" }, [table]));
    root.appendChild(card);

    root.appendChild(el("div", { class: "btn-row mt-18" }, [
      el("button", { class: "btn sm danger", onclick: () => confirmModal("Reset rekor & pencapaian?",
        "Semua rekor skor, riwayat, dan badge yang terbuka akan dihapus permanen. Soal & paket tidak terpengaruh.", () => {
          store.records = {}; store.achievements = {};
          saveStore(); toast("Rekor & pencapaian direset"); rerenderAchievements();
        }, "Ya, reset") }, "Reset rekor & pencapaian"),
    ]));
  }
}

/* =========================================================================
   EXAM ENGINE
   ========================================================================= */
function prepareQuestion(q, shuffleOpts) {
  // order = daftar indeks pilihan (non-kosong) dalam urutan tampil
  const imgs = Array.isArray(q.optionImages) ? q.optionImages : [];
  let order = q.options.map((o, i) => ({ o, i })).filter(x => String(x.o || "").trim() !== "" || String(imgs[x.i] || "").trim() !== "").map(x => x.i);
  if (shuffleOpts) order = shuffle(order);
  return { ...q, order };
}
// Kunci + pembahasan (P0-4): huruf kunci dihitung dari urutan TAMPIL (q.order), dan rujukan
// "Jawaban: X." di teks pembahasan dibuang karena hurufnya berubah saat opsi diacak.
function answerKeyLine(q) {
  const pos = Array.isArray(q.order) ? q.order.indexOf(q.answer) : -1;
  return (pos >= 0 ? OPT_KEYS[pos] : answerLetter(q)) + ". " + q.options[q.answer];
}
function pembahasanBlock(q) {
  const text = TSRules.stripAnswerLetter(q.pembahasan);
  return el("div", { class: "pembahasan" }, [
    el("div", {}, [el("strong", {}, "Kunci: "), el("span", { html: renderMath(answerKeyLine(q)) })]),
    text ? el("div", { class: "mt-6" }, [el("strong", {}, "Pembahasan: "), el("span", { html: renderMath(text) })]) : null,
  ]);
}
// Pembahasan langkah-demi-langkah (opsional): daftar bernomor yang bisa dilipat.
function stepsBlock(q, open) {
  const steps = Array.isArray(q.steps) ? q.steps.filter(s => String(s || "").trim()) : [];
  if (!steps.length) return null;
  const det = el("details", Object.assign({ class: "steps-block" }, open ? { open: "" } : {}));
  det.appendChild(el("summary", {}, `🪜 Langkah penyelesaian (${steps.length})`));
  const ol = el("ol", { class: "steps-list" });
  steps.forEach(s => ol.appendChild(el("li", { html: renderMath(s) })));
  det.appendChild(ol);
  return det;
}
// Umpan balik per-distraktor: penjelasan kenapa sebuah pilihan benar/salah (jika ada).
function optNoteEl(q, origIdx, isCorrect) {
  const note = q.optExplain && q.optExplain[origIdx];
  if (!note || !String(note).trim()) return null;
  return el("div", { class: "opt-note " + (isCorrect ? "correct" : "wrong"), html: renderMath(note) });
}
// "Jebakan langgananmu" (QW2): opsi SALAH yang paling sering kamu pilih di soal ini (≥2×).
// Pakai picks[] yang sudah terekam + optExplain. Dirujuk lewat ISI opsi, bukan huruf,
// karena urutan pilihan diacak tiap tampil. Menyasar miskonsepsi yang berulang.
function recurringTrapBlock(q) {
  const st = store.qstats[q.id];
  if (!st || !Array.isArray(st.picks)) return null;
  let trapIdx = -1, trapN = 0;
  st.picks.forEach((c, k) => { if (k !== q.answer && (c || 0) > trapN) { trapN = c || 0; trapIdx = k; } });
  if (trapIdx < 0 || trapN < 2) return null;
  const why = q.optExplain && q.optExplain[trapIdx] && String(q.optExplain[trapIdx]).trim();
  const box = el("div", { class: "trap-block" }, [
    el("div", { class: "trap-head" }, [
      el("strong", {}, `⚠️ Jebakan langgananmu (${trapN}×): `),
      el("span", { html: renderMath(q.options[trapIdx]) }),
    ]),
  ]);
  box.appendChild(el("div", { class: "trap-why", html: why ? renderMath(why)
    : "Kamu berulang kali tergoda pilihan ini — cermati apa yang membedakannya dari kunci sebelum menjawab." }));
  return box;
}
// Self-explanation (QW1): minta user menjelaskan ulang dengan kata-katanya sendiri kenapa
// kuncinya benar. Muncul saat salah/kosong — momen paling produktif untuk koreksi miskonsepsi.
// Tersimpan ke store.qnotes (sama dengan Jurnal Kesalahan), jadi tak menambah model data baru.
function selfExplainBlock(q) {
  const wrap = el("div", { class: "self-explain" }, [
    el("div", { class: "se-label" }, "✍️ Jelaskan dengan bahasamu sendiri: kenapa kuncinya benar?"),
  ]);
  const ta = el("textarea", { rows: "2", placeholder: "Menjelaskan ulang pakai kalimatmu sendiri membuat ingatannya jauh lebih melekat…", class: "w-full" }, store.qnotes[q.id] || "");
  ta.addEventListener("change", () => {
    const v = ta.value.trim();
    if (v) store.qnotes[q.id] = v; else delete store.qnotes[q.id];
    saveStore(); toast("Tersimpan di Jurnal Kesalahan");
  });
  wrap.appendChild(ta);
  return wrap;
}

// Urutan sesi: pkg.sectionOrder (opsional) bila ada, selain itu urutan kemunculan soal. Setara di bot/core.js.
function sortSections(order, pref) {
  if (!Array.isArray(pref) || !pref.length) return order;
  const rank = (s) => { const i = pref.indexOf(s); return i < 0 ? pref.length : i; };
  const pos = new Map(order.map((s, i) => [s, i]));
  return order.sort((a, b) => rank(a) - rank(b) || pos.get(a) - pos.get(b));
}
function buildSections(pkg, qs) {
  if (pkg.mode === "sections") {
    const order = [], map = {};
    qs.forEach(q => { const s = q.subject || "Lainnya"; if (!map[s]) { map[s] = []; order.push(s); } map[s].push(q); });
    sortSections(order, pkg.sectionOrder);
    return order.map(s => ({ subject: s, minutes: pkg.sectionMinutes[s] || DEFAULT_SECTION_MIN, qs: map[s] }));
  }
  return [{ subject: null, minutes: pkg.durationMin, qs }];
}

// Klik "Mulai" → tampilkan dulu layar konfirmasi (aturan & cara pakai), baru mulai.
function startExam(pkgId) {
  const pkg = pkgById(pkgId);
  const qs = questionsOf(pkgId);
  if (!pkg || qs.length === 0) { toast("Paket belum punya soal"); return; }
  go("examintro", pkgId);
}

// Layar konfirmasi pra-tryout: ringkasan + aturan + cara pakai (tidak tampil saat ujian berjalan).
function renderExamIntro(pkgId) {
  const pkg = pkgById(pkgId);
  const qs = pkg ? questionsOf(pkgId) : [];
  if (!pkg || qs.length === 0) { toast("Paket belum punya soal"); go("home"); return; }
  const root = app();
  root.innerHTML = "";
  const sections = buildSections(pkg, qs);
  const totalMin = sections.reduce((a, s) => a + (s.minutes || 0), 0);
  const isSections = pkg.mode === "sections";

  root.appendChild(el("h1", { class: "page-title" }, pkg.name));
  root.appendChild(el("p", { class: "page-sub" }, "Siap memulai? Baca dulu aturan singkat di bawah — tryout akan dimulai setelah kamu menekan tombol Mulai."));

  // Ringkasan paket
  const summary = el("div", { class: "intro-summary" }, [
    el("div", { class: "intro-stat" }, [el("b", {}, String(qs.length)), el("span", {}, "soal")]),
    el("div", { class: "intro-stat" }, [el("b", {}, `${totalMin}`), el("span", {}, "menit")]),
    el("div", { class: "intro-stat" }, [el("b", {}, isSections ? String(sections.length) : "1"), el("span", {}, isSections ? "sesi mata uji" : "sesi")]),
  ]);

  // Aturan
  const sc = scoringFor(pkg);
  const rules = [
    `Penilaian: ${scoringLabel(sc)}.`,
    isSections
      ? "Mode sesi: setiap mata uji punya waktu sendiri. Setelah pindah mata uji, kamu tidak bisa kembali ke mata uji sebelumnya."
      : "Waktu berjalan untuk seluruh soal sekaligus.",
    "Waktu berjalan otomatis; saat habis, jawaban dikumpulkan otomatis.",
    "Progres tersimpan otomatis — aman jika halaman ter-reload.",
  ];
  const nOpt = roomConfig(programOf(pkg)).options || 5;
  const howto = `Pintasan keyboard (desktop): tekan 1–${nOpt} atau A–${OPT_KEYS[nOpt - 1]} untuk memilih jawaban · ← → untuk pindah soal · F untuk menandai ragu-ragu. Di HP, gunakan tombol ☰ Navigasi untuk berpindah antar nomor.`;

  const card = el("div", { class: "card" }, [
    summary,
    el("div", { class: "intro-block" }, [
      el("div", { class: "intro-label" }, "Aturan"),
      el("ul", { class: "intro-list" }, rules.map(r => el("li", {}, r))),
    ]),
    el("div", { class: "intro-block" }, [
      el("div", { class: "intro-label" }, "Cara pakai"),
      el("p", { class: "intro-howto" }, howto),
    ]),
    el("div", { class: "btn-row", style: "margin-top:20px" }, [
      el("button", { class: "btn primary", onclick: () => beginExam(pkgId) }, "Mulai Tryout →"),
      el("button", { class: "btn", onclick: () => go("home") }, "Batal"),
    ]),
  ]);
  root.appendChild(card);
}

// Mulai tryout sungguhan: bangun sesi, set timer, masuk layar ujian.
function beginExam(pkgId) {
  const pkg = pkgById(pkgId);
  const qs = questionsOf(pkgId);
  if (!pkg || qs.length === 0) { toast("Paket belum punya soal"); return; }

  const sections = buildSections(pkg, qs).map(sec => {
    let list = sec.qs.map(q => ({ ...q }));
    if (pkg.shuffleQuestions) list = shuffle(list);
    const prepared = list.map(q => prepareQuestion(q, TSRules.shouldShuffle(q, pkg)));
    return {
      subject: sec.subject, minutes: sec.minutes, questions: prepared,
      answers: new Array(prepared.length).fill(null),
      flags: new Array(prepared.length).fill(false),
      timeSpent: new Array(prepared.length).fill(0),
      endsAt: null, done: false,
    };
  });

  examState = { pkgId, pkgName: pkg.name, mode: pkg.mode, sections, si: 0, qi: 0, program: programOf(pkg), scoring: scoringFor(pkg) };
  sections[0].endsAt = Date.now() + sections[0].minutes * 60000;
  persistExam();
  go("exam");
}

function curSec() { return examState.sections[examState.si]; }
// Akumulasikan waktu yang dihabiskan pada soal yang sedang aktif sebelum berpindah.
function accrueTime() {
  if (!examState || _tickStart === 0 || !_activeQ) { _tickStart = 0; _activeQ = null; return; }
  const sec = examState.sections[_activeQ.si];
  if (sec && sec.timeSpent) sec.timeSpent[_activeQ.qi] = (sec.timeSpent[_activeQ.qi] || 0) + (Date.now() - _tickStart);
  _tickStart = 0; _activeQ = null;
}
function stopTimer() { if (examTimer) { clearInterval(examTimer); examTimer = null; } stopExamAudio(); }

// ---------- Listening (P1-6) ----------
// q.audio = { src, durationSec, transcript } untuk soal pendek; pkg.passages[].audio untuk percakapan/kuliah
// yang dipakai beberapa soal. Ujian: diputar otomatis SEKALI tanpa jeda/ulang. Latihan: bisa diulang, 0,75×/1×.
// Transkrip memakai [[kalimat kunci]] untuk disorot setelah menjawab.
function audioOf(q) {
  if (!q) return null;
  if (q.audio && q.audio.src) return { key: "q:" + q.id, ...q.audio };
  const p = passageOf(q);
  if (p && p.audio && p.audio.src) return { key: "p:" + (q.packageId || "") + ":" + p.id, ...p.audio };
  return null;
}
function transcriptBlock(q, open = true) {
  const a = audioOf(q);
  if (!a || !a.transcript) return null;
  return el("details", Object.assign({ class: "transcript" }, open ? { open: "" } : {}), [
    el("summary", {}, "🎧 Transkrip"),
    el("div", { lang: "en", html: renderMath(String(a.transcript)).replace(/\[\[([^\]]+)\]\]/g, "<mark>$1</mark>") }),
  ]);
}
function replayAudioBlock(q) {
  const a = audioOf(q);
  if (!a) return null;
  const au = el("audio", { controls: "", preload: "metadata", src: a.src });
  const sp = el("select", { "aria-label": "Kecepatan putar" }, [el("option", { value: "0.75" }, "0,75×"), el("option", { value: "1" }, "1×")]);
  sp.value = "1";
  sp.addEventListener("change", () => { au.playbackRate = parseFloat(sp.value); });
  return el("div", { class: "audio-box" }, [au, el("label", { class: "audio-speed" }, ["Kecepatan ", sp])]);
}
let _examAudio = null, _audioAdvance = null;
function stopExamAudio() {
  if (_examAudio) { try { _examAudio.pause(); } catch (e) { /* abaikan */ } _examAudio = null; }
  if (_audioAdvance) { clearInterval(_audioAdvance); _audioAdvance = null; }
}
const LISTEN_ANSWER_SEC = 12; // jeda menjawab setelah audio, seperti TOEFL ITP
function examAudioBlock(q, sec, si, i) {
  const a = audioOf(q);
  if (!a) return null;
  sec.played = sec.played || {};
  const box = el("div", { class: "audio-box", role: "status", "aria-live": "polite" });
  if (sec.played[a.key]) { box.appendChild(el("span", {}, "🔇 Audio sudah diputar. Di ujian asli audio hanya diputar sekali.")); return box; }
  const label = el("span", {}, "🔊 Memutar audio…");
  const bar = el("div", { class: "eb-track audio-track", "aria-hidden": "true" }, [el("div", { class: "eb-fill" })]);
  box.append(label, bar);
  const afterEnd = () => {
    let left = LISTEN_ANSWER_SEC;
    const last = i >= sec.questions.length - 1;
    const paint = () => { label.textContent = last ? "✓ Audio selesai. Pilih jawaban." : `✓ Audio selesai. Lanjut otomatis dalam ${left} dtk.`; };
    paint();
    if (last) return;
    _audioAdvance = setInterval(() => {
      left--;
      if (!examState || examState.si !== si || examState.qi !== i) { clearInterval(_audioAdvance); _audioAdvance = null; return; }
      if (left <= 0) { clearInterval(_audioAdvance); _audioAdvance = null; examState.qi = i + 1; renderQuestion(); return; }
      paint();
    }, 1000);
  };
  const start = () => {
    const au = new Audio(a.src);
    _examAudio = au;
    au.addEventListener("timeupdate", () => { if (au.duration) bar.firstChild.style.width = (au.currentTime / au.duration) * 100 + "%"; });
    au.addEventListener("ended", () => { _examAudio = null; afterEnd(); });
    au.addEventListener("error", () => { label.textContent = "⚠ Audio gagal dimuat. Lapor ke admin lewat tombol Lapor di hasil."; });
    au.play().then(() => { sec.played[a.key] = true; persistExam(); })
      .catch(() => { // autoplay diblokir browser → satu tombol putar
        box.replaceChildren(el("button", { class: "btn primary", onclick: () => { box.replaceChildren(label, bar); start(); } }, "▶ Putar audio (sekali)"));
      });
  };
  setTimeout(start, 0);
  return box;
}

// Tempo (P1-2): target detik/soal dari format ujian asli (blueprint ruangan); tanpa blueprint →
// waktu paket dibagi jumlah soal. Bandingkan waktu berjalan dengan (soal terjawab × target).
function paceTargetFor(sec) {
  const bp = roomConfig(examState.program || "").blueprint;
  return TSRules.paceTargetSec(bp, sec.subject) || (sec.questions.length ? (sec.minutes * 60) / sec.questions.length : 60);
}
function fmtMin(ms) { // "2,5 mnt" / "40 dtk"
  const s = Math.abs(ms) / 1000;
  return s < 60 ? `${Math.round(s)} dtk` : `${(Math.round(s / 30) / 2).toLocaleString("id-ID")} mnt`;
}
function paceInfo() {
  const sec = curSec();
  const totalMs = sec.minutes * 60000;
  const remain = Math.max(0, (sec.endsAt || Date.now()) - Date.now());
  const elapsed = Math.max(0, totalMs - remain);
  const n = sec.questions.length;
  const answered = sec.answers.filter(a => a !== null).length;
  if (answered >= n) return { text: `✓ Semua ${n} soal terjawab — sisa ${fmtTime(remain)} untuk memeriksa ulang.`, tone: "ahead" };
  const tgt = paceTargetFor(sec);
  const targetMs = answered * tgt * 1000;
  const diff = elapsed - targetMs; // + = lebih lambat dari target
  const tone = diff > 30000 ? "behind" : diff < -30000 ? "ahead" : "on";
  const verdict = tone === "behind" ? `▼ tertinggal ${fmtMin(diff)}` : tone === "ahead" ? `▲ unggul ${fmtMin(diff)}` : "● sesuai target";
  return { text: `${answered} terjawab · target ${fmtTime(targetMs)} · kamu ${fmtTime(elapsed)} · ${verdict} (target ${Math.round(tgt)} dtk/soal)`, tone };
}
function paintPace() {
  const pace = document.getElementById("paceText");
  if (!pace || !examState) return;
  const info = paceInfo();
  pace.textContent = info.text;
  pace.className = "exam-pace pace-" + info.tone;
}
function emptyCount(sec) { return sec.answers.filter(a => a === null).length; }
function firstEmptyIdx(sec) { return sec.answers.findIndex(a => a === null); }
function goToQuestion(i) { examState.qi = i; document.body.classList.remove("exam-nav-open"); renderQuestion(); }
// Peringatan soal kosong (P1-2): tanpa nilai minus, soal kosong = poin yang pasti hilang.
function emptyAdvice(n) {
  if (!n) return "";
  return TSRules.hasPenalty(examState.scoring)
    ? `${n} soal masih kosong.`
    : `${n} soal masih kosong. Tidak ada nilai minus — isi semuanya, tebakan pun berpeluang benar.`;
}

function startTimer() {
  stopTimer();
  const tick = () => {
    const t = document.getElementById("timer");
    if (!t || !examState) { stopTimer(); return; }
    const sec = curSec();
    const remain = Math.max(0, sec.endsAt - Date.now());
    const warn = remain <= 300000 && remain > 60000, danger = remain <= 60000;
    t.textContent = fmtTime(remain);
    // P2-8: umumkan sisa 10, 5, 1 menit ke pembaca layar (bukan tiap detik).
    sec.announced = sec.announced || {};
    for (const mnt of [10, 5, 1]) {
      if (remain <= mnt * 60000 && remain > (mnt * 60000 - 5000) && !sec.announced[mnt] && sec.minutes > mnt) {
        sec.announced[mnt] = true;
        announce(`Sisa waktu ${mnt} menit untuk ${sec.subject || "sesi ini"}.`);
      }
    }
    t.classList.toggle("warn", warn);
    t.classList.toggle("danger", danger);
    paintPace();
    // Sekali per sesi: 2 menit terakhir & masih ada yang kosong → ingatkan.
    const warnAt = Math.min(120000, sec.minutes * 60000 * 0.2); // 2 menit, atau 20% waktu sesi yang pendek
    if (remain <= warnAt && remain > 0 && !sec.warned2m && emptyCount(sec) > 0) {
      sec.warned2m = true; persistExam();
      const bar = document.getElementById("emptyAlert");
      if (bar) { bar.hidden = false; bar.querySelector("span").textContent = `Sisa ${fmtTime(remain)}. ` + emptyAdvice(emptyCount(sec)); }
    }
    if (remain <= 0) { stopTimer(); onSectionTimeout(); }
  };
  tick();
  examTimer = setInterval(tick, 250);
}

function onSectionTimeout() {
  curSec().done = true;
  if (examState.si < examState.sections.length - 1) {
    toast("Waktu sesi habis — lanjut ke mata uji berikutnya");
    advanceSection();
  } else { toast("Waktu habis!"); finishExam(); }
}
function advanceSection() {
  accrueTime();
  examState.si++; examState.qi = 0;
  curSec().endsAt = Date.now() + curSec().minutes * 60000;
  persistExam();
  renderExam();
}
// Keluar sementara (P1-1): progres tersimpan, waktu tetap berjalan seperti ujian sungguhan.
function pauseExam() {
  confirmModal("Keluar dari tryout?",
    "Jawabanmu tersimpan dan bisa dilanjutkan dari Beranda. Waktu tetap berjalan selama kamu keluar, seperti ujian sungguhan.",
    () => { stopTimer(); accrueTime(); persistExam(); examState = null; go("home"); }, "Ya, keluar", { variant: "primary" });
}
function hasPausedExam() { try { return !!localStorage.getItem(EXAM_KEY); } catch (e) { return false; } }

function renderExam() {
  const root = app();
  root.innerHTML = "";
  document.body.classList.remove("exam-nav-open");
  const s = examState;
  const sec = curSec();
  const isSections = s.mode === "sections";
  const lastSection = s.si === s.sections.length - 1;
  const short = sec.subject.replace(/^Kemampuan\s+/, "");

  // Bar ujian satu baris, menempel di atas (P1-1).
  root.appendChild(el("div", { class: "exam-bar", role: "region", "aria-label": "Status ujian" }, [
    el("div", { class: "eb-info" }, [
      el("h1", { class: "eb-sec" }, isSections ? `${short} · ${s.si + 1}/${s.sections.length}` : (s.pkgName || "Tryout")),
      el("div", { class: "eb-prog" }, [
        el("span", { id: "progressText" }, ""),
        el("div", { class: "eb-track", "aria-hidden": "true" }, [el("div", { class: "eb-fill", id: "progressFill" })]),
      ]),
    ]),
    el("div", { class: "timer", id: "timer", role: "timer", "aria-label": "Sisa waktu sesi" }, "--:--"),
    el("button", { class: "btn sm exam-nav-toggle", onclick: () => document.body.classList.toggle("exam-nav-open") }, "☰ Nomor"),
    el("button", { class: "btn sm dark", onclick: confirmFinishSection }, isSections && !lastSection ? "Selesai sesi" : "Selesai"),
    el("button", { class: "btn sm ghost", onclick: pauseExam, title: "Keluar sementara — progres tersimpan" }, "Keluar"),
  ]));
  root.appendChild(el("div", { class: "exam-pace pace-on", id: "paceText", "aria-live": "off" }, ""));
  const alertBar = el("div", { class: "exam-alert", id: "emptyAlert", role: "status" }, [
    el("span", {}, ""),
    el("button", { class: "btn sm", onclick: () => { const k = firstEmptyIdx(curSec()); if (k >= 0) goToQuestion(k); } }, "Ke soal kosong pertama"),
  ]);
  alertBar.hidden = true;
  root.appendChild(alertBar);

  const layout = el("div", { class: "exam-layout" });
  layout.appendChild(el("div", { id: "examMain" }));

  const filterIn = el("input", { type: "checkbox", id: "navFilter", onchange: updateNav });
  const sideChildren = [
    el("strong", {}, isSections ? `Nomor soal · ${sec.subject}` : "Nomor soal"),
    el("div", { class: "nav-grid", id: "navGrid", role: "list" }),
    el("div", { class: "legend", id: "navLegend" }),
    el("label", { class: "nav-filter" }, [filterIn, "Hanya kosong / ragu"]),
  ];
  if (isSections) {
    sideChildren.push(el("div", { class: "divider" }));
    sideChildren.push(el("div", { style: "font-size:13px;display:grid;gap:4px" },
      s.sections.map((sc, i) => el("div", { style: "color:" + (i === s.si ? "var(--ui-ink)" : "var(--ui-ink-soft)") + ";font-weight:" + (i === s.si ? "700" : "400") },
        `${i < s.si ? "✓" : i === s.si ? "▶" : "🔒"} ${sc.subject} (${TSRules.fmtMin(sc.minutes)}m)`))));
  }
  sideChildren.push(el("div", { class: "divider" }));
  sideChildren.push(el("button", { class: "btn dark w-full", onclick: confirmFinishSection },
    isSections && !lastSection ? "Selesaikan Sesi →" : "Selesai & Lihat Hasil"));
  sideChildren.push(el("button", { class: "btn ghost", style: "width:100%;margin-top:6px", onclick: pauseExam }, "Keluar sementara"));

  layout.appendChild(el("div", { class: "exam-side" }, [el("div", { class: "card sidebar-card" }, sideChildren)]));
  root.appendChild(layout);
  root.appendChild(el("div", { class: "exam-nav-backdrop", onclick: () => document.body.classList.remove("exam-nav-open") }));

  renderQuestion();
  startTimer();
}

let _focusChoice = null; // pertahankan fokus keyboard pada opsi setelah render ulang
function renderQuestion() {
  const s = examState, sec = curSec(), i = s.qi, q = sec.questions[i];
  stopExamAudio();
  accrueTime();
  _activeQ = { si: s.si, qi: i }; _tickStart = Date.now();
  const main = document.getElementById("examMain");
  main.innerHTML = "";
  const qTextId = "qtext-" + i;

  const card = el("div", { class: "card exam-card" }, [
    el("div", { class: "q-head" }, [
      el("span", { class: "q-no" }, String(i + 1)),
      el("div", { class: "q-head-meta" }, [
        el("span", { class: "q-no-label" }, `Soal ${i + 1} dari ${sec.questions.length}`),
        q.subtopic ? el("span", { class: "tag" }, q.subtopic) : null,
      ]),
    ]),
    examAudioBlock(q, sec, s.si, i),
    el("div", { class: "q-text", id: qTextId, lang: qLang(q), html: renderMath(q.text) }),
    q.image ? el("img", { class: "q-img", src: q.image, alt: "gambar soal", onerror: function () { this.style.display = "none"; } }) : null,
  ]);
  if (programOf(pkgById(q.packageId)).indexOf("TOEFL") === 0) card.setAttribute("lang", "en");

  // Opsi = radiogroup dengan roving tabindex (P1-3).
  const chosen = sec.answers[i];
  const group = el("div", { class: "choices", role: "radiogroup", "aria-labelledby": qTextId, lang: qLang(q) });
  const pick = (displayIdx) => {
    sec.answers[i] = (sec.answers[i] === displayIdx) ? null : displayIdx;
    _focusChoice = displayIdx;
    persistExam(); renderQuestion();
  };
  q.order.forEach((origIdx, displayIdx) => {
    const selected = chosen === displayIdx;
    const tabbable = chosen == null ? displayIdx === 0 : selected;
    const choice = el("div", { class: "choice" + (selected ? " selected" : ""), role: "radio", "aria-checked": selected ? "true" : "false",
      tabindex: tabbable ? "0" : "-1", "data-idx": String(displayIdx) }, [
      el("div", { class: "key", "aria-hidden": "true" }, OPT_KEYS[displayIdx]),
      el("div", { class: "ctext", html: optHtml(q, origIdx) }),
    ]);
    choice.addEventListener("click", () => pick(displayIdx));
    choice.addEventListener("keydown", e => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); pick(displayIdx); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const all = [...group.querySelectorAll(".choice")];
        const nx = all[(displayIdx + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length];
        all.forEach(c => c.setAttribute("tabindex", "-1")); nx.setAttribute("tabindex", "0"); nx.focus();
      }
    });
    group.appendChild(choice);
  });
  card.appendChild(group);
  if (chosen != null) card.appendChild(el("button", { class: "linkbtn clear-ans", onclick: () => { sec.answers[i] = null; persistExam(); renderQuestion(); } }, "Bersihkan jawaban"));

  const flagged = sec.flags[i];
  const lastQ = i === sec.questions.length - 1;
  const lastSection = s.si === s.sections.length - 1;
  card.appendChild(el("div", { class: "exam-actions" }, [
    el("button", { class: "btn", onclick: () => { s.qi = Math.max(0, i - 1); renderQuestion(); }, disabled: i === 0 ? "" : null }, "← Sebelumnya"),
    el("button", { class: "btn flag-btn" + (flagged ? " is-on" : ""), "aria-pressed": flagged ? "true" : "false",
      onclick: () => { sec.flags[i] = !sec.flags[i]; persistExam(); renderQuestion(); } }, "⚑ Ragu-ragu"),
    !lastQ
      ? el("button", { class: "btn dark", onclick: () => { s.qi = i + 1; renderQuestion(); } }, "Selanjutnya →")
      : el("button", { class: "btn dark", onclick: confirmFinishSection }, (s.mode === "sections" && !lastSection) ? "Selesai sesi →" : "Selesai →"),
  ]));
  const pBlock = passageBlock(q, true);
  main.appendChild(pBlock ? el("div", { class: "q-split" }, [pBlock, card]) : card);
  updateNav(); updateProgress();
  if (_focusChoice != null) { const c = group.querySelector(`[data-idx="${_focusChoice}"]`); if (c) c.focus(); _focusChoice = null; }
}

// Grid nomor (P1-4): dijawab = isi navy; ragu = kuning + bendera; kosong = garis; aktif = cincin tebal.
function updateNav() {
  const grid = document.getElementById("navGrid");
  if (!grid) return;
  grid.innerHTML = "";
  const sec = curSec();
  const onlyOpen = !!(document.getElementById("navFilter") || {}).checked;
  let nAns = 0, nFlag = 0, nEmpty = 0;
  sec.questions.forEach((_, i) => {
    const ans = sec.answers[i] !== null, flag = !!sec.flags[i];
    if (flag) nFlag++; if (ans) nAns++; else nEmpty++;
    if (onlyOpen && ans && !flag && i !== examState.qi) return;
    let cls = "nav-cell";
    if (ans) cls += " answered";
    if (flag) cls += " flagged";
    if (i === examState.qi) cls += " current";
    const label = `Soal ${i + 1}: ${ans ? "dijawab" : "kosong"}${flag ? ", ragu-ragu" : ""}`;
    grid.appendChild(el("button", { class: cls, role: "listitem", "aria-label": label, "aria-current": i === examState.qi ? "true" : null,
      onclick: () => goToQuestion(i) }, String(i + 1)));
  });
  const lg = document.getElementById("navLegend");
  if (lg) {
    lg.innerHTML = "";
    lg.appendChild(el("span", { class: "l-ans" }, `Dijawab ${nAns}`));
    lg.appendChild(el("span", { class: "l-flag" }, `Ragu ${nFlag}`));
    lg.appendChild(el("span", { class: "l-empty" }, `Kosong ${nEmpty}`));
  }
}
function updateProgress() {
  const p = document.getElementById("progressText");
  if (!p) return;
  const sec = curSec();
  const n = sec.questions.length, a = sec.answers.filter(x => x !== null).length;
  p.textContent = `${a}/${n}`;
  const f = document.getElementById("progressFill");
  if (f) f.style.width = (n ? (a / n) * 100 : 0) + "%";
  paintPace();
}

// Ringkasan status satu sesi untuk modal konfirmasi (P1-5).
function sectionTally(sec) {
  const answered = sec.answers.filter(a => a !== null).length;
  return { answered, empty: sec.questions.length - answered, flagged: sec.flags.filter(Boolean).length };
}
function reviewButtons(sec, close) {
  const btns = [];
  const k = firstEmptyIdx(sec);
  if (k >= 0) btns.push(el("button", { class: "btn sm", onclick: () => { close(); goToQuestion(k); } }, "Periksa soal kosong"));
  const f = sec.flags.findIndex(Boolean);
  if (f >= 0) btns.push(el("button", { class: "btn sm", onclick: () => { close(); goToQuestion(f); } }, "Periksa soal ragu"));
  return btns.length ? el("div", { class: "btn-row mt-10" }, btns) : null;
}
function confirmFinishSection() {
  const s = examState, sec = curSec();
  const lastSection = s.si === s.sections.length - 1;
  if (s.mode === "sections" && !lastSection) {
    const t = sectionTally(sec), next = s.sections[s.si + 1].subject;
    confirmModal("Selesaikan sesi ini?",
      `Subtes ${sec.subject}: ${t.answered} dijawab, ${t.empty} kosong, ${t.flagged} ragu. Setelah lanjut ke "${next}", kamu tidak bisa kembali.` +
        (t.empty ? " " + emptyAdvice(t.empty) : ""),
      () => { sec.done = true; advanceSection(); }, "Ya, lanjut", { variant: "primary", extra: close => reviewButtons(sec, close) });
  } else {
    confirmFinish();
  }
}
function confirmFinish() {
  const secs = examState.sections;
  const total = secs.reduce((a, sc) => a + sc.questions.length, 0);
  const answered = secs.reduce((a, sc) => a + sc.answers.filter(x => x !== null).length, 0);
  const flagged = secs.reduce((a, sc) => a + sc.flags.filter(Boolean).length, 0);
  const empty = total - answered;
  confirmModal("Selesaikan tryout?",
    `${answered} dari ${total} soal dijawab, ${empty} kosong, ${flagged} ragu.` + (empty ? " " + emptyAdvice(empty) : "") + " Akhiri dan lihat hasil?",
    finishExam, "Ya, selesai", { variant: "primary", extra: close => reviewButtons(curSec(), close) });
}

function finishExam() {
  stopTimer();
  accrueTime();
  const s = examState;
  if (!s) return;
  let correct = 0, wrong = 0, empty = 0, totalTimeMs = 0;
  const bySubject = {};
  s.sections.forEach(sec => {
    sec.questions.forEach((q, i) => {
      const subj = q.subject || sec.subject || "Lainnya";
      bySubject[subj] = bySubject[subj] || { correct: 0, wrong: 0, empty: 0, total: 0, timeMs: 0 };
      bySubject[subj].total++;
      const t = (sec.timeSpent && sec.timeSpent[i]) || 0;
      bySubject[subj].timeMs += t; totalTimeMs += t;
      const d = sec.answers[i];
      let outcome;
      if (d === null) { empty++; bySubject[subj].empty++; outcome = "empty"; }
      else if (q.order[d] === q.answer) { correct++; bySubject[subj].correct++; outcome = "correct"; }
      else { wrong++; bySubject[subj].wrong++; outcome = "wrong"; }
      recordQStat(q.id, outcome, t, d === null ? null : q.order[d]);
    });
  });
  const pkg = pkgById(s.pkgId);
  const program = pkg ? programOf(pkg) : (s.program || "");
  const scoring = s.scoring || scoringFor(pkg); // aturan nilai dibekukan saat ujian dimulai
  const score = TSRules.scoreOf(correct, wrong, empty, scoring);
  const totalQ = correct + wrong + empty;
  const scale = roomScale(program);
  const scaled = scale ? TSRules.toScale(scale, bySubject) : null;
  const result = { pkgId: s.pkgId, pkgName: s.pkgName, mode: s.mode, sections: s.sections, correct, wrong, empty, score, maxScore: TSRules.maxScoreOf(totalQ, scoring), bySubject, totalTimeMs, program, scoring, scaled, custom: s.custom || null };
  result.completion = processCompletion(result);
  examState = null;
  clearExam();
  go("result", result);
}

/* Catat hasil ke rekor paket, perbarui rekor tertinggi, dan buka achievement.
   Mengembalikan info untuk ditampilkan di halaman hasil. */
function processCompletion(r) {
  const now = Date.now();
  const pct = r.maxScore > 0 ? Math.round((r.score / r.maxScore) * 100) : 0;

  const rec = store.records[r.pkgId] || { best: null, attempts: 0, history: [] };
  const prevBest = rec.best;
  rec.attempts++;
  let isNewRecord = false;
  if (prevBest == null || r.score > prevBest.score) {
    rec.best = { score: r.score, pct, maxScore: r.maxScore, date: now };
    if (prevBest != null) isNewRecord = true; // hanya "pecah rekor" jika sudah pernah ada rekor
  }
  rec.lastScore = r.score;
  const subjSnap = {};
  Object.entries(r.bySubject || {}).forEach(([s, d]) => { subjSnap[s] = { correct: d.correct, wrong: d.wrong, empty: d.empty, total: d.total }; });
  rec.history.push({ date: now, score: r.score, pct, correct: r.correct, wrong: r.wrong, empty: r.empty, maxScore: r.maxScore, durationMs: r.totalTimeMs || 0, bySubject: subjSnap,
    program: r.program || "", scoring: r.scoring || null, scaled: r.scaled && r.scaled.total != null ? r.scaled.total : null });
  if (rec.history.length > 20) rec.history = rec.history.slice(-20);
  store.records[r.pkgId] = rec;

  const totalAttempts = Object.values(store.records).reduce((a, x) => a + (x.attempts || 0), 0);
  const perfectSubject = Object.values(r.bySubject).some(d => d.total > 0 && d.correct === d.total);

  const checks = {
    first_try: true,
    full_house: r.empty === 0,
    flawless: r.wrong === 0 && r.correct > 0,
    perfect_subject: perfectSubject,
    high_scorer: pct >= 80,
    sharp_shooter: pct >= 95,
    new_record: isNewRecord,
    persistent: totalAttempts >= 5,
    marathon: totalAttempts >= 10,
  };

  const newly = [];
  ACHIEVEMENTS.forEach(a => {
    if (checks[a.id] && !store.achievements[a.id]) {
      store.achievements[a.id] = now;
      newly.push(a);
    }
  });

  saveStore();
  return { isNewRecord, prevBest, best: rec.best, attempts: rec.attempts, pct, newly };
}

/* =========================================================================
   VIEW: RESULT
   ========================================================================= */
// Tombol simpan soal (bookmark, P1-4): ikon pita + "Simpan/Tersimpan" — beda dari "Ragu-ragu".
function bookmarkButton(qId) {
  const btn = el("button", { class: "bookmark-btn" + (isBookmarked(qId) ? " on" : ""), "aria-pressed": isBookmarked(qId) ? "true" : "false",
    title: "Simpan soal untuk dilatih lagi" }, isBookmarked(qId) ? "🔖 Tersimpan" : "🔖 Simpan");
  btn.addEventListener("click", () => {
    const on = toggleBookmark(qId);
    btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.textContent = on ? "🔖 Tersimpan" : "🔖 Simpan";
  });
  return btn;
}

function renderResult(r) {
  const root = app();
  root.innerHTML = "";
  const pct = r.maxScore > 0 ? Math.round((r.score / r.maxScore) * 100) : 0;
  const rsc = TSRules.normScoring(r.scoring || SCORE);
  const sgn = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v);
  const scale = roomScale(r.program);
  const sc = r.scaled;
  const nTotal = r.correct + r.wrong + r.empty;
  const T = r.program ? roomSettings(r.program).targetScore : null;

  // 1) Skor utama mengikuti aturan ruangan + rentang + selisih ke target.
  const heroTop = [];
  if (scale && sc && sc.total != null) {
    // Skor tryout INI pada skala ruangan; rentang & perkiraan tes sungguhan ada di kartu di bawahnya.
    const tgt = T == null ? "" : sc.total >= T ? ` · target ${T} tercapai ✓` : ` · kurang ${T - sc.total} dari target ${T}`;
    const parts = TSRules.isSectioned(scale) ? Object.entries(sc.parts).map(([k, v]) => `${secShort(k)} ${v}`).join(" · ") + " · " : "";
    heroTop.push(el("div", {}, `Skor ${roomExamName(r.program)} tryout ini`), bigCount(sc.total),
      el("div", {}, `skala ${TSRules.scaleRange(scale).join("–")}${tgt}`),
      el("div", { class: "hero-note" }, `${parts}${r.correct} benar dari ${nTotal} soal · estimasi, bukan skor resmi`));
  } else if (scale && sc && !sc.complete) {
    heroTop.push(el("div", {}, `Skor per bagian ${roomExamName(r.program)}`),
      el("div", { class: "part-scores" }, Object.entries(sc.parts).map(([k, v]) => el("div", {}, [el("b", {}, String(v)), k]))),
      el("div", { class: "hero-note" }, `Skor total butuh semua bagian (belum ada: ${sc.missing.join(", ")}). Estimasi, bukan skor resmi.`));
  } else {
    const tgt = T == null ? "" : pct >= T ? ` · target ${T}% tercapai ✓` : ` · kurang ${T - pct} poin persen dari target ${T}%`;
    heroTop.push(el("div", {}, "Skor Tryout"), bigCount(r.score), el("div", {}, `dari maksimal ${r.maxScore} · ${pct}%${tgt}`));
  }
  root.appendChild(el("h1", { class: "page-title pt-sm" }, r.pkgName || "Hasil tryout"));
  root.appendChild(el("div", { class: "score-hero" }, [
    ...heroTop,
    el("div", { class: "stat-row" }, [
      el("div", {}, [el("b", { class: "res-ok" }, String(r.correct)), `Benar (${sgn(rsc.correct)})`]),
      el("div", {}, [el("b", { class: "res-bad" }, String(r.wrong)), `Salah (${sgn(rsc.wrong)})`]),
      el("div", {}, [el("b", { class: "res-empty" }, String(r.empty)), `Kosong (${sgn(rsc.empty)})`]),
    ]),
  ]));

  // 1b) Perkiraan skor tes sungguhan (gabungan tryout terbaru + latihan, termasuk tryout ini).
  if (r.program) {
    const rep = scoreReport(r.program);
    if (rep.estimate) root.appendChild(estimateCard(rep, { title: "Perkiraan Skor Tes Sungguhan" }));
  }

  // 2) Tabel per subtes: benar/total, akurasi, kosong, waktu vs target tempo.
  const bp = roomConfig(r.program || "").blueprint;
  const tableCard = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Per subtes")]);
  const table = el("table", { class: "subj" });
  table.appendChild(el("tr", {}, ["Subtes", "Benar", "Akurasi", "Kosong", "Waktu/soal"].map(h => el("th", {}, h))));
  Object.entries(r.bySubject).forEach(([subj, d]) => {
    const answered = d.correct + d.wrong;
    const acc = answered ? Math.round((d.correct / answered) * 100) : null;
    const per = d.total ? d.timeMs / d.total : 0;
    const tgt = TSRules.paceTargetSec(bp, subj);
    const slow = tgt && per > tgt * 1000 * 1.15;
    table.appendChild(el("tr", {}, [
      el("td", {}, subj), el("td", {}, `${d.correct}/${d.total}`), el("td", {}, acc == null ? "–" : acc + "%"), el("td", {}, String(d.empty)),
      el("td", { class: slow ? "res-bad-text" : "" }, (per ? fmtDur(per) : "–") + (tgt ? ` / target ${Math.round(tgt)} dtk` : "")),
    ]));
  });
  tableCard.appendChild(el("div", { class: "table-scroll" }, [table]));
  if (r.totalTimeMs) tableCard.appendChild(el("div", { class: "q-meta mt-10" }, `Total waktu pengerjaan: ${fmtDur(r.totalTimeMs)}`));
  root.appendChild(tableCard);

  // Kumpulkan status per soal untuk "poin yang lepas" dan filter pembahasan.
  const items = [];
  r.sections.forEach(sec => sec.questions.forEach((q, i) => {
    const d = sec.answers[i];
    const status = d === null ? "empty" : q.order[d] === q.answer ? "correct" : "wrong";
    items.push({ q, d, sec, status, flag: !!(sec.flags && sec.flags[i]), t: (sec.timeSpent && sec.timeSpent[i]) || 0, no: items.length + 1 });
  }));

  // 3) Poin yang lepas.
  const nOpt = roomConfig(r.program || "").options || 5;
  const lost = [];
  if (r.empty) lost.push(TSRules.hasPenalty(rsc)
    ? `${r.empty} soal kosong.`
    : `${r.empty} soal kosong. Tanpa nilai minus, menebak acak pun rata-rata memberi ±${(r.empty / nOpt).toLocaleString("id-ID", { maximumFractionDigits: 1 })} benar.`);
  const sureWrong = items.filter(x => x.status === "wrong" && !x.flag).length;
  if (sureWrong) lost.push(`${sureWrong} soal salah padahal tidak ditandai ragu — kemungkinan miskonsepsi. Baca pembahasannya dulu.`);
  const slowest = items.filter(x => x.t > 0).sort((a, b) => b.t - a.t).slice(0, 3);
  if (slowest.length && slowest[0].t > 90000) lost.push(`Soal paling lama: ${slowest.map(x => `no. ${x.no} (${fmtDur(x.t)})`).join(", ")}.`);
  if (lost.length) root.appendChild(el("div", { class: "card lost-card mb-18" }, [
    el("h3", { class: "mt-0" }, "Poin yang lepas"),
    el("ul", { class: "intro-list" }, lost.map(t => el("li", {}, t))),
  ]));

  // 5) Tindak lanjut.
  const weakest = Object.entries(r.bySubject).filter(([, d]) => d.total)
    .sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total)[0];
  root.appendChild(el("div", { class: "btn-row mb-22" }, [
    r.wrong + r.empty > 0 ? el("button", { class: "btn primary", onclick: () => startPractice("wrong", { title: "Ulang soal yang salah" }) }, "Latih ulang yang salah sekarang") : null,
    weakest ? el("button", { class: "btn", onclick: () => startPractice("subject", { subject: weakest[0], title: "Latihan " + weakest[0] }) }, `Ulangi subtes terlemah (${weakest[0]})`) : null,
    el("button", { class: "btn", onclick: () => r.custom ? (r.custom.kind === "we" ? startWEQuick() : simulateSubject(r.custom.subject)) : startExam(r.pkgId) },
      r.custom ? "Ulangi simulasi" : "Ulangi tryout"),
    el("button", { class: "btn ghost", onclick: () => go("home") }, "Beranda"),
  ]));

  // 4) Pembahasan dengan filter + grid lompat.
  const FILTERS = [
    ["wrong", "Salah", x => x.status === "wrong"],
    ["empty", "Kosong", x => x.status === "empty"],
    ["flag", "Ragu", x => x.flag],
    ["luck", "Benar tapi ragu", x => x.flag && x.status === "correct"],
    ["all", "Semua", () => true],
  ];
  let active = r.wrong ? "wrong" : r.empty ? "empty" : "all";
  root.appendChild(el("h3", { class: "sec-gap-sm" }, "Pembahasan"));
  const chips = el("div", { class: "filter-chips", role: "group", "aria-label": "Saring pembahasan" });
  const jump = el("div", { class: "nav-grid review-jump", "aria-label": "Lompat ke soal" });
  const list = el("div");
  const cards = items.map(x => {
    const { q, d } = x;
    const label = { correct: "Benar", wrong: "Salah", empty: "Kosong" }[x.status];
    const sum = el("summary", { class: "rq-sum" }, [
      el("strong", {}, `Soal ${x.no}`),
      el("span", { class: "st-tag st-" + x.status }, (x.status === "correct" ? "✓ " : x.status === "wrong" ? "✗ " : "○ ") + label),
      x.flag ? el("span", { class: "st-tag st-flag" }, "⚑ Ragu") : null,
      x.t ? el("span", { class: "q-meta m-0" }, fmtDur(x.t)) : null,
      el("span", { class: "rq-preview" }, truncate(String(q.text).replace(/\{\{[A-E]\|([^{}]+)\}\}/g, "$1").replace(/\$/g, ""), 70)),
    ]);
    const body = el("div", { class: "rq-body" }, [
      el("div", { class: "q-meta row-end" }, [bookmarkButton(q.id), reportBtn(q.id)]),
      passageBlock(q, false),
      replayAudioBlock(q),
      withLang(mathText("div", "q-text", q.text), q),
      q.image ? el("img", { class: "q-img", src: q.image, alt: "gambar soal", onerror: function () { this.style.display = "none"; } }) : null,
    ]);
    q.order.forEach((origIdx, displayIdx) => {
      const isCorrect = origIdx === q.answer, isChosen = displayIdx === d;
      body.appendChild(el("div", { class: "choice" + (isCorrect ? " correct" : isChosen ? " wrong" : "") }, [
        el("div", { class: "key" }, OPT_KEYS[displayIdx]),
        el("div", { class: "ctext", html: optHtml(q, origIdx) + (isCorrect ? "  ✓ kunci" : (isChosen ? "  ✗ jawabanmu" : "")) }),
      ]));
      const note = optNoteEl(q, origIdx, isCorrect); if (note) body.appendChild(note);
    });
    const trap = recurringTrapBlock(q); if (trap) body.appendChild(trap);
    body.appendChild(pembahasanBlock(q));
    const tb = transcriptBlock(q, false); if (tb) body.appendChild(tb);
    const sb = stepsBlock(q); if (sb) body.appendChild(sb);
    if (x.status !== "correct") { const rem = remediationLink(q); if (rem) body.appendChild(rem); }
    const det = el("details", Object.assign({ class: "card review-q", id: "rq-" + x.no }, x.status === "wrong" ? { open: "" } : {}), [sum, body]);
    if (programOf(pkgById(q.packageId)).indexOf("TOEFL") === 0) body.setAttribute("lang", "en");
    return det;
  });
  const apply = () => {
    const fn = FILTERS.find(f => f[0] === active)[2];
    chips.querySelectorAll("button").forEach(b => { const on = b.dataset.f === active; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
    let shown = 0;
    items.forEach((x, k) => { const ok = fn(x); cards[k].hidden = !ok; if (ok) shown++; });
    empty.hidden = shown > 0;
  };
  FILTERS.forEach(([key, name, fn]) => {
    const n = items.filter(fn).length;
    chips.appendChild(el("button", { class: "chip-btn", "data-f": key, onclick: () => { active = key; apply(); } }, `${name} ${n}`));
  });
  items.forEach((x, k) => jump.appendChild(el("button", {
    class: "nav-cell " + (x.status === "correct" ? "answered" : x.status === "wrong" ? "rv-wrong" : "") + (x.flag ? " flagged" : ""),
    "aria-label": `Soal ${x.no}: ${x.status === "correct" ? "benar" : x.status === "wrong" ? "salah" : "kosong"}${x.flag ? ", ragu" : ""}`,
    onclick: () => { if (cards[k].hidden) { active = "all"; apply(); } cards[k].open = true; cards[k].scrollIntoView({ behavior: "smooth", block: "start" }); },
  }, (x.status === "wrong" ? "✗" : "") + x.no)));
  const empty = el("p", { class: "q-meta" }, "Tidak ada soal untuk filter ini.");
  root.append(chips, jump, empty, list);
  cards.forEach(c => list.appendChild(c));
  apply();

  // 6) Rekor & pencapaian: baris kecil di paling bawah.
  const c = r.completion;
  if (c) {
    const bits = [];
    if (c.isNewRecord) bits.push(`📈 Rekor baru paket ini: ${r.score} (sebelumnya ${c.prevBest.score})`);
    else if (c.best) bits.push(`🏅 Rekor paket: ${c.best.score} (${c.best.pct}%) · dikerjakan ${c.attempts}×`);
    if (c.newly.length) bits.push(`🎁 Pencapaian baru: ${c.newly.map(a => a.icon + " " + a.name).join(", ")}`);
    if (bits.length) root.appendChild(el("div", { class: "q-meta result-foot" }, bits.map(b => el("div", {}, b))));
  }
}

/* =========================================================================
   VIEW: STATISTIK
   ========================================================================= */
function statCard(icon, value, label) {
  return el("div", { class: "stat-card" }, [
    el("div", { class: "sc-ic" }, icon),
    el("div", {}, [el("div", { class: "sc-val" }, String(value)), el("div", { class: "sc-lbl" }, label)]),
  ]);
}
function accTone(acc) { return acc == null ? "mid" : acc >= 75 ? "good" : acc >= 50 ? "mid" : "bad"; }
// Jurnal Kesalahan (#2): kumpulan soal yang pernah salah / "bandel" untuk dibaca ulang,
// lengkap kunci + pembahasan + catatan refleksi pribadi (elaborative interrogation).
function journalBody(root) {
  const byId = {}; store.questions.forEach(q => byId[q.id] = q);
  const ids = [...new Set([...weakQuestionIds(), ...leechQuestionIds()])]
    .filter(id => byId[id])
    .sort((a, b) => srsPriority(b) - srsPriority(a));
  if (!ids.length) {
    root.appendChild(emptyState("📓", "Belum ada catatan kesalahan",
      "Setiap soal yang kamu jawab salah akan muncul di sini untuk dibaca ulang. Mantap kalau masih kosong! 🎉",
      el("button", { class: "btn primary", onclick: () => go("practice") }, "Mulai latihan")));
    return;
  }
  root.appendChild(el("div", { class: "focus-banner mb-14" }, [
    el("span", { class: "rb-icon" }, "📓"),
    el("div", { class: "f-1" }, [
      el("strong", {}, `${ids.length} soal untuk ditinjau`),
      el("div", { class: "fs-13" }, "Baca ulang, tulis kenapa kamu salah, lalu latih lagi. Menjelaskan ke diri sendiri membuat ingatan lebih melekat."),
    ]),
    el("button", { class: "btn sm primary", onclick: () => startPractice("wrong", { title: "Soal yang salah" }) }, "Latih semua"),
  ]));
  const list = el("div");
  ids.slice(0, 50).forEach(id => {
    const q = byId[id], st = store.qstats[id] || {};
    const card = el("div", { class: "card mb-14" }, [
      el("div", { class: "q-meta row-wrap" }, [
        q.subject ? el("span", { class: "tag" }, q.subject) : null,
        st.hcFlag ? el("span", { class: "chip hc-chip" }, "⚠️ Yakin tapi salah") : null,
        isLeech(id) ? el("span", { class: "chip yellow" }, "🧯 Sering salah") : null,
        el("span", {}, `❌ ${st.wrong || 0}× · ✅ ${st.correct || 0}×`),
      ]),
      withLang(mathText("div", "q-text", q.text), q),
      el("div", { class: "pembahasan" }, [el("strong", {}, "Kunci: "), el("span", { html: renderMath(q.options[q.answer]) })]),
    ]);
    if (TSRules.stripAnswerLetter(q.pembahasan)) card.appendChild(el("div", { class: "pembahasan" }, [el("strong", {}, "Pembahasan: "), el("span", { html: renderMath(TSRules.stripAnswerLetter(q.pembahasan)) })]));
    const ta = el("textarea", { rows: "2", placeholder: "Catatan: kenapa aku salah? (mis. salah baca soal, lupa rumus…)", class: "mt-10 w-full" }, store.qnotes[id] || "");
    ta.addEventListener("change", () => {
      const v = ta.value.trim();
      if (v) store.qnotes[id] = v; else delete store.qnotes[id];
      saveStore(); toast("Catatan disimpan");
    });
    card.appendChild(ta);
    list.appendChild(card);
  });
  root.appendChild(list);
}
function barChart(pcts, labels) {
  const wrap = el("div", { class: "bar-chart" });
  pcts.forEach((pct, i) => {
    const v = Math.max(2, Math.min(100, pct));
    wrap.appendChild(el("div", { class: "bar-col", title: (labels ? labels[i] + " · " : "") + pct + "%" }, [
      el("div", { class: "bar-val" }, pct + "%"),
      el("div", { class: "bar" }, [el("div", { class: "bar-fill " + accTone(pct), style: `height:${v}%` })]),
      el("div", { class: "bar-x" }, "#" + (i + 1)),
    ]));
  });
  return wrap;
}
// Grafik jumlah soal (bukan persen) — dipakai untuk jadwal review SRS.
function countChart(counts, labels) {
  const max = Math.max(1, ...counts);
  const wrap = el("div", { class: "bar-chart" });
  counts.forEach((n, i) => {
    const h = n === 0 ? 2 : Math.max(8, Math.round((n / max) * 100));
    wrap.appendChild(el("div", { class: "bar-col", title: labels[i] + " · " + n + " soal" }, [
      el("div", { class: "bar-val" }, String(n)),
      el("div", { class: "bar" }, [el("div", { class: "bar-fill " + (i === 0 && n > 0 ? "mid" : "good"), style: `height:${h}%` })]),
      el("div", { class: "bar-x" }, labels[i]),
    ]));
  });
  return wrap;
}
// Semua riwayat ujian (lintas paket), terurut waktu — untuk prediksi skor.
function examHistoryAll(prog = activeProgram()) {
  const all = [];
  Object.entries(store.records).forEach(([pkgId, rec]) => {
    const pkg = pkgById(pkgId);
    (rec.history || []).forEach(h => {
      const hp = h.program ? h.program : (pkg ? programOf(pkg) : "");
      if (!prog || hp === prog) all.push(h);
    });
  });
  return all.sort((a, b) => a.date - b.date);
}
// Rapor skor: perkiraan skor ujian sungguhan per ruangan. Logika di TSRules.scoreEstimate (sama persis dengan bot):
// akurasi per bagian dari tryout terbaru (terbaru paling berat) + latihan bila data tryout bagian itu sedikit;
// TOEFL dihitung per bagian (Listening/Structure/Reading), TPA 200–800 berbobot jumlah soal, ruangan lain dalam persen.
function scoreReport(prog = activeProgram()) {
  const pkgIds = new Set(store.packages.filter(p => programOf(p) === prog).map(p => p.id));
  const practice = {};
  store.questions.forEach(q => {
    if (!pkgIds.has(q.packageId)) return;
    const st = store.qstats[q.id]; if (!st) return;
    const k = q.subject || "Lainnya", a = practice[k] || (practice[k] = { correct: 0, answered: 0 });
    a.correct += st.correct || 0; a.answered += (st.correct || 0) + (st.wrong || 0);
  });
  const rooms = store.settings.rooms || {}, target = rooms[prog] && rooms[prog].targetScore;
  return { program: prog, ...TSRules.scoreEstimate({ exam: TSRules.roomExam(prog), scoring: roomScoring(prog), history: examHistoryAll(prog), practice, target }) };
}
// Tampilkan nilai persen prediksi pada skala ruangan (TPA 200–800, TOEFL 310–677) atau sebagai persen.
function fmtPredValue(pct, prog = activeProgram()) {
  const scale = roomScale(prog);
  return scale ? String(TSRules.pctToScale(scale, pct)) : `${Math.round(pct)}%`;
}
function reportPrograms() { return availablePrograms().map(p => scoreReport(p)).filter(r => r.estimate || r.attempts); }
// Bentuk lama (persen internal 0–100) untuk kartu lobi, pelatih target, dan meter.
function predictScore(prog = activeProgram()) {
  const rep = scoreReport(prog), e = rep.estimate;
  if (!e) return null;
  const scale = roomScale(prog), toPct = v => (scale ? TSRules.scaleToPct(scale, v) : v);
  const pred = toPct(e.value), lo = toPct(e.lo), hi = toPct(e.hi);
  return { pred, lo, hi, margin: Math.max(pred - lo, hi - pred), source: e.source, report: rep };
}
const SEC_SHORT = { "Listening Comprehension": "Listening", "Structure & Written Expression": "Structure", "Reading Comprehension": "Reading",
  "Kemampuan Verbal": "Verbal", "Kemampuan Kuantitatif": "Kuantitatif", "Kemampuan Penalaran": "Penalaran" };
const secShort = s => SEC_SHORT[s] || s;
function estimateCard(rep, { title = "Perkiraan Skor Tes Sungguhan", detail = true } = {}) {
  const e = rep.estimate, u = rep.unit, band = readinessBand(e.pct);
  const conf = { tinggi: "keyakinan tinggi", sedang: "keyakinan sedang", rendah: "keyakinan rendah" }[e.confidence];
  const card = el("div", { class: "card mb-18" }, [
    el("h3", { class: "mt-0" }, title),
    el("div", { class: "row-base" }, [
      el("span", { class: "mr-acc big-num " + band.tone }, `${e.value}${u}`),
      el("span", { class: "q-meta" }, `rentang ${e.lo}${u}–${e.hi}${u}${rep.scaleType ? ` pada skala ${rep.range.join("–")}` : ""} · ${conf}`),
      el("span", { class: "chip ml-auto" + (band.tone === "good" ? "" : " yellow") }, `${band.icon} ${band.label}`),
    ]),
    el("div", { class: "meter my-10" }, [el("div", { class: "meter-fill " + band.tone, style: `width:${e.pct}%` })]),
  ]);
  if (detail && rep.sectioned)
    card.appendChild(el("div", { class: "part-scores" }, rep.sections.filter(x => SEC_SHORT[x.subject]).map(x =>
      el("div", {}, [el("b", {}, x.value != null ? String(x.value) : "?"), secShort(x.subject)]))));
  else if (detail) {
    const parts = rep.sections.filter(x => x.acc != null);
    if (parts.length > 1) card.appendChild(el("p", { class: "q-meta m-0" }, "Akurasi per bagian: " + parts.map(x => `${secShort(x.subject)} ${x.acc}%`).join(" · ")));
  }
  if (e.missing.length) card.appendChild(el("p", { class: "q-meta" }, rep.sectioned
    ? `${e.missing.map(secShort).join(", ")} belum pernah diukur → sementara diisi rata-rata bagian lain. Kerjakan simulasi lengkap agar perkiraan lengkap.`
    : `Belum ada data: ${e.missing.map(secShort).join(", ")}.`));
  const tail = [];
  if (rep.target) tail.push(rep.target.gap <= 0 ? `Target ${rep.target.value}${u} tercapai ✓` : `Kurang ${rep.target.gap}${u || " poin"} dari target ${rep.target.value}${u}`);
  if (rep.weakest && rep.sections.length > 1) tail.push(`fokus: ${secShort(rep.weakest)}`);
  if (tail.length) card.appendChild(el("p", { class: "m-0" }, el("b", {}, tail.join(" · "))));
  const basis = e.source === "latihan" ? `Dari jawaban latihan (belum ada tryout penuh). Kerjakan tryout agar lebih akurat.`
    : `Dari ${rep.attempts} tryout (terbaru paling berpengaruh)${e.source === "gabungan" ? " + latihan" : ""}.`;
  card.appendChild(el("p", { class: "q-meta mb-0" }, `${basis} Rentang memperhitungkan sedikitnya data & selisih tingkat kesulitan tryout vs tes asli. Estimasi internal, bukan skor resmi.`));
  return card;
}
// Rapor lintas ruangan: tryout terakhir, tren, dan perkiraan tiap ruangan yang punya data.
function raporCard() {
  const reps = reportPrograms();
  if (!reps.length) return null;
  const table = el("table", { class: "subj" });
  table.appendChild(el("tr", {}, ["Ruangan", "Tryout terakhir", "Perkiraan tes", "Target"].map(h => el("th", {}, h))));
  reps.forEach(rep => {
    const e = rep.estimate, u = rep.unit, trend = rep.trend.filter(v => v != null);
    table.appendChild(el("tr", {}, [
      el("td", {}, `${roomConfig(rep.program).icon || ""} ${roomConfig(rep.program).short || rep.program}`),
      el("td", {}, rep.last && rep.last.value != null ? (trend.length > 1 ? trend.map(v => v + u).join(" → ") : rep.last.value + u) : rep.attempts ? `${rep.attempts}× (bagian belum lengkap)` : "belum tryout"),
      el("td", {}, e ? `${e.value}${u} (${e.lo}–${e.hi})${e.missing.length ? " *" : ""}` : "–"),
      el("td", {}, rep.target ? (rep.target.gap <= 0 ? `${rep.target.value}${u} ✓` : `${rep.target.value}${u} (−${rep.target.gap})`) : "–"),
    ]));
  });
  return el("div", { class: "card mb-18" }, [
    el("h3", { class: "mt-0" }, "Rapor Skor Semua Ruangan"),
    el("div", { class: "table-scroll" }, [table]),
    el("p", { class: "q-meta mb-0" }, "* ada bagian yang belum pernah diukur. Perkiraan = estimasi internal, bukan skor resmi."),
  ]);
}
function readinessBand(pct) {
  if (pct >= 75) return { label: "Siap tempur", icon: "🚀", tone: "good" };
  if (pct >= 60) return { label: "Hampir siap", icon: "💪", tone: "good" };
  if (pct >= 45) return { label: "Berkembang", icon: "📈", tone: "mid" };
  return { label: "Tahap awal", icon: "🌱", tone: "bad" };
}
// Rekomendasi fokus: mata uji terlemah + estimasi kenaikan skor bila diangkat ke 80%.
function focusRecommendation() {
  const m = subjectMastery().filter(x => x.answered >= 3 && x.accuracy != null);
  if (!m.length) return null;
  const totalQ = m.reduce((a, x) => a + (x.qCount || x.answered), 0) || 1;
  const weakest = m.slice().sort((a, b) => a.accuracy - b.accuracy)[0];
  if (weakest.accuracy >= 80) return null;
  const share = (weakest.qCount || weakest.answered) / totalQ;
  const gain = Math.round(share * (80 - weakest.accuracy)); // perkiraan poin % naik
  return { subject: weakest.subject, accuracy: weakest.accuracy, gain };
}
/* ---------- Pelatih Belajar (PR1): Statistik sebagai pelatih, bukan papan angka ----------
   Rakit "Rencana Hari Ini" dari sinyal yang sudah ada — terprioritaskan, diberi ALASAN,
   dibatasi anggaran menit harian. Mengurangi beban memilih (self-regulated learning) &
   memaksa retrieval + spacing tepat waktu. Tanpa data/skema baru. */
function avgMinPerQ() {
  let t = 0, n = 0;
  roomQStats().forEach(s => { if (s.seen) { t += s.timeMs || 0; n += s.seen; } });
  return Math.max(0.5, (n ? t / n : 60000) / 60000);
}
function coachActions() {
  const out = [], mpq = avgMinPerQ();
  const estMin = n => Math.max(1, Math.round(Math.min(n, 25) * mpq));
  const sumSeen = roomQStats().reduce((a, s) => a + (s.seen || 0), 0);

  if (sumSeen === 0) { // cold start → arahkan ke titik mulai
    if (roomConfig(activeProgram()).features.diagnostic && roomQuestions().length >= 8 && !store.settings.diagnosticDoneAt)
      out.push({ icon: "📋", title: "Tes Diagnostik", reason: "Belum ada data — mulai dari sini agar pelatih tahu kelemahanmu.", minutes: 15, run: () => startPractice("diagnostic", { title: "Tes Diagnostik" }) });
    else
      out.push({ icon: "✨", title: "Coba soal baru", reason: "Kerjakan beberapa soal dulu agar pelatih bisa menyusun rencana.", minutes: estMin(10), run: () => startPractice("new", { title: "Soal baru" }) });
    return out;
  }

  const cand = [];
  const hcN = hcMissQuestionIds().length;
  if (hcN) cand.push({ p: 100, icon: "⚠️", title: `Perbaiki "yakin tapi salah" (${hcN})`, reason: "Miskonsepsi paling berbahaya — kamu yakin tapi keliru. Paling tinggi nilainya untuk dikoreksi.", minutes: estMin(hcN), run: () => startPractice("hcmiss", { title: "Yakin tapi salah" }) });

  const dueN = dueQuestionIds().length;
  if (dueN) cand.push({ p: 80 + Math.min(15, dueN), icon: "📅", title: `Review jatuh tempo (${dueN})`, reason: "Diulang tepat saat hampir lupa — inti spaced repetition. Menunda = retensi turun.", minutes: estMin(dueN), run: () => startPractice("due", { title: "Review hari ini" }) });

  const foc = focusRecommendation();
  if (foc && foc.gain >= 1) cand.push({ p: 70 + Math.min(20, foc.gain * 2), icon: "🎯", title: `Naikkan ${foc.subject}`, reason: `Ungkit skor terbesar: akurasi ${foc.accuracy}% · estimasi +${foc.gain} poin bila diperkuat.`, minutes: estMin(15), run: () => startPractice("subject", { subject: foc.subject, title: "Latihan " + foc.subject }) });

  const weakSub = weakestSubjects(1)[0]; // fondasi lemah → baca materi dulu
  if (weakSub) {
    const stp = subtopicMastery(weakSub).filter(s => s.subtopic !== "Umum" && s.answered >= 3).sort((a, b) => (a.accuracy ?? 999) - (b.accuracy ?? 999))[0];
    if (stp && subtopicGapKind(stp) === "foundation")
      cand.push({ p: 75, icon: "📘", title: `Kuatkan dasar: ${stp.subtopic}`, reason: `Lemah bahkan di soal mudah (${stp.accuracy}%) — baca materinya dulu sebelum latihan.`, minutes: 8, run: () => go("materi", { subject: weakSub, topic: stp.subtopic }) });
  }

  const leechN = leechQuestionIds().length;
  if (leechN) cand.push({ p: 55, icon: "🧯", title: `Soal bandel (${leechN})`, reason: "Sering salah berulang — baca materinya, jangan cuma didrill.", minutes: estMin(leechN), run: () => startPractice("leech", { title: "Soal bandel" }) });

  const newN = newQuestionIds().length;
  if (!cand.length && newN) cand.push({ p: 40, icon: "✨", title: `Soal baru (${newN})`, reason: "Tak ada yang mendesak — perluas cakupan dengan soal yang belum dicoba.", minutes: estMin(newN), run: () => startPractice("new", { title: "Soal baru" }) });
  if (!cand.length) cand.push({ p: 30, icon: "🔀", title: "Campur cerdas", reason: "Semua review beres 🎉 — jaga ketajaman dengan campuran berprioritas SRS.", minutes: estMin(15), run: () => startPractice("mix", { title: "Campur cerdas" }) });

  cand.sort((a, b) => b.p - a.p);
  const budget = dailyGoalType() === "minutes" ? dailyGoalMinValue() : Math.round(dailyGoalValue() * mpq);
  let acc = 0;
  for (const c of cand) { // batasi ke anggaran menit harian (min 2, max 4 aksi)
    if (out.length >= 4) break;
    if (out.length >= 2 && acc + c.minutes > budget * 1.15) break;
    out.push(c); acc += c.minutes;
  }
  return out;
}
function coachNarrative() {
  const bits = [];
  const mast = subjectMastery().filter(m => m.answered >= 3 && m.accuracy != null);
  if (mast.length) {
    const sorted = mast.slice().sort((a, b) => b.accuracy - a.accuracy);
    const best = sorted[0], worst = sorted[sorted.length - 1];
    if (best.accuracy >= 70) bits.push(`Kekuatanmu di ${best.subject} (${best.accuracy}%).`);
    if (worst !== best) bits.push(`Fokus: ${worst.subject} (${worst.accuracy}%).`);
  }
  const cal = roomCalib();
  if (cal && cal.sure && cal.sure.n >= 5) {
    const sureAcc = Math.round((cal.sure.correct / cal.sure.n) * 100);
    if (sureAcc < 80) bits.push(`Hati-hati overconfident — saat "Yakin" kamu benar ${sureAcc}%.`);
  }
  const streak = computeStreak();
  if (streak >= 2) bits.push(`Streak ${streak} hari — pertahankan! 🔥`);
  return bits.length ? bits.join(" ") : null;
}
/* ---------- Manajer: Target & tenggat (PR2) ----------
   Goal-setting theory (Locke & Latham): tujuan spesifik + tenggat + umpan balik → performa.
   Honest: prediksi = estimasi internal; status bersifat panduan kualitatif, bukan ramalan pasti. */
function dailyGoalCount() {
  return dailyGoalType() === "minutes" ? Math.max(1, Math.round(dailyGoalMinValue() / avgMinPerQ())) : dailyGoalValue();
}
function daysUntilExam() {
  const d = roomSettings().examDate;
  if (!d) return null;
  const end = new Date(d + "T23:59:59").getTime();
  if (isNaN(end)) return null;
  return Math.ceil((end - Date.now()) / SRS_DAY);
}
function targetStatus(P, T, days) {
  if (days != null && days <= 0) return { tone: "mid", status: "Hari ujian / sudah lewat — semoga lancar! 🍀" };
  if (P == null) return { tone: "mid", status: "Kerjakan beberapa soal agar prediksi & trajektori muncul." };
  const gap = T - P;
  if (gap <= 0) return { tone: "good", status: "✅ Sudah di atas target — pertahankan konsistensi." };
  const weeks = Math.max(0.5, (days == null ? 7 : days) / 7);
  const perWeek = gap / weeks;
  if (perWeek <= 2) return { tone: "good", status: "🟢 On-track — lanjutkan rencana harian." };
  if (perWeek <= 5) return { tone: "mid", status: "🟡 Perlu konsisten — jangan bolong latihan." };
  return { tone: "bad", status: "🔴 Perlu ngebut — tambah porsi harian." };
}
// Target disimpan per ruangan, dalam satuan skala ruangan (TPA 200–800, TOEFL 310–677) atau persen.
function targetRange(prog = activeProgram()) { const sc = roomScale(prog); return sc ? TSRules.scaleRange(sc) : [1, 100]; }
function targetPct(prog = activeProgram()) { // target → persen internal untuk dibandingkan dengan prediksi
  const T = roomSettings(prog).targetScore, sc = roomScale(prog);
  if (T == null) return null;
  return sc ? Math.round(TSRules.scaleToPct(sc, T)) : T;
}
function targetSetupForm() {
  const rs = roomSettings(), [tMin, tMax] = targetRange(), scaled = !!roomScale(activeProgram());
  const dflt = roomConfig(activeProgram()).defaultTarget;
  const dateIn = el("input", { type: "date", value: rs.examDate || "" });
  const tgtIn = el("input", { type: "number", min: String(tMin), max: String(tMax), placeholder: dflt ? `mis. ${dflt}` : "mis. 75", value: rs.targetScore != null ? String(rs.targetScore) : "" });
  const save = el("button", { class: "btn sm primary", onclick: () => {
    const dv = dateIn.value, tv = parseInt(tgtIn.value, 10);
    if (dv) rs.examDate = dv; else delete rs.examDate;
    if (tv >= tMin && tv <= tMax) rs.targetScore = tv;
    else { delete rs.targetScore; if (tgtIn.value) toast(`Target harus ${tMin}–${tMax}`); }
    saveStore(); toast("Target tersimpan"); renderStats();
  } }, "Simpan");
  return el("div", { class: "target-form" }, [
    el("label", {}, [el("span", {}, `Tanggal ujian ${examName()}`), dateIn]),
    el("label", {}, [el("span", {}, scaled ? `Target skor (${tMin}–${tMax})` : "Target skor (%)"), tgtIn]),
    save,
  ]);
}
function targetBlock() {
  if (roomSettings().targetScore == null || !roomSettings().examDate) {
    return el("div", { class: "coach-target setup" }, [
      el("div", { class: "ct-title" }, "🎯 Tetapkan target & tanggal ujian"),
      el("div", { class: "ct-sub" }, `Manajer butuh tujuan: set target skor & tanggal ${examName()} untuk melihat trajektori & porsi harianmu.`),
      targetSetupForm(),
    ]);
  }
  const pred = predictScore(), P = pred ? pred.pred : null, T = targetPct(), days = daysUntilExam();
  const wrap = el("div", { class: "coach-target" }, [
    el("div", { class: "ct-head" }, [
      el("span", {}, P == null ? `Target ${fmtPredValue(T)}` : `Prediksi ${fmtPredValue(P)} → Target ${fmtPredValue(T)}`),
      el("span", { class: "ct-days" }, days == null ? "" : days > 0 ? `${days} hari lagi` : (days === 0 ? "hari ini!" : "sudah lewat")),
    ]),
  ]);
  if (P != null) {
    const pctOfTarget = Math.max(0, Math.min(100, Math.round((P / T) * 100)));
    wrap.appendChild(el("div", { class: "meter" }, [el("div", { class: "meter-fill " + (P >= T ? "good" : pctOfTarget >= 80 ? "mid" : "bad"), style: `width:${pctOfTarget}%` })]));
  }
  const st = targetStatus(P, T, days);
  wrap.appendChild(el("div", { class: "ct-status " + st.tone }, st.status));
  if (P != null && T - P > 0 && days != null && days > 0) {
    let perDay = Math.max(dailyGoalCount(), Math.ceil(dueQuestionIds().length / Math.max(1, Math.min(days, 14))));
    if (st.tone === "bad") perDay = Math.ceil(perDay * 1.5);
    perDay = Math.min(perDay, 60);
    wrap.appendChild(el("div", { class: "ct-presc" }, `Saran: jaga ≈${perDay} soal/hari agar review tak menumpuk & progres jalan. Eksekusinya = "Rencana hari ini" di bawah.`));
  }
  wrap.appendChild(el("p", { class: "q-meta mt-6 mb-0" }, `Prediksi = estimasi internal, bukan skor resmi ${examName()}.`));
  const det = el("details", { class: "bank-materi" }, [el("summary", {}, "Ubah target & tanggal")]);
  det.appendChild(el("div", { class: "bank-materi-body" }, [targetSetupForm()]));
  wrap.appendChild(det);
  return wrap;
}
function coachActionRow(a) {
  return el("div", { class: "coach-act" }, [
    el("span", { class: "ca-ic" }, a.icon),
    el("div", { class: "ca-body" }, [el("strong", {}, a.title), el("div", { class: "ca-reason" }, a.reason)]),
    el("div", { class: "ca-side" }, [el("span", { class: "ca-min" }, `≈${a.minutes}m`), el("button", { class: "btn sm primary", onclick: a.run }, "Mulai")]),
  ]);
}
function coachPanel() {
  const wrap = el("div", { class: "card coach-card mb-18" }, [
    el("div", { class: "coach-head" }, [el("span", { class: "coach-ic" }, "🧭"), el("h3", { class: "m-0" }, "Pelatih Belajarmu")]),
  ]);
  wrap.appendChild(targetBlock()); // PR2: manajer — menuju target & tenggat
  const narr = coachNarrative();
  if (narr) wrap.appendChild(el("div", { class: "coach-narr" }, narr));
  wrap.appendChild(el("div", { class: "coach-plan-label" }, "Rencana hari ini"));
  coachActions().forEach(a => wrap.appendChild(coachActionRow(a)));
  return wrap;
}

/* ---------- Manajer: cakupan bank, tinjauan mingguan, rebalancing (PR3) ----------
   Manajer kampanye: pastikan cakupan (breadth) lintas bank besar, jaga konsistensi
   (habit/SRL monitoring), dan alokasikan usaha minggu ini ke yang paling butuh. */
function isMasteredQ(id) { const st = store.qstats[id]; return !!(st && (st.reps || 0) >= 2 && st.lastResult === "correct"); }
function bankCoverage() {
  const agg = {};
  roomQuestions().forEach(q => {
    const s = q.subject || "Lainnya";
    const a = agg[s] || (agg[s] = { subject: s, total: 0, attempted: 0, mastered: 0 });
    a.total++;
    const st = store.qstats[q.id];
    if (st && st.seen) a.attempted++;
    if (isMasteredQ(q.id)) a.mastered++;
  });
  return Object.values(agg).map(a => ({ ...a, pct: a.total ? Math.round((a.attempted / a.total) * 100) : 0 })).sort((x, y) => x.pct - y.pct);
}
function last7DayKeys() { const out = [], now = Date.now(); for (let i = 0; i < 7; i++) out.push(dayKey(now - i * SRS_DAY)); return out; }
function weeklyReview() {
  const keys = last7DayKeys(), active = activityDays();
  return { activeDays: keys.filter(k => active.has(k)).length, answered: keys.reduce((a, k) => a + ((store.daily && store.daily[k]) || 0), 0) };
}
function rebalancePlan() {
  const mast = {}; subjectMastery().forEach(m => { mast[m.subject] = m.accuracy; });
  const weighted = bankCoverage().map(c => {
    const acc = mast[c.subject];
    const gap = acc == null ? 0.5 : (100 - acc) / 100;            // makin lemah makin butuh
    const covNeed = c.total ? 1 - c.attempted / c.total : 0;      // makin sedikit dikerjakan makin butuh
    return { subject: c.subject, w: Math.max(0.05, 0.6 * gap + 0.4 * covNeed) };
  });
  const sum = weighted.reduce((a, x) => a + x.w, 0) || 1;
  return weighted.map(x => ({ subject: x.subject, pct: Math.round((x.w / sum) * 100) })).sort((a, b) => b.pct - a.pct);
}
function managerCards() {
  const out = [];
  const wk = weeklyReview();
  const card = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Tinjauan Mingguan")]);
  card.appendChild(el("div", { class: "stat-cards" }, [
    statCard("📆", `${wk.activeDays}/7`, "hari aktif minggu ini"),
    statCard("✍️", wk.answered, "soal minggu ini"),
  ]));
  const reb = rebalancePlan().filter(r => r.pct > 0).slice(0, 4);
  if (reb.length) {
    card.appendChild(el("div", { class: "coach-plan-label mt-12" }, "Saran alokasi fokus minggu ini"));
    card.appendChild(el("div", { class: "rebal" }, reb.map(r =>
      el("button", { class: "rebal-chip", onclick: () => startPractice("subject", { subject: r.subject, title: "Latihan " + r.subject }) }, `${r.subject} · ${r.pct}%`))));
  }
  out.push(card);

  const cov = bankCoverage();
  if (cov.length) {
    const cc = el("div", { class: "card mb-18" }, [
      el("h3", { class: "mt-0" }, "Cakupan Bank"),
      el("p", { class: "q-meta mt-0" }, "Berapa banyak bank yang sudah kamu sentuh & kuasai per mata uji."),
    ]);
    cov.forEach(c => { // bar utama = dikuasai/total; hijau hanya untuk yang dikuasai (P1-11)
      const mp = c.total ? Math.round((c.mastered / c.total) * 100) : 0;
      const tone = mp >= 75 ? "good" : mp >= 40 ? "mid" : "bad";
      cc.appendChild(el("div", { class: "mastery-row" }, [
        el("div", { class: "mr-head" }, [el("strong", {}, c.subject), el("span", { class: "mr-acc " + tone }, `${mp}% dikuasai`)]),
        el("div", { class: "meter" }, [el("div", { class: "meter-fill " + tone, style: `width:${mp}%` })]),
        el("div", { class: "mr-meta" }, [el("span", {}, `${c.mastered}/${c.total} dikuasai · ${c.attempted} sudah dikerjakan`)]),
      ]));
    });
    out.push(cc);
  }
  return out;
}

function renderStats() {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, `Statistik · ${activeProgram()}`));
  if (!["ready", "weak", "habit", "journal", "achievements"].includes(statsTab)) statsTab = "ready";

  // Tab (P1-11): Kesiapan | Kelemahan | Kebiasaan, plus Jurnal & Pencapaian.
  const TABS = [["ready", "🎯", "Kesiapan"], ["weak", "🩹", "Kelemahan"], ["habit", "📆", "Kebiasaan"], ["journal", "📓", "Jurnal"], ["achievements", "🏆", "Pencapaian"]];
  root.appendChild(el("div", { class: "materi-tabs", role: "tablist" }, TABS.map(([k, ic, name]) =>
    el("button", { class: "materi-tab" + (statsTab === k ? " active" : ""), role: "tab", "aria-selected": statsTab === k ? "true" : "false",
      onclick: () => { statsTab = k; renderStats(); window.scrollTo(0, 0); } }, [el("span", { class: "mt-ic" }, ic), el("span", {}, name)]))));
  if (statsTab === "achievements") { achievementsBody(root); return; }
  if (statsTab === "journal") { journalBody(root); return; }

  const roomQIds = new Set(roomQuestions().map(q => q.id));
  const totalAttempts = roomPackages().reduce((a, p) => a + ((store.records[p.id] && store.records[p.id].attempts) || 0), 0);
  const qstatVals = Object.entries(store.qstats).filter(([id]) => roomQIds.has(id)).map(([, s]) => s);
  const sumSeen = qstatVals.reduce((a, s) => a + s.seen, 0);
  const sumCorrect = qstatVals.reduce((a, s) => a + s.correct, 0);
  const sumAnswered = qstatVals.reduce((a, s) => a + s.correct + s.wrong, 0);
  const overallAcc = sumAnswered > 0 ? Math.round((sumCorrect / sumAnswered) * 100) : null;
  const streak = computeStreak();

  if (totalAttempts === 0 && sumSeen === 0) {
    root.appendChild(emptyState("📊", "Belum ada data statistik",
      "Kerjakan tryout atau latihan dulu — perkembanganmu akan terekam otomatis di sini.",
      el("button", { class: "btn primary", onclick: () => go("home") }, "Mulai Tryout")));
    return;
  }

  // Tiap kartu masuk ke satu tab saja — tidak ada metrik yang muncul dua kali.
  const put = { ready: [], weak: [], habit: [] };
  put.ready.push(coachPanel());

  const dueNow = dueQuestionIds().length;
  put.habit.push(el("div", { class: "stat-cards" }, [
    statCard("🔥", streak, "hari beruntun"),
    statCard("📅", dueNow, "review hari ini"),
    statCard("🎯", overallAcc == null ? "–" : overallAcc + "%", "akurasi keseluruhan"),
    statCard("📚", sumSeen, "soal dikerjakan"),
  ]));

  const mgr = managerCards(); // [tinjauan mingguan, cakupan bank?]
  put.habit.push(mgr[0]);
  if (mgr[1]) put.ready.push(mgr[1]);

  // ----- Prediksi skor (rapor) -----
  const pred = predictScore();
  if (pred) put.ready.unshift(estimateCard(pred.report));
  const rapor = raporCard();
  if (rapor && reportPrograms().length > 1) put.ready.splice(pred ? 1 : 0, 0, rapor);

  // ----- Jadwal review (spaced repetition) -----
  if (sumSeen > 0) {
    const forecast = srsForecast(7);
    const labels = ["Hari ini", "Besok", "+2h", "+3h", "+4h", "+5h", "+6h"];
    const card = el("div", { class: "card mb-18" }, [
      el("h3", { class: "mt-0" }, "Jadwal Review (Spaced Repetition)"),
      countChart(forecast, labels),
    ]);
    if (dueNow) card.appendChild(el("div", { class: "btn-row mt-12" }, [
      el("button", { class: "btn sm primary", onclick: () => startPractice("due", { title: "Review hari ini" }) }, `Mulai review ${dueNow} soal`),
    ]));
    put.habit.push(card);
  }

  // ----- Kalibrasi keyakinan (metakognisi) -----
  const cal = roomCalib(), totalCal = cal.sure.n + cal.unsure.n + cal.guess.n;
  if (totalCal >= 5) {
    const accOf = c => c.n ? Math.round((c.correct / c.n) * 100) : null;
    const sureAcc = accOf(cal.sure), guessAcc = accOf(cal.guess);
    let insight = "Kalibrasimu cukup baik — tingkat keyakinan sejalan dengan hasil. Pertahankan!";
    if (sureAcc != null && cal.sure.n >= 5 && sureAcc < 80)
      insight = `Kamu cenderung terlalu percaya diri: saat merasa "Yakin" kamu benar ${sureAcc}%. Biasakan cek ulang sebelum mengunci jawaban.`;
    else if (guessAcc != null && cal.guess.n >= 5 && guessAcc >= 60)
      insight = `Tebakanmu sering tepat (${guessAcc}%) — intuisimu bagus. Perkuat dasarnya agar berubah jadi "Yakin".`;
    // Headline overconfidence: seberapa sering "Yakin" ternyata salah (gap = 100 − akurasi-Yakin).
    const overconf = (sureAcc != null && cal.sure.n >= 5) ? 100 - sureAcc : null;
    const card = el("div", { class: "card mb-18" }, [
      el("div", { class: "row-base" }, [
        el("h3", { class: "m-0" }, "Kalibrasi Keyakinan"),
        overconf != null ? el("span", { class: "chip  ml-auto" + (overconf <= 20 ? "" : "yellow"), title: "Seberapa sering jawaban yang kamu rasa 'Yakin' ternyata salah." }, `🧭 Overconfidence ${overconf}%`) : null,
      ]),
    ]);
    [["sure", "💪 Yakin"], ["unsure", "🤔 Ragu"], ["guess", "🎲 Tebak"]].forEach(([k, lbl]) => {
      const c = cal[k], a = accOf(c), tone = accTone(a);
      card.appendChild(el("div", { class: "mastery-row" }, [
        el("div", { class: "mr-head" }, [el("strong", {}, lbl), el("span", { class: "mr-acc " + tone }, a == null ? "–" : a + "%")]),
        el("div", { class: "meter" }, [el("div", { class: "meter-fill " + tone, style: `width:${a || 0}%` })]),
        el("div", { class: "mr-meta" }, [el("span", {}, `${c.correct} benar / ${c.n} jawaban`)]),
      ]));
    });
    card.appendChild(el("div", { class: "focus-banner mt-12" }, [el("span", { class: "rb-icon" }, "🧭"), el("div", { class: "f-1 fs-13" }, insight)]));
    put.weak.push(card);
  }

  // ----- Penguasaan per mata uji (terlemah di atas) -----
  const mastery = subjectMastery().filter(m => m.attempts > 0).sort((a, b) => (a.accuracy ?? 999) - (b.accuracy ?? 999));
  if (mastery.length) {
    // 3 sub-topik terlemah lintas subtes, dengan tombol latihan.
    const subs = [];
    mastery.forEach(m => subtopicMastery(m.subject).forEach(t => { if (t.subtopic !== "Umum" && t.answered >= 2 && t.accuracy != null) subs.push({ ...t, subject: m.subject }); }));
    subs.sort((x, y) => x.accuracy - y.accuracy);
    if (subs.length) {
      const wc = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "3 sub-topik terlemah")]);
      subs.slice(0, 3).forEach(t => wc.appendChild(el("div", { class: "mode-row" }, [
        el("div", { class: "f-1" }, [el("strong", {}, t.subtopic), el("div", { class: "mode-desc" }, `${t.subject} · akurasi ${t.accuracy}% dari ${t.answered} jawaban`)]),
        el("button", { class: "btn sm", onclick: () => startPractice("subtopic", { subject: t.subject, subtopic: t.subtopic, title: "Latihan " + t.subtopic }) }, "Latih"),
      ])));
      put.weak.push(wc);
    }
    const card = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Penguasaan per Mata Uji")]);
    mastery.forEach(m => {
      const acc = m.accuracy ?? 0, tone = accTone(m.accuracy);
      const row = el("div", { class: "mastery-row" }, [
        el("div", { class: "mr-head" }, [el("strong", {}, m.subject), el("span", { class: "mr-acc " + tone }, m.accuracy == null ? "–" : m.accuracy + "%")]),
        el("div", { class: "meter" }, [el("div", { class: "meter-fill " + tone, style: `width:${acc}%` })]),
        el("div", { class: "mr-meta" }, [
          el("span", {}, `${m.correct} benar / ${m.answered} dijawab · ${m.attempts}× dikerjakan${m.avgMs ? " · ⏱ " + fmtDur(m.avgMs) + "/soal" : ""}`),
          el("span", { class: "f-1" }),
          el("button", { class: "btn sm", onclick: () => startPractice("subject", { subject: m.subject, title: "Latihan " + m.subject }) }, "Latih →"),
        ]),
      ]);
      const heat = subtopicHeat(m.subject);
      if (heat) row.appendChild(heat);
      card.appendChild(row);
    });
    put.weak.push(card);
  }

  // ----- Kecepatan vs Akurasi (manajemen waktu) -----
  const sa = subjectMastery().filter(m => m.answered > 0 && m.avgMs > 0);
  if (sa.length >= 2) {
    const times = sa.map(m => m.avgMs).slice().sort((a, b) => a - b);
    const medMs = times[Math.floor(times.length / 2)];
    const ACC = 70;
    const quad = m => {
      const fast = m.avgMs <= medMs, acc = m.accuracy != null && m.accuracy >= ACC;
      if (acc && fast) return { label: "Dikuasai & cepat", icon: "✅", tone: "good", tip: "Pertahankan — ini kekuatanmu." };
      if (acc && !fast) return { label: "Teliti tapi lambat", icon: "⏳", tone: "mid", tip: "Latih kecepatan: batasi waktu per soal saat drill." };
      if (!acc && fast) return { label: "Cepat tapi ceroboh", icon: "⚡", tone: "bad", tip: "Pelan sedikit & baca soal sampai tuntas sebelum menjawab." };
      return { label: "Perlu perkuat konsep", icon: "📖", tone: "bad", tip: "Buka Materi mata uji ini, lalu latih ulang." };
    };
    const card = el("div", { class: "card mb-18" }, [
      el("h3", { class: "mt-0" }, "Kecepatan vs Akurasi"),
    ]);
    sa.slice().sort((a, b) => (a.accuracy ?? 999) - (b.accuracy ?? 999)).forEach(m => {
      const Q = quad(m);
      card.appendChild(el("div", { class: "mastery-row" }, [
        el("div", { class: "mr-head" }, [
          el("strong", {}, m.subject),
          el("span", { class: "mr-acc " + Q.tone }, `${Q.icon} ${Q.label}`),
        ]),
        el("div", { class: "mr-meta" }, [
          el("span", {}, `🎯 ${m.accuracy}% · ⏱ ${fmtDur(m.avgMs)}/soal` +
            (TSRules.paceTargetSec(roomConfig(activeProgram()).blueprint, m.subject) ? ` · target ${Math.round(TSRules.paceTargetSec(roomConfig(activeProgram()).blueprint, m.subject))} dtk` : "")),
        ]),
      ]));
    });
    put.weak.push(card);
  }

  // ----- Tren skor per paket -----
  roomPackages().forEach(p => {
    const rec = store.records[p.id];
    if (!rec || !rec.history || !rec.history.length) return;
    const h = rec.history;
    const card = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Tren Skor — " + p.name)]);
    card.appendChild(barChart(h.map(x => x.pct), h.map(x => "Skor " + x.score)));
    const last = h[h.length - 1];
    const trend = h.length >= 2 ? last.pct - h[h.length - 2].pct : 0;
    card.appendChild(el("div", { class: "q-meta mt-10" },
      `${h.length} percobaan · terbaru ${last.score} (${last.pct}%)` +
      (h.length >= 2 ? (trend >= 0 ? ` · ▲ +${trend}% dari sebelumnya` : ` · ▼ ${trend}% dari sebelumnya`) : "") +
      ` · rekor ${rec.best.score} (${rec.best.pct}%)`));
    put.ready.push(card);
  });

  const list = put[statsTab] || put.ready;
  if (!list.length) list.push(el("p", { class: "q-meta" }, statsTab === "weak"
    ? "Belum cukup data untuk memetakan kelemahan. Kerjakan beberapa soal per subtes dulu."
    : "Belum ada data untuk tab ini."));
  list.forEach(c => root.appendChild(c));
  if (statsTab === "ready") root.appendChild(el("p", { class: "q-meta" },
    `Akurasi = persen benar dari soal yang dijawab. Estimasi = perkiraan skor ${examName()} dengan aturan nilainya; bukan skor resmi.`));
}

/* =========================================================================
   VIEW: LATIHAN (latihan tanpa waktu + spaced repetition)
   ========================================================================= */
function bookmarkBtn(qId) { return bookmarkButton(qId); }
// "Lapor soal" (QW5): user menandai soal yang keliru/ambigu → tersimpan di store.reports
// (ikut tersinkron lewat progressData) → admin melihat antrian QA di halaman Hasil Ujian.
function isReported(qId) { return !!(store.reports && store.reports[qId]); }
const REPORT_REASONS = ["Salah kunci jawaban", "Soal ambigu / >1 jawaban benar", "Salah ketik / format rusak", "Lainnya"];
function reportBtn(qId) {
  const b = el("button", { class: "report-btn" + (isReported(qId) ? " on" : ""), title: "Laporkan jika soal ini keliru atau ambigu" },
    isReported(qId) ? "🚩 Dilaporkan" : "⚐ Lapor");
  const paint = () => { b.classList.toggle("on", isReported(qId)); b.textContent = isReported(qId) ? "🚩 Dilaporkan" : "⚐ Lapor"; };
  b.addEventListener("click", () => {
    if (isReported(qId)) { delete store.reports[qId]; saveStore(); paint(); toast("Laporan dibatalkan"); }
    else openReportModal(qId, paint);
  });
  return b;
}
function openReportModal(qId, onDone) {
  const overlay = el("div", { class: "modal-overlay" });
  const close = () => overlay.remove();
  const box = el("div", { class: "modal" }, [
    el("h3", {}, "Laporkan soal"),
    el("p", { class: "q-meta mt-0" }, "Apa yang keliru? Laporanmu membantu admin memperbaiki bank soal."),
  ]);
  REPORT_REASONS.forEach(r => box.appendChild(el("button", { class: "btn w-full mt-8 jc-start", onclick: () => {
    store.reports[qId] = { reason: r, ts: Date.now() }; saveStore(); close();
    if (onDone) onDone(); toast("Terima kasih — soal dilaporkan ke admin");
  } }, r)));
  box.appendChild(el("div", { class: "btn-row jc-end mt-14" }, [el("button", { class: "btn sm", onclick: close }, "Batal")]));
  overlay.appendChild(box);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.body.appendChild(overlay);
}
// Baris mode di akordeon "Mode lain" (P1-7): satu kalimat awam; mode yang belum tersedia = teks redup tanpa tombol.
function modeRow(icon, title, desc, lockedReason, onstart) {
  return el("div", { class: "mode-row" + (lockedReason ? " locked" : "") }, [
    el("span", { class: "mode-ic", "aria-hidden": "true" }, icon),
    el("div", { class: "f-1 min-0" }, [el("strong", {}, title), el("div", { class: "mode-desc" }, lockedReason || desc)]),
    lockedReason ? null : el("button", { class: "btn sm", onclick: onstart }, "Mulai"),
  ]);
}
// Simulasi format asli dari bank ruangan (P1-7): satu subtes, Written Expression kilat.
function beginCustomExam({ id, name, subject, qs, minutes }) {
  if (!qs.length) { toast("Belum ada soal untuk simulasi ini"); return; }
  if (hasPausedExam()) { toast("Selesaikan atau batalkan tryout yang tertunda dulu"); return; }
  const prog = activeProgram();
  const prepared = shuffle(qs.map(q => ({ ...q }))).map(q => prepareQuestion(q, TSRules.shouldShuffle(q, pkgById(q.packageId))));
  examState = {
    pkgId: id, pkgName: name, mode: "sections", si: 0, qi: 0, program: prog, scoring: roomScoring(prog), custom: { kind: id.split(":")[0], subject },
    sections: [{ subject, minutes, questions: prepared, answers: new Array(prepared.length).fill(null), flags: new Array(prepared.length).fill(false),
      timeSpent: new Array(prepared.length).fill(0), endsAt: Date.now() + minutes * 60000, done: false }],
  };
  persistExam();
  go("exam");
}
function simulateSubject(subject) {
  const bp = (roomConfig(activeProgram()).blueprint || []).find(b => b.subject === subject);
  const pool = roomQuestions().filter(q => (q.subject || "Lainnya") === subject);
  const n = Math.min(pool.length, bp ? bp.n : 30);
  const per = bp ? bp.minutes * 60 / bp.n : 60;
  const minutes = Math.max(1, Math.round(n * per / 60));
  const pick = pool.slice().sort((a, b) => srsPriority(b.id) - srsPriority(a.id)).slice(0, n);
  confirmModal(`Simulasi ${subject}`, `${n} soal, ${minutes} menit${bp && n < bp.n ? ` (ujian asli: ${bp.n} soal, ${TSRules.fmtMin(bp.minutes)} menit — bank belum cukup)` : ""}. Waktu berjalan seperti ujian; pembahasan di akhir.`,
    () => beginCustomExam({ id: "sim:" + subject, name: `Simulasi ${subject}`, subject, qs: pick, minutes }), "Mulai simulasi", { variant: "primary" });
}
function isWrittenExpression(q) { return /\{\{[A-E]\|/.test(String(q.text || "")); }
function startWEQuick() {
  const pool = roomQuestions().filter(isWrittenExpression);
  const n = Math.min(25, pool.length), minutes = Math.max(1, Math.round(n * 0.6));
  beginCustomExam({ id: "we:Written Expression", name: "Written Expression kilat", subject: "Structure & Written Expression",
    qs: pool.sort((a, b) => srsPriority(b.id) - srsPriority(a.id)).slice(0, n), minutes });
}
// Bacaan dengan soal terbanyak yang belum dicoba (mode "Satu bacaan").
function pickPassageGroup() {
  const groups = {};
  roomQuestions().forEach(q => { if (q.passageId) (groups[q.packageId + "|" + q.passageId] = groups[q.packageId + "|" + q.passageId] || []).push(q); });
  const seen = q => (store.qstats[q.id] && store.qstats[q.id].seen) || 0;
  return Object.values(groups).sort((a, b) => a.reduce((s, q) => s + seen(q), 0) / a.length - b.reduce((s, q) => s + seen(q), 0) / b.length)[0] || null;
}

function renderPractice() {
  if (practiceState) return renderPracticeSession();
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, "Latihan"));

  const roomQs = roomQuestions();
  if (!roomQs.length) {
    root.appendChild(emptyState("📚", "Belum ada soal di ruangan ini", "Belum ada soal untuk program ini.",
      isAdmin() ? el("button", { class: "btn primary", onclick: () => go("input") }, "+ Input Soal")
                : el("button", { class: "btn", onclick: () => go("lobby") }, "⇄ Ganti ruangan")));
    return;
  }

  // Lapis 1: disarankan sekarang — satu tombol utama.
  const a = coachActions()[0];
  if (a) root.appendChild(el("div", { class: "next-step" }, [
    el("div", { class: "ns-label" }, "Disarankan sekarang"),
    el("div", { class: "ns-body" }, [
      el("span", { class: "ns-icon", "aria-hidden": "true" }, a.icon),
      el("div", { class: "f-1 min-0" }, [el("strong", { class: "ns-title" }, a.title), el("div", { class: "ns-reason" }, `${a.reason} ±${a.minutes} menit.`)]),
    ]),
    el("button", { class: "btn primary lg", onclick: a.run }, "Mulai →"),
  ]));

  // Lapis 2: per subtes — baris ringkas dengan bar penguasaan.
  root.appendChild(el("h3", { class: "section-title sec-gap" }, "Per subtes"));
  const mast = {}; subjectMastery().forEach(m => { mast[m.subject] = m; });
  const subjects = [...new Set(roomQs.map(q => q.subject || "Lainnya"))];
  const bpSubs = roomSubjects(activeProgram()) || [];
  subjects.sort((x, y) => (bpSubs.indexOf(x) + 1 || 99) - (bpSubs.indexOf(y) + 1 || 99));
  const subjList = el("div", { class: "card subj-list" });
  subjects.forEach(s => {
    const n = roomQs.filter(q => (q.subject || "Lainnya") === s).length;
    const m = mast[s], accv = m && m.accuracy != null ? m.accuracy : null;
    subjList.appendChild(el("div", { class: "subj-row" }, [
      el("div", { class: "f-1 min-0" }, [
        el("div", { class: "subj-head" }, [el("strong", {}, s), el("span", { class: "q-meta m-0" }, `${n} soal${accv != null ? ` · akurasi ${accv}%` : " · belum dicoba"}`)]),
        el("div", { class: "meter", "aria-hidden": "true" }, [el("div", { class: "meter-fill " + accTone(accv), style: `width:${accv || 0}%` })]),
      ]),
      el("button", { class: "btn sm", onclick: () => startPractice("subject", { subject: s, title: "Latihan " + s }) }, "Latih"),
    ]));
  });
  root.appendChild(subjList);

  // Latihan format ujian (Bappenas & ruangan ber-blueprint).
  const cfg = roomConfig(activeProgram());
  const special = [];
  if (cfg.blueprint) {
    special.push(modeRow("⏱️", "Drill kecepatan", `Tiap soal diberi waktu sesuai ujian asli (mis. ${Math.round(TSRules.paceTargetSec(cfg.blueprint, cfg.blueprint[0].subject))} dtk). Waktu habis = lanjut.`, null,
      () => startPractice("drill", { title: "Drill kecepatan" })));
    cfg.blueprint.forEach(b => {
      const have = roomQs.filter(q => q.subject === b.subject).length;
      if (have) special.push(modeRow("🧪", `Simulasi ${b.subject}`, `Satu subtes dengan waktu seperti ujian (${b.n} soal · ${TSRules.fmtMin(b.minutes)} menit di ujian asli).`, null, () => simulateSubject(b.subject)));
    });
  }
  const weN = roomQs.filter(isWrittenExpression).length;
  if (weN) special.push(modeRow("✍️", "Written Expression kilat", `${Math.min(25, weN)} soal, ±${Math.max(1, Math.round(Math.min(25, weN) * 0.6))} menit — cari bagian bergaris bawah yang salah.`, null, startWEQuick));
  const pg = pickPassageGroup();
  if (pg) special.push(modeRow("📖", "Satu bacaan", `Satu bacaan utuh dengan ${pg.length} soalnya, seperti di Reading.`, null,
    () => startPractice("passage", { title: "Satu bacaan", ids: pg.map(q => q.id) })));
  if (special.length) {
    root.appendChild(el("h3", { class: "section-title sec-gap" }, `Format ${examName()}`));
    root.appendChild(el("div", { class: "card mode-list" }, special));
  }

  // Lapis 3: mode lain (akordeon tertutup).
  const wrongN = weakQuestionIds().length;
  const roomIdSet = new Set(roomQs.map(q => q.id));
  const bmN = Object.keys(store.bookmarks).filter(id => roomIdSet.has(id)).length;
  const dueN = dueQuestionIds().length, newN = newQuestionIds().length, leechN = leechQuestionIds().length, hcN = hcMissQuestionIds().length;
  const taggedN = roomQs.filter(q => DIFFICULTY_LEVELS.includes(q.difficulty)).length;
  const weakSubs = weakestSubjects(3);
  const rows = [
    cfg.features.diagnostic && roomQs.length >= 8 ? modeRow("📋", "Tes diagnostik", "Sampel lintas subtes untuk memetakan kelemahan (±15 menit).", null, () => startPractice("diagnostic", { title: "Tes Diagnostik" })) : null,
    modeRow("⚡", "Review 5 menit", "7 soal paling mendesak untuk sela waktu singkat.", null, () => startPractice("micro", { title: "Review 5 menit" })),
    modeRow("📅", "Review jadwal hari ini", "Soal yang hampir terlupa, diulang tepat waktu.", dueN ? null : "Tidak ada yang jatuh tempo hari ini.", () => startPractice("due", { title: "Review hari ini" })),
    modeRow("🎯", "Soal yang pernah salah", "Ulangi soal yang kamu jawab salah.", wrongN ? null : "Terbuka setelah ada soal yang salah.", () => startPractice("wrong", { title: "Soal yang salah" })),
    modeRow("⚠️", "Yakin tapi salah", "Soal yang kamu yakini tapi keliru — miskonsepsi yang paling perlu dikoreksi.", hcN ? null : "Terbuka bila ada jawaban \"Yakin\" yang salah.", () => startPractice("hcmiss", { title: "Yakin tapi salah" })),
    modeRow("🧯", "Soal yang sering salah", "Soal yang berulang kali salah — baca materinya dulu.", leechN ? null : "Belum ada.", () => startPractice("leech", { title: "Soal bandel" })),
    modeRow("🩹", "Subtes terlemah", weakSubs.length ? `Campuran dari ${weakSubs.join(", ")}.` : "", weakSubs.length ? null : "Terbuka setelah beberapa soal dikerjakan.", () => startPractice("weakness", { title: "Latih kelemahanku" })),
    modeRow("🔖", "Soal tersimpan", `Soal yang kamu simpan (${bmN}).`, bmN ? null : "Simpan soal dengan tombol 🔖 saat latihan.", () => startPractice("bookmark", { title: "Soal tersimpan" })),
    modeRow("✨", "Soal baru", `${newN} soal belum pernah dicoba.`, newN ? null : "Semua soal sudah dicoba.", () => startPractice("new", { title: "Soal baru" })),
    modeRow("🔀", "Campuran berselang", "Soal dari beberapa subtes diselang-seling — melatih memilih strategi.", null, () => startPractice("mix", { title: "Campur cerdas" })),
    modeRow("🪜", "Naik tingkat", "Mulai dari mudah, naik setelah 2 benar beruntun.", taggedN >= 4 ? null : "Butuh minimal 4 soal yang sudah diberi level kesulitan.", () => startPractice("ladder", { title: "Tangga kesulitan" })),
  ];
  const cb = el("input", { type: "checkbox" });
  cb.checked = store.settings.calibrate !== false;
  cb.addEventListener("change", () => { store.settings.calibrate = cb.checked; saveStore(); });
  root.appendChild(el("details", { class: "card more-modes" }, [
    el("summary", {}, "Mode lain"),
    el("div", { class: "mode-list" }, rows),
    el("label", { class: "calib-toggle" }, [cb, "Tanya tingkat keyakinan (Yakin / Ragu / Tebak) setelah menjawab"]),
  ]));
}

/* ---------- Tangga kesulitan (QW4): latihan adaptif berbasis level kesulitan ----------
   Mulai dari mudah (warm-up & bangun rasa mampu), naik level setelah 2 benar beruntun,
   turun saat salah → setiap orang berlatih di zona proksimalnya (desirable difficulty).
   Pool tumbuh dinamis: soal berikutnya baru dipilih saat dibutuhkan, sesuai level terkini. */
const LADDER_TARGET = 15;
function ladderPickNext() {
  // Sajikan soal dari bucket terdekat dengan level-target saat ini. Level-target TIDAK diubah
  // di sini (hanya performa yang menggesernya) — agar habisnya stok satu level tak menyeret
  // target naik/turun secara keliru. Bila level pas kosong, ambil yang terdekat (lebih mudah dulu).
  const L = practiceState.ladder;
  const order = [L.level, L.level - 1, L.level + 1, L.level - 2, L.level + 2];
  for (const v of order) {
    if (v >= 1 && v <= 3 && L.buckets[v] && L.buckets[v].length) return L.buckets[v].shift();
  }
  return null;
}
function ladderAppend(q) {
  const ps = practiceState;
  ps.pool.push(prepareQuestion(q, TSRules.shouldShuffle(q, pkgById(q.packageId))));
  ps.answers.push(null); ps.revealed.push(false); ps.pending.push(null);
  ps.confidence.push(null); ps.times.push(0);
}
function ladderAdjust(ok) {
  const L = practiceState.ladder;
  if (ok) { L.streak = (L.streak > 0 ? L.streak : 0) + 1; if (L.streak >= 2 && L.level < 3) { L.level++; L.streak = 0; } }
  else { L.streak = 0; if (L.level > 1) L.level--; }
}
function startLadder(opts) {
  const inScope = q => !opts.subject || (q.subject || "Lainnya") === opts.subject;
  const buckets = { 1: [], 2: [], 3: [] };
  roomQuestions().forEach(q => { if (inScope(q) && DIFFICULTY_LEVELS.includes(q.difficulty)) buckets[q.difficulty].push(q); });
  const totalTagged = buckets[1].length + buckets[2].length + buckets[3].length;
  if (totalTagged < 4) { toast("Belum cukup soal ber-level untuk mode tangga — tandai kesulitan soal dulu."); return; }
  DIFFICULTY_LEVELS.forEach(v => buckets[v].sort((a, b) => srsPriority(b.id) - srsPriority(a.id))); // lemah/baru dulu
  const startLevel = buckets[1].length ? 1 : (buckets[2].length ? 2 : 3);
  practiceState = {
    mode: "ladder", subject: opts.subject || null, title: opts.title || "Tangga kesulitan",
    pool: [], idx: 0, answers: [], revealed: [], correct: 0, wrong: 0,
    startedAt: Date.now(), qStart: 0, calibrate: store.settings.calibrate !== false,
    pending: [], confidence: [], times: [],
    ladder: { buckets, level: startLevel, streak: 0, target: Math.min(totalTagged, LADDER_TARGET) },
  };
  const first = ladderPickNext();
  if (!first) { practiceState = null; toast("Belum ada soal untuk mode tangga"); return; }
  ladderAppend(first);
  go("practice");
}
// Total soal yang ditargetkan & deteksi akhir sesi — beda untuk ladder (pool tumbuh dinamis).
function practiceTotal() { const ps = practiceState; return ps.ladder ? ps.ladder.target : ps.pool.length; }
function practiceAtEnd() {
  const ps = practiceState;
  if (ps.ladder) {
    if (ps.pool.length >= ps.ladder.target) return true;
    return !DIFFICULTY_LEVELS.some(v => ps.ladder.buckets[v].length); // tak ada sisa soal di bucket
  }
  return ps.idx === ps.pool.length - 1;
}

// Tes Diagnostik (cold-start): sampel berimbang lintas mata uji × kesulitan, utamakan soal
// yang belum pernah dikerjakan, dibatasi ~perSubject/mata uji agar singkat. Testing/pre-testing
// effect: mengukur sekaligus mulai belajar & menyemai data (SRS/qstats) sejak menit pertama.
function diagnosticQuestionIds(perSubject = 5) {
  const pool = roomQuestions();
  const subjects = [...new Set(pool.map(q => q.subject || "Lainnya"))];
  const seenOf = id => (store.qstats[id] && store.qstats[id].seen) || 0;
  const out = [];
  subjects.forEach(s => {
    const byd = { 1: [], 2: [], 3: [], 0: [] };
    pool.forEach(q => { if ((q.subject || "Lainnya") === s) byd[DIFFICULTY_LEVELS.includes(q.difficulty) ? q.difficulty : 0].push(q); });
    const rank = arr => arr.slice().sort((a, b) => (seenOf(a.id) - seenOf(b.id)) || (srsPriority(b.id) - srsPriority(a.id))); // belum pernah dulu
    const sorted = { 1: rank(byd[1]), 2: rank(byd[2]), 3: rank(byd[3]), 0: rank(byd[0]) };
    const cur = { 1: 0, 2: 0, 3: 0, 0: 0 }, picks = [];
    let guard = 0;
    while (picks.length < perSubject && guard++ < perSubject * 4) { // sebar lintas level: 1→2→3 bergiliran
      let added = false;
      for (const dlv of [1, 2, 3]) if (picks.length < perSubject && cur[dlv] < sorted[dlv].length) { picks.push(sorted[dlv][cur[dlv]++]); added = true; }
      if (!added) break;
    }
    while (picks.length < perSubject && cur[0] < sorted[0].length) picks.push(sorted[0][cur[0]++]); // lengkapi dari yang belum ber-tag
    out.push(...picks.map(q => q.id));
  });
  return out;
}

function startPractice(mode, opts = {}) {
  if (mode === "ladder") { startLadder(opts); return; }
  const byId = {}; store.questions.forEach(q => byId[q.id] = q);
  const roomIds = roomPkgIds();
  const inRoom = id => byId[id] && roomIds.has(byId[id].packageId);
  let ids;
  if (mode === "wrong") ids = weakQuestionIds();
  else if (mode === "bookmark") ids = Object.keys(store.bookmarks).filter(inRoom);
  else if (mode === "due") ids = dueQuestionIds();
  else if (mode === "new") ids = newQuestionIds();
  else if (mode === "leech") ids = leechQuestionIds();
  else if (mode === "hcmiss") ids = hcMissQuestionIds();
  else if (mode === "micro") {
    // Sesi kilat: gabungan jatuh tempo + bandel + terlemah; bila kurang, lengkapi soal baru.
    const set = new Set([...dueQuestionIds(), ...leechQuestionIds(), ...weakQuestionIds()]);
    if (set.size < 7) for (const id of newQuestionIds()) { set.add(id); if (set.size >= 7) break; }
    ids = [...set];
  }
  else if (mode === "subject") ids = roomQuestions().filter(q => (q.subject || "Lainnya") === opts.subject).map(q => q.id);
  else if (mode === "subtopic") ids = roomQuestions().filter(q =>
    (q.subject || "Lainnya") === opts.subject && (q.subtopic || "Umum") === opts.subtopic &&
    (opts.difficulty == null || q.difficulty === opts.difficulty)).map(q => q.id);
  else if (mode === "weakness") { const subs = new Set(weakestSubjects(3)); ids = roomQuestions().filter(q => subs.has(q.subject || "Lainnya")).map(q => q.id); }
  else if (mode === "diagnostic") ids = diagnosticQuestionIds();
  else if (mode === "passage" || mode === "ids") ids = (opts.ids || []).filter(inRoom);
  else ids = roomQuestions().map(q => q.id);

  let qs = ids.map(id => byId[id]).filter(Boolean);
  if (!qs.length) {
    toast(mode === "wrong" ? "Belum ada soal salah untuk diulang 🎉"
      : mode === "bookmark" ? "Belum ada soal yang ditandai"
      : mode === "due" ? "Tidak ada soal jatuh tempo hari ini 🎉"
      : mode === "new" ? "Semua soal sudah pernah kamu coba 👍"
      : mode === "leech" ? "Tidak ada soal bandel — kerja bagus! 🎉"
      : mode === "hcmiss" ? "Tak ada soal 'yakin tapi salah' — kalibrasimu bagus! 🎯"
      : mode === "micro" ? "Belum ada soal untuk direview. Coba kerjakan beberapa soal dulu 👍"
      : mode === "weakness" ? "Kerjakan beberapa soal dulu — kelemahanmu akan terdeteksi otomatis 👍"
      : mode === "subtopic" ? "Belum ada soal untuk topik ini"
      : mode === "diagnostic" ? "Belum cukup soal untuk diagnostik"
      : "Belum ada soal");
    return;
  }
  if (mode === "passage" || mode === "ids") { /* urutan apa adanya (urutan bacaan / urutan hasil) */ }
  else if (mode === "subject" || mode === "subtopic" || mode === "new") qs = shuffle(qs);
  else if (mode === "diagnostic") qs = interleaveBySubject(qs); // jaga sebaran kesulitan, hanya selang-seling mata uji
  else qs = interleaveBySubject(qs.slice().sort((a, b) => srsPriority(b.id) - srsPriority(a.id))); // prioritas SRS + selang-seling mata uji
  qs = qs.slice(0, mode === "micro" ? 7 : 25);
  const prepared = qs.map(q => prepareQuestion(q, TSRules.shouldShuffle(q, pkgById(q.packageId))));
  practiceState = {
    mode, subject: opts.subject || null, title: opts.title || "Latihan",
    pool: prepared, idx: 0,
    answers: new Array(prepared.length).fill(null),
    revealed: new Array(prepared.length).fill(false),
    correct: 0, wrong: 0, startedAt: Date.now(), qStart: 0,
    calibrate: store.settings.calibrate !== false,
    pending: new Array(prepared.length).fill(null),
    confidence: new Array(prepared.length).fill(null),
    times: new Array(prepared.length).fill(0),
    skipped: 0,
    drill: mode === "drill" ? true : null, // P1-7: waktu per soal mengikuti blueprint ruangan
  };
  if (mode === "drill") practiceState.calibrate = false;
  go("practice");
}
// Target detik per soal untuk latihan (blueprint ruangan; fallback 60 dtk).
function practiceTargetSec(q) {
  return TSRules.paceTargetSec(roomConfig(activeProgram()).blueprint, q.subject) || 60;
}
let _drillTimer = null;
function stopDrillTimer() { if (_drillTimer) { clearInterval(_drillTimer); _drillTimer = null; } }
function renderPracticeSession() {
  stopDrillTimer();
  const root = app();
  root.innerHTML = "";
  const ps = practiceState, i = ps.idx, q = ps.pool[i];
  if (!ps.qStart) ps.qStart = Date.now();
  const answeredCount = ps.revealed.filter(Boolean).length;
  const revealed = ps.revealed[i], chosen = ps.answers[i], pending = ps.pending[i];
  const tgt = practiceTargetSec(q);

  root.appendChild(el("div", { class: "exam-header" }, [
    el("div", {}, [
      el("h1", { class: "page-title pt-sm m-0" }, ps.title),
      el("div", { class: "q-meta" }, `Soal ${i + 1} dari ${practiceTotal()} · ✓ ${ps.correct} · ✗ ${ps.wrong}`
        + (ps.ladder && DIFFICULTY[q.difficulty] ? ` · ${DIFFICULTY[q.difficulty].icon} ${DIFFICULTY[q.difficulty].label}` : "")),
    ]),
    ps.drill && !revealed ? el("div", { class: "timer", id: "drillTimer", role: "timer" }, `${Math.round(tgt)}`) : null,
    el("button", { class: "btn sm", onclick: () => finishPractice() }, "Akhiri"),
  ]));
  root.appendChild(el("div", { class: "meter mb-14" }, [el("div", { class: "meter-fill good", style: `width:${Math.round((answeredCount / Math.max(1, practiceTotal())) * 100)}%` })]));

  const card = el("div", { class: "card", id: "practiceMain" });
  if (programOf(pkgById(q.packageId)).indexOf("TOEFL") === 0) card.setAttribute("lang", "en");

  // (1) Vonis di paling atas, terbaca tanpa menggulir (P1-8).
  if (revealed) {
    const ok = chosen != null && q.order[chosen] === q.answer;
    const keyL = OPT_KEYS[q.order.indexOf(q.answer)];
    const t = ps.times[i] || 0;
    const timeTxt = t ? `Waktu ${fmtDur(t)} (target ${Math.round(tgt)} dtk)` : "";
    card.appendChild(el("div", { class: "verdict " + (chosen == null ? "v-skip" : ok ? "v-ok" : "v-bad"), role: "status" }, [
      el("span", { class: "v-ic", "aria-hidden": "true" }, chosen == null ? "○" : ok ? "✓" : "✗"),
      el("div", {}, [
        el("strong", {}, chosen == null ? `${ps.drill && !t ? "Waktu habis" : "Dilewati"}. Kuncinya ${keyL}.` : ok ? "Benar." : `Salah. Kamu pilih ${OPT_KEYS[chosen]}, kuncinya ${keyL}.`),
        timeTxt ? el("div", { class: "v-sub" }, timeTxt) : null,
      ]),
    ]));
  }

  card.appendChild(el("div", { class: "q-meta row-wrap" }, [
    q.subject ? el("span", { class: "tag" }, q.subject) : null,
    isLeech(q.id) ? el("span", { class: "chip yellow", title: "Soal ini sering kamu jawab salah — baca materinya, jangan cuma diulang." }, "🧯 Sering salah") : null,
    el("span", { class: "f-1" }), bookmarkBtn(q.id), reportBtn(q.id),
  ]));
  const pb = passageBlock(q, !revealed); if (pb) card.appendChild(pb);
  const ab = replayAudioBlock(q); if (ab) card.appendChild(ab);
  card.appendChild(el("div", { class: "q-text", id: "pq-text", lang: qLang(q), html: renderMath(q.text) }));
  if (q.image) card.appendChild(el("img", { class: "q-img", src: q.image, alt: "gambar soal", onerror: function () { this.style.display = "none"; } }));

  const group = el("div", { class: "choices", role: revealed ? null : "radiogroup", "aria-labelledby": "pq-text", lang: qLang(q) });
  const sel = ps.calibrate ? pending : chosen;
  q.order.forEach((origIdx, displayIdx) => {
    let cls = "choice";
    if (revealed) { if (origIdx === q.answer) cls += " correct"; else if (displayIdx === chosen) cls += " wrong"; }
    else if (displayIdx === sel) cls += " selected";
    const attrs = revealed ? { class: cls } : { class: cls, role: "radio", "aria-checked": displayIdx === sel ? "true" : "false",
      tabindex: (sel == null ? displayIdx === 0 : displayIdx === sel) ? "0" : "-1" };
    const choice = el("div", attrs, [
      el("div", { class: "key", "aria-hidden": "true" }, OPT_KEYS[displayIdx]),
      el("div", { class: "ctext", html: optHtml(q, origIdx) + (revealed && origIdx === q.answer ? "  ✓ kunci" : (revealed && displayIdx === chosen ? "  ✗ jawabanmu" : "")) }),
    ]);
    if (!revealed) {
      choice.addEventListener("click", () => answerPractice(displayIdx));
      choice.addEventListener("keydown", e => {
        if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); answerPractice(displayIdx); }
        else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const all = [...group.querySelectorAll(".choice")];
          const nx = all[(displayIdx + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length];
          all.forEach(c => c.setAttribute("tabindex", "-1")); nx.setAttribute("tabindex", "0"); nx.focus();
        }
      });
    }
    group.appendChild(choice);
    // (3) Kenapa pilihanmu keliru: catatan per opsi tepat di bawah opsinya.
    if (revealed) { const note = optNoteEl(q, origIdx, origIdx === q.answer); if (note) group.appendChild(note); }
  });
  card.appendChild(group);

  if (revealed) {
    const wrongOrEmpty = chosen == null || q.order[chosen] !== q.answer;
    const trap = recurringTrapBlock(q); if (trap) card.appendChild(trap);
    // (2) Kenapa: pembahasan + langkah terlipat (+ transkrip Listening dengan kalimat kunci disorot).
    card.appendChild(pembahasanBlock(q));
    const tb = transcriptBlock(q, true); if (tb) card.appendChild(tb);
    const sbPr = stepsBlock(q, true); if (sbPr) card.appendChild(sbPr);
    if (wrongOrEmpty) { const rem = remediationLink(q); if (rem) card.appendChild(rem); }
    // (4) Satu baris kalibrasi / jenis kesalahan.
    const bits = [];
    if (ps.confidence[i]) {
      const ok = !wrongOrEmpty, cm = CONF_META[ps.confidence[i]];
      bits.push(`${cm.icon} Kamu merasa ${cm.label} — ${ok ? "dan benar" : "tapi salah"}.` +
        (ps.confidence[i] === "sure" && !ok ? " Cermati lagi soal sejenis." : ps.confidence[i] === "guess" && ok ? " Perkuat dasarnya agar lain kali yakin." : ""));
    }
    if (chosen != null && wrongOrEmpty) { const ek = errorKind(q, ps.times[i]); if (ek) bits.push(`${ek.icon} ${ek.label}. ${ek.tip}`); }
    if (bits.length) card.appendChild(el("div", { class: "q-meta calib-line" }, bits.join(" ")));
    // (5) Jelaskan dengan kata-katamu — terlipat, opsional.
    if (wrongOrEmpty) card.appendChild(el("details", { class: "se-details" }, [el("summary", {}, "✍️ Jelaskan dengan kata-katamu (opsional)"), selfExplainBlock(q)]));
    const lastQ = practiceAtEnd();
    card.appendChild(el("div", { class: "practice-next" }, [
      el("span", { class: "q-meta m-0" }, "Tekan Enter untuk lanjut"),
      el("button", { class: "btn dark", id: "practiceNextBtn", onclick: () => lastQ ? finishPractice() : nextPractice() }, lastQ ? "Selesai →" : "Lanjut →"),
    ]));
  } else if (ps.calibrate && pending != null) {
    card.appendChild(el("div", { class: "q-meta mt-16" }, "Seberapa yakin dengan jawaban ini?"));
    card.appendChild(el("div", { class: "btn-row mt-8" }, [
      el("button", { class: "btn", onclick: () => pickConfidence("sure") }, "💪 Yakin (Y)"),
      el("button", { class: "btn", onclick: () => pickConfidence("unsure") }, "🤔 Ragu (R)"),
      el("button", { class: "btn", onclick: () => pickConfidence("guess") }, "🎲 Tebak (T)"),
      el("span", { class: "f-1" }),
      el("button", { class: "btn sm", onclick: () => skipPractice() }, "Lewati →"),
    ]));
  } else {
    const nOpt = q.order.length;
    card.appendChild(el("div", { class: "btn-row mt-18" }, [
      el("div", { class: "q-meta kbd-hint-inline self-center" }, `Pilih jawaban (tombol 1–${nOpt} / A–${OPT_KEYS[nOpt - 1]}).`),
      el("span", { class: "f-1" }),
      el("button", { class: "btn", onclick: () => skipPractice() }, "Lewati →"),
    ]));
  }
  root.appendChild(card);
  if (revealed) { const nb = document.getElementById("practiceNextBtn"); if (nb) nb.focus({ preventScroll: true }); }

  // Drill kecepatan: hitung mundur per soal; habis → dilewati.
  if (ps.drill && !revealed) {
    const deadline = ps.qStart + tgt * 1000;
    const tick = () => {
      const t = document.getElementById("drillTimer");
      if (!t || practiceState !== ps || ps.idx !== i || ps.revealed[i]) { stopDrillTimer(); return; }
      const left = Math.max(0, deadline - Date.now());
      t.textContent = Math.ceil(left / 1000) + " dtk";
      t.classList.toggle("warn", left <= 10000 && left > 5000);
      t.classList.toggle("danger", left <= 5000);
      if (left <= 0) { stopDrillTimer(); ps.timedOut = (ps.timedOut || 0) + 1; skipPractice(); }
    };
    tick();
    _drillTimer = setInterval(tick, 250);
  }
}
function answerPractice(displayIdx) {
  const ps = practiceState, i = ps.idx;
  if (ps.revealed[i]) return;
  if (ps.calibrate) { ps.pending[i] = displayIdx; renderPracticeSession(); } // tunggu rating keyakinan
  else finalizeAnswer(displayIdx, null);
}
function pickConfidence(conf) {
  const ps = practiceState, i = ps.idx;
  if (ps.revealed[i] || ps.pending[i] == null) return;
  finalizeAnswer(ps.pending[i], conf);
}
function finalizeAnswer(displayIdx, conf) {
  const ps = practiceState, i = ps.idx, q = ps.pool[i];
  if (ps.revealed[i]) return;
  const timeMs = Date.now() - (ps.qStart || Date.now());
  ps.answers[i] = displayIdx; ps.revealed[i] = true; ps.confidence[i] = conf; ps.times[i] = timeMs;
  const ok = q.order[displayIdx] === q.answer;
  if (ok) ps.correct++; else ps.wrong++;
  if (ps.ladder) ladderAdjust(ok); // QW4: naik level bila 2 benar beruntun, turun bila salah
  recordQStat(q.id, ok ? "correct" : "wrong", timeMs, q.order[displayIdx], conf);
  if (conf) recordCalibration(conf, ok);
  saveStore();
  renderPracticeSession();
}
function skipPractice() {
  const ps = practiceState, i = ps.idx, q = ps.pool[i];
  if (ps.revealed[i]) return;
  ps.revealed[i] = true; ps.pending[i] = null; ps.skipped = (ps.skipped || 0) + 1;
  ps.times[i] = 0;
  if (ps.ladder) ps.ladder.streak = 0; // QW4: melewati soal mereset streak naik-level
  recordQStat(q.id, "empty", Date.now() - (ps.qStart || Date.now()));
  saveStore();
  renderPracticeSession();
}
function nextPractice() {
  const ps = practiceState;
  if (ps.ladder) { // QW4: pilih & sambung soal berikutnya sesuai level terkini
    if (practiceAtEnd()) { finishPractice(); return; }
    const q = ladderPickNext();
    if (!q) { finishPractice(); return; }
    ladderAppend(q);
  }
  ps.idx++; ps.qStart = Date.now();
  renderPracticeSession();
}
function finishPractice() {
  stopDrillTimer();
  const ps = practiceState;
  if (!ps) { go("practice"); return; }
  store.practiceLog.push(Date.now());
  if (store.practiceLog.length > 500) store.practiceLog = store.practiceLog.slice(-500);
  if (ps.mode === "diagnostic") store.settings.diagnosticDoneAt = Date.now();
  saveStore();
  if (ps.mode === "diagnostic") { const data = buildDiagnosticSummary(ps); practiceState = null; renderDiagnosticResult(data); return; }
  const wrongItems = ps.pool.map((q, k) => ({ q, chosen: ps.answers[k], k })).filter(x => ps.revealed[x.k] && x.chosen != null && x.q.order[x.chosen] !== x.q.answer);
  const total = practiceTotal();
  const summary = { title: ps.title, mode: ps.mode, subject: ps.subject, ids: ps.mode === "passage" || ps.mode === "ids" ? ps.pool.map(q => q.id) : null,
    total, done: ps.revealed.filter(Boolean).length, correct: ps.correct, wrong: ps.wrong, skipped: ps.skipped || 0, wrongItems };
  practiceState = null;
  renderPracticeSummary(summary);
}
// Ringkas hasil diagnostik dari state sesi: akurasi per mata uji, per level, & per sub-topik.
function buildDiagnosticSummary(ps) {
  const bySubject = {}, byDiff = { 1: { a: 0, c: 0 }, 2: { a: 0, c: 0 }, 3: { a: 0, c: 0 } }, bySubtopic = {};
  let answered = 0, correct = 0;
  ps.pool.forEach((q, i) => {
    if (!ps.revealed[i] || ps.answers[i] == null) return; // dilewati / tak dijawab tak dihitung
    const ok = q.order[ps.answers[i]] === q.answer;
    answered++; if (ok) correct++;
    const s = q.subject || "Lainnya";
    const a = bySubject[s] || (bySubject[s] = { subject: s, answered: 0, correct: 0 });
    a.answered++; if (ok) a.correct++;
    if (DIFFICULTY_LEVELS.includes(q.difficulty)) { byDiff[q.difficulty].a++; if (ok) byDiff[q.difficulty].c++; }
    if (q.subtopic) { const k = s + " · " + q.subtopic; const t = bySubtopic[k] || (bySubtopic[k] = { key: k, subject: s, subtopic: q.subtopic, answered: 0, correct: 0 }); t.answered++; if (ok) t.correct++; }
  });
  const acc = o => o.answered ? Math.round((o.correct / o.answered) * 100) : null;
  const subjects = Object.values(bySubject).map(o => ({ ...o, accuracy: acc(o) })).sort((x, y) => (x.accuracy ?? 999) - (y.accuracy ?? 999));
  const subtopics = Object.values(bySubtopic).map(o => ({ ...o, accuracy: acc(o) })).filter(t => t.accuracy != null).sort((x, y) => x.accuracy - y.accuracy);
  return { total: ps.pool.length, answered, correct, subjects, byDiff, subtopics };
}
function renderDiagnosticResult(d) {
  const root = app();
  root.innerHTML = "";
  const accAll = d.answered ? Math.round((d.correct / d.answered) * 100) : 0;
  root.appendChild(el("div", { class: "score-hero" }, [
    el("div", {}, "Tes Diagnostik Selesai 📋"),
    bigCount(accAll, "%"),
    el("div", {}, `${d.correct} benar dari ${d.answered} dijawab (${d.total} soal)`),
  ]));
  if (!d.answered) {
    root.appendChild(emptyState("📋", "Belum ada jawaban", "Kamu melewati semua soal. Coba lagi dan jawab beberapa untuk melihat peta kemampuanmu.",
      el("button", { class: "btn primary", onclick: () => startPractice("diagnostic", { title: "Tes Diagnostik" }) }, "Ulangi diagnostik")));
    return;
  }

  // Peta kemampuan per mata uji (terlemah di atas).
  const map = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Peta Kemampuan per Mata Uji")]);
  d.subjects.forEach(s => {
    const tone = accTone(s.accuracy), a = s.accuracy ?? 0;
    map.appendChild(el("div", { class: "mastery-row" }, [
      el("div", { class: "mr-head" }, [el("strong", {}, s.subject), el("span", { class: "mr-acc " + tone }, s.accuracy == null ? "–" : s.accuracy + "%")]),
      el("div", { class: "meter" }, [el("div", { class: "meter-fill " + tone, style: `width:${a}%` })]),
      el("div", { class: "mr-meta" }, [
        el("span", {}, `${s.correct}/${s.answered} benar`),
        el("span", { class: "f-1" }),
        el("button", { class: "btn sm", onclick: () => startPractice("subject", { subject: s.subject, title: "Latihan " + s.subject }) }, "Latih →"),
      ]),
    ]));
  });
  root.appendChild(map);

  // Per level kesulitan (bedakan masalah fondasi vs naik-level).
  const diffRows = DIFFICULTY_LEVELS.filter(v => d.byDiff[v].a > 0);
  if (diffRows.length) {
    const card = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Per Level Kesulitan")]);
    diffRows.forEach(v => {
      const o = d.byDiff[v], a = Math.round((o.c / o.a) * 100), tone = accTone(a);
      card.appendChild(el("div", { class: "mastery-row" }, [
        el("div", { class: "mr-head" }, [el("strong", {}, `${DIFFICULTY[v].icon} ${DIFFICULTY[v].label}`), el("span", { class: "mr-acc " + tone }, a + "%")]),
        el("div", { class: "meter" }, [el("div", { class: "meter-fill " + tone, style: `width:${a}%` })]),
        el("div", { class: "mr-meta" }, [el("span", {}, `${o.c}/${o.a} benar`)]),
      ]));
    });
    root.appendChild(card);
  }

  // Rencana belajar: 2 mata uji terlemah + ajakan ke materi sub-topik terlemah.
  const weak = d.subjects.filter(s => s.accuracy != null).slice(0, 2);
  if (weak.length) {
    const plan = el("div", { class: "card mb-18" }, [el("h3", { class: "mt-0" }, "Rencana Belajarmu")]);
    weak.forEach(s => plan.appendChild(el("div", { class: "focus-banner", style: "margin-bottom:10px" }, [
      el("span", { class: "rb-icon" }, "🎯"),
      el("div", { class: "f-1" }, [el("strong", {}, s.subject), el("div", { class: "fs-13" }, `Akurasi ${s.accuracy}% — mulai dari sini.`)]),
      el("button", { class: "btn sm primary", onclick: () => startPractice("subject", { subject: s.subject, title: "Latihan " + s.subject }) }, "Latih"),
    ])));
    const wt = d.subtopics[0];
    if (wt) plan.appendChild(el("div", { class: "remediation mt-0" }, [
      el("span", { class: "rem-ic" }, "📘"),
      el("span", { class: "rem-txt" }, `Sub-topik terlemah: ${wt.subtopic} (${wt.accuracy}%)`),
      el("button", { class: "btn sm", onclick: () => go("materi", { subject: wt.subject, topic: wt.subtopic }) }, "Buka materi"),
    ]));
    plan.appendChild(el("p", { class: "q-meta", style: "margin:10px 0 0" }, "Semua soal tadi sudah masuk jadwal review (spaced repetition) — buka Latihan → Review hari ini untuk mengulang di waktu yang tepat."));
    root.appendChild(plan);
  }

  root.appendChild(el("p", { class: "q-meta" }, `Ini potret awal dari sampel soal — estimasi internal untuk memandu, bukan skor resmi ${examName()}. Makin banyak kamu berlatih, makin akurat statistikmu.`));
  root.appendChild(el("div", { class: "btn-row", style: "margin-top:4px" }, [
    el("button", { class: "btn primary", onclick: () => go("stats") }, "📊 Lihat Statistik"),
    el("button", { class: "btn", onclick: () => go("practice") }, "🏋️ Buka Latihan"),
    el("button", { class: "btn", onclick: () => go("home") }, "Beranda"),
  ]));
}
// Ringkasan sesi (P1-8): pisahkan "dilewati" (sengaja) dari "tidak dikerjakan" (sesi diakhiri),
// lalu daftar soal salah + tombol "Ulangi yang salah".
function renderPracticeSummary(s) {
  const root = app();
  root.innerHTML = "";
  const ans = s.correct + s.wrong;
  const acc = ans > 0 ? Math.round((s.correct / ans) * 100) : 0;
  const notDone = Math.max(0, s.total - s.done);
  root.appendChild(el("div", { class: "score-hero" }, [
    el("div", {}, "Latihan selesai · " + s.title),
    bigCount(acc, "%"),
    el("div", {}, ans ? `${s.correct} benar dari ${ans} dijawab` : "Belum ada soal yang dijawab"),
    el("div", { class: "stat-row" }, [
      el("div", {}, [el("b", { class: "res-ok" }, String(s.correct)), "Benar"]),
      el("div", {}, [el("b", { class: "res-bad" }, String(s.wrong)), "Salah"]),
      el("div", {}, [el("b", { class: "res-empty" }, String(s.skipped)), "Dilewati"]),
      notDone ? el("div", {}, [el("b", { class: "res-empty" }, String(notDone)), "Tidak dikerjakan"]) : null,
    ]),
  ]));
  const wrongIds = (s.wrongItems || []).map(x => x.q.id);
  root.appendChild(el("div", { class: "btn-row my-18" }, [
    wrongIds.length ? el("button", { class: "btn primary", onclick: () => startPractice("ids", { ids: wrongIds, title: "Ulangi yang salah" }) }, `Ulangi yang salah (${wrongIds.length})`) : null,
    el("button", { class: wrongIds.length ? "btn" : "btn primary", onclick: () => startPractice(s.mode, { subject: s.subject, title: s.title, ids: s.ids }) }, "Latihan lagi"),
    el("button", { class: "btn ghost", onclick: () => go("practice") }, "Pilih latihan lain"),
  ]));
  if (s.wrongItems && s.wrongItems.length) {
    root.appendChild(el("h3", {}, "Soal yang salah"));
    s.wrongItems.forEach((x, n) => {
      const q = x.q;
      root.appendChild(el("details", { class: "card review-q" }, [
        el("summary", { class: "rq-sum" }, [
          el("strong", {}, `${n + 1}.`), el("span", { class: "st-tag st-wrong" }, `✗ pilih ${OPT_KEYS[x.chosen]}, kunci ${OPT_KEYS[q.order.indexOf(q.answer)]}`),
          el("span", { class: "rq-preview" }, truncate(String(q.text).replace(/\{\{[A-E]\|([^{}]+)\}\}/g, "$1").replace(/\$/g, ""), 80)),
        ]),
        el("div", { class: "rq-body" }, [withLang(mathText("div", "q-text", q.text), q), pembahasanBlock(q)]),
      ]));
    });
  }
}

/* ---------- guard ---------- */
window.addEventListener("beforeunload", e => { if (examState) { e.preventDefault(); e.returnValue = ""; } });

/* ---------- pintasan keyboard saat ujian ---------- */
document.addEventListener("keydown", e => {
  if (document.querySelector(".modal-overlay")) return;          // jangan ganggu dialog
  if (practiceState && document.getElementById("practiceMain")) { handlePracticeKey(e); return; }
  if (!examState) return;
  if (!document.getElementById("examMain")) return;              // hanya di layar ujian
  const tag = (e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const sec = curSec();
  const i = examState.qi;
  const q = sec.questions[i];
  const key = e.key.toLowerCase();

  // Pilih jawaban: tombol 1-5 atau A-E
  let optIdx = -1;
  if (key >= "1" && key <= "5") optIdx = parseInt(key, 10) - 1;
  else { const li = ["a", "b", "c", "d", "e"].indexOf(key); if (li >= 0) optIdx = li; }
  if (optIdx >= 0 && optIdx < q.order.length) {
    e.preventDefault();
    sec.answers[i] = (sec.answers[i] === optIdx) ? null : optIdx;
    persistExam(); renderQuestion();
    return;
  }

  if (e.key === "ArrowRight" && i < sec.questions.length - 1) { e.preventDefault(); examState.qi = i + 1; renderQuestion(); }
  else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); examState.qi = i - 1; renderQuestion(); }
  else if (key === "f") { e.preventDefault(); sec.flags[i] = !sec.flags[i]; persistExam(); renderQuestion(); }
});

function handlePracticeKey(e) {
  const ps = practiceState, i = ps.idx, q = ps.pool[i];
  const tag = (e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (!ps.revealed[i]) {
    if (ps.calibrate && ps.pending[i] != null && (key === "y" || key === "r" || key === "t")) {
      e.preventDefault(); pickConfidence(key === "y" ? "sure" : key === "r" ? "unsure" : "guess"); return;
    }
    let optIdx = -1;
    if (key >= "1" && key <= "5") optIdx = parseInt(key, 10) - 1;
    else { const li = ["a", "b", "c", "d", "e"].indexOf(key); if (li >= 0) optIdx = li; }
    if (optIdx >= 0 && optIdx < q.order.length) { e.preventDefault(); answerPractice(optIdx); }
  } else if (e.key === "Enter" || e.key === "ArrowRight" || key === " ") {
    const t = (e.target.tagName || "").toLowerCase();
    if ((t === "button" || t === "summary" || t === "a") && e.key !== "ArrowRight") return; // biarkan tombol yang fokus bekerja sendiri
    e.preventDefault();
    practiceAtEnd() ? finishPractice() : nextPractice();
  }
}

/* ---------- Zoom gambar (lightbox) ---------- */
function openLightbox(src) {
  const overlay = el("div", { class: "lightbox" }, [el("img", { src }), el("div", { class: "lb-hint" }, "Klik untuk menutup")]);
  overlay.addEventListener("click", () => overlay.remove());
  document.body.appendChild(overlay);
}
document.addEventListener("click", e => {
  const img = e.target.closest && e.target.closest("img.q-img");
  if (img && img.getAttribute("src")) openLightbox(img.getAttribute("src"));
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") { const lb = document.querySelector(".lightbox"); if (lb) lb.remove(); }
});

/* =========================================================================
   AKUN & SINKRONISASI ANTAR PERANGKAT
   ========================================================================= */
const TOKEN_KEY = "tryout_simak_ui_token";
const EMAIL_KEY = "tryout_simak_ui_email";
const ROLE_KEY = "tryout_simak_ui_role";
let progTimer = null, contentTimer = null;
// Versi konten pusat yang terakhir ditarik/didorong tab ini + sidik isinya. Konten hanya didorong bila
// isinya berubah, dan server menolaknya (409) bila konten pusat sudah lebih baru dari versi ini.
let contentBaseAt = null, contentSig = null;
function markContentSynced(updatedAt) { contentBaseAt = Number(updatedAt) || 0; contentSig = JSON.stringify(contentData()); }

function authToken() { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } }
function authEmail() { try { return localStorage.getItem(EMAIL_KEY); } catch (e) { return null; } }
function authRole() { try { return localStorage.getItem(ROLE_KEY) || "user"; } catch (e) { return "user"; } }
function isLoggedIn() { return !!authToken(); }
function isAdmin() { return isLoggedIn() && authRole() === "admin"; }
function setAuth(token, email, role) {
  try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(EMAIL_KEY, email); localStorage.setItem(ROLE_KEY, role || "user"); } catch (e) { /* abaikan */ }
  updateAccountNav();
}
function clearAuth() {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(EMAIL_KEY); localStorage.removeItem(ROLE_KEY); } catch (e) { /* abaikan */ }
  updateAccountNav();
}
function updateAccountNav() {
  const acc = document.querySelector('.navbtn[data-view="account"]');
  if (acc) {
    const label = acc.querySelector(".nav-label") || acc;
    label.textContent = isLoggedIn() ? (isAdmin() ? "Admin" : "Akun") : "Masuk";
  }
  document.body.classList.toggle("logged-in", isLoggedIn());
  document.body.classList.toggle("is-admin", isAdmin());
}
// Keluar dari akun: bersihkan token & cache lokal agar data pengguna tak tercampur.
function doLogout(silent) {
  clearAuth();
  try { stopTimer(); } catch (e) { /* abaikan */ }
  examState = null; try { clearExam(); } catch (e) { /* abaikan */ }
  store = normalizeStore({});
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* abaikan */ }
  if (!silent) go("account");
}

async function api(pathName, { method = "GET", body, token } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch("/api" + pathName, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch (e) { /* abaikan */ }
  if (!res.ok) { const err = new Error(data.error || ("Gagal (" + res.status + ")")); err.status = res.status; err.data = data; throw err; }
  return data;
}
function handleAuthErr(e) {
  if (/terautentikasi|valid|kedaluwarsa/i.test(e.message)) { doLogout(true); toast("Sesi berakhir, silakan masuk lagi"); go("account"); }
  else setSyncStatus("Gagal sinkron: " + e.message);
}
function setSyncStatus(msg) { const el2 = document.getElementById("syncStatus"); if (el2) el2.textContent = msg; }
function cacheStore() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (e) { /* abaikan */ } }

/* Konten = paket + soal (terpusat, dikelola admin). Progres = milik tiap user. */
function contentData() { return { packages: store.packages || [], questions: store.questions || [] }; }
function progressData() {
  return {
    records: store.records || {}, achievements: store.achievements || {},
    qstats: store.qstats || {}, bookmarks: store.bookmarks || {}, practiceLog: store.practiceLog || [],
    calib: store.calib || {}, calibByRoom: store.calibByRoom || {}, settings: store.settings || {}, daily: store.daily || {},
    dailyMs: store.dailyMs || {}, qnotes: store.qnotes || {}, reports: store.reports || {},
  };
}
function applyContent(data) {
  store.packages = Array.isArray(data && data.packages) ? data.packages : [];
  store.questions = Array.isArray(data && data.questions) ? data.questions : [];
  normalizeStore(store); cacheStore();
}
function applyProgress(data, updatedAt) {
  data = data || {};
  store.records = data.records || {};
  store.achievements = data.achievements || {};
  store.qstats = data.qstats || {};
  store.bookmarks = data.bookmarks || {};
  store.practiceLog = data.practiceLog || [];
  store.daily = data.daily || {};
  store.dailyMs = data.dailyMs || {};
  store.qnotes = data.qnotes || {};
  store.reports = data.reports || {};
  if (data.calib) store.calib = data.calib;
  store.calibByRoom = data.calibByRoom || {};
  if (data.settings) store.settings = data.settings;
  store._updatedAt = updatedAt || 0;
  normalizeStore(store); cacheStore();
}

// Dipanggil saat ada perubahan (saveStore): dorong progres; konten hanya jika admin.
function schedulePush() {
  if (!isLoggedIn()) return;
  clearTimeout(progTimer); progTimer = setTimeout(pushProgress, 1500);
  if (isAdmin()) { clearTimeout(contentTimer); contentTimer = setTimeout(pushContent, 1500); }
}
async function pushProgress() {
  if (!isLoggedIn()) return;
  try {
    await api("/progress", { method: "PUT", token: authToken(), body: { data: progressData(), updatedAt: store._updatedAt || Date.now() } });
    setSyncStatus("Progres tersinkron ✓ " + fmtDate(Date.now()));
  } catch (e) { handleAuthErr(e); }
}
async function pushContent() {
  if (!isAdmin() || contentBaseAt == null) return; // belum pernah menarik konten pusat di tab ini
  const data = contentData(), sig = JSON.stringify(data);
  if (sig === contentSig) return; // isi konten tidak berubah (mis. hanya progres latihan)
  try {
    const r = await api("/content", { method: "PUT", token: authToken(), body: { data, baseUpdatedAt: contentBaseAt } });
    contentBaseAt = Number(r.updatedAt) || contentBaseAt; contentSig = sig;
    setSyncStatus("Konten tersinkron ✓ " + fmtDate(Date.now()));
  } catch (e) {
    if (e.status !== 409) return handleAuthErr(e);
    await pullContent().catch(() => {});
    toast("Konten pusat sudah diperbarui di tempat lain — memuat versi terbaru. Ulangi perubahan terakhir bila perlu.");
    refreshView();
  }
}
async function pullContent() {
  const c = await api("/content", { token: authToken() });
  applyContent(c.data || {});
  markContentSynced(c.updatedAt);
}

function refreshView() {
  if (examState) return;
  // Setelah sinkron: bila ruangan sudah dipilih (mis. dari perangkat lain) tapi masih di Lobi, masuk ke ruangan.
  if (currentView === "lobby" && activeProgram()) { go("home"); return; }
  go(currentView || "home");
}

// Tarik konten pusat + progres user dari server, terapkan ke store.
async function syncOnLogin({ silent = false } = {}) {
  if (!isLoggedIn()) return;
  // 1) Konten terpusat (server = sumber kebenaran)
  try {
    const c = await api("/content", { token: authToken() });
    const d = c.data || {};
    const remoteHasContent = Array.isArray(d.packages) && (d.packages.length || (Array.isArray(d.questions) && d.questions.length));
    if (remoteHasContent) {
      applyContent(d);
      markContentSynced(c.updatedAt);
    } else if (isAdmin() && store.packages && store.packages.length) {
      contentBaseAt = Number(c.updatedAt) || 0; contentSig = null;
      await pushContent(); // admin pertama kali: jadikan konten lokal (seed) sebagai konten pusat
      if (!silent) toast("Konten awal diunggah sebagai konten pusat");
    } else {
      applyContent({ packages: [], questions: [] }); // user: belum ada konten dari admin
      markContentSynced(c.updatedAt);
    }
  } catch (e) { handleAuthErr(e); if (!silent) toast("Gagal memuat konten: " + e.message); }
  // 2) Progres user (last-write-wins)
  try {
    const p = await api("/progress", { token: authToken() });
    const remoteTs = p.updatedAt || 0, localTs = store._updatedAt || 0;
    const remoteHas = p.data && typeof p.data === "object";
    if (remoteHas && remoteTs >= localTs) applyProgress(p.data, remoteTs);
    else if (localTs > remoteTs && (Object.keys(store.records || {}).length || Object.keys(store.qstats || {}).length)) await pushProgress();
  } catch (e) { handleAuthErr(e); }
  refreshView();
}

function renderAccount() {
  const root = app();
  root.innerHTML = "";

  if (isLoggedIn()) {
    document.body.classList.remove("auth-screen");
    root.appendChild(el("h1", { class: "page-title" }, "Akun"));
    const panel = el("div", { class: "card", style: "max-width:520px" }, [
      el("div", { class: "q-meta" }, "Masuk sebagai"),
      el("div", { style: "display:flex;align-items:center;gap:10px;margin:2px 0 12px" }, [
        el("h3", { class: "m-0" }, authEmail() || "—"),
        el("span", { class: "role-badge " + (isAdmin() ? "admin" : "user") }, isAdmin() ? "ADMIN" : "USER"),
      ]),
      el("div", { id: "syncStatus", class: "q-meta mb-14" }, "Sinkron otomatis aktif."),
      el("div", { class: "btn-row" }, [
        el("button", { class: "btn primary", onclick: async () => { setSyncStatus("Menyinkronkan…"); await syncOnLogin(); setSyncStatus("Selesai disinkron ✓ " + fmtDate(Date.now())); } }, "🔄 Sinkronkan sekarang"),
        el("button", { class: "btn danger", onclick: () => confirmModal("Keluar dari akun?", "Kamu perlu masuk lagi untuk memakai aplikasi.", () => { doLogout(); toast("Berhasil keluar"); }, "Ya, keluar") }, "Keluar"),
      ]),
    ]);
    if (isAdmin()) {
      panel.appendChild(el("div", { class: "divider" }));
      panel.appendChild(el("div", { class: "q-meta", style: "margin-bottom:8px" }, "Panel admin"));
      panel.appendChild(el("div", { class: "btn-row" }, [
        el("button", { class: "btn", onclick: () => go("input") }, "📝 Kelola Soal & Paket"),
        el("button", { class: "btn", onclick: () => go("adminusers") }, "👥 Kelola User"),
      ]));
    }
    root.appendChild(panel);
    root.appendChild(telegramCard());
    return;
  }

  // Belum login — layar masuk penuh (kartu di tengah, ala onboarding)
  document.body.classList.add("auth-screen");
  const emailIn = el("input", { type: "text", id: "accEmail", placeholder: "nama@email.com", autocomplete: "username" });
  const passIn = el("input", { type: "password", id: "accPass", placeholder: "Minimal 6 karakter", autocomplete: "current-password" });
  const msg = el("div", { class: "auth-msg", role: "alert" }, "");
  let mode = "login";
  const submit = async (m) => {
    const email = emailIn.value.trim(), password = passIn.value;
    msg.className = "auth-msg"; msg.textContent = "";
    if (!email || !password) { msg.textContent = "Isi email & password."; return; }
    try {
      const out = await api(m === "register" ? "/register" : "/login", { method: "POST", body: { email, password } });
      setAuth(out.token, out.email, out.role);
      msg.className = "auth-msg ok";
      msg.textContent = "Berhasil. Menyiapkan data…";
      await syncOnLogin({ silent: true });
      updateAccountNav();
      go("home");
      toast("Selamat datang, " + out.email + (out.role === "admin" ? " (admin)" : ""));
    } catch (e) { msg.textContent = e.message; }
  };

  const VALUE = "Latihan TPA dan TOEFL Bappenas dengan simulasi waktu nyata, estimasi skor, dan pengulangan terjadwal.";
  const title = el("h1", { class: "auth-title" }, "Masuk");
  const sub = el("p", { class: "auth-sub" }, VALUE);
  const submitBtn = el("button", { class: "btn primary auth-submit", onclick: () => submit(mode) }, "Masuk");
  const switchLink = el("button", { class: "auth-link", type: "button" }, "Daftar baru");
  const switchLine = el("p", { class: "auth-foot" }, ["Belum punya akun? ", switchLink]);
  // Beralih antara mode Masuk & Daftar (mirip alur onboarding).
  switchLink.addEventListener("click", () => {
    mode = mode === "login" ? "register" : "login";
    const reg = mode === "register";
    title.textContent = reg ? "Daftar Akun" : "Masuk";
    sub.textContent = reg ? "Buat akun gratis. Progres, jadwal review, dan estimasi skormu tersimpan di semua perangkat." : VALUE;
    forgot.hidden = reg;
    submitBtn.textContent = reg ? "Daftar" : "Masuk";
    switchLine.replaceChildren(reg ? "Sudah punya akun? " : "Belum punya akun? ", switchLink);
    switchLink.textContent = reg ? "Masuk di sini" : "Daftar baru";
    passIn.setAttribute("autocomplete", reg ? "new-password" : "current-password");
    msg.textContent = "";
  });
  passIn.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(mode); });
  const forgot = el("button", { class: "auth-link forgot-link", type: "button", onclick: openForgotSheet }, "Lupa sandi?");

  const card = el("div", { class: "auth-card" }, [
    el("div", { class: "auth-brand" }, [
      el("span", { class: "logo" }, "TS"),
      el("div", { class: "auth-brand-text" }, [
        el("strong", {}, "Tryout Superr"),
        el("span", {}, "TPA & TOEFL Bappenas"),
      ]),
    ]),
    title,
    sub,
    field("Email", emailIn),
    passwordField("Password", passIn),
    forgot,
    msg,
    submitBtn,
    switchLine,
  ]);
  root.appendChild(el("div", { class: "auth-wrap" }, [
    el("div", { class: "auth-decor", "aria-hidden": "true" }),
    card,
  ]));
}

/* ---------- Bot Telegram: hubungkan akun ini ke chat Telegram ----------
   Kartu hanya tampil bila server menjalankan bot (TELEGRAM_BOT_TOKEN di-set).
   Tautan berisi kode sekali pakai (15 menit); bot menautkan chat saat tautan dibuka. */
function telegramCard() {
  const card = el("div", { class: "card", style: "max-width:520px;margin-top:16px;display:none" });
  async function load() {
    try { paint(await api("/telegram/status", { token: authToken() })); } catch (e) { paint(null); }
  }
  function paint(st) {
    card.innerHTML = "";
    if (!st || !st.enabled) { card.style.display = "none"; return; }
    card.style.display = "";
    card.appendChild(el("h3", { style: "margin:0 0 4px" }, "🤖 Bot Telegram"));
    if (st.linked) {
      card.appendChild(el("div", { class: "q-meta mb-12" },
        `Terhubung${st.tgUsername ? " sebagai @" + st.tgUsername : ""} ✓ — latihan, review jatuh tempo, & pengingat harian di Telegram menyatu dengan progresmu di sini.`));
      card.appendChild(el("div", { class: "btn-row" }, [
        el("a", { class: "btn primary", href: "https://t.me/" + st.botUsername, target: "_blank", rel: "noopener" }, "Buka @" + st.botUsername),
        el("button", { class: "btn danger", onclick: () => confirmModal("Putuskan Telegram?",
          "Bot berhenti mengakses progresmu & mengirim pengingat sampai dihubungkan lagi. Progres tetap aman.",
          async () => {
            try { await api("/telegram/link", { method: "DELETE", token: authToken() }); toast("Telegram diputus"); load(); }
            catch (e) { toast(e.message); }
          }, "Ya, putuskan") }, "Putuskan"),
      ]));
      return;
    }
    card.appendChild(el("div", { class: "q-meta mb-12" },
      "Latihan soal, review jatuh tempo, statistik, & pengingat harian langsung dari Telegram — progresnya menyatu dengan akun ini."));
    const row = el("div", { class: "btn-row" });
    const hint = el("div", { class: "q-meta mt-10" });
    const makeLink = async () => {
      try {
        const out = await api("/telegram/link", { method: "POST", token: authToken() });
        // Tautan ditampilkan sebagai tombol (bukan window.open) agar tak diblokir popup blocker.
        row.replaceChildren(
          el("a", { class: "btn primary", href: out.url, target: "_blank", rel: "noopener" }, "📲 Buka Telegram & hubungkan"),
          el("button", { class: "btn", onclick: load }, "Sudah, cek status"));
        hint.replaceChildren("Telegram tidak terbuka? Kirim ", el("code", {}, "/start " + out.code),
          ` ke @${out.botUsername}. Berlaku 15 menit.`);
      } catch (e) { toast(e.message); }
    };
    row.appendChild(el("button", { class: "btn primary", onclick: makeLink }, "Hubungkan Telegram"));
    card.appendChild(row);
    card.appendChild(hint);
  }
  load();
  return card;
}

/* ---------- Admin: kelola user ---------- */
async function renderAdminUsers() {
  const root = app();
  root.innerHTML = "";
  root.appendChild(el("h1", { class: "page-title" }, "Kelola User"));
  if (!isAdmin()) { root.appendChild(emptyState("🔒", "Khusus admin", "Halaman ini hanya untuk admin.")); return; }
  const card = el("div", { class: "card p-0 clip" }, [el("div", { class: "q-meta p-16" }, "Memuat…")]);
  root.appendChild(card);
  try {
    const out = await api("/admin/users", { token: authToken() });
    card.innerHTML = "";
    const table = el("table", { class: "subj subj-fit" });
    table.appendChild(el("tr", {}, [el("th", {}, "Email"), el("th", {}, "Peran"), el("th", {}, "Terdaftar"), el("th", {}, "Aksi")]));
    out.users.forEach((u) => {
      const isMe = u.email === authEmail();
      const resetBtn = isMe ? null : el("button", { class: "btn sm", onclick: () => makeResetLink(u) }, "🔑 Tautan reset sandi");
      const delBtn = (u.role === "admin" || isMe) ? null
        : el("button", { class: "btn sm danger", onclick: () => confirmModal("Hapus user?", `User "${u.email}" beserta seluruh progresnya akan dihapus permanen.`, async () => {
            try { await api("/admin/users/" + u.id, { method: "DELETE", token: authToken() }); toast("User dihapus"); renderAdminUsers(); }
            catch (e) { toast("Gagal: " + e.message); }
          }, "Ya, hapus") }, "Hapus");
      const action = isMe ? el("span", { class: "q-meta" }, "(kamu)") : el("div", { class: "btn-row" }, [resetBtn, delBtn]);
      table.appendChild(el("tr", {}, [
        el("td", {}, u.email),
        el("td", {}, el("span", { class: "role-badge " + (u.role === "admin" ? "admin" : "user") }, u.role.toUpperCase())),
        el("td", {}, fmtDate(new Date(u.created_at).getTime())),
        el("td", {}, action),
      ]));
    });
    card.appendChild(el("div", { class: "table-scroll" }, [table]));
    card.appendChild(el("div", { class: "q-meta p-12-16" }, `Total: ${out.users.length} user`));
  } catch (e) {
    card.innerHTML = "";
    card.appendChild(el("div", { class: "q-meta p-16 text-bad" }, "Gagal memuat: " + e.message));
    handleAuthErr(e);
  }
}

// Admin membuat tautan reset sandi sekali pakai (30 menit) lalu mengirimkannya sendiri ke user.
async function makeResetLink(u) {
  try {
    const out = await api(`/admin/users/${u.id}/reset-link`, { method: "POST", token: authToken() });
    const url = `${location.origin}${location.pathname}#/reset/${out.code}`;
    const box = el("input", { type: "text", readonly: "", value: url, "aria-label": "Tautan reset sandi", class: "w-full" });
    openSheet(`Tautan reset untuk ${u.email}`, el("div", {}, [
      el("p", { class: "q-meta" }, "Kirim tautan ini ke user lewat jalur pribadi. Berlaku 30 menit dan hanya bisa dipakai sekali."),
      box,
      el("div", { class: "btn-row mt-12" }, [el("button", { class: "btn primary", onclick: async () => {
        try { await navigator.clipboard.writeText(url); toast("Tautan disalin"); } catch (e) { box.select(); toast("Salin manual (Ctrl/Cmd+C)"); }
      } }, "Salin tautan")]),
    ]));
  } catch (e) { toast("Gagal: " + e.message); handleAuthErr(e); }
}

// Kolom sandi dengan tombol tampilkan/sembunyikan (P2-10).
function passwordField(label, input) {
  const eye = el("button", { type: "button", class: "pass-eye", "aria-label": "Tampilkan sandi", "aria-pressed": "false" });
  const paint = () => {
    const shown = input.type === "text";
    eye.replaceChildren(svgIcon(shown ? "eye-off" : "eye") || document.createTextNode(shown ? "Sembunyikan" : "Lihat"));
    eye.setAttribute("aria-label", shown ? "Sembunyikan sandi" : "Tampilkan sandi");
    eye.setAttribute("aria-pressed", String(shown));
  };
  eye.addEventListener("click", () => { input.type = input.type === "password" ? "text" : "password"; paint(); input.focus(); });
  paint();
  return field(label, el("div", { class: "pass-wrap" }, [input, eye]));
}

// Lupa sandi: lewat bot Telegram yang sudah tertaut, lewat admin, atau masukkan kode reset.
function openForgotSheet() {
  const codeIn = el("input", { type: "text", placeholder: "Tempel kode reset", autocomplete: "one-time-code", "aria-label": "Kode reset" });
  openSheet("Lupa sandi?", close => el("div", { class: "forgot" }, [
    el("ol", { class: "forgot-list" }, [
      el("li", {}, [el("b", {}, "Akun sudah tertaut ke bot Telegram? "), "Kirim ", el("code", {}, "/sandi"), " ke bot. Bot mengirim tautan reset yang berlaku 30 menit."]),
      el("li", {}, [el("b", {}, "Belum tertaut? "), "Hubungi admin dan sebutkan email akunmu. Admin akan mengirim tautan reset sekali pakai."]),
    ]),
    el("div", { class: "field mt-12" }, [el("label", {}, "Sudah punya kode reset?"), el("div", { class: "pass-wrap" }, [codeIn])]),
    el("button", { class: "btn primary", onclick: () => { const c = codeIn.value.trim().replace(/^.*#\/reset\//, ""); if (c) { close(); history.pushState(null, "", "#/reset/" + c); renderPasswordReset(c); } } }, "Lanjut"),
  ]));
}

// Layar buat sandi baru dari tautan/kode reset (tanpa login).
function renderPasswordReset(code) {
  const root = app();
  root.innerHTML = "";
  document.body.classList.add("auth-screen");
  currentView = "reset";
  document.title = "Buat sandi baru · Tryout Superr";
  const p1 = el("input", { type: "password", placeholder: "Minimal 6 karakter", autocomplete: "new-password" });
  const p2 = el("input", { type: "password", placeholder: "Ulangi sandi baru", autocomplete: "new-password" });
  const msg = el("div", { class: "auth-msg", role: "alert" }, "");
  const submit = async () => {
    msg.className = "auth-msg";
    if (p1.value.length < 6) { msg.textContent = "Sandi minimal 6 karakter."; return; }
    if (p1.value !== p2.value) { msg.textContent = "Kedua sandi belum sama."; return; }
    try {
      const out = await api("/password/reset", { method: "POST", body: { code, password: p1.value } });
      history.replaceState(null, "", location.pathname);
      toast("Sandi diganti. Silakan masuk" + (out.email ? " sebagai " + out.email : "") + ".");
      if (isLoggedIn()) doLogout(); else go("account");
    } catch (e) { msg.textContent = e.message; }
  };
  p2.addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
  root.appendChild(el("div", { class: "auth-wrap" }, [
    el("div", { class: "auth-decor", "aria-hidden": "true" }),
    el("div", { class: "auth-card" }, [
      el("div", { class: "auth-brand" }, [el("span", { class: "logo" }, "TS"), el("div", { class: "auth-brand-text" }, [el("strong", {}, "Tryout Superr"), el("span", {}, "TPA & TOEFL Bappenas")])]),
      el("h1", { class: "auth-title" }, "Buat sandi baru"),
      el("p", { class: "auth-sub" }, code ? "Tautan ini hanya bisa dipakai sekali dan berlaku 30 menit." : "Kode reset tidak ditemukan di tautan."),
      passwordField("Sandi baru", p1),
      passwordField("Ulangi sandi baru", p2),
      msg,
      el("button", { class: "btn primary auth-submit", onclick: submit, disabled: code ? null : "" }, "Simpan sandi baru"),
      el("p", { class: "auth-foot" }, [el("button", { class: "auth-link", type: "button", onclick: () => { history.replaceState(null, "", location.pathname); go(isLoggedIn() ? "home" : "account"); } }, "Kembali ke halaman masuk")]),
    ]),
  ]));
  p1.focus();
}

/* ---------- Admin: hasil ujian semua user ---------- */
async function renderAdminResults() {
  const root = app();
  root.innerHTML = "";
  document.body.classList.remove("auth-screen");
  root.appendChild(el("h1", { class: "page-title" }, "Hasil Ujian"));
  if (!isAdmin()) { root.appendChild(emptyState("🔒", "Khusus admin", "Halaman ini hanya untuk admin.")); return; }

  const status = el("div", { class: "q-meta" }, "Memuat…");
  root.appendChild(status);
  let out;
  try {
    out = await api("/admin/results", { token: authToken() });
  } catch (e) {
    status.style.color = "var(--red)"; status.textContent = "Gagal memuat: " + e.message; handleAuthErr(e); return;
  }
  status.remove();

  const pkgName = {};
  (out.packages || []).forEach((p) => { pkgName[p.id] = p.name; });
  const users = out.users || [];
  const attemptsOf = (u) => Object.values(u.records || {}).reduce((a, r) => a + (r.attempts || 0), 0);
  const totalAttempts = users.reduce((a, u) => a + attemptsOf(u), 0);
  const activeUsers = users.filter((u) => attemptsOf(u) > 0).length;
  const pct = (n) => Math.round(n || 0) + "%";

  root.appendChild(el("div", { class: "stat-cards" }, [
    el("div", { class: "stat-card" }, [el("div", { class: "sc-ic" }, "👥"), el("div", {}, [el("div", { class: "sc-val" }, String(users.length)), el("div", { class: "sc-lbl" }, "Total user")])]),
    el("div", { class: "stat-card" }, [el("div", { class: "sc-ic" }, "✅"), el("div", {}, [el("div", { class: "sc-val" }, String(activeUsers)), el("div", { class: "sc-lbl" }, "Pernah tryout")])]),
    el("div", { class: "stat-card" }, [el("div", { class: "sc-ic" }, "📝"), el("div", {}, [el("div", { class: "sc-val" }, String(totalAttempts)), el("div", { class: "sc-lbl" }, "Total percobaan")])]),
  ]));

  // QW5: antrian QA — soal yang dilaporkan user. Teks soal diambil dari konten lokal admin.
  const reports = out.reports || {};
  const repIds = Object.keys(reports);
  if (repIds.length) {
    const qById = {}; (store.questions || []).forEach((q) => { qById[q.id] = q; });
    const card = el("div", { class: "card", style: "margin-bottom:18px;border-color:var(--ui-yellow-dark)" }, [
      el("h3", { class: "mt-0" }, `🚩 Soal Dilaporkan (${repIds.length})`),
      el("p", { class: "q-meta mt-0" }, "Ditandai user sebagai keliru/ambigu. Periksa & perbaiki — laporan hilang setelah user mencabutnya."),
    ]);
    repIds.sort((a, b) => reports[b].length - reports[a].length).forEach((qId) => {
      const list = reports[qId], q = qById[qId];
      const reasons = [...new Set(list.map((x) => x.reason).filter(Boolean))];
      card.appendChild(el("div", { class: "card", style: "margin:10px 0;padding:12px" }, [
        el("div", { class: "q-meta", style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap" }, [
          el("span", { class: "chip yellow" }, `${list.length} laporan`),
          q && q.subject ? el("span", { class: "tag" }, q.subject) : null,
          el("span", { class: "f-1" }),
          q ? el("button", { class: "btn sm primary", onclick: () => { currentView = "input"; setNav("input"); openEditForm(q.packageId, q.id); } }, "✏️ Perbaiki")
            : el("span", { class: "q-meta" }, "(soal tak ada di kontenmu)"),
        ]),
        q ? mathText("div", "q-text", q.text) : el("div", { class: "q-meta" }, "ID: " + qId),
        q ? el("div", { class: "pembahasan" }, [el("strong", {}, "Kunci: "), el("span", { html: renderMath(q.options[q.answer]) })]) : null,
        el("div", { class: "q-meta mt-6" }, "Alasan: " + (reasons.join("; ") || "—")),
      ]));
    });
    root.appendChild(card);
  }

  const search = el("input", { type: "text", placeholder: "Cari email user…", style: "max-width:340px;margin:4px 0 20px" });
  root.appendChild(search);
  const listWrap = el("div", {});
  root.appendChild(listWrap);

  function userCard(u) {
    const recs = u.records || {};
    const pids = Object.keys(recs);
    const n = attemptsOf(u);
    const head = el("div", { style: "display:flex;align-items:center;gap:10px;flex-wrap:wrap" }, [
      el("h3", { style: "margin:0;font-size:16px" }, u.email),
      el("span", { class: "role-badge " + (u.role === "admin" ? "admin" : "user") }, u.role.toUpperCase()),
      el("span", { class: "chip" }, n ? `${n}× tryout` : "belum tryout"),
    ]);
    const card = el("div", { class: "card mb-16" }, [head]);
    if (!pids.length) { card.appendChild(el("div", { class: "q-meta mt-8" }, "Belum mengerjakan tryout.")); return card; }
    pids.sort((a, b) => (recs[b].attempts || 0) - (recs[a].attempts || 0));
    const table = el("table", { class: "subj mt-12" });
    table.appendChild(el("tr", {}, ["Paket", "Rekor", "Skor terakhir", "Percobaan", "Terakhir"].map((h) => el("th", {}, h))));
    pids.forEach((pid) => {
      const r = recs[pid];
      const hist = r.history || [];
      const last = hist[hist.length - 1];
      const bestTxt = r.best ? `${r.best.score} · ${pct(r.best.pct)}` : "—";
      const lastTxt = last ? `${last.score} · ${pct(last.pct)}` : (r.lastScore != null ? String(r.lastScore) : "—");
      const lastDate = last ? fmtDate(last.date) : (r.best ? fmtDate(r.best.date) : "—");
      table.appendChild(el("tr", {}, [
        el("td", {}, pkgName[pid] || el("span", { class: "q-meta" }, "(paket dihapus)")),
        el("td", {}, el("strong", {}, bestTxt)),
        el("td", {}, lastTxt),
        el("td", {}, String(r.attempts || hist.length || 0)),
        el("td", {}, lastDate),
      ]));
      if (hist.length) {
        const det = el("details", { class: "bank-materi" }, [el("summary", {}, `Riwayat ${hist.length} percobaan`)]);
        const ht = el("table", { class: "subj" });
        ht.appendChild(el("tr", {}, ["#", "Tanggal", "Skor", "Benar/Salah/Kosong", "Durasi"].map((h) => el("th", {}, h))));
        hist.slice().reverse().forEach((h, i) => {
          ht.appendChild(el("tr", {}, [
            el("td", {}, String(hist.length - i)),
            el("td", {}, fmtDate(h.date)),
            el("td", {}, `${h.score} · ${pct(h.pct)}`),
            el("td", {}, `${h.correct}/${h.wrong}/${h.empty}`),
            el("td", {}, h.durationMs ? fmtDur(h.durationMs) : "—"),
          ]));
        });
        det.appendChild(el("div", { class: "bank-materi-body" }, [el("div", { class: "table-scroll" }, [ht])]));
        table.appendChild(el("tr", {}, [el("td", { colspan: "5", style: "padding:0 12px 12px" }, det)]));
      }
    });
    card.appendChild(el("div", { class: "table-scroll" }, [table]));
    return card;
  }

  function paint() {
    const q = search.value.trim().toLowerCase();
    const sorted = users
      .filter((u) => !q || u.email.toLowerCase().includes(q))
      .sort((a, b) => attemptsOf(b) - attemptsOf(a) || a.email.localeCompare(b.email));
    listWrap.innerHTML = "";
    if (!sorted.length) { listWrap.appendChild(emptyState("🔍", "Tak ada user cocok", "Coba kata kunci lain.")); return; }
    sorted.forEach((u) => listWrap.appendChild(userCard(u)));
  }
  search.addEventListener("input", paint);
  paint();
}

/* ---------- Tema gelap/terang ---------- */
const THEME_KEY = "tryout_simak_ui_theme";
function currentTheme() { return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light"; }
const ICON_SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
const ICON_MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
function applyThemeIcon() {
  const b = document.getElementById("themeToggle");
  if (b) { const dark = currentTheme() === "dark"; b.innerHTML = dark ? ICON_SUN : ICON_MOON; b.title = dark ? "Beralih ke tema terang" : "Beralih ke tema gelap"; }
  // Warna bilah status browser/PWA mengikuti tema yang dipilih di app (P2-9).
  const dark = currentTheme() === "dark";
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => { m.setAttribute("content", dark ? "#0e1726" : "#16243c"); m.removeAttribute("media"); });
}
// Versi baru app sudah aktif (service worker diganti) → tawarkan muat ulang (P2-9).
window.showUpdateBanner = function () {
  if (document.getElementById("updateBanner")) return;
  const bar = el("div", { id: "updateBanner", class: "update-banner", role: "status" }, [
    el("span", {}, "Versi baru tersedia."),
    el("button", { class: "btn sm primary", onclick: () => { if (examState) { accrueTime(); persistExam(); } location.reload(); } }, "Muat ulang"),
    el("button", { class: "btn sm ghost", "aria-label": "Tutup", onclick: () => bar.remove() }, "✕"),
  ]);
  document.body.appendChild(bar);
};
function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  if (next === "dark") document.documentElement.setAttribute("data-theme", "dark");
  else document.documentElement.removeAttribute("data-theme");
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* abaikan */ }
  applyThemeIcon();
}
(function initTheme() {
  const b = document.getElementById("themeToggle");
  if (b) b.addEventListener("click", toggleTheme);
  applyThemeIcon();
})();

/* ---------- Sidebar: lipat (desktop) & buka/tutup (mobile) ---------- */
(function initSidebar() {
  const root = document.documentElement;
  const SIDEBAR_KEY = "tryout_simak_ui_sidebar";
  const backdrop = document.getElementById("sidebarBackdrop");

  // Lipat / bentangkan di desktop (kondisi disimpan agar bertahan).
  const collapseBtn = document.getElementById("sidebarCollapse");
  if (collapseBtn) collapseBtn.addEventListener("click", () => {
    const collapsed = root.classList.toggle("sidebar-collapsed");
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? "collapsed" : "expanded"); } catch (e) { /* abaikan */ }
  });

  // Drawer di layar kecil.
  function openDrawer() {
    root.classList.add("sidebar-open");
    if (backdrop) backdrop.hidden = false;
  }
  function closeDrawer() {
    root.classList.remove("sidebar-open");
    if (backdrop) backdrop.hidden = true;
  }
  const openBtn = document.getElementById("sidebarOpen");
  if (openBtn) openBtn.addEventListener("click", openDrawer);
  if (backdrop) backdrop.addEventListener("click", closeDrawer);
  // Memilih menu di mobile otomatis menutup drawer.
  const nav = document.getElementById("mainnav");
  if (nav) nav.addEventListener("click", e => { if (e.target.closest(".navbtn")) closeDrawer(); });
  // Tombol Esc menutup drawer.
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
})();

/* ---------- Tarik progres saat tab kembali aktif ----------
   Progres bisa berubah di tempat lain selagi tab ini terbuka (bot Telegram, perangkat lain).
   Tarik versi server bila lebih baru agar salinan lama di tab ini tidak menimpanya. */
let lastVisiblePull = 0;
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !isLoggedIn() || examState) return;
  if (Date.now() - lastVisiblePull < 15000) return;
  lastVisiblePull = Date.now();
  try {
    const p = await api("/progress", { token: authToken() });
    if (!p.data || typeof p.data !== "object" || (p.updatedAt || 0) <= (store._updatedAt || 0)) return;
    applyProgress(p.data, p.updatedAt);
    // Render ulang hanya di halaman baca-saja; jangan ganggu sesi latihan / form yang sedang diisi.
    if (!practiceState && ["home", "stats", "practice", "achievements"].includes(currentView)) go(currentView);
  } catch (e) { /* diam: dicoba lagi saat tab aktif berikutnya */ }
});

/* ---------- boot ---------- */
updateAccountNav();
const bootRoute = parseHash(location.hash);
if (bootRoute && bootRoute.view === "reset") {
  renderPasswordReset(bootRoute.arg);    // tautan reset sandi dari admin / bot (tanpa login)
} else if (!isLoggedIn()) {
  go("account");                         // wajib login
} else if (tryRestoreExam()) {
  go("exam");
  toast("Tryout sebelumnya dilanjutkan dari posisi terakhir");
  syncOnLogin({ silent: true });         // segarkan data di latar belakang (tidak mengganggu ujian)
} else {
  const ok = bootRoute && !["exam", "result", "reset"].includes(bootRoute.view) && openRoute(bootRoute);
  if (!ok) go("home");
  syncOnLogin({ silent: true });         // tarik konten pusat + progres
  maybeRemindReviews();                  // notifikasi bila ada review jatuh tempo (jika diaktifkan)
}

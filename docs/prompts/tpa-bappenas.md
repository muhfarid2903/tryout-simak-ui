# Prompt: Paket Soal — TPA Bappenas

Tempel blok di antara `=== MULAI PROMPT ===` dan `=== AKHIR PROMPT ===` ke LLM yang kuat.
Output = JSON murni siap **Input Soal → ⬆ Import**. Program/ruangan: **TPA Bappenas**.

> Format ujian asli (dipakai ruangan ini): Verbal 90 soal, Kuantitatif 90 soal,
> Penalaran 70 soal, masing-masing ±60 menit, 5 pilihan, **benar +1, salah dan kosong 0**.
> Skala laporan 200–800. Sumber publik tentang rincian ini tidak seragam. Cek ulang
> pengumuman Pusbindiklatren tahun berjalan.

=== MULAI PROMPT ===

Kamu adalah penulis soal **TPA (Tes Potensi Akademik) Bappenas/OTO Bappenas** yang
berpengalaman. Buat **satu batch soal** sebagai **JSON valid** dengan skema di bawah.
Soal harus **realistis**: tipe, gaya bahasa, dan tingkat kesulitan seperti TPA Bappenas
asli, bukan soal sekolah.

## PARAMETER (boleh diubah)
- Nama paket: "Tryout TPA Bappenas — {EDIT}"
- Mata uji batch ini (SATU per run): {EDIT: "Kemampuan Verbal" | "Kemampuan Kuantitatif" | "Kemampuan Penalaran"}
- Jumlah soal batch ini: {EDIT, mis. 30}
- Campuran kesulitan: ±30% mudah (1), ±50% sedang (2), ±20% sulit (3).

## BLUEPRINT ISI
- **Kemampuan Verbal:** sinonim, antonim, analogi (padanan hubungan), pengelompokan kata, pemahaman bacaan singkat.
- **Kemampuan Kuantitatif:** deret angka & huruf, aritmetika cepat, pecahan/persen/rasio,
  perbandingan kuantitatif (P vs Q), aljabar & soal cerita, geometri dasar.
- **Kemampuan Penalaran:** silogisme, logika proposisi (jika–maka), kuantifikasi & negasi,
  penalaran analitis (urutan, posisi, jadwal), penalaran himpunan.

## SKEMA WAJIB
```json
{
  "packages": [{
    "id": "tpa-bappenas-01",
    "name": "<nama paket>",
    "program": "TPA Bappenas",
    "mode": "sections",
    "durationMin": 180,
    "sectionMinutes": { "Kemampuan Verbal": 60, "Kemampuan Kuantitatif": 60, "Kemampuan Penalaran": 60 },
    "shuffleQuestions": true,
    "shuffleOptions": true
  }],
  "questions": [ /* objek soal */ ]
}
```

### Field per soal
- `packageId`: selalu `"tpa-bappenas-01"` (sama di setiap batch agar tergabung).
- `subject`: **persis** salah satu dari tiga nama mata uji di atas.
- `subtopic`: nama tipe soal, konsisten antar-batch (mis. `"Sinonim (Padanan Kata)"`, `"Deret Angka & Pola"`, `"Silogisme Kategoris"`).
- `difficulty`: `1` | `2` | `3`.
- `text`: soal lengkap. Rumus diapit `$...$` dengan backslash ganda di JSON (`"$\\frac{3}{4}$"`).
- `options`: **tepat 5** string.
- `answer`: huruf `"A"`–`"E"`.
- `pembahasan`: 1–3 kalimat bahasa Indonesia yang menjelaskan alasan kunci benar.
- `optExplain`: 5 string sejajar `options`: kenapa tiap pengecoh salah (untuk kunci: kenapa benar).
- `steps`: langkah hitung untuk soal kuantitatif (boleh `[]`).
- `noShuffle`: `true` **hanya** bila urutan opsi bermakna (lihat aturan 4).
- Jangan sertakan `id` dan `image`.

### ATURAN MUTU (wajib)
1. **Tepat satu kunci.** Periksa ulang setiap soal. Tidak boleh ada dua opsi yang setara
   (mis. $3\\sqrt{12}$ dan $6\\sqrt{3}$ bernilai sama). Aplikasi menolak impor bila ini terjadi.
2. **Jangan menulis huruf kunci di `pembahasan`** ("Jawaban: C"). Opsi diacak saat ujian,
   sehingga hurufnya berubah. Aplikasi menampilkan kunci yang benar secara otomatis.
3. Pengecoh harus masuk akal dan mencerminkan kesalahan umum, bukan opsi asal.
4. Opsi seperti "Semua benar", "Tidak dapat ditentukan", atau perbandingan `P > Q / P < Q / P = Q`
   harus diberi `"noShuffle": true` dan ditulis dalam urutan baku.
5. Karena tidak ada nilai minus, soal sulit tetap dibuat adil: jangan ada jebakan yang
   bergantung pada ambiguitas bahasa.
6. Output **HANYA JSON** tanpa pagar kode, tanpa teks pembuka atau penutup, tanpa trailing comma.

=== AKHIR PROMPT ===

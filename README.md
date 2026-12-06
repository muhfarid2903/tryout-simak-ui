# Tryout Superr

Website latihan soal ala SIMAK UI Pascasarjana yang berjalan di browser — mode ujian, analitik, latihan adaptif, dengan akun & sinkron antar perangkat.

## Cara pakai
Buka file **`index.html`** dengan klik dua kali (atau klik kanan → Open With → browser seperti Chrome/Safari/Edge).

## Fitur
- **Tampilan modern (baru)** — **mode gelap/terang** (tombol 🌙/☀️ di kanan atas, mengikuti preferensi sistem & tersimpan otomatis), **responsif penuh di HP** (navigasi bisa di-geser, tata letak menyesuaikan layar kecil), serta animasi & efek halus pada kartu/tombol.
- **Aplikasi web terpasang (PWA, baru)** — bisa **di-install** ke layar utama HP/desktop (Chrome/Edge/Safari: *Add to Home Screen / Install*) dan **dibuka offline** (app-shell di-cache service worker). Kartu **Target Belajar Harian** punya tombol **🔔 Aktifkan pengingat** untuk notifikasi saat ada soal review jatuh tempo.
- **Beranda** — daftar paket tryout, klik *Mulai Tryout*.
- **Latihan (baru)** — mode latihan **tanpa batas waktu** dengan **umpan balik & pembahasan langsung** tiap soal. Soal dipilih cerdas (spaced repetition): yang sering salah / belum dikuasai didahulukan. Pilihan mode: **Review hari ini** (soal yang sudah jatuh tempo dijadwalkan ulang), **Soal yang salah**, **Soal ditandai (bookmark ★)**, **Campur cerdas**, **Soal baru** (belum pernah dicoba), atau **per mata uji**. Bisa bintangi soal sulit (★) untuk dilatih ulang — termasuk dari halaman pembahasan hasil.
- **Spaced repetition sungguhan (baru)** — tiap soal punya **jadwal review** (gaya SM-2): dijawab benar → muncul lagi makin jarang (1 hari → 3 hari → makin panjang); salah/kosong → langsung **jatuh tempo lagi hari ini**. Beranda menampilkan banner **“Review hari ini: N soal”**, dan Statistik punya kartu **Jadwal Review** dengan perkiraan 7 hari ke depan. Membantu materi melekat di ingatan jangka panjang, bukan sekadar hafalan sesaat.
- **Mode kalibrasi keyakinan (baru, metakognisi)** — saat latihan, setelah memilih jawaban kamu menilai keyakinan: **💪 Yakin / 🤔 Ragu / 🎲 Tebak** (klik atau tombol `Y`/`R`/`T`) sebelum kunci terbuka. Aplikasi mencocokkan rasa yakin dengan kebenaran jawaban, lalu di Statistik muncul kartu **Kalibrasi Keyakinan** + wawasan otomatis (mis. *“saat 'Yakin' kamu benar 40% — cenderung terlalu percaya diri”*). Melatih kesadaran diri: tahu apa yang benar-benar dikuasai vs sekadar merasa tahu. Bisa dimatikan lewat toggle di halaman Latihan.
- **Tanda "⚠️ Yakin tapi salah" (baru, metakognisi)** — saat kamu menjawab dengan keyakinan **💪 Yakin** tapi ternyata **keliru**, soal itu ditandai khusus: ini miskonsepsi paling berbahaya (kamu kira sudah paham). Aplikasi **menaikkan prioritas review**-nya, menampilkan badge di Jurnal Kesalahan, dan menyediakan drill **"⚠️ Yakin tapi salah"** di Latihan. Tanda otomatis **lepas begitu kamu menjawabnya benar**. Dasar: *hypercorrection effect* — kesalahan berkeyakinan tinggi justru paling cepat diperbaiki bila langsung ditarget.
- **Rumus matematika & gambar (baru)** — tulis rumus dengan mengapit `$...$` (mis. `$\frac{a}{b}$`, `$x^2$`, `$\sqrt{x}$`, `$\pi$`, `$\leq$`) — langsung tampil rapi di soal, pilihan, & pembahasan, **tanpa internet/instalasi**. Klik gambar soal untuk **memperbesar (zoom)**.
- **Statistik (baru)** — dashboard belajar: **streak hari beruntun**, **review jatuh tempo hari ini**, **akurasi keseluruhan**, jumlah soal dikerjakan, **Jadwal Review** (perkiraan soal jatuh tempo 7 hari ke depan + tombol mulai review), **penguasaan per mata uji** (bar akurasi + waktu rata-rata per soal, terlemah di atas dengan tombol *Latih*), dan **tren skor** per paket dalam grafik. Saat ujian, **waktu per soal** ikut terekam dan muncul di rincian hasil.
- **Evaluasi per sub-topik (baru)** — di bawah tiap mata uji di Statistik muncul **heatmap sub-topik** (mis. *Deret 83% · Peluang 63%*, terlemah di depan, warna hijau/kuning/merah). Klik chip untuk **latih topik itu** langsung. Bila soal punya **tingkat kesulitan**, aplikasi membedakan celah **fondasi** (gagal di soal mudah → tombol *Buka materi* yang langsung menyorot topik terkait) dari **siap naik level** (dasar oke, jatuh di soal sulit → tombol *Latih sulit*). Sub-topik & kesulitan ditandai admin di Input Soal (atau via field `subtopic`/`difficulty` saat import; atau lewat **Input Soal → 🏷️ Tandai massal** yang menandai banyak soal sekaligus dengan saran sub-topik otomatis). Saat **jawab salah** di Latihan/Hasil, muncul tautan **📘 Perkuat topik ini** langsung ke materi sub-topik terkait. Heatmap baru muncul setelah ada cukup data per topik.
- **Dua mode waktu (dipilih per paket):**
  - **Per mata uji (sesi terpisah & terkunci)** — tiap mata uji punya waktu sendiri; begitu pindah sesi tidak bisa kembali ke mata uji sebelumnya (seperti CBT SIMAK UI Pascasarjana).
  - **Satu timer global** — semua soal dalam satu waktu total, bebas berpindah antar mata uji.
- **Pengacakan** — acak urutan soal dan acak urutan pilihan jawaban tiap kali tryout diulang (bisa dimatikan per paket).
- **Mode ujian** — timer mundur, navigasi soal, tandai ragu-ragu, auto-submit saat waktu habis / waktu sesi habis.
  - **Pintasan keyboard:** `1`–`5` atau `A`–`E` untuk memilih jawaban, `←`/`→` pindah soal, `F` tandai ragu-ragu.
  - **Tahan reload:** progres tryout otomatis tersimpan, jadi jika halaman ter-refresh / tab tertutup tak sengaja, tryout dilanjutkan dari posisi terakhir (timer tetap berjalan sesuai waktu nyata).
- **Umpan balik per-distraktor (baru)** — selain pembahasan umum, tiap pilihan jawaban bisa diberi **catatan kenapa salah** (atau kenapa benar). Saat kunci terbuka di Latihan & di review Hasil, catatan muncul tepat di bawah pilihan terkait (garis hijau untuk kunci, merah untuk distraktor) — jadi kamu paham *mengapa* opsi lain keliru, bukan sekadar tahu yang benar. Diisi di form Input Soal (kolom catatan di tiap pilihan) atau lewat field `optExplain` saat import.
- **Input Soal** — buat paket, atur mode waktu & durasi tiap mata uji, tambah/edit/hapus soal, plus **catatan per pilihan** untuk umpan balik kenapa salah. Soal langsung muncul di tryout.
- **Bank Soal** — lihat semua soal beserta kuncinya.
- **Materi** — bukan sekadar ringkasan, tapi bahan belajar lengkap untuk tiap mata uji, terbagi dua bagian:
  - **Pengetahuan Dasar & Cara Belajar** — skill apa yang diuji, fondasi yang wajib dikuasai (mis. untuk Bahasa Inggris: parts of speech, tenses, agreement, articles, prepositions, clauses, conditionals; serta fondasi kosakata: akar kata, prefiks/sufiks, word family, Academic Word List), cara meningkatkan vocabulary/grammar, dan contoh rencana belajar.
  - **Topik Soal & Strategi** — tiap topik dilengkapi konsep, rumus, jebakan umum, dan **contoh soal yang dikerjakan sampai tuntas**.
  - Materi otomatis menyesuaikan jenis soal yang tersedia; tersedia materi bawaan untuk Kemampuan Verbal, Kuantitatif, Penalaran, dan Bahasa Inggris.
- **Hasil & Pembahasan** — skor total, rincian per mata uji, dan review tiap soal.
- **Rekor & Pencapaian** — setiap tryout dicatat: skor tertinggi (record high) per paket muncul di kartu Beranda dan di menu **Pencapaian**, lengkap dengan notifikasi *Rekor Baru!* saat skor terlampaui. Kumpulkan juga **badge achievement** (mis. *Langkah Pertama*, *Tanpa Cela*, *Juara ≥80%*, *Maraton 10 tryout*) yang terbuka otomatis sesuai capaianmu. Rekor bisa dihapus per paket, atau direset seluruhnya, di menu Pencapaian.
- **Export / Import** — backup atau pindahkan data lewat file JSON (di menu Input Soal). Rekor & pencapaian ikut tersimpan dalam file export.

## Bot Telegram (baru)
Versi Telegram untuk belajar di sela kesibukan. **Progresnya menyatu dengan web**: bot membaca & menulis baris progres yang sama, jadi jadwal review, streak, target harian, kalibrasi, dan bookmark selalu sama di kedua tempat.

- **Latihan di chat** — semua mode latihan web: *Review hari ini*, *Review 5 menit* (7 soal prioritas), *Campur cerdas*, *Soal yang salah*, *Soal baru*, *Soal ditandai*, *Yakin tapi salah*, *Soal bandel*, *Latih kelemahanku*, dan *per mata uji*. Jawab dengan tombol atau ketik hurufnya.
- **Mode keyakinan** (💪 Yakin / 🤔 Ragu / 🎲 Tebak) sebelum kunci dibuka, lalu umpan balik lengkap: kenapa pilihanmu keliru, kenapa kunci benar, pembahasan, langkah penyelesaian, jebakan langganan, dan cepat-vs-ceroboh.
- **Statistik**: streak, target harian, akurasi, penguasaan per mata uji, jadwal review 7 hari, dan kalibrasi.
- **Pengingat harian** pada jam pilihanmu, hanya bila ada review jatuh tempo atau target hari ini belum tercapai.
- Rumus `$...$` tampil sebagai teks Unicode (mis. `3/4`, `x²`, `√(x+1)`); gambar soal dikirim sebagai foto; bacaan panjang dipecah otomatis.
- **Tryout berwaktu** (`/tryout`): pilih paket di ruangan aktif, baca aturannya, lalu kerjakan seperti ujian asli — waktu per sesi mata uji (tetap berjalan walau chat ditutup), peringatan sisa 5 & 1 menit, pindah sesi/kumpul otomatis saat waktu habis, tandai ragu, daftar nomor soal, lalu hasil (skor tryout ini, perkiraan skor tes sungguhan, per mata uji, rekor) dan pembahasan berhalaman. `/skor` (atau tombol 🎯 Rapor skor) merangkum semua ruangan. Hasilnya masuk ke riwayat tryout & statistik yang sama dengan web.
- **Tetap di web:** materi, input soal & panel admin.

**Menghubungkan:** di web buka **Akun → Hubungkan Telegram**, lalu tekan tombolnya. Telegram terbuka dan chat langsung tertaut ke akunmu (kode sekali pakai, berlaku 15 menit). Bisa diputus dari web atau lewat `/pengaturan` di bot.

**Perintah bot:** `/menu`, `/review`, `/kilat`, `/latihan`, `/tryout`, `/skor`, `/statistik`, `/ruangan`, `/pengaturan`, `/akhiri`, `/bantuan`.

**Menyalakan bot (server):** buat bot di [@BotFather](https://t.me/BotFather) (`/newbot`), lalu set env `TELEGRAM_BOT_TOKEN`. Bot berjalan di proses server yang sama (long polling, tanpa webhook/domain tambahan) dan butuh `DATABASE_URL`. Opsional: `PUBLIC_URL` (alamat web untuk tombol "Buka web" & gambar relatif), `BOT_TZ` (default `Asia/Jakarta`, menentukan "hari ini" untuk review & streak), dan `BOT_REMIND_HOUR` (jam pengingat awal, default `19`). Jalankan **satu instance saja** per token. Kode bot ada di folder `bot/`.

## Bank soal bawaan (folder `banks/`)
File `banks/*.json` (format impor biasa) **ditanam otomatis ke konten pusat saat server start**: paket yang belum pernah ditanam digabung ke konten (soal diberi id stabil `<idPaket>-q001`, …) lalu dicatat di tabel `content_seeds`. Konten yang sudah ada tidak diubah, restart tidak menggandakan soal, dan paket yang sengaja dihapus admin **tidak** muncul lagi. Soal yang gagal validator dilewati (tercatat di log). Matikan dengan env `SEED_BANKS=false`.

Isi saat ini: **TPA Bappenas** Paket Latihan 1–2 (masing-masing 45 soal: Verbal, Kuantitatif, Penalaran) dan **Simulasi OTO 1** (`tpa-simulasi-oto.json`, 250 soal / 180 menit berformat TPA OTO: Verbal 90 soal / 40 menit — sinonim, antonim, analogi, pengelompokan kata @20, 2 wacana × 5; Numerik 100 soal / 90 menit — deret 20, bilangan berpola 20, logika angka 20, soal cerita 40; Penalaran 60 soal / 50 menit — logis 20, analitis 4 set × 5, gambar 20 dengan berkas `public/img/tpa/oto1/*.png`), serta **TOEFL Bappenas** Paket Latihan 1–2 (masing-masing 30 soal: Structure & Written Expression + satu bacaan Reading) serta Paket Latihan 3–4 (masing-masing 60 soal berformat mini-ITP: 15 Structure + 25 Written Expression dalam 25 menit, lalu 2 bacaan × 10 soal) dan **Simulasi ITP 1** (140 soal, format lengkap ITP Level 1: Listening 50 soal / 35 menit, Structure & Written Expression 40 soal / 25 menit, Reading 5 bacaan × 10 soal / 55 menit — skor total 310–677). Ruangan **SBMPTN (UTBK-SNBT)** berisi **UTBK-SNBT — Simulasi 1** (`utbk-snbt-1.json`, 160 soal / 195 menit, komposisi SNBT 2024: Penalaran Umum 30/30 — induktif, deduktif, kuantitatif @10; Pengetahuan dan Pemahaman Umum 20/15; Pemahaman Bacaan dan Menulis 20/25; Pengetahuan Kuantitatif 20/20; Literasi Bahasa Indonesia 30/42,5; Literasi Bahasa Inggris 20/20; Penalaran Matematika 20/42,5), dinilai tanpa nilai minus (benar 1, salah/kosong 0) dan dilaporkan dalam persen karena konversi IRT resmi tidak bisa ditiru dari jumlah benar. Menit sesi boleh pecahan setengah (tampil "42,5"). Semua soal Structure & Written Expression berlabel skill (mis. "Written Expression · Kausatif") agar statistik menunjukkan kelemahan per skill. Listening baru ada di Simulasi ITP 1. Semua soal orisinal; buku persiapan TOEFL/TPA hanya dipakai sebagai acuan format, tipe, dan tingkat kesulitan — jangan menyalin soal/audio/gambar berhak cipta ke bank. Kunci soal numerik dihitung generator (assert), kunci penalaran analitis diverifikasi solver yang mendaftar semua susunan (pembahasannya mencantumkan susunan tersebut), dan gambar penalaran dibuat dari parameter (pengecoh = satu parameter diubah). Untuk menambah paket, taruh file JSON baru (dengan `id` paket baru) di folder ini.

> Simpan konten pusat memakai cek versi: web mengirim `baseUpdatedAt` (versi konten yang terakhir ia tarik) dan server menolak (409) bila konten pusat sudah lebih baru — mis. bank baru ditanam saat deploy atau admin lain menyimpan. Tab yang ditolak otomatis memuat konten terbaru. Web juga hanya mengunggah konten bila isinya berubah (bukan setiap kali progres latihan tersimpan).
>
> **Audio Listening** (`public/audio/toefl/itp1/*.mp3`, ±14 menit, 5 MB) dibuat dengan [Piper TTS](https://github.com/OHF-Voice/piper1-gpl) memakai suara yang dataset-nya boleh dipakai komersial: `ljspeech` (public domain), `kristin`, `norman`, `john`, `bryce` (public domain, LibriVox). Jangan pakai suara Piper berlisensi non-komersial (mis. `lessac`, `hfc_*`, `ryan`, `libritts_r`). Tiap berkas dicek ulang dengan Whisper agar ucapannya cocok dengan naskah. Service worker menyimpan audio cache-first — **ganti nama berkas** bila isi audio diubah. Paket bisa memakai `sectionOrder` untuk menetapkan urutan sesi (mis. Listening lebih dulu walau soalnya ditambahkan di akhir berkas agar id soal lama tidak bergeser).
>
> `bankRev` per paket di `banks/*.json`: bila dinaikkan, paket bank yang sudah ada di konten pusat diganti versi file sekali saat start (id soal tetap, jadi statistik user aman; edit admin pada paket itu ikut tertimpa). Pakai untuk memperbaiki/melabel ulang soal bank.
>
> `SEED_REV` di `banks/seed.js`: paket yang tercatat dengan revisi lebih rendah dan tidak ada di konten pusat ditanam ulang sekali. Naikkan hanya untuk memulihkan paket yang hilang tanpa sengaja (paket yang dihapus admin juga ikut kembali). Rev 2 memulihkan paket yang tertimpa tab admin lama sebelum ada cek versi.

## Mata uji standar SIMAK UI Pascasarjana
Form input menyarankan tiga mata uji: **Kemampuan Verbal**, **Kemampuan Kuantitatif**, dan **Bahasa Inggris** (bisa ditambah/diganti sesuai kebutuhan).

## Format file import soal (JSON)
File import berupa **JSON** berisi satu objek dengan dua array: `packages` dan `questions`. Lihat **`contoh-import-soal.json`** sebagai template siap pakai.

> Import akan **mengganti seluruh** data yang ada saat ini (selalu Export dulu untuk backup). Setelah parsing, aplikasi otomatis mengisi `id` yang kosong dan menautkan soal ke paket pertama bila `packageId` tidak diisi.

### Struktur paket (`packages`)
| Field | Wajib | Keterangan |
|-------|-------|------------|
| `id` | tidak | Pengenal paket. Boleh dikosongkan (dibuat otomatis), tapi jika ingin menautkan soal secara manual, isi dan samakan dengan `packageId` soal. |
| `name` | ya | Nama paket. |
| `mode` | tidak | `"sections"` (timer per mata uji, terkunci) atau `"global"` (satu timer). Default `"sections"`. |
| `durationMin` | tidak | Durasi total (menit) — dipakai saat `mode` = `"global"`. Default 90. |
| `sectionMinutes` | tidak | Objek durasi tiap mata uji, mis. `{"Kemampuan Verbal": 25}` — dipakai saat `mode` = `"sections"`. Mata uji tanpa entri = 30 menit. |
| `shuffleQuestions` | tidak | `true`/`false`, acak urutan soal. Default `true`. |
| `shuffleOptions` | tidak | `true`/`false`, acak urutan pilihan. Default `true`. |

### Struktur soal (`questions`)
| Field | Wajib | Keterangan |
|-------|-------|------------|
| `packageId` | tidak | Harus sama dengan `id` paket pemiliknya. Jika kosong/tak cocok, soal masuk ke paket pertama. |
| `subject` | disarankan | Nama mata uji (mis. `"Kemampuan Verbal"`). Menentukan pengelompokan sesi & rincian skor. |
| `subtopic` | tidak | Sub-topik di dalam mata uji (mis. `"Analogi (Padanan Hubungan)"`). Untuk evaluasi & latihan per topik. Cocokkan dengan judul topik di **Materi** agar tertaut otomatis. Kosong = belum ditandai. |
| `difficulty` | tidak | Tingkat kesulitan: `1` Mudah, `2` Sedang, `3` Sulit. Untuk prediksi skor & latihan zona tantangan. Kosong/`null` = belum ditandai. |
| `text` | ya | Teks pertanyaan. Gunakan `\n` untuk baris baru. |
| `options` | ya | Array 2–5 pilihan, urutan = A, B, C, D, E. |
| `answer` | ya | Kunci jawaban. Boleh huruf `"A"`–`"E"` **atau** angka indeks `0`–`4` (0 = A). |
| `image` | tidak | URL gambar soal (opsional). |
| `pembahasan` | tidak | Penjelasan jawaban (opsional). |
| `optExplain` | tidak | Array sejajar dengan `options` — catatan kenapa tiap pilihan salah/benar (umpan balik per-distraktor). Indeks kosong (`""`) = tanpa catatan. |
| `steps` | tidak | Array string — pembahasan **langkah demi langkah**. Tampil sebagai daftar bernomor yang bisa dilipat di Latihan, Hasil, & Bank Soal; mendukung rumus `$...$`. |

### Contoh minimal
```json
{
  "packages": [{ "name": "Paket PPDS", "mode": "sections" }],
  "questions": [
    {
      "subject": "Kemampuan Verbal",
      "text": "Sinonim RELEVAN adalah ...",
      "options": ["Bertautan", "Acuh", "Ragu", "Sepadan", "Berbeda"],
      "answer": "A",
      "pembahasan": "Relevan = berkaitan/bertautan.",
      "optExplain": ["Tepat — relevan = bertautan.", "Acuh = tak peduli, beda makna.", "Ragu tidak terkait makna 'relevan'.", "Sepadan = setara, bukan sinonim utama.", "Berbeda justru lawan arah."]
    }
  ]
}
```

## Menulis rumus matematika
Apit rumus dengan tanda `$...$` di field **text**, **options**, atau **pembahasan**. Didukung tanpa internet:
- Pecahan `\frac{a}{b}`, akar `\sqrt{x}` & `\sqrt[n]{x}`
- Pangkat `x^2` / `x^{n+1}`, indeks `a_1` / `a_{ij}`
- Simbol umum: `\times \div \cdot \pm \leq \geq \neq \approx \pi \theta \alpha \infty \sum \rightarrow \in \cup \cap \deg` dll.

Contoh: `Hasil $\frac{3}{4} + \frac{1}{6}$ adalah ...` dengan pilihan `"$\frac{11}{12}$"`. Di file JSON, ingat tulis backslash ganda (`\\frac`).

## Penilaian (mengikuti pola SIMAK UI)
- Benar: **+4**
- Salah: **−1**
- Kosong: **0**

## Rapor skor & perkiraan skor tes sungguhan
Setelah tryout, web (kartu **Perkiraan Skor Tes Sungguhan**, juga di Statistik) dan bot (`/skor`) menampilkan:
- **Skor tryout ini** pada skala ruangan (TPA Bappenas 200–800: tiap subtes 20–80, total = (V + K + P) ÷ 3 × 10; TOEFL Bappenas 310–677; ruangan lain dalam persen).
- **Perkiraan tes sungguhan** + rentang + tingkat keyakinan, dihitung oleh `TSRules.scoreEstimate` (`public/rules.js`) — satu
  logika untuk web & bot:
  - akurasi **per bagian** dari ≤ 6 tryout terakhir (bobot 1,5ⁱ, terbaru paling berat), ditambah latihan (bobot ½) bila
    data tryout bagian itu < 20 soal;
  - TOEFL: tiap bagian dipetakan ke skala bagiannya (31–68/31–68/31–67), total = Σ × 10/3. Bagian yang belum pernah
    diukur (mis. Listening bila baru mengerjakan Paket 1–4) diisi rata-rata bagian lain dan **ditandai**;
  - TPA: sama seperti TOEFL — tiap subtes dipetakan ke 20–80 lalu total = Σ × 10/3 (bobot subtes setara, sesuai cara penilaian TPA OTO);
  - rentang = interval Wilson 80% ± 3 poin persen (selisih tingkat kesulitan tryout vs tes asli);
  - selisih ke target ruangan dan bagian terlemah (hanya bila ≥ 5 poin persen di bawah bagian lain).
- **Rapor semua ruangan**: tryout terakhir, tren, perkiraan, dan target tiap ruangan yang punya data.

Semuanya estimasi internal — tabel konversi resmi tidak dipublikasikan.

## Penyimpanan data
Semua paket & soal disimpan di **localStorage** browser, jadi tetap ada saat dibuka lagi dan tryout bisa diulang berkali-kali.

> Catatan: localStorage terikat pada browser & profil di komputer ini. Untuk pindah perangkat, gunakan tombol **Export** lalu **Import** di komputer tujuan.

# Prompt: Paket Soal — TOEFL Bappenas (format ITP)

Tempel blok di antara `=== MULAI PROMPT ===` dan `=== AKHIR PROMPT ===`. Output = JSON murni
siap **Input Soal → ⬆ Import**. Program/ruangan: **TOEFL Bappenas**.

> Format: Listening 50 soal/35 menit, Structure & Written Expression 40 soal/25 menit,
> Reading 50 soal/55 menit, **4 pilihan (A–D)**, skala 310–677.
> Listening butuh audio. Prompt ini hanya membuat **Structure & Written Expression** dan **Reading**.

=== MULAI PROMPT ===

You are an expert **TOEFL ITP** item writer. Produce **one batch** of items as **valid JSON**
following the schema below. Items must be authentic to the real TOEFL ITP: same item types,
academic register, and difficulty.

## PARAMETERS (edit)
- Package name: "Tryout TOEFL Bappenas — {EDIT}"
- Section this run (ONE per run): {EDIT: "Structure & Written Expression" | "Reading Comprehension"}
- Number of items this run: {EDIT, e.g. 20}
- Difficulty mix: ~30% easy (1), ~50% medium (2), ~20% hard (3).

## SCHEMA
```json
{
  "packages": [{
    "id": "toefl-bappenas-01",
    "name": "<package name>",
    "program": "TOEFL Bappenas",
    "mode": "sections",
    "durationMin": 80,
    "sectionMinutes": { "Structure & Written Expression": 25, "Reading Comprehension": 55 },
    "shuffleQuestions": false,
    "shuffleOptions": true,
    "passages": [ /* Reading only: { "id": "p1", "title": "...", "lang": "en", "text": "line 1\nline 2\n..." } */ ]
  }],
  "questions": [ /* item objects */ ]
}
```

### Item fields
- `packageId`: always `"toefl-bappenas-01"`.
- `subject`: exactly `"Structure & Written Expression"` or `"Reading Comprehension"`.
- `subtopic`, `difficulty` (1/2/3), `pembahasan` (1–3 sentences, Indonesian), `optExplain` (4 strings).
- `options`: **exactly 4** strings. `answer`: `"A"`–`"D"`.
- Do NOT include `id` or `image`.

### Item formats
- **Structure (15 per 40):** sentence with a blank `___`; 4 options complete it.
- **Written Expression (25 per 40):** mark the four candidate parts with
  `{{A|...}}`, `{{B|...}}`, `{{C|...}}`, `{{D|...}}` in `text` (the app underlines them).
  `options` = the four underlined texts in A–D order, and set `"noShuffle": true`.
  Example text: `"The number of applicants {{A|have}} {{B|increased}} {{C|significantly}} {{D|over}} the past decade.\n\nIdentify the underlined part that must be changed."`
- **Reading:** put each passage ONCE in `packages[0].passages`. Write it with **hard line
  breaks (`\n`) every 60–80 characters**. The app numbers lines in that order, so
  "in line 8" questions stay correct. Each question sets `"passageId": "<id>"` and its
  `text` contains only the question. Cover main idea, detail, inference, vocabulary in
  context, reference, NOT/EXCEPT. Aim for 8–10 questions per passage.

### Quality rules (mandatory)
1. Exactly one defensible key. No two equivalent options.
2. **Never write the key letter in `pembahasan`** ("Jawaban: B"). Options are shuffled and the app shows the key itself.
3. Line references must match the passage's `\n` line breaks.
4. Output **ONLY JSON**: no code fences, no prose, no trailing commas.

=== AKHIR PROMPT ===

# Ibiye & Dasoye — Two-Fold Wedding Programme

A print-ready programme for **Miss Ibiye Philip Benebo** and **Chief Dasoye David Opuda**
— Saturday, 19th December 2026, 9:00 AM, Christ Embassy CC3, Rumuokwuta, Port Harcourt.

Colours taken from their invitation: **gold · purple · green · white**, set on ivory card stock
with gold foil rules, art-deco corner ornaments and an interlocking-rings crest.

---

## What is in this folder

| File | What it is |
| --- | --- |
| `index.html` | **The programme.** Open it in a browser to view, edit and print. |
| `Ibiye-Dasoye-Programme.pdf` | Print-ready PDF, 2 pages, A4 landscape (297 × 210 mm). |
| `hymns-insert.html` | *Optional* hymn insert — extra room for long hymns. |
| `Ibiye-Dasoye-Hymns-Insert.pdf` | Print-ready PDF of the insert, 2 pages, A4 landscape. |
| `assets/` | The four couple photographs, optimised for print. |
| `fonts/` | Cinzel, Cormorant Garamond and Great Vibes (so the file works offline). |
| `preview/` | JPG previews of every side — handy for sending on WhatsApp. |

### The card, panel by panel

A single A4 sheet, folded once down the middle, gives four A5 panels:

```
Sheet 1 (outside)          Sheet 2 (inside)
┌───────────┬───────────┐  ┌───────────┬───────────┐
│  BACK     │  FRONT    │  │  ORDER OF │           │
│  COVER    │  COVER    │  │  SERVICE  │  HYMNS    │
│ appreciate│ names,    │  │ 21 items, │ Hymn I    │
│ -ion,     │ date,     │  │ officiating│ Hymn II  │
│ photos,   │ venue,    │  │ ministers,│ Hymn III  │
│ colours   │ families  │  │ verse     │ (ruled)   │
└───────────┴───────────┘  └───────────┴───────────┘
```

---

## Printing

1. Open the PDF (or `index.html` → **Print / Save PDF**).
2. Paper: **A4**, quality **Best**, **scale 100 %** — turn *off* “fit to page”.
3. **Double-sided**, **flip on short edge** (this keeps the front cover on the outside).
4. Card stock: **250–300 gsm** matte or lightly textured ivory. If your printer cannot
   take card, print on 120 gsm and mount.
5. Score and fold once down the middle; the two panels are exactly half the sheet,
   so the fold line is the paper's centre — no measuring needed.
6. *Optional:* print the hymn insert the same way and tuck it inside the fold.

Page 1 is the outside (back cover on the left, front cover on the right);
page 2 is the inside spread. That is the standard duplex order for a single-fold card.

---

## Editing

**In the browser (easiest).** Open `index.html`, click **Edit text**, then click any
line — names, dates, venue, the order of service, appreciation, hymn titles — and type.
Print or “Save as PDF” when done. Nothing you type is written back to the file,
so reload the page to start again.

**In the file.** Open `index.html` in any text editor. Everything readable sits in the
HTML body; look for `class="editable"`.

### What still needs your input

| Where | What to fill in |
| --- | --- |
| Order of Service → *Officiating Ministers* | Three dotted rules are left for the names. Type over them, or delete the block if it is not wanted. |
| Hymns → *title of hymn* | The dotted line under each “HYMN I / II / III”. |
| Hymns → ruled areas | Type or paste the lyrics (the ruled lines stay behind the text), or leave them for guests to write on. If the hymns are long, use the insert. |

### Swapping a photograph

Replace the file in `assets/` keeping the same name, or point the `src` at a new file.
Portrait photographs work best, at least 1000 px on the short side.

---

## Design notes

- **Type** — Cinzel for names and headings (inscriptional Roman capitals),
  Cormorant Garamond for text and italics, Great Vibes for the script lines.
- **Gold** — a real metallic gradient (`#8a6a20 → #f6ecd2 → #c19a32`), used for the
  frame rules, the crest and the couple’s names on the cover.
- **Ornaments** — the art-deco corner brackets are drawn as vector paths, so they stay
  razor sharp at any printer resolution.
- **Paper** — the inside panels carry a faint grain and a warm ivory wash so the card
  does not look like plain office paper.
- **Hymn space** — each hymn gets eight ruled lines on the card; the optional insert
  gives each hymn a full panel (25 lines).

---

## If you need a different fold

This file builds one fold (A4 → A5, four panels). A **tri-fold** (folded twice, six
narrow panels) needs a different panel grid — say the word and it can be re-cut from
the same styling.

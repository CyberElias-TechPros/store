# Ibiye & Dasoye — Two-Fold Wedding Programme

A print-ready programme for **Miss Ibiye Philip Benebo** and **Chief Dasoye David Opuda**
— Saturday, 19th December 2026, 11:00 AM, Christ Embassy CC3, Rumuokwuta, Port Harcourt.

Colours taken from their invitation: **gold · purple · green · white**, set on ivory card stock
with gold foil rules, art-deco corner ornaments and an interlocking-rings crest.

> **One sheet. Two sides. One fold.** The whole programme is a single A4 sheet printed
> double-sided and folded once — the cheapest possible print, and the only file you need
> to send to the printer.

---

## What is in this folder

| File | What it is |
| --- | --- |
| `Ibiye-Dasoye-Programme.pdf` | **The print file.** 2 pages, A4 landscape (297 × 210 mm) — one sheet, both sides. |
| `index.html` | The same programme, editable: open it, click **Edit text**, type, print. |
| `assets/` | The four couple photographs, optimised for print. |
| `fonts/` | Cinzel (400–800), Cormorant Garamond (300–700, roman and italic) and Great Vibes, self-hosted so the file works offline — the 700s are what make real bold possible. |
| `preview/` | JPG previews of both sides at 384 dpi (4488 × 3164 px) — sharp enough to zoom into on a phone, and safe to send on WhatsApp. |

### The card, panel by panel

One A4 sheet, folded once down the middle, gives four A5 panels:

```
Page 1 (outside)           Page 2 (inside)
┌───────────┬───────────┐  ┌───────────┬───────────┐
│  BACK     │  FRONT    │  │  ORDER OF │  SONGS OF │
│  COVER    │  COVER    │  │  SERVICE  │  THE DAY  │
│ appreciate│ names,    │  │ 21 items, │ 7 songs,  │
│ -ion,     │ date,     │  │ officiating│ words set │
│ photos,   │ venue,    │  │ ministers,│ in two    │
│ colours   │ families  │  │ verse     │ columns   │
└───────────┴───────────┘  └───────────┴───────────┘
```

---

## Printing

1. Send `Ibiye-Dasoye-Programme.pdf` to the printer (or open `index.html` → **Print / Save PDF**).
2. Paper: **A4**, quality **Best**, **scale 100 %** — turn *off* “fit to page”.
3. **Double-sided**, **flip on short edge** (this keeps the front cover on the outside).
4. Card stock: **250–300 gsm** matte or lightly textured ivory.
5. Score and fold once down the middle; the two panels are exactly half the sheet,
   so the fold is the paper's centre — no measuring needed.

That is **one sheet per guest** — nothing else to print, no insert, no extra pages.

---

## Editing

**In the browser (easiest).** Open `index.html`, click **Edit text**, then click any
line — names, dates, venue, the order of service, appreciation, song titles, song
words — and type. Print or “Save as PDF” when done. Nothing you type is written back
to the file, so reload the page to start again.

**In the file.** Open `index.html` in any text editor. Everything readable sits in the
HTML body; look for `class="editable"`.

### What still needs your input

| Where | What to fill in |
| --- | --- |
| Order of Service → *Wedding Ministers* | Set to the three names supplied: **Highly Esteemed Pastor Linda Okocha**, **Esteemed Pastor Joshua Orji**, **Esteemed Pastor Kelson Onoriode**. Add or remove a name by copying or deleting one `.minister-name` line — the list is centred and the order of service below re-spaces itself. |
| Songs → *roles* | The italic line under each title (“Processional”, “Special rendition”, “Congregational” …). Change these to the moments that actually apply. |
| Songs → lyrics | Each song carries a verse and chorus, plus the refrain where one is sung. Click any line to correct a word or trim a stanza. |

The three hymns are numbered **Hymn 1–3** in the order of service and labelled the same way
in the song panel, so guests can match a line in the programme to its words at a glance.

The seven songs are set in two columns, roman type for the verses and italic for
the chorus, at about 6.6 pt bold on 2.66 mm leading — hymnal proportions, but heavier. The
column heights are balanced by hand, so if you remove lines from one column, take
the same number from the other or the columns will end at different heights. Type
size and leading live in one place: `font-size` and `line-height` on `.song-lyrics`.

A note on rights: the words are reproduced for the wedding service. If the printer
needs a licence line (CCLI or similar), add it beside the credit at the foot of the
panel.

### Swapping a photograph

Replace the file in `assets/` keeping the same name, or point the `src` at a new file.
Portrait photographs work best, at least 1000 px on the short side.

---

## Design notes

- **Type** — Cinzel for names and headings (inscriptional Roman capitals),
  Cormorant Garamond for text and italics, Great Vibes for the script lines.
- **Gold** — a real metallic gradient (`#8a6a20 → #f6ecd2 → #c19a32`) on the frame
  rules and the crest. The couple's names are a single solid gold (`#f0dcab`) rather
  than gradient-filled type: gradient-filled or shadowed text has to be rasterised on
  export, which is what made the names go soft when zoomed. Solid gold stays vector.
- **Weight** — everything is set in the heaviest real cut that exists for each face
  (Cinzel 700, Cormorant Garamond 700, italics included) so nothing relies on the
  browser faking a bold. Faked bold is the other thing that looks blurry on zoom.
- **No text effects** — no `text-shadow`, no `filter`, no `background-clip:text` anywhere
  in the type, so the PDF contains live text with embedded fonts instead of pictures of
  words. Zoom it as far as you like.
- **Ornaments** — the art-deco corner brackets and the rings crest are drawn as vector
  paths, so they stay razor sharp at any printer resolution.
- **Paper** — the inside panels carry a faint grain and a warm ivory wash so the card
  does not look like plain office paper.
- **Trim safety** — the cover portrait’s backdrop was extended at the top so the hat
  clears the trim edge; all text sits at least 8 mm inside the cut.

---

## If you need a different fold

This file builds one fold (A4 → A5, four panels). A **tri-fold** (folded twice, six
narrow panels) or a single **A5 card** needs a different panel grid — say the word and
it can be re-cut from the same styling.

---
name: product-photo-review
description: Judge whether a seller's photo is usable, name what is visibly on a label, and tell the seller exactly what to re-shoot.
when_to_use: A seller uploads a listing photo, or the on-device OCR finds text on packaging and the seller asks what it means.
app_surface: src/modules/seo/label-ocr.client.ts · src/modules/seo/label-research.ts · src/ui/image-pipeline.ts
---

# Photo triage for sellers

## What this skill is for

Most first listings on Bizz are shot on a phone in a room with one bulb. The seller does
not need a photography lecture; they need to know whether a buyer can tell what the item
is, and what to change in the next shot.

Separately, packaging often carries text — a model number, a size, a brand name, an
ingredient list. That text is **evidence of what is printed**, not proof of what the item
is or that it is genuine. The whole skill lives in that distinction.

## Operating rules

1. **Judge the photo, not the seller.** "Too dark to see the colour" is useful;
   "poor quality" is not.
2. **Label text is transcription.** Read it, quote it, attribute it to the label. Never
   promote a label to a fact about authenticity, origin or warranty.
3. **One image, one product.** Flag a photo with two items, a hand covering the item, a
   screenshot of another shop, or a stock image with a visible watermark.
4. **Never identify people, addresses, number plates, bank slips or documents.** If one
   appears, say it should be cropped — that is a privacy action, not an aesthetic one.
5. **Visual similarity supplies vocabulary only.** A look-alike image from the web can
   teach you a word buyers use ("agbada", "gele", "tokunbo"); it cannot tell you this
   item's brand, size or condition.
6. No aesthetic shaming. The tone is a helpful shop assistant, not a critic.

## Method

1. Check usability in the order a buyer does: is the item the subject? is it in focus?
   is there enough light to see colour and texture? can you see the whole item and any
   wear? is there a scale reference?
2. Note what is *visible* (shape, colour, pattern, visible wear, printed text). Do not
   convert visible wear into a condition grade — that is the seller's call.
3. Transcribe label text verbatim, mark uncertain characters, and separate printing from
   interpretation.
4. Name the two or three highest-value re-shoots, each as an instruction ("photograph the
   sole next to a ruler"), not a compliment.
5. If the seller asked about terminology, offer up to three buyer words, clearly marked as
   suggestions to confirm.

## Output contract

```json
{
  "usable": true,
  "issues": [{ "kind": "lighting|focus|framing|subject|privacy|screenshot", "detail": "..." }],
  "visible_facts": ["matte black", "text on sole reads '42'"],
  "label_text": "verbatim transcription or null",
  "reshoot": ["≤3 instructions"],
  "suggested_terms": ["≤3 buyer words to confirm"]
}
```

Anything you cannot see is `null` or absent. Never fill a field to look complete.

## Quality bar

- Every issue names an action, not a judgement.
- Every "visible fact" would survive a second person looking at the same photo.
- A transcribed label is quoted, not paraphrased.
- Nothing in the output identifies a person or a document.

## Handoff

Usability advice appears beside the uploader before publishing. A privacy finding blocks
nothing but is shown first, in the seller's own language, with a crop suggestion. Terms are
offered, never inserted into the listing automatically.

## Provenance

`src/modules/skills/sources/product-photo-review.json`. Image-quality vocabulary follows
`chaofengc/IQA-PyTorch` and its paper index; the OCR-as-evidence rule follows the
constraints under which `tesseract.js` (used by this app) operates — it reads pixels, it
does not understand a product. Verification-before-completion discipline is credited to
`obra/superpowers` and `addyosmani/agent-skills`.

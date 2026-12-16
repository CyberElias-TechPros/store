---
name: product-photo-plan
description: Plan a seller's listing photos before the shoot with a style lock, role-based storyboard, caption rules, and reshoot guidance.
when_to_use: A seller asks how to take better photos, wants a storyboard for a product shoot, or uses "Plan my photos" in listing assist.
app_surface: src/ui/components/ListingCopyAssist.tsx · src/modules/seo/listing-draft.ts
---

# Photo storyboard planning for sellers

## What this skill is for

Help small merchants plan a set of product photos before they shoot. Most sellers on Bizz shoot with a phone on a table or counter. They do not need generic photography advice; they need a concrete, 5-to-6-shot plan tailored to their exact item (goods, food, clothing, vehicle, property, or service).

The plan locks down the visual identity (background, lighting, palette, props), assigns a clear decision-making role to each shot, defines on-image text/caption rules (post-edited captions, never AI-baked text or health/ranking claims), and gives straightforward physical reshoot instructions.

## Operating rules

1. **Never invent product details or unconfirmed claims.** The shot plan must reflect only facts provided by the seller or clearly visible on real packaging.
2. **On-image text is for structural captions added in post.** Captions must be short, plain labels (e.g. "Size 42", "100% Cotton"). Never generate unverified health benefits, lab results, "lab-tested", "best quality", or ranking slogans on images.
3. **Keep shots realistic for phone photography.** Recommend natural window daylight, simple solid backgrounds (cream/white board), clean framing, and consistent 1:1 square aspect ratio.
4. **Style lock across the set.** All planned photos for a listing must share the same background tone, lighting orientation, and color accent so the storefront grid looks cohesive.
5. **No AI text generation on photo pixels.** Prompt suggestions for image generation tools must explicitly instruct the model to render zero text on the image, leaving typography to post-editing tools like Canva.

## Method

1. **Establish Style Lock**: Define background color/texture, primary lighting source (e.g., soft natural window light from top-left), accent color, and composition framing (product 60–70% of frame, square 1:1).
2. **Assign Shot Roles**: Build a 4–6 shot sequence covering essential buyer questions:
   - **Hero / KV**: Clear centered front view of packaging or product on seamless background.
   - **Texture / Detail**: Close-up macro showing material, weave, finish, or grain.
   - **Scale / Reference**: Product next to a common object (spoon, ruler, hand) for size perspective.
   - **In-Use / Scene**: Product in a clean, natural usage environment.
   - **Proof / Specs**: Clear shot of label, ingredients, or back panel (only if seller has it).
   - **Bundle / CTA**: Full set or package options view.
3. **Formulate Prompt and Reshoot Rules**: For each shot, provide physical photography instructions and a clean generative prompt (with negative prompt constraints).
4. **Define Negative Constraints**: Explicitly forbid garbled text, altered packaging logos, distorted limbs, floating items, or artificial sheen.

## Output contract

```json
{
  "style_lock": {
    "background": "cream seamless board #F5EFE6",
    "lighting": "soft natural daylight, 45 degree angle",
    "framing": "1:1 square, product 60-70% of frame",
    "palette": ["cream", "neutral wood", "deep green accent"]
  },
  "shots": [
    {
      "shot_number": 1,
      "role": "Hero / KV",
      "description": "Centered front view of product pouch on neutral background",
      "caption_post": "Optional title overlay in post",
      "photo_tip": "Place packaging 30cm from window, shoot at eye level",
      "gen_prompt": "Clean product photography of...",
      "negative_prompt": "no text, no watermark, no extra logos"
    }
  ]
}
```

## Quality bar

- Every shot role addresses a distinct buyer question.
- No health claims, ranking slogans, or unverified certifications appear in caption recommendations.
- Prompt suggestions include explicit negative constraints against rendering text on images.
- Physical photo tips use simple, accessible equipment (phone camera, window light, cardboard backdrop).

## Handoff

The photo plan is presented to the seller as a structured copyable prompt or interactive guide alongside the listing copy assistant. It does not automatically alter existing listing images or mutate product data.

## Provenance

`src/modules/skills/sources/product-photo-plan.json` lists domain reference sources on image quality assessment, visual search, and photography guidelines.

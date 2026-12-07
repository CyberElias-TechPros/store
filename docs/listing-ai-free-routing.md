# Bizz listing AI: free-first routing

Both clients call Bizz's existing authenticated `POST /api/v1/products/:id/seo-draft`.
Provider endpoints and credentials belong on the server only. No attached key
export, test key, or gateway credential should be committed or sent to a client.

## Which route to use

| Provider | Role for Bizz |
| --- | --- |
| [Kilo Gateway](https://kilo.ai/docs/gateway/authentication) | Trial candidate for short text drafts using a currently listed `:free` model. Anonymous quota is shared by IP; Bizz deployment egress can share that quota. Some routes log or reuse inputs; use only already-public listings in anonymous mode and test synthetic data first. |
| OVH AI Endpoints | Optional text research fallback only after a current anonymous route passes a synthetic smoke test and provider terms allow it. Do not route through the failing authenticated entry. |
| HAL-X / AI SENSE | Decision-only integrations; they do not write the listing. A fixed task-based route avoids an extra model call. |
| Parallel / KeenAble | `/v1/search` providers in FreeLLMAPI, not chat or reverse-image providers. Separate from drafting. No search call on every draft. |
| AI Horde | Volunteer queue; not a good interactive or private-listing route. Keep out of Bizz's default chain. |
| Keyed providers | Keep approved credentials in the gateway. Choose proven compact text or vision models with a genuinely capped free plan and acceptable retention and production terms. Disable any metered or trial route that can incur charges. |

FreeLLMAPI's [maintainer README](https://github.com/tashfeenahmed/freellmapi/blob/8ae40a6/README.md) describes the proxy as intended for experimentation, not production; its own status lights are not service guarantees. Review upstream provider terms, data handling and rate limits before forwarding seller data. Gateway hosting is separate from model charges.

## Pilot wiring

- **Authenticated gateway pilot:** configure `LISTING_AI_ENDPOINT` as the gateway's
  reachable HTTPS `/v1/chat/completions` URL and `LISTING_AI_KEY` as the
  gateway-issued unified key. The upstream-provider JSON export is not either of
  those. Import allowable upstream keys through the authorized gateway's Keys UI,
  not Bizz and not the Android app. Configure an explicit free text model/profile
  with `LISTING_AI_TEXT_MODEL` and, only where approved, a free vision profile with
  `LISTING_AI_VISION_MODEL`; `LISTING_AI_MODEL` remains the compatible default.
  Use an explicit, constrained profile, not global `auto` or an unrestricted chain.
- **Optional direct anonymous Kilo pilot:** set `LISTING_AI_KEYLESS_KILO=true`,
  `LISTING_AI_ENDPOINT=https://ai-gateway.kilo.ai/api/v1/chat/completions`, and
  `LISTING_AI_TEXT_MODEL` to a currently available `:free` model. Leave
  `LISTING_AI_KEY` unset. Bizz refuses private listings and photo mode on that path.
  This is opt-in, not the default production configuration.
- Compare supported candidates with synthetic Bizz fixtures. Score valid JSON,
  unsupported factual claims, median latency and availability, then prefer the
  smallest reliable model. Rate limits or outages return to the copyable prompt;
  the listing remains editable. Bizz does not silently add a paid fallback.
- The shared UI starts text-only. The authenticated route makes one completion request
  capped at 420 tokens, limits text evidence, and attaches at most one product
  photo only by request. The existing five attempts per seller per UTC day stay
  in place. The authenticated gateway can enforce its own rate and spend limits.

## Google Lens

The app and web open the [official consumer Lens experience](https://lens.google/)
without attaching an image. The seller chooses what to share and can enter usable
terms back in the listing. Bizz cannot retrieve those consumer results as an API
response. Automatic SerpApi lookup is a separate integration and stays disabled
unless `LISTING_VISUAL_SEARCH_KEY` is configured and the seller opts in. Leave it
unset for a no-budget rollout. Do not treat the consumer tool as a free bulk API.

## Running the synthetic pilot

`node scripts/smoke-free-listing-ai.mjs` discovers at most two explicitly zero-price
Kilo `:free` text models, probes the listed-free OVH Olala chat model, and
compares an anonymous GPT-OSS baseline (not eligible for the deployed chain). It uses only invented
fixtures and reports schema/basic factual checks and latency, not generated copy
or credentials. The non-gating GitHub Actions job runs on relevant PR changes.
A passing probe is evidence of current reachability, not a data-handling review.

After a successful probe and before enabling it for real sellers, an operator
can set `LISTING_AI_KEYLESS_OVH_MODEL=Olala-v1.0-mini-7A1B`; other OVH models
are not accepted by the fallback. With anonymous
Kilo enabled this permits a single anonymous OVH fallback on quota, outage,
missing model, timeout, or malformed draft. It does not retry auth failures and
is not used for photos, private drafts, or authenticated routes. Published text
is taken directly from the storefront projection. Both anonymous requests cap
generation at 768 tokens including reasoning and are limited to nine seconds
each when the fallback is enabled. If neither
provider can draft, return to the copyable prompt. No key is needed for this
pilot and no metered fallback is configured.

### Latest live decision: keep both routes disabled for sellers

The [PR smoke run](https://github.com/CyberElias-TechPros/store/actions/runs/47836114176/job/146687363106)
used the same compact instructions and anonymous generation limits as the app:

- Kilo Nemotron 3.5 Lightning timed out on one fixture and hit the output cap on
  the other. Kilo ScaleDown Toolcall returned HTTP 400 on both.
- OVH Olala hit the output cap and then returned HTTP 429. OVH advertises an
  anonymous rate limit of two requests per minute per IP and model; it should not
  be treated as capacity reserved for Bizz.
- Anonymous OVH GPT-OSS 120B passed a single baseline fixture in 3.26 seconds,
  but a previous run returned HTTP 429. It is not in the runtime chain. A single
  completion does not demonstrate reliable capacity or establish whether the
  anonymous trial is appropriate for commercial traffic.

No listing text, image, or credentials were used in these probes. The CI check
is intentionally non-gating; look at the annotations, not the green check, to
see if a candidate passed. No preview or production provider flags were enabled.

## Product-label research (no provider key required)

In the web seller form, open **Draft better listing copy with AI** and choose a
close-up JPEG, PNG or WebP (up to 12 MB), or paste label text. English OCR runs
in browser workers. The first use fetches about 7 MB of versioned engine and
language assets from Bizz; it does not upload the image or text. The photo is
not attached to the listing. On Android, type or paste label text instead.

1. Correct the transcription against the packaging and remove personal details
   and serial numbers. Confirm it before it enters either shareable prompt.
   Editing the transcription requires confirmation again. It is not saved to a
   listing or forwarded to the hosted draft endpoint.
2. Use the research prompt in an assistant you choose. Open any cited comparable
   pages yourself; use them for terminology, not proof of model, authenticity,
   compatibility or specifications. Treat keyword ideas as hypotheses. Check
   locale, date and actual demand with Search Console, Trends or a keyword tool
   where you have access. Do not publish invented search-volume figures.
3. Use the separate listing-copy prompt for reviewable title/description JSON.
   Review feature bullets and any suggested alt text manually. Alt text should
   be concise and describe only what is visible in that specific photo; it is not
   imported by the JSON helper. Apply only verified copy and save it yourself.

The browser test uses a synthetic label and checks that OCR and review issue no
uploads or off-origin requests. For a packaged build, verify the hashed OCR
asset directory contains `eng.traineddata.gz` and that Wrangler's dry run does
not include OCR assets in the server modules. No change to anonymous AI routing
or paid fallback is required for this flow.

To run the same OCR browser test against a production build without bypassing
its sign-in checks, migrate and seed local D1, run `npm run build`, and start
`npx vite preview --port 5199`. Then run:

```bash
OCR_TEST_PREVIEW_URL=http://127.0.0.1:5199 npm run test:e2e -- tests/e2e/label-research.spec.ts
```

Playwright creates a synthetic seller through the dev server, then uses its
session in the built preview. Both servers must use the same local D1 state.
Do not point either URL at a hosted environment.

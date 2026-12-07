# Bizz web + Android improvement roadmap

Scope: source review of the web app at the repository root, the Kotlin/Compose
app under `android/`, six external skill collections, and spot checks of public
production pages. This is an implementation plan, not a claim that the proposed
work has shipped. No external skills, hooks, connectors, packages, or scripts
were installed or executed. The collections were read as reference material.

## Skill sources and what Bizz should borrow

| Collection / inspected revision | Skills sampled | Adaptation to Bizz |
| --- | --- | --- |
| [finsilabs/awesome-ecommerce-skills](https://github.com/finsilabs/awesome-ecommerce-skills/tree/fa38550) | `product-content-enrichment`, `ecommerce-seo`, `google-shopping-feed`, `product-page-design` | Establish structured facts and content quality before scaling. Validate rendered pages, storefronts, and feeds separately. Avoid Shopify-specific installation and defer Shopping until Bizz's actual purchase flow qualifies. |
| [nexscope-ai/eCommerce-Skills](https://github.com/nexscope-ai/eCommerce-Skills/tree/55c38c0) | `product-title-optimization`, `ecommerce-keyword-research`, `ecommerce-feed-management`, `product-page-seo` | Write distinct buyer-facing titles, then validate with Bizz searches and Search Console. Inspect catalogue issues as a batch and fix exceptions. Do not copy Amazon or Etsy title formats. |
| [nexscope-ai/nexscope-ecommerce-skills](https://github.com/nexscope-ai/nexscope-ecommerce-skills/tree/fd378b8) | `ecommerce-reverse-product-image-search-api`, `ecommerce-multimodal-recognize-image`, `ecommerce-product-ai-visibility` | Candidate products can suggest vocabulary, not verify a product's identity. Its reverse-search workflow needs the NexScope proxy and credentials; it is not a free Google Lens integration. Benchmark any provider on Nigerian inventory before rollout. |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills/tree/57d90c8) | `performance-optimization`, `browser-testing-with-devtools`, `test-driven-development` | Measure a specific journey on constrained mobile connections before assigning performance work, then add budgets and regression checks. |
| [obra/superpowers](https://github.com/obra/superpowers/tree/22f0b46) | `test-driven-development`, `verification-before-completion` | Prove the failure, add the smallest fix and rerun checks. Separate a locally passing test from proof that production or a signed device build works. |
| [affaan-m/ECC](https://github.com/affaan-m/ECC/tree/4adeee6) | `android-clean-architecture`, `kotlin-testing`, `ai-regression-testing`, `seo`, `verification-loop` | Keep Android screens thin, test common draft and navigation contracts, and run a repeatable release gate. Add curated multimodal failure cases before a broad automation rollout. |

## What was confirmed

- **Production:** The city sitemap still lists both Port Harcourt spellings. The
  live listing `/product/available-in-different-sizes` still uses that phrase as
  its H1, despite its seller describing jeans shorts in the body copy. **“Jeans
  Shorts — Multiple Sizes”** is a draft supported by that wording; ask which
  sizes, fit and colours are actually available before expanding it. Keep the
  existing slug. `/product/handbag` had no photo or description in its public
  detail data; it needs seller input rather than a visual lookup.
- **Web branch:** Port Harcourt backfill and redirect (`1977f5e`), corrected
  boost sorting, a seller-reviewed copy helper and public sitemap batch exporter
  (`97c9bbf`) already exist here. The exporter is not an AI provider or a bulk
  publisher. Do not mistake those commits for a production deployment. Product
  pages already have listing-kind JSON-LD, canonical URLs and photo metadata.
- **Android:** Store editing, reporting and a buyer variant picker exist in
  `VendorFormsViewModels.kt`, `StoreSettingsScreen.kt` and
  `ProductDetailScreen.kt`; older gap lists are stale. The Android seller editor
  lacks the web's AI copy workflow; its product form state lives in the
  ViewModel, with listing drafts saveable to the server but no local form
  recovery after process death in that flow. The existing variant picker
  chooses a matching variant on each chip tap without preserving selections for
  the other axes (`VariantChips`), and share uses the base `webUrl`. Test a
  multi-axis size/colour catalogue before changing the interaction.
- **Verification:** Web CI already has Playwright and unit tests. Android CI
  runs unit tests and assembles APKs; the source tree has no `androidTest`
  directory and that workflow does not show an emulator journey or `lintDebug`
  gate. The manifest and association file show configuration, not what a Play-
  signed or Galaxy-signed install will actually open. No device performance,
  Search Console indexing, or Core Web Vitals field results were measured here.

## Recommended order

| Priority | Web/backend | Android | Acceptance check |
| --- | --- | --- | --- |
| **P0: Release the existing fixes deliberately** | Review a diff that isolates SEO/search changes from the earlier magic-link logging work on this branch. Run the catalogue exporter against live, then start with titles that don't identify the item and listings with no usable photo or description. Use only seller-confirmed or obvious visible facts. | Smoke the shared search result ordering and open public product, store, and sign-in links on actual signed builds; keep web fallback and legacy sign-in behavior. | Old Port Harcourt URL returns `301`, canonical page keeps affected listings, sitemap lists the city once; boosted and organic fixtures sort correctly without bypassing filters. Verify links cold/warm and with the app absent. |
| **P1: Automate the evidence and drafting, not unverified publication** | Offer a first-party **Improve my listing** action and batch review queue that writes drafts for eligible listings. Put provider calls behind one server-side adapter, budget and rate-limit them, and queue retries. Use seller facts and photos first. Make visual search an optional, permissioned fallback for terms; record which claims come from seller, image, or external candidate. Keep an audit trail and reject a draft if the listing changed since it was generated. | Reuse the same job/status and review API from Compose. Add side-by-side review, questions for missing facts, and recoverable form drafts. Don't put a provider SDK or key in the app. | Test no-photo, ambiguous item, similar look-alike, bogus instructions in evidence, conflicting specs, timeout, duplicate job, and stale edits. No generated change reaches public pages before review; applying copy never mutates price, stock, category, brand, or slug. |
| **P1: Fix real buyer journeys** | Decide an index policy for valid-but-empty categories and filtered variants. The category loader serves `q`/`city` variations with a base canonical, and its successful meta response doesn't explicitly noindex empty categories. Link populated categories and cities, not empty generated combinations. Clearly label any priority placement presented as a promotion. | Preserve selected size and colour together, don't substitute a different combination silently, and align variant price, share links and WhatsApp handoff with web. Add test cases for out-of-stock combinations and TalkBack actions. | Empty/filter behavior asserted in rendered HTML; one fixture proves the same selected variant, displayed price and availability on web and Android. |
| **P2: Measure discovery, conversion and speed** | Use Search Console to inspect representative product/store/category/city URLs and track impressions and clicks. Validate representative listing kinds and photos. Measure real product-page LCP, INP and CLS where traffic permits; use repeatable mobile lab checks while field data is sparse. | Measure cold startup, scroll and product-detail performance on a representative lower-memory device and constrained network. Add Android lint and an emulator smoke lane for browse, upload recovery, variant, and deep-link journeys. | Document a before/after baseline. Add search → product → WhatsApp handoff measurements without storing buyer messages or calling a click a completed sale. |

## What not to import or build yet

- Do not move to Shopify, install wholesale skill bundles, or build cart and
  payment infrastructure just to follow a generic commerce checklist. Bizz's
  web pages market the seller's listing and hand the enquiry to WhatsApp.
- Do not launch a Google Merchant Center feed on the assumption that schema
  eligibility means shopping programme eligibility. First verify the programme's
  direct-purchase and website requirements for the actual transaction flow; do
  not advertise jobs, property or enquiries as purchasable goods.
- Do not scrape Google Images or use a third-party key from someone else's
  skill. Before enabling image matching, choose a provider with documented API
  access and review its usage rights, data retention, costs and local coverage.
  Upload only permissioned product photos and avoid sending seller contacts or
  unrelated account data. The listing remains editable if the provider is down.
- Do not treat an AI visibility score, a sitemap entry, or an app install as
  proof of Google ranking. The first meaningful finish line is every live
  listing reviewed or marked **waiting on seller facts**, with no invented
  claims and stable URLs. Follow up with indexing and enquiry data.

## Implementation follow-up: checkout handoff, attribution and drafts

- Android now has a temporary, same-store WhatsApp enquiry basket for fixed-price
  goods. It includes selected options and quantities and marks the subtotal as an
  estimate. It doesn't reserve stock or take payment. Multi-item enquiries open
  WhatsApp directly and do not masquerade as individually tracked leads.
- The vendor screens show **product views → WhatsApp link opens**. Points remain
  separate; Bizz cannot observe the chat, a sale, or whether points were earned
  because of a particular click. Referrers are coarse surface labels, not raw
  URLs, shopper search text or contact details. Link attribution is best-effort
  when a browser sends no referrer.
- Store markup includes the displayed aggregate rating and seller-entered delivery
  and payment terms where present. Opening hours are not included because the
  seller settings do not collect structured business hours. The optional
  `/llms.txt` directory lists stores by live catalogue size, not by recommendation.
- Paystack fulfilment validates reference, currency and amount, and grants the
  benefit and settles the status in a single SQL batch. Old `success` rows are
  recognized but not replayed. Reconcile legacy rows against the ledger before
  any manual correction.
- Automated drafting on web and Android currently works one **saved listing** at
  a time, including private drafts. Deployment needs `LISTING_AI_ENDPOINT` (an
  HTTPS vision-capable chat-completions endpoint), `LISTING_AI_MODEL` and
  `LISTING_AI_KEY`. Optional `LISTING_VISUAL_SEARCH_KEY` enables SerpApi Google Lens
  terminology lookup only when the seller separately opts in. Use account-level
  provider spend limits as well as the five attempts per seller per UTC day
  enforced by Bizz. Provider credentials and models have not been verified in
  production. The catalogue exporter and copyable prompts remain usable without a
  provider. Apply results only after review; no automatic bulk write was added.

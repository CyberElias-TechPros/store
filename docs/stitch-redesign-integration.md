# Bizz Stitch redesign: coverage and integration notes

Reference: [`newbizzuiux` at `4692555`](https://github.com/CyberElias-TechPros/store/tree/4692555b7adf0d8bdb79b9fd0f3f46586d9453a3/newbizzuiux). Reviewed 14 web HTML exports, 13 Android HTML exports, the design and flow specifications, and three logo assets. The application code at that revision matches the current implementation apart from the added reference files. This is an implementation map, not a launch or a change to the approved product rules.

## Redesign coverage on this branch

| Surface | Status |
| --- | --- |
| Web buyer marketplace — Home, Search, Category, City, Listing, Storefront | Page layouts restyled. The marketplace and header follow the device's light/dark preference. Search still uses one GET form, and listing/store actions use the existing endpoints. |
| Web reporting, help and enquiry | Listing/store reports, buyer safety, terms, privacy, merchant rules, prohibited items, the full How it works page, the error page, and the enquiry list use the marketplace treatment. The explainer labels its chat as illustrative and uses an actual listing with kind-aware pricing. |
| Web login, reset, verification and browser-to-app handoff | Dedicated sign-in, inbox and recovery layouts. Popup sign-in remains a document navigation; app/browser confirmation keeps its existing token and origin checks. |
| Web seller workspace | Responsive shop navigation, live overview, catalogue and status filters, new/edit form, onboarding, shop settings, requests, reviews, points and boosts. Existing listing authoring and seller billing still apply. |
| Web administration | All eleven routes use the administration navigation and revised workspace headings, including the report detail. Shared tables are keyboard-scrollable; workflows, decisions, and audit semantics are unchanged. |
| Android buyer marketplace | Native Home, Search/category, City, Listing and Public Storefront layouts. Listing has a persistent WhatsApp action with current option context; store sharing uses the canonical URL. |
| Android account, seller and edge states | Native Saved, Account/sign-in, seller setup, edit, settings, requests, storefront and points; enquiry dialog and required update. The Glance widget opens Bizz and does not claim a live store status. |

The Android changes are source-only until a Gradle build and a device check. Playwright's `android` project is mobile browser emulation, not APK coverage. The local web workspace spec covers all seller and admin routes, the account handoff and the help page with desktop and Android-browser projects. The admin case is opt-in (`E2E_LOCAL_D1_ADMIN=1`) and uses local D1 only. No staging or production changes.

## What to carry over

- **Public marketplace:** persistent search and city context, category rails, prominent photo-led cards with naira prices and seller/location metadata, and distinct city-market shelves. Listing detail is a gallery plus offer panel on desktop and a stacked page with a reachable action bar on phones. All listing kinds share the same visual system but keep their existing fields and category-specific actions.
- **Seller workspaces:** a calm "Shop counter" with clear metrics, listing status and next actions; visually distinct private draft, published, sold-out and moderation states; simpler forms, requests, points and shop settings. "WhatsApp link opens" is an event count, not a sale or an answered chat.
- **Shared look:** warm `#FBF9F6` surfaces, white cards, forest `#003B1B` primary, thin borders, orange/navy branding, and a light/dark wordmark. `#25D366` is reserved for actions that actually open WhatsApp and uses dark text. Use Instrument Sans, Alata and Spline Sans Mono where they fit; package fonts and fallbacks locally, and use tabular figures for prices and metrics. Respect reduced motion, keyboard focus and large text. Treat the named tokens as semantic roles and check each pairing in both themes.
- **What not to import:** The exports are static visual references, with fixture text, hash links, CDN Tailwind, external Google fonts/images, and roughly 21 MB of embedded image text. The spec mentions component sticker sheets but the linked tree does not include them. Do not copy HTML into routes, use a WebView, allow the export CDNs in CSP, or add the sample products/images to the catalogue. Exclude `newbizzuiux` from Tailwind source discovery in the first implementation change. Inspect the three logo sources, choose one normalized light/dark pair, verify transparent edges and legibility at header sizes, and reuse existing optimized assets where they match. Avoid per-page logo duplication.

## Web reference → existing pages and components

The 14 boards group related screens or states; they do not replace the 39 user-facing page templates. Preserve each URL, data loader, action, authentication boundary, browser history and SEO contract.

| Stitch export (`web_…`) | Apply to |
| --- | --- |
| `marketplace_home` | `/`, `SiteHeader`, `ChatCard`, `ProductShelf`; share the shell/tile primitives with the city and category pages. |
| `search_filter_explore` | `/search`, `/category/:slug`, `/city/:slug`; keep URL-backed filters, sort, and pagination. Use a mobile filter sheet and desktop filter rail without duplicate active inputs. |
| `listing_detail_variants` | `/product/:slug`, `VariantPicker`, `EnquiryBasket`, `EnquiryDetails`, `ShareSheet`, `ReviewSection`; retain stock/restock, variant links, related products, eligible reviews and safe handoff. |
| `public_storefront` | `/store/:slug`; store identity, catalogue paging, contact, terms, opening hours, reviews, report and share. |
| `services_vehicles_property_jobs` | Variants of the existing listing and card templates, driven by `src/modules/listings/kinds.ts`; no new routes needed. |
| `enquiry_list_empty_error_states` | Existing inline enquiry list; shared empty, loading, unavailable, stale-stock, and retry states. Keep buyer review before leaving Bizz. |
| `sign_in_report_safety` | `/login`, `/report/:slug`, `/report/store/:slug`, `/buyer-safety`; style each independently under shared shells, keeping abuse protection and validation. |
| `inbox_check_app_handoff_policies` | Sign-in success/inbox state, `/verify/app`, `/sign-in-email-link`, and the policy shell. Extend to `/reset-password`, `/verify-email`, `/how-it-works`, `/terms`, `/privacy`, `/merchant-rules`, `/prohibited-items`, and `/buyer-safety`. Preserve policy copy and link-verification behaviour. |
| `seller_dashboard_catalogue` | Seller `/dashboard`, `/dashboard/products`; style navigation, metrics, listing status and next actions with real data. |
| `add_edit_listing_ocr_helper` | `/dashboard/products/new`, `/dashboard/products/:id`, `ProductForm` and `ListingCopyAssist`; retain draft keys, image pipeline, completeness checks, variants, OCR review and seller confirmation. |
| `open_a_store_settings` | `/dashboard/onboarding` and `/dashboard/settings`; keep distinct create/edit journeys, location validation, terms, hours, store appeals and account deletion. |
| `seller_requests_reviews` | `/dashboard/requests` and `/dashboard/reviews`; reuse the visual patterns without dropping either route or inventing chat threads. |
| `points_plans_boosts` | `/dashboard/points`; display actual server-defined plans, balance, cost, eligibility and placement duration. |
| `admin_console_moderation` | Base shell for all eleven admin pages: console, reports queue, report detail, appeals, review moderation, stores, listings, accounts, payments, audit and system health. Keep distinct queues and permissions. |

The boards do not fully show dedicated password/verification screens, every policy, report-detail/appeal variants, or the separate payment, audit and health screens. Extend the common components to those pages instead of replacing or omitting them. Resource routes (WhatsApp redirect, enquiry validator, verify redirect, media, health and crawler endpoints) are not visual work.

## Android HTML reference → native Compose

The exports are browser drawings of Android screens, not Android code. Keep the single `BizzNavHost`, its four top-level tabs and all 13 navigation destinations; add no route for a board that only shows a state. Reuse the existing ViewModels, repositories, navigation arguments and DataStore.

| Stitch export (`android_…`) | Native target |
| --- | --- |
| `marketplace_home` | `HomeScreen`, shared top bar, `ProductCard`, city shelf and four-tab bottom navigation. |
| `search_filters` | `SearchScreen`, preserving category and city arguments and recent device searches. |
| `saved_offline` | `SavedScreen`, `FavoritesStore`, offline/empty states and remove actions. |
| `account_settings` | `AccountScreen` and embedded `SignInScreen`; extend styling to auth forms and inbox state, which are not fully drawn. Retain theme preference, biometric gating where present, policy links and sign-out. |
| `city_market` | `CityScreen`, with navigation to listings and public stores. |
| `listing_detail` | `ProductDetailScreen`: gallery, variant controls, report, save, share, seller info, sticky WhatsApp action and saved/availability states. |
| `public_storefront` | `StoreScreen`; keep loading, seller terms, hours, report and the API-fed catalogue shelf (currently capped at 48). If adopting the board’s share button, wire it to the canonical store URL and Android’s native share chooser. |
| `open_a_store` | `StoreFormScreen`, using current validation and fields. |
| `my_storefront_requests` | `VendorStorefrontScreen` and `RequestsScreen`; retain two destinations, with the board guiding both and a clear transition from the summary to the full inbox. |
| `add_edit_listing` | `ProductFormScreen`, preserving one add/edit route, private drafts, seller-reviewed text prompts and listing appeals. |
| `shop_settings_appeals` | `StoreSettingsScreen`, including optional opening hours, exceptions, and appeal states. |
| `points_rewards_hub` | `PointsHubScreen`, with server balances, referral and check-in outcomes, and history. No native plan checkout. |
| `enquiry_dialog_update_widget` | Existing enquiry overlay, required-update state and home widget. Use a native sheet for enquiry review if it improves focus and screen reader behaviour; treat the widget as constrained native UI, not a copy of the app layout. |

Map tokens to `ui/theme/{Color,Theme,Type}.kt`; map shared UI to `ui/components/{Common,LogoHeader,ProductCard,States}.kt` and the root app shell. Use Compose semantics, 48 dp action targets, scrolling at large font sizes, safe-area/keyboard insets and native icon resources. Keep the current App Links and navigation routes; any new entry point needs separate manifest, parser, and signed-device verification.

## Where the mockups disagree with the working app

| Prototype suggestion | Integration decision |
| --- | --- |
| Six listing photos | Keep the current **four** enforced on both clients and in the API. A capacity change needs a separate media/API/performance decision. |
| Featured for 20 points / seven days; city pin for 50 points; invented plan benefits | Use `src/modules/monetization/plans.ts` and actual entitlement data, including **50 points / 24h** featured and **200 points / 7 days** city pin. No hard-coded amounts, counts, or examples from the mockup in functional UI. |
| Web bookmark icon | No existing web Saved flow. Omit the working-looking control unless scoped and implemented separately; preserve real Android Saved. |
| Android OCR, Room, and new deeplinks | Keep reviewed typed/pasted text and the current local DataStore. Native OCR, storage engine changes, and expanded App Links are separate engineering work, not prerequisites for adopting the design. |
| All WhatsApp traffic returns a tracking token | Keep the real contract. Web basket validation currently returns a `href` and message from current goods/variant data. Android's enquiry list currently composes from local items. Single-listing tracked opens are separate. If Android server revalidation or basket tracking is wanted, implement it as a named backend/client change with a tested contract and privacy-safe metrics; don't present it as already working. |
| Mandatory stock count and "open now", invented badges or seller activity | Preserve optional stock counts (unknown is not zero), seller-supplied hours and exceptions, and legitimate reporting/review data. Do not infer current opening, verified status, replies, reservations or sales. |
| Detailed variant editing on Android or category-type selection that implies new authoring features | Retain the Android listing form's actual fields and buyer variant selection. On web, listing kind follows the category. Add native writer parity separately if desired. |

## Safe implementation order

1. **Foundation.** Work from a revision that includes the design commit and the tested feature baseline. Keep the raw refs out of the runtime build. Define shared semantic tokens for light/dark, typography, status, borders and spacing. Bridge Tailwind and the MUI dashboard without dropping the existing theme/contrast gate; map the same roles in Android. Establish screenshot baselines first. Apply logo and navigation changes to shared components so the theme does not splinter between routes.
2. **First working slice, on both platforms.** Restyle Home plus shared listing cards, then Search → Listing Detail → Public Store → WhatsApp. Use fixture data only in tests. Verify keyboard/tap/Back, variant and stock behavior, phone safe areas, and media/low-data loading. Use this slice as the visual checkpoint before extending the pattern.
3. **Seller tasks.** Sign-in → onboarding → create/save/publish → catalogue → requests → settings. Restyle points and billing after the real listing states are in place. Keep any changes to auth, payment or moderation behaviour separate from styling. Use private/suspended/hidden states in QA, not just happy-path mockups.
4. **Operational pages and edge states.** Restyle admin queues, policy pages, reset and verification, enquiry sheets, reporting, and Android offline, update and widget states. Run a route-by-route coverage pass to verify that all 39 web pages and 13 Android destinations still function.
5. **Regression and staging.** Run typecheck, unit tests, browser e2e, the design/security gates, both web builds, Android unit/debug/R8 builds and visual checks in light/dark at desktop, 390 px and a narrow viewport. Compare performance against the built-web baseline on throttled network; keep OCR lazy and avoid added font/image contention. Check VoiceOver or a desktop screen reader on web, TalkBack and large text on Android, contrast and reduced motion. Confirm App Links on a signed test install and verify staging resources separately. Do not combine adopting the design with a production migration, promotion, or store rollout.

**First implementation milestone:** shared tokens, logos and shell, plus one live-data marketplace Home on web and Android with side-by-side visual review. The rest should be small, reviewable changes organized around complete buyer, seller and operator journeys.

# Live listing SEO: first catalogue pass

The public catalogue showed **39 listings**; the canonical [Port Harcourt page](https://bizz.name.ng/city/port-harcourt) showed **37** already grouped together. The legacy `/city/porthacourt-rivers-state` path resolved to the canonical page. The site already has a dynamic [sitemap index](https://bizz.name.ng/sitemap.xml), Product/Offer and storefront structured data, and `noindex` on empty category pages. No new migration is needed for this pass.

## Existing pages updated by this change

The public display uses a clearer title and description on 20 listings using seller descriptions or photo-search evidence. For example, [Door](https://bizz.name.ng/product/door-3) becomes **Queen Elizabeth Door**, [Elevator](https://bizz.name.ng/product/elevator-6) becomes **Cabin Elevator (304 Stainless Steel)**, and [Available in different sizes](https://bizz.name.ng/product/available-in-different-sizes) becomes **Denim Shorts in Different Sizes**. Search cards, storefront cards, product headings, JSON-LD and enquiry links use the same display name. The display change itself does not write the database or change product URLs. The correction applies only when the seller, slug, title and original description still match, along with the lead photo for image-derived edits; a substantive edit automatically takes precedence. The site's database full-text search still matches the saved seller wording, not the corrected display title.

All public product pages now lead with the item, city when known, the live price label (including negotiable/non-NGN prices), and store name in their search metadata, subject to snippet length. Structured data uses the same public description as the product page. Do not add specifications from guesses or describe this metadata change as a ranking or indexing guarantee.

## Seller review queue

| Public listings | Issue confirmed on the pages | Ask the seller for |
| --- | --- | --- |
| [door](https://bizz.name.ng/product/door), [door-2](https://bizz.name.ng/product/door-2) | Same description, different photos and prices | Door dimensions, wood type and what distinguishes the two; confirm frame and fittings separately. |
| [elevator](https://bizz.name.ng/product/elevator), [elevator-3](https://bizz.name.ng/product/elevator-3) | Same description and price; separate photos | Models, capacity, number of stops, dimensions, and whether installation is included. Confirm if they should remain separate. |
| [aquarium](https://bizz.name.ng/product/aquarium), [aquarium-2](https://bizz.name.ng/product/aquarium-2) | Same description and price; separate photos | Tank sizes, included equipment and differences between the two. |
| [Cakes](https://bizz.name.ng/product/cakes) | No description visible | Cake type, sizes, flavours, and lead time; confirm what the shown price covers. |
| [Bags](https://bizz.name.ng/product/bags) | No description visible | Bag style, size, material and what the shown price covers. |
| [Denim shorts](https://bizz.name.ng/product/available-in-different-sizes) | Description establishes the item, but not actual sizes | Confirm available waist sizes, fit and colour options. |

Do not merge duplicated-looking offers without the seller: different photos or prices may represent different products. A seller-confirmed edit should keep the existing product URL. Monitor the product sitemap and URL Inspection in Search Console after deployment; the page metadata work does not submit URLs to Google. Clean city/category landing pages should be based on real inventory and excluded when thin, not generated for every city/category combination. Vendor backlinks and original buying guides are follow-ups, not substitutes for improving these listings.

## Photo-search evidence and production backfill

Reverse search used the public Bizz gallery photos. The [Cakes photo](https://bizz.name.ng/media/products/01a241bb-04e1-7d56-9ba8-b21821b1cf98-thumb.jpg) returned decorated birthday and celebration cakes. The [Bags photo](https://bizz.name.ng/media/products/01a2411d-04dc-7228-bd93-21184be0440f-medium.webp) returned gym and travel duffels. These support the product type, not a recipe, material, dimensions, exact brand or SKU. Search on one aquarium returned a variety of home aquarium designs, not a reliable model match. The Hayaati photo produced no reliable exact match; its 100 ml size comes from the seller. The Queen Elizabeth door and the stainless cabin elevator returned lookalikes from multiple manufacturers, not an exact match.

`node scripts/apply-catalogue-copy.mjs` previews the matching database rows using an authorized Turso connection. `--apply` is a separate, explicitly opted-in data operation, not a migration or deployment step. It changes only title, description and last-updated time on the reviewed, still-published rows; it does not change slugs, prices, stock, or media. Concurrent edits abort the batch and previously updated or seller-edited rows are skipped. Existing database triggers refresh full-text search when copy is saved. Use the production backup and change-control process; record the dry-run, then test representative public pages and search after application. The production database has not been written from this workspace.


## How this works with IndexNow

The new verification key is served at `https://bizz.name.ng/9263fcf2efca49039352610b55367697.txt`. The older root key URL remains available for any existing clients. After the new key and catalogue changes are both live, confirm the listed pages show their updated content, then run:

```sh
# Dry-run (use only URLs that have actually changed):
node scripts/submit-indexnow.mjs https://bizz.name.ng/product/door-3
# Submit one or more changed canonical URLs (checks the live key first):
node scripts/submit-indexnow.mjs --submit https://bizz.name.ng/product/door-3
```

The command is manual, not part of deployment or seller publishing, and does not submit the whole sitemap. HTTP 200 means accepted; HTTP 202 means received with key validation pending. Confirm receipt in Bing Webmaster Tools and use Search Console and the sitemap for Google. Acceptance is not proof of indexing or ranking.

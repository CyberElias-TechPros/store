# Live listing SEO: first catalogue pass

The public catalogue showed **39 listings**; the canonical [Port Harcourt page](https://bizz.name.ng/city/port-harcourt) showed **37** already grouped together. The legacy `/city/porthacourt-rivers-state` path resolved to the canonical page. The site already has a dynamic [sitemap index](https://bizz.name.ng/sitemap.xml), Product/Offer and storefront structured data, and `noindex` on empty category pages. No new migration is needed for this pass.

## Existing pages updated by this change

The public display uses a clearer title on 18 listings where the seller's description supplies the item name. For example, [Door](https://bizz.name.ng/product/door-3) becomes **Queen Elizabeth Door**, [Elevator](https://bizz.name.ng/product/elevator-6) becomes **Cabin Elevator (304 Stainless Steel)**, and [Available in different sizes](https://bizz.name.ng/product/available-in-different-sizes) becomes **Denim Shorts in Different Sizes**. Search cards, storefront cards, product headings, JSON-LD and enquiry links use the same display name. The existing product URLs and database records are unchanged. The correction applies only when the seller, slug, title and original description still match; a substantive edit automatically takes precedence. The site's database full-text search still matches the saved seller wording, not the corrected display title.

All public product pages now lead with the item, city when known, the live price label (including negotiable/non-NGN prices), and store name in their search metadata, subject to snippet length. The full vendor description remains in structured data when present. Do not add specifications from guesses or describe this metadata change as a ranking or indexing guarantee.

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

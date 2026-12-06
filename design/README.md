# Design source

`bizz-mark.png` — the bag from the client-supplied lockup, cropped to the bag
alone and padded to a square. This is the source for the 16/32/48px icons and
for the maskable icon.

The full lockup (bag + "Bizz" wordmark + swoosh) is used at 180px and above,
where the wordmark is legible.

Why the split: at 16px the wordmark collapses into a smear, so the tab favicon
shows the bag only. At 192px and 512px the whole lockup reads properly. Doing
otherwise would mean shipping one image that is wrong at one end of the range.

Regenerate with `node scripts/build-icons.mjs` (requires the original upload at
`/tmp/arena-coding-uploads/image-1.png`, or drop a replacement in this folder).

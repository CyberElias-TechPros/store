/**
 * First pass on existing public listings, not a parser for arbitrary seller copy.
 * Only show a researched correction while the same seller, URL, title and
 * source description match. A seller's next edit wins without needing a deploy.
 * Keep URLs, seller records, prices, availability and photos unchanged.
 */
type Correction = readonly [name: string, description: string, displayName: string];
const slyelevator = new Map<string, Correction>([
  ["door", ["Door", "Interior wooden door", "Interior Wooden Door"]],
  ["door-2", ["Door", "Interior wooden door", "Interior Wooden Door"]],
  ["door-3", ["Door", "Queen Elizabeth door", "Queen Elizabeth Door"]],
  ["door-4", ["Door", "Buckingham door", "Buckingham Door"]],
  ["door-5", ["Door", "Israeli Door", "Israeli Door"]],
  ["door-6", ["Door", "German door", "German Door"]],
  ["elevator", ["Elevator", "Paranomic elevator", "Panoramic Elevator"]],
  ["elevator-2", ["Elevator", "Home elevator", "Home Elevator"]],
  ["elevator-3", ["Elevator", "Paranomic elevator", "Panoramic Elevator"]],
  ["elevator-4", ["Elevator", "Home cabin elevator", "Home Cabin Elevator"]],
  ["elevator-5", ["Elevator", "Home paranomic elevator", "Home Panoramic Elevator"]],
  [
    "elevator-6",
    ["Elevator", "Cabin elevator (304) stainless", "Cabin Elevator (304 Stainless Steel)"],
  ],
  ["aquarium", ["Aquarium", "Home aquarium", "Home Aquarium"]],
  ["aquarium-2", ["Aquarium", "Home aquarium", "Home Aquarium"]],
]);
const starPrince = new Map<string, Correction>([
  ["designs-short", ["Designs short", "Ur quality fashion short", "Fashion Shorts"]],
  [
    "pans-trousers",
    [
      "Pan’s trousers",
      "Quality pan’s trouser’s different size’s and different colors all available",
      "Pan’s Trousers in Different Sizes and Colours",
    ],
  ],
  [
    "available-in-different-sizes",
    [
      "Available in different sizes",
      "Ur premium jeans short all available",
      "Denim Shorts in Different Sizes",
    ],
  ],
]);
const corrections = new Map([
  ["slyelevator", slyelevator],
  ["star-prince-exquisite", starPrince],
  [
    "kscents",
    new Map<string, Correction>([
      ["hayaati-series", ["Hayaati series", "100ml Hayaati", "Hayaati Series Perfume (100 ml)"]],
    ]),
  ],
]);

const normalize = (value: string | null) => value?.replace(/\s+/g, " ").trim().toLowerCase();

export function catalogueDisplayName(input: {
  slug: string;
  storeSlug: string;
  name: string;
  description: string | null;
}): string {
  const correction = corrections.get(input.storeSlug)?.get(input.slug);
  if (
    correction &&
    normalize(input.name) === normalize(correction[0]) &&
    normalize(input.description) === normalize(correction[1])
  ) {
    return correction[2];
  }
  return input.name;
}

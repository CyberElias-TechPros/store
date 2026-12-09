/**
 * First pass on existing public listings, not a parser for arbitrary seller copy.
 * Only show a researched correction while the same seller, URL, title and
 * source description match. A seller's next edit wins without needing a deploy.
 * Keep URLs, seller records, prices, availability and photos unchanged.
 */
type Correction = readonly [name: string, description: string | null, displayName: string];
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
    "fj-luxury-collection",
    new Map<string, Correction>([["bags", ["Bags", null, "Travel & Gym Duffel Bag"]]]),
  ],
  [
    "sweetlilis-cakes",
    new Map<string, Correction>([["cakes", ["Cakes", null, "Birthday & Celebration Cakes"]]]),
  ],
  [
    "kscents",
    new Map<string, Correction>([
      ["hayaati-series", ["Hayaati series", "100ml Hayaati", "Hayaati Series Perfume (100 ml)"]],
    ]),
  ],
]);

const normalize = (value: string | null) =>
  value?.replace(/\s+/g, " ").trim().toLowerCase() || null;

// Photo-derived claims must stop applying if the seller swaps the lead image.
const reviewedPhotoKeys = new Map([
  ["bags", "products/01a2411d-04dc-7228-bd93-21184be0440f"],
  ["cakes", "products/01a241bb-04e1-7d56-9ba8-b21821b1cf98"],
]);

type ListingSource = {
  slug: string;
  storeSlug: string;
  name: string;
  description: string | null;
  imageKey?: string | null;
};

function matchingCorrection(input: ListingSource) {
  const expectedImage = reviewedPhotoKeys.get(input.slug);
  if (
    expectedImage &&
    input.imageKey?.replace(/(?:-(?:thumb|medium|large))?\.(?:webp|jpg|png)$/, "") !== expectedImage
  )
    return null;
  const correction = corrections.get(input.storeSlug)?.get(input.slug);
  if (
    correction &&
    normalize(input.name) === normalize(correction[0]) &&
    normalize(input.description) === normalize(correction[1])
  ) {
    return correction;
  }
  return null;
}

// Descriptions distinguish seller-provided details from things a buyer should confirm.
// Similar-item photos are not evidence of material, size, brand or installation terms.
const doorDetails =
  "Ask the seller for the dimensions and whether the frame, handle and fitting are included.";
const liftDetails =
  "Ask the seller about cabin dimensions, capacity, number of stops and installation.";
const aquariumDetails =
  "Ask the seller for tank dimensions and whether the stand, filter or lighting are included.";
const reviewedDescriptions: Record<string, string> = {
  // Reverse search on the actual Bizz photo confirmed the general visual style, not an exact SKU.
  bags: "Duffel-style bag for travel or gym use. Check the listing photos for the design and ask the seller to confirm dimensions, material and available colours.",
  cakes:
    "Decorated cakes for birthdays and celebrations. Browse the pictured designs, then ask SweetLilis Cakes about sizes, flavours, the price for your chosen design and when it can be ready.",
  door: `Wooden interior door. ${doorDetails}`,
  "door-2": `Wooden interior door. ${doorDetails}`,
  "door-3": `Door listed as Queen Elizabeth by the seller. ${doorDetails}`,
  "door-4": `Door listed as Buckingham by the seller. ${doorDetails}`,
  "door-5": `Door listed as Israeli Door by the seller. ${doorDetails}`,
  "door-6": `Door listed as German Door by the seller. ${doorDetails}`,
  elevator: `Panoramic elevator. ${liftDetails}`,
  "elevator-2": `Elevator for home use. ${liftDetails}`,
  "elevator-3": `Panoramic elevator. ${liftDetails}`,
  "elevator-4": `Cabin elevator for home use. ${liftDetails}`,
  "elevator-5": `Panoramic elevator for home use. ${liftDetails}`,
  "elevator-6": `Cabin elevator listed in 304 stainless steel. ${liftDetails}`,
  aquarium: `Aquarium for home use. ${aquariumDetails}`,
  "aquarium-2": `Aquarium for home use. ${aquariumDetails}`,
  "designs-short":
    "Fashion shorts. Check the listing photos for the designs and ask the seller which sizes are available.",
  "pans-trousers":
    "The seller lists these trousers in different sizes and colours. Ask which sizes and colours are currently available.",
  "available-in-different-sizes":
    "Denim shorts listed in different sizes. Ask the seller for the available waist sizes and colours.",
  "hayaati-series":
    "Hayaati series perfume, listed in a 100 ml size. Ask the seller which of the pictured versions is available.",
};

export function catalogueDisplayName(input: ListingSource): string {
  return matchingCorrection(input)?.[2] ?? input.name;
}

export function catalogueDisplayDescription(input: ListingSource): string | null {
  return matchingCorrection(input)
    ? (reviewedDescriptions[input.slug] ?? input.description)
    : input.description;
}

export function hasReviewedCatalogueCopy(input: ListingSource): boolean {
  return matchingCorrection(input) !== null;
}

/** Original snapshots for a separate, explicitly authorized data update. */
export function catalogueReviewedEdits() {
  return [...corrections].flatMap(([storeSlug, rows]) =>
    [...rows].map(([slug, [name, description, displayName]]) => ({
      storeSlug,
      slug,
      name,
      description,
      displayName,
      displayDescription: reviewedDescriptions[slug],
    })),
  );
}

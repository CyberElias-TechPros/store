import { formatMoney } from "~/lib/domain/money";

/**
 * Listing kinds — the one place that knows a marketplace listing is not
 * always a product.
 *
 * The first version of this site sold goods: a photo, a price, "in stock",
 * "order on WhatsApp". The vendors who turned up were also mechanics, agents
 * letting flats, people selling a 2012 Corolla, tailors, developers for hire
 * and small businesses looking for a sales girl. Every one of those still ends
 * in the same WhatsApp chat, so the data model stays one table (`products`),
 * but the *words* and the *shape of the price* have to change with the kind:
 * a salary is per month, a service is "from ₦5,000", a car is "available"
 * rather than "in stock", and nobody "orders" a job.
 *
 * A listing's kind comes from its category (`categories.kind`), so the vendor
 * never picks it separately: choose "Cars" and the form becomes a car form.
 * Everything downstream — the form, the card, the product page, the chat
 * message, the JSON-LD and the mobile API — reads this module instead of
 * branching on strings of its own.
 */

export const LISTING_KINDS = ["goods", "vehicle", "property", "service", "job"] as const;
export type ListingKind = (typeof LISTING_KINDS)[number];

export const PRICE_TYPES = ["fixed", "from", "negotiable"] as const;
export type PriceType = (typeof PRICE_TYPES)[number];

export const PRICE_PERIODS = ["hour", "day", "week", "month", "year"] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];

export function isListingKind(value: unknown): value is ListingKind {
  return typeof value === "string" && (LISTING_KINDS as readonly string[]).includes(value);
}

/** Unknown or legacy values (an old client, a NULL) read as goods. */
export function toListingKind(value: unknown): ListingKind {
  return isListingKind(value) ? value : "goods";
}

export function isPriceType(value: unknown): value is PriceType {
  return typeof value === "string" && (PRICE_TYPES as readonly string[]).includes(value);
}

export function isPricePeriod(value: unknown): value is PricePeriod {
  return typeof value === "string" && (PRICE_PERIODS as readonly string[]).includes(value);
}

export type ListingPricing = {
  priceMinor: number;
  currency: string;
  priceType?: PriceType | null;
  pricePeriod?: PricePeriod | null;
};

const PERIOD_SUFFIX: Record<PricePeriod, string> = {
  hour: "/hr",
  day: "/day",
  week: "/week",
  month: "/month",
  year: "/year",
};

export const PERIOD_LABELS: Record<PricePeriod, string> = {
  hour: "per hour",
  day: "per day",
  week: "per week",
  month: "per month",
  year: "per year",
};

/**
 * The price as a person should read it: "₦35,000", "From ₦5,000", "₦150,000/month",
 * "From ₦20,000/day", or "Negotiable" when there is no number to show.
 *
 * Used by every surface that shows a price — the card sticker, the product page,
 * the dashboard row, the WhatsApp message and the mobile `priceLabel` — so the
 * same listing never reads two different ways.
 */
export function formatListingPrice(pricing: ListingPricing): string {
  return listingPriceParts(pricing).label;
}

export type ListingPriceParts = {
  /** "₦35,000", or null when there is no number to show. */
  amount: string | null;
  /** "From" when the amount is a starting price. */
  prefix: string | null;
  /** "/month"-style period suffix. */
  suffix: string | null;
  /** True when the vendor marked the price negotiable (with or without an amount). */
  negotiable: boolean;
  /** The whole thing as one string — what `formatListingPrice` returns. */
  label: string;
};

/**
 * The price broken into the pieces a sticker lays out separately: the number
 * big, the "From" and "/month" small, and "negotiable" as a qualifier line. A
 * negotiable listing with an asking price keeps the number — "₦2,500,000 ·
 * negotiable" tells a buyer far more than "Negotiable" alone.
 */
export function listingPriceParts({
  priceMinor,
  currency,
  priceType,
  pricePeriod,
}: ListingPricing): ListingPriceParts {
  const negotiable = priceType === "negotiable";
  if (!(priceMinor > 0)) {
    return { amount: null, prefix: null, suffix: null, negotiable: true, label: "Negotiable" };
  }
  const amount = formatMoney(priceMinor, currency);
  const prefix = priceType === "from" ? "From" : null;
  const suffix = pricePeriod ? PERIOD_SUFFIX[pricePeriod] : null;
  const core = `${prefix ? `${prefix} ` : ""}${amount}${suffix ?? ""}`;
  return { amount, prefix, suffix, negotiable, label: negotiable ? `${core} · negotiable` : core };
}

/** Is a priced listing valid? Only "negotiable" may carry no amount. */
export function priceIsValid(priceMinor: number, priceType: PriceType): boolean {
  if (priceType === "negotiable") return priceMinor >= 0;
  return priceMinor > 0;
}

export type AttributeOption = { value: string; label: string };

export type AttributeSpec = {
  key: string;
  label: string;
  type: "select" | "text" | "number" | "date";
  options?: readonly AttributeOption[];
  placeholder?: string;
  /** Shown after a numeric value: "km", "sqm", "years". */
  unit?: string;
  /** Numbers that are names, not amounts — a year is "2012", never "2,012". */
  plain?: boolean;
  /** A hint under the field in the form. */
  hint?: string;
  /**
   * Collected from the seller but not rendered as a buyer-facing "Details" row.
   * Identifiers live here: a barcode is published as a `gtin` in structured data,
   * not repeated as prose, and "is it your own brand?" is an instruction to the
   * markup rather than something a shopper needs to read twice.
   */
  private?: boolean;
};

export type KindCopy = {
  /** "product", "vehicle", … — used in sentences like "this product". */
  noun: string;
  /** Plural, for section headings and empty states. */
  plural: string;
  nameLabel: string;
  namePlaceholder: string;
  priceLabel: string;
  pricePlaceholder: string;
  priceHint: string;
  /** Which periods make sense; empty means a one-off price only. */
  periods: readonly PricePeriod[];
  defaultPeriod: PricePeriod | null;
  availableLabel: string;
  unavailableLabel: string;
  availabilityHint: string;
  /** Primary button on the listing page (the e2e contract keeps "WhatsApp" in it). */
  cta: string;
  /** The card bubble. */
  shortCta: string;
  /** The card bubble when the listing is unavailable. */
  unavailableCta: string;
  /** Last line of the prefilled chat message. */
  enquiryQuestion: string;
  /** Last line when the listing is unavailable. */
  unavailableQuestion: string;
  descriptionLabel: string;
  descriptionHint: string;
  photosHint: string;
  detailsHeading: string;
  /** The "truth rows" under the button on the listing page. */
  terms: { title: string; body: string };
  safety: string;
  /** Size/colour variations only make sense for goods. */
  allowsVariants: boolean;
  attributes: readonly AttributeSpec[];
};

const CONDITION_GOODS: readonly AttributeOption[] = [
  { value: "new", label: "Brand new" },
  { value: "used_like_new", label: "Used — like new" },
  { value: "used_good", label: "Used — good" },
  { value: "used_fair", label: "Used — fair" },
];

const KIND_COPY: Record<ListingKind, KindCopy> = {
  goods: {
    noun: "product",
    plural: "products",
    nameLabel: "Product name",
    namePlaceholder: "Ladies Leather Handbag",
    priceLabel: "Price",
    pricePlaceholder: "35000",
    priceHint: "Numbers only",
    periods: [],
    defaultPeriod: null,
    availableLabel: "In stock",
    unavailableLabel: "Out of stock",
    availabilityHint: "Customers see availability instantly",
    cta: "Order on WhatsApp — message pre-written",
    shortCta: "Chat to buy",
    unavailableCta: "Ask about restock",
    enquiryQuestion: "Is it still available?",
    unavailableQuestion: "It shows as sold out — when will you have more?",
    descriptionLabel: "Description (optional)",
    descriptionHint:
      "Describe the actual item: size, material, model, condition, what’s included, and pickup or delivery if offered.",
    photosHint:
      "The first photo is the cover, and the cover is what Google and WhatsApp previews show.",
    detailsHeading: "Details",
    terms: {
      title: "Delivery & payment",
      body: "Agreed in the chat: transfer, cash on delivery, or pickup — however the two of you already do it.",
    },
    safety: "Pay on delivery or in person where you can, and keep the chat as your record.",
    allowsVariants: true,
    attributes: [
      { key: "condition", label: "Condition", type: "select", options: CONDITION_GOODS },
      {
        key: "brand",
        label: "Brand",
        type: "text",
        hint: "Use the product’s actual brand, not your store name. Leave blank if unknown.",
      },
      {
        key: "own_brand",
        label: "Is this your own brand?",
        type: "select",
        private: true,
        options: [
          { value: "yes", label: "Yes — I make or label this myself" },
          { value: "no", label: "No — another company’s brand" },
        ],
        hint: "Only “yes” lets your shop name stand in as the brand in Google results.",
      },
      {
        key: "barcode",
        label: "Barcode number (optional)",
        type: "text",
        private: true,
        placeholder: "6151100123456",
        hint: "The digits under the barcode on the pack. Leave blank if there is none.",
      },
    ],
  },
  vehicle: {
    noun: "vehicle",
    plural: "vehicles",
    nameLabel: "Vehicle — make, model and year",
    namePlaceholder: "Toyota Corolla 2012",
    priceLabel: "Asking price",
    pricePlaceholder: "4500000",
    priceHint: "Numbers only — buyers expect to negotiate in the chat",
    periods: ["day", "week", "month"],
    defaultPeriod: null,
    availableLabel: "Available",
    unavailableLabel: "Sold",
    availabilityHint: "Mark it sold the moment it goes — buyers hate a dead lead",
    cta: "Ask about this vehicle on WhatsApp",
    shortCta: "Chat to ask",
    unavailableCta: "Ask about similar",
    enquiryQuestion: "Is this vehicle still available? Can I come and inspect it?",
    unavailableQuestion: "Do you have anything similar available?",
    descriptionLabel: "Description (optional)",
    descriptionHint:
      "Engine, body condition, papers (custom duty, registration), faults you know of, what is included.",
    photosHint:
      "Front, back, both sides, interior and dashboard — buyers skip listings with one photo.",
    detailsHeading: "Vehicle details",
    terms: {
      title: "Inspection & payment",
      body: "Agree an inspection in the chat, test-drive before you pay, and complete the papers together.",
    },
    safety:
      "Inspect the vehicle and verify the papers (customs, registration, chassis number) before any money changes hands.",
    allowsVariants: false,
    attributes: [
      {
        key: "condition",
        label: "Condition",
        type: "select",
        options: [
          { value: "new", label: "Brand new" },
          { value: "foreign_used", label: "Foreign used (tokunbo)" },
          { value: "nigerian_used", label: "Nigerian used" },
        ],
      },
      { key: "year", label: "Year", type: "number", placeholder: "2012", plain: true },
      {
        key: "transmission",
        label: "Transmission",
        type: "select",
        options: [
          { value: "automatic", label: "Automatic" },
          { value: "manual", label: "Manual" },
        ],
      },
      {
        key: "fuel",
        label: "Fuel",
        type: "select",
        options: [
          { value: "petrol", label: "Petrol" },
          { value: "diesel", label: "Diesel" },
          { value: "hybrid", label: "Hybrid" },
          { value: "electric", label: "Electric" },
          { value: "cng", label: "CNG" },
        ],
      },
      { key: "mileage", label: "Mileage", type: "number", unit: "km", placeholder: "85000" },
    ],
  },
  property: {
    noun: "property",
    plural: "properties",
    nameLabel: "Property title",
    namePlaceholder: "2-bedroom flat in Lekki Phase 1",
    priceLabel: "Rent or price",
    pricePlaceholder: "1200000",
    priceHint: "Rent per year is the norm — choose the period it is quoted in",
    periods: ["day", "week", "month", "year"],
    defaultPeriod: "year",
    availableLabel: "Available",
    unavailableLabel: "Taken",
    availabilityHint: "Mark it taken once it is let or sold",
    cta: "Enquire on WhatsApp",
    shortCta: "Chat to enquire",
    unavailableCta: "Ask about similar",
    enquiryQuestion: "Is this property still available? When can I inspect it?",
    unavailableQuestion: "Do you have anything similar available?",
    descriptionLabel: "Description (optional)",
    descriptionHint:
      "What is included (water, power, parking, security), agency and legal fees, who the landlord is.",
    photosHint:
      "Exterior, every room, kitchen and bathroom — and the street, so people can place it.",
    detailsHeading: "Property details",
    terms: {
      title: "Inspection & fees",
      body: "Arrange an inspection in the chat, and have every fee — agent, legal, caution — written down before you pay anything.",
    },
    safety:
      "Never pay an inspection or agency fee before you have seen the property and confirmed who owns it.",
    allowsVariants: false,
    attributes: [
      {
        key: "property_type",
        label: "Type",
        type: "select",
        options: [
          { value: "flat", label: "Flat / apartment" },
          { value: "house", label: "House / duplex" },
          { value: "self_contain", label: "Self-contain / room" },
          { value: "land", label: "Land / plot" },
          { value: "shop", label: "Shop / office" },
          { value: "warehouse", label: "Warehouse" },
          { value: "event_space", label: "Event space / hall" },
          { value: "short_let", label: "Short let" },
        ],
      },
      {
        key: "purpose",
        label: "Purpose",
        type: "select",
        options: [
          { value: "rent", label: "For rent" },
          { value: "sale", label: "For sale" },
          { value: "short_let", label: "Short let" },
          { value: "lease", label: "Lease" },
        ],
      },
      { key: "bedrooms", label: "Bedrooms", type: "number", placeholder: "2" },
      { key: "bathrooms", label: "Bathrooms", type: "number", placeholder: "2" },
      { key: "size", label: "Size", type: "text", placeholder: "120 sqm / 600 sqm plot" },
      { key: "area", label: "Area / street", type: "text", placeholder: "Lekki Phase 1" },
    ],
  },
  service: {
    noun: "service",
    plural: "services",
    nameLabel: "Service name",
    namePlaceholder: "Plumbing repairs & installation",
    priceLabel: "Price",
    pricePlaceholder: "5000",
    priceHint:
      "A starting price (“from”) or “negotiable” is fine — most services are quoted in the chat",
    periods: ["hour", "day", "week", "month"],
    defaultPeriod: null,
    availableLabel: "Taking bookings",
    unavailableLabel: "Fully booked",
    availabilityHint: "Switch off when you cannot take new work",
    cta: "Book on WhatsApp",
    shortCta: "Chat to book",
    unavailableCta: "Ask when free",
    enquiryQuestion: "I'd like to book this. Are you available, and what would it cost for my job?",
    unavailableQuestion: "When will you be free to take new work?",
    descriptionLabel: "What you offer (optional)",
    descriptionHint:
      "What is included, how you work, what you need from the customer, and what you do not do.",
    photosHint: "Photos of finished work sell a service better than a logo.",
    detailsHeading: "Service details",
    terms: {
      title: "Scope & payment",
      body: "Agree the job, the price and the timing in the chat before work starts; pay in stages for bigger jobs.",
    },
    safety:
      "Agree the scope and price in writing (the chat) before work starts, and never pay the full amount up front.",
    allowsVariants: false,
    attributes: [
      {
        key: "service_mode",
        label: "Where",
        type: "select",
        options: [
          { value: "customer_site", label: "At your location" },
          { value: "provider_site", label: "At my workshop / office" },
          { value: "remote", label: "Remote / online" },
          { value: "any", label: "Any of these" },
        ],
      },
      { key: "turnaround", label: "Turnaround", type: "text", placeholder: "Same day / 2–3 days" },
      {
        key: "experience_years",
        label: "Experience",
        type: "number",
        unit: "years",
        placeholder: "5",
      },
      {
        key: "coverage",
        label: "Areas covered",
        type: "text",
        placeholder: "Lagos mainland & island",
      },
    ],
  },
  job: {
    noun: "job",
    plural: "jobs",
    nameLabel: "Job title",
    namePlaceholder: "Sales assistant — Computer Village",
    priceLabel: "Pay",
    pricePlaceholder: "80000",
    priceHint: "Choose the period the pay is quoted in, or mark it negotiable",
    periods: ["hour", "day", "week", "month", "year"],
    defaultPeriod: "month",
    availableLabel: "Open",
    unavailableLabel: "Filled",
    availabilityHint:
      "Mark it filled when you have hired — applicants will keep messaging until you do",
    cta: "Apply on WhatsApp",
    shortCta: "Chat to apply",
    unavailableCta: "Ask about openings",
    enquiryQuestion: "I'd like to apply for this role. How do I proceed?",
    unavailableQuestion: "Do you have any similar openings?",
    descriptionLabel: "Job description (optional)",
    descriptionHint: "Duties, requirements, working hours, pay details and how to apply.",
    photosHint: "Optional for jobs — a logo or a photo of the workplace is enough.",
    detailsHeading: "Role details",
    terms: {
      title: "Applying",
      body: "Send your details in the chat; the employer replies with the next step — an interview, a trial day or a start date.",
    },
    safety:
      "A real employer never asks you to pay to apply, for training, for a uniform or for a 'processing fee'.",
    allowsVariants: false,
    attributes: [
      {
        key: "employment_type",
        label: "Type",
        type: "select",
        options: [
          { value: "full_time", label: "Full-time" },
          { value: "part_time", label: "Part-time" },
          { value: "contract", label: "Contract" },
          { value: "gig", label: "Gig / one-off" },
          { value: "internship", label: "Internship" },
          { value: "volunteer", label: "Volunteer" },
        ],
      },
      {
        key: "work_mode",
        label: "Work location",
        type: "select",
        options: [
          { value: "onsite", label: "On-site" },
          { value: "remote", label: "Remote" },
          { value: "hybrid", label: "Hybrid" },
        ],
      },
      {
        key: "experience_level",
        label: "Experience",
        type: "select",
        options: [
          { value: "any", label: "Any — will train" },
          { value: "entry", label: "Entry level" },
          { value: "mid", label: "Mid level" },
          { value: "senior", label: "Senior" },
        ],
      },
      { key: "location", label: "Where", type: "text", placeholder: "Ikeja, Lagos" },
      { key: "deadline", label: "Application deadline", type: "date" },
    ],
  },
};

export function kindCopy(kind: ListingKind | string | null | undefined): KindCopy {
  return KIND_COPY[toListingKind(kind)];
}

/** Label for an availability flag in this kind's words. */
export function availabilityLabel(
  kind: ListingKind | string | null | undefined,
  available: boolean,
) {
  const copy = kindCopy(kind);
  return available ? copy.availableLabel : copy.unavailableLabel;
}

/**
 * The condition values this kind accepts, read from its own attribute spec so
 * there is exactly one list of them. `null` means the kind does not ask for a
 * condition at all — a job, a service and a property listing have no
 * "foreign used" state, and storing one there would be nonsense the search
 * filter would then have to explain away.
 *
 * This is what validates a submitted condition in the product service: the
 * value must be one of *this kind's* options, so a vehicle cannot claim a
 * handbag's `used_fair` and a handbag cannot claim a car's `tokunbo`.
 */
export function conditionOptionsFor(
  kind: ListingKind | string | null | undefined,
): readonly AttributeOption[] {
  const spec = kindCopy(kind).attributes.find((attribute) => attribute.key === "condition");
  return spec?.options ?? [];
}

/** Is this condition value one the kind actually offers? */
export function isValidCondition(
  kind: ListingKind | string | null | undefined,
  value: string | null | undefined,
): boolean {
  if (!value) return false;
  return conditionOptionsFor(kind).some((option) => option.value === value);
}

/**
 * Every condition option any kind offers, deduplicated by value, for the
 * search filter's picker.
 *
 * A search spans kinds — a buyer filtering "used" wants the used phones *and*
 * the tokunbo cars — so the picker cannot be one kind's list. Deduplicating by
 * value keeps "Brand new" from appearing twice (goods and vehicles both offer
 * it) while preserving the values that are genuinely kind-specific
 * ("Foreign used (tokunbo)" belongs to vehicles alone). The first kind to
 * define a value supplies its label, which is stable because the kinds are
 * listed in a fixed order.
 */
export function allConditionOptions(): readonly AttributeOption[] {
  const seen = new Map<string, AttributeOption>();
  for (const kind of LISTING_KINDS) {
    for (const option of conditionOptionsFor(kind)) {
      if (!seen.has(option.value)) seen.set(option.value, option);
    }
  }
  return [...seen.values()];
}

export type Attributes = Record<string, string>;

const MAX_ATTRIBUTE_VALUE = 120;

/**
 * Keep only the attributes this kind defines, as trimmed strings, with select
 * values restricted to their options. Everything else — unknown keys, empty
 * values, a 10 KB payload — is dropped rather than rejected, because an older
 * client may send keys for a kind that has since changed.
 */
export function sanitizeAttributes(
  kind: ListingKind | string | null | undefined,
  input: unknown,
): Attributes {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const specs = kindCopy(kind).attributes;
  const out: Attributes = {};
  for (const spec of specs) {
    const raw = (input as Record<string, unknown>)[spec.key];
    if (raw === undefined || raw === null) continue;
    const value = String(raw).trim().slice(0, MAX_ATTRIBUTE_VALUE);
    if (!value) continue;
    if (spec.type === "select" && !spec.options?.some((option) => option.value === value)) continue;
    if (spec.type === "number" && !/^\d{1,9}$/.test(value)) continue;
    if (spec.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) continue;
    out[spec.key] = value;
  }
  return out;
}

/** JSON column → attributes. A corrupt or NULL column is simply "no details". */
export function parseAttributes(
  kind: ListingKind | string | null | undefined,
  json: string | null | undefined,
): Attributes {
  if (!json) return {};
  try {
    return sanitizeAttributes(kind, JSON.parse(json));
  } catch {
    return {};
  }
}

export function serializeAttributes(attributes: Attributes): string | null {
  return Object.keys(attributes).length > 0 ? JSON.stringify(attributes) : null;
}

export type AttributeDisplay = { key: string; label: string; value: string };

/**
 * The details a listing page shows, in the kind's own order, with select
 * values turned back into their labels and units appended to numbers.
 */
export function displayAttributes(
  kind: ListingKind | string | null | undefined,
  attributes: Attributes,
): AttributeDisplay[] {
  const out: AttributeDisplay[] = [];
  for (const spec of kindCopy(kind).attributes) {
    if (spec.private) continue;
    const value = attributes[spec.key];
    if (!value) continue;
    if (spec.type === "select") {
      const option = spec.options?.find((candidate) => candidate.value === value);
      out.push({ key: spec.key, label: spec.label, value: option?.label ?? value });
    } else if (spec.type === "number") {
      const n = Number(value);
      const formatted = Number.isFinite(n) && !spec.plain ? n.toLocaleString("en-NG") : value;
      out.push({
        key: spec.key,
        label: spec.label,
        value: spec.unit ? `${formatted} ${spec.unit}` : formatted,
      });
    } else if (spec.type === "date") {
      const date = new Date(`${value}T00:00:00Z`);
      out.push({
        key: spec.key,
        label: spec.label,
        value: Number.isFinite(date.getTime())
          ? date.toLocaleDateString("en-NG", {
              day: "numeric",
              month: "short",
              year: "numeric",
              timeZone: "UTC",
            })
          : value,
      });
    } else {
      out.push({ key: spec.key, label: spec.label, value });
    }
  }
  return out;
}

/**
 * Sections of the category picker and the home page. Order matters: goods
 * first, because the e2e helper and most first-time vendors take the first
 * entry, and "Shop" is still the largest part of the market.
 */
export type CategoryGroup = { slug: string; name: string; blurb: string };

export const CATEGORY_GROUPS: readonly CategoryGroup[] = [
  {
    slug: "shop",
    name: "Shop",
    blurb: "Fashion, phones, food, furniture and everything else you can hold.",
  },
  { slug: "vehicles", name: "Vehicles", blurb: "Cars, kekes, bikes, trucks, parts and hire." },
  {
    slug: "property",
    name: "Property",
    blurb: "Flats and houses to rent or buy, land, shops and short lets.",
  },
  {
    slug: "services",
    name: "Artisans & Services",
    blurb: "Plumbers, tailors, mechanics, cleaners, caterers and more.",
  },
  {
    slug: "digital",
    name: "Digital Skills",
    blurb: "Developers, designers, marketers, writers and digital products.",
  },
  {
    slug: "jobs",
    name: "Jobs & Gigs",
    blurb: "Vacancies and one-off work, from office roles to service jobs.",
  },
];

export function groupBySlug(slug: string | null | undefined): CategoryGroup {
  return CATEGORY_GROUPS.find((group) => group.slug === slug) ?? CATEGORY_GROUPS[0];
}

export type CategoryLike = {
  slug: string;
  name: string;
  kind?: string | null;
  groupSlug?: string | null;
  groupName?: string | null;
};

/** Categories arranged under their groups, in group order, skipping empty groups. */
export function groupCategories<T extends CategoryLike>(
  categories: readonly T[],
): Array<{ group: CategoryGroup; categories: T[] }> {
  const buckets = new Map<string, T[]>();
  for (const category of categories) {
    const slug = groupBySlug(category.groupSlug).slug;
    const list = buckets.get(slug) ?? [];
    list.push(category);
    buckets.set(slug, list);
  }
  return CATEGORY_GROUPS.filter((group) => buckets.has(group.slug)).map((group) => ({
    group,
    categories: buckets.get(group.slug) ?? [],
  }));
}

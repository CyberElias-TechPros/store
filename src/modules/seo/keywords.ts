/**
 * High-intent e-commerce keyword generator for Bizz.
 * Maps products, categories, cities, and stores to maximum-visibility search terms.
 */

export const GLOBAL_MARKETPLACE_KEYWORDS = [
  "WhatsApp online store",
  "WhatsApp marketplace",
  "buy and sell on WhatsApp",
  "WhatsApp store directory",
  "online shopping catalogue",
  "permanent online shop",
  "buy online WhatsApp seller",
  "order on WhatsApp",
  "direct vendor sales",
  "e-commerce storefront",
  "WhatsApp business catalog",
  "local online market",
  "trusted WhatsApp vendors",
  "wholesale and retail online",
  "best prices online shop",
];

export function generateProductKeywords(params: {
  name: string;
  category?: string | null;
  city?: string | null;
  storeTitle?: string | null;
  brand?: string | null;
}): string {
  const { name, category, city, storeTitle, brand } = params;
  const keywords = new Set<string>([
    name,
    `buy ${name}`,
    `buy ${name} online`,
    `${name} price`,
    `order ${name} on WhatsApp`,
    `cheap ${name}`,
    `best ${name}`,
    `original ${name}`,
    `${name} for sale`,
    `where to buy ${name}`,
  ]);

  if (brand) {
    keywords.add(`${brand} ${name}`);
    keywords.add(`buy ${brand} ${name}`);
  }

  if (category) {
    keywords.add(`${name} ${category}`);
    keywords.add(`buy ${category} online`);
    keywords.add(`best ${category}`);
  }

  if (city) {
    keywords.add(`${name} in ${city}`);
    keywords.add(`buy ${name} in ${city}`);
    keywords.add(`${name} price in ${city}`);
    keywords.add(`WhatsApp sellers in ${city}`);
  }

  if (storeTitle) {
    keywords.add(`${name} from ${storeTitle}`);
    keywords.add(`${storeTitle} WhatsApp store`);
  }

  return Array.from(keywords).join(", ");
}

export function generateCategoryKeywords(categoryName: string, city?: string | null): string {
  const keywords = new Set<string>([
    categoryName,
    `buy ${categoryName} online`,
    `best ${categoryName}`,
    `cheap ${categoryName}`,
    `wholesale ${categoryName}`,
    `retail ${categoryName}`,
    `${categoryName} price`,
    `${categoryName} WhatsApp sellers`,
    `order ${categoryName} on WhatsApp`,
    `${categoryName} market`,
    `${categoryName} catalogue`,
  ]);

  if (city) {
    keywords.add(`${categoryName} in ${city}`);
    keywords.add(`buy ${categoryName} in ${city}`);
    keywords.add(`${categoryName} stores in ${city}`);
  }

  return Array.from(keywords).join(", ");
}

export function generateCityKeywords(cityName: string): string {
  return [
    `buy and sell in ${cityName}`,
    `online shopping in ${cityName}`,
    `${cityName} WhatsApp market`,
    `local stores in ${cityName}`,
    `best prices in ${cityName}`,
    `WhatsApp vendors in ${cityName}`,
    `order on WhatsApp ${cityName}`,
    `online marketplace ${cityName}`,
  ].join(", ");
}

export function generateStoreKeywords(storeTitle: string, city?: string | null): string {
  const keywords = new Set<string>([
    storeTitle,
    `${storeTitle} online store`,
    `${storeTitle} WhatsApp shop`,
    `buy from ${storeTitle}`,
    `contact ${storeTitle} WhatsApp`,
    `${storeTitle} products`,
    `${storeTitle} catalog`,
  ]);

  if (city) {
    keywords.add(`${storeTitle} ${city}`);
    keywords.add(`buy from ${storeTitle} in ${city}`);
  }

  return Array.from(keywords).join(", ");
}

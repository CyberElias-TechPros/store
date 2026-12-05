/**
 * The match key of a place name: what is left once spelling noise is gone.
 *
 *   "Port Harcourt", "Port-Harcourt", "PortHarcourt ", "PORT HARCOURT", "Port.Harcourt"
 *     → "portharcourt"
 *   "Obio/Akpor", "Obio-Akpor", "Obio Akpor" → "obioakpor"
 *   "Ile-Ife", "Ile Ife", "Ilé-Ifẹ̀" → "ileife"
 *
 * This is how a vendor's typing is compared against `cities.key` and
 * `city_aliases.key`. Variants the key cannot absorb — "PH", "Oshogbo",
 * "Portharcout" — are listed in scripts/locations/aliases.json instead.
 *
 * The generator (scripts/locations/build.mjs) has the same function in plain
 * JavaScript; tests/unit/locations.test.ts pins the two together.
 */
export function locationKey(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

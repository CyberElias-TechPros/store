import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/**
 * Distance ordering from the buyer's chosen area (docs/jiji-feature-gap-analysis.md #2).
 *
 * The spec's ask was specific: a buyer in Ajah should see Ikeja vendors below
 * the Lekki ones, because "Lagos" is one undifferentiated bucket otherwise.
 * Bizz has canonical places with coordinates (`cities.latitude/longitude`), so
 * the ordering is arithmetic rather than a feature.
 *
 * ### Why the haversine and not a bounding box
 *
 * A bounding box answers "is this within X kilometres", which is a filter. The
 * ask is an *ordering*: a buyer with a 20km radius still wants the nearest
 * vendor first among the ones inside it. The haversine is the right shape for
 * that, and it is cheap enough to compute in SQL over a small joined set.
 *
 * ### Why no GPS prompt
 *
 * The spec says "no GPS prompt", and that is a product decision worth keeping:
 * the buyer has already told us where they are by choosing a city or an area in
 * the filter. Asking for location permission to do what a dropdown already did
 * is a permission prompt that costs a conversion.
 */

/**
 * Great-circle distance in kilometres between two coordinates.
 *
 * The haversine, with the mean Earth radius. Pure so it can be tested against
 * known distances — an ordering is only as good as the number behind it.
 */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371; // mean Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A coordinate pair, or null when either half is missing.
 *
 * A place with only one of the two is not a place we can order by, and treating
 * a missing latitude as zero would silently place every such vendor at the
 * equator — which is the kind of wrong answer that looks plausible.
 */
export function coordinatesOf(place: {
  latitude: number | null;
  longitude: number | null;
}): { lat: number; lng: number } | null {
  if (place.latitude === null || place.longitude === null) return null;
  if (!Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return null;
  return { lat: place.latitude, lng: place.longitude };
}

/**
 * The SQL fragment that orders a store by its distance from a point.
 *
 * Returns `null` when the store has no coordinates, which SQLite sorts *after*
 * every number under `ORDER BY ... ASC` — so a vendor whose city is not in the
 * dataset still appears, just after the ones we can place. That is the right
 * failure: dropping them would hide a real listing, and treating them as zero
 * would put them first.
 *
 * The expression is the haversine in SQL. It is computed per row against a
 * small set (the matched listings), and the alternative — fetching coordinates
 * and sorting in JS — would break the paging, which happens in the database.
 */
/**
 * The SQL expression for a store's distance from a point, in kilometres.
 *
 * `6371 * 2 * asin(...)` is the haversine. The `sqrt` is guarded with `min(1.0,
 * …)` because floating-point error can push the argument just past 1, and
 * `asin` of anything above 1 is NULL — which would silently drop a listing for
 * being *exactly* at the origin, the one listing that should sort first.
 *
 * Returns NULL when either coordinate is missing, and SQLite sorts NULL after
 * every number under `ORDER BY ... ASC`. So a store whose city is not in the
 * dataset still appears, just after the ones we can place: dropping it would
 * hide a real listing, and treating it as zero would put it first.
 */
export function distanceSql(
  lat: SQLWrapper,
  lng: SQLWrapper,
  origin: { lat: number; lng: number },
): SQL {
  return sql`
    6371 * 2 * asin(min(1.0, sqrt(
      pow(sin(radians(${origin.lat}) - ${lat}) / 2, 2)
      + cos(radians(${origin.lat})) * cos(radians(${lat}))
        * pow(sin(radians(${origin.lng}) - ${lng}) / 2, 2)
    )))
  `;
}

/**
 * Whether a place is worth ordering by at all.
 *
 * A place with no coordinates cannot be the origin of a distance, and asking
 * the database to compute one would order everything by NULL — which is every
 * listing tied, i.e. the same page as before with more SQL behind it.
 */
export function canOrderByDistance(
  place: { latitude: number | null; longitude: number | null } | null,
): place is { latitude: number; longitude: number } {
  return coordinatesOf(place ?? { latitude: null, longitude: null }) !== null;
}

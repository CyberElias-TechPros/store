import { sql, type SQLWrapper } from "drizzle-orm";
import type { BoostKind } from "./plans";

export const SQL_UTC_NOW = sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

export function activePromotion(product: SQLWrapper, store: SQLWrapper, kind: BoostKind) {
  return sql<number>`EXISTS (
    SELECT 1 FROM product_boosts pb WHERE pb.product_id = ${product} AND pb.store_id = ${store}
      AND pb.kind = ${kind} AND pb.starts_at <= ${SQL_UTC_NOW} AND pb.expires_at > ${SQL_UTC_NOW}
  )`;
}

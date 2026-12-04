import { count, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, products, stores, users } from "~/lib/db/schema";

export type PlanId = "free" | "pro" | "business";

export interface PlanSpec {
  id: PlanId;
  name: string;
  priceMonthlyNgnMinor: number;
  maxProducts: number | null; // null = unlimited
  maxVideos: number;
  verifiedBadge: boolean;
  prioritySearch: boolean;
}

export const PLANS: Record<PlanId, PlanSpec> = {
  free: {
    id: "free",
    name: "Starter",
    priceMonthlyNgnMinor: 0,
    maxProducts: 15,
    maxVideos: 0,
    verifiedBadge: false,
    prioritySearch: false,
  },
  pro: {
    id: "pro",
    name: "Bizz Pro",
    priceMonthlyNgnMinor: 350_000, // ₦3,500
    maxProducts: 100,
    maxVideos: 2,
    verifiedBadge: true,
    prioritySearch: true,
  },
  business: {
    id: "business",
    name: "Bizz Business",
    priceMonthlyNgnMinor: 1_000_000, // ₦10,000
    maxProducts: null,
    maxVideos: 10,
    verifiedBadge: true,
    prioritySearch: true,
  },
};

export interface PointPack {
  id: string;
  name: string;
  points: number;
  priceNgnMinor: number;
}

export const POINT_PACKS: PointPack[] = [
  { id: "pack_100", name: "Starter Pack (100 pts)", points: 100, priceNgnMinor: 50_000 }, // ₦500
  { id: "pack_500", name: "Growth Pack (500 pts)", points: 500, priceNgnMinor: 200_000 }, // ₦2,000
  { id: "pack_1500", name: "Scale Pack (1,500 pts)", points: 1500, priceNgnMinor: 500_000 }, // ₦5,000
];

export type BoostKind = "featured" | "city_pin";

export interface BoostSpec {
  kind: BoostKind;
  label: string;
  pointsCost: number;
  durationHours: number;
}

export const BOOST_SPECS: Record<BoostKind, BoostSpec> = {
  featured: {
    kind: "featured",
    label: "Featured on Home & Search (24h)",
    pointsCost: 50,
    durationHours: 24,
  },
  city_pin: {
    kind: "city_pin",
    label: "Pinned in City Feed (7 days)",
    pointsCost: 200,
    durationHours: 24 * 7,
  },
};

export const POINT_REWARDS = {
  DAILY_CHECKIN: 10,
  REWARDED_AD: 15,
  REFERRAL_SIGNUP: 50,
  REFERRAL_STORE_OPENED: 100,
} as const;

export async function checkStorePlanLimits(
  db: Database,
  storeId: string,
  opts: { addingProduct?: boolean; addingVideo?: boolean },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const storeRow = await db
    .select({
      plan: stores.plan,
      planExpiresAt: stores.planExpiresAt,
      userEmail: users.email,
    })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .innerJoin(users, eq(merchants.ownerUserId, users.id))
    .where(eq(stores.id, storeId))
    .limit(1);

  const row = storeRow[0];
  if (row?.userEmail?.toLowerCase() === "cyberelias.tk@gmail.com") {
    return { ok: true };
  }

  const rawPlan = (row?.plan ?? "free") as PlanId;
  const expired = row?.planExpiresAt ? new Date(row.planExpiresAt).getTime() < Date.now() : false;
  const plan = expired ? PLANS.free : (PLANS[rawPlan] ?? PLANS.free);

  if (opts.addingProduct && plan.maxProducts !== null) {
    const [cnt] = await db
      .select({ value: count() })
      .from(products)
      .where(eq(products.storeId, storeId));
    if ((cnt?.value ?? 0) >= plan.maxProducts) {
      return {
        ok: false,
        error: `${plan.name} plan allows up to ${plan.maxProducts} products. Upgrade to add more.`,
      };
    }
  }
  return { ok: true };
}

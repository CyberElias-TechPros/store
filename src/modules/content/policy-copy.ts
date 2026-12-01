import type { Policy, PolicySlug } from "./policy-types";
import { BUYER_SAFETY } from "./policies/buyer-safety";
import { MERCHANT_RULES } from "./policies/merchant-rules";
import { PRIVACY } from "./policies/privacy";
import { PROHIBITED_ITEMS } from "./policies/prohibited-items";
import { TERMS } from "./policies/terms";

/**
 * The four documents, in one place so `Record<PolicySlug, Policy>` makes a
 * missing page a type error rather than a 404 discovered at launch.
 *
 * The type-only import of `Policy` keeps this free of a runtime import cycle
 * with `./policy`, which holds the helpers that read this record.
 */
export const POLICY_COPY: Record<PolicySlug, Policy> = {
  privacy: PRIVACY,
  terms: TERMS,
  "merchant-rules": MERCHANT_RULES,
  "prohibited-items": PROHIBITED_ITEMS,
  "buyer-safety": BUYER_SAFETY,
};

import { useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { policyLoaderData, type PolicySlug } from "~/modules/content/policy";
import { PolicyPage } from "~/ui/components/PolicyPage";

/**
 * `buyer-safety` — the money page: what we are not, and how not to be robbed.
 *
 * Same shape as the other policy routes: the copy lives in the data module so
 * its claims are unit-tested, and this file only supplies request-scoped bits.
 *
 * The copy lives in `src/modules/content/policies/privacy.ts` as data so its
 * claims can be unit tested; this route only supplies the request-scoped bits
 * (origin for the canonical URL, the support address from config).
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  return policyLoaderData("buyer-safety" as PolicySlug, request, env, BRAND_NAME);
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }: { loaderData?: LoaderData }) => {
  if (!loaderData) return [{ title: `Page not found — ${BRAND_NAME}` }];
  const { policy, canonical } = loaderData;
  return [
    ...siteMeta({ origin: new URL(canonical).origin }),
    { title: `${policy.title} | ${BRAND_NAME}` },
    { name: "description", content: policy.description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: `${policy.title} | ${BRAND_NAME}` },
    { property: "og:description", content: policy.description },
    { property: "og:url", content: canonical },
    // Trust pages are indexable on purpose: a buyer checking whether a
    // marketplace is legitimate searches for exactly these.
    { name: "robots", content: "index,follow" },
  ];
};

export default function BuyerSafety() {
  const { policy } = useLoaderData<typeof loader>();
  return <PolicyPage policy={policy} />;
}

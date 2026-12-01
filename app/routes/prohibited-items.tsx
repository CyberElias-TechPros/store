import { useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { policyLoaderData, type PolicySlug } from "~/modules/content/policy";
import { PolicyPage } from "~/ui/components/PolicyPage";

/**
 * `prohibited-items` — one of the four prohibited items list pages required before launch.
 *
 * The copy lives in `src/modules/content/policies/prohibited-items.ts` as data so its
 * claims can be unit tested; this route only supplies the request-scoped bits
 * (origin for the canonical URL, the support address from config).
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  return policyLoaderData("prohibited-items" as PolicySlug, request, env, BRAND_NAME);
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

export default function ProhibitedItems() {
  const { policy } = useLoaderData<typeof loader>();
  return <PolicyPage policy={policy} />;
}

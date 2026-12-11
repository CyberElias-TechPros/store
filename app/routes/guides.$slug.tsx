import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Link as RouterLink, useLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { SiteHeader } from "~/ui/components/SiteHeader";

type GuideDetail = {
  title: string;
  description: string;
  category: string;
  city: string;
  publishedDate: string;
  content: string[];
  recommendedProducts: Array<{ name: string; price: string; store: string; href: string }>;
};

const GUIDE_DATA: Record<string, GuideDetail> = {
  "security-doors-port-harcourt-price-guide": {
    title: "Average Cost of Security Doors in Port Harcourt (2026 Price Guide)",
    description:
      "Compare prices for Turkish, Israeli, German, and interior wooden security doors from local Port Harcourt suppliers.",
    category: "Hardware & Home Improvement",
    city: "Port Harcourt",
    publishedDate: "2026-03-01",
    content: [
      "When building or renovating a home in Port Harcourt, selecting high-quality entrance and interior security doors is essential for safety and durability.",
      "Prices vary depending on origin and material specification. Standard interior wooden doors start around ₦90,000 to ₦100,000, while premium armored steel entrance doors (Israeli, Turkish, and German designs) range between ₦200,000 and ₦500,000.",
      "Always verify frame dimensions, lock mechanisms, and steel thickness when contacting suppliers. You can chat directly with verified door vendors in Port Harcourt via Bizz WhatsApp stores.",
    ],
    recommendedProducts: [
      {
        name: "German Steel Security Entrance Door",
        price: "₦500,000",
        store: "Slyelevator",
        href: "/category/hardware-building-supplies",
      },
      {
        name: "Israeli Armored Front Door",
        price: "₦500,000",
        store: "Slyelevator",
        href: "/category/hardware-building-supplies",
      },
      {
        name: "Interior Wooden Flush Door",
        price: "₦90,000",
        store: "Slyelevator",
        href: "/category/hardware-building-supplies",
      },
    ],
  },
  "bulk-baobab-powder-nigeria-buying-guide": {
    title: "Where to Buy Bulk Organic Baobab Powder in Nigeria",
    description:
      "Nutritional benefits, wholesale price per kg, and trusted local suppliers for pure organic baobab fruit powder.",
    category: "Food & Agriculture",
    city: "Port Harcourt",
    publishedDate: "2026-03-01",
    content: [
      "Baobab fruit powder is one of Africa's most nutrient-dense superfoods, packed with Vitamin C, dietary fiber, calcium, and potassium.",
      "In Nigeria, bulk baobab powder is available in various pack sizes: 100g starts at ₦2,000, 250g at ₦3,000, 500g at ₦6,000, and wholesale 1kg packages cost around ₦12,000.",
      "Ensure you source from verified sellers who supply 100% pure, unadulterated organic powder without added sugars or preservatives.",
    ],
    recommendedProducts: [
      {
        name: "Pure Organic Baobab Fruit Powder",
        price: "₦2,000",
        store: "GRACEHUB FOODS",
        href: "/category/food-groceries",
      },
    ],
  },
  "designer-sneakers-mens-fashion-enugu-guide": {
    title: "Top Places to Buy Designer Sneakers & Men's Fashion in Enugu",
    description:
      "A guide to finding premium men's footwear, polos, and streetwear directly from verified local stores in Enugu.",
    category: "Fashion & Clothing",
    city: "Enugu",
    publishedDate: "2026-03-01",
    content: [
      "Finding authentic streetwear, quality polos, and designer low-top sneakers in Enugu is now seamless with online WhatsApp storefronts.",
      "Local boutiques in Enugu East and Independence Layout stock classic color-block sneakers (ranging ₦35,000 – ₦50,000) and designer polo shirts (from ₦27,000).",
      "Connect with local Enugu clothing vendors directly on WhatsApp to confirm size availability and arrange fast local delivery.",
    ],
    recommendedProducts: [
      {
        name: "Men's Classic Color Block Casual Sneakers",
        price: "₦50,000",
        store: "FortWorkxx Enterprise",
        href: "/category/fashion-clothing",
      },
      {
        name: "Luxury Designer Polo Shirt",
        price: "₦27,000",
        store: "FJ LUXURY COLLECTION",
        href: "/category/fashion-clothing",
      },
    ],
  },
};

export const loader = ({ params, request }: LoaderFunctionArgs) => {
  const slug = params.slug ?? "";
  const guide = GUIDE_DATA[slug];
  if (!guide) throw new Response("Guide not found", { status: 404 });
  const origin = new URL(request.url).origin;
  return { guide, slug, origin };
};

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData?.guide) return [{ title: "Guide Not Found" }];
  const { guide, origin } = loaderData;
  return [
    { title: `${guide.title} | ${BRAND_NAME} Guides` },
    { name: "description", content: guide.description },
    ...siteMeta({ origin }),
    { name: "robots", content: "index, follow" },
  ];
};

export default function GuideDetailPage() {
  const { guide, slug, origin } = useLoaderData<typeof loader>();
  const canonicalUrl = `${origin}/guides/${slug}`;

  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    mainEntityOfPage: canonicalUrl,
    datePublished: guide.publishedDate,
    publisher: {
      "@type": "Organization",
      name: BRAND_NAME,
      url: origin,
    },
  };

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader />
      <main
        id="main-content"
        className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 text-ink sm:px-6"
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }}
        />

        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            { label: "Guides", to: "/guides" },
            { label: guide.title },
          ]}
        />

        <article className="mt-6 rounded-card border border-line bg-card p-6 shadow-card sm:p-10">
          <header className="border-b border-line pb-6">
            <div className="flex items-center gap-2 text-xs font-bold text-green uppercase">
              <span>{guide.category}</span>
              <span>·</span>
              <span>{guide.city}</span>
            </div>
            <h1 className="mt-3 font-market-display text-2xl font-bold sm:text-3xl leading-snug">
              {guide.title}
            </h1>
            <p className="mt-3 text-base text-ink-2 leading-relaxed">{guide.description}</p>
          </header>

          <div className="mt-8 space-y-4 text-base leading-relaxed text-ink">
            {guide.content.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>

          <section className="mt-10 rounded-2xl border border-line bg-paper-dim p-6">
            <h2 className="font-display text-lg font-bold">Featured Vendors & Products</h2>
            <div className="mt-4 space-y-3">
              {guide.recommendedProducts.map((prod, idx) => (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-center justify-between rounded-xl border border-line bg-card p-4 gap-2"
                >
                  <div>
                    <h3 className="font-semibold text-sm">{prod.name}</h3>
                    <p className="text-xs text-ink-muted">Sold by {prod.store}</p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="font-mono text-sm font-bold">{prod.price}</span>
                    <RouterLink
                      to={prod.href}
                      className="press inline-flex items-center gap-1 text-xs font-bold text-green hover:underline"
                    >
                      Browse Category →
                    </RouterLink>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}

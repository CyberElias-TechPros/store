import type { MetaFunction } from "react-router";
import { Link as RouterLink } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { SiteHeader } from "~/ui/components/SiteHeader";

export const meta: MetaFunction = () => [
  { title: `Local Price & Buying Guides | ${BRAND_NAME}` },
  {
    name: "description",
    content:
      "Local market buying guides, price benchmarks, and sourcing tips for security doors, organic foods, fashion, and electronics in Nigeria.",
  },
];

export const GUIDES = [
  {
    slug: "security-doors-port-harcourt-price-guide",
    title: "Average Cost of Security Doors in Port Harcourt (2026 Price Guide)",
    description:
      "Compare prices for Turkish, Israeli, German, and wooden interior security doors from local Port Harcourt suppliers.",
    category: "Hardware & Home Improvement",
    city: "Port Harcourt",
    readTime: "3 min read",
  },
  {
    slug: "bulk-baobab-powder-nigeria-buying-guide",
    title: "Where to Buy Bulk Organic Baobab Powder in Nigeria",
    description:
      "Nutritional benefits, wholesale price per kg, and trusted local suppliers for pure organic baobab fruit powder.",
    category: "Food & Agriculture",
    city: "Port Harcourt",
    readTime: "4 min read",
  },
  {
    slug: "designer-sneakers-mens-fashion-enugu-guide",
    title: "Top Places to Buy Designer Sneakers & Men's Fashion in Enugu",
    description:
      "A guide to finding premium men's footwear, polos, and streetwear directly from verified local stores in Enugu.",
    category: "Fashion & Clothing",
    city: "Enugu",
    readTime: "3 min read",
  },
];

export default function GuidesIndexPage() {
  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader />
      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 text-ink sm:px-6"
      >
        <header className="max-w-2xl">
          <p className="text-xs font-bold tracking-widest text-green uppercase">
            Local Market Insights
          </p>
          <h1 className="mt-2 font-market-display text-3xl font-bold sm:text-4xl">
            Local Price & Sourcing Guides
          </h1>
          <p className="mt-3 text-base text-ink-2">
            Verified price benchmarks, buying advice, and direct WhatsApp store links for popular
            items across Nigeria.
          </p>
        </header>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {GUIDES.map((guide) => (
            <article
              key={guide.slug}
              className="flex flex-col justify-between rounded-card border border-line bg-card p-6 shadow-card transition-shadow hover:shadow-lift"
            >
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                  <span>{guide.category}</span>
                  <span>{guide.readTime}</span>
                </div>
                <h2 className="mt-3 font-display text-xl font-bold leading-snug">
                  <RouterLink
                    to={`/guides/${guide.slug}`}
                    className="hover:text-green underline-offset-4 hover:underline"
                  >
                    {guide.title}
                  </RouterLink>
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-2">{guide.description}</p>
              </div>
              <div className="mt-6 border-t border-line pt-4 flex items-center justify-between text-xs font-bold text-green">
                <span>View Guide & Stores</span>
                <span>→</span>
              </div>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}

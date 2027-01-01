import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { listDeliveryProviders } from "~/modules/logistics/delivery-directory";
import { readFlag } from "~/modules/platform/flags";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { EmptyState } from "~/ui/components/EmptyState";
import { ArrowLeftIcon } from "~/ui/components/icons";
import { resolvePlace } from "~/modules/locations/service";

/**
 * The delivery provider directory (docs/jiji-feature-gap-analysis.md #31).
 *
 * The spec asked for "Jiji Delivery" — partner drop-off points with the fee paid
 * up front. That is fenced, and the reason is worth keeping: it would make Bizz a
 * logistics company, holding a vendor's money for a third party's service and
 * answerable for a parcel it never touched.
 *
 * This is the unbuilt middle ground. It publishes what a provider has published
 * and links the buyer or vendor straight to them. The platform sells no service,
 * takes no fee and holds no money — and the page says so in the copy, because a
 * directory that looks like a service is a claim the platform cannot back.
 */

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  // Off means the page does not exist: a directory with no providers in it is
  // an empty page that promises one.
  if (!(await readFlag(db, "delivery_directory"))) {
    throw new Response("Not found", { status: 404 });
  }

  const url = new URL(request.url);
  const cityText = url.searchParams.get("city")?.trim() || null;
  const country = url.searchParams.get("country")?.trim().toUpperCase() || "NG";

  // A typed city is resolved through the same canonical place dataset the
  // storefront filters use, so "Lekki" finds the Lagos providers rather than
  // matching a string that no row happens to contain.
  const place = cityText ? await resolvePlace(db, { countryCode: country, text: cityText }) : null;

  // A place in the dataset has its own id and, when it is an area of a bigger
  // city (Lekki is an area of Lagos), the metro it belongs to. Providers are
  // listed against the metro, because a courier covers a city rather than a
  // street — so the metro id is the one to filter on, falling back to the
  // place's own id for a city that has no metro above it.
  const cityId = place ? (place.metroId ?? place.id) : null;
  const providers = cityId
    ? await listDeliveryProviders(db, { cityId })
    : await listDeliveryProviders(db);

  return { providers, city: place?.name ?? cityText, hasFilter: Boolean(cityText) };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = () => [
  { title: `Delivery providers — ${BRAND_NAME}` },
  {
    name: "description",
    content:
      "Courier companies that deliver for vendors on Bizz. Contact them directly; Bizz does not hold your money or book the delivery.",
  },
];

export default function DeliveryPage() {
  const { providers, city, hasFilter } = useLoaderData<LoaderData>();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <RouterLink
          to="/"
          className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-green-deep hover:underline"
        >
          <ArrowLeftIcon className="size-4" />
          Back to the market
        </RouterLink>

        <h1 className="text-2xl font-bold text-ink sm:text-3xl">Delivery providers</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-muted">
          Courier companies that deliver for vendors on Bizz{city ? ` in ${city}` : ""}. Contact
          them directly — Bizz does not take a fee, hold your money, or book the delivery. Every
          rate shown is what the company published.
        </p>

        <form method="get" className="mt-6 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold text-ink">City</span>
            <input
              type="text"
              name="city"
              defaultValue={city ?? ""}
              placeholder="Lagos, Abuja, Ibadan…"
              className="rounded-full border border-line bg-card px-4 py-2 text-sm text-ink outline-none focus:border-green-deep"
            />
          </label>
          <button
            type="submit"
            className="rounded-full bg-green px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-green-deep"
          >
            Find providers
          </button>
        </form>

        {providers.length === 0 ? (
          <div className="mt-8">
            <EmptyState
              title={
                hasFilter ? "No delivery providers listed there yet" : "No providers listed yet"
              }
              description={
                hasFilter
                  ? "We only list companies that have agreed to appear. Ask the vendor how they send goods, or check another city."
                  : "We only list companies that have agreed to appear. Check back soon."
              }
            />
          </div>
        ) : (
          <ul className="mt-6 flex flex-col gap-3">
            {providers.map((provider) => (
              <li key={provider.id} className="rounded-card border border-line bg-card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-bold text-ink">{provider.name}</h2>
                  {provider.feeLabel ? (
                    <span className="text-sm font-bold text-green-deep">{provider.feeLabel}</span>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-ink-muted">
                  {[
                    provider.etaLabel ? `${provider.etaLabel} typical` : null,
                    provider.coverageNote,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {provider.href ? (
                  <a
                    href={provider.href}
                    className="mt-3 inline-flex items-center rounded-full border border-line px-4 py-1.5 text-sm font-bold text-ink transition-colors hover:border-green hover:text-green"
                  >
                    {provider.contactKind === "whatsapp"
                      ? "Message on WhatsApp"
                      : provider.contactKind === "website"
                        ? "Book online"
                        : "Call"}
                  </a>
                ) : (
                  <p className="mt-3 text-xs text-ink-muted">
                    Contact {provider.contact} — ask the vendor for the current number.
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

import {
  Form,
  Link as RouterLink,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { announceRequest, createRequest, REQUEST_KINDS } from "~/modules/requests/service";
import { checkIpLimit } from "~/modules/security/rate-limit";
import { toMinorUnits } from "~/lib/domain/money";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { SearchIcon } from "~/ui/components/icons";

/**
 * `/requests/new` — post what you are looking for.
 *
 * Server-rendered form with a real POST, because the audience arrives from a
 * shared link on a mid-range phone and a form that needs JavaScript to submit is
 * a form that loses people. Every field is optional except the title and the
 * email, and the email is explained: it is how answers reach somebody who has no
 * account.
 */
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const navigation = await listNavigation(db);
  return {
    navigation,
    cities: navigation.cities.slice(0, 24),
    categories: navigation.categories,
  };
}

export async function action({ request, context }: ActionFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const limit = checkIpLimit("requestPostPerIp", request);
  const form = await request.formData();

  // Honeypot: a hidden field no person fills in. Bots that autofill every input
  // get a quiet success and nothing is written.
  if (String(form.get("website") ?? "").trim()) {
    return redirect("/requests");
  }

  if (!limit.ok) {
    return { error: "Too many requests from this connection. Try again in a little while." };
  }

  const db = getDb(env);
  const budgetRaw = String(form.get("budget") ?? "").trim();
  const cityId = Number.parseInt(String(form.get("cityId") ?? ""), 10);

  try {
    const created = await createRequest(
      db,
      {
        title: String(form.get("title") ?? ""),
        description: String(form.get("description") ?? ""),
        kind: String(form.get("kind") ?? "goods"),
        categoryId: String(form.get("categoryId") ?? "") || null,
        cityId: Number.isFinite(cityId) && cityId > 0 ? cityId : null,
        budgetMinor: budgetRaw ? toMinorUnits(budgetRaw, "NGN") : null,
        currency: "NGN",
        buyerName: String(form.get("buyerName") ?? ""),
        contactEmail: String(form.get("contactEmail") ?? ""),
      },
      { origin: new URL(request.url).origin },
    );

    // Vendors in that metro hear about it; the buyer already has their link.
    await announceRequest(db, env, {
      id: created.id,
      token: created.token,
      title: String(form.get("title") ?? "A buyer request").slice(0, 140),
      cityId: Number.isFinite(cityId) && cityId > 0 ? cityId : null,
    });

    return redirect(`/requests/${created.token}?posted=1`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not post that request.";
    return { error: message };
  }
}

export const meta: MetaFunction = () => [
  { title: `Post a request — ${BRAND_NAME}` },
  {
    name: "description",
    content:
      "Tell Nigerian shops exactly what you are looking for. They answer in the app and by email; no account needed.",
  },
  ...siteMeta({ origin: `https://${BRAND_DOMAIN}` }),
];

export default function NewRequest() {
  const { navigation, cities, categories } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submitting = useNavigation().state === "submitting";

  return (
    <>
      <SiteHeader browse={navigation} />
      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
          <Breadcrumbs
            items={[
              { label: "Home", to: "/" },
              { label: "Requests", to: "/requests" },
              { label: "Post" },
            ]}
          />

          <div className="mt-4 rounded-card border border-line bg-card p-5 shadow-card sm:p-8">
            <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
              <SearchIcon className="size-4" aria-hidden="true" />
              Ask the market
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight">
              What are you looking for?
            </h1>
            <p className="mt-2 text-sm text-ink-2">
              The more specific you are, the better the answers. Include the size, the colour, the
              budget and the area you can collect from.
            </p>

            {result?.error ? (
              <p
                role="alert"
                className="mt-4 rounded-card border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
              >
                {result.error}
              </p>
            ) : null}

            <Form method="post" className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="title"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  What do you need? <span className="text-green">*</span>
                </label>
                <input
                  id="title"
                  name="title"
                  required
                  minLength={8}
                  maxLength={140}
                  placeholder="White sneakers, size 42, Lagos"
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm outline-none focus:border-green"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="description"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Details
                </label>
                <textarea
                  id="description"
                  name="description"
                  rows={4}
                  maxLength={2000}
                  placeholder="Any brand, leather or canvas, I can pick up around Yaba this weekend. Budget is firm."
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm outline-none focus:border-green"
                />
              </div>

              <div>
                <label
                  htmlFor="kind"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Type
                </label>
                <select
                  id="kind"
                  name="kind"
                  defaultValue="goods"
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm"
                >
                  {REQUEST_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind.charAt(0).toUpperCase() + kind.slice(1)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cityId"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Where
                </label>
                <select
                  id="cityId"
                  name="cityId"
                  defaultValue=""
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm"
                >
                  <option value="">Anywhere / online</option>
                  {cities
                    .filter((city) => typeof city.cityId === "number")
                    .map((city) => (
                      <option key={city.cityId} value={city.cityId ?? ""}>
                        {city.city}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="categoryId"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Category
                </label>
                <select
                  id="categoryId"
                  name="categoryId"
                  defaultValue=""
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm"
                >
                  <option value="">Not sure</option>
                  {categories.slice(0, 60).map((category) => (
                    <option key={category.slug} value={category.slug}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="budget"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Budget (₦)
                </label>
                <input
                  id="budget"
                  name="budget"
                  inputMode="numeric"
                  placeholder="45000"
                  className="tabular mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm outline-none focus:border-green"
                />
              </div>

              <div>
                <label
                  htmlFor="buyerName"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Your name
                </label>
                <input
                  id="buyerName"
                  name="buyerName"
                  maxLength={120}
                  placeholder="Ada"
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm outline-none focus:border-green"
                />
              </div>

              <div>
                <label
                  htmlFor="contactEmail"
                  className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                >
                  Email for answers <span className="text-green">*</span>
                </label>
                <input
                  id="contactEmail"
                  name="contactEmail"
                  type="email"
                  required
                  maxLength={254}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm outline-none focus:border-green"
                />
                <p className="mt-1 text-[11px] text-ink-muted">
                  Used once per reply. Never shown publicly.
                </p>
              </div>

              {/* Honeypot — hidden from people, irresistible to bots. */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="website">Website</label>
                <input id="website" name="website" tabIndex={-1} autoComplete="off" />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                <button
                  type="submit"
                  disabled={submitting}
                  className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-3 text-sm font-bold text-amber-ink shadow-card disabled:opacity-60"
                >
                  {submitting ? "Posting…" : "Post my request"}
                </button>
                <RouterLink to="/requests" className="text-sm font-semibold text-ink-2 underline">
                  See what others are asking for
                </RouterLink>
              </div>
            </Form>
          </div>

          <p className="mt-4 text-xs text-ink-muted">
            Requests expire after 14 days. {BRAND_NAME} never takes payment or delivery between a
            buyer and a seller — the deal is between the two of you.
          </p>
        </div>
      </main>
      <SiteFooter browse={navigation} />
    </>
  );
}

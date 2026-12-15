import { useCallback, useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import { api, type Bootstrap, type ProductCard } from "~/api";
import { useSession } from "~/session";
import { colors, radius, spacing, type } from "~/theme";
import { Badge, Button, Card, ErrorState, Loading, Screen, Text, TileGrid } from "~/ui";

/**
 * Home: the market, in one round trip.
 *
 * `bootstrap` already carries the categories with reachable counts, the cities
 * with counts and the marketplace totals, so the first paint does not waterfall.
 * The tabs under the title are sections (Shop, Vehicles, Services…), not
 * categories — forty categories is a list, six sections is a decision.
 */
export default function HomeScreen() {
  const router = useRouter();
  const { user } = useSession();
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [latest, setLatest] = useState<ProductCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<string>("shop");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [boot, page] = await Promise.all([
        api.bootstrap(),
        api.products({ sort: "newest", page: 1 }),
      ]);
      setBootstrap(boot);
      setLatest(page.items);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That did not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sections = bootstrap
    ? (bootstrap.groups.length > 0 ? bootstrap.groups : [{ slug: "shop", name: "Shop" }]).map(
        (group) => ({
          ...group,
          categories: bootstrap.categories.filter(
            (category) => category.group?.slug === group.slug,
          ),
        }),
      )
    : [];

  const active = sections.find((group) => group.slug === section) ?? sections[0];
  const cities = (bootstrap?.cities ?? []).filter((city) => city.productCount > 0).slice(0, 8);

  return (
    <Screen>
      <View style={{ gap: spacing.xs }}>
        <Text variant="tiny" color={colors.muted}>
          {bootstrap?.brand.domain ?? "bizz.name.ng"}
        </Text>
        <Text variant="h1">Bizz</Text>
        <Text variant="body" color={colors.ink2}>
          {bootstrap
            ? `${bootstrap.stats.publishedProducts.toLocaleString()} things for sale from ${
                bootstrap.stats.publishedStores
              } shops`
            : "The Nigerian marketplace where you chat directly with the seller."}
        </Text>
      </View>

      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Button label="Search the market" onPress={() => router.push("/search")} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label={user ? "My account" : "Sign in"}
            tone="secondary"
            onPress={() => router.push(user ? "/account" : "/sign-in")}
          />
        </View>
      </View>

      {loading && !bootstrap ? <Loading label="Loading the market…" /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {bootstrap ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm }}
            style={{ marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg }}
          >
            {sections.map((group) => {
              const selected = (active?.slug ?? "shop") === group.slug;
              return (
                <View
                  key={group.slug}
                  style={{
                    borderRadius: radius.pill,
                    backgroundColor: selected ? colors.green : colors.card,
                    borderWidth: 1,
                    borderColor: selected ? colors.green : colors.line,
                    paddingHorizontal: spacing.lg,
                    paddingVertical: spacing.sm,
                  }}
                >
                  <Text
                    variant="small"
                    color={selected ? "#ffffff" : colors.ink}
                    style={{ fontWeight: "700" }}
                    onPress={() => setSection(group.slug)}
                  >
                    {group.name}
                  </Text>
                </View>
              );
            })}
          </ScrollView>

          {active ? (
            <View style={{ gap: spacing.sm }}>
              <Text variant="h2">{active.name}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                {active.categories.map((category) => (
                  <View
                    key={category.slug}
                    style={{
                      borderRadius: radius.pill,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.card,
                      paddingHorizontal: spacing.md,
                      paddingVertical: spacing.sm,
                    }}
                  >
                    <Text
                      variant="small"
                      color={category.productCount > 0 ? colors.ink : colors.muted}
                      onPress={() =>
                        router.push({
                          pathname: "/search",
                          params: { category: category.slug, group: active.slug },
                        })
                      }
                    >
                      {category.name}
                      {category.productCount > 0 ? ` · ${category.productCount}` : ""}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {cities.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              <Text variant="h2">Near a city</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                {cities.map((city) => (
                  <View
                    key={city.slug}
                    style={{
                      borderRadius: radius.pill,
                      backgroundColor: colors.greenSoft,
                      paddingHorizontal: spacing.md,
                      paddingVertical: spacing.sm,
                    }}
                  >
                    <Text
                      variant="small"
                      color={colors.green}
                      style={{ fontWeight: "700" }}
                      onPress={() =>
                        router.push({ pathname: "/search", params: { city: city.city } })
                      }
                    >
                      {city.city} · {city.productCount}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </>
      ) : null}

      <View style={{ gap: spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text variant="h2" style={{ flex: 1 }}>
            Just listed
          </Text>
          <Text variant="small" color={colors.green} onPress={() => router.push("/search")}>
            See all
          </Text>
        </View>
        {latest.length > 0 ? (
          <TileGrid
            products={latest}
            onOpen={(slug) => router.push({ pathname: "/product/[slug]", params: { slug } })}
          />
        ) : loading ? null : (
          <Card>
            <View style={{ gap: spacing.xs }}>
              <Text variant="h3">Nothing listed yet</Text>
              <Text variant="body" color={colors.ink2}>
                When a seller publishes their first listing it appears here. Browsing the web market
                still works — this app reads the same catalogue.
              </Text>
            </View>
          </Card>
        )}
      </View>

      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Button label="Saved" tone="secondary" onPress={() => router.push("/saved")} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label="Selling"
            tone="secondary"
            onPress={() => router.push(user ? "/vendor" : "/sign-in")}
          />
        </View>
      </View>

      <Text variant="tiny" color={colors.muted}>
        Bizz never holds your money. You agree the price in the chat and pay the seller directly.
      </Text>
    </Screen>
  );
}

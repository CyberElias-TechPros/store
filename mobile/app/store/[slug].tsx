import { useCallback, useEffect, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Linking, View } from "react-native";
import { api, type StoreResponse } from "~/api";
import { colors, spacing } from "~/theme";
import { Badge, Button, Card, ErrorState, Loading, Screen, Text, TileGrid } from "~/ui";

/** One shop: what it sells, where it is, and how delivery works. */
export default function StoreScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [data, setData] = useState<StoreResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      setData(await api.store(slug));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That shop did not load.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const store = data?.store;

  return (
    <Screen>
      <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
        ← Back
      </Text>
      {loading ? <Loading label="Opening the shop…" /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {store ? (
        <>
          <View style={{ gap: spacing.xs }}>
            <Text variant="h1">{store.title}</Text>
            <Text variant="body" color={colors.ink2}>
              {[store.address, store.city, store.state].filter(Boolean).join(" · ") || "Nigeria"}
            </Text>
            <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
              <Badge
                label={`${store.productCount} listing${store.productCount === 1 ? "" : "s"}`}
              />
              {store.isVerified ? <Badge label="Verified" tone="good" /> : null}
              {store.delivery ? <Badge label={store.delivery.headline} /> : null}
            </View>
          </View>

          {store.description ? (
            <Card>
              <Text variant="body" color={colors.ink2}>
                {store.description}
              </Text>
            </Card>
          ) : null}

          <Button
            label="Open the shop on the website"
            tone="secondary"
            onPress={() => void Linking.openURL(store.webUrl)}
          />

          {data && data.products.length > 0 ? (
            <View style={{ gap: spacing.md }}>
              <Text variant="h2">In this shop</Text>
              <TileGrid
                products={data.products}
                onOpen={(next) =>
                  router.push({ pathname: "/product/[slug]", params: { slug: next } })
                }
              />
            </View>
          ) : (
            <Card>
              <Text variant="body" color={colors.ink2}>
                This shop has no live listings right now.
              </Text>
            </Card>
          )}
        </>
      ) : null}
    </Screen>
  );
}

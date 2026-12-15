import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Linking, ScrollView, View } from "react-native";
import { Image } from "expo-image";
import { api, type ProductDetail, type ProductDetailResponse, type ProductVariant } from "~/api";
import { colors, radius, spacing } from "~/theme";
import { Badge, Button, Card, Divider, ErrorState, Loading, Screen, Text, TileGrid } from "~/ui";
import { isSaved, toggleSaved } from "~/saved";

/**
 * The listing, and the chat that closes the sale.
 *
 * The WhatsApp button opens `product.whatsapp.url`, which the server has already
 * minted as a tracked link (or a plain wa.me link when tracking is unavailable).
 * The app never builds that URL itself: the message text, the price quoted inside
 * it and the attribution all have one author.
 *
 * Variant handling is deliberately the simple, correct version: the server has
 * already resolved each combination against stock, so this screen only picks one
 * and reports whether it is available. It never recomputes "sold out".
 */
export default function ProductScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.product(slug);
      setData(result);
      // Count the open once, and only after the listing actually resolved.
      void api.viewed(result.product.id);
      const firstAvailable = result.product.variants.find((variant) => variant.available);
      setSelectedVariant(firstAvailable ?? result.product.variants[0] ?? null);
      setSaved(await isSaved(result.product.id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That listing did not load.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const product: ProductDetail | null = data?.product ?? null;

  /** Photos, largest usable first; a listing with no photo still renders. */
  const photos = useMemo(() => {
    if (!product) return [];
    const list = product.images.length > 0 ? product.images : [product.image];
    return list
      .map((image) => image.medium ?? image.large ?? image.thumb)
      .filter((url): url is string => Boolean(url));
  }, [product]);

  const optionNames = useMemo(() => {
    const names: string[] = [];
    for (const variant of product?.variants ?? []) {
      for (const option of variant.options)
        if (!names.includes(option.name)) names.push(option.name);
    }
    return names;
  }, [product]);

  const available = selectedVariant
    ? selectedVariant.available
    : product?.stockStatus === "in_stock";
  const priceLabel = selectedVariant?.priceLabel || product?.priceLabel || "";

  const openChat = async () => {
    const url = product?.whatsapp.url;
    if (!url) return;
    const supported = await Linking.canOpenURL(url).catch(() => false);
    if (supported) await Linking.openURL(url);
    else await Linking.openURL(product.webUrl);
  };

  const openWeb = async () => {
    if (product) await Linking.openURL(product.webUrl);
  };

  return (
    <Screen>
      <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
        ← Back
      </Text>

      {loading ? <Loading label="Opening the listing…" /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {product ? (
        <>
          {photos.length > 0 ? (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -spacing.lg }}
            >
              {photos.map((uri) => (
                <View key={uri} style={{ width: 340, height: 300, paddingHorizontal: spacing.xs }}>
                  <Image
                    source={{ uri }}
                    style={{ flex: 1, borderRadius: radius.lg }}
                    contentFit="cover"
                    transition={150}
                    cachePolicy="disk"
                    accessibilityIgnoresInvertColors
                  />
                </View>
              ))}
            </ScrollView>
          ) : null}

          <View style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
              {product.availabilityLabel ? (
                <Badge label={product.availabilityLabel} tone={available ? "good" : "warn"} />
              ) : null}
              {product.category?.name ? <Badge label={product.category.name} /> : null}
              {product.whatsapp.tracked ? <Badge label="Chat tracked" tone="good" /> : null}
            </View>
            <Text variant="h1">{product.name}</Text>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: spacing.sm }}>
              <Text variant="h1" color={colors.green}>
                {priceLabel}
              </Text>
              {product.compareAtPriceLabel ? (
                <Text
                  variant="small"
                  color={colors.muted}
                  style={{ textDecorationLine: "line-through" }}
                >
                  {product.compareAtPriceLabel}
                </Text>
              ) : null}
              {product.percentOff ? <Badge label={`−${product.percentOff}%`} tone="warn" /> : null}
            </View>
            <Text variant="small" color={colors.ink2}>
              {product.store.title}
              {product.store.city ? ` · ${product.store.city}` : ""}
              {product.store.state ? `, ${product.store.state}` : ""}
            </Text>
          </View>

          {optionNames.length > 0 ? (
            <Card style={{ gap: spacing.md }}>
              <Text variant="h3">Choose an option</Text>
              {optionNames.map((name) => {
                const values: string[] = [];
                for (const variant of product.variants) {
                  for (const option of variant.options) {
                    if (option.name === name && !values.includes(option.value))
                      values.push(option.value);
                  }
                }
                const current = selectedVariant?.options.find(
                  (option) => option.name === name,
                )?.value;
                return (
                  <View key={name} style={{ gap: spacing.sm }}>
                    <Text variant="small" color={colors.muted}>
                      {name}
                    </Text>
                    <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
                      {values.map((value) => {
                        // The chosen combination, keeping the other options fixed.
                        const candidate =
                          product.variants.find((variant) =>
                            variant.options.every((option) =>
                              option.name === name
                                ? option.value === value
                                : option.value ===
                                  selectedVariant?.options.find(
                                    (selected) => selected.name === option.name,
                                  )?.value,
                            ),
                          ) ?? null;
                        const isSelected = current === value;
                        return (
                          <View
                            key={value}
                            style={{
                              borderRadius: radius.pill,
                              borderWidth: 1,
                              borderColor: isSelected ? colors.green : colors.line,
                              backgroundColor: isSelected
                                ? colors.greenSoft
                                : candidate?.available === false
                                  ? colors.paperDim
                                  : colors.card,
                              paddingHorizontal: spacing.md,
                              paddingVertical: spacing.sm,
                            }}
                          >
                            <Text
                              variant="small"
                              color={
                                candidate?.available === false
                                  ? colors.muted
                                  : isSelected
                                    ? colors.green
                                    : colors.ink
                              }
                              style={
                                candidate?.available === false
                                  ? { textDecorationLine: "line-through" }
                                  : undefined
                              }
                              onPress={() => {
                                if (!candidate || !candidate.available) return;
                                setSelectedVariant(candidate);
                              }}
                            >
                              {value}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </Card>
          ) : null}

          {product.details.length > 0 ? (
            <Card style={{ gap: spacing.sm }}>
              <Text variant="h3">Details</Text>
              {product.details.map((row) => (
                <View key={row.key} style={{ flexDirection: "row", gap: spacing.md }}>
                  <Text variant="small" color={colors.muted} style={{ width: 120 }}>
                    {row.label}
                  </Text>
                  <Text variant="small" style={{ flex: 1 }}>
                    {row.value}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}

          {product.description ? (
            <Card style={{ gap: spacing.sm }}>
              <Text variant="h3">About this listing</Text>
              <Text variant="body" color={colors.ink2}>
                {product.description}
              </Text>
            </Card>
          ) : null}

          <Card style={{ gap: spacing.sm }}>
            <Text variant="h3">The seller</Text>
            <Text variant="body" color={colors.ink2}>
              {product.store.title}
              {product.store.isVerified ? " · verified" : ""}
            </Text>
            {product.store.delivery ? (
              <Text variant="small" color={colors.ink2}>
                {product.store.delivery.headline}
              </Text>
            ) : null}
            <Divider />
            <Text variant="tiny" color={colors.muted}>
              Bizz does not take payment. Agree the price, the delivery and the condition in the
              chat before you pay the seller.
            </Text>
            {product.store.deliveryTerms ? (
              <Text variant="tiny" color={colors.muted}>
                Delivery: {product.store.deliveryTerms}
              </Text>
            ) : null}
            {product.store.paymentTerms ? (
              <Text variant="tiny" color={colors.muted}>
                Payment: {product.store.paymentTerms}
              </Text>
            ) : null}
          </Card>

          {data && data.related.length > 0 ? (
            <View style={{ gap: spacing.md }}>
              <Text variant="h2">More from this shop</Text>
              <TileGrid
                products={data.related}
                onOpen={(next) =>
                  router.push({ pathname: "/product/[slug]", params: { slug: next } })
                }
              />
            </View>
          ) : null}

          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button
                label={saved ? "Saved" : "Save for later"}
                tone="secondary"
                onPress={async () => {
                  if (!product) return;
                  const card = {
                    id: product.id,
                    promoted: false,
                    slug: product.slug,
                    name: product.name,
                    priceMinor: product.priceMinor,
                    currency: product.currency,
                    priceLabel: product.priceLabel,
                    stockStatus: product.stockStatus,
                    stockQuantity: product.stockQuantity,
                    compareAtPriceLabel: product.compareAtPriceLabel,
                    percentOff: product.percentOff,
                    listingType: product.listingType,
                    availabilityLabel: product.availabilityLabel,
                    ctaLabel: product.ctaLabel,
                    image: product.image,
                    store: {
                      slug: product.store.slug,
                      title: product.store.title,
                      city: product.store.city,
                      state: product.store.state,
                      country: product.store.country,
                      isVerified: product.store.isVerified,
                    },
                  };
                  const result = await toggleSaved(card);
                  setSaved(result.saved);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Saved list" tone="secondary" onPress={() => router.push("/saved")} />
            </View>
          </View>
          <Button label="Open on the website" tone="secondary" onPress={() => void openWeb()} />
        </>
      ) : null}

      {product ? (
        <View style={{ gap: spacing.sm }}>
          <Button
            label={available ? product.ctaLabel || "Chat on WhatsApp" : "Currently unavailable"}
            tone="whatsapp"
            disabled={!available || !product.whatsapp.url}
            onPress={() => void openChat()}
          />
          <Text variant="tiny" color={colors.muted}>
            {available
              ? "Opens WhatsApp with a message ready to send to the seller."
              : "This option is sold out. Pick another, or save the listing to watch for a restock."}
          </Text>
        </View>
      ) : null}
    </Screen>
  );
}

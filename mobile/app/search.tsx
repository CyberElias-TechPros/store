import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, TextInput, View } from "react-native";
import { api, type ProductCard, type ProductPage } from "~/api";
import { colors, radius, spacing, type } from "~/theme";
import { Button, EmptyState, ErrorState, Loading, Screen, Text, TileGrid } from "~/ui";

/**
 * Search, using the same parser and FTS5 index as the website.
 *
 * The filters are the ones the query understands — free text, category, city,
 * in-stock and sort — and they live in the URL (`/search?q=fish&city=Lagos`) so a
 * result is shareable and the back button behaves. Pagination is "load more"
 * rather than infinite scroll: an app that quietly appends pages makes it
 * impossible to tell whether you have seen something.
 */
export default function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    q?: string;
    category?: string;
    city?: string;
    group?: string;
  }>();

  const [text, setText] = useState(params.q ?? "");
  const [query, setQuery] = useState(params.q ?? "");
  const [city, setCity] = useState(params.city ?? "");
  const [inStock, setInStock] = useState(false);
  const [sort, setSort] = useState<"relevance" | "newest" | "price_asc" | "price_desc">(
    "relevance",
  );
  const [page, setPage] = useState<ProductPage | null>(null);
  const [items, setItems] = useState<ProductCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const result = await api.products({
          q: query,
          city,
          category: params.category ?? "",
          group: params.group ?? "",
          inStock: inStock ? "1" : "",
          sort: query || params.category ? sort : "newest",
          page: nextPage,
        });
        setPage(result);
        setItems((previous) => (nextPage === 1 ? result.items : [...previous, ...result.items]));
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "That search failed.");
      } finally {
        setLoading(false);
      }
    },
    [query, city, inStock, sort, params.category, params.group],
  );

  useEffect(() => {
    void run(1);
    // Re-running on mount and whenever the parsed filter set changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, city, inStock, sort, params.category, params.group]);

  const summary = useMemo(() => {
    if (!page) return "";
    if (!page.hasQuery && items.length === 0) return "";
    return `${page.total.toLocaleString()} ${page.total === 1 ? "result" : "results"}`;
  }, [page, items.length]);

  const canLoadMore = page ? page.page < page.pageCount : false;

  return (
    <Screen>
      <View style={{ gap: spacing.xs }}>
        <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
          ← Back
        </Text>
        <Text variant="h1">Search</Text>
        <Text variant="body" color={colors.ink2}>
          Type what you need. Sellers are in Lagos, Abuja and every state in between.
        </Text>
      </View>

      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="e.g. titus fish, iPhone 12, tailoring"
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          autoCorrect={false}
          onSubmitEditing={() => setQuery(text.trim())}
          accessibilityLabel="Search the market"
          style={{
            flex: 1,
            minHeight: 48,
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: colors.line,
            backgroundColor: colors.card,
            paddingHorizontal: spacing.lg,
            color: colors.ink,
            ...type.body,
          }}
        />
        <Button label="Go" onPress={() => setQuery(text.trim())} />
      </View>

      <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
        {(
          [
            ["In stock only", inStock, () => setInStock((value) => !value)],
            [
              "Cheapest",
              sort === "price_asc",
              () => setSort(sort === "price_asc" ? "relevance" : "price_asc"),
            ],
            [
              "Newest",
              sort === "newest",
              () => setSort(sort === "newest" ? "relevance" : "newest"),
            ],
            [city ? `City: ${city}` : "All cities", Boolean(city), () => setCity("")],
          ] as const
        ).map(([label, selected, onPress]) => (
          <Pressable
            key={label}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={{
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: selected ? colors.green : colors.line,
              backgroundColor: selected ? colors.greenSoft : colors.card,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.sm,
            }}
          >
            <Text variant="small" color={selected ? colors.green : colors.ink}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {summary ? (
        <Text variant="small" color={colors.muted}>
          {summary}
          {query ? ` for “${query}”` : ""}
        </Text>
      ) : null}

      {error ? <ErrorState message={error} onRetry={() => void run(1)} /> : null}
      {loading && items.length === 0 ? <Loading label="Searching…" /> : null}

      {!loading && !error && items.length === 0 && page ? (
        <EmptyState
          title={page.hasQuery ? "Nothing matched that" : "Nothing here yet"}
          body={
            page.hasQuery
              ? "Try fewer words, or clear the filters. If you cannot find it, the request board is where buyers ask sellers directly."
              : "The market is empty in this view. Clear the filters to see everything."
          }
          action={
            <Button
              label="Clear filters"
              tone="secondary"
              onPress={() => {
                setText("");
                setQuery("");
                setCity("");
                setInStock(false);
                setSort("relevance");
              }}
            />
          }
        />
      ) : null}

      {items.length > 0 ? (
        <TileGrid
          products={items}
          onOpen={(slug) => router.push({ pathname: "/product/[slug]", params: { slug } })}
        />
      ) : null}

      {canLoadMore ? (
        <Button
          label={loading ? "Loading…" : "Load more"}
          tone="secondary"
          loading={loading}
          onPress={() => void run((page?.page ?? 1) + 1)}
        />
      ) : null}
    </Screen>
  );
}

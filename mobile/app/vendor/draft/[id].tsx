import { useCallback, useEffect, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";
import { api, ApiError, type SeoDraft, type SeoDraftResponse, type VendorProduct } from "~/api";
import { useSession } from "~/session";
import { colors, spacing } from "~/theme";
import { Button, Card, ErrorState, Loading, Screen, Text } from "~/ui";

/**
 * "Improve this listing", on the phone — the Android half of P1.1.
 *
 * The draft is a proposal, never a publish: the seller sees the suggested title,
 * description and the questions the model could not answer, then taps Apply. The
 * apply sends `expectedUpdatedAt` from the draft response, so if the listing was
 * edited on another device in between, the server answers `409 STALE_PRODUCT` and
 * this screen explains it instead of quietly reverting the newer text.
 */
export default function DraftScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useSession();
  const [product, setProduct] = useState<VendorProduct | null>(null);
  const [draft, setDraft] = useState<SeoDraft | null>(null);
  const [generatedFor, setGeneratedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);

  const load = useCallback(async () => {
    if (!token || !id) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.myProduct(token, id);
      setProduct(result.product);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That listing did not load.");
    } finally {
      setLoading(false);
    }
  }, [token, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const generate = async () => {
    if (!token || !id) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const result: SeoDraftResponse = await api.seoDraft(token, id);
      setDraft(result.draft);
      setGeneratedFor(result.generatedFor?.updatedAt ?? null);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The draft did not arrive. Try again in a moment.",
      );
    } finally {
      setGenerating(false);
    }
  };

  const apply = async () => {
    if (!token || !id || !draft) return;
    setApplying(true);
    setError(null);
    setNotice(null);
    try {
      await api.patchProduct(token, id, {
        ...(draft.title ? { name: draft.title } : {}),
        ...(draft.description ? { description: draft.description } : {}),
        ...(generatedFor ? { expectedUpdatedAt: generatedFor } : {}),
      });
      setNotice("Applied. The listing now carries the new title and description.");
      setDraft(null);
      setGeneratedFor(null);
      await load();
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "STALE_PRODUCT") {
        setNotice(null);
        setError(
          "This listing changed after the draft was written — probably on another device. Read the current text below, then generate a fresh draft.",
        );
        await load();
      } else {
        setError(failure instanceof Error ? failure.message : "That did not save.");
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <Screen>
      <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
        ← Back
      </Text>
      <Text variant="h1">Improve this listing</Text>

      {loading && !product ? <Loading label="Opening the listing…" /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {product ? (
        <Card style={{ gap: spacing.sm }}>
          <Text variant="h3">Now</Text>
          <Text variant="body" color={colors.ink2}>
            {product.name}
          </Text>
          <Text variant="small" color={colors.muted}>
            {product.description?.trim()
              ? `${product.description.slice(0, 220)}${product.description.length > 220 ? "…" : ""}`
              : "No description yet — buyers have nothing to read."}
          </Text>
        </Card>
      ) : null}

      {notice ? (
        <Card style={{ gap: spacing.xs }}>
          <Text variant="body" color={colors.green}>
            {notice}
          </Text>
        </Card>
      ) : null}

      {!draft ? (
        <Card style={{ gap: spacing.md }}>
          <Text variant="h3">Ask for a draft</Text>
          <Text variant="body" color={colors.ink2}>
            The draft uses the facts you already gave — title, condition, price, photos. It will ask
            for anything it cannot know rather than inventing it.
          </Text>
          <Button
            label={generating ? "Writing…" : "Write a draft"}
            loading={generating}
            onPress={() => void generate()}
          />
          <Text variant="tiny" color={colors.muted}>
            Five drafts a day. Nothing is published until you tap Apply.
          </Text>
        </Card>
      ) : (
        <>
          <Card style={{ gap: spacing.sm }}>
            <Text variant="h3">Suggested title</Text>
            <Text variant="body">{draft.title ?? "No title suggested."}</Text>
          </Card>
          <Card style={{ gap: spacing.sm }}>
            <Text variant="h3">Suggested description</Text>
            <Text variant="body" color={colors.ink2}>
              {draft.description ?? "No description suggested."}
            </Text>
          </Card>
          {draft.questions.length > 0 ? (
            <Card style={{ gap: spacing.sm }}>
              <Text variant="h3">Only you can answer</Text>
              {draft.questions.map((question) => (
                <Text key={question} variant="small" color={colors.ink2}>
                  • {question}
                </Text>
              ))}
            </Card>
          ) : null}
          <Button
            label={applying ? "Applying…" : "Apply this draft"}
            loading={applying}
            onPress={() => void apply()}
          />
          <Button label="Write another" tone="secondary" onPress={() => void generate()} />
        </>
      )}

      <Text variant="tiny" color={colors.muted}>
        Drafts never add a brand, a measurement, a material or a warranty. If the wording claims
        something you did not tell us, do not apply it.
      </Text>
    </Screen>
  );
}

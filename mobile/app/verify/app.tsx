import { useEffect, useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";
import { useSession } from "~/session";
import { colors, spacing } from "~/theme";
import { Button, Card, Loading, Screen, Text } from "~/ui";

/**
 * The landing point for `https://bizz.name.ng/verify/app?token=…`.
 *
 * Android opens this app for that URL (App Link), Expo Router routes it here, and
 * the token is exchanged once. The ref guard matters: React can run an effect
 * twice in development, and a token is single-use — the second attempt would show
 * "this link has already been used" for a sign-in that actually succeeded.
 */
export default function VerifyScreen() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { exchange, user } = useSession();
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const [error, setError] = useState<string | null>(null);
  const attempted = useRef(false);

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    if (!token) {
      setState("failed");
      setError("That link is missing its token. Open the sign-in link from your email again.");
      return;
    }
    void exchange(token)
      .then(() => setState("done"))
      .catch((failure: unknown) => {
        setState("failed");
        setError(
          failure instanceof Error
            ? failure.message
            : "That link has expired or was already used. Request a new one.",
        );
      });
  }, [token, exchange]);

  return (
    <Screen>
      <Text variant="h1">Signing you in</Text>
      {state === "working" ? <Loading label="Checking the link…" /> : null}
      {state === "done" ? (
        <Card style={{ gap: spacing.md }}>
          <Text variant="h2">You are signed in</Text>
          <Text variant="body" color={colors.ink2}>
            {user?.email ? `Signed in as ${user.email}.` : "Signed in."} Your listings and shop
            settings are on the Selling screen.
          </Text>
          <Button label="Go to my shop" onPress={() => router.replace("/vendor")} />
        </Card>
      ) : null}
      {state === "failed" ? (
        <Card style={{ gap: spacing.md }}>
          <Text variant="h2">That link did not work</Text>
          <Text variant="body" color={colors.ink2}>
            {error}
          </Text>
          <Button label="Request a new link" onPress={() => router.replace("/sign-in")} />
        </Card>
      ) : null}
      <Text variant="tiny" color={colors.muted}>
        Nothing is kept from the link itself: only the session token your phone stores securely.
      </Text>
    </Screen>
  );
}

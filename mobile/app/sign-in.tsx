import { useState } from "react";
import { useRouter } from "expo-router";
import { TextInput, View } from "react-native";
import { api } from "~/api";
import { colors, radius, spacing, type } from "~/theme";
import { Button, Card, Screen, Text } from "~/ui";

/**
 * Sign-in for sellers, by email link.
 *
 * No password and no Turnstile: the mailbox is the second factor, and the server
 * rate-limits per address. The link points at `https://bizz.name.ng/verify/app`,
 * which Android hands to this app because of the App Link filter in `app.json`;
 * `app/verify/app.tsx` finishes the exchange.
 */
export default function SignInScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [devLink, setDevLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      setError("Enter the email address your shop is registered with.");
      return;
    }
    setError(null);
    setState("sending");
    try {
      const result = await api.requestMagicLink(trimmed);
      setState("sent");
      setDevLink(result.devLink ?? null);
    } catch (failure) {
      setState("idle");
      setError(failure instanceof Error ? failure.message : "We could not send that link.");
    }
  };

  return (
    <Screen>
      <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
        ← Back
      </Text>
      <Text variant="h1">Sign in</Text>
      <Text variant="body" color={colors.ink2}>
        Enter your shop's email. We send a link that signs you in — no password to remember, and
        nothing to leak if your phone is stolen.
      </Text>

      {state === "sent" ? (
        <Card style={{ gap: spacing.sm }}>
          <Text variant="h2">Check your inbox</Text>
          <Text variant="body" color={colors.ink2}>
            We sent a sign-in link to {email.trim()}. Open it on this phone and the app will finish
            signing you in.
          </Text>
          {devLink ? (
            <Text
              variant="small"
              color={colors.green}
              onPress={() =>
                router.push({
                  pathname: "/verify/app",
                  params: { token: new URL(devLink).searchParams.get("token") ?? "" },
                })
              }
            >
              Development link: open it now
            </Text>
          ) : null}
          <Button label="Use a different email" tone="secondary" onPress={() => setState("idle")} />
        </Card>
      ) : (
        <Card style={{ gap: spacing.md }}>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.muted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            accessibilityLabel="Email address"
            style={{
              minHeight: 48,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.paper,
              paddingHorizontal: spacing.lg,
              color: colors.ink,
              ...type.body,
            }}
          />
          {error ? (
            <Text variant="small" color={colors.clayInk}>
              {error}
            </Text>
          ) : null}
          <Button
            label="Send me a sign-in link"
            loading={state === "sending"}
            onPress={() => void submit()}
          />
        </Card>
      )}

      <Text variant="tiny" color={colors.muted}>
        Only sellers sign in. Buying needs no account: open a listing and chat to the seller on
        WhatsApp.
      </Text>
    </Screen>
  );
}

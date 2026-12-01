import { Alert, Box, Button, Container, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useToast } from "~/ui/components/Toast";

export const meta: MetaFunction = () => [{ title: "Sign in — Store" }];

export async function loader({ request }: LoaderFunctionArgs) {
  // Set by the settings page after a successful account deletion, so the person
  // is told it worked instead of being dropped on a form and left wondering.
  return { accountDeleted: new URL(request.url).searchParams.get("deleted") === "1" };
}

type Config = { turnstileSiteKey: string | null; devLinks: boolean };

export default function Login() {
  const { accountDeleted } = useLoaderData<typeof loader>();
  const { show } = useToast();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function requestLink(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const configRes = await fetch("/api/v1/auth/config");
      const config = (await configRes.json()) as { success: true; data: Config };
      const payload: Record<string, unknown> = { email };
      // Turnstile widget wiring arrives when the site key is configured (M5).
      if (config.data.turnstileSiteKey && window.turnstile) {
        payload.turnstileToken = window.turnstile.getResponse();
      }
      const res = await fetch("/api/v1/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as
        | { success: true; data: { devLink?: string } }
        | { success: false; error: { message: string } };
      if (!body.success) {
        setError(body.error.message ?? "Could not send the link.");
        return;
      }
      setSent(true);
      setDevLink(body.data.devLink ?? null);
      show("Sign-in link sent");
    } catch {
      setError("Network error — try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Container maxWidth="xs" sx={{ py: { xs: 6, md: 12 } }}>
      <Stack spacing={3}>
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 800, letterSpacing: -1 }}>
            Sign in
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            We&apos;ll email you a one-time link — no password to remember.
          </Typography>
        </Box>

        {accountDeleted ? (
          <Alert severity="success">
            Your account, store and listings have been deleted. If you change your mind you can
            start again with a new store at any time.
          </Alert>
        ) : null}

        {sent ? (
          <Stack spacing={2}>
            <Alert severity="success">
              Check <strong>{email}</strong> for your sign-in link.
            </Alert>
            {devLink ? (
              <Alert severity="info">
                Development mode — <a href={devLink}>click here to sign in now</a>.
              </Alert>
            ) : null}
            <Button variant="text" onClick={() => setSent(false)}>
              Use a different email
            </Button>
          </Stack>
        ) : (
          <Box component="form" onSubmit={requestLink} noValidate>
            <Stack spacing={2}>
              {error ? <Alert severity="error">{error}</Alert> : null}
              <TextField
                label="Email address"
                type="email"
                required
                fullWidth
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={sending || email.trim().length < 3}
                fullWidth
              >
                {sending ? "Sending…" : "Email me a sign-in link"}
              </Button>
            </Stack>
          </Box>
        )}
      </Stack>
    </Container>
  );
}

declare global {
  interface Window {
    turnstile?: { getResponse: () => string | undefined };
  }
}

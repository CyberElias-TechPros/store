import { Box, Button, Container, Stack, Typography } from "@mui/material";
import { Form, Link as RouterLink } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { POLICY_INDEX } from "~/modules/content/policy-index";

/** Compact search box; shared by the header and the homepage hero. */
export function SearchForm({
  initialQuery,
  initialCity,
  cities,
  autoFocus,
  size = "small",
  action = "/",
}: {
  initialQuery?: string;
  initialCity?: string;
  cities?: Array<{ city: string; count: number }>;
  autoFocus?: boolean;
  size?: "small" | "large";
  /** Where the query submits — category pages keep their own scope. */
  action?: string;
}) {
  return (
    <Form method="get" action={action} style={{ width: "100%" }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <Box
          component="input"
          type="search"
          name="q"
          defaultValue={initialQuery ?? ""}
          placeholder="Search handbags, phones, shoes…"
          aria-label="Search products"
          autoFocus={autoFocus}
          sx={{
            flexGrow: 1,
            minWidth: 0,
            px: 1.5,
            py: size === "large" ? 1.5 : 1,
            borderRadius: 2,
            border: 1,
            borderColor: "divider",
            font: "inherit",
            fontSize: size === "large" ? 16 : 14,
            bgcolor: "background.paper",
            "&:focus": {
              outline: "2px solid",
              outlineColor: "primary.main",
              outlineOffset: -1,
            },
          }}
        />
        {cities && cities.length > 0 ? (
          <Box
            component="select"
            name="city"
            defaultValue={initialCity ?? ""}
            aria-label="Filter by city"
            sx={{
              px: 1.5,
              py: size === "large" ? 1.5 : 1,
              borderRadius: 2,
              border: 1,
              borderColor: "divider",
              font: "inherit",
              fontSize: size === "large" ? 16 : 14,
              bgcolor: "background.paper",
              color: "text.primary",
            }}
          >
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c.city} value={c.city}>
                {c.city}
              </option>
            ))}
          </Box>
        ) : null}
        <Button
          type="submit"
          variant="contained"
          size={size === "large" ? "large" : "medium"}
          sx={{ flexShrink: 0 }}
        >
          Search
        </Button>
      </Stack>
    </Form>
  );
}

/**
 * Shared chrome for every public page. Kept deliberately small: it sits above
 * the LCP element on product pages, so it must not compete for bandwidth.
 */
export function SiteHeader({
  initialQuery,
  hideSearch,
}: {
  initialQuery?: string;
  /** The homepage renders its own larger search form. */
  hideSearch?: boolean;
}) {
  return (
    <Box
      component="header"
      sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}
    >
      <Container maxWidth="lg">
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          sx={{ alignItems: { sm: "center" }, py: 1.25 }}
        >
          <Typography
            component={RouterLink}
            to="/"
            variant="h6"
            sx={{
              fontWeight: 800,
              letterSpacing: -0.5,
              color: "text.primary",
              textDecoration: "none",
              flexShrink: 0,
            }}
          >
            {BRAND_NAME}
            <Box component="span" sx={{ color: "primary.main" }}>
              .
            </Box>
          </Typography>

          {hideSearch ? (
            <Box sx={{ flexGrow: 1 }} />
          ) : (
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <SearchForm initialQuery={initialQuery} />
            </Box>
          )}

          <Button
            component={RouterLink}
            to="/login"
            variant="contained"
            size="small"
            sx={{ flexShrink: 0 }}
          >
            Open your store
          </Button>
        </Stack>
      </Container>
    </Box>
  );
}

export function SiteFooter() {
  return (
    <Box component="footer" sx={{ borderTop: 1, borderColor: "divider", py: 3, mt: 6 }}>
      <Container maxWidth="lg">
        <Stack spacing={1.5} sx={{ alignItems: "center" }}>
          {/* A marketplace asking strangers to message each other has to be able
              to point at its rules from every page, so these are in the footer
              rather than on a page nobody navigates to. */}
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", justifyContent: "center" }}>
            {POLICY_INDEX.map((policy) => (
              <Typography key={policy.slug} variant="body2" component="span">
                <RouterLink to={policy.path}>{policy.shortTitle}</RouterLink>
              </Typography>
            ))}
          </Stack>
          <Typography variant="body2" color="text.secondary" align="center">
            {BRAND_NAME} · merchants publish once · customers enquire on WhatsApp
          </Typography>
        </Stack>
      </Container>
    </Box>
  );
}

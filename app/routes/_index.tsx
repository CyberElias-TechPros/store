import { Box, Button, Chip, Container, Stack, TextField, Typography } from "@mui/material";
import type { MetaFunction } from "react-router";

export const meta: MetaFunction = () => [
  { title: "Store — permanent online shops for WhatsApp sellers" },
  {
    name: "description",
    content:
      "Discover products from WhatsApp vendors with permanent online stores. Post once, sell continuously.",
  },
];

const CATEGORY_CHIPS = [
  "Fashion",
  "Electronics",
  "Beauty",
  "Furniture",
  "Food",
  "Crafts",
  "Sports",
  "Books",
];

export default function Home() {
  return (
    <Box component="main" sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Box component="header" sx={{ borderBottom: 1, borderColor: "divider", py: 1.5 }}>
        <Container maxWidth="lg">
          <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
            <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: -0.5 }}>
              Store
              <Box component="span" sx={{ color: "primary.main" }}>
                .
              </Box>
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button variant="text" disabled>
                Sign in
              </Button>
              <Button variant="contained" disabled>
                Open your store
              </Button>
            </Stack>
          </Stack>
        </Container>
      </Box>

      <Container maxWidth="md" sx={{ flexGrow: 1, textAlign: "center", py: { xs: 6, md: 10 } }}>
        <Typography variant="overline" color="text.secondary">
          WhatsApp-first marketplace
        </Typography>
        <Typography
          variant="h2"
          sx={{
            fontWeight: 800,
            letterSpacing: -1.5,
            mt: 1,
            fontSize: { xs: "2.25rem", md: "3.25rem" },
          }}
        >
          Post once. Sell on WhatsApp forever.
        </Typography>
        <Typography variant="h6" color="text.secondary" sx={{ mt: 2, fontWeight: 400 }}>
          Permanent online stores for WhatsApp vendors — no more reposting your catalogue every 24
          hours.
        </Typography>

        <TextField
          fullWidth
          disabled
          placeholder="Search handbags, phones, shoes…"
          sx={{ mt: 5, textAlign: "left" }}
          slotProps={{
            input: { readOnly: true },
          }}
        />
        <Typography variant="caption" color="text.disabled" sx={{ display: "block", mt: 1 }}>
          Search arrives in milestone 4
        </Typography>

        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ justifyContent: "center", flexWrap: "wrap", mt: 4 }}
        >
          {CATEGORY_CHIPS.map((name) => (
            <Chip key={name} label={name} variant="outlined" />
          ))}
        </Stack>
      </Container>

      <Box component="footer" sx={{ borderTop: 1, borderColor: "divider", py: 3 }}>
        <Container maxWidth="lg">
          <Typography variant="body2" color="text.secondary" align="center">
            v1 MVP · merchants publish once · customers enquire on WhatsApp
          </Typography>
        </Container>
      </Box>
    </Box>
  );
}

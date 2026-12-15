/**
 * The brand, as numbers the app can use.
 *
 * These are the same tokens as `app/app.css` — paper, ink, the deep trust green,
 * and the WhatsApp green used *only* for WhatsApp. That distinction matters more
 * on a phone than on the web: a green button that navigates inside the app reads
 * as "this opens WhatsApp" and then does not, which is the exact confusion the
 * web design system forbids in its comments.
 */

export const colors = {
  paper: "#fbf9f6",
  paperDim: "#efeeeb",
  card: "#ffffff",
  line: "#e1ded8",
  ink: "#131b2e",
  ink2: "#33584a",
  muted: "#566d61",
  green: "#003b1b",
  greenDeep: "#002b13",
  greenSoft: "#e2efe8",
  wa: "#25d366",
  waInk: "#073b2c",
  clay: "#d4502e",
  clayInk: "#a03c22",
  claySoft: "#f8ddd4",
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;

export const type = {
  h1: { fontSize: 26, fontWeight: "800" as const, letterSpacing: -0.4 },
  h2: { fontSize: 20, fontWeight: "700" as const, letterSpacing: -0.2 },
  h3: { fontSize: 16, fontWeight: "700" as const },
  body: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 19 },
  tiny: { fontSize: 12, lineHeight: 16 },
} as const;

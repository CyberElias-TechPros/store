import {
  Alert,
  Box,
  Container,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "react-router";
import {
  parseInlineLinks,
  REVIEW_BANNER,
  type Policy,
  type PolicyBlock,
} from "~/modules/content/policy";
import { SiteFooter, SiteHeader } from "./SiteHeader";

/**
 * Shared renderer for the four policy pages.
 *
 * The copy lives in `src/modules/content/policies/` as data, which keeps the
 * claims it makes testable; this file only turns that data into markup. Two
 * details are load-bearing for a page that is meant to be *read*: the prose is
 * set in a narrow measure so a long line does not become unreadable on a phone,
 * and tables degrade to a horizontal scroll rather than squeezing their cells,
 * because the prohibited-items table is wide and it is the one merchants actually
 * consult.
 */

/** Prose with `[[label|/path]]` tokens turned into real links. */
function RichText({ text }: { text: string }) {
  const parts = parseInlineLinks(text);
  return (
    <>
      {parts.map((part, index) =>
        part.kind === "link" ? (
          <RouterLink key={`${part.href}-${index}`} to={part.href}>
            {part.label}
          </RouterLink>
        ) : (
          <span key={`t-${index}`}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: PolicyBlock }) {
  if (block.kind === "paragraph") {
    return (
      <Typography variant="body1" sx={{ mb: 2, maxWidth: "70ch" }}>
        <RichText text={block.text} />
      </Typography>
    );
  }

  if (block.kind === "note") {
    return (
      <Alert severity="info" sx={{ mb: 2, maxWidth: "70ch" }}>
        <Typography variant="body2">
          <RichText text={block.text} />
        </Typography>
      </Alert>
    );
  }

  if (block.kind === "list") {
    return (
      <Box component="ul" sx={{ m: 0, mb: 2, pl: 3, maxWidth: "70ch" }}>
        {block.items.map((item) => (
          <Typography key={item.slice(0, 48)} component="li" variant="body1" sx={{ mb: 1 }}>
            <RichText text={item} />
          </Typography>
        ))}
      </Box>
    );
  }

  // A policy table is prose in a grid: it has to stay readable, so it scrolls
  // rather than crushing its columns.
  return (
    <Box sx={{ mb: 2, overflowX: "auto", maxWidth: "100%" }}>
      <Table size="small" sx={{ minWidth: 520 }}>
        <TableHead>
          <TableRow>
            {block.head.map((cell) => (
              <TableCell key={cell} component="th" scope="col" sx={{ fontWeight: 700 }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  <RichText text={cell} />
                </Typography>
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {block.rows.map((row) => (
            <TableRow key={row[0]?.slice(0, 48)}>
              {row.map((cell, index) => (
                <TableCell key={`${index}-${cell.slice(0, 32)}`} valign="top">
                  <Typography variant="body2">
                    <RichText text={cell} />
                  </Typography>
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

export function PolicyPage({ policy }: { policy: Policy }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <SiteHeader />
      <Container maxWidth="md" sx={{ flexGrow: 1, py: { xs: 3, sm: 4 } }}>
        <Stack spacing={2}>
          <Typography component="h1" variant="h4">
            {policy.title}
          </Typography>

          <Typography variant="body2" color="text.secondary">
            {policy.status === "approved" && policy.effectiveDate
              ? `Effective ${policy.effectiveDate}`
              : "Not yet in force — see the notice below"}
          </Typography>

          {policy.status === "draft" ? <Alert severity="warning">{REVIEW_BANNER}</Alert> : null}

          {policy.sections.map((section) => (
            <Box key={section.heading} component="section" sx={{ mt: 3 }}>
              <Typography component="h2" variant="h6" sx={{ mb: 1.5 }}>
                {section.heading}
              </Typography>
              {section.blocks.map((block, index) => (
                <Block key={`${section.heading}-${index}`} block={block} />
              ))}
            </Box>
          ))}
        </Stack>
      </Container>
      <SiteFooter />
    </Box>
  );
}

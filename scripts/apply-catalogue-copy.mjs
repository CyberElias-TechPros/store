// Node 22.18+. Dry-run by default; requires authorized access to the target DB.
import { createClient } from "@libsql/client";
import {
  catalogueReviewedEdits,
  hasReviewedCatalogueCopy,
} from "../src/modules/seo/catalogue-copy.ts";

const mode = process.argv.slice(2);
if (mode.length > 1 || (mode.length === 1 && mode[0] !== "--apply")) {
  throw new Error("Usage: node scripts/apply-catalogue-copy.mjs [--apply]");
}
const apply = mode[0] === "--apply";
const url = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;
if (!url || (!url.startsWith("file:") && !(url.startsWith("libsql://") && authToken))) {
  throw new Error("Set the authorized TURSO_DATABASE_URL and, for hosted Turso, TURSO_AUTH_TOKEN.");
}
const client = createClient({ url, authToken });
const edits = [];
const leadImage =
  "(SELECT pi.r2_key FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1)";
try {
  for (const review of catalogueReviewedEdits()) {
    const { rows } = await client.execute({
      sql: `SELECT p.id, p.name, p.description, p.updated_at, ${leadImage} AS image_key FROM products p
        JOIN stores s ON p.store_id = s.id WHERE p.slug = ? AND s.slug = ?
          AND p.status = 'published' AND s.status = 'published'`,
      args: [review.slug, review.storeSlug],
    });
    const current = rows[0];
    if (
      !current ||
      typeof current.name !== "string" ||
      (current.description !== null && typeof current.description !== "string") ||
      !review.displayDescription ||
      !hasReviewedCatalogueCopy({
        ...review,
        name: current.name,
        description: current.description,
        imageKey: typeof current.image_key === "string" ? current.image_key : null,
      }) ||
      (current.name === review.displayName && current.description === review.displayDescription)
    ) {
      console.log(`Skipped /product/${review.slug} (already applied, not live or changed)`);
      continue;
    }
    console.log(
      `${apply ? "Queued" : "Would update"} /product/${review.slug}: ${current.name} → ${review.displayName}`,
    );
    edits.push({
      sql: `UPDATE products AS p SET name = ?, description = ?, updated_at = ?
        WHERE id = ? AND slug = ? AND status = 'published' AND name = ? AND description IS ? AND updated_at IS ?
          AND ${leadImage} IS ? AND EXISTS (SELECT 1 FROM stores WHERE id = p.store_id AND slug = ? AND status = 'published')`,
      args: [
        review.displayName,
        review.displayDescription,
        Date.now(),
        current.id,
        review.slug,
        current.name,
        current.description,
        current.updated_at,
        current.image_key,
        review.storeSlug,
      ],
    });
  }
  if (!apply || !edits.length) {
    console.log(`${edits.length} matching listings; no database writes made.`);
  } else {
    const tx = await client.transaction("write");
    try {
      for (const edit of edits) {
        const result = await tx.execute(edit);
        if (result.rowsAffected !== 1)
          throw new Error("A listing changed during review; no edits applied. Re-run dry-run.");
      }
      await tx.commit();
      console.log(
        `Updated ${edits.length} listings in the database (including existing full-text search triggers).`,
      );
    } finally {
      if (!tx.closed) await tx.rollback();
    }
  }
} finally {
  client.close();
}

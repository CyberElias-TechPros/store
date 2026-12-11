# Turso and media recovery drill

The Vercel production site uses Turso and an R2 bucket. The GitHub D1 backup
workflow does **not** protect either of these resources. `/healthz` proves
configuration and reachability, not that recent backups are usable. For *which*
database production actually uses and which command targets it, read
[`production-database.md`](./production-database.md) first — the D1 binding in
`wrangler.toml` is local-only.

1. **Capture.** Use the Turso backup/export mechanism for the actual database.
   Record the backup ID and UTC recovery point, then obtain a consistent standalone
   SQLite snapshot (not a running database file copied without its WAL). If the
   provider exports SQL, import into an isolated SQLite file using the provider's
   restore procedure, then record the verified SQLite artifact. Capture all R2
   objects at a compatible recovery point with a read-only bucket credential;
   preserve keys and content types. Plan retention and a separate encrypted copy.
2. **Record.** On a secured machine outside the source checkout, use a private
   working directory. With Node 22.18 or newer, run from this checkout:

   ```sh
   npm run recovery:inventory -- record "$SNAPSHOT" "$MEDIA_COPY" "$MANIFEST"
   ```

   The command inventories store logos and stored product photos referenced by
   the database, runs SQLite checks, and records hashes for the DB and the
   referenced files. The inventory is not a bucket export or a signature. Keep
   it with the encrypted backup and never upload it, plaintext data or private
   object keys to GitHub, shared CI logs or chat. External photo URLs are counted
   but cannot be recovered from the R2 copy. Retain the entire media export,
   including objects not yet attached to listings.
3. **Recover.** Retrieve and decrypt in a new private location. Run the same
   command with `verify` against the recovered artifact and original inventory.
   It must reject missing or modified files. Restore into a new **isolated**
   Turso database and a separate recovery bucket; compare counts, check
   representative listings, thumbnails and full images, test search and settings,
   and verify media content types. Use synthetic test identities. Do not enable
   outbound mail, payments, push or analytics jobs against an unsanitized copy
   of production data. Never attach the copy to an unprotected preview.
4. **Rehearse the upgrade.** Apply the candidate migrations to the isolated DB
   before the deployment. Run the browser and signed Android release checks in
   `release-readiness.md`. Record backup age (RPO), elapsed restore time (RTO),
   deployment revision and owner in the private change record.
5. **Promote separately.** Under an approved release, verify the latest backup
   again, apply the candidate revision's `db:migrate:turso` and `db:seed:turso`
   against the intended production database, then promote the compatible app.
   The manual **Turso DB Migrate** workflow is production-only and takes a
   non-secret backup/drill reference. Configure a protected `production` GitHub
   environment with its own secrets and require reviewer approval. When an app
   change needs new migrations, verify they are applied before merging the app
   changes to the auto-deploying production branch.
   Roll back the app first; replacing production data is a separate incident
   decision and needs explicit approval.

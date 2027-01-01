# D1 metadata index

**Planned.** The current library works without D1. This design adds exhaustive lists, counts and date filters while keeping R2 as the source of truth. AI Search continues to find relevant passages. The two indexes can finish updating at different times.

## 1. Define one row per note

Use the existing account, bucket and configured prefix. Index Markdown entries only. Skip templates, hidden files and non-note assets. Include untyped notes and flag incomplete metadata for review. Keep separate keys for separate notes even when they cite the same artifact. Counts represent notes, not unique applications.

```sql
CREATE TABLE entries (
    r2_key TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    type TEXT,
    organization TEXT,
    position TEXT,
    created_at TEXT,
    updated_at TEXT,
    metadata TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata)),
    content_hash TEXT NOT NULL
);

CREATE INDEX idx_created_at ON entries(created_at);
CREATE INDEX idx_type_created_at ON entries(type, created_at);
CREATE INDEX idx_organization ON entries(organization);
```

Use the filename stem as the title. Trim empty properties to NULL. Store only additional query-relevant fields in JSON, starting with tags. Leave status, date provenance, private source links and the note body in R2. Hash the UTF-8 Markdown body with SHA-256 after removing YAML frontmatter and normalizing line endings. Preserve meaningful whitespace.

## 2. Resolve artifact dates

Keep exact timestamps in UTC ISO 8601 and day-only values as YYYY-MM-DD. Never invent a time. Calendar filters use UTC days and an exclusive upper bound. Preserve original precision and offsets in the source note.

| Case | created_at | Initial updated_at |
| --- | --- | --- |
| Historical import | Verified artifact_created_at, or a verified legacy source creation field | Verified original modification timestamp, such as source_modified or source_last_edited |
| Original work written in the vault | YAML created | YAML updated if it reflects content edits |
| Missing or conflicting evidence | NULL for the uncertain field | NULL for the uncertain field |

An explicit null artifact date stays null. Identify legacy imports from import markers, source fields and the reviewed backfill inventory. Never infer creation from a filename, sync time, upload, submission or publication. Do not treat a later metadata migration as an edit. Flag dates that contradict each other. Update the import instructions to capture original creation and modification evidence separately from vault dates.

On subsequent events, refresh the descriptive fields. Preserve updated_at when the body hash matches. When it changes, use a trustworthy edit time for that version, falling back to the observed R2 write time as an approximation. Preserve the previous value on retries. A hash cannot reconstruct edits from before the first snapshot. Track verified historical corrections separately during reconciliation.

## 3. Build and test the indexer

1. Add a versioned D1 migration, a queue consumer Worker, shared parser and dry-run reconciliation command. Make resource bindings configurable and keep credentials outside Git.
2. Configure [R2 notifications](https://developers.cloudflare.com/r2/buckets/event-notifications/) for creates, overwrites and deletes under the vault prefix. The consumer reads the current R2 object for each key. A confirmed absence removes its row. Retry read failures without deleting anything.
3. Serialize initial writes per key. Recheck the object version after writing and retry if it changed. Design for [duplicate deliveries](https://developers.cloudflare.com/queues/reference/delivery-guarantees/). Route persistent failures to a dead-letter queue. Report counts and error categories without logging private content.
4. Treat renames as removal plus creation. Carry dates across verified moves using the old row and a unique matching body hash before pruning. If the match is ambiguous, report it for review. Never merge notes solely by hash.
5. Test with fictional notes covering missing YAML, invalid dates, original imports, duplicate content, metadata-only edits, real edits, retries, out-of-order events, renames, deletes and date boundaries. Confirm existing vault tests pass.

## 4. Backfill and deploy

- Verify account permissions, usage limits and costs before provisioning. Test with an isolated bucket and D1 database first. Bind the consumer to R2 and D1 without a public HTTP endpoint.
- Enable event capture before scanning. Pause consumption during the initial scan. Page through R2 and dry-run the parser. Review counts, exclusions, unknown dates, conflicts and parse failures. Never write back to Markdown during indexing.
- Apply the migration and upsert eligible notes in bounded batches. Drain queued events, then compare the complete R2 key set, body hashes and dates against D1. Run a second pass to confirm idempotence. Only prune stale rows after a successful complete scan and a fresh absence check.
- Schedule reconciliation and monitor queue age, failures and missing rows. Keep a recoverable private D1 snapshot before rebuilds because post-import edit history may exist only in D1.

## 5. Connect retrieval and release

Add optional D1 configuration to the installer and skill. Use authenticated Cloudflare MCP for read-only, parameterized queries. Fetch selected documents from private R2 by key. For combined requests, constrain the candidate set by SQL, then check passage matches against those keys. Use direct document reads when exhaustive coverage is required. Report unknown dates separately. Never present a ranked search result as a complete list.

```sql
SELECT r2_key, title, created_at
FROM entries
WHERE created_at >= ?1 AND created_at < ?2
ORDER BY created_at, r2_key;
```

Verify MCP access with a known date range, a count and a full note retrieval. Test with D1 disabled. Update the README, setup guide, editable diagram, PNG, agent instructions and skill references to indicate availability only after verification.

**Rollback.** Disable D1 routing first. Pause the consumer and remove its event rules if needed. Leave R2, Obsidian and AI Search intact. Retain the index and pending events for diagnosis. Restore the snapshot and reconcile against current R2 before re-enabling queries.

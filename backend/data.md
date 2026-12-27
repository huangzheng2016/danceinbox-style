# Data and Cache Conventions

Rules for every service touching SQL, object storage, or cache. Copy `biz/service/example` for structure.

## Queries

Use only the generated, typed query layer:

```go
e := s.q.Example
row, err := e.WithContext(ctx).Where(e.ID.Eq(id), e.Status.Eq(model.StatusEnabled)).First()
```

- No string conditions (`Where("name = ?", v)`), raw SQL, or `map[string]any` updates in services. Dialect-specific or aggregate queries live in typed helpers under `biz/dal/db`.
- Always pass `WithContext(ctx)` (use `context.WithoutCancel(ctx)` for detached post-request work, never bare `context.Background()` in request paths).
- Literal text search: `db.Contains(field, s)`. Pagination: `db.Page(page, size)` + `FindByPage` (filter in `Where`, never post-filter). Sorting: `db.Order(sort, allowed)` on indexed columns.
- Time filters are half-open `[from, to)` in unix seconds (`0` = unbounded). Chunk caller-controlled `IN` lists (~500 IDs/query). Batch-load related names once per response (`ownerNames`), never N+1.
- Translate `gorm.ErrRecordNotFound` -> `errs.NotFound` and `gorm.ErrDuplicatedKey` -> `errs.Conflict` inside services; GORM errors never cross service boundaries.

## Writes & transactions

- **Zero-safe updates:** always use `UpdateSimple(field.Value(v), ...)` (never `Updates(&model.X{...})`, which skips zero values). Check existence via `s.Get` rather than `RowsAffected` on plain updates.
- **State transitions (CAS):** encode preconditions in `Where` and handle `RowsAffected == 0` as already-done or `errs.Conflict` — never read-then-write for state changes, claims, or quotas.
- **Atomic counters & optimistic locking:** use `e.Count.Add(1)` and a `Version int64` column in `Where` (`0` rows -> `errs.Conflict("数据已被修改，请刷新后重试")`).
- **Batch operations:** cap at 100 IDs in IDL, apply state rules in `Where`, and return `done` + `skipped` counts.
- **Transactions:** use `s.q.Transaction(func(tx *query.Query) error { ... })`, lock rows in deterministic ID order, and never hold an open DB transaction across HTTP/LLM calls or long loops.

## Deletes & schema migrations

- Hard delete by default; if soft delete (`gorm.DeletedAt`) is required, include `deleted_at` in unique indexes (or PostgreSQL `WHERE deleted_at IS NULL` partial unique index) and keep `Unscoped()` out of services. Never delete decision/approval records; transition their state instead.
- `AutoMigrate` handles additive changes only. Renames, type changes, `NOT NULL` on populated columns, and backfills follow expand -> backfill -> switch -> contract across separate releases. Omit explicit `type:` tags on auto-increment primary keys so MySQL/PostgreSQL/SQLite all work.

## High-volume traces, streams & async jobs

- **Batch writes & cursors:** coalesce streaming deltas (flush every ~250–500ms, ≥ 4 KiB, or on structural events) and advance remote sync cursors once per fetched page via CAS `UpdateSimple`.
- **UTF-8 safe truncation:** before storing bounded text in SQL, run `strings.ToValidUTF8(s, "")` and walk back to `utf8.RuneStart` — never byte-slice `s[:max]` (avoids PostgreSQL `SQLSTATE 22021`). Offload oversized raw blobs to object storage.
- **Bounded retention pruning:** every append-only event/trace table ships with a retention window and advisory-locked batched pruner (`LIMIT 5000`, `MaxRowsPerSweep`, guarding active parent runs with `EXISTS`).
- **Dual-axis job circuit breakers:** bound retryable async jobs on both `MaxAttempts` and `MaxJobAge`, checked at both `ClaimNext` and `MarkRetry`, so poisoned jobs fail deterministically instead of looping forever.
- **Self-healing immutable snapshots:** lazily materialize missing version snapshots only when `current.Version == requestedVersion` using `ON CONFLICT DO NOTHING`.

## PostgreSQL production guardrails

- **Separate runtime vs migration timeouts:** inject `statement_timeout=60000` and `idle_in_transaction_session_timeout=30000` in runtime DSNs; run migrations via a dedicated DSN/initContainer with `statement_timeout=900000` and bounded `lock_timeout=10000..60000`.
- **Startup retry:** retry initial DB connect with bounded exponential backoff so pods survive transient DB restarts without crash-looping.
- **Self-healing online indexes:** under `pg_advisory_xact_lock`, verify `pg_index.indisvalid`/`indisready` and index expressions; drop and recreate invalid/drifted indexes cleanly (`DROP INDEX CONCURRENTLY` outside transactions).
- **High-churn tables:** tune `fillfactor` (`50–80`) and tighter `autovacuum_vacuum_scale_factor` (`0.01–0.05`) on hot state/run tables to preserve HOT updates and prevent dead-tuple bloat.

## Object storage (S3-compatible)

Stateless services store attachments and large artifacts in S3-compatible object storage (MinIO, SeaweedFS, cloud S3) rather than local pod disks:
- **AWS SDK v2 compatibility:** set `UsePathStyle = true` and `RequestChecksumCalculationWhenRequired` / `ResponseChecksumValidationWhenRequired` for non-AWS S3 implementations.
- **Isolation:** allocate one bucket and AccessKey per service (cross-bucket 403), store S3 credentials in a Kubernetes `Secret` (never a `ConfigMap`), and never mix business attachments with untrusted sandbox/runner buckets.
- **Safe streaming:** stream multipart uploads without buffering in RAM; support `ETag` (`304`) and `Range` (`206`) on downloads with `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment` for user uploads. Protect stateful storage PVs with `ReclaimPolicy: Retain`.

## Cache

All cache access goes through `cache.Cache` (Redis in full profile, in-process in lite); nothing outside `biz/extension/cache` imports Redis.
- Cache only expensive, read-heavy, closed facts (never errors, not-founds, or live counters); document staleness next to the versioned key (`example:v1:<id>`) and TTL constant.
- Normal reads fall back to DB on cache errors (log it); quota/permission guardrails fail closed.
- Fill caches with `context.WithoutCancel(ctx)` and collapse concurrent misses via `golang.org/x/sync/singleflight`.
- `TryLock` coordinates single-runner background jobs; it never replaces database CAS.

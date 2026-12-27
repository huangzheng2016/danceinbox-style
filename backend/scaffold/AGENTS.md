# MODULE_NAME

Hertz (Go) + Vue 3 application generated from `danceinbox-style` (Profile: `PROFILE`).

All day-to-day commands, code boundaries, and frontend/backend rules live in [`CLAUDE.md`](CLAUDE.md) (single source of truth).

## Operational Guardrails

- **Scratch directory:** keep temporary scripts, debug logs, and caches in `.tmp/` (gitignored and dockerignored).
- **Runtime baseline:** use Debian/Distroless container images (no Alpine), set `TZ=Asia/Shanghai`, store UTC in the database, and compute business day/month/cron boundaries in the configured business timezone.
- **Secrets & config:** mount runtime configs and credentials via read-only secrets; never commit, bake into images, or print tokens/secrets in logs.
- **Gates before commit:** `go test ./... && go vet ./...` and `cd frontend && pnpm check` must pass with zero drift.

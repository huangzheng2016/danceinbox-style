# Build and Deploy

The scaffold ships `build.sh`, `release.sh`, `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `Caddyfile`, `.env.example`, `script/mysql-init.sql`, and `.github/workflows/ci.yml`.

## Local development

```bash
cp .env.example .env                             # full profile only
docker compose up -d mysql redis                 # full profile only
cp config/local.example.json config/local.json   # set 32+ char jwt.secret
./build.sh
PASSWORD=... ./output/run.sh adduser admin ADMIN
./output/run.sh                                  # http://127.0.0.1:8080
```

Run `cd frontend && pnpm dev` (Vite proxies `/api` and `/papi` to `:8080`) alongside `go run .` during UI work. `build.sh` embeds `frontend/dist` into the Go binary, skipping unchanged halves, and stamps `VERSION` (reported by `/healthz`).

## Versions & Docker Compose release

- `VERSION` holds `MAJOR.MINOR.PATCH`. `./release.sh prod root@host` bumps patch, rsyncs source to `/srv/<module>` (excluding real `config/*.json`, `.env`, and `data/`), rebuilds the image, and recreates the service (`--force-recreate`).
- Mount `upload.dir` as a persistent volume (`./data/<env>/upload:/app/data/upload`). Caddy terminates TLS (ports 80/443); databases and Redis bind `127.0.0.1` only.
- On first deploy, create `.env` and `config/{prod,test}.json` (`chmod 600`) **before** `docker compose up` (missing mount sources become empty directories). Bootstrap the first admin with `docker compose run --rm -e PASSWORD=... app -c prod adduser admin ADMIN`.

## Lite profile

Copy `backend/scaffold-lite/` over the scaffold and remove `script/mysql-init.sql` + `.env.example` to run a single binary with pure-Go SQLite (`glebarez/sqlite`) and an in-process cache (single replica only). Services, handlers, IDL, and frontend remain identical when upgrading to full later.

## CI

`.github/workflows/ci.yml` runs `pnpm check`, verifies zero diff after regenerating `hz` / `gorm-gen` / `wire`, and runs `gofmt`, `go vet`, and `go test ./...`. Keep `frontend/dist/.gitkeep` committed so `//go:embed` compiles on clean checkouts.

## Kubernetes & Distroless production notes

- **Minimal Debian / Distroless images (no Alpine):** use `gcr.io/distroless/static-debian12:nonroot` (or `debian:bookworm-slim` + `tzdata` when CLI tools are needed). Rely on kubelet HTTP probes (`/livez`, `/healthz`) rather than in-container `HEALTHCHECK`.
- **Stateless workloads & isolated stateful storage:** keep app pods stateless (no host-root `hostPath` mounts for runtime data) backed by managed or dedicated-namespace PostgreSQL, Redis, and S3 object storage. Isolate credentials per service in Kubernetes `Secret`s, protect stateful PVs with `ReclaimPolicy: Retain`, maintain database `NetworkPolicy` rules centrally (avoid overlapping duplicate policies from multiple app charts), and never reuse untrusted sandbox/runner S3 buckets for business uploads.
- **Single-builder multi-binary Dockerfile:** when one repo builds multiple service binaries (`api`, `worker`, `scheduler`), compile all binaries in one shared `go-builder` stage without referencing `ARG BINARY`, and declare `ARG BINARY` only in the final runtime stage (`COPY --from=go-builder /out/${BINARY}/app /app/app`) to get 100% BuildKit cache reuse across images.
- **Embedded frontend static headers:** serve content-hashed `/assets/*` and `/fonts/*` with `Cache-Control: public, max-age=31536000, immutable` + `X-Content-Type-Options: nosniff`, `index.html` with `Cache-Control: no-cache`, and `/theme-init.js` with `max-age=86400`. When serving under a non-root static prefix, assert built asset URLs in CI.
- **Memory bounds & zero-downtime rollouts:** set `GOMEMLIMIT` to ~80% of the pod memory limit; use `RollingUpdate` (`maxUnavailable: 0`, `maxSurge: 1`) with `/healthz` readiness probes.
- **Immutable release tags (`:vYYYYMMDD-<short-sha>`) & secrets hygiene:** tag every release image with an immutable date + commit SHA (e.g. `registry.example.com/team/app:v20261227-a1b2c3d4`) instead of overwriting mutable tags (`:latest` or fixed date tags), and roll out by updating the image tag (`kubectl set image` / manifest bump) so `IfNotPresent` never serves stale node cache and `kubectl rollout undo` reverts deterministically; configure `imagePullSecrets` on workloads, pass private `GOPROXY` credentials via BuildKit `--mount=type=secret` (never `ARG`/`ENV`), mount runtime JSON configs from read-only Kubernetes `Secret`s, and keep scratch scripts/logs in `.tmp/`.

## End-to-end timezone consistency (UTC+8 / `Asia/Shanghai`)

Keep all four layers aligned to prevent off-by-one-day reports and shifted cron jobs:
1. **Runtime image:** include `tzdata` and set `ENV TZ=Asia/Shanghai`.
2. **Schedulers:** pass `time.LoadLocation("Asia/Shanghai")` explicitly to cron engines.
3. **Storage vs business boundaries:** store timestamps in UTC, but compute daily/monthly rollups, quota resets, and report boundaries in `Asia/Shanghai` (avoid calling `AddDate(0, 1, 0)` on a UTC `16:00` month-start timestamp).
4. **Frontend:** format dates and chart axes with explicit `timeZone: 'Asia/Shanghai'` so users in any browser timezone see the same day boundaries.

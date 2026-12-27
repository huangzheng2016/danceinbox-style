---
name: danceinbox-style
description: "Use when creating a new Hertz (Go) + Vue 3 web app, AI agent workbench, admin console, or Wails v3 desktop client, or when adding features, endpoints, agents, sandboxes, or pages to a project created from this skill (its CLAUDE.md names danceinbox-style). Ships a runnable scaffold: Thrift IDL + hz, gorm/gen, Wire, cookie JWT auth with roles, embedded Vue 3 SPA with a Warm Flat Paper design system (shell, list/detail pages, dialogs, tables, toasts, streamed agent transcripts with thinking/tool folding, WCAG AA lint-ui), tests, CI, Docker/Caddy deploy, plus optional modules for Eino ADK agents, container/KAP sandboxes, and Wails v3 desktop apps."
---

# danceinbox-style

A full-stack, runnable scaffold: copy it, rename it, and it builds, serves, logs in, and manages an example resource end to end — including streamed agent runs, attachments, CSV import, charts, audit logs, and versioned runtime settings. New features copy the example feature and reference pages so every endpoint and page behaves the same.

Prefer copying working reference code over composing from prose. When the skill and your instinct disagree, the reference code wins; if the reference code is wrong, fix it here in the skill.

`$SKILL` below is this skill's directory.

## Contents

| Path | What it is |
|---|---|
| `backend/scaffold/` | Go backend, IDL, configs, build/release/Docker/CI files, project `CLAUDE.md` + `AGENTS.md` |
| `backend/scaffold-lite/` | Replacements for the lite profile (SQLite, in-process cache) |
| `frontend/scaffold/` | Vite/TS/lint config (`scripts/lint-ui.mjs` WCAG AA + static gates), CSP-safe `public/theme-init.js`, API client, auth store, router, reference pages, tests |
| `frontend/base/` | Shared components & composables (`MainLayout`, `SidebarUserCard`, `JsonViewer`, `AgentTranscript`, `useList`, `useFetch`, `keyboard.ts`, etc.), copied verbatim to `frontend/src/base/` |
| `frontend/styles/` | Warm Flat Paper `tokens.css` + `base.css` (light & dark WCAG AA verified, `36px` controls, unified `--z-*` ladder), copied verbatim to `frontend/src/styles/` |
| `frontend/assets/fonts/` | Self-hosted fonts and licenses, copied to `frontend/public/fonts/` |
| `backend/workflow.md` | Layout, adding a feature, IDL/handlers, errors, auth, external signed callbacks, audit, settings, health probes, testing, toolchain pins |
| `backend/data.md` | Typed queries, CAS writes, traces/streams batching & UTF-8 truncation, transactions, deletes, PostgreSQL guardrails, S3 object storage, cache |
| `backend/deploy.md` | Local run, versions, release, lite profile, CI, Kubernetes/Distroless runtime, UTC+8 timezone consistency |
| `frontend/design-system.md` | Subtraction-first guide, page patterns, controls, high-throughput triage & interaction rules, copy, tokens, `lint-ui` gate |
| `backend/agent.md` | Optional: Eino ADK agent assembly, middleware stack, HITL checkpoints, subagents, container sandboxes & `github.com/huangzheng2016/klient` |
| `frontend/agent-ui.md` | Optional: streaming Markdown fence healing, rAF batching, thinking/tool/process folding, subagent timelines, HITL cards |
| `backend/wails3.md` | Optional: Wails v3 desktop + Web dual-mode architecture, `Service.Call` IPC, streaming channels, security guard |
| `scripts/verify.sh`, `scripts/e2e/` | Maintainers only: generates a project from this file's commands and verifies build, tests, codegen, and browser E2E |

## New project

Ask the user two things, then proceed without further questions:

1. **Module name** (e.g. `acme_portal`), used for the directory, Go module, and database.
2. **Profile.** *Full*: MySQL 8 / PostgreSQL + Redis, for multi-user production services. *Lite*: one binary with SQLite and an in-process cache, for internal tools and small services. Default to full when unsure.

Then, from an empty directory named after the module:

```bash
# 1. backend and project files
cp -r $SKILL/backend/scaffold/. .
# lite only:
cp -r $SKILL/backend/scaffold-lite/. . && rm script/mysql-init.sql .env.example

# 2. frontend
mkdir -p frontend/src/base frontend/src/styles frontend/public/fonts
cp -r $SKILL/frontend/scaffold/. frontend/
cp $SKILL/frontend/base/* frontend/src/base/
cp $SKILL/frontend/styles/*.css frontend/src/styles/
cp $SKILL/frontend/assets/fonts/* frontend/public/fonts/
mkdir -p frontend/dist && touch frontend/dist/.gitkeep

# 3. names
grep -rl MODULE_NAME . | xargs sed -i 's/MODULE_NAME/<module>/g'
sed -i 's/<module_name>/<module>/' frontend/package.json
sed -i 's/PROFILE/<full|lite>/' CLAUDE.md AGENTS.md
#    then set app.name and app.storagePrefix in frontend/src/base/app.ts

# 4. Go dependencies and code generation
go mod init <module>
go get github.com/cloudwego/hertz github.com/hertz-contrib/sse gorm.io/gorm gorm.io/gen \
    github.com/golang-jwt/jwt/v5 github.com/google/wire github.com/google/uuid \
    golang.org/x/crypto golang.org/x/time github.com/glebarez/sqlite
go get gorm.io/driver/mysql github.com/redis/go-redis/v9     # full profile only
go get -tool github.com/google/wire/cmd/wire
go get gorm.io/plugin/dbresolver@v1.6.2
go install github.com/cloudwego/hertz/cmd/hz@v0.9.7
go install github.com/cloudwego/thriftgo@v0.4.1
./script/hz_update.sh
go get github.com/apache/thrift@v0.13.0
go run ./cmd/generate
go generate ./container
go mod tidy

# 5. verify
(cd frontend && pnpm install && pnpm check)
go vet ./... && go test ./...
cp config/local.example.json config/local.json       # set a 32+ char jwt.secret
cp .env.example .env && docker compose up -d mysql redis   # full profile only
./build.sh
PASSWORD=<pw> ./output/run.sh adduser admin ADMIN
./output/run.sh       # open http://127.0.0.1:8080, log in, create and delete an example
```

Every step must succeed before the next. Never hand-write generated code; fix the input or toolchain instead (`backend/workflow.md`).

Commit as `chore: scaffold`. Keep the `example` feature until the first real feature is built from it, then delete `example` everywhere; keep `audit` and `settings`.

## Working in a generated project

Read the project's `CLAUDE.md` first, then load only the module you need:
- New endpoint / auth / callback / audit / settings: `backend/workflow.md`
- Queries, writes, traces, PG/S3, cache: `backend/data.md`
- Deployment, Kubernetes/Distroless, timezone: `backend/deploy.md`
- New page / UX / tokens / copy: `frontend/design-system.md`
- Optional AI agents & sandboxes: `backend/agent.md` + `frontend/agent-ui.md`
- Optional Wails v3 desktop client: `backend/wails3.md`
- Shared component bug or gap: fix in `$SKILL/frontend/base/` and re-copy; never fork `base/` inside a project.

## Core invariants

- **IDL & codegen first:** every `/api` and `/papi` route lives in `idl/`; generated files are never hand-edited.
- **One error & query contract:** `biz/errs` Chinese operator messages + `resp.Bind`/`resp.Fail`; typed `gorm/gen` queries with `UpdateSimple` and `Where` CAS; default-deny auth with role field filtering in `convert.go`; external signed callbacks unified under `/api/callback/*`.
- **Tests without external services:** `go test ./...` uses temp SQLite (`dbtest.New(t)`); every bug fix starts with a failing test.
- **No-library Warm Flat Paper UI:** `base/` + `styles/` verbatim, `Select`/`Combobox` (no native `<select>`), `v-tip` (no `title`), IME-safe keyboard handling, unified `--z-*` layering, URL-synced state (`useList`/`useRouteQuery`), subtraction-first layout (`Delete > Merge > Tuck away > De-emphasize > Keep`), operator-facing Chinese copy, and `pnpm check` (includes WCAG AA `lint-ui.mjs`).
- **Clean code:** minimal comments (why only, no history/placeholders/shims), fail fast on missing config, put scratch files in `.tmp/`.

## Stack

Go: Hertz (`hertz-contrib/sse`), Thrift IDL + hz, GORM + `gorm/gen`, Wire, `golang-jwt`, MySQL 8 / PostgreSQL + `go-redis` (full) or `glebarez/sqlite` (lite). Frontend: Vue 3 `<script setup>` + TypeScript, Vite, `vue-router` (hash), Pinia, axios, `markdown-it`, ECharts, Vitest, ESLint, Prettier. Deploy: Docker Compose, Caddy, Kubernetes/Distroless.

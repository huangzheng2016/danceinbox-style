# Agent Architecture, Storage, and Sandboxes

Optional backend patterns for projects that go beyond the scaffold's basic `run.Agent` seam (`backend/scaffold/biz/service/run/`).

## Choosing the tier

| Scenario | Tier | Pattern |
|---|---|---|
| Single-turn or short tool-calling task | **Tier 1 — Built-in `run.Agent`** | Stream `out.Think`, `out.Text`, `out.Tool` into `run_events` over SSE |
| Multi-turn chat, Go tools, MCP, HITL, subagents | **Tier 2 — Eino ADK (`adk.ChatModelAgent`)** | In-process Eino runner + middleware stack + session compaction + `CheckPointStore` |
| Untrusted code execution, repo coding agent, long autonomous tasks | **Tier 3 — Isolated Container Sandbox** | Eino `filesystem.Middleware` + Docker jail, or ephemeral K8s/Docker runner driving an agent CLI (e.g. KAP via `github.com/huangzheng2016/klient`) |

Keep the frontend contract identical across all tiers: monotonic `seq` (plus `epoch` on restarts), replay-then-follow SSE or cursor-paged traces, and explicit terminal states (`succeeded`, `failed`, `canceled`, `interrupted`).

---

## 1. Eino ADK agent assembly (Tier 2)

Production Eino agents require a 4-layer middleware stack in order:
1. `patchtoolcalls.New` — normalizes malformed/partial tool calls.
2. `reduction.New` (`SkipTruncation: true`, trigger at ~75% of context window, retain last 2 turns) — clears old bulky tool outputs mid-run.
3. `summarization.New` (trigger at ~90% of context window) — summarizes conversation before hitting model limits.
4. **Custom `pairGuard` (must ride last before every model call)** — repairs broken `assistant(tool_calls) -> tool(result)` pairings (drops orphan `tool` messages and appends synthetic `tool` cancellation responses for dangling `tool_call_id`s) so LLM APIs never fail with deterministic HTTP 400 retry storms.

Key Eino config defaults:
- `MaxIterations: 128` (avoid tiny defaults like 16 on real ops/coding tasks), `ContextWindow: 262144` (256K).
- Set `ToolsConfig.EmitInternalEvents: true` so subagent events propagate to the outer stream, and `ExecuteSequentially: true` whenever tools share stateful resources (e.g. a PTY).
- **Rolling session compaction:** persist a `summary_text` + `summary_until_id` watermark per session; compact old turns asynchronously once history exceeds ~55% of the window (using a separate compaction lock so active turns are never blocked).

## 2. HITL checkpoints, subagents & trace storage

- **HITL interrupt/resume:** implement `adk.CheckPointStore` in SQL (`checkpoint_id`, `payload`, `updated_at`), store pending confirmation state on interrupt, and resume with `runner.ResumeWithParams` once the operator approves or rejects (`allow_once` / `allow_session` / `allow_always` / `deny`). Gate production-tagged actions with explicit target-name confirmation.
- **Subagent attribution:** tag every subagent event with `parent_call_id` / `tool_call_id` (for inline nesting) or link via `parent_run_id` (for lazy-loaded child runs).
- **Sequenced event journal:** assign monotonic `seq` per run, coalesce streaming text/think deltas (flush every ~250–500ms, ≥ 4 KiB, or on structural events), truncate SQL-stored tool outputs on UTF-8 rune boundaries (3/4 head + 1/4 tail + strip `\x00`), and advance sync cursors once per page via CAS.

---

## 3. Sandbox architectures (Tier 3)

### Option A: Lightweight Eino `filesystem.Middleware` + Docker jail

For in-process Go agents needing safe file I/O and shell execution:
- Expose three jailed roots: `/workspace` (rw), `/downloads` (ro), and `/outbox` (rw, capped e.g. 30 MB).
- Implement `filesystem.Backend` (rejecting `..` traversal and symlink escape outside the three roots) and `filesystem.Shell` over a rootless `--read-only` Docker container or remote `sandboxd`.

### Option B: Isolated container runner with KAP (`github.com/huangzheng2016/klient`)

For autonomous coding/investigation agents running in ephemeral Kubernetes Jobs or Docker containers:

1. **Control-plane model (`Sandbox` / `Session` / `Run` / `Input`):**
   - Enforce one active run per sandbox (`active_run_id` CAS under row lock).
   - Idempotent `CreateRun` / `SendSession`: hash request payload into `request_hash` keyed by `(owner, request_key)` (matching retry returns existing run; mismatch returns `409`).
   - **Active-run auto-steer:** if a session already has an active run, queue incoming messages as `pending` rows in `inputs`; the runner polls `/internal/runs/:id/steer`, injects prompts into the live turn, and ACKs them.

2. **Sealed bundle & zero raw secrets in containers:**
   - Seal resolved runtime, profile, skills, and MCP configs with AEAD into `run.bundle_cipher`.
   - Pass only a short-lived, run-scoped `TaskToken` into the container. Model calls proxy through the control plane's `/v1` gateway (token metering, 5m `ResponseHeaderTimeout`, cross-replica 429/5xx cooldowns, SSRF-checked dialer); MCP calls proxy through `/internal/runs/:id/mcp/:conn_id` enforcing per-run tool allowlists and injecting upstream headers server-side.

3. **KAP client integration via `github.com/huangzheng2016/klient`:**
   - Do **not** re-implement KAP REST/WebSocket clients or protocol version routers by hand. Import `github.com/huangzheng2016/klient` directly (`v0.20261223.0` / `main` — single module path without `/v2`, auto-detecting wire protocol via `/api/v1/meta` across CLI versions `0.17.0` through `2.11.0+`):
     ```bash
     go get github.com/huangzheng2016/klient@v0.20261223.0
     ```
   - Standard runner flow:
     1. `client := klient.New(baseURL, token)` -> `client.Healthz(ctx)` until ready.
     2. `client.CreateSession(ctx, workDir)` (when not resuming) -> `snap, _ := client.GetSnapshot(ctx, sessionID)`.
     3. `sub, _ := client.Subscribe(ctx, sessionID, snap.Cursor())` -> on `klient.TypeResyncRequired`, re-fetch snapshot and re-subscribe.
     4. `client.PostPrompt(ctx, sessionID, klient.PromptRequest{...})`; use `SteerPrompts` for queued follow-ups and `Abort` for cancellation.
     5. Handle `klient.TypeTurnStepInterrupted` by still recording partial `Usage` (`interrupted: true`) so token metering never loses aborted steps.

4. **Workspace continuity, bounds & offloading:**
   - **Never mount host directories or the Docker socket.** Redirect `HOME`, `TMPDIR`, XDG dirs, and language caches (`GOPATH`, `NPM_CONFIG_*`, `PIP_*`, `UV_*` with `UV_LINK_MODE=copy`) under `/work` so installed tools survive S3 `.tar.gz` archival across ephemeral containers. Load user env via a syntax-checked `BASH_ENV` hook (`bash -n` guard).
   - **Safe dual-pass archival:** exclude regenerable caches (`node_modules`, `__pycache__`, `.cache/`); if `/work + /tmp` exceeds the cap (e.g. `512 MiB`), retry without `/tmp`. On upload, stream-hash SHA-256 and reject `..`, absolute paths, symlinks/devices, >100k files, or decompression bombs (`> 4x` cap).
   - **Subprocess bounds:** cap captured `stdout`/`stderr` independently (e.g. `4 MiB` each) and run commands with `SysProcAttr{Setpgid: true}` + `syscall.Kill(-pid, SIGKILL)` on cancel/timeout so orphan children are always reaped.
   - **Oversized MCP payload offload:** when a proxied MCP response exceeds `64 KiB`, gzip-upload to S3 with a short TTL (`10m`), store only the SHA-256 hash of a random pull token in SQL, and return a `2 KiB` preview plus a ready-to-run `curl` pull command.
   - **Containerless workspace browsing:** expose read-only list/read/download endpoints directly over S3 archives with strict virtual path jailing and offset-chunked reads (`64 KiB` default).
   - **Scheduling, cleanup & egress:** return `429` when sandbox quota is full (callers requeue), coordinate multi-replica dispatch via DB leases (`lease_owner`, `lease_until`, `epoch`), reap orphan K8s Jobs/stuck Pods periodically, run S3 finalize cleanup in a bounded async worker pool (never blocking finalize HTTP calls), and isolate runner egress with both a `NET_ADMIN` initContainer firewall (blocking RFC1918/metadata) and a Kubernetes `NetworkPolicy`.

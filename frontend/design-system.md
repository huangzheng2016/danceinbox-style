# Design System

Native HTML controls styled once by `styles/base.css`, a small set of Vue components in `base/`, and reference pages that every new page copies from. No UI component library, no CSS framework, no page-level restyling of shared classes.

## Subtraction-First Decision Guide

Decide whether an element earns its pixels *before* writing markup: **`Delete > Merge > Tuck away > De-emphasize > Keep`**. Keep high-frequency primary actions visible; fold raw payloads and intermediate steps rather than conclusions.

- **Never add:** duplicate counts repeating table/tab/pagination totals; zero-count empty cards/sections (hide or replace with one concise line); `<h1>` or subtitles duplicating the shell title; card-inside-card wrappers; `.card-desc`/`.field-hint` restating its label; raw enum/status codes or `中文（english）` tails; polite filler or exclamation marks (`您好` / `温馨提示` / `！`); vague `确定` confirms (name the verb); `查看` buttons next to clickable rows; decorative icons, emojis, gradients, or card drop shadows.
- **Always include:** URL-synced list/tab/filter state (`useList`/`useRouteQuery`, omitting default params, resetting page to 1 on filter change, SWR refresh keeping stale rows visible); 5 explicit states (`暂无<对象>`, `没有符合条件的<对象>` + `清除筛选`, `加载失败` + `重试`, `无权限`, `不存在`); clean-start forms with blur/submit validation and `useDirtyGuard`; in-flight disabled submit buttons + `v-tip` reasons on disabled controls; IME-safe keyboard handling (`isComposingEvent` from `base/keyboard.ts`); `tabular-nums` right-aligned `.num` cells; one-click `CopyText` on IDs/links; single main scroll container.

## Files and ownership

| Skill path | Lands in project as | Owner |
|---|---|---|
| `frontend/styles/tokens.css`, `base.css` | `src/styles/` | Skill (copied verbatim) |
| `frontend/base/*` (except `app.ts`, `labels.ts`) | `src/base/` | Skill (copied verbatim) |
| `frontend/base/app.ts`, `labels.ts` | `src/base/` | Project (brand, nav/roles/badges, enum labels) |
| `frontend/scaffold/*` | `frontend/` | Project |
| `frontend/assets/fonts/*` | `public/fonts/` | Skill |

## Page patterns

| Page purpose | Shape | Copy from |
|---|---|---|
| Manage a collection (filter, CRUD, batch) | List + detail split | `ExampleList.vue` + `ExampleFormDialog.vue` |
| Rich single object (tabs, history, raw data) | Full detail page | `ExampleDetail.vue` |
| Streamed agent / job runs | Run panel tab | `ExampleRuns.vue` |
| Object files / attachments | Attachments tab | `ExampleAttachments.vue` |
| Multi-step flow (import, setup) | Wizard | `ExampleImport.vue` |
| Versioned runtime settings | Settings + history | `Settings.vue` + `SettingsHistory.vue` |
| Read-only searchable history | Log split | `AuditList.vue` |
| Single object's timeline | Timeline tab | `ExampleHistory.vue` |
| Overview / dashboard | Scrolling cards | `Home.vue` |
| Sign-in / bare error | No shell (`meta.bare`) | `Login.vue` |

**Shell layout:** the shell owns the page title/breadcrumb (`app.ts` nav or `route.meta.title`). Top-right header holds **only** the theme toggle; the signed-in user card (`SidebarUserCard` + optional `UserAvatar` only when a real `avatarUrl` exists, upward `Popover` with full email, role pill, and actions) sits fixed at the bottom-left of the sidebar. Hide role-restricted nav entries via `NavItem.role` + `route.meta.role`.

### Key page conventions

- **List + detail:** `.split` + `.has-detail`; toolbar order: `.search`, filters (`Segmented` 2–5 options / `Select` / `Combobox` / `DateRange`), `.spacer`, refresh, `.primary` action. Selection switches toolbar to `.toolbar.batch` reporting `done` + `skipped`. Rows are clickable (`tr.clickable`, `@click.stop` on inline buttons) with at most 1 inline ghost button + `ActionMenu` (destructive actions inside menu only). URL filters without toolbar controls render as removable `.filter-chip`s with readable names.
- **High-throughput triage / review queues:** keep primary verdict actions flat on one plane in the detail header — one-click low-friction actions (e.g. dismiss / mark false positive) execute without modal dialogs and surface a brief undoable toast; secondary closure reasons live in an inline `Popover` (never an overlapping modal); completing a verdict auto-advances to the next item in the queue (`J`/`K` or arrow keys for navigation, `Esc` closes topmost layer).
- **Detail, settings & overview:** full detail pages set `meta.parent` and use `linkFrom(path, route)` so Back restores exact filters/tabs; settings save with optimistic version check (`409` opens `DiffView` conflict resolver) and `<fieldset :disabled>` for read-only roles; overview pages hide all-zero sections and never repeat counts shown below.
- **Random/shuffle feeds:** generate a fresh random seed per page refresh/mount by default rather than persisting seeds in `sessionStorage`, so refreshing always produces a fresh order.

## Controls quick reference

| Need | Use |
|---|---|
| Buttons | `<button type="button|submit">` (`.primary` once per area, soft `.danger` in pages / solid in `ConfirmDialog`, `.ghost`, `.btn-sm`, `.btn-icon`) |
| Single-line header hint | `.page-title-tip` (`<button type="button" class="page-title-tip" v-tip="..."><Icon name="info" :size="14" /></button>`) |
| Icons | `<Icon name="..." />` from `base/icons.ts` (Lucide paths; no emojis or raw glyphs) |
| Choices & dates | `Switch` (on/off), `Segmented` (2–5), `Select` (short list, never `<select>`), `Combobox` (searchable/remote/multi), `DateRange`, `UnitInput` (duration/bytes) |
| Overlays | `Popover` (anchored panels/menus), `BaseDialog` (modals), `useConfirm()` (destructive confirms), `useDirtyGuard` (unsaved edits), `v-tip` (hover hints, never `title`), `HoverCard` |
| Data display | `StatusPill` + `labels.ts`, `Alert`, `toast`, `CopyText`, `CodeBlock`, `JsonViewer`, `<dl class="kv">`, `.detail-summary` + `.detail-facts`, `DiffView`, `Timeline`, `ProgressBar`, `Chart` (ECharts via `base/echarts.ts`), `MarkdownText`, `MarkdownEditor`, `CodeEditor`, `JsonField` |
| Lists & async | `useList`, `useFetch`, `usePolling` (never `setInterval`), `useSelection`, `SortTh`, `TableState`, `Loading`, `EmptyState`, `Pagination`, `SplitResizer`, `Tabs`, `FileUpload` + `useUpload`, `useWizard` + `Steps`, `parseCsv` |
| Agent streams | `readEventStream` + `applyEvent` + `AgentTranscript` (`:fold-process="true"`) + `ToolCallCard` (`frontend/agent-ui.md`) |

## Interaction & copy rules

- **Uniform toolbar height:** never mix `.btn-sm` (`26px`) with standard buttons (`36px`) on the same `.toolbar` row.
- **Non-cramped detail expansion:** inside scrollable detail panes/dialogs, avoid cramped `200px` inner scroll boxes; prefer natural flow or `min(50dvh, 480px)`.
- **IME safety:** never bind bare `@keydown.enter` on `<input>`/`<textarea>`; guard with `isComposingEvent(e)` from `base/keyboard.ts`.
- **Int64 safety:** stringify unquoted 64-bit integers before `JSON.parse` when backend APIs return raw numbers `> 2^53`.
- **Uploads & charts:** validate type/size client- and server-side; downloads go through `download()`; charts use `--chart-1..8` in API order, hide empty series, and adapt time granularity (`<=1d: 1h`, `<=2d: 2h`, `<=4d: 4h`, `>4d: 1d`) with rollup verification fallback.
- **Operator-facing Chinese copy:** full-width punctuation (`，。？：（）`), space between Chinese and Latin/numbers (`版本 3 · admin 保存于 2 小时前`), verb button labels (`删除` not `确定`), `已<动作>` / `<动作>失败：<原因>` toasts, `format.ts` owns units (`{{ fmtMs(x) }}`, never `{{ x }} ms`), sentinels render as `—` / `不限` / `未关联`. Never surface milestone codes, struct/field names, raw enum codes, protocol commands, disclaimers, or raw transport errors.

## Tokens & layering

Use `var(--...)` for every color, radius, shadow, size, duration, and `z-index` (zero hex/rgba literals or raw `z-index` in pages):
- **Warm Flat Paper surfaces:** Light `--bg: #f8f8f6`, `--aside-bg`/`--header-bg: #fbfbfa`, `--surface: #efefec`, `--surface-muted: #e6e6e2`, `--surface-raised: #ffffff`; Dark `#15171a` / `#1a1d21` / `#1c1f24` / `#252931`. Flat cards/dialogs on `var(--surface)` with `1px solid var(--border)` and zero card shadow.
- **WCAG AA contrast:** `lint-ui.mjs` checks `tokens.css` directly (`>= 4.5:1` text/accent/status-text, `>= 3:1` `--focus` in light & dark). Theme initializes CSP-safely via external `/theme-init.js`. Rebrand by editing only the `/* brand */` block in `tokens.css`.
- **Unified Z-Index ladder (`tokens.css`):**
  `--z-sticky (2) < --z-header (10) < --z-popover (100) < --z-drawer (180) < --z-dialog (200) < --z-menu (300) < --z-toast (400) < --z-tooltip (500)`.
  Slide-over drawers (`--z-drawer: 180`) always stay strictly below modals (`--z-dialog: 200`), anchored menus (`--z-menu: 300`), and toasts (`--z-toast: 400`) so overlays never trap or blur behind a drawer mask.

## Automated pre-ship gate

Run `cd frontend && pnpm check` before every commit. `scripts/lint-ui.mjs` enforces WCAG AA token contrast, CSS variable/class/icon existence, uniform toolbar heights, zero native `<select>`/`title`/clickable `<div @click>`/bare `@keydown.enter`, zero `console.log`/`window.alert`/`@ts-ignore`/`.skip`, zero raw colors/`z-index`/`!important`/`100vh`, zero inline `toLocale*`/`toFixed`/`JSON.stringify`, and zero polite filler/`！`/`中文（english）` tails. Mark rare deliberate exceptions with `lint-ui-ignore`. Before shipping, also verify light & dark modes at desktop and `390px` mobile widths.

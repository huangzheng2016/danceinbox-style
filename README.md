# danceinbox-style

一套 Hertz (Go) + Vue 3 全栈开发规范，同时是一份**可以直接运行的脚手架**：复制、改名后即可构建、启动、登录，并管理一个完整的示例资源。新功能照着示例功能和参考页面复制，让整个项目的接口与界面风格高度一致。

入口是 [`SKILL.md`](SKILL.md)，可作为 AI 编程工具的 skill 使用，也可以当模板手动复制。

## 特点

- **能跑的代码，而不是空文档**：脚手架每次修改都会经 `scripts/verify.sh` 从零生成项目，完成构建、测试与健康检查。
- **后端**：Thrift IDL + `hz` 生成接口，GORM / `gorm/gen` 类型安全查询，Wire 依赖注入；Cookie JWT 认证、三级角色与默认拒绝鉴权。
- **前端**：无第三方组件库，Warm Flat Paper 设计体系（WCAG AA 亮/暗双主题、统一 `--z-*` 分层、`36px` 控件与共享基础组件库）。
- **面向运营的中文界面**：减法设计原则、常见文案反模式对照与 `scripts/lint-ui.mjs` 静态门禁。
- **两种部署规格**：完整版（MySQL / PostgreSQL + Redis）和轻量版（SQLite + 进程内缓存，单二进制）。

## 包含能力

### 后端（`backend/scaffold/`）

| 能力 | 说明 |
|---|---|
| 接口与错误 | Thrift IDL 先行；统一错误模型（`biz/errs`）与响应信封，面向终端用户的中文提示 |
| 认证、角色与回调 | access 1h + refresh 30d 双 Cookie；公开路由显式登记；外部签名回调统一收口 `/api/callback/*`（HMAC-SHA256 + KMS 密钥托管） |
| 示例功能 | 列表、详情、新建、编辑、启停、删除、批量操作、CSV 导入、统计与 CAS 状态约束 |
| AI 流式运行 | SSE 输出，事件带序号落库并支持 `Last-Event-ID` 续传；可选 Eino ADK 与容器沙箱 / KAP 集成（`github.com/huangzheng2016/klient`，见 `backend/agent.md`） |
| 桌面端（可选） | Wails v3 + Web 双模同源架构、单一 `Service.Call` IPC 总线、流通道与安全守卫（`backend/wails3.md`） |
| 文件、审计与设置 | 流式上传 + SHA-256 校验与安全下载头；全量审计日志；带版本冲突检测的运行时设置 |
| 测试与发布 | `go test ./...` 零外部依赖；`build.sh`、`release.sh`、Dockerfile、Compose、Caddy、GitHub Actions |

### 前端（`frontend/`）

- **共享组件（`base/`）**：`MainLayout`（顶栏仅留主题切换，左下角固定 `SidebarUserCard`）、`BaseDialog`、`ConfirmDialog`、`Popover`、`ActionMenu`、`Select`、`Combobox`、`Segmented`、`Switch`、`DateRange`、`UnitInput`、`StatusPill`、`Alert`、`DiffView`、`Timeline`、`JsonViewer`、`CodeBlock`、`MarkdownText`、`Chart`、`AgentTranscript`、`ToolCallCard`、`FileUpload`、`Pagination` 等。
- **组合函数**：`useList`（筛选/排序/分页全入 URL + SWR 刷新）、`useFetch`、`usePolling`、`useUpload`、`useWizard`、`useRouteQuery`、`useSelection`、`useDirtyGuard`、`useFormValidation`、`readEventStream` 等。
- **参考页面**：列表 + 详情 + 批量、完整详情页（运行 / 附件 / 记录）、导入向导、系统设置页、审计日志、概览页、登录、404。
- **质量门禁**：`pnpm check` 依次执行 Prettier、ESLint、`scripts/lint-ui.mjs`（WCAG AA 对比度、Token、图标、IME 键盘、反模式文案拦截）、Vitest、`vue-tsc` 和构建。

## 目录结构

```text
SKILL.md                   入口：新项目步骤、核心铁律、模块路由与技术栈
backend/
  scaffold/                项目根目录模板：后端、IDL、配置、构建发布、CI、CLAUDE.md / AGENTS.md
  scaffold-lite/           轻量版替换文件（SQLite + 进程内缓存）
  workflow.md              目录、新增功能、IDL/Handler、错误、认证、外部回调、审计、设置、探针、测试
  data.md                  查询、CAS 写入、事件流批写与截断、事务、PG 生产守卫、S3 对象存储、缓存
  deploy.md                本地运行、版本发布、轻量版、CI、Kubernetes/Distroless、UTC+8 时区一致
  agent.md                 可选：Eino ADK、容器沙箱与 KAP 客户端（github.com/huangzheng2016/klient）
  wails3.md                可选：Wails v3 桌面端与 Web 双模架构
frontend/
  scaffold/                前端模板：Vite/TS 配置、API、路由、参考页面、单测、lint-ui.mjs
  base/                    共享组件和组合函数（原样复制到 src/base/）
  styles/                  Warm Flat Paper tokens.css + base.css
  assets/fonts/            自托管字体及许可证
  design-system.md         减法设计、页面模式、控件速查、高频研判交互、文案、Token 与门禁
  agent-ui.md              可选：流式渲染、rAF 批处理、思考/工具/过程折叠、子任务时间线与 HITL
scripts/verify.sh          从零按 SKILL.md 命令生成项目，校验构建、单测、代码生成与启动
scripts/e2e/               浏览器端到端验收套件
```

## 维护验证

```bash
scripts/verify.sh lite         # 完整流程：生成、测试、构建、启动并校验 /healthz
scripts/verify.sh full         # 完整版构建与测试（不启动外部数据库）
E2E=1 scripts/verify.sh lite   # 附加 Chromium 端到端用例
```

## 许可证

- 仓库主体代码与文档：MIT（见 `LICENSE`）。第三方内容保留各自许可证。
- 图标：Lucide（ISC，部分源自 Feather MIT），完整文本见 `frontend/base/LUCIDE-LICENSE.txt`。
- 字体：Plus Jakarta Sans 与 Geist Mono（SIL OFL 1.1），许可证随字体位于 `frontend/assets/fonts/`。

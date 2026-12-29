# 架构与数据

本文档说明 `@zhizhang/dsh-workbench` v4.0.0 的分层架构、数据流、三轨版本事务语义、DSH 宿主服务契约以及四层前缀缓存与读路径设计。

## 1. 八层模块划分与依赖边界

全仓共 8 个源码层，依赖方向严格单向，并由 `test/12-architecture-guards.test.mjs` 强制校验（零运行时第三方依赖）：

| 层级 | 目录 | 职责 | 边界约束 |
| --- | --- | --- | --- |
| **契约层** | `src/contracts/` | 共享类型、126 项 `WorkspaceAction`、错误码、DTO 与受保护业务常量 | 零运行时外部依赖；`protected-rules.ts` 为受保护常量唯一真源 |
| **领域层** | `src/domain/` | 共享锚点/中文数字/段落切分（`shared`）、番茄纯规则/20 码体检/防泄底/DAG/容量（`fanqie`）、头条规则（`toutiao`） | 纯函数、零 I/O；`fanqie` 与 `toutiao` 禁止互相引用 |
| **应用层** | `src/application/` | 组合根 `author-workspace.ts`、`ProductLineModule` 注册表、统一作业服务、Agent 协作、提案审批与双产品线用例服务 | 协调领域与存储，不依赖 Host 或 Client |
| **编排层** | `src/workflow/` | 上下文槽位装配、预算守卫、四层前缀缓存载荷、提示词与作业阶段校验、读模型 | 负责模型上下文与运行状态，不越权修改业务状态机 |
| **存储层** | `src/storage/` | `node:sqlite` 驱动、WAL 事务、命令日志（幂等与基准校验）、事件日志、投影、FTS5、备份与交付落盘 | 独占数据库读写，不反向依赖上层 |
| **宿主层** | `src/host/` | Cordis 插件入口、`/api/zhizhang/*` HTTP 路由、LLM 流式作业引擎、DSH 0.3/0.4 适配 | DsH 宿主契约仅允许声明于 `dsh-adapter.ts` 与 `dsh-tools-adapter.ts` |
| **打包层** | `src/bundle/` | `cordis.patch.yml` 安装补丁与 `locale/{zh,en}.json` 清单元数据 | 仅负责打包描述，不承载业务逻辑 |
| **客户端层** | `src/client/` | DSH Web React 插槽（`slot.ts`）与原生 TypeScript 纸感极简工作台 SPA（`workbench/`） | 仅经 `/api/zhizhang/*` 通信；禁止直接访问存储；零 `innerHTML` |

---

## 2. 端到端数据流

```text
DeepSeek Harness Web (React 19 宿主)
├─ 客户端入口 dist/client/dsh.js (src/client/slot.ts)
│   ├─ inject: ["slots", "theme"]
│   ├─ 插槽: main / sidebar.panellist("织章") / conversation.view / plugins.bundle.settings
│   └─ 主题桥 (useTheme -> postMessage) + 交办桥 (zhizhang:handoff -> inputActions.insertText)
│       └─ <iframe src="/api/zhizhang/workbench?view=...">
│           └─ 纸感极简工作台 SPA (workbench.html + workbench.css + ESM 模块)
│               └─ fetch /api/zhizhang/{state,command,jobs/*,settings,diag}
└─ 服务端插件 dist/server/host/plugin.js (Cordis, src/host/plugin.ts)
    ├─ ctx.connection.fetch.register -> /api/zhizhang/*
    ├─ ctx.llm.prepareCall().stream  -> 后台作业引擎 (job-engine.ts)
    ├─ ctx.tools.include(registry)   -> 27 个按产品线隔离的 Agent 工具 (ScopedAgentToolRegistry)
    ├─ ctx.agents.list + events      -> 启动与延迟挂载时同步会话工具集
    ├─ ctx.systemPrompt.section      -> zhizhang.cocreation 焦点提示
    └─ openAuthorWorkspace(db) -> application -> domain / workflow / storage (node:sqlite)
```

---

## 3. 版本、事务与崩溃恢复

工作区全部数据存于 `<dataDirectory>/workspace.sqlite`（WAL 模式，`SCHEMA_ID = zhizhang/3.0`，`user_version = 30`；共 **54 张表、3 张 FTS5 虚拟表、3 个视图、51 个显式索引、14 个触发器**，明细见 [数据库参考](schema.md)）。

- **三轨版本模型**：`revisions` 保存不可变历史修订链，`documents.current_revision_id` 指向工作稿，`author_documents.final_revision_id` 指向定稿修订，`candidates` 隔离存放待审 AI 候选稿。
- **事务内基准校验与幂等**：版本敏感写入统一走 `权限 → 审批门 → 幂等键(command_journal) → baseRevisionId 校验 → 业务状态转换 → 原子提交`；异步模型作业在启动时冻结输入修订，落盘前再次核验正文未漂移。
- **自治批次状态机与续跑**：`author_autopilot_batches` 与 `author_autopilot_steps` 持久化章节队列、当前章、要求与停点原因；进程异常退出后，运行中批次在重启时恢复为可续跑态。若执行期间作者手改了正文，自治批次自动暂停并保护作者新稿。
- **提案新鲜度校验**：`author_ai_proposals` 绑定提取时读取的 `base_revision_id` 与正文 `source_sha256`，作者审批时如正文已变动则拒绝过期提案并提示重新生成。
- **大书分段导入与幂等回执**：`author_project_import_uploads` / `chunks` 先落盘暂存分段，全部到齐后以单事务原子导入并写入回执，重复提交直接复用结果。
- **优雅关闭**：宿主卸载触发 `ctx.effect` 清理器，依次排空在途作业（最长 15s）、恢复未决状态，再安全关闭 SQLite 连接。

---

## 4. 宿主服务契约（DSH 0.3.0-rc.5 / 0.4.0-rc.1）

与 `src/host/dsh-adapter.ts` 中的 `HOST_SERVICE_CONTRACTS` 一一对应（必需服务放入顶层 `inject`，可选服务经 `ctx.inject([...])` 子作用域延迟挂载，确保宿主加载顺序变化或热重载时不阻塞主插件启动）：

| 服务 | 必需 | 用途 | 核对接口 |
| --- | --- | --- | --- |
| `connection` | 是 | 注册 `/api/zhizhang/*` HTTP 路由与静态资源 | `ctx.connection.fetch.register` |
| `llm` | 是 | 后台候选生成、提案提取、选段微改写与自治流式调用 | `ctx.llm.prepareCall` |
| `tools` | 否 | 按产品线向已绑定会话动态暴露 Agent 工具 | `ctx.tools.include(AgentToolRegistry)`（向下兼容 `register`） |
| `agents` | 否 | 启动、热重载及会话创建时枚举并同步会话工具集 | `ctx.agents.list` + `agent/created` / `agent-preset/selected` |
| `systemPrompt` | 否 | 按 `ctx.session?.id` / `ctx.scope?.id` 注入轻量协同焦点提示 | `ctx.systemPrompt.section` |

---

## 5. 上下文装配、四层前缀缓存与读路径

### 四层前缀缓存（番茄写作）

| 缓存层 | 内容 | 稳定性与防剧透策略 |
| --- | --- | --- |
| **L0 写作内核** | 通用工作台内核 + 番茄精简内核（追读循环、底线、排戏铁律） | 全书共用，字节稳定，高命中前缀缓存 |
| **L1 全书书常量** | 全书指南针、六维风味契约核心、锁定边界、世界刻度、**仅公开设定（`public`）**、来源章 `< 当前章` 的原生样段 | 剔除全部 `backstage` 底牌；配置或公开设定变更时标记脏快照并重建 |
| **L2 已完成卷幕与伏笔** | 仅收录已完成卷/幕（`throughDocumentId < 当前章`）摘要、里程碑与截至前章已埋伏笔 | 严格过滤未来幕与未发生事件，避免剧透 |
| **L3 本章动态槽位** | 当前幕纲（距幕末 ≥ 2 章自动剥离状态合同）、前文滑窗、章纲召唤精确召回的人物/规则卡、当章九字段轻纲、视角知情边界（禁泄清单仅列 ID）、写作简报 | 按槽位优先级与 `maxShare` 预算裁剪，生成前可预览各槽占用与截断情况 |

### 读路径与全文搜索
- **事件序号增量同步**：`event_log` 维护项目级单调递增序号 `asOfSeq`，客户端通过 `GET /state?ifSequence=<seq>` 零开销跳过无变化快照，同时支持已绑定会话下的低频刷新。
- **FTS5 中文检索**：通过 `fts_chapters`、`fts_lore`、`fts_library` 三个 FTS5 虚拟表及自动同步触发器支持两字及以上中文高效检索，并服务于零模型开销的远期相关章召回。
- **自治轮询瘦身**：仅返回当前选中批次的步骤详情，其余历史批次仅返回摘要，降低大书快照体积。

相关文档：[宿主与接口](03-workflow-and-protocol.md) · [数据库结构](schema.md) · [开发与运维](06-development-and-ops.md)

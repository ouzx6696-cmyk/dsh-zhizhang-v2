# 宿主与接口协议

织章作为 DeepSeek Harness（DSH）Web 插件运行，兼容 `>=0.3.0-rc.5 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0`。所有 DSH 宿主接口声明严格收敛在 `src/host/dsh-adapter.ts` 与 `src/host/dsh-tools-adapter.ts`。

## 1. 插件清单与 Cordis 安装补丁

- **包名与入口**（`package.json`）：
  - 服务端入口：`.` → `./dist/server/host/plugin.js`
  - 客户端入口：`./client` → `./dist/client/dsh.js`
  - 插件图标与详情：`./icon` → `./icon.svg`，中英文元信息位于 `src/bundle/locale/{zh,en}.json`，并指向 `docs/DETAIL.{zh,en}.md` 与 `docs/detail-preview.svg`。
  - 客户端依赖注入：`dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-conversation`、`@deepseek-ai/dsh-client-ui-sidebar`、`@deepseek-ai/dsh-client-ui-plugin-manager`、`@deepseek-ai/dsh-client-ui-theme`。
- **Cordis 补丁**（`src/bundle/cordis.patch.yml`）：默认注入 `zhizhang-workbench`，并将 `dataDirectory` 指向 `dshHomePath('zhizhang-v3')`。
- **配置项**（Schemastery `Config`）：`dataDirectory`（必需）、`defaultProvider`、`defaultModel`、`enableAgentTools`（默认 `true`）。

---

## 2. HTTP 路由协议（`/api/zhizhang/*`）

所有 JSON 接口统一返回稳定包络：成功 `{ ok: true, result }`，失败 `{ ok: false, error: { code, details?, diagnosticId? } }`。静态资源与接口均附加 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`，HTML 入口强制 `Content-Security-Policy: default-src 'self'; base-uri 'none'; object-src 'none'`。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/zhizhang/workbench` | 渲染工作台 SPA 入口 HTML |
| `GET /api/zhizhang/workbench.css` 及 `/*.js` | 静态样式表与客户端 TypeScript 编译后的 ESM 模块（清单见 `src/client/manifest.ts`） |
| `GET /api/zhizhang/state` | 读取项目/稿件读模型快照；支持 `projectId`、`documentId`、`ifSequence`（无变更返回 `304`/跳过载荷） |
| `POST /api/zhizhang/command` | 统一 JSON 命令总线，经 `action` 分派 **126 项** `WorkspaceAction`（版本敏感写带 `baseRevisionId`，幂等写带 `key`） |
| `GET /api/zhizhang/jobs` | 查询后台模型作业列表与进度 |
| `POST /api/zhizhang/jobs/preview` | 预览上下文槽位组成、预算占比与截断情况（零模型调用） |
| `POST /api/zhizhang/jobs/start` | 启动后台模型作业（`draft_generation` / `proposal_extraction` / `selection_rewrite` / `autopilot_pipeline` / `material_normalize`） |
| `POST /api/zhizhang/jobs/cancel` | 中止运行中的模型作业或暂停自治批次 |
| `GET /api/zhizhang/settings` | 查询当前默认模型路由与 Agent 工具开关 |
| `GET /api/zhizhang/diag` | 脱敏运行时诊断（版本、Schema ID、Agent 工具与系统提示注册状态，不泄露本机绝对路径） |

### 大书分段导入与导出
- `project.import_bundle`：小体量项目可直接传 `files`；超长书稿按分段携带同一 `uploadId`、`chunkIndex`、`chunkCount`、`chunk`，全部到齐后提交 `{ uploadId, commit: true }` 原子入库并复用幂等回执。
- `project.export_bundle`：导出整书 JSON 资产包；传入 `format: "final_text"` 时按全书章序导出定稿纯文本。

---

## 3. DSH 0.3 / 0.4 Agent 工具协议（共 27 项）

服务端通过 `ctx.tools.include(ScopedAgentToolRegistry)` 注册全部 27 个工具（按字典序稳定排序，便于 KV-Cache 复用；若宿主仅支持旧版 `register(tool, { when })` 则自动回退）：

- **执行主机声明**：全部工具均声明 `host: "independent"`，确保在 DSH 0.3/0.4 远端执行主机工作区中不会触发 `HOST_UNSUPPORTED`。
- **并行安全声明**：全部工具均声明 `isConcurrencySafe`（只读工具为 `true`，写入/提案工具为 `false`）。
- **严格会话与产品线隔离**：
  - 未绑定作品的会话通过 `getAll(agent)` 看到 **0 个工具**。
  - 绑定番茄作品的会话暴露 **25 个工具**（3 个核心 + 22 个番茄），完全隔离头条工具。
  - 绑定头条作品的会话暴露 **5 个工具**（3 个核心 + 2 个头条），完全隔离番茄工具。
  - 在 DSH 0.4 `include()` 模式下，任何缺失 `exec.agent?.id` 的未授权执行调用都会抛出 `ContractError("gate.denied", { reason: "agent-context-required" })`。
  - 工具集在插件启动、Cordis `agents` 服务延迟挂载、`agent/created`、`agent-preset/selected` 以及 `focus.set` 时自动同步。

| 分组 | 工具名 | 只读 / 并行安全 | 说明 |
| --- | --- | :---: | --- |
| **核心（3）** | `zhizhang_read_focus` | 是 | 读取当前会话绑定的作品、章节与协作模式 |
| | `zhizhang_submit_draft` | 否 | 提交章节或稿件正文（审慎进候选，共创写回并留快照） |
| | `zhizhang_patch_paragraphs` | 否 | 按 1-based 段落号局部修稿（兼容单换行与空行，支持基于 `baseCandidateId` 精修） |
| **番茄只读（14）** | `zhizhang_read_tree` | 是 | 读取作品卷/幕/章目录树与状态 |
| | `zhizhang_read_chapter` | 是 | 精简读取单章带编号段落、状态、章纲与基准修订 |
| | `zhizhang_read_context` | 是 | 按防泄底规则装配本章上下文（支持 `previousVersionId`） |
| | `zhizhang_read_known_facts` | 是 | 查询指定视角角色截至本章已知与隐藏事实 |
| | `zhizhang_read_controls` | 是 | 读取书籍档案（载体/节奏/语域/章长）与风味契约 |
| | `zhizhang_search_workspace` | 是 | 基于 FTS5 检索正文、设定与技法拆书库 |
| | `zhizhang_check_conflicts` | 是 | 检查设定时间锚点、知情边界与伏笔冲突 |
| | `zhizhang_diagnose_chapter` | 是 | 运行章节质量与视角越权诊断 |
| | `zhizhang_check_hygiene` | 是 | 运行 20 码离线卫生体检（支持范围、接缝与章题查重） |
| | `zhizhang_blueprint_check` | 是 | 运行前置章 DAG、`trace`/`impact` 与线索闭环检查 |
| | `zhizhang_capacity` | 是 | 按主戏表与 `chapterWords` 执行紧凑/展开容量复算 |
| | `zhizhang_list_skills` / `zhizhang_load_skill` | 是 | 渐进披露列出与加载技法卡/拆书资产 |
| | `zhizhang_ingest_preview` | 是 | 预览非标准素材切分与结构化映射结果 |
| **番茄写入/提案（8）** | `zhizhang_create_structure` | 否 | 创建卷、幕或章节点 |
| | `zhizhang_plan_chapter` | 否 | 写入或提议章纲（受协作模式保护） |
| | `zhizhang_mount_skill` | 否 | 在项目/卷/幕/章挂载或排除技法卡 |
| | `zhizhang_propose_setting` | 否 | 提交待审设定新增/变更/失效提案 |
| | `zhizhang_propose_foreshadow` | 否 | 提交待审伏笔埋设/回收提案 |
| | `zhizhang_propose_technique` | 否 | 提交待审技法卡提案 |
| | `zhizhang_propose_flavor` | 否 | 提交六维风味契约草案进入提案收件箱 |
| | `zhizhang_propose_material_bundle` | 否 | 提交素材标准化后的批量入库提案 |
| **头条（2）** | `zhizhang_read_article` | 是 | 读取头条稿件正文、状态、标题矩阵与质检记录 |
| | `zhizhang_plan_toutiao_article` | 否 | 规划头条场景与标题矩阵（严格校验 34 字上限与微头条规则） |

> 完整参数 Schema 与命令定义以 `src/contracts/dto/core.ts`、`src/application/author-workspace.ts` 及各产品线 `tools.ts` 为准。

---

## 4. 协同系统提示（`zhizhang.cocreation`）

通过 `ctx.systemPrompt.section` 注册，优先读取 `ctx.session?.id`（其次 `ctx.scope?.id`，兼容旧 `ctx.agent?.id`）。未绑定作品时返回空串，已绑定会话仅注入轻量作品/章节焦点、协作模式与已挂载技法目录。

---

## 5. 客户端插槽与跨帧桥接（`src/client/slot.ts`）

客户端入口声明 `CLIENT_SLOT_INJECT = ["slots", "theme"]`，注册以下 4 个 DSH 0.4 插槽：

| 插槽名 | 类型 / 标识 | 行为说明 |
| --- | --- | --- |
| `main` | key `zhizhang.workbench` | 书房主工作台 iframe（`view=main`） |
| `sidebar.panellist` | id `zhizhang.workbench`，`label: "织章"`，`order: 20` | 左侧栏入口图标与标签 |
| `conversation.view` | id `zhizhang.workbench`，`label: "织章"`，`order: 40` | 会话旁工作台（带 `sessionId`、`isolation: "isolate"` 与 `zhizhang:handoff` 交办监听） |
| `plugins.bundle.settings` | id `zhizhang.workbench`，`order: 60` | 插件详情设置小节；仅当 `subject.pkg` / `subject.row` 匹配 `@zhizhang/dsh-workbench` 时渲染子组件，其余插件直接返回 `null`（严格遵循 React 19 Rules of Hooks） |

- **主题同步桥**：各工作台插槽订阅 `props.useTheme(s => s?.active?.colorScheme)`，并在加载及明暗切换时通过 `postMessage({ type: "zhizhang:host-theme", colorScheme, tokens })` 将宿主明暗态与关键 `--dsw-alias-*` 令牌下发给工作台。
- **交办协议**：工作台在会话视图内发送 `postMessage({ type: "zhizhang:handoff", requestId, prompt })`，插槽校验 `event.origin` 与 `event.source` 后调用宿主 `inputActions.insertText`，并回传 `zhizhang:handoff-result` 触发即时刷新。

相关文档：[架构与数据](02-architecture.md) · [界面与设计系统](05-ui-and-design-system.md)

<div align="center">
  <img src="./icon.svg" alt="织章工作台图标" width="72" height="72" />
  <h1>织章工作台 · Zhizhang Workbench</h1>
  <p><strong>作者主权的中文写作工作台：AI 负责提案，作者负责定稿。</strong></p>

  <p>
    <a href="package.json"><img src="https://img.shields.io/badge/Version-4.0.0-1d1c1a.svg" alt="Version 4.0.0" /></a>
    <a href="package.json"><img src="https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.5%20%7C%200.4.0--rc.1-5B5BD6.svg" alt="DeepSeek Harness 0.3 / 0.4" /></a>
    <a href="package.json"><img src="https://img.shields.io/badge/Node.js-24.22.3%2B%20%7C%2026.13.1%2B-339933.svg" alt="Node.js 24.22.3+ | 26.13.1+" /></a>
    <a href="package.json"><img src="https://img.shields.io/badge/Runtime%20Dependencies-0-d9772b.svg" alt="Zero Runtime Dependencies" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-b64334.svg" alt="License: MITNC-1.0" /></a>
  </p>

  <p>
    <a href="#核心能力">核心能力</a> ·
    <a href="#快速安装">快速安装</a> ·
    <a href="#兼容矩阵">兼容矩阵</a> ·
    <a href="#架构与目录">架构与目录</a> ·
    <a href="#文档导航">文档导航</a> ·
    <a href="#本地开发与验证">本地开发</a> ·
    <a href="#许可证">许可证</a>
  </p>

  <br />
  <img src="./docs/detail-preview.svg" alt="织章工作台界面预览（支持浅色/深色自动适配）" width="100%" />
</div>

---

`@zhizhang/dsh-workbench` 是面向 **DeepSeek Harness（DSH）Web** 的本地优先中文创作插件，覆盖 **番茄长篇连载** 与 **今日头条图文** 两条产品线。

作者在「织章」工作台管理卷幕章纲、设定档案、风味契约、伏笔账本与稿件流转，在 DsH 当前会话中把续写、局部精修、拆书与提案提取交给 Agent，再回到工作台逐段 Diff 采纳或按门禁定稿。**所有数据存于本机单文件 SQLite，零运行时第三方依赖；AI 的产出默认只进入待审候选与提案收件箱，最终写入权始终归作者所有。**

## 核心能力

### 1. 作者主权与双模式协作
- **审慎模式（默认）**：Agent 提交的正文、段落补丁、章纲与设定全部落入候选区或提案收件箱；作者通过并排 / 行内 / 原文 Diff 逐段勾选采纳，Agent 也可基于待审候选继续精修。
- **共创模式**：允许 Agent 直写未锁定稿件，同时保留修订快照支持一键回滚；已定稿（`final` / `已验收` / `已交稿`）与已发章严格锁定，版本冲突时绝不覆盖作者手改稿。
- **统一「待决」收件箱**：顶栏集中聚合待审候选、记忆/设定提案、自治门控与最近改动撤销；Agent 经工具写入后，工作台通过窗口焦点与低频序号轮询自动同步刷新。

### 2. 番茄长篇写作内核
- **四维解耦书籍档案**：独立配置载体（`mobile` / `standard` / `wide`）、四档节奏阀门（快爽 `fast` / 稳推 `steady` / 慢燃 `slow` / 叠档 `layered`）、语域（白话 / 译制 / 折中 / 古风）与章长区间，双口径同步统计纯汉字数与番茄口径字符数。
- **防泄底四层上下文装配**：设定区分公开（`public`）与后台底牌（`backstage`），支持进上下文三态（始终 / 提及时 / 从不）；写作装包自动剥离未来幕摘要、距幕末 ≥ 2 章的状态变更合同、人物远期底牌与未来章号引用。
- **风味契约与原生样段**：六维风味契约与四类破味词分级（硬穿帮 / 复核 / 豁免 / 人名豁免）；前三章定稿后可锁入原生样段接替冷启动锚点。
- **九字段章纲与构盘校验**：在保留旧四节兼容的基础上扩展核心主戏、揭示上限、闭合条件、召唤清单与前置章；内置前置章依赖图（DAG / `trace` / `impact`）、线索闭环检查、紧凑/展开容量复算与存稿天数看板。
- **20 码纯 TS 离线卫生体检**：内置轨一 8 码硬底线（一阶套话、AI 腔密度、二阶套词、对称套话、密集破折号、砖块墙、趋同人名、第四墙/工程章号）与轨二 12 码生命力及句法探针，按 `deslop`（5%–15%）与 `refine`（15%–30%）区分精修幅度。
- **自治连写管线**：支持「仅候选稿」与「工作稿快照」模式，依次执行节拍规划、写稿、离线 20 码体检、模型审稿、外科精修与事实同步；以轨一硬伤、视角越权与硬破味为红线暂停，支持中断续跑并保护作者期间保存的新稿。

### 3. 今日头条图文流
- **双内容线 × 三体裁**：支持资讯线 / 故事线与短图文 / 长图文 / 微头条；受保护业务规则集中于单一真源：标题上限 **34 字**（微头条不设标题）、质检通过线 **84 分**、自动回改最多 **2 轮**、固定交稿尾句。
- **闭环质检与审批门**：支持一键「采用候选质检报告」（后台重验 84 分阈值与结构门禁）或二级入口「人工判定」；验收、授权与交稿严格绑定同一正文修订，磁盘写失败支持宿主重启后补写。

### 4. DeepSeek Harness 0.4 原生接入
- **按产品线隔离的 Agent 工具**：通过 `ctx.tools.include(AgentToolRegistry)` 动态暴露 27 个声明 `host: "independent"` 与 `isConcurrencySafe` 的工具；未绑定作品的会话零暴露，番茄/头条会话互不泄露对方工具，缺少 `exec.agent` 上下文的非授权调用自动拒绝。
- **客户端插槽与主题桥**：挂载 `main`、`sidebar.panellist`（左侧栏「织章」）、`conversation.view`（会话侧栏，含 `zhizhang:handoff` 交办与 `isolation: isolate`）以及 `plugins.bundle.settings`（按 `subject.pkg` 仅对本插件渲染，遵循 React 19 Hooks 规则）；注入 `theme` 服务向工作台同步宿主明暗主题与设计令牌。
- **协同系统提示**：通过 `ctx.systemPrompt.section("zhizhang.cocreation")` 读取 `ctx.session?.id` / `ctx.scope?.id`，仅向已绑定会话注入轻量焦点与技法目录。

### 5. 本地优先与可靠迁移
- **单文件 SQLite + FTS5**：`zhizhang/3.0`（`user_version = 30`，54 张业务表、3 张 FTS5 虚拟表，兼顾两字中文检索），所有版本敏感写入在事务内校验 `baseRevisionId` 与幂等键。
- **多编码导入与完整迁移**：客户端自动识别 UTF-8 / UTF-16 BOM / GB18030，支持非标素材三段式清洗、大书分段上传续传、整书 JSON 资产包导出、按章序下载定稿 TXT，以及带 SHA-256 完整性校验的工作区备份与恢复。

---

## 兼容矩阵

| 项目 | 要求 / 状态 | 说明 |
| --- | --- | --- |
| **DeepSeek Harness** | `>=0.3.0-rc.5 <0.3.1-0 \|\| >=0.4.0-rc.1 <0.4.1-0` | 已按 DSH 0.3 / 0.4 源码契约适配并通过离线集成测试；发布前建议在目标隔离 profile 完成实机装包验收 |
| **Node.js** | `^24.22.3 \|\| >=26.13.1` | 使用内置 `node:sqlite`（`DatabaseSync` 与 `backup`），零原生编译依赖 |
| **npm** | `>=10.0.0` | `npm pack` 直接产出 DSH 可安装 tarball |
| **运行时依赖** | `0` | 仅含 2 个开发依赖：`typescript@5.8.3`、`@deepseek-ai/schemastery@3.21.0` |
| **数据库格式** | `zhizhang/3.0` (`user_version = 30`) | 单文件 `<dataDirectory>/workspace.sqlite`（WAL 模式） |

---

## 快速安装

### 方式一：安装 Release 安装包（推荐）

从 [GitHub Releases](https://github.com/ouzx6696-cmyk/dsh-zhizhang-v2/releases/latest) 下载最新的 `zhizhang-dsh-workbench-4.0.0.tgz` 与 `SHA256SUMS`。停止当前 DsH Web profile 后，在安装包目录执行：

```sh
sha256sum -c SHA256SUMS
dsh plugin --profile web add ./zhizhang-dsh-workbench-4.0.0.tgz
dsh --profile web --host 127.0.0.1 --port 3080
```

### 方式二：从源码本地打包安装

```sh
git clone https://github.com/ouzx6696-cmyk/dsh-zhizhang-v2.git
cd dsh-zhizhang-v2
npm ci
npm run preflight
npm run verify
npm pack
dsh plugin --profile web add ./zhizhang-dsh-workbench-4.0.0.tgz
```

### 入口与数据目录
- **主工作台**：打开 DsH Web 后，点击 **左侧栏 → 织章**。
- **会话联动**：在任意对话的右侧标签栏打开 **织章**，一键将当前会话绑定到指定作品与章节。
- **插件设置**：在 DsH 插件管理页展开本插件详情中的设置区，可查看或修改 `dataDirectory`（默认 `$DSH_HOME/zhizhang-v3`）、默认模型路由与 Agent 工具开关。

---

## 架构与目录

仓库采用严格单向依赖的 8 层架构，由 `test/12-architecture-guards.test.mjs` 自动守卫：

```text
.
├── src/
│   ├── contracts/      # 共享类型、126 项命令契约、错误码与受保护业务常量（唯一定义点）
│   ├── domain/         # 纯函数领域规则（shared / fanqie / toutiao 严格隔离，零 I/O）
│   ├── application/    # 用例服务、作者工作区组合根、产品线注册表、Agent 协作与提案审批
│   ├── workflow/       # 四层上下文槽位装配、前缀缓存、预算守卫与模型作业阶段
│   ├── storage/        # node:sqlite 驱动、事务与命令日志、事件投影、FTS5 检索、备份导出
│   ├── host/           # DsH 0.3/0.4 适配器（仅限 dsh-adapter / dsh-tools-adapter）、HTTP 路由、作业引擎
│   ├── bundle/         # Cordis 安装补丁（cordis.patch.yml）与中英文插件清单/元信息
│   └── client/         # DsH React 插槽（slot.ts）与原生 TypeScript 纸感极简工作台 SPA
├── docs/               # 完整技术与使用文档（含自动生成的 SQLite Schema 参考与插件详情页）
├── scripts/            # 构建、预览、检查、基准测试、Schema 文档生成与备份恢复 CLI
├── support/            # 共享离线测试夹具与 Mock DsH Host（独立于 test/）
└── test/               # 15 个确定性离线测试套件（70 项测试，使用 node:test）
```

---

## 文档导航

| 主题 | 文档 | 适用场景 |
| --- | --- | --- |
| **作者工作流** | [docs/01-overview.md](docs/01-overview.md) | 建书、章纲规划、交办/共创、逐段 Diff 采纳、自治连写、头条流转与导入导出 |
| **架构与数据** | [docs/02-architecture.md](docs/02-architecture.md) | 8 层边界、数据流、三轨版本与事务语义、DSH 宿主服务契约、四层缓存读路径 |
| **宿主与接口** | [docs/03-workflow-and-protocol.md](docs/03-workflow-and-protocol.md) | `/api/zhizhang/*` HTTP 接口、27 个 Agent 工具清单、DSH 0.4 客户端插槽与主题桥 |
| **创作规则** | [docs/04-methodology-and-rules.md](docs/04-methodology-and-rules.md) | 番茄四维档案、防泄底规则、20 码离线体检明细、构盘校验与头条受保护规则 |
| **界面与设计系统** | [docs/05-ui-and-design-system.md](docs/05-ui-and-design-system.md) | 纸感极简色板、深浅双主题、顶栏与各工作区视图、无障碍与窄屏适配 |
| **开发与运维** | [docs/06-development-and-ops.md](docs/06-development-and-ops.md) | 本地开发脚本、环境变量、性能门槛、SHA-256 备份恢复与发布验收清单 |
| **数据库参考** | [docs/schema.md](docs/schema.md) | 自动生成的 `zhizhang/3.0` 全量表、列、索引、FTS5 虚拟表、视图与触发器 |
| **插件详情页** | [docs/DETAIL.zh.md](docs/DETAIL.zh.md) · [docs/DETAIL.en.md](docs/DETAIL.en.md) | DsH 插件管理页内展示的中英文介绍与预览图 |

---

## 本地开发与验证

```bash
npm ci                    # 按锁文件安装开发依赖（零运行时依赖）
npm run preflight         # 核对 Node.js、node:sqlite、engines.dsh 与详情页元数据
npm run verify            # 双配置 TypeScript 类型检查 + 15 个套件 70 项离线回归测试
npm run build             # 编译服务端、客户端与 DsH 宿主入口 dist/client/dsh.js
HOST=127.0.0.1 npm run dev # 构建并启动本地工作台预览（默认端口 3000，可选 ZHIZHANG_DATA_DIR）
npm run bench:strict      # 执行 5000 章规模冷/热导航、FTS5 检索与保存延迟门槛检查
npm run docs:schema       # 从实时建表逻辑重新生成 docs/schema.md
```

> 离线开发预览模式（`npm run dev`）默认使用内存 SQLite，配置 `ZHIZHANG_DATA_DIR` 后可持久化到本地目录；仅限本机访问时建议显式设置 `HOST=127.0.0.1`。

---

## 相关项目

- 独立桌面端版本（Electron）：[ouzx6696-cmyk/dsh-zhizhang](https://github.com/ouzx6696-cmyk/dsh-zhizhang)
- 宿主平台：[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)

## 许可证

本项目自 2026-12-20 起按 [MIT + NO CLAUDE License（MITNC-1.0）](LICENSE) 提供。该许可证属于 **source-available（源代码可用）** 许可证，而非 OSI 认可的开源许可证。此前已发布的版本仍按其发布时随附的许可证提供；第三方组件继续适用各自的许可证。

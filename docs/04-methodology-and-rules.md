# 创作规则与方法论

本文档汇总番茄长篇与今日头条两条产品线的领域规则、防泄底策略、离线卫生体检与受保护业务语义。

---

## 一、番茄长篇

### 1. 书籍档案与四维解耦

每部作品在书籍档案中独立配置四个维度，各自作用于不同阈值，避免互相污染（实现见 `src/domain/fanqie/book-profile.ts`）：

| 维度 | 取值 | 作用范围 |
| --- | --- | --- |
| **载体（`carrier`）** | `mobile`（番茄/手机）、`standard`（标准/PC）、`wide`（宽屏） | 决定段落均长、长段上限与砖块墙阈值 |
| **节奏阀门（`rhythm`）** | `fast`（快爽）、`steady`（稳推）、`slow`（慢燃）、`layered`（叠档） | 决定每章兑现间隔、首屏切入与偏厚段长阈值 |
| **语域（`register`）** | `plain`（白话，15/万字）、`translated`（译制，25/万字）、`balanced`（折中，40/万字）、`archaic`（古风，80/万字） | 决定半文言密度上限与破折号容忍度 |
| **章长与双口径计字** | 单值（体检容差 ±30%，写作目标 ±15%）或显式区间（如 `4000-7000`） | 同步统计 **纯汉字数** 与 **番茄口径去空白字符数**；开篇阶段按 `章序 <= 3 || 累计前文汉字 < 20000` 判定 |

### 2. 防泄底上下文装配与风味契约

- **双层防剧透（结构层 + 文本层）**（`src/domain/fanqie/visibility.ts`）：
  - 设定条目具备生效/失效锚点、角色知情点（`knownFrom`）、可见性分级（`public` / `backstage`）与进上下文策略（`always` / `on_mention` / `never`）。
  - 写作阶段 L1 前缀仅收录公开设定与来源章 `< 当前章` 的有效原生样段；`backstage` 底牌仅对规划与审改可见；视角严禁泄露清单仅列设定 ID，不泄露条目名称。
  - L2 仅收录已完成卷幕摘要与已埋活跃伏笔；当幕纲在距幕末 `>= 2` 章时自动剥离「幕初→幕末状态变更合同」；文本层过滤误写入的未来章号引用并对卡片标题中的未来注释脱敏。
- **风味契约与原生样段**（`src/domain/fanqie/flavor.ts`）：
  - 六维契约（叙述目光、活人温度、推演/视角/切镜授权、对话礼仪、破味词禁区、冷启动锚点）。
  - 破味词分为四类：硬破味/穿帮（`banned` + `projectBanned`）、语境复核仅提示（`watch`）、精确豁免短语（`exempt`，匹配前优先遮盖）以及人名豁免（`ignoreNames`）。
  - 前三章定稿后锁入 2–3 段正文原句作为原生样段，自动接替冷启动质感锚点。
- **九字段章纲与召唤召回**：保留原有四段式梗概兼容，同时扩展核心主戏（40–70 字纯因果）、接续与视角、揭示上限、闭合条件、入场方式、临时写法、出场人物、动用规则与器物、前置章；装包时按点名精确召回人物与规则卡并报告未解析条目。

### 3. 20 码纯 TS 离线卫生体检与精修幅度

纯 TypeScript 离线引擎（`src/domain/fanqie/hygiene/`）在零网络、零模型调用条件下完成机械硬伤与 20 码体检，并自动挂载在候选稿与自治离线门控上：

| 轨道 | 检查码 | 关注重点 |
| --- | --- | --- |
| **机械检查（7 项）** | `empty_chapter`、`heading_mismatch`、`residue`（硬伤）；`markdown_residue`、`author_note`、`chapter_short`、`chapter_long`（提示） | 空章、首行残留章标、施工占位残留、作者附言、超短/超长章 |
| **轨一 · 硬底线（8 码）** | `first_order_cliche`、`ai_tone_density`、`second_order_density`、`symmetric_cliche`、`dash_dense`、`para_brick_wall`、`ai_collapsed_name`、`fourth_wall` | 一阶套话、AI 腔密度、加权二阶套词、对称套话、成对破折号夹注、载体相关砖块墙、AI 趋同人名、第四墙与工程章号 |
| **轨二 · 生命力（8 码）** | `para_thick`、`colloq_dehydration`、`semi_classical_hardening`、`low_dialogue_share`、`dash_overuse`、`cliche_cross_repeat`、`excl_overuse`、`flavor_clash` | 段落偏厚、口语脱水、半文言板结、低对话占比、破折号滥用、跨章重复套话、感叹号过密、契约破味词 |
| **轨二 · 句法探针（4 项）** | `telegraph_staccato`、`report_list_style`、`mech_swap_repeat`、`ledger_in_prose` | 电报碎句、汇报清单腔、机械小动作复读、正文流水记账 |

- **红线与提示分层**：自治连写红线由 **轨一硬伤 + 机械硬伤 + 硬破味词 + 视角越权** 驱动；黄金三章分数与综合评分仅作参考提示，不再将二阶套词当作加分钩子。
- **精修幅度区分**：去 AI 味（`deslop`）小幅改动 **5%–15%**；常规精修（`refine`）微创改动 **15%–30%**，同时下发命中码对应的定点修法与保留边界。
- **附加离线检查**：支持相邻章节接缝与章尾 AI 预告检测（`hygiene/seams.ts`）、全书章题重名与 Jaccard 撞词检测（`hygiene/titles.ts`）。

### 4. 构盘校验与受保护章节状态机

- **构盘校验**（`src/domain/fanqie/blueprint.ts`、`capacity.ts`）：核对核心主戏必填、前置章 DAG（要求存在且更早，支持 `trace` / `impact` 与跨卷边报告）、线索闭环，以及按 `chapterWords` 推算紧凑版/展开版篇幅与最少补章数。
- **番茄章节状态机（受保护）**：
  - 状态表：`planned` → `drafting` → `drafted` → `reviewed` → `final`（终态锁定）。
  - 定稿前必须审阅通过；审稿打回上限为 **2 次**（`EDITORIAL_REJECTION_LIMIT = 2`）。

---

## 二、今日头条（受保护语义）

今日头条覆盖 **资讯线** 与 **故事线**，各支持 **短图文（`short`）**、**长图文（`long`）** 与 **微头条（`micro`）**：

- **受保护阈值与格式**：
  - 标题上限 **34 字**（`TITLE_MAX = 34`），微头条不设标题。
  - 质检及格线 **84 分**（`QA_PASS_SCORE = 84`）。
  - 自动质检回改上限 **2 轮**（`QA_REFINEMENT_LIMIT = 2`）。
  - 交付 Markdown 自动附加固定尾句：`——AI 到此止步。是否采用、何时发布由你决定。`（`DELIVERY_ENDING`）。
- **状态流转与双入口质检**：
  - 状态表：`初稿待改` → `待验收` → `已验收`（锁定）→ `已交稿`（锁定），支持 `待验收` 退回至 `验收退回` 后修改回到 `初稿待改`。
  - 作者可通过 `article.qa.adopt` 直接采用模型候选质检报告（服务端按当前修订重新执行 84 分阈值与结构门禁校验），也可展开二级入口记录「人工判定」。
  - 验收、交稿授权与落盘交付严格绑定同一正文修订。

---

## 三、受保护常量单一真源

全部受保护常量仅定义于 [src/contracts/protected-rules.ts](../src/contracts/protected-rules.ts)（零导入纯 `as const`），浏览器端提供逐字一致的镜像 [src/client/contracts/protected-rules.ts](../src/client/contracts/protected-rules.ts)，由 `test/01-contracts-protected.test.mjs` 与 `test/12-architecture-guards.test.mjs` 共同保证单一来源与一致性。

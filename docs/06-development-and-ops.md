# 开发、测试与运维指南

## 1. 环境与依赖要求

| 项目 | 要求 |
| --- | --- |
| **Node.js** | `^24.22.3 \|\| >=26.13.1`（需内置 `node:sqlite` 的 `DatabaseSync` 与 `backup`） |
| **npm** | `>=10.0.0` |
| **DeepSeek Harness** | `>=0.3.0-rc.5 <0.3.1-0 \|\| >=0.4.0-rc.1 <0.4.1-0` |
| **运行时依赖** | **0 个**（仅 `devDependencies`：`typescript@5.8.3`、`@deepseek-ai/schemastery@3.21.0`） |

---

## 2. 常用脚本与 CLI 工具

| 命令 | 底层脚本 / 行为 | 用途 |
| --- | --- | --- |
| `npm run preflight` | `scripts/preflight.mjs` | 校验 Node.js 版本范围、`node:sqlite`、零运行时依赖、`engines.dsh` 与中英文详情页文件 |
| `npm run check` / `lint` | `tsc --noEmit`（双配置） | 只读类型检查（服务端 `tsconfig.json` + 客户端 `tsconfig.client.json`），不产生构建产物 |
| `npm test` | `node --test "test/*.test.mjs"` | 执行全部 15 个离线测试套件（共 70 项确定性测试） |
| `npm run verify` | `npm run check && npm test` | 标准提交前本地质量门禁 |
| `npm run build` | `tsc` + `scripts/build-dsh-client.mjs` | 构建 `dist/server/`、`dist/client/` 与 DsH 客户端入口 `dist/client/dsh.js` |
| `npm run dev` | `npm run build && node scripts/dev-server.mjs` | 构建并启动独立工作台预览服务 |
| `npm run docs:schema` | `scripts/schema-doc.mjs --write docs/schema.md` | 从实时 `sqlite_master` 重新生成数据库文档（支持 `--check` 漂移检测） |
| `npm run bench` / `bench:strict` | `scripts/workspace-bench.mjs` & `db-bench.mjs` | 测试 650 章工作台快照与 5000 章/5 万事件冷热导航、FTS5 检索及保存性能门槛 |
| `npm pack` | 触发 `prepack` → `npm run build` | 生成 DsH 可安装的 `zhizhang-dsh-workbench-4.0.0.tgz` |

### 本地预览环境变量（`scripts/dev-server.mjs`）

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 本地预览监听端口 |
| `HOST` | `0.0.0.0` | 监听地址；仅限本机访问时建议设为 `127.0.0.1`（如 `HOST=127.0.0.1 npm run dev`） |
| `ZHIZHANG_DATA_DIR` | 未设置（内存库） | 指定本地目录以持久化 `workspace.sqlite`、导出包与交稿文件 |

---

## 3. 测试套件组织

测试全部使用 Node.js 内置 `node:test`，离线、零网络、零模型费用；共享夹具统一置于 `support/harness.mjs`（不放在 `test/` 下，避免干扰测试发现与计数）：

| 编号范围 | 覆盖模块 |
| --- | --- |
| `01` | 受保护常量单一定义点与客户端镜像逐字一致性 |
| `02` – `03` | 番茄与头条纯领域规则、状态机、标题上限、质检线与交稿格式 |
| `04` – `05` | SQLite 存储、事务幂等、事件日志、FTS5 检索与统一作业内核 |
| `06` – `07` | 番茄与头条完整应用层工作流、提案审批与交付恢复 |
| `08` | DsH 宿主 HTTP 路由、27 个 Agent 工具、DSH 0.4 `AgentToolRegistry.include()`、延迟挂载 `agents`、`exec.agent` 守卫、React 19 插槽与详情元数据 |
| `09` – `10` | 客户端核心逻辑、零 `innerHTML` 守卫与工作台视图行为 |
| `11` | SHA-256 备份恢复、整书资产包导入导出与交付文件安全 confinement |
| `12` | 8 层架构依赖守卫、零运行时依赖、`WorkspaceAction` 全量对齐 |
| `13` – `14` | 自治连写红线与续跑、非标素材三段式导入、双模式 Agent 协作与段落补丁 |
| `15` | 四维书籍档案、20 码离线卫生体检、防泄底装包、DAG/容量复算、多编码解码与头条采用候选质检 |

---

## 4. 备份与恢复

执行前请先停止当前 DsH Web profile。备份目标和恢复目标均应使用全新空目录；恢复完成后在 DsH 插件设置中将 `dataDirectory` 指向恢复后的目录：

```sh
# 备份 SQLite 数据库与导出/交付目录（生成 SHA-256 清单）
node scripts/workspace-data.mjs backup <工作区目录> <备份目录>

# 校验 SHA-256 与 SQLite 完整性并恢复到目标目录
node scripts/workspace-data.mjs restore <备份目录> <恢复目录>
```

安装包亦提供全局可执行入口 `zhizhang-data`（指向 `scripts/workspace-data.mjs`）。项目级 JSON 资产包与定稿 TXT 的使用场景见 [作者工作流](01-overview.md)。

---

## 5. 打包与发布验收清单

1. **版本与文档对齐**：确认 `package.json` 版本号、`engines.dsh`、`engines.node`、`docs/schema.md`（执行 `node scripts/schema-doc.mjs --check docs/schema.md`）与 `README.md` 一致。
2. **本地门禁全绿**：在目标 Node.js 24.22.3+ / 26.13.1+ 环境下依次运行：
   ```sh
   npm run preflight
   npm run verify
   npm run bench:strict
   npm pack
   ```
3. **隔离 DSH Web Profile 实机验收**（离线单测不能替代真机验证）：
   - 在干净隔离的 DSH `0.3.0-rc.5` 与 `0.4.0-rc.1` Web profile 中分别安装生成的 `.tgz`。
   - 核对左侧栏「织章」入口、主工作台渲染、插件详情页与 `plugins.bundle.settings` 仅在本插件展示、宿主明暗主题切换同步。
   - 在会话内打开右侧「织章」标签绑定番茄与头条作品，验证 `zhizhang.cocreation` 提示词生效、按产品线隔离工具集、`zhizhang:handoff` 交办与写入后自动刷新。
4. **发布产物与校验和**：合并主分支、打版本 Tag，并在 GitHub Release 同时发布 `zhizhang-dsh-workbench-<version>.tgz` 与 `SHA256SUMS`。

# 织章 · DeepSeek Harness 插件

**作者主权的中文写作工作台：AI 负责提案，作者负责定稿。**

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)
[![Node.js 24.22.3+ / 26.13.1+](https://img.shields.io/badge/Node.js-24.22.3%2B%20%7C%2026.13.1%2B-339933.svg)](package.json)
[![DeepSeek Harness 0.3 / 0.4](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.5%20%7C%200.4.0--rc.1-5B5BD6.svg)](package.json)
[![Version 4.0.0](https://img.shields.io/badge/Version-4.0.0-2ea44f.svg)](package.json)

`@zhizhang/dsh-workbench` 将番茄长篇与今日头条的创作流程接入 DeepSeek Harness Web。在「织章」工作台里管理正文、章纲、风味契约与设定，在 DsH 当前会话中交办续写、审改与提案，再回到工作台逐段确认。AI 的产出始终先成为候选，正式写入由作者决定。

## 核心能力

- **番茄长篇** — 管理作品、卷、幕、章、章纲（含核心主戏、揭示上限、闭合条件、召唤清单、前置章）和视角角色，以及公开/后台分级设定、风味契约、原生样段、伏笔与技法；内置 20 码纯 TS 离线卫生体检、四档节奏阀门、前置章依赖图与容量复算。
- **作者主权** — 审慎模式下按 Diff 逐段采纳或整稿采纳，Agent 可在待审候选上继续精修；共创模式可写入未锁定稿件，并在版本仍匹配时撤销直写。顶栏聚合「待决」收件箱统一审批。
- **自治连写** — 支持「仅候选稿」与「工作稿快照」两种模式，以 20 码轨一硬伤、视角越权与硬破味为红线；可逐章审阅、手动暂停当前模型请求，续跑保留作者手动保存的新稿。
- **今日头条** — 支持资讯线 / 故事线与短图文 / 长图文 / 微头条；长图文可规划标题矩阵，支持直接采用模型候选质检报告或人工判定（84 分线），正文通过后进入作者验收与交稿审批。
- **导入、导出与迁移** — 支持 UTF-8 / UTF-16 / GB18030 自动解码、长篇目录或 JSON 资产包导入、整书资产包导出、定稿 TXT 下载，以及包含 SQLite 数据和已导出文件的工作区备份与恢复。

## 快速开始

**环境要求**：DeepSeek Harness Web `>=0.3.0-rc.5 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0`、Node.js `^24.22.3 || >=26.13.1`、npm `>=10`。

从 [Releases](https://github.com/ouzx6696-cmyk/dsh-zhizhang-v2/releases/latest) 下载最新的 `zhizhang-dsh-workbench-*.tgz` 与 `SHA256SUMS`。停止当前 DsH Web profile，在安装包所在目录执行：

```sh
sha256sum -c SHA256SUMS
dsh plugin --profile web add ./zhizhang-dsh-workbench-4.0.0.tgz
dsh --profile web --host 127.0.0.1 --port 3080
```

打开 DsH Web 后，从侧栏进入「织章」。默认工作区为 `$DSH_HOME/zhizhang-v3`，也可以在插件设置中指定 `dataDirectory`。

## 文档

| 要做的事                           | 入口                                           |
| ---------------------------------- | ---------------------------------------------- |
| 创建作品、开始共同写作、接续和采纳 | [作者工作流](docs/01-overview.md)              |
| 了解目录职责、数据读写和作业恢复   | [架构与数据](docs/02-architecture.md)          |
| 对接 DsH、了解命令和 Agent 工具    | [宿主与接口](docs/03-workflow-and-protocol.md) |
| 判断番茄上下文、设定和头条规则     | [创作规则](docs/04-methodology-and-rules.md)   |
| 找到工作台页面和交互约定           | [工作台导航](docs/05-ui-and-design-system.md)  |
| 开发、备份、恢复、打包和发布       | [开发与运维](docs/06-development-and-ops.md)   |
| 查询 SQLite 表、字段和索引         | [数据库结构](docs/schema.md)                   |

## 开发与验证

需要 Node.js 24.9+ 与 npm 10+，按锁文件安装依赖：

```bash
npm ci
npm run preflight    # 检查 Node.js、SQLite 与依赖配置
npm run verify       # 类型检查与回归测试
npm run dev          # 构建并启动工作台预览
```

发布前可运行 `npm run bench:strict` 检查性能门槛，或运行 `npm pack` 生成 DsH 可安装包。更完整的打包、发布与恢复说明见 [开发与运维](docs/06-development-and-ops.md)。

## 相关项目

需要独立桌面端？见 [dsh-zhizhang](https://github.com/ouzx6696-cmyk/dsh-zhizhang)。

## 许可证

本项目自 2026-12-20 起按 [MIT + NO CLAUDE License（MITNC-1.0）](LICENSE) 提供。该许可证属于 **source-available（源代码可用）** 许可证，而非 OSI 认可的开源许可证。此前已发布的版本仍按其发布时随附的许可证提供；第三方组件继续适用各自的许可证。

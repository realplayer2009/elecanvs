# elecanvs

**中文** · [English](#english)

> 开源（MIT）AI 电气接线图编辑器与端子排插件套件，面向 **DeepSeek Harness (`dsh`)**。
> An open-source (MIT) AI electrical wiring-diagram editor and terminal-strip toolkit for **DeepSeek Harness (`dsh`)**.

---

## 中文

**定位**：类 Visio 的交互体验 + 电气语义理解 + AI 原生协同。所有内容都是结构化 IR（`ElecanvsDocument` JSON），画布、导入导出与 AI 工具读写同一份数据。

覆盖三类高频工程场景：

1. **10 kV 电力二次回路图**：控制/信号/测量回路、CT/VT 二次回路、微机保护装置、设备代号与线圈-触点交叉引用、线号校核（对齐 GB/T 4728 / IEC 60617）；
2. **机器人内部连线图**：模块与接插件 Pin-to-Pin、线束/多芯电缆、24V/48V 电源与 CAN/EtherCAT/RS485/PWM 总线、线色线径与屏蔽、BOM 与 WireViz YAML 互通；
3. **柜内端子接线图**：可编辑引脚、DIN 导轨端子排内外侧、多端子短接组、功能分组框、跨图引用、交流母线。

> 原则：**只采用 OSI 认证的开源依赖**（AntV X6 MIT、elkjs EPL-2.0、yaml ISC、React MIT 等），不使用闭源内核、商业水印或 License 锁。

### 当前已实现（v0.3）

| 包                                                     | 职责                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/ir`](packages/ir)                           | 电气图 JSON IR、校验器、引脚级解读、回路追踪（`traceConnectedComponent` / `tracePath`）、确定性 ERC 引擎（DC 短路 / CT 开路与未接地 / 悬空引脚 / 线号重复 / CAN 终端电阻等）、Patch/Diff、BOM / 接线表 / 端子排 CSV / WireViz YAML / DXF 导出、10 kV / 机器人 / 柜内端子示例、领域模板包（10 kV 馈线保护 / 变频伺服柜 / 机器人工作站，`domainTemplates.ts`）、KiCad version E 网表导出（`exportKicadNetlist`）                                                                                                                                                                                                                                                                                                                                                                                                       |
| [`packages/symbols`](packages/symbols)                 | **94 个内置 + 2 个一键安装扩展包（50 个）= 144 个** IEC 60617 / GB/T 4728 与机器人 SVG 符号（68 基础含 8 个端子接线单色符号与通用可配置元件 + 26 个扩展 + 通用电气补充包 28 / 工业控制与仪表包 22），每个带中英文名称、双语说明、用途、关键词与别名、端口锚点；加权中英文搜索 `searchSymbols`；`taxonomy.ts` 13 个规范分类归并为 6 大组；自定义符号校验与批量导入（`bulk-import`：JSON / KiCad `.kicad_sym` / QET `.elmt` / SVG）；详见 [符号目录](docs/symbol-catalog.md)                                                                                                                                                                                                                                                                                                                                           |
| [`packages/importers`](packages/importers)             | WireViz YAML 导入、QElectroTech `.qet` XML 导入、**KiCad 6–10 `.kicad_sch` 原理图导入**（`importKicadSchematic`：内嵌 `lib_symbols`、多单元、隐藏电源引脚、并查集连通）、AutoCAD DXF R12 ASCII 导出（`DEVICES`/`WIRES`/`PORTS`/`TAGS`/`LABELS` 分层）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| [`packages/terminal-plugin`](packages/terminal-plugin) | 独立端子排插件（`.` 同构核心 + `./dsh` Node 插件）：参数化孔位与 DIN 导轨 SVG / 打印级 HTML 接线卡 / CSV / Markdown、自动重排号、专项 ERC、单对短接桥、**多端子短接组**（如 3-4-5、20-21-22），暴露 **10 个 `terminal_*` 工具**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| [`packages/dsh-plugin`](packages/dsh-plugin)           | 主 `dsh` 插件：**12 个 `elecanvs_*` 工具** + 右侧栏 Tab 桥接（`src/client.ts`）；中英文系统提示词与 few-shot、`planWorkflow` 编排、10 条双语评测指令；所有工具错误统一为 `[CODE] message                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | path | expected | actual | suggestion` 单行，`apply_patch`原子失败返回`issues[]` |
| [`packages/editor`](packages/editor)                   | **React 19 + AntV X6 v3 + ELK** 交互式编辑器：符号搜索/分类·标准·领域过滤/收藏/最近使用/自定义 JSON 导入/双语说明卡；导线线段·折点·标签独立拖动与持久化；参数化端子排、动态孔位 SVG、画布端子孔 ↔ 右侧面板双向高亮、**短接设定**（多端子短接组）；**设备旋转**、**位号/名称标签独立拖动**、**元件等比例缩放/尺寸复原**（25%–400%）与**通用可配置元件**（自定义长宽、四边端口增删/命名/定位、Alt+拖动端口）；多页图纸切换/复制/拖拽排序/页属性/级联删除确认+撤销/跨图引用跳转；中英文双语界面（右上角 EN/中文 切换并持久化）；对齐/分布/方向键微调/网格/`?` 快捷键；`Ctrl+S` 下载 IR JSON、`Ctrl+F` 聚焦搜索；ELK 布局 Web Worker；**7 个新建模板**（空白 / 控制柜 / PLC-IO / 设备块 + 10 kV 馈线保护 / 变频伺服柜 / 机器人工作站）；导入导出新增 **KiCad 原理图导入**与 **KiCad 网表 (.net) 导出**，支持导出范围选择 |
| [`packages/dsh-utils`](packages/dsh-utils)             | 共享 `dsh` 工具函数（`rootDir` 越界防护、结构化错误归一化、schema 辅助）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| [`packages/bridge-protocol`](packages/bridge-protocol) | 零依赖浏览器/Node 同构桥接协议：postMessage 消息类型、origin/session/revision 校验与 host/editor 双向验证器，供 `dsh-plugin` 与 `editor` 共用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| [`cordis.patch.yml`](cordis.patch.yml)                 | 挂载全部 **22 个 `dsh` 工具**（12 `elecanvs_*` + 10 `terminal_*`）的 overlay patch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### 快速开始

要求 **Node.js ≥ 22.13** 与 pnpm（`packageManager` 已锁定版本）。

```bash
pnpm install
pnpm run build      # 编译全部 8 个 workspace 包与前端
pnpm run start      # 启动独立服务并自动打开浏览器（默认 5190）
pnpm run dev        # Vite 开发服务器 → http://127.0.0.1:5178

pnpm run test       # 8 个包的单元测试（945 项）
pnpm run test:coverage  # V8 覆盖率门禁：IR/dsh-utils ≥85%，编辑器 ≥75%，其余 ≥70%
pnpm run arch:test  # 架构门禁自测（9 项，含 God component 行数预算）
pnpm run arch:check # 包边界/循环依赖/浏览器 Node 泄漏检查
pnpm run perf:gate  # 大图核心基准 + X6 首屏预算门禁
env -u CI pnpm run test:e2e   # Playwright E2E（110 项，含交互性能预算；本地 shell 若设置 CI=1 需先取消）
node scripts/verify-model-e2e.mjs --dry-run   # 真实 dsh 模型 E2E 预演
node packages/editor/scripts/benchmark.mjs    # 500/1000/2000 图元性能基准
```

工程质量现状见[代码审查报告](docs/CODE_REVIEW.md)、[优化计划](docs/OPTIMIZATION_PLAN.md)与[整改 Backlog](docs/REVIEW_BACKLOG.md)；架构边界与性能预算已接入 CI。

`pnpm run start` 支持 `--port`、`--host`、`--no-open`（或 `ELECANVS_PORT` / `ELECANVS_HOST`）。

想给不装工具链的同事用：`pnpm run build && pnpm run desktop:package` 会产出 macOS / Windows 桌面 zip（复用本机 Node ≥22.13），见 [docs/DESKTOP.md](docs/DESKTOP.md)。桌面版把图纸按 `文档/Elecanvs/<图纸名>/` 独立文件夹保存在系统「文档」目录，打开后保存原地覆盖。

### 挂载到 `deepseek-harness`（`dsh`）

本仓库提供现成 overlay patch，**无需修改 `~/.dsh` 默认配置**：

```bash
cd /path/to/deepseek-harness

# 1. 验证组合配置
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.yml --dump-config

# 2. 带全部 22 个工具（12 elecanvs_* + 10 terminal_*）启动 dsh Web UI
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.yml
```

> `cordis.patch.yml` 的插件入口是**相对该文件**的路径（DSH 会把 `./` 开头的 `name` 锚定到 patch 所在目录），克隆或移动仓库后无需修改。`rootDir` 只是**无 DSH 会话**时的回退目录（默认取 dsh 启动目录，可用环境变量 `ELECANVS_ROOT=/abs/path` 覆盖，例如指向 `examples`）；在 DSH 会话里，工具路径始终以当前会话 workspace 为准。若所用 DSH 版本不支持相对入口，用 `pnpm run dsh:patch` 生成绝对路径的 `cordis.patch.generated.yml`。

### AI 助手（dsh）要点

- 提示词与编排：`@elecanvs/dsh-plugin` 导出 `ELECANVS_SYSTEM_PROMPT` / `ELECANVS_SYSTEM_PROMPT_EN` / `ELECANVS_FEW_SHOTS` / `planWorkflow` / `listToolNames`；完整提示词见 [`packages/dsh-plugin/prompts/elecanvs-assistant.md`](packages/dsh-plugin/prompts/elecanvs-assistant.md)。
- 典型流程：读取 → 计划 → **预览 Diff** → 用户确认 → 原子写入 → ERC 复核。
- Patch 失败不会产生半截文档：返回 `applied: 0`、`written: false`、`code: 'PATCH_FAILED'`、`issues[]`；`expectedHash` / `expectedRevision` 过期返回 `HASH_CONFLICT` / `REVISION_CONFLICT` 及当前值。
- 端子排：`terminal_inspect` 看内外侧接线与短接组，`terminal_shorting` 设定 3-4-5 这类多端子短接组，`terminal_configure` 可原子地同时改配置与 `shorting`。
- 真实模型 E2E：`node scripts/verify-model-e2e.mjs`（记录见 [docs/MODEL_E2E.md](docs/MODEL_E2E.md)）。

### 文档

| 文档                                            | 内容                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [使用说明书（中文）](docs/USER_GUIDE.md)        | 界面、画图、导线、多页、端子排与短接、追踪/ERC、AI 协作、导入导出、快捷键、FAQ                   |
| [User Guide (English)](docs/USER_GUIDE.en.md)   | The same guide in English                                                                        |
| [中文教程](docs/tutorials/README.md)            | 5 篇从首张图到多页、端子排、AI 与导入导出的分步练习                                              |
| [Tutorials](docs/tutorials/en/README.md)        | Five hands-on guides with complete Chinese counterparts                                          |
| [符号目录](docs/symbol-catalog.md)              | 94 个内置符号 + 2 个扩展包 50 个符号的端口与说明                                                 |
| [外部符号批量导入](docs/SYMBOL_IMPORT.md)       | QElectroTech `.elmt` / SVG / symblr v1 / KiCad `.kicad_sym` → 自定义符号包（含来源与许可证溯源） |
| [KiCad 互通指南](docs/KICAD_INTEROP.md)         | `.kicad_sch` 原理图导入与 `.net` 网表导出（API、映射表、已知边界）                               |
| [性能基准](docs/PERFORMANCE.md)                 | 500/1000/2000 图元基准方法与结果                                                                 |
| [桌面分发包](docs/DESKTOP.md)                   | macOS（arm64）/ Windows（x64）zip 的用法、本地打包、校验与限制                                   |
| [真实模型 E2E](docs/MODEL_E2E.md)               | `dsh` headless 模型联调记录                                                                      |
| [会话交接](docs/SESSION_HANDOFF.md)             | 工程交接笔记                                                                                     |
| [路线图](docs/PLAN.md)                          | 已完成阶段与后续计划                                                                             |
| [代码审查报告](docs/CODE_REVIEW.md)             | 整体质量、耦合与风险评价                                                                         |
| [优化计划与工作清单](docs/OPTIMIZATION_PLAN.md) | 分阶段整改路线、验收标准与长期迭代节奏                                                           |
| [第二阶段计划](docs/PHASE2_PLAN.md)             | 0.5.x 大图 LOD、DSH 集成、KiCad 层次化、桌面分发（已完成）                                       |
| [第三阶段计划](docs/PHASE3_PLAN.md)             | 0.5.0 收口：KiCad 多文件导入 / bus / 多 sheet 网表、macOS dmg、版本发布                          |
| [第四阶段计划](docs/PHASE4_PLAN.md)             | 0.7.0：面板 command 化、orchestrator 运行时强制、DSH 版本矩阵、KiCad 总线、增量编辑性能          |
| [审查整改 Backlog](docs/REVIEW_BACKLOG.md)      | 可逐项勾选的整改任务与完成定义                                                                   |
| [Sprint 指标记录](docs/SPRINT_METRICS.md)       | 每轮单测/E2E/性能/覆盖率/Lint 基线与复采命令                                                     |
| [开源底座分析](docs/open-source-analysis.md)    | 选型依据                                                                                         |

### 后续路线

Phase 0–5 全部完成；Phase 6 的 6.1 项目包与自动保存、6.2 版本历史、6.4 Release 流程、6.5 中英文教程已完成（6.3 云同步按用户决定不做）。Phase 3 收尾：外部符号批量导入（QET / SVG / symblr / KiCad `.kicad_sym`）、领域模板包（10 kV 馈线保护 / 变频伺服柜 / 机器人工作站）、符号扩充到 **104 个**（含 9 个可自定义文字的单端点电源符号，其中「电源」默认不带文字，以及 1 个仅有一个端口的「单端点」元件）；新增 2 个一键安装扩展包（50 个）与 13 分类体系（可安装合计 **154 个**）；Phase 4.2 KiCad 互通（`.kicad_sch` 导入 + `.net` 网表导出）完成。详见 [docs/PLAN.md](docs/PLAN.md)。

第四阶段计划见 [docs/PHASE4_PLAN.md](docs/PHASE4_PLAN.md)：面板 command 化、orchestrator 运行时强制、DSH 版本兼容矩阵、KiCad 总线成员展开、增量编辑性能预算与覆盖率棘轮。

### 许可

[MIT](LICENSE) © elecanvs contributors

---

## English

**What it is**: a Visio-like editing experience with electrical semantics and native AI collaboration. Everything is structured IR (`ElecanvsDocument` JSON); the canvas, importers/exporters and AI tools read and write the same data.

Three high-frequency engineering scenarios:

1. **10 kV power secondary circuits** – control/signal/measurement circuits, CT/VT secondaries, protection relays, coil–contact cross references, wire-number checks (GB/T 4728 / IEC 60617);
2. **Robotics internal harnesses** – module and connector pin-to-pin wiring, multi-core cables, 24 V/48 V power and CAN/EtherCAT/RS485/PWM buses, wire colours, gauges and shielding, BOM and WireViz YAML interop;
3. **Cabinet terminal wiring** – editable pins, DIN-rail terminal strips (cabinet/field sides), multi-terminal shorting groups, function group boxes, cross-sheet references, AC buses.

> **Only OSI-approved open-source dependencies** (AntV X6 MIT, elkjs EPL-2.0, yaml ISC, React MIT, …). No closed-source cores, watermarks or licence locks.

### What is implemented (v0.2)

| Package                                                | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/ir`](packages/ir)                           | Electrical IR, validator, pin-level explanation, net tracing (`traceConnectedComponent` / `tracePath`), deterministic ERC (DC short, CT open/ungrounded, dangling pins, duplicate wire labels, CAN termination, …), Patch/Diff, BOM / wire list / terminal CSV / WireViz YAML / DXF export, 10 kV / robotics / cabinet samples                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| [`packages/symbols`](packages/symbols)                 | **94 个内置 + 2 个一键安装扩展包（50 个）= 144 个** IEC 60617 / GB/T 4728 与机器人 SVG 符号（68 基础含 8 个端子接线单色符号与通用可配置元件 + 26 个扩展 + 通用电气补充包 28 / 工业控制与仪表包 22），每个带中英文名称、双语说明、用途、关键词与别名、端口锚点；加权中英文搜索 `searchSymbols`；`taxonomy.ts` 13 个规范分类归并为 6 大组；自定义符号校验与批量导入（`bulk-import`：JSON / KiCad `.kicad_sym` / QET `.elmt` / SVG）；详见 [符号目录](docs/symbol-catalog.md)                                                                                                                                                                                                                                                                                                       |
| [`packages/importers`](packages/importers)             | WireViz YAML import, QElectroTech `.qet` XML import, AutoCAD DXF R12 ASCII export (`DEVICES` / `WIRES` / `PORTS` / `TAGS` / `LABELS` layers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| [`packages/terminal-plugin`](packages/terminal-plugin) | Standalone terminal-strip plugin (isomorphic `.` core + `./dsh` Node plugin): parameterized holes and DIN-rail SVG / print-ready HTML card / CSV / Markdown, auto renumbering, terminal ERC, single-pair bridges, **multi-terminal shorting groups** (e.g. 3-4-5, 20-21-22), **10 `terminal_*` tools**                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| [`packages/dsh-plugin`](packages/dsh-plugin)           | Main `dsh` plugin: **12 `elecanvs_*` tools** + right-hand tab bridge (`src/client.ts`); bilingual system prompts and few-shots, `planWorkflow` orchestration, 10 bilingual eval instructions; all tool errors normalized to one line `[CODE] message                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | path | expected | actual | suggestion`; `apply_patch`fails atomically with`issues[]` |
| [`packages/editor`](packages/editor)                   | **React 19 + AntV X6 v3 + ELK** editor: symbol search / category·standard·domain filters / favourites / recents / custom JSON import / bilingual info card; independent wire segment·bend·label dragging with persistence; parametric terminal strips, dynamic-hole SVG, canvas-port ↔ panel two-way highlight, **Shorting** (multi-terminal groups); **device rotation**, **independent tag/name labels** and **proportional component scaling / size restore** (25%–400%); multi-sheet switch / duplicate / drag-reorder / sheet properties / cascade-delete confirm + undo / cross-sheet jump; bilingual UI (EN/中文 toggle, persisted); align / distribute / arrow-key nudge / grid / `?` shortcuts; `Ctrl+S` download IR JSON, `Ctrl+F` focus search; ELK layout Web Worker |
| [`packages/dsh-utils`](packages/dsh-utils)             | Shared `dsh` helpers (`rootDir` guard, structured error normalization, schema helpers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| [`packages/bridge-protocol`](packages/bridge-protocol) | Zero-dependency isomorphic postMessage protocol types, origin/session/revision guards and host/editor validators shared by `dsh-plugin` and `editor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| [`cordis.patch.yml`](cordis.patch.yml)                 | Overlay patch mounting all **22 `dsh` tools** (12 `elecanvs_*` + 10 `terminal_*`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### Quick start

Requires **Node.js ≥ 22.13** and pnpm (version pinned in `packageManager`).

```bash
pnpm install
pnpm run build      # build all 7 workspace packages and the frontend
pnpm run start      # standalone server + browser (default port 5190)
pnpm run dev        # Vite dev server → http://127.0.0.1:5178

pnpm run test       # unit tests for 6 packages (218 tests)
pnpm run test:coverage  # coverage gates: IR/dsh-utils ≥85%, editor ≥75%, others ≥70%
env -u CI pnpm run test:e2e   # Playwright E2E (unset CI=1 in local shells)
node scripts/verify-model-e2e.mjs --dry-run   # real dsh model E2E dry run
node packages/editor/scripts/benchmark.mjs    # 500/1000/2000-item benchmark
```

`pnpm run start` accepts `--port`, `--host`, `--no-open` (or `ELECANVS_PORT` / `ELECANVS_HOST`).

### Mount into `deepseek-harness` (`dsh`)

A ready overlay patch is included; **no change to the default `~/.dsh` config is needed**:

```bash
cd /path/to/deepseek-harness

# 1. validate the combined config
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.yml --dump-config

# 2. start the dsh Web UI with all 22 tools (12 elecanvs_* + 10 terminal_*)
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.yml
```

> Plugin entries in `cordis.patch.yml` are **relative to that file** (DSH anchors `./` names beside the patch), so cloning or moving the repository needs no edits. `rootDir` is only the fallback for calls **without a DSH session** (defaults to the dsh launch directory; override with `ELECANVS_ROOT=/abs/path`, e.g. the `examples` folder). Inside a DSH session the tool workspace always comes from the session. If your DSH version does not support relative entries, run `pnpm run dsh:patch` to generate `cordis.patch.generated.yml` with absolute paths.

### AI assistant (dsh) essentials

- Prompts and orchestration: `@elecanvs/dsh-plugin` exports `ELECANVS_SYSTEM_PROMPT` / `ELECANVS_SYSTEM_PROMPT_EN` / `ELECANVS_FEW_SHOTS` / `planWorkflow` / `listToolNames`; the full prompt lives in [`packages/dsh-plugin/prompts/elecanvs-assistant.md`](packages/dsh-plugin/prompts/elecanvs-assistant.md).
- Typical flow: read → plan → **preview diff** → user confirmation → atomic write → ERC re-check.
- A failed patch never leaves half a document: it returns `applied: 0`, `written: false`, `code: 'PATCH_FAILED'`, `issues[]`; stale `expectedHash` / `expectedRevision` returns `HASH_CONFLICT` / `REVISION_CONFLICT` with the current values.
- Terminal strips: `terminal_inspect` shows cabinet/field wiring and shorting groups, `terminal_shorting` sets multi-terminal groups like 3-4-5, and `terminal_configure` can change configuration and `shorting` atomically.
- Real-model E2E: `node scripts/verify-model-e2e.mjs` (see [docs/MODEL_E2E.md](docs/MODEL_E2E.md)).

### Documentation

| Document                                             | Contents                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [User Guide (English)](docs/USER_GUIDE.en.md)        | UI, drawing, wires, sheets, terminal strips and shorting, tracing/ERC, AI, import/export, shortcuts, FAQ |
| [使用说明书（中文）](docs/USER_GUIDE.md)             | The same guide in Chinese                                                                                |
| [Tutorials](docs/tutorials/en/README.md)             | Five step-by-step projects: first diagram, sheets, terminal strips, AI, and import/export                |
| [中文教程](docs/tutorials/README.md)                 | 完整中文教程，含步骤、预期结果与常见问题                                                                 |
| [Symbol catalogue](docs/symbol-catalog.md)           | Ports and descriptions of 94 built-in symbols + 50 symbols in 2 extension packs                          |
| [Bulk symbol import](docs/SYMBOL_IMPORT.en.md)       | QElectroTech `.elmt` / SVG / symblr v1 / KiCad `.kicad_sym` → custom symbol packs with provenance        |
| [KiCad interop](docs/KICAD_INTEROP.en.md)            | `.kicad_sch` import and `.net` netlist export (API, mapping table, known limits)                         |
| [Performance](docs/PERFORMANCE.md)                   | Benchmark method and results                                                                             |
| [Desktop packages](docs/DESKTOP.md)                  | macOS (arm64) / Windows (x64) zip bundles: usage, local packaging, checksums and limits                  |
| [Model E2E](docs/MODEL_E2E.md)                       | `dsh` headless model integration notes                                                                   |
| [Session handoff](docs/SESSION_HANDOFF.md)           | Engineering handoff notes                                                                                |
| [Roadmap](docs/PLAN.md)                              | Completed phases and next steps                                                                          |
| [Code review](docs/CODE_REVIEW.md)                   | Overall quality, coupling and risk assessment                                                            |
| [Optimization plan](docs/OPTIMIZATION_PLAN.md)       | Phased remediation roadmap, acceptance criteria and iteration cadence                                    |
| [Phase 2 plan](docs/PHASE2_PLAN.md)                  | Large-diagram LOD, DSH integration, hierarchical KiCad, desktop bundles (done)                           |
| [Phase 3 plan](docs/PHASE3_PLAN.md)                  | 0.5.0 wrap-up: KiCad multi-file / bus / multi-sheet netlist, macOS dmg, release                          |
| [Phase 4 plan](docs/PHASE4_PLAN.md)                  | 0.7.0: panel commands, runtime orchestrator enforcement, DSH matrix, KiCad buses, edit budgets            |
| [Review backlog](docs/REVIEW_BACKLOG.md)             | Actionable remediation checklist and definition of done                                                  |
| [Open-source analysis](docs/open-source-analysis.md) | Dependency selection rationale                                                                           |

### Roadmap

Phases 0–5 are complete; in Phase 6, project packages & auto-save (6.1), version history (6.2), the release flow (6.4) and bilingual tutorials (6.5) are done (cloud sync 6.3 was dropped at the user's request). Phase 3 is closed: bulk external symbol import (QET / SVG / symblr / KiCad `.kicad_sym`), domain template packs (10 kV feeder protection / VFD servo cabinet / robot work cell) and **94** built-in symbols. Phase 4.2 KiCad interop (`.kicad_sch` import + `.net` netlist export) is complete — see [docs/PLAN.md](docs/PLAN.md).

Next candidates (unscheduled): large-drawing X6 render performance, complex AI instruction evaluation, public npm release.

### License

[MIT](LICENSE) © elecanvs contributors

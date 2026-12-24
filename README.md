# elecanvs

面向 **DeepSeek Harness (`dsh`)** 的开源 AI 电气接线图插件项目（**MIT 协议**）。

定位：**类 Visio 交互体验 + 电气语义理解 + AI 原生协同**，重点覆盖两类高频工程场景：

1. **10kV 电力二次回路图**：原理展开图、控制/信号/测量回路、CT/VT 二次回路、微机保护装置、端子排图、设备代号与线圈-触点交叉引用、线号/回路标号校核（对齐 GB/T 4728 / IEC 60617）。
2. **机器人内部连线图**：模块与接插件 Pin-to-Pin 连线、线束/多芯电缆建模、电源/总线（24V/48V/CAN/EtherCAT/RS485/PWM）区分、线色线径与屏蔽层属性、BOM 与 WireViz YAML 双向互通。
3. **柜内端子接线图**：通用功能模块与可编辑引脚、DIN 导轨端子排内外侧、功能分组框、跨图引用箭头、交流母线，以及接触器/热继电器/按钮/指示灯/电机等常用国标元件。

> 原则：**只采用真正开源（OSI 认证）方案，不依赖闭源内核或带商业水印/License 锁的 SDK。**

## 当前已实现（v0.2 工程增强版）

| 包 | 职责 | 协议 |
| --- | --- | --- |
| [`packages/ir`](packages/ir) | 中立电气图 JSON IR、校验器、引脚级解读、回路追踪（`traceConnectedComponent` / `tracePath`）、确定性 ERC 引擎（DC 短路 / CT 开路与未接地 / 悬空引脚 / 线号重复 / CAN 缺终端电阻）、Patch/Diff、BOM & 接线表 CSV & WireViz YAML 导出、10kV / 机器人 / 柜内端子示例图纸 | MIT |
| [`packages/symbols`](packages/symbols) | **67 个** IEC 60617 / GB/T 4728 与机器人 SVG 符号：在原有 10kV/机器人符号基础上，新增功能模块、DIN 端子排、分组框、跨图引用、母线，以及接触器、热继电器、时间继电器、按钮、行程开关、蜂鸣器、电机、加热器、电磁阀、电源、传感器、继电器模块、固态继电器、浪涌保护器、电压表、电能表、变频器、风机、电气锁、电阻与电容 ；**8 个端子接线单色符号**；每个符号含中文/英文名称、双语说明（`descriptionZh` / `descriptionEn`）、用途、关键词与别名，支持按分类/标准/领域过滤与中英文模糊搜索；详见 [符号目录](docs/symbol-catalog.md) | MIT |
| [`packages/importers`](packages/importers) | 零 GPL 干净实现：**WireViz YAML 导入器**、**QElectroTech `.qet` XML 导入器**、**AutoCAD DXF R12 ASCII 导出器**（`DEVICES`/`WIRES`/`PORTS`/`TAGS`/`LABELS` 分层，可直接用 LibreCAD/AutoCAD/中望CAD 打开） | MIT |
| [`packages/editor`](packages/editor) | 基于 **React 19 + AntV X6 v3 + ELK (`elkjs`)** 的类 Visio 交互式编辑器：拖拽/点击符号库、**独立文字注释工具（多行内容 / 字号 / 颜色）**、MiniMap 缩略图、双层网格、对齐吸附、框选、撤销重做（`⌘/Ctrl+Z`）、适配画布（`⌘/Ctrl+0`）、端口磁吸避障正交走线与跳弧、**导线线段/折点/标签独立移动与持久化**、**简单参数化端子排与动态孔位 SVG**、**画布端子孔 ↔ 右侧端子排面板双向高亮**、**机器人 CAN 标签避让**、**线圈-触点交叉引用紫色高亮**、ELK 自动正交布局、回路追踪高亮、ERC 定位、**功能模块引脚文本编辑**、分组框/跨图引用/母线属性编辑、**AI Patch + Diff 高亮预览与 `dsh` `postMessage` 桥接**、导入（JSON/YAML/QET）与导出（SVG/DXF/WireViz YAML/BOM/接线表）、**中英文双语界面（右上角 EN/中文 一键切换）**、**符号搜索/收藏/最近使用/自定义符号 JSON 导入/双语元件说明卡**、**多页复制/拖拽排序/页属性/级联删除确认**、**对齐/分布/方向键微调/网格/多选快捷键**、`Ctrl+S` 下载 IR JSON、`Ctrl+F` 聚焦符号搜索、**ELK 布局 Web Worker** | MIT |
| [`packages/terminal-plugin`](packages/terminal-plugin) | **独立端子排插件**（同构核心 `.` + Node `dsh` 插件 `./dsh`）：EPLAN 风格 **DIN 导轨图形化端子排图 SVG / 打印级 HTML 接线卡 / CSV / Markdown**、参数化孔位配置（`terminal_configure`）、短接片（jumper/shorting_bar）、自动重排号、专项 ERC（单侧悬空 / 同孔压接>2根 / CT 回路未用试验端子 / 混接网络 / 无效短接片），暴露 **9 个 `terminal_*` 工具** | MIT |
| [`packages/dsh-plugin`](packages/dsh-plugin) | 对齐 `dsh` Cordis 规范的服务端工具插件（**12 个 `elecanvs_*` 工具**）+ 浏览器侧右侧栏 tab 注册桥接模块 [`src/client.ts`](packages/dsh-plugin/src/client.ts)；**AI 助手提示词与编排**：中英文系统提示词、5 条 few-shot（`src/prompts.ts`）、`planWorkflow` 9 种工作流（`src/orchestrator.ts`，缺参追问、Patch 固定“读取→ERC→预览→确认→写入”）、10 条双语评测指令（`eval/instructions.json`）；**结构化错误**：所有工具错误以 `[CODE] message | path | expected | actual | suggestion` 单行返回给模型，`apply_patch` 失败原子回滚并附 `issues`（code/opIndex/path/expected/actual/suggestion），写入冲突返回 `currentHash`/`currentRevision` 与恢复建议 | MIT |

开源底座选型分析详见 [docs/open-source-analysis.md](docs/open-source-analysis.md)。

## 挂载到 `deepseek-harness` (`dsh`) 联调

本仓库已提供现成的 overlay patch：[cordis.patch.yml](cordis.patch.yml)，**无需修改 `~/.dsh` 默认配置**即可挂载：

```bash
cd /Users/han24-m5air/gitw/deepseek-harness

# 1. 验证组合配置
pnpm dsh --profile headless --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml --dump-config

# 2. 带全部 21 个工具（12 elecanvs_* + 9 terminal_*）启动 dsh Web UI
pnpm dsh --profile web --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml
```

## 快速开始

```bash
cd /Users/han24-m5air/gitw/elecanvs
pnpm install
pnpm run build     # 编译全部 6 个包与前端
pnpm run test      # 运行全部 6 个包单元测试（213/213）
pnpm run test:coverage   # V8 覆盖率门禁：IR/dsh-utils ≥85%，其余 ≥70%
node scripts/verify-model-e2e.mjs --dry-run   # 真实模型 E2E 预演
node scripts/verify-model-e2e.mjs   # 真实 dsh headless 会话（需 dsh 凭据，见 docs/MODEL_E2E.md）
env -u CI pnpm run test:e2e   # Playwright E2E（13 项，本地用系统 Chrome）
node packages/editor/scripts/benchmark.mjs  # 500/1000/2000 图元性能基准（见 docs/PERFORMANCE.md）
pnpm run dev       # 启动交互式编辑器 (http://127.0.0.1:5178)
```

## 英文界面 / English UI

The editor ships with a complete bilingual interface: click **EN / 中文** in the top-right toolbar to switch. Every symbol in the palette carries bilingual metadata (`nameEn`, `descriptionZh`, `descriptionEn`, `usage`, `keywords`, `aliases`), and the info button on each card opens a component-detail card showing both languages, ports and default tag. Search understands both Chinese and English terms (e.g. `circuit breaker`, `断路器`, `CAN`).

## AI 助手（DSH）用法要点

- 提示词与编排：`@elecanvs/dsh-plugin` 导出 `ELECANVS_SYSTEM_PROMPT` / `ELECANVS_SYSTEM_PROMPT_EN` / `ELECANVS_FEW_SHOTS` / `planWorkflow(text, { hasFile, fileName })` / `listToolNames()`；完整提示词见 [`packages/dsh-plugin/prompts/elecanvs-assistant.md`](packages/dsh-plugin/prompts/elecanvs-assistant.md)。
- 工具错误统一格式：`[CODE] message | path=... | expected=... | actual=... | suggestion=...`（DSH ToolRuntime 只回传 `error.message`，故全部可操作信息都在单行 message 内）。
- Patch 失败不会产生半截文档：返回 `applied: 0`、`written: false`、`code: 'PATCH_FAILED'`、`issues[]`（含 `opIndex`/`op`/`path`/`expected`/`actual`/`suggestion`）与空 diff；`expectedHash`/`expectedRevision` 过期时返回 `HASH_CONFLICT`/`REVISION_CONFLICT` 及当前值。
- 真实模型 E2E：`node scripts/verify-model-e2e.mjs`（记录见 [docs/MODEL_E2E.md](docs/MODEL_E2E.md)）。

## 后续路线

Phase 0（工程化与覆盖率门禁）、Phase 1（IR 强化）、Phase 2（编辑器体验与性能）、Phase 5（DSH/AI 真实闭环）已完成，详见 [docs/PLAN.md](docs/PLAN.md)。下一步：
1. Sprint 6：制造交付闭环（PDF 矢量导出、Excel 多 sheet 报表、QET 增强、DXF/WireViz 往返保真度、KiCad）。
2. Sprint 7：项目包/自动保存、版本历史、Release 与教程。
3. Phase 3 剩余：外部符号批量导入、领域模板包、符号扩充。

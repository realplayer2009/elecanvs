# Session Handoff — elecanvs

> 转移时间：2026-12-23
> 原会话 ID：`532c41b8-8397-4376-a1a5-f8bb4f9176d4`
> 目标工作区：`/Users/han24-m5air/gitw/elecanvs`

本文件用于在切换到 `elecanvs` 作为独立工作区后，快速恢复完整上下文，无需回查旧会话或 `.gemini` 目录。

---

## 一、已确认的核心决策

1. **只采用真正开源（OSI）方案，排除闭源与伪开源**（已排除 `tldraw` 双授权水印、`JointJS+`、`GoJS`、`yFiles`、`EPLAN`、`AutoCAD Electrical`、`立创 EDA`）。详见 [open-source-analysis.md](open-source-analysis.md)。
2. **技术底座**：**AntV X6 v3.1.8 (MIT) + ELK (`elkjs` 0.12.2, EPL-2.0) + React 19 + TypeScript + 自研电气 IR (MIT)**。
3. **三大核心场景**：
   - **10kV 电力二次回路图**（GB/T 4728 / IEC 60617、CT 二次校验、分合闸回路、线圈-触点交叉引用、DIN 导轨端子排）
   - **机器人内部连线图**（24V/急停/DC-DC/工控机/伺服驱动器/电机、CAN 双绞屏蔽总线与 120Ω 终端电阻、WireViz YAML 双向互通、BOM）
   - **柜内端子接线图**（通用功能模块与可编辑引脚、DIN 端子排、分组框、跨图引用、交流母线、接触器/热继电器/按钮/指示灯/风机）
4. **端子排单独插件化**：抽离 `@elecanvs/terminal-plugin`，同时服务编辑器 UI 与 `dsh` Agent。

---

## 二、当前已完成内容

| 包 / 文件 | 状态 | 关键能力 |
| --- | --- | --- |
| `packages/ir` | ✅ 已完成 | `ElecanvsDocument` IR、多页 `Sheet`/`sheetId`、`TerminalKind`/`TerminalBridge`、校验、引脚解读、回路追踪/最短路径、ERC、Patch/Diff、BOM/接线表/端子排 CSV/WireViz YAML 导出、10kV/机器人/柜内端子三示例；母线端点贯穿校验、追踪、汇总、导出与 Patch，五类图元共享全局 ID 空间 |
| `packages/symbols` | ✅ 已完成 | **59 个** IEC 60617 / GB/T 4728 与机器人 SVG 符号及精确 Port 元数据，新增柜内通用图元和常用电气元件 |
| `packages/importers` | ✅ 已完成 | 零 GPL：WireViz YAML 导入、QElectroTech `.qet` XML 导入、AutoCAD DXF R12 ASCII 导出 |
| `packages/terminal-plugin` | ✅ 已完成 | 同构核心 `.` + `dsh` 插件 `./dsh`（**9 个 `terminal_*` 工具**，含第 2 轮新增 `terminal_configure`）：DIN 导轨 SVG / 打印级 HTML / CSV / Markdown、参数化孔位配置、短接片、追加端子、自动重排号、端子排专项 ERC |
| `packages/dsh-plugin` | ✅ 已完成 | **12 个 `elecanvs_*` 工具**（已对齐真实 `dsh` `ToolDefinition` + Standard Schema v1 `Config`）+ `src/client.ts` 右侧栏 Tab 桥接 |
| `packages/editor` | ✅ 已完成 | 类 Visio 交互画布、拖拽符号库、MiniMap、正交避障 + 跳弧、**导线线段/折点/标签独立移动与持久化**、**简单参数化端子排与动态孔位 SVG**、**画布端子孔 ↔ 右侧端子排面板双向高亮**、**机器人 CAN 标签避让**、ELK 自动布局、交叉引用紫色高亮、功能模块引脚文本编辑、分组框/跨图引用/母线属性与端口编辑、AI Patch/Diff 预览、6 标签页（属性/追踪/ERC/端子排/AI补丁/导入导出）、`dsh` `postMessage` 监听；X6 同步与 MiniMap 撤销/预览清理已修复 |
| `cordis.patch.yml` | ✅ 已完成 | 一键挂载全部 **21 个 `dsh` 工具**（12 `elecanvs_*` + 9 `terminal_*`），不修改 `~/.dsh` 默认配置 |
| `examples/` | ✅ 已完成 | `10kv-secondary.elecanvs.json`、`robotics-harness.elecanvs.json`、`cabinet-wiring.elecanvs.json`、`robotics-harness.yml`、`10kv-terminal-strip.csv`；柜内端子 TypeScript 示例位于 `packages/ir/src/cabinetSample.ts` |
| `docs/screenshots/` | ✅ 已归档 | `elecanvs-10kv.png`、`elecanvs-10kv-diff.png`、`elecanvs-robotics.png`、`elecanvs-robotics-labels.png`、`elecanvs-terminal-tab.png`、`elecanvs-terminal-horizontal.png`、`elecanvs-terminal-vertical.png`、`elecanvs-terminal-blocked.png`、`elecanvs-terminal-linked.png`、`elecanvs-wire-drag.png` |
| `scripts/` | ✅ 已归档 | `smoke-test.mjs`、`verify-terminal.mjs`、`verify-wire-drag.mjs`、`verify-terminal-config.mjs`、`verify-round3.mjs`（无头 Chrome CDP 核验脚本） |

---

## 三、开发与联调中修复过的关键问题

1. `@antv/x6@3.1.8` 在严格 pnpm 隔离下缺少显式 `tslib` 依赖 → 已加入 `packages/editor/package.json`。
2. `pnpm` 11 默认拦截 `esbuild` build script → 已在 `pnpm-workspace.yaml` 配置 `onlyBuiltDependencies: [esbuild]`。
3. BOM 导出原按 `symbolId + name + spec` 分组导致同型号左右伺服驱动器未合并 → 改为 `symbolId + spec + manufacturer` 聚合（`DRV1 / DRV2` 数量 2）。
4. AntV X6 v3 `graph.fromJSON` 缺少 `shape: 'edge'` 会直接抛运行时异常 → 已在 `packages/editor/src/x6Adapter.ts` 补齐。
5. `packages/terminal-plugin` 原先从根入口重导 `dsh.ts` 导致 Vite 打包引入 `node:fs/promises` 与 `node:path` 报错 → 已拆分为 `.`（同构）与 `./dsh`（Node）双入口。
6. `dsh` `ToolRuntime` 要求 `output: { schema, render }`、数组 `items`、无损 JSON 返回及 Standard Schema v1 `Config` → 两个插件均已严格适配。
7. 视觉核验后已优化引脚标签位置、Diff/切换示例自动 `zoomToFit`、机器人 `M1/M2` `netId`，并微调了端子排 SVG 标题栏高度与列头间距。
8. 母线此前只画出来但未接入 IR 工具链 → 已统一 `resolveWireEndpoint`，追踪结果区分 `deviceIds`/`powerBusIds`/`endpointIds`，并补齐端子排对端显示与全局 ID 冲突校验。
9. X6 预览/撤销时旧 renderer 队列与 MiniMap 异步视图会残留 → graph 改为同步渲染，清理 scheduler queue，MiniMap 使用 `async:false`，容器重建前清空 DOM。

---

## 四、已验证结果

- `pnpm run build`：全部 6 个包构建通过，0 TS 错误。
- `pnpm run test`：**36/36 通过**（`ir` 17/17、`importers` 4/4、`terminal-plugin` 12/12、`dsh-plugin` 3/3 含 2 条 E2E 闭环）。
- **第 1~3 轮交互与渲染增强已完成**：
  - 第 1 轮：导线线段 / 折点 / 标签独立拖拽移动与 IR 持久化（`scripts/verify-wire-drag.mjs`）。
  - 第 2 轮：简单参数化端子排与动态孔位 SVG，并新增 `terminal_configure` 工具（`scripts/verify-terminal-config.mjs`）。
  - 第 3 轮：画布端子孔 ↔ 右侧端子排面板双向高亮、机器人 CAN 总线标签避让（`scripts/verify-round3.mjs`）。
- **真实 `deepseek-harness` 联调**：
  - `pnpm dsh --profile headless --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml --dump-config` 正常合成。
  - 当前工具面已扩展至 **21 个工具**（12 `elecanvs_*` + 9 `terminal_*`，含新增 `terminal_configure`）；历史 Cordis `Loader` 挂载核验为 20 工具基线，第 4 轮待完成 21 工具实机复验。
- **无头 Chrome CDP 核验**：10kV、10kV Diff 预览（ERC 1→0）、机器人示例、ELK 自动布局、端子排 Tab（添加短接片 1↔2）均 `0 console error / 0 page error`。
- **柜内端子示例核验**：59 个符号卡、默认柜内示例、功能模块引脚增删改、分组框/跨图引用/母线添加与属性面板、10kV/机器人示例切换均通过，`0 page error`；截图见 `test-results/editor-cabinet.png`。
- **母线修复浏览器回归**：10kV/机器人/柜内示例切换、AI Patch Diff 预览、确认应用、撤销均通过；主图与 MiniMap 单元格同步，无残留 `QTEST`，`0 console error / 0 page error`。
- **多页图纸浏览器回归**：S1/S2 切换、跨图引用属性跳转与画布双击跳转、S2 添加图元/重命名、非空图纸删除保护、空 S3 添加与删除均通过；MiniMap 与图纸页栏无重叠，`0 console error / 0 page error`（`scripts/verify-sheets.mjs`）。

---

## 五、新工作区建议继续的下一步

1. 完成第 4 轮 21 个工具（含 `terminal_configure`）的 `dsh` 实机复验；Git 基线已建立，等待配置可用远端后推送。
2. 在 `pnpm dsh --profile web --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml` 中做一次**大模型真实对话调工具**联调（`--dump-config`、21 工具 Cordis/ToolRuntime 挂载执行、`postMessage` 桥接与 web 启动冒烟均已在第 4 轮实测通过）。
3. 批量转换 `ml-rust/symblr`（CC0/Apache-2.0）与 `qelectrotech-elements`（保留 CC-BY 3.0 署名），补齐更多 GB/T 4728 符号。
4. 增加 KiCad `.kicad_sch` 导入器与 `elecanvs_import_qet` 的 `.qet` 示例样本联调。

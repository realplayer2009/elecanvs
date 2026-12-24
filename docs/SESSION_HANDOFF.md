# Session Handoff — elecanvs

> 转移时间：2026-12-23 · 最近更新：2026-12-24（Sprint 7 项目包/版本历史/发布/教程完成，版本 0.3.0；真实模型写路径 E2E PASS；X6 整图渲染基准补齐）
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

| 包 / 文件                               | 状态      | 关键能力                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/ir`                           | ✅ 已完成 | `ElecanvsDocument` IR、多页 `Sheet`/`sheetId`、`TerminalKind`/`TerminalBridge`、校验、引脚解读、回路追踪/最短路径、ERC、Patch/Diff、BOM/接线表/端子排 CSV/WireViz YAML 导出、10kV/机器人/柜内端子三示例；母线端点贯穿校验、追踪、汇总、导出与 Patch，五类图元共享全局 ID 空间；**Sprint 7**：`.elecanvs` 项目包（`project.ts`、`sha256.ts`：manifest/document/resources、SHA-256 校验、自定义符号资源）、版本快照/差异/回退（`history.ts`、`patchBuilder.ts`）、`ElecanvsDocument.metadata.revisionNumber/changeSummary/updatedAt` 由 `applyPatch` 自动维护                                                                                                                                                |
| `packages/symbols`                      | ✅ 已完成 | **68 个** IEC 60617 / GB/T 4728 与机器人 SVG 符号（60 基础 + 8 端子接线单色符号）及精确 Port 元数据；每个符号含中英文名称、双语说明（`descriptionZh`/`descriptionEn`）、`usage`、`keywords`、`aliases`（`symbolDocs.ts`）；`searchSymbols` 加权中英文搜索、`validateSymbols`、`customSymbols` 自定义校验/持久化                                                                                                                                                                                                                                                                                              |
| `packages/importers`                    | ✅ 已完成 | 零 GPL：WireViz YAML 导入、QElectroTech `.qet` XML 导入、AutoCAD DXF R12 ASCII 导出                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `packages/terminal-plugin`              | ✅ 已完成 | 同构核心 `.` + `dsh` 插件 `./dsh`（**10 个 `terminal_*` 工具**，含 `terminal_configure` 与参数化短接组 `terminal_shorting`）：DIN 导轨 SVG / 打印级 HTML / CSV / Markdown、参数化孔位配置、参数化短接组（`shortingGroups` 持久化在 `bridges`）、单对短接片、追加端子、自动重排号、端子排专项 ERC                                                                                                                                                                                                                                                                                                             |
| `packages/dsh-plugin`                   | ✅ 已完成 | **12 个 `elecanvs_*` 工具**（已对齐真实 `dsh` `ToolDefinition` + Standard Schema v1 `Config`）+ `src/client.ts` 右侧栏 Tab 桥接；**Sprint 4**：`prompts/elecanvs-assistant.md`、`src/prompts.ts`（中英文系统提示词 + 5 条 few-shot）、`src/orchestrator.ts`（`planWorkflow` 9 种工作流 / `listToolNames` 22 工具）、`eval/instructions.json`（10 条双语评测指令）；结构化错误统一 `normalizeToolError`，`apply_patch` 原子失败返回 `issues[]` 与恢复建议；**Sprint 7**：`elecanvs_summary` 输出 Schema 的 `parentId` 改为 `oneOf:[string,null]` 以兼容 dsh JSON Schema 子集，真实模型写路径 `apply_patch(write=false/true)` 已跑通（见 [MODEL_E2E.md](MODEL_E2E.md)） |
| `packages/editor`                       | ✅ 已完成 | 类 Visio 交互画布、拖拽符号库、**中英文双语界面**（右上角 EN/中文，`i18n.tsx` + 211 条短语映射）、**符号搜索/过滤/收藏/最近使用/自定义导入/双语说明卡**、独立文字注释、MiniMap、正交避障 + 跳弧、导线线段/折点/标签独立移动与持久化、参数化端子排与动态孔位 SVG、端子孔双向高亮、CAN 标签避让、**多页复制/拖拽排序/页属性/级联删除确认+Undo/跨图引用**、对齐/分布/微调/网格/`?` 快捷键、`Ctrl+S` 下载 IR JSON、`Ctrl+F` 聚焦搜索、**ELK 布局 Web Worker**、AI Patch/Diff 预览、6 标签页、`dsh` `postMessage` 桥接；**通用可配置元件**支持自定义名称/长宽、四边端口增删/命名/定位、Alt+拖动端口、连线与持久化；**Sprint 7**：顶栏「保存项目」`.elecanvs` + 导入导出面板「打开项目」`project-file-input`、草稿自动保存同时保存自定义符号（恢复时重新注册）、版本历史抽屉 `HistoryDrawer.tsx`（`historyStore.ts` IndexedDB `elecanvs-history`，手动/20 s 自动快照、对比当前、回退经 `onCommitDoc` 进入 Undo/Redo、删除/清空） |
| `cordis.patch.yml`                      | ✅ 已完成 | 一键挂载全部 **22 个 `dsh` 工具**（12 `elecanvs_*` + 10 `terminal_*`），不修改 `~/.dsh` 默认配置                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `examples/`                             | ✅ 已完成 | `10kv-secondary.elecanvs.json`、`robotics-harness.elecanvs.json`、`cabinet-wiring.elecanvs.json`、`ld-b10-field-wiring.json`（45 设备 / 137 导线）、`robotics-harness.yml`、`10kv-terminal-strip.csv`；柜内端子 TypeScript 示例位于 `packages/ir/src/cabinetSample.ts`                                                                                                                                                                                                                                                                                                                                       |
| `docs/`                                 | ✅ 已更新 | `USER_GUIDE.md`（中文使用说明书）、`USER_GUIDE.en.md`（English User Guide）、`PLAN.md`（Sprint 7 完成记录与统计：31/36，有效 31/35）、`MODEL_E2E.md`（只读 + 写路径真实模型 E2E 记录）、`PERFORMANCE.md`（Node 算法基准 + X6 整图 DOM 渲染基准）、`PROJECT_FORMAT.md`（`.elecanvs` 格式与版本历史）、`RELEASE.md`（发布流程）、`tutorials/` 中文 5 篇 + `tutorials/en/` 英文 5 篇 + 索引、`DEPENDENCIES.md`、`symbol-catalog.md`、`open-source-analysis.md`、`benchmark-x6.json`；本文件                                                                                                                                                                                                                          |
| `docs/screenshots/`                     | ✅ 已归档 | `elecanvs-10kv.png`、`elecanvs-10kv-diff.png`、`elecanvs-robotics.png`、`elecanvs-robotics-labels.png`、`elecanvs-terminal-tab.png`、`elecanvs-terminal-horizontal.png`、`elecanvs-terminal-vertical.png`、`elecanvs-terminal-blocked.png`、`elecanvs-terminal-linked.png`、`elecanvs-wire-drag.png`                                                                                                                                                                                                                                                                                                         |
| `scripts/` / `packages/editor/scripts/` | ✅ 已归档 | 根：`smoke-test.mjs`、`verify-terminal.mjs`、`verify-wire-drag.mjs`、`verify-terminal-config.mjs`、`verify-round3.mjs`、`verify-sheets.mjs`、`verify-dsh-bridge.mjs`、`verify-model-e2e.mjs`（真实模型只读 E2E）、`verify-model-e2e-write.mjs`（真实模型写路径 E2E：`--mode write|preview`、`--dry-run`）、`verify-docs.mjs`（`docs:verify`）、`version.mjs`（`version:bump`）、`check-release.mjs`（`release:check`）、`standalone-server.mjs`；编辑器：`verify-phase2-ui.mjs`（53 项无头 Chrome 核验）、`benchmark.mjs`（Node 算法基准）、`benchmark-x6.mjs`（X6 整图 DOM 渲染基准，`--sizes`/`--runs`/`--json`）                                                                                                                                                                                                                |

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

- `pnpm run build`：全部 7 个 workspace 包构建通过，0 TS 错误。
- `pnpm run test`：**328/328 通过**（27 files：`dsh-utils` 25、`symbols` 29、`ir` 176、`importers` 12、`terminal-plugin` 18、`dsh-plugin` 68）；`pnpm run format:check` 通过；`pnpm run lint` 0 error / 25 warning（均为 editor react-hooks 警告）；`pnpm run typecheck`、`pnpm run build`（7 包）通过。
- `pnpm run test:coverage`（V8，2026-12-24）：六包全部达标——语句覆盖率 `dsh-utils` 95.55%（阈值85）、`ir` 92.00%（85）、`symbols` 86.00%（70）、`importers` 81.37%（70）、`terminal-plugin` 88.28%（70）、`dsh-plugin` 76.50%（70）；报告输出到 `coverage/<pkg>/`（已 gitignore）。
- **Sprint 4 真实模型 E2E**：`node scripts/verify-model-e2e.mjs` → PASS，4.51 s，dsh 0.1.5-rc.2 headless / deepseek-official deepseek-flash，真实调用 `elecanvs_summary` 返回 `{deviceCount:3, wireCount:2, netCount:1}`（会话日志 seq=18 tool/call、seq=19 tool/result）；只读闭环，写路径尚未由真实模型驱动。详见 [MODEL_E2E.md](MODEL_E2E.md)。
- `env -u CI pnpm run test:e2e`：**35/35 通过**（在仅含本次提交改动的干净 worktree 中实测；本次新增 `project-history.spec.ts` 3 项：`.elecanvs` 项目包保存/重新打开含自定义符号、版本历史保存/对比/回退/撤销、草稿恢复含自定义符号；其余为既有 32 项）。注意：另一并行会话留下的未跟踪 `packages/editor/e2e/generic-port-layout.spec.ts` 当前 1 项失败（端口标签越出元件外框），不属于本次 Sprint 7 范围，未纳入提交。
- **Sprint 7 新增校验（2026-12-24）**：`node scripts/verify-docs.mjs` 通过（12 教程 / 13 文档 / 137 链接 / 69 命令 / 4 示例 / 11 工具名）；`node scripts/check-release.mjs` 10 通过 1 警告（工作树未提交）；`node scripts/verify-model-e2e-write.mjs --mode write` PASS 21.58 s、`--mode preview` PASS 7.27 s（见 MODEL_E2E.md）；`benchmark-x6.mjs` 9/9 运行成功（520/1014/2002 图元中位 3.47/10.63/37.42 s，见 PERFORMANCE.md）。
- `node packages/editor/scripts/verify-phase2-ui.mjs`：**53/53 通过**（英文界面、符号详情/收藏/自定义导入、多页复制/属性/拖拽重排/级联删除/Undo、对齐/分布/微调/网格/快捷键面板、ARIA 等）。
- **Phase 2 性能基准**：`node packages/editor/scripts/benchmark.mjs`（详见 `docs/PERFORMANCE.md`）：520 / 1014 / 2002 图元合成图纸，ERC 12.47 / 23.52 / 52.61 ms，ELK 207.58 / 192.60 / 312.37 ms，validate 预热后 1.95–3.85 ms，全部 valid。无头 Chrome 实测点击 ELK 自动布局创建 `elkWorker-*.js`（约 1.48 MB 独立分包），约 449 ms 完成并写回 IR、0 错误。
- **第 1~3 轮交互与渲染增强已完成**：
  - 第 1 轮：导线线段 / 折点 / 标签独立拖拽移动与 IR 持久化（`scripts/verify-wire-drag.mjs`）。
  - 第 2 轮：简单参数化端子排与动态孔位 SVG，并新增 `terminal_configure` 工具（`scripts/verify-terminal-config.mjs`）。
  - 第 3 轮：画布端子孔 ↔ 右侧端子排面板双向高亮、机器人 CAN 总线标签避让（`scripts/verify-round3.mjs`）。
- **端子排参数化短接组（2026-12-24）**：
  - IR：`TerminalShortingGroup { groupId, units, portIds, side: internal|external, kind: shorting_bar|jumper, label?, bridges }`；短接组以共享 `groupId` 的 `bridges` 持久化在设备上，`getTerminalShortingGroups` 从 bridges 重建分组（兼容旧的无 groupId 单桥），网络合并/ERC/端子排视图/渲染均自动感知。`setTerminalShortings / addTerminalShortings / removeTerminalShorting / clearTerminalShortings / parseTerminalShortingText` 支持 `3 4 5; 20 21 22` 与 `3-5, 20-22` 简写；错误码 `GROUP_TOO_SMALL / DUPLICATE_UNIT / UNKNOWN_UNIT / UNIT_CONFLICT / BAD_KIND / BAD_SIDE / BAD_UNITS`，同侧同一端子只能属于一个短接组；失败不写入文档。
  - dsh：新增第 10 个端子工具 `terminal_shorting(path, strip, action: set|add|remove|clear, groups?, text?, groupIds?, units?, side?, kind?, label?, write?)`；`terminal_create` / `terminal_configure` 新增 `shorting` 参数与配置原子生效；`terminal_inspect` 返回 `shortingGroupCount / shortingGroups`；`terminal_bridge` 保留单对桥并提示多端子用 `terminal_shorting`。提示词（中英文 Markdown + `prompts.ts`）、`orchestrator.ts`（`TERMINAL_TOOLS` 10 个、短接意图优先 `terminal_shorting` 预览→确认写入）与测试同步；共 22 个 dsh 工具。
  - 编辑器：端子排面板新增独立「短接设定」区（`.term-shorting-box`）：结构化多组行编辑器（`.term-shorting-row`，每行 = 一组**内部插片短接**：端子号输入 `.term-shorting-input` + 移除 `.term-shorting-row-remove`；`+ 新增一组` `.term-shorting-add`；无侧/类型下拉，恒为柜内侧 `shorting_bar`）；「应用短接设定」按所有行整体替换内部短接组（`setTerminalShortings`，可并存多组；dsh 写入的柜外侧/跳线桥原样保留）；已生效组以芯片显示（`1-2-3`、`内部插片短接`），点 `×` 立即取消单个组；「取消全部短接」清空；错误信息本地化、成功提示；中英文词条齐全；Undo/Redo 与 Diff 走 `onCommitDoc`。E2E `terminal shorting groups can be parameterized, rejected, and cancelled` 覆盖：新增行、单行多组拒绝、越界拒绝、单组取消、两个内部插片短接组（1-2 与 4-5-6）并存、同侧冲突、英文界面、全部清空。
  - 画布短接显示（2026-12-24）：`render.ts` 的 `renderCanvasShortingOverlay(groups, unitCenters, orientation)` 在画布端子排节点上按短接组画**加粗黑色**连线（`SHORTING_LINK_COLOR = '#0f172a'`）沿中线串起号牌（`1 2 3` → 一条线从号牌 1 中心经 2 到 3，号牌重绘在线之上，数字清晰），互不重叠的多组都居中（如 1-2 与 3-4 各自 x=64），只有号牌范围重叠的组才按车道向右/向下偏移 4.5px；面板 `renderTerminalStripSvg` 同步改为中线（x=380，仅重叠组 +5px/车道）粗黑线 + 白描边重绘号牌数字；不再画到内部/外部螺孔。单测覆盖竖向/横向画布与面板短接渲染；无头 Chrome 在 LD-B10 现场接线样例 JP3 上验证 `1 2 3`、`5 6 7` 两组：画布节点 `<image>` 解码后的 SVG 含两组 `term-short-group`，粗黑线穿过 1–3 与 5–7 号牌；右侧面板 `.terminal-svg-box` 同步显示。
  - 文档：新增 [中文用户指南](USER_GUIDE.md) / [English User Guide](USER_GUIDE.en.md)（安装、界面、端子排与短接组、dsh 工具、FAQ）。
- **真实 `deepseek-harness` 联调**：
  - `pnpm dsh --profile headless --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml --dump-config` 正常合成。
  - 当前工具面已扩展至 **22 个工具**（12 `elecanvs_*` + 10 `terminal_*`，含 `terminal_configure` 与 `terminal_shorting`）；历史 Cordis `Loader` 挂载核验为 20/21 工具基线，`terminal_shorting` 的 dsh 实机挂载需在真实 dsh 会话中复验。
- **无头 Chrome CDP 核验**：10kV、10kV Diff 预览（ERC 1→0）、机器人示例、ELK 自动布局、端子排 Tab（添加短接片 1↔2）均 `0 console error / 0 page error`。
- **柜内端子示例核验**：59 个符号卡、默认柜内示例、功能模块引脚增删改、分组框/跨图引用/母线添加与属性面板、10kV/机器人示例切换均通过，`0 page error`；截图见 `test-results/editor-cabinet.png`。
- **母线修复浏览器回归**：10kV/机器人/柜内示例切换、AI Patch Diff 预览、确认应用、撤销均通过；主图与 MiniMap 单元格同步，无残留 `QTEST`，`0 console error / 0 page error`。
- **多页图纸浏览器回归**：S1/S2 切换、跨图引用属性跳转与画布双击跳转、S2 添加图元/重命名、非空图纸删除保护、空 S3 添加与删除均通过；MiniMap 与图纸页栏无重叠，`0 console error / 0 page error`（`scripts/verify-sheets.mjs`）。

---

## 五、下一步（Sprint 7 完成后）

Phase 0/1/2/5/6 已交付，Sprint 7（6.1/6.2/6.4/6.5）已完成，6.3 云同步按用户决定取消。后续候选见 `docs/PLAN.md`「后续候选」：

1. **大图渲染性能（P0 建议）**：X6 整图 DOM 渲染 2000 图元约 37.4 s（500 档 3.47 s），建议视口虚拟化/按页增量渲染；这是当前最大体验瓶颈。
2. **Phase 3 剩余**：3.3 外部符号批量导入（symblr CC0 / qelectrotech-elements CC-BY）、3.4 领域模板包、3.5 符号扩充；4.2 KiCad 暂缓。
3. **AI 评测扩展**：真实模型写路径已跑通单条 `rename_wire_label`（write 21.58 s PASS / preview 7.27 s PASS），可扩展多步、多页、端子排自然语言指令评测。
4. **发布与依赖**：npm 公开发布待维护者确认；GitHub Release 由 `v*` tag 触发（版本已升至 0.3.0）；Dependabot PR（`dev-tooling` 组升级后 E2E 失败）待排查。
5. **已知边界**：`lint` 25 条 react-hooks 警告；并行会话未跟踪的 `generic-port-layout.spec.ts`（失败）与 `wire-routing.spec.ts`（通过）不在 Sprint 7 提交范围；工作区中 6.1/6.2/6.4/6.5 改动待提交推送。

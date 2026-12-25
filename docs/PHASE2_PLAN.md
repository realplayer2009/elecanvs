# elecanvs 第二阶段优化计划（0.5.x 周期）

> 基线：`07ba937`（v0.4.2 之后，2026-12-25）
> 依据：[OPTIMIZATION_PLAN.md](OPTIMIZATION_PLAN.md)、[PLAN.md](PLAN.md)、[REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)、[PERFORMANCE.md](PERFORMANCE.md)、[SPRINT_METRICS.md](SPRINT_METRICS.md)
> 目标：v0.4.2 已把「功能完整 + 发布门禁」补齐；第二阶段把重心放到 **大图真的可用、AI 真的可靠、集成真的可移植**。

## 1. 起点（v0.4.2 实测）

| 指标                         | v0.4.2 值                                                    | 来源                                     |
| ---------------------------- | ------------------------------------------------------------ | ---------------------------------------- |
| 单元测试                     | 793 / 793（8 包）+ 14 node:test                              | `pnpm run test`                          |
| Playwright E2E               | 98 项 / 38 文件                                              | `pnpm run test:e2e`                      |
| 发布 E2E 门禁                | 32 项 / 10 文件                                              | `pnpm run test:e2e:gate`                 |
| X6 首屏（500 / 1000 / 2000） | 未复采（旧值 2000 档约 14.5 s，当时无动态 LOD）              | `docs/benchmark-x6.json`                 |
| 动态 LOD                     | 大图（>120 设备）在缩放 <45% 时走 overview；缩放进回切 full  | `viewportLod.ts` / `dynamic-lod.spec.ts` |
| 线号标签                     | 默认隐藏，属性面板勾选显示                                   | `07ba937`                                |
| DSH 兼容                     | 0.3.0-rc.5 实测（Web 侧栏 + 真实模型写闭环）；其他版本未验证 | `docs/DSH_INTEGRATION.md`                |

已知短板：

1. **首屏 LOD 是「先全量再降级」**：`renderLod` 取自 `zoomScale`，而大图导入时 `zoomScale` 仍是 1（100%），
   先按 full LOD 渲染一遍，`zoomToFit` 后才切 overview 再渲染一遍。
2. **LOD 阈值无滞后**：缩放停在 45% 附近会来回切换 full/overview。
3. **指标基线过期**：`SPRINT_METRICS.md` 还写着 752 单测 / 81 E2E。
4. **DSH 集成仍有本机绝对路径**：`cordis.patch.yml` 指向本机仓库；orchestrator 只有提示词约束没有运行时强制。
5. **KiCad 只导入顶层图**：层次化子图 / sheet pin / bus entry 未支持。

## 2. 任务表（按执行顺序）

| 编号 | 任务                            | 优先级 | 完成标准                                                                                                | 状态 |
| ---- | ------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- | ---- |
| P2-0 | 第二阶段计划文档                | P0     | 本文件落库，AGENTS/README 索引更新                                                                      | 完成 |
| P2-1 | 大图首屏 LOD 预判               | P0     | 载入大图时按预估适配比例直接选 overview；2000 档 X6 首屏 renderMs 中位 ≤ 8000 ms（原约 14.5 s）         | 完成 |
| P2-2 | LOD 阈值滞后与切换稳定性        | P1     | 45% 进 overview、50% 回 full 的滞后带；临界缩放不抖动；dynamic-lod E2E 通过                             | 完成 |
| P2-3 | 基准复采与门禁阈值              | P0     | 重跑 500/1000/2000 三档写入 `docs/benchmark-x6.json`；`perf:gate` 阈值同步；`PERFORMANCE.md` 更新       | 完成 |
| P2-4 | 指标基线刷新                    | P1     | `SPRINT_METRICS.md` 当前基线表更新到 0.4.2 实测并追加一行记录                                           | 完成 |
| P2-5 | DSH 集成可靠性                  | P1     | `cordis.patch.yml` 去本机绝对路径；orchestrator 对未知 mutation / 复合意图有运行时行为与测试；eval 扩展 | 完成 |
| P2-6 | 编辑器集成测试补齐（R-19 余项） | P1     | `useElecanvsGraph` / `x6Adapter` DOM 集成用例入 `test:e2e:gate`；覆盖率门禁保持                         | 完成 |
| P2-7 | KiCad 层次化导入                | P2     | 递归子图、sheet pin 接口；bus entry / 多 sheet 网表导出未做                                             | 部分 |
| P2-8 | 桌面分发（macOS / Windows）     | P2     | 打包脚本 + 产物校验（此前延后）                                                                         | 完成 |

## 3. 各项要点

### P2-1 大图首屏 LOD 预判

- **问题**：`renderLod = resolveViewportLodLevel(zoomScale, sheetDoc)`，导入时 `zoomScale` 初始为 1，
  大图先走 full LOD（X6 2000 图元约 14.5 s），`zoomToFit` 后 `scale` 事件才把它切到 overview，二次渲染。
- **方案**：
  1. `viewportLod.ts` 新增纯函数 `estimateFitScale(doc, viewport, { padding: 48, maxScale: 1 })`，复用 `getDocumentBounds`；
     没有图元或视口尺寸未知时返回 `null`。
  2. 文档载入（导入 JSON / 打开项目 / 模板 / 样例 / 切页）后、首次同步前，用预估适配比例决定 LOD；
     预估比例低于 overview 阈值时直接按 overview 渲染，避免「full → overview」两遍。
  3. 预估比例与 `zoomToFit` 实际比例可能略有差异，由 P2-2 的滞后带兜底。
- **验收**：`estimateFitScale` 单测（空文档 / 视口过小 / 上限 1 / 大图）；dynamic-lod E2E 仍通过；
  基准 2000 档 renderMs 中位 ≤ 8000 ms；`perf:gate` 通过。

**落地记录（2026-12-25）**

- 首屏预判：`App.tsx` 在 `zoomToFit` 前用 `estimateFitScale(doc, canvasSize)` 预判适配比例决定 `renderLod`；
  导入 / 打开项目 / 模板 / 切页 / DSH 导入都经 `requestFitView()`，由 `fitPending` 在画布尺寸就绪后再执行一次 `zoomToFit`。
- 实测：2000 档预估适配比例约 46%，但 full 细节在 46% 时仍需 12.5 s → 追加**按规模分级阈值**：
  `overviewScaleThreshold(deviceCount)` 对 >400 设备的图要求 scale ≥ 100% 才回 full（`HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD`）。
- 根因级发现：导入 2000 档 12.7 s 的 CPU profile 里 **7.0 s 花在 X6 端口标签布局的 `toResult` → lodash `defaultsDeep`**
  （每端口每次布局都深合并一遍默认值）。overview 端口组改挂 no-op 布局 `elecanvs-overview`
  （`Graph.registerPortLabelLayout`，无标签也无需默认值），overview 的端口仍可磁吸。
- 复采（`docs/benchmark-x6.json`，Chrome 159 headless，3 次中位）：500 → **3154 ms**，1000 → **5253 ms**，2000 → **4797 ms**（此前 2000 档 12464 ms）。
- 验证：`pnpm --filter @elecanvs/editor test` 205/205；`dynamic-lod.spec.ts` 通过；`tsc --noEmit`、eslint 通过。

### P2-2 LOD 阈值滞后

- `OVERVIEW_SCALE_THRESHOLD = 0.45` 进 overview，回到 full 需要 `scale ≥ 0.5`（新增 `FULL_SCALE_THRESHOLD`）。
- `resolveViewportLodLevel(scale, doc, previous?)` 可选传入上一次级别，落在滞后带内时保持不变。
- 验收：单测覆盖滞后带两个方向；`dynamic-lod.spec.ts` 通过。

**落地记录（2026-12-25）**

- `viewportLod.ts`：新增 `FULL_SCALE_THRESHOLD = 0.5` 与 `fullDetailScaleThreshold(deviceCount)`（>400 设备仍为 100%，无滞后带）；
  `resolveViewportLodLevel(scale, doc, previous?)` 在 `[overviewScaleThreshold, fullDetailScaleThreshold)` 带内返回 `previous`，不传时按 full 处理（兼容旧调用）。
- `App.tsx`：`lastRenderLod` 状态记住上一 LOD，`renderLod` 以它作为 `previous` 参与判定，`useEffect` 仅在级别实际变化时回写（返回 prev 不触发渲染）；首屏 `fitPending` 预判分支不变。
- 测试：`viewportLod.test.ts` 新增滞后带两个方向 + huge 无滞后带用例（editor vitest 207/207）；
  `dynamic-lod.spec.ts` 放大断言改到 50%（带内保持 overview，到 50% 才回 full），缩小仍以 45% 为界。
- 验证：`tsc --noEmit`、eslint（0 warning）、`arch:check`、`pnpm --filter @elecanvs/editor build`、`dynamic-lod.spec.ts` 1 passed。

### P2-3 基准复采与门禁阈值

- `node packages/editor/scripts/benchmark-x6.mjs --sizes 500,1000,2000 --runs 2 --build --json docs/benchmark-x6.json`。
- 用新中位更新 `scripts/performance-gate.mjs` 的 X6 阈值（留 ~2x 余量，不设不可达阈值）。
- 同步 `docs/PERFORMANCE.md`、`docs/performance-gate-report.md`。

**落地记录（2026-12-25）**

- 复采已在 P2-1 完成：`docs/benchmark-x6.json`（2026-12-25T09:39Z，3 次中位）500 → **3154.3 ms**，1000 → **5253.3 ms**，2000 → **4797.2 ms**（DOM 10269 / 20016 / 24495，最长 longtask 2969 / 4934 / 4143 ms）。
- `scripts/performance-gate.mjs`：`X6_BUDGETS` 由 8000 / 20000 / 60000 收紧到 **6000 / 11000 / 10000**（约 2× 当前中位）。
- `docs/PERFORMANCE.md`：X6 基准节按 2026-12-25 数据重写（实际图元 520 / 1014 / 2002，JSON 192.9 / 375.1 / 739.6 KB，X6 节点/边、DOM 节点、longtask、heap 全表），预算说明同步；`pnpm run perf:gate` 重生成 `docs/performance-gate-report.md`（PASS）。
- 解读：2000 档从 37.4 s → 4.8 s（动态 LOD + 首屏预判 + no-op 端口标签布局）；1000 档 312 设备未达 huge 阈值仍走 full（5.25 s）。

### P2-4 指标基线刷新

- `docs/SPRINT_METRICS.md`「当前基线」表更新为 0.4.2 实测值（793 单测、98 E2E、gate 28、Lint 0/0、覆盖率）。
- 追加一行 `2026-12-25 | v0.4.2 发布` 记录。

**落地记录（2026-12-25）**

- `docs/SPRINT_METRICS.md` 当前基线表：单测 **800/800（83 文件，8 包）**（P2-1/P2-2 新增 4 条 viewportLod 用例后实测）、E2E **98/98（38 文件）**、发布门禁 **28/28（9 文件）**、X6 中位 3154/5253/4797 ms、覆盖率编辑器 70.76% 语句 / 63.97% 分支 / 73.23% 函数 / 72.84% 行（`pnpm run test:coverage` 8 包门禁 PASS）。
- 追加两行记录：`v0.4.2 发布`（793 单测、98 E2E）与 `第二阶段 P2-1–P2-3`（800 单测、X6 2000 档 12464 → 4797 ms）。

### P2-5 DSH 集成可靠性

- `cordis.patch.yml` 里的本机绝对路径 → 用 `pnpm run dsh:patch` 的可移植产物或相对路径方案；
  需确认 DSH 对 `rootDir` 的解析（`exec.agent.session` → `workingDirectory.get` 已存在）。
- orchestrator：未知 mutation → `unsupported`；复合意图 → 多步计划或追问（先有测试再改行为）。
- eval：多步 / 多页 / 端子排自然语言指令补充到 `eval/instructions.json`。

**落地记录（2026-12-25）**

- `cordis.patch.yml`：插件入口改为相对 patch 文件的 `./packages/...`（DSH `anchorInsertedPluginNames` 锚定为 `file://` URL，0.3.0-rc.5 应用内置版与 0.1.5-rc.2 源码仓库均用 `--dump-config` 核对）；`rootDir` 改为 `!!js process.env.ELECANVS_ROOT || process.cwd()`（仅无会话回退，会话内始终取 `exec.agent.session.header.cwd`）。`pnpm run dsh:patch` 的绝对路径生成器保留作旧版 DSH 兜底；README / 双语教程 04 / DSH_INTEGRATION 同步。
- `orchestrator.ts`：新增 `unsupported` 工作流——端子排未知 mutation（删除 / 改名 / 改标签 / 调整…）不再静默降级为只读或伪造 `terminal_configure`，而是 `steps: []` + 明确追问；复合意图（逗号 / 并 / 然后 / then / and 切分后出现 ≥2 个不同 workflow）返回 `clarify` 追问拆分；同一 workflow 的多段（如两组短接、BOM+接线表）仍合并为一个计划。
- `orchestrator.test.ts` 45 → 59 条（含 unsupported 5 例、复合意图 4 例、单 workflow 合并）；`eval/instructions.json` 14 → 18 条（unsupported / 复合 / 多页 nested-control-cabinet / 端子排只读查看）。规划器仍是纯函数、建议性计划，**不是运行时硬拦截**；运行时边界仍是 host 工具校验与写审批。

### P2-6 编辑器集成测试（R-19 余项）

- 为 `useElecanvsGraph`（渲染/重渲染/清理）、`x6Adapter`（节点/端口/标签 DOM 契约）补 DOM 级集成用例，
  并入 `test:e2e:gate`（控制数量，保持 30 s 级）。

**落地记录（2026-12-25）**

- 新增 `packages/editor/harness.html` + `src/testHarness.tsx`（第二个 Vite 入口，`vite.config.ts` 多入口）：用真实 AntV X6 图挂载 `useElecanvsGraph`，通过 `window.__elecanvsHarness` 暴露 `render(doc,{lod})` / `unmount()` / `mount()` / `graphId()` / `counts()` / `syncCount()`。
- 新增 `e2e/graph-harness.spec.ts` 4 项（约 2 s）：设备/端口/标签/导线 DOM 契约（6 节点、11 端口与标签、w8 边）；同图原地重渲染（`graphId` 不变、`sb1` 节点仍是同一 DOM 元素、改位号只更新标签文本）；删除设备后节点/标签/边同步移除（6→3 节点、9 端口）；`overview` 隐藏端口标签、`full` 恢复；卸载后 `graphId` 为 null、`.x6-graph` 清零、迟到 `elecanvs-theme-change` 不抛错，重挂载得到新 graph 实例。
- `packages/editor/package.json` 的 `test:e2e:gate` 加入该 spec：**32 项 / 10 文件，实测 19.0 s**（原 28 项 / 9 文件 21.5 s）。`docs/RELEASE.md`、`AGENTS.md`、`docs/SPRINT_METRICS.md`、`docs/REVIEW_BACKLOG.md` R-19 同步。

### P2-7 KiCad 层次化导入（P2）

- 递归 `Sheet` / `extends`、`hierarchical_label` / sheet pin 映射、bus entry；多 sheet 网表导出。
- 先写失败的 fixture 测试，再实现。

**落地记录（2026-12-25）**

- `packages/importers/src/kicad.ts`：`importKicadSchematic(text, { sheetFiles })` 按 BFS 递归子图纸；`(sheet …)` 生成块设备（`generic_component`，`meta.kicadSheetFile`，端口来自 sheet pin 并按四边位置排布）；子图纸同名 `hierarchical_label` 生成接口设备（`terminal_block`，`meta.sheetInterface` / `interfacePortId` / `parentDeviceId`）并与父 sheet pin 接线；`document.sheets` 写入 `parentSheetId` / `order` / `folioNumber`；每张图纸独立建网（同名标签不跨页合并）；循环引用、重复文件只导入一次并告警；缺 `sheetFiles`、缺同名 label、解析失败都有中文提示；`instances` 按所在页 `instancePath` 选位号。
- `packages/dsh-plugin/src/index.ts`：`elecanvs_import_kicad` 新增 `sheetPaths`（string[]，最多 32 个，`assertSafePath` 限制在工作区）并在 execute 中读取为 `sheetFiles`。
- 测试：`kicad-hierarchy.test.ts` 6 项（块设备/接口/跨层连通、无 sheetFiles、循环与重复引用、缺 label、跨页不合并、instance path 位号）；golden fixture `kicad-hierarchy-{root,power}.kicad_sch` + `.expected.json`；`kicad-tools.test.ts` 新增 sheetPaths 用例。importers 50/50、dsh-plugin 117/117、全仓 822/822（84 文件）。
- 未做（留待后续）：bus / bus entry、多 sheet 网表导出、编辑器 UI 多文件选择；外观仍为简化功能符号。

### P2-8 桌面分发（P2）

- macOS（arm64 dmg/zip）与 Windows（nsis）打包；产物校验和与 release 附件。此前用户决定延后，待 P0–P1 收口后再启动。

**落地记录（2026-12-25）**

- 取舍：不引入 Electron/Tauri；复用现有 `standalone-server.mjs` + Vite dist 打 zip，桌面启动器调用系统 Node `>=22.13`。macOS `Elecanvs.app`（Info.plist + bash 启动器 + `Contents/Resources/app/{server.mjs,dist}`），Windows `Elecanvs.cmd`。
- 新增 `scripts/package-desktop.mjs`：确定性 zip 写入（deflateRaw + CRC32，固定时间戳，UTF-8 名，launcher 0o755）；`--platform all|mac|win`、`--out`、`--dist`、`--version`、`--commit`；输出两个 zip、`.sha256` sidecar、`desktop-manifest.json`，包内 `SHA256SUMS.txt` / `manifest.json` / `README.md` / `LICENSE`。
- `scripts/standalone-server.mjs`：`resolveDistDir` 支持 `--dist`、`ELECANVS_DIST`、仓库 `packages/editor/dist` 与桌面包 `app/dist`；主模块守卫改 `realpathSync` 比较（修复 `/tmp` 符号链接下启动器静默退出）；启动器用 `pwd -P`。
- 测试：`scripts/package-desktop.test.mjs` 7 项（CRC32 校验向量、zip 结构与权限、mac/win 布局、缺构建报错、CLI 端到端、参数解析）+ `standalone-server.test.mjs` 3 项（含 `resolveDistDir` 优先级）；`pnpm run desktop:test` 通过。真实冒烟：mac 包解压 → 启动器 → `curl` 200、`shasum -c` 37 个文件 OK。
- CI 新增 `desktop:test` + standalone-server 测试步骤；Release 工作流新增打包步骤并把 zip / `.sha256` / `desktop-manifest.json` 一并上传。文档：`docs/DESKTOP.md`、`README.md`、`docs/RELEASE.md`、`CHANGELOG.md`、`AGENTS.md`、`docs/SPRINT_METRICS.md`。
- 未做（留待后续）：dmg / nsis 安装器、代码签名与公证、内置 Node 运行时、自动更新、Windows 真机验证。

## 4. 节奏与规则

- 一次只做一个可独立验收的任务；每批改动单独提交，写明问题 / 根因 / 方案 / 验证命令 / 残余风险。
- 每批四门禁：`format:check`、`lint`、`typecheck`、相关 `test`；涉及构建/文档时加 `build`、`docs:verify`、`release:check`。
- 每轮至少交付一个可验证改进；完成的条目在本文件与 Timeline 标记，并在 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md) 勾选对应项。
- 需要产品决策的（是否公开发 npm、是否删旧导出 API、是否改项目包格式）先列方案等确认，不阻塞其他任务。
- 破坏性操作（删除数据、批量迁移、发布）必须先确认。

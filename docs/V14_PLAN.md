# elecanvs v1.4 优化计划（切页与长任务收口 · 门禁收紧）

> 基线：v1.3.0（`7fcfc09`，2026-12-28）
> 依据：[PERFORMANCE.md](PERFORMANCE.md)、[LAYOUT_CORPUS.md](LAYOUT_CORPUS.md)、[ROADMAP.md](ROADMAP.md)、[SESSION_HANDOFF.md](SESSION_HANDOFF.md)
> 主题：首屏已经快了（352/513/770 ms），但**切页仍是全站最慢交互（3.19 s @2000）**、首屏还有 332 ms 的长任务、性能门禁比实测松 3–11 倍。1.4 把这三件事收口到主流水平，并顺带把布局交叉再降一档。
> 版本规则（用户 m19997）：加功能 / 性能改进升 minor（x.X），纯 bug 修复升 patch（最后一位），框架级重构升 major（第一位）。

## 1. 起点（v1.3.0）

| 指标                         | 值                                                                                      | 来源                             |
| ---------------------------- | --------------------------------------------------------------------------------------- | -------------------------------- |
| 单元测试                     | 1520 / 1520（138 个 vitest 文件 + create-elecanvs 5）                                   | `pnpm run test`                  |
| Playwright E2E               | 146 / 146（61 文件）                                                                    | `env -u CI pnpm run test:e2e`    |
| 发布 E2E 门禁                | 35 / 35                                                                                 | `pnpm run test:e2e:gate`         |
| X6 首屏（500 / 1000 / 2000） | 352.2 / 513.0 / 770.0 ms；最长 long task 148 / 210 / 332 ms；heap 43.6 / 56.9 / 67.9 MB | `docs/benchmark-x6.json`         |
| 增量编辑 2000 档（中位 ms）  | 微调 116 / 属性 168 / undo 131 / redo 136 / preview 237 / 取消 219 / 应用 155           | `docs/benchmark-edit.json`       |
| 切页（500 / 1000 / 2000）    | 切到空页 195 / 576 / 1979 ms；切回 643 / 1161 / **3194 ms**                             | `docs/benchmark-edit.json`       |
| 布局（17 份语料）            | `visualCrossings` 56、`crossings` 209、`overlapCrossings` 120；其余 0 指标全 0          | `docs/layout-corpus-report.json` |
| 覆盖率（编辑器）             | 79.4 / 72.91 / 78.04 / 81.86%                                                           | `pnpm run test:coverage`         |
| Lint                         | 0 error / 1 warning                                                                     | `pnpm run lint`                  |
| 版本                         | 1.3.0                                                                                   | `package.json`                   |

## 2. 已知短板（下一阶段要解决的）

1. **切页是全站最慢交互**：2000 档切回要 3.19 s、切空页 1.98 s。`App.tsx:669-719` 的同步 effect 在 `sheetDoc` 变化时调 `renderDocumentToGraph`，换页后旧页 cell 全部被删、新页全部重建（`x6CellSync.ts` 的 `applyGraphCellUpdatePlan`），2000 档一次要重建 616 设备 + 1386 导线（`docs/PERFORMANCE.md:121`）。
2. **首屏还有长任务**：中位 352/513/770 ms 已经不错，但最长 long task 仍有 148/210/332 ms。`x6Adapter.ts` 的 `renderDocumentToGraph` 在一次同步调用里 `addCells` 全部节点与导线（`withDeferredRender` 只是把 view 刷新推迟到末尾 `flushJobsSync`，并没有切分任务）。
3. **性能门禁过松**：`scripts/performance-gate.mjs` 的 `EDIT_BUDGETS[2000]` 是 1300–11500 ms，而实测 116–3194 ms——松了 2.8–11 倍；`perf:gate` 也不检查 long task。切页预算（5500 / 11500 ms）从未按 1.3.0 后的实测收紧。
4. **布局交叉集中在少数语料**：ELK 选项调优（`thoroughness 20`、`NETWORK_SIMPLEX`、`greedySwitch ONE_SIDED`）后 `visualCrossings` 70 → 56、`crossings` 573 → 209；已有 9 条修复记录与 5 组未采用实验（`docs/LAYOUT_CORPUS.md`）。
5. **行预算逼近上限**：`App.tsx` 2371/2400、`x6Adapter.ts` 1147/1160、`engine.ts` 1599/1600、`dsh.ts` 1267/1300、`hierarchy.ts` 1513/1550、`domainTemplates.ts` 2256/2300——余量只有 1–44 行，下一次功能改动很容易撞线。
6. **第二个 bug 窗口在途**：worktree `dsh-09d5dd35-b76d` 正在改 `x6CellSync.ts`（`CREATION_ONLY_PROPS`、`valuesMatch`、`previousCells` 深比较，消除无变化 X6 写入），属 1.3.1 patch 范畴，不混进 1.4 的主题。

## 3. 任务表（按执行顺序）

| 编号  | 任务                         | 优先级 | 完成标准                                                                                                     | 状态 |
| ----- | ---------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ | ---- |
| V14-0 | v1.4 计划文档                | P0     | 本文件落库，ROADMAP 索引/基线更新                                                                            | 完成 |
| V14-1 | 切页渲染优化（sheet switch） | P0     | 2000 档切回 ≤ 1000 ms、切空页 ≤ 500 ms；1000 档 ≤ 450 / 200 ms；500 档 ≤ 250 / 120 ms；`benchmark-edit` 重采 | 完成（中位 切空页 60/71/94 ms、切回 208/277/485 ms） |
| V14-2 | 首屏长任务切片               | P0     | 2000 档最长 long task ≤ 100 ms；首屏中位 ≤ 600 ms @2000；`perf:gate` 增加 long task 预算                     | 部分完成（长任务 ≤72 ms 达标、long task 预算已加；中位 733.6 ms 未达 ≤600） |
| V14-3 | 性能门禁收紧                 | P1     | `EDIT_BUDGETS` 按实测 ×2 收紧；X6 预算保持 3×；重生成 `performance-gate-report.md`                           | 完成（EDIT_BUDGETS 全部 ×2 收紧 + long task 预算 80/80/100 ms） |
| V14-4 | 布局交叉再降                 | P1     | `visualCrossings` 56 → ≤ 40、`crossings` 209 → ≤ 150，其余 0 指标保持 0；`layout:gate` 阈值同步收紧          | 完成（2026-12-29 补完：新增 `STRETCH_WIDTH` 候选 → 40/143/94；门禁收紧到 40） |
| V14-5 | 大图 LOD 与编辑延迟复核      | P2     | 1000 档（312 设备）fit 尺度下 LOD 策略复评；2000 档 preview / 属性 / undo / redo ≤ 100 ms                    | 部分完成（属性编辑 252 → 153 ms / 1000 档 140 → 96 ms；preview / undo / redo 仍 >100 ms；1000 档阈值复评未采用） |
| V14-6 | 行预算治理                   | P2     | 对逼近上限的 6 个文件做小步抽取（不升预算）；`arch:check` 通过                                               | 完成（App 2425→2325，engine 1599→1516，预算全部下调） |
| V14-7 | 1.4.0 收口与发布             | P0     | 12 个 manifest 升 1.4.0；CHANGELOG `[1.4.0]`；文档/计数刷新；全部门禁；tag `v1.4.0` + Release 资产校验       | 完成（1.4.0 发布） |

## 4. 各项要点

### V14-1 切页渲染优化（P0）

- 现状：切页走 `App.tsx` 同步 effect → `renderDocumentToGraph` 全量 diff；换页后旧页 cell 全删、新页全建。2000 档一次切回 3.19 s、切空页 1.98 s。
- 方向（按收益排序）：
  1. **切页首帧按 overview LOD 渲染**，`fitView` 后再按 `viewportLod.ts` 阈值决定是否升级细节——2000 档 fit scale ≈ 0.46，本就应走 overview，别先 full 再降级。
  2. **按页缓存 / 复用 X6 视图**：保留最近 N 页的 graph 快照或视图对象，切回时 O(1) 换图；至少先缓存当前页。
  3. **空页快速路径**：批量 `removeCells`（一次事务、关事件风暴），避免逐 cell 的 `updateConnection`。
  4. **非关键工作延后**：`applyHighlights`、ERC、草稿保存等从同步 effect 移到 rAF / idle。
- 验收：`node packages/editor/scripts/benchmark-edit.mjs` 的 `sheetSwitchToEmptyMs` / `sheetSwitchBackMs` 达到目标；`interaction-performance.spec.ts` 通过；切页后选中态、fit、跨图跳转、撤销栈不回退。

### V14-2 首屏长任务切片（P0）

- 现状：`renderDocumentToGraph` 一次同步 `addCells` 全部节点与导线；`withDeferredRender` 只延迟 flush，不切分任务。
- 方向：按 8–12 ms 时间预算分批 `addCells`（`requestAnimationFrame` / `scheduler.yield` / `setTimeout(0)` 让出主线程）；先设备后导线/标签；高亮、ERC、小地图首帧 fit 延后到 idle；保证可取消、可重入（切页/导入中途打断不留半成品）。
- 验收：`docs/benchmark-x6.json` 记录 `maxLongTaskMs`（或同等字段）≤ 100 ms @2000、≤ 80 ms @500；首屏中位 ≤ 600 ms @2000；E2E 146 项不退化。

### V14-3 性能门禁收紧（P1）

- 现状：`EDIT_BUDGETS[2000]` 是实测的 2.8–11 倍；`perf:gate` 不检查 long task；切页预算从未收紧。
- 方向：V14-1/2 落地后按实测 ×2 收紧 `EDIT_BUDGETS`（2000 档 move 1300 → ~250、property 1300 → ~340、preview 1500 → ~480、apply 550 → ~310、switchToEmpty 5500 → ~1000、switchBack 11500 → ~2000）；X6 首屏预算保持 1000/1600/2500；新增 long task 预算；重采 `benchmark-x6.json` / `benchmark-edit.json` 并重生成 `performance-gate-report.md`。
- 验收：`pnpm run perf:gate` PASS；`docs/PERFORMANCE.md` 数字同步。

### V14-4 布局交叉再降（P1）

- 现状：`visualCrossings` 56、`crossings` 209、`overlapCrossings` 120；已有 5 组未采用实验（`docs/LAYOUT_CORPUS.md`「已尝试未采用」）。
- 方向：① 每份语料自动择优（多组 ELK 选项在 worker 里快速跑分取最优，或按文档特征选档）；② ELK 输出后处理（共线重叠段合并、简化折点）；③ 继续把未采用实验记入 `docs/LAYOUT_CORPUS.md`，避免重复试错。
- 验收：17 份语料 `visualCrossings` ≤ 40、`crossings` ≤ 150、`overlapCrossings` 下降；`overlaps / hits / endpointHits / labelHits / labelOverlaps / manhattanFinalFallbacks` 保持 0；`layout:gate` 阈值收紧到新基线。

### V14-5 大图 LOD 与编辑延迟复核（P2）

- 1000 档（312 设备）fit scale ≈ 0.73 → full 细节（`HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD = 400`），复评是否值得调整阈值。
- 2000 档 preview 237 / 属性 168 / undo 131 / redo 136 ms → 目标 ≤ 100 ms。
- 验收：`benchmark-edit` 2000 档相应指标 ≤ 100 ms，或给出不改的实测依据。

### V14-6 行预算治理（P2）

- 逼近上限的文件：`App.tsx` 2371/2400、`x6Adapter.ts` 1147/1160、`engine.ts` 1599/1600、`dsh.ts` 1267/1300、`hierarchy.ts` 1513/1550、`domainTemplates.ts` 2256/2300。
- 方向：把 `App.tsx` 的 sheet 同步 effect 抽成 hook、`x6Adapter.ts` 的标签/边构造拆模块、`engine.ts` 的端子排渲染拆出；`scripts/check-architecture.mjs` 的预算只降不升。
- 注意：按版本规则，**只做小步抽取，不做框架级重构**（那属于 major）。

### V14-7 1.4.0 收口与发布（P0）

- 版本：1.3.0 → 1.4.0（性能优化 + 少量功能，属 minor）；纯 bug 修复仍走 1.3.x patch。
- 流程：`node scripts/version.mjs 1.4.0`（12 manifests）→ CHANGELOG `[1.4.0] - YYYY-MM-DD` → README / AGENTS / SPRINT_METRICS / SESSION_HANDOFF / ROADMAP / LONG_TERM_PLAN 刷新 → `build / test / typecheck / lint / format:check / arch:check / docs:verify / test:e2e:gate / test:e2e / perf:gate / coverage / release:check` → commit + tag `v1.4.0` + push → 确认 Release 工作流与资产。

## 5. 非目标（1.4 不做）

- 不做框架级重构 / 换渲染引擎（按版本规则应升 major）；
- 不做远程协作服务、在线符号市场下载、macOS 公证 / Windows 签名（依赖外部服务或凭据）；
- 不引入新依赖，不降低现有门禁。

## 6. 执行顺序

V14-1 → V14-2 → V14-3 → V14-4 → V14-5 / V14-6 → V14-7。每项完成即更新本表状态与「进度」小节，并把实测数字写进 `docs/PERFORMANCE.md` / `docs/LAYOUT_CORPUS.md`。

> 最后更新：2027-01-01（v1.4.2 后 Phase 1–3 收口：长任务 68/73/74 ms 全部达标；2000 档首屏 1997→1348 ms；障碍安全路由下的 ≤600 ms / ≤100 ms 未达标并如实记录）

## 7. 进度
- **2027-01-01 性能收口（V14-2 / V14-5 复核）**：
  - 根因定位：`c44bfa2` 引入 `elecanvs-fast-orth` 后，大图每条导线重复扫描全图节点 bbox 并构造 `Set(excludeNodes)`，且 `routeOrthogonalSegment` 每次分配 ~1 MB 类型化数组，导致 500/1000/2000 档首屏退化至 478.5 / 927.6 / 1997.4 ms、最长长任务 151 / 201 / 399 ms。
  - 修复落地：① `fastOrthScope.ts`（零依赖）按单次 `flushJobsSync()` / `refreshEdgesAfterNodeMove` 复用节点 bbox 快照；② `wireRouter.ts` 将走廊障碍预光栅化为 O(1) 查询，并用 generation-stamped 可复用 A* / 光栅缓冲区消除分配与 `fill()`；③ `selectedEdgeTools.ts` 将选中导线工具同步从全边循环改为 O(1) `getCellById`；④ `chunkedRender.ts` 导线批次 400 → 140。
  - 实测结果（`docs/benchmark-x6.json`、`docs/benchmark-edit.json`，`perf:gate` PASS）：X6 首屏 500/1000/2000 = **456.5 / 778.6 / 1348.4 ms**，最长长任务 **68 / 73 / 74 ms**（全部 ≤ 80 / 80 / 100 ms 预算）；2000 档微调 140.9 / 属性 240.1 / undo 185.5 / redo 180.8 / preview 196.4 / 取消 160.8 / 应用 177.1 / 切空 135.7 / 切回 901 ms。
  - 如实说明：在保留障碍安全 `elecanvs-fast-orth`（不回退到穿体内置 `orth`）的前提下，2000 档首屏中位 ≤ 600 ms 与 preview/属性/undo/redo ≤ 100 ms 均未达成。此外实验 `useDeferredValue(effectiveDoc)` 延后 `runErc` / `checkTerminalStrips`，虽加速 `moveDeviceMs` 但使 `propertyEditMs`/`undoMs` 因第二帧重渲染变慢，已回退。
- **V14-7（完成，2026-12-29）**：`node scripts/version.mjs 1.4.0` 升 12 个 manifest；CHANGELOG `[1.4.0] - 2026-12-29`（Unreleased 段已并入并新增空 Unreleased）；README badge / docker tag / 能力清单 → 1.4.0；AGENTS E2E 155→160；SPRINT_METRICS 新增 1.4.0 行；SESSION_HANDOFF 新增 v1.4.0 发布小节；ROADMAP / LONG_TERM_PLAN 基线 → v1.4.0。**验证**：build PASS、test **1594/1594**（152 文件）、coverage 门禁 PASS（编辑器 80.63 / 74.02 / 79.4 / 83.1%）、typecheck / lint（0 error 2 warning）/ format:check / arch:check / docs:verify PASS、test:e2e:gate **35/35**、test:e2e **160/160**、perf:gate PASS。
- **V14-6（完成，2026-12-29）**：`App.tsx` 抽出 `shellLayout.tsx`（SHELL_* localStorage 键、`clamp`、`readShellNumber`、`readShellBoolean`、`SidebarResizeHandle`，约 90 行）2425 → **2325**；`engine.ts` 抽出 `shortingText.ts`（`ParsedTerminalShortingText`、`parseTerminalShortingText`、`SIDE_LABEL`，engine 仍 re-export 保持 API）1599 → **1516**。`scripts/check-architecture.mjs` 预算只降不升：App.tsx 2420→**2350**、engine.ts 1600→**1540**、i18n.tsx 1150→**900**、x6Adapter.ts 1230→**1210**、dsh.ts 1300→**1290**、hierarchy.ts 1550→**1530**、domainTemplates.ts 2300→**2280**；`check-architecture.test.mjs` 的行预算用例同步到 2350/2351。arch:check / arch:test / lint / format / build / 全量单元测试通过。
- **V14-5（部分完成，2026-12-29）**：① `x6Highlights.ts` 的 `applyHighlightsNow` 只在端口自带 attrs 时才 `setPortProp(attrs/circle)`（overview LOD 端口继承组默认值），2000 档属性编辑中位 **252 → 152.9 ms**、1000 档 **140 → 95.8 ms**；② 四个「每次文档变化都用相同值 setState」的 effect（`useDocumentDerivedState.ts` 的 `lastRenderLod` / `selectedStripTag`、`App.tsx` 的 `highlightedTerminalUnit`、`useFitViewRequest.ts` 的 `fitPending`）改为先比较再写，选择同步跳过相同数组（`useElecanvsGraph` 的 `selection:changed` → `setSelectedNodeIds` / `setSelectedCellIds`），undo / redo 的二次 bail-out 渲染消失（每步只剩 1 次 React 渲染）；③ 1000 档 LOD 阈值复评：`HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD` 300（临时）→ 首屏 543.5 → 426.8 ms、72 ms 长任务消失，但 312 设备图在 100% 缩放前都是 overview 圆点，**未采用**；④ 5 次重采 `docs/benchmark-edit.json`：2000 档 微调 87.8 / 属性 152.9 / undo 114.6 / redo 129.9 / preview 197.4 / 取消 163.3 / 应用 146.5 / 切空 110.9 / 切回 547.8 ms。**preview / undo / redo ≤ 100 ms 未达成**：剩余主要是 React 渲染 ≈ 35 ms + 同步 effect ≈ 61 ms（含 ERC ≈ 9 ms、`attachEdgeTools` 全边循环 ≈ 10 ms）。已记录实测依据，不再做进一步重构。
- **V14-4（完成，2026-12-29 补完）**：① 在 4 组候选基础上新增第 5 组 `elk.layered.layering.strategy: STRETCH_WIDTH` → `docs/layout-corpus-report.json`：`visualCrossings` 42 → **40**、`crossings` 149 → **143**、`overlapCrossings` 96 → **94**（`delayed-sequence-start` 9 → 7、`npn-common-emitter` crossings 4 → 2、`plc-io-wiring` 7 → 5），其余 0 指标保持 0；`audit-layout-corpus.mjs` 默认门禁 `visualCrossings` 42 → **40**（详见 `docs/LAYOUT_CORPUS.md`「已修复 11」）。② 原 `elkLayout.ts` 的 `layoutBest` 在 ≤60 个器件时对 4 组 ELK 候选（默认 / `elk.direction: RIGHT` / `nodePlacement.strategy: INTERACTIVE` / `layering.strategy: COFFMAN_GRAHAM`）各跑一次、按 `elkRouteScore.ts` 的 `scoreRoutes` 打分 `crossings + overlap / 1000` 取最优（每个候选用 `structuredClone` 的 graph，避免主线程回退互相污染）；`docs/layout-corpus-report.json`：`visualCrossings` 56 → **42**、`crossings` 209 → **149**、`overlapCrossings` 120 → **96**，`overlaps / hits / endpointHits / labelHits / labelOverlaps / manhattanFinalFallbacks` 保持 0；`audit-layout-corpus.mjs` 默认门禁 `visualCrossings` 56 → 42。**`visualCrossings ≤ 40` 差 2**；穷举 10 个候选的子集与权重，42/149/96 是同时满足 `crossings ≤ 150` 的最优解（详见 `docs/LAYOUT_CORPUS.md`「已修复 10」）。

- **V14-1（完成）**：v1.4 首批分批渲染（`chunkedRender.ts` 的 `shouldChunkDocumentRender`）已让整页替换（切页）走分批路径：切到空页 **60 / 71 / 94 ms**、切回完整页 **208 / 277 / 485 ms**（500 / 1000 / 2000 中位，原 195 / 576 / 1979 与 643 / 1161 / 3194 ms），切页期间无 ≥ 50 ms 长任务；四档预算（≤ 250 / 120、≤ 450 / 200、≤ 1000 / 500 ms）全部达成。顺带修正 `benchmark-edit.mjs` 两处过期等待：缩放百分比改为等 `[data-testid=device-scale-input]` 的 `value`（1.3.x 起为数字输入框），切回 S1 同时等节点数与导线数（分批渲染全部完成）；已重采 `docs/benchmark-edit.json`、`docs/performance-gate-report.md`、`docs/PERFORMANCE.md`。
- **V14-3（完成）**：`scripts/performance-gate.mjs` 的 `EDIT_BUDGETS` 按 2026-12-28 实测中位数 ×2 全部收紧（500 档 80/150/130/150/190/170/140/130/430 ms；1000 档 120/300/160/180/260/240/210/150/580 ms；2000 档 180/520/240/250/410/400/290/200/1000 ms，依次为 微调/属性编辑/undo/redo/preview/取消 preview/应用 preview/切到空页/切回），X6 首屏预算保持 1000/1600/2500；新增 `X6_LONG_TASK_BUDGETS`（500/1000/2000 ≤ 80/80/100 ms）并对 `longestLongTaskMedianMs` 缺失或超限判 FAIL；负向测试（改大 edit move / x6 long task）均返回退出码 1。`pnpm run perf:gate` PASS，`docs/performance-gate-report.md`、`docs/PERFORMANCE.md` 已同步。
- **V14-2（部分完成）**：已落地分批首屏渲染（`chunkedRender.ts`，设备 120/批 → 导线 400/批，`scheduler.yield`）、`DocumentRenderSlice` 按片重建、`idleSchedule.ts` 延后高亮、`pendingLabelAvoid.ts`。实测 500 / 1000 / 2000 首屏中位 369.7 / 543.5 / 733.6 ms，最长 long task 70 / 72 / 无（≥50 ms）。**长任务目标达成**（long task 预算已在 V14-3 加入 `perf:gate`）；**中位 ≤600 ms @2000 未达**。
  - 2026-12-29 复评（均已回退）：① 批次放大到 200 设备 / 700 导线（2000 档 6 批）→ 中位 771.1 ms、4 个 50–65 ms 长任务，更差；② 去掉 `setRenderTick`（分片完成后直接调用高亮回调，不再触发 App 重渲染）→ 中位 758.4 ms，无改善。
  - 剖析结论（CDP CPU profile + 分片时间戳）：715 ms ≈ 首片前 190 ms（文件读取 / schema 校验 / 版本快照 / ERC ~40 ms / React 渲染）+ 10 个分片 276 ms + 让出 130 ms（浏览器样式/布局/绘制）+ done 后 124 ms（等 rAF 帧）。浏览器 program 类开销约 300 ms、JS 约 400 ms；仅靠调整批次或去掉一次重渲染无法达到 ≤600 ms，需削减 DOM/绘制成本或把 ERC 等派生计算延后，留待后续。

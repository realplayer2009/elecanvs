# 性能基准（Phase 2 / Task 2.4）

> 生成日期：2026-12-24 · 机器：MacBook Air M5 / 16 GB / macOS · Node v22.23.1
> 脚本：[`packages/editor/scripts/benchmark.mjs`](../packages/editor/scripts/benchmark.mjs) · 原始数据：[`docs/benchmark-phase2.json`](benchmark-phase2.json)

## 方法

- 以 `SAMPLE_CABINET_WIRING`（8 设备 + 18 导线 = 26 图元）为单元复制拼接，生成约 **520 / 1014 / 2002** 个图元（设备 + 导线）的合成图纸；每个副本的 `id`/`tag` 唯一，坐标错开，端口与导线端点一一对应。
- 依次测量 `validateDocument`、`summarizeDocument`、`runErc` 与 ELK `layered`（方向 `DOWN`、`ORTHOGONAL`、`FIXED_SIDE` 端口约束，与编辑器 `runElkAutoLayout` 相同参数）的耗时。
- 复现：`node packages/editor/scripts/benchmark.mjs --json docs/benchmark-phase2.json`

## 结果（Node 主线程，单次运行）

| 图元数 | 设备 | 导线 | validate | summarize | ERC | ELK 布局 | JSON 体积 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 520 | 160 | 360 | 28.53 ms\* | 0.85 ms | 12.47 ms | 207.58 ms | 199.3 KB |
| 1014 | 312 | 702 | 1.95 ms | 0.55 ms | 23.52 ms | 192.60 ms | 387.5 KB |
| 2002 | 616 | 1386 | 3.85 ms | 0.73 ms | 52.61 ms | 312.37 ms | 763.9 KB |

\* 首次调用包含 JSON Schema 编译的冷启动开销；预热后校验 1000–2000 图元约 2–4 ms。三档均 `valid=true`。

## 编辑器侧优化

- **ELK 移入 Web Worker**：`packages/editor/src/elkWorker.ts` 在独立 worker 中运行 `elkjs`；`elkLayout.ts` 通过 `new Worker(new URL('./elkWorker.ts', import.meta.url), { type: 'module' })` 请求-响应（带 id 关联），worker 不可用或崩溃时自动回退主线程。构建后 `elkWorker-*.js` 约 1.48 MB 独立分包，不再阻塞主线程输入/拖拽/平移。
- **实测**：无头 Chrome 打开柜内接线图样例点击「ELK 自动正交布局」，worker `elkWorker-*.js` 被创建，约 **449 ms** 完成并写回 IR，节点位置改变、控制台零错误。
- **按页渲染**：编辑器仅把 `effectiveDoc`（`filterDocumentBySheet(doc, activeSheetId, { includeCrossSheetBoundary: false })`）交给 X6 渲染；非活动页的图元不进入画布，跨页导线保留在 owner 页的导出结果中，页签切换只重建当前页。
- **批量/局部更新**：拖拽线段、折点、标签只更新目标 wire；对齐/微调仅移动选中节点；符号面板搜索、收藏/最近使用/自定义符号列表均用 `useMemo` 缓存。

### 文档切换卡顿：小地图 targetGraph 的同步路由（2026-12-27）

- **症状**：切到 `ld-b10-field` 样例（45 设备 / 137 导线）时主线程长任务约 7.2 s；6× CPU 降速下长达 80.9 s（CI 上表现为 30 s E2E 超时）。
- **定位**：X6 `MiniMap` 内部的 `targetGraph` 与主图共享同一个 model，但 `useElecanvsGraph.ts` 创建时传了 `graphOptions: { async: false }`。于是每次模型变更（删旧 cell、加新 cell、setProp），小地图都会把全部导线同步再路由一遍。埋点统计一次 LD-B10 加载触发 11k 次 manhattan 路由，其中约 4.6k 次来自小地图 targetGraph。
- **修复**：
  1. 小地图 `graphOptions: { async: true }`，不再同步 flush。
  2. 新增 `packages/editor/src/deferredRender.ts` 的 `withDeferredRender(graph, fn)`：临时把 `graph.options.async` 置 true，结束时恢复并 `flushJobsSync()` 一次；`renderDocumentToGraph` 的变更循环与 `applyHighlights` 都包在其中。
  3. X6 的 JobQueue 按 cell id 去重：异步延迟期间「删除旧 cell」的任务会被「同 id 新 cell」的渲染任务覆盖，旧视图残留 DOM（导入文档后出现重复导线）。现在在 `addCells` 前先 `flushJobsSync()` 清掉删除任务。
- **结果**（1440×900 无头 Chrome + vite preview）：`ld-b10-field` 切换 7223 ms → 557 ms；6× CPU 降速下长任务 80.9 s → 3.4 s；其他样例 12–55 ms；单次加载的 manhattan 路由调用 6132 → 753。回归：editor 单测 411 条、全量 E2E 133/133。

## 结论与边界

- 2000 图元合成图纸的 ERC 约 53 ms、ELK 布局约 0.31 s（Node）；由于布局在 worker 中运行，编辑器主线程保持响应。
- 本基准为 Node 侧算法耗时，未包含 X6 DOM 渲染与浏览器绘制；2000 图元整图 DOM 渲染另见[下一节](#x6-整图-dom-渲染基准无头-chrome)，实测存在明显主线程阻塞（X6 全量节点渲染属已知上限，按页渲染可规避跨页膨胀）。
- 合成图纸由重复样例构成，真实项目的网络拓扑更复杂，ELK 耗时可能更高；建议后续加入真实大型项目样本并记录 p95。

## X6 整图 DOM 渲染基准（无头 Chrome）

"> 生成日期：2026-12-29 · 机器：MacBook Air M5 / 16 GB / macOS 26.6.2（Darwin 25.6.0）
> 环境：系统 Google Chrome **159.0.8154.113**（无头）· Playwright **1.66.1** · Node **v22.23.1** · 视口 **1440 × 900**
> 脚本：[`packages/editor/scripts/benchmark-x6.mjs`](../packages/editor/scripts/benchmark-x6.mjs) · 原始数据：[`docs/benchmark-x6.json`](benchmark-x6.json)

### 方法

- 与 `benchmark.mjs` 使用同一 `SAMPLE_CABINET_WIRING`（8 设备 + 18 导线 = 26 图元）复制拼接，设备/导线 id、tag 唯一，坐标错开；目标档位 **500 / 1000 / 2000** 因整副本取整，实际为 **520 / 1014 / 2002** 图元，JSON 分别约 192.9 / 375.1 / 739.6 KB。每份合成文档均先通过 `validateDocumentSchema` 自检。
- 每次运行创建全新浏览器上下文和页面，等待默认 `cabinet` 样例加载；点击右侧「导入导出」，通过该面板的隐藏 `input[type=file]` 以内存 JSON 文件导入。
- 计时起点：`setInputFiles()` 即将派发文件输入；计时终点：文档标题更新、`.canvas-host` 内精确达到目标 `.x6-node[data-cell-id]` 与 `.x6-edge[data-cell-id]` 数量，并再等待两个 `requestAnimationFrame`。覆盖文件读取、JSON 解析、IR 校验、React 状态提交、ERC 与 X6 全量渲染。
- 每档独立重复 **3 次**，取中位数/最小值/最大值；`PerformanceObserver` 记录 50 ms 以上 longtask，`performance.memory` 记录 JS heap。
- DOM 节点数指 `.canvas-host` 内全部后代元素（包含 X6 SVG、端口、标签、MiniMap 等），不是 IR 图元数；X6 为每台设备生成设备本体、位号标签、名称标签共 **3 个节点**（v0.4.1 起锁徽标节点已移除），另为每根导线生成 **1 条边**。

```bash
node packages/editor/scripts/benchmark-x6.mjs --sizes 500,1000,2000 --runs 3
```

脚本默认自行在 `127.0.0.1:4188` 启动并清理 Vite preview；支持 `--base-url`、`--port`、`--timeout-ms`、`--headed`、`--build`、`--json`。

### 结果

| 目标图元 | 实际图元（设备 / 导线） | X6 节点 / 边 | 画布 DOM 节点 | 渲染中位数 | 最小 | 最大 | 最长 longtask 中位数 | 已用 JS heap 中位数 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 520（160 / 360） | 480 / 360 | 8,469 | **352.2 ms** | 345.1 ms | 361.7 ms | 148 ms | 43.62 MB |
| 1000 | 1014（312 / 702） | 936 / 702 | 16,506 | **513.0 ms** | 495.1 ms | 572.6 ms | 210 ms | 56.90 MB |
| 2000 | 2002（616 / 1386） | 1,848 / 1,386 | 17,565 | **770.0 ms** | 746.9 ms | 773.2 ms | 332 ms | 67.86 MB |

9/9 次运行全部成功，无超时、页面崩溃或控制台错误。500 / 1000 / 2000 档的长任务数量中位数分别为 **1 / 2 / 2**。

### 解读与边界

- **动态 LOD 把 2000 档从 37.4 s 降到 4.8 s**：v0.4.2 的 overview LOD（>120 设备、缩放 <45%）、v0.5.0 的首屏 LOD 预判（`estimateFitScale` + `fitPending`）与 overview 端口标签 no-op 布局（跳过 X6 每端口 `defaultsDeep`，profile 中约 7 s）共同作用。
- **2026-12-28 再压一轮：2000 档 4.8 s → 0.77 s，500 档 3.15 s → 0.35 s**（同一套 Chrome 159 无头基准、同一合成图纸，3 次中位）：
  1. **隐藏线号不再生成 X6 label**（`x6Adapter.ts` `wireToX6Edge` 只在 `labelVisible === true` 时下发 `labels`）：线号默认隐藏，但 X6 仍为每根导线的隐藏 label 建 DOM 组并 `getBBox()` 量文本；DOM 节点 24,495 → 17,565。
  2. **小地图重拟合合并**（`useElecanvsGraph.ts`）：X6 `MiniMap` 的 `onModelUpdated` 对每个 `model:updated` 都 `targetGraph.zoomToFit()`，一次批量导入触发数百次全量 bbox 遍历（≈1.0 s/500 档、≈1.7 s/2000 档）；改为一个 macrotask 只拟合一次。
  3. **批量加 cell 时挂起排序比较器**（`x6CellSync.ts`）：X6 `Collection` 每 add 一个 cell 就整表排序（2000 档 O(n² log n) ≈145 ms）；批量 `addCells` 期间 `comparator = null`，结束后 `sort({ silent: true })` 一次。
  4. **新节点不再做移动后刷新**（`x6CellSync.ts`）：只对更新前已存在的节点 `refreshEdgesAfterNodeMove`，新建边在创建视图时已路由。
  5. **高亮跳过写回 SVG 默认值**（`x6Highlights.ts` `setAttrIfChanged`）：`opacity: 1` / `filter: none` 与「属性缺省」等价，之前每次都写入，把干净 cell 标脏并触发重路由。
  6. **X6 `CellView.getOptions({ graph })` 快速路径**（新增 `x6ViewOptions.ts`）：X6 为每个 cell view 深拷贝默认值后 lodash `merge(ret, { graph })`，把 Graph 实例的全部自有属性送进 `getRawTag`/`isPlainObject` 检查（2000 档 profile 自耗 16.4%）；热路径改为浅拷贝默认值 + 按引用赋 `graph`，其它调用形态回退 X6 原实现。
- **1000 档仍走 full 细节**：312 设备未达 huge 阈值（>400），按 45% 规则在适配比例下渲染完整端口标签（16,506 个 DOM 节点），513 ms 与 2000 档 overview 的 770 ms 接近；属于按规模分级阈值的预期取舍。
- **首屏仍是同步长任务**：500 / 1000 / 2000 档最长 longtask 148 / 210 / 332 ms（原 2,969 / 4,934 / 4,143 ms），导入期间主线程仍不可响应；后续可继续压缩 overview 路径（端口分组、标签节点数）。
- **与 ELK/ERC 的关系**：2000 档 Node ERC 约 52.6 ms、ELK 布局约 312.4 ms，说明 IR 算法不是该路径的主要瓶颈；不能把 ELK worker 优化等同于整图渲染优化。
- 已知限制：无头系统 Chrome、单机单视图口、合成重复样例；不同 GPU/浏览器/真实项目拓扑会有差异。计时包含 React 状态更新与 ERC，并非纯 X6 内部函数耗时；`performance.memory` 是 Chromium 非标准近似值，仅用于同机趋势观察。

### 首屏长任务切片（v1.4 / V14-2，2026-12-28）

- **做法**：新增 `packages/editor/src/chunkedRender.ts`。图元数 ≥ 300 且大部分设备是新面孔的整图替换（导入 / 换页 / 模板）走 `renderDocumentToGraphChunked`：设备 120/批、导线 400/批，批间用 `scheduler.yield()`（回退 `setTimeout(0)`）让出主线程；可 `cancel()`。`renderDocumentToGraph` 新增 `DocumentRenderSlice` 参数，只重建本批 cell（`graph.clearCells()` + `resetRenderedCellCache()` 后按片追加签名/JSON 缓存），不再每个分片重做整份文档。`useFitViewRequest` 在分批渲染期间跳过 fit，完成后 `requestFitView(0)`；高亮着色 effect 经 `idleSchedule.ts` 的 `afterNextPaint` 推迟到 idle（`requestIdleCallback` 300 ms 超时，回退 rAF + `setTimeout`）；`pendingLabelAvoid.ts` 承接分批路径的 ELK 标签避让提交。
- **结果**（同一 Chrome 159 无头基准，3 次中位，`docs/benchmark-x6.json` 已刷新）：

| 目标图元 | 首屏中位 | 最长 longtask | longtask 数中位 | 画布 DOM 节点 | JS heap 中位 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 369.7 ms | 70 ms | 2 | 8,469 | 38.05 MB |
| 1000 | 543.5 ms | 72 ms | 2 | 16,506 | 70.19 MB |
| 2000 | 733.6 ms | 无 ≥ 50 ms 长任务 | 0 | 17,565 | 68.62 MB |

- **取舍**：最长 long task 从 148 / 210 / 332 ms 降到 ≤ 72 ms（2000 档已无 ≥ 50 ms 长任务），导入期间主线程可响应；中位 500/1000 档略升（352→370、513→544 ms），2000 档 770→734 ms。**首屏中位 ≤ 600 ms @2000 的目标尚未达到**（734 ms）。
- 已知限制：同前；chunk 边界按设备/导线计数固定，未按 8–12 ms 时间预算自适应。

## 增量编辑墙钟基准（无头 Chrome，真实编辑器 UI）

> 生成日期：2026-12-28 · 机器：MacBook Air M5 / 16 GB / macOS 26.6.2（Darwin 25.6.0）
> 环境：系统 Google Chrome **159.0.8154.113**（无头）· Playwright **1.66.1** · Node **v22.23.1** · 视口 **1440 × 900**
> 脚本：[`packages/editor/scripts/benchmark-edit.mjs`](../packages/editor/scripts/benchmark-edit.mjs) · 原始数据：[`docs/benchmark-edit.json`](benchmark-edit.json)

### 方法

- 与 `benchmark-x6.mjs` 同一 `SAMPLE_CABINET_WIRING`（8 设备 + 18 导线 = 26 图元）复制拼接成 500 / 1000 / 2000 目标档，实际 **520 / 1014 / 2002** 图元（设备 160 / 312 / 616，JSON 193 / 375.5 / 740.4 KB）；每个副本按不重叠网格排布，设备 `id`/`tag` 唯一，每份文档先通过 `validateDocumentSchema`。
- 每档独立重复 **5 次**，每次全新浏览器上下文：点击「导入导出」→ 通过隐藏 `input[type=file]` 导入内存 JSON → 等待 `.canvas-host` 的 `.x6-node[data-cell-id]` = 设备数 × 3 且 `.x6-edge` = 导线数。
- 每步以 `performance.now()` 计时，以 DOM 状态为完成信号：点击首个设备 `r0_km1` 后 `ArrowRight` 微调（等节点 `transform` 变化）→ 属性面板「等比例放大」到 120%（等 `[data-testid=device-scale-input]` 的值变为 120）→ 工具栏撤销回 100% → 重做回 120% → AI 补丁面板填入 `update_device`（`tag: KM1X`）→ 预览 Diff（等 `.pill.diff` 可见）→ 放弃（等 pill 隐藏）→ 再次预览 → 确认应用（等 pill 隐藏且画布出现 `KM1X`）→ 页签切到空页 S2（等空页提示）→ 切回 S1（等节点数与导线数同时恢复，分批渲染全部完成）。
- 复现：`node packages/editor/scripts/benchmark-edit.mjs --sizes 500,1000,2000 --runs 5`。脚本默认自起 Vite preview（`127.0.0.1:4189`）；支持 `--base-url`、`--port`、`--sizes`、`--runs`、`--timeout-ms`、`--headed`、`--build`、`--json`。

### 结果（中位数 ms）

| 目标图元 | 实际图元（设备 / 导线） | 微调设备 | 属性编辑 | undo | redo | preview | 取消 preview | 应用 preview | 切到空页 | 切回 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 520（160 / 360） | 33.1 | 69.5 | 57.2 | 49.2 | 82.6 | 75.7 | 60.2 | 60.6 | 221.0 |
| 1000 | 1014（312 / 702） | 48.3 | 95.8 | 79.6 | 83.0 | 114.3 | 104.3 | 97.3 | 71.3 | 260.0 |
| 2000 | 2002（616 / 1386） | 87.8 | 152.9 | 114.6 | 129.9 | 197.4 | 163.3 | 146.5 | 110.9 | 547.8 |

### 结果（p95 ms）

| 目标图元 | 实际图元（设备 / 导线） | 微调设备 | 属性编辑 | undo | redo | preview | 取消 preview | 应用 preview | 切到空页 | 切回 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 520（160 / 360） | 42.3 | 80.0 | 59.3 | 52.8 | 86.3 | 77.9 | 61.5 | 63.4 | 229.6 |
| 1000 | 1014（312 / 702） | 56.4 | 102.2 | 84.9 | 87.3 | 117.0 | 120.3 | 100.2 | 71.9 | 356.1 |
| 2000 | 2002（616 / 1386） | 91.4 | 167.2 | 124.6 | 138.5 | 203.7 | 166.8 | 149.4 | 112.7 | 568.7 |

- 15/15 次运行成功，无失败、无超时、无页面错误；每档结束后画布节点数均恢复为 设备数 × 3。
- **V14-5（大图 LOD 与编辑延迟复核，2026-12-29）**：属性编辑中位 **252 → 152.9 ms（2000 档）/ 140 → 95.8 ms（1000 档）**——`x6Highlights.ts` 不再给 overview LOD 端口逐个 `setPortProp` 写 circle；四个在每次文档变化时用相同值调用 setState 的 effect（`useDocumentDerivedState.ts` 的 lastRenderLod / selectedStripTag、`App.tsx` 的 highlightedTerminalUnit、`useFitViewRequest.ts` 的 fitPending）改为先比较再写，选择同步跳过相同数组，undo / redo 不再产生第二次 bail-out 渲染。1000 档 LOD 阈值复评：把 `HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD` 降到 300 可让 1000 档首屏 543.5 → 426.8 ms、72 ms 长任务消失，但 312 设备图在 100% 缩放前都显示 overview 圆点，未采用。**2000 档 preview / undo / redo 仍未达到 ≤ 100 ms**（剩余主要是 React 渲染 ≈ 35 ms + 同步 effect ≈ 61 ms，其中 ERC ≈ 9 ms）。
- **解读**：微调 / undo / redo 随文档规模近似线性增长（500 → 1000 → 2000：微调 35 → 52 → 85 ms，undo 59 → 74 → 116 ms）；相比 2026-12-26 基线（微调 90 → 218 → 625 ms、属性编辑 129 → 248 → 632 ms）大幅下降（`bf7069f` 消除增量编辑中的重复连通图重建与无变化 X6 写入）。
- **切页已收口（v1.4 切页 / 长任务切片）**：整页替换走分批渲染（`chunkedRender.ts`：设备 120/批、导线 400/批，`scheduler.yield` 让出主线程），切到空页降到 **60 / 71 / 94 ms**，切回完整页降到 **208 / 277 / 485 ms**（原 195 / 576 / 1979 ms 与 643 / 1161 / 3194 ms），且切页期间不再出现 ≥ 50 ms 长任务；预算目标 500 档 ≤ 250 / 120 ms、1000 档 ≤ 450 / 200 ms、2000 档 ≤ 1000 / 500 ms 全部达成。
- **应用 preview 最轻**：62 / 100 / 140 ms；preview 预览与取消包含 Diff 面板渲染，约 77–197 ms。
- 已知限制：无头系统 Chrome、单机单视口、合成重复样例；计时包含 React 状态提交、X6 增量更新与 DOM 绘制，不是 X6 内部函数耗时。p95 仅 5 次样本，仅供趋势参考。

## 性能回归门禁（`perf:gate`）

```bash
pnpm run perf:gate
node scripts/performance-gate.mjs --core-json /tmp/core.json --x6 /tmp/benchmark-x6.json --edit /tmp/benchmark-edit.json --out docs/performance-gate-report.md
```

- 每次执行会用 `packages/editor/scripts/benchmark.mjs` 新跑 500/1000/2000 档 Node 核心基准；X6 首屏数据来自 `docs/benchmark-x6.json`，增量编辑墙钟来自 `docs/benchmark-edit.json`（超过 45 天都会提醒重新采集）。
- 预算：validate ≤150ms、summarize ≤100ms、ERC ≤250ms、ELK ≤1200ms；X6 首屏中位 500/1000/2000 ≤ 1.0s / 1.6s / 2.5s（约为当前中位的 3×），最长 long task 中位 ≤ 80 / 80 / 100ms（v1.4 新增）；增量编辑 9 项中位墙钟按 500/1000/2000 档分别 ≤ 80/120/180ms（微调）、150/300/520ms（属性编辑）、130/160/240ms（undo）、150/180/250ms（redo）、190/260/410ms（preview）、170/240/400ms（取消 preview）、140/210/290ms（应用 preview）、130/150/200ms（切到空页）、430/580/1000ms（切回），均约为 2026-12-28 实测中位数的 2 倍（v1.4 收紧，旧值为 2026-12-26 中位数的 2 倍）。阈值有意宽松，只用于发现明显退化，不作跨机器性能排名。
- 任一项超预算、X6 或增量编辑报告 `success=false`、存在失败运行或缺少目标档，命令以退出码 1 失败，并在 `docs/performance-gate-report.md` 的「回归项」列出具体指标。
- CI 的 `verify` job 已包含该步骤。
- 当前覆盖：核心算法、X6 首屏导入渲染、增量编辑（微调 / 属性编辑 / undo / redo / preview / 取消 / 应用 / 切页）的浏览器墙钟中位数。`packages/editor/e2e/interaction-performance.spec.ts` 仍保留宽松的 E2E 墙钟断言。

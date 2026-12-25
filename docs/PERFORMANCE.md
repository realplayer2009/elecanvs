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

## 结论与边界

- 2000 图元合成图纸的 ERC 约 53 ms、ELK 布局约 0.31 s（Node）；由于布局在 worker 中运行，编辑器主线程保持响应。
- 本基准为 Node 侧算法耗时，未包含 X6 DOM 渲染与浏览器绘制；2000 图元整图 DOM 渲染另见[下一节](#x6-整图-dom-渲染基准无头-chrome)，实测存在明显主线程阻塞（X6 全量节点渲染属已知上限，按页渲染可规避跨页膨胀）。
- 合成图纸由重复样例构成，真实项目的网络拓扑更复杂，ELK 耗时可能更高；建议后续加入真实大型项目样本并记录 p95。

## X6 整图 DOM 渲染基准（无头 Chrome）

"> 生成日期：2026-12-25 · 机器：MacBook Air M5 / 16 GB / macOS 26.6.2（Darwin 25.6.0）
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
| 500 | 520（160 / 360） | 480 / 360 | 10,269 | **3,154.3 ms** | 3,141.3 ms | 3,169.5 ms | 2,969 ms | 57.96 MB |
| 1000 | 1014（312 / 702） | 936 / 702 | 20,016 | **5,253.3 ms** | 5,225.0 ms | 5,261.4 ms | 4,934 ms | 55.11 MB |
| 2000 | 2002（616 / 1386） | 1,848 / 1,386 | 24,495 | **4,797.2 ms** | 4,794.3 ms | 4,814.8 ms | 4,143 ms | 62.31 MB |

9/9 次运行全部成功，无超时、页面崩溃或控制台错误。500 / 1000 / 2000 档的长任务数量中位数分别为 **1 / 2 / 2**。

### 解读与边界

- **动态 LOD 把 2000 档从 37.4 s 降到 4.8 s**：v0.4.2 的 overview LOD（>120 设备、缩放 <45%）、v0.5.0 的首屏 LOD 预判（`estimateFitScale` + `fitPending`）与 overview 端口标签 no-op 布局（跳过 X6 每端口 `defaultsDeep`，profile 中约 7 s）共同作用。
- **1000 档仍走 full 细节**：312 设备未达 huge 阈值（>400），按 45% 规则在适配比例下渲染完整端口标签，5.25 s 高于 2000 档的 overview 4.8 s；属于按规模分级阈值的预期取舍。
- **首屏仍是同步长任务**：500 / 1000 / 2000 档最长 longtask 约 3.0 / 4.9 / 4.1 s，导入期间主线程仍不可响应；后续可继续压缩 overview 路径（端口分组、标签节点数）。
- **与 ELK/ERC 的关系**：2000 档 Node ERC 约 52.6 ms、ELK 布局约 312.4 ms，说明 IR 算法不是该路径的主要瓶颈；不能把 ELK worker 优化等同于整图渲染优化。
- 已知限制：无头系统 Chrome、单机单视图口、合成重复样例；不同 GPU/浏览器/真实项目拓扑会有差异。计时包含 React 状态更新与 ERC，并非纯 X6 内部函数耗时；`performance.memory` 是 Chromium 非标准近似值，仅用于同机趋势观察。

## 性能回归门禁（`perf:gate`）

```bash
pnpm run perf:gate
node scripts/performance-gate.mjs --core-json /tmp/core.json --x6 /tmp/benchmark-x6.json --out docs/performance-gate-report.md
```

- 每次执行会用 `packages/editor/scripts/benchmark.mjs` 新跑 500/1000/2000 档 Node 核心基准；X6 首屏数据来自 `docs/benchmark-x6.json`（超过 45 天会提醒重新采集）。
- 预算：validate ≤150ms、summarize ≤100ms、ERC ≤250ms、ELK ≤1200ms；X6 首屏中位 500/1000/2000 ≤ 6s / 11s / 10s（约 2× 当前中位）。阈值有意宽松，只用于发现明显退化，不作跨机器性能排名。
- 任一项超预算、X6 报告 `success=false` 或存在失败运行，命令以退出码 1 失败，并在 `docs/performance-gate-report.md` 的「回归项」列出具体指标。
- CI 的 `verify` job 已包含该步骤。
- 当前覆盖：核心算法与首屏导入渲染、ELK 布局。**尚未覆盖**：普通编辑、preview、undo、切页的浏览器交互耗时；这些指标需要专用性能 runner，避免与 E2E 并行争用内存。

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
- **按页渲染**：编辑器仅把 `effectiveDoc`（`filterDocumentBySheet(doc, activeSheetId)`）交给 X6 渲染；非活动页的图元不进入画布，页签切换只重建当前页。
- **批量/局部更新**：拖拽线段、折点、标签只更新目标 wire；对齐/微调仅移动选中节点；符号面板搜索、收藏/最近使用/自定义符号列表均用 `useMemo` 缓存。

## 结论与边界

- 2000 图元合成图纸的 ERC 约 53 ms、ELK 布局约 0.31 s（Node）；由于布局在 worker 中运行，编辑器主线程保持响应。
- 本基准为 Node 侧算法耗时，未包含 X6 DOM 渲染与浏览器绘制；2000 图元整图 DOM 渲染仍未单独基准化（X6 全量节点渲染属已知上限，按页渲染可规避跨页膨胀）。
- 合成图纸由重复样例构成，真实项目的网络拓扑更复杂，ELK 耗时可能更高；建议后续加入真实大型项目样本并记录 p95。

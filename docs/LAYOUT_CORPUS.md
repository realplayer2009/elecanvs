# 线路图语料与布局质量基线

配套 `examples/circuit-corpus/` 的 17 份公开线路图（器件 5–24、导线 5–33），用于观察 ELK 自动布局后的可读性。
数据来自 2026-12-26 的实测（含三处修复：`connection` attr 保留、manhattan `padding` 12→4、ELK wrapping + aspectRatio 1.6）：编辑器 preview（`127.0.0.1:4173`，Chrome 1600×1000）逐份导入 → 顶栏「更多操作」→「ELK 自动正交布局」→ 等状态栏显示「自动正交布局完成」后读取画布 DOM 几何，原始结果见 `docs/layout-corpus-report.json`。

## 指标定义

| 指标          | 说明                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| 重叠对        | 两个器件本体包围盒（用 `getScreenCTM()` 把 IR 的 `width/height` 映射到屏幕，不含端口/标签外框）相交的对数 |
| 穿器件        | 导线可见 path 的采样点落入**非端点**器件本体包围盒内的次数（一次导线穿过多个器件会计多次）                |
| 端点穿入      | 导线可见 path 的采样点落入**端点**器件本体包围盒内的次数（端口在对侧却从器件内部绕入，说明走了路由回退）  |
| 交叉          | 两条导线的可见线段相交的次数（不含相邻段与端点相接）                                                      |
| spanX × spanY | 全部器件包围盒的横向/纵向跨度（屏幕 px，100% 缩放）                                                       |
| 紧凑度        | Σ 器件本体面积 ÷ 器件包围盒面积                                                                           |

## ELK 布局后结果

| 语料                    | 器件 | 导线 | 重叠对 | 穿器件 | 交叉 | spanX×spanY | 紧凑度 |
| ----------------------- | ---: | ---: | -----: | -----: | ---: | ----------: | -----: |
| ats-changeover          |    8 |    7 |      0 |      0 |    1 |     404×532 |  26.7% |
| bridge-rectifier        |    7 |    8 |      0 |      0 |   13 |     452×468 |  13.7% |
| delayed-sequence-start  |   22 |   31 |      0 |      0 |   31 |    1001×584 |  14.7% |
| distribution-board-bus  |   15 |   18 |      0 |      0 |   34 |    1004×607 |  12.3% |
| dol-starter             |   18 |   20 |      0 |      0 |    0 |    1001×568 |  15.6% |
| estop-safety-relay      |    9 |   17 |      0 |      0 |   57 |     537×679 |  14.6% |
| forward-reverse-starter |   24 |   33 |      0 |      0 |   14 |     994×503 |    13% |
| lighting-branch         |    6 |    6 |      0 |      0 |    3 |     432×272 |  20.1% |
| npn-common-emitter      |   11 |   12 |      0 |      0 |    3 |     828×360 |  14.1% |
| plc-io-wiring           |    9 |   15 |      0 |      0 |   40 |     890×512 |  16.7% |
| relay-self-hold         |    7 |    8 |      0 |      0 |    2 |     493×422 |  15.4% |
| robot-control-cabinet   |    9 |   17 |      0 |      0 |    6 |    1006×445 |    16% |
| temperature-control     |    8 |   12 |      0 |      0 |   28 |     600×530 |  25.3% |
| traffic-light           |    8 |   11 |      0 |      0 |   20 |     740×485 |  11.8% |
| transformer-feeder      |   12 |   13 |      0 |      0 |   11 |     926×564 |  17.3% |
| two-way-stair-light     |    5 |    5 |      0 |      0 |    1 |     290×432 |  17.3% |
| vfd-wiring              |   12 |   13 |      0 |      0 |    8 |     689×682 |  15.5% |

**结论**：ELK 布局把 17 份语料的器件重叠全部消除（0 对），**穿器件 0 次、端点穿入 0 次**；交叉合计 272（0–57），宽高比 spanX/spanY 从 0.13–4.93 收敛到 0.67–2.30；控制台仍有 `Unable to execute manhattan algorithm, use orth instead` 警告 376 条（见 `manhattanFallbacks` 字段），最终画布没有穿器件。

## 已修复 1：布局后导线路径不刷新

- **现象**：ELK 布局后 `traffic-light` 的 w7/w8/w9/w11 在 DOM 里仍是布局前的旧 path（w7 横穿 hl3），而 `view.routePoints` / `view.getConnectionPathData()` 已是新的绕行路线。
- **根因**：X6 `edge` 形状的默认 attrs 里有 `lines: { connection: true }`（`groupSelector: 'lines'` 同时作用于 `wrap` 与 `line` 两个 path）和 `wrap: { strokeWidth: 10 }` 点击热区。文档同步对变更 cell 用 `setProp('attrs', ...)` **整体替换** attrs（`x6Adapter.ts`），把 `lines`/`wrap` 默认组丢掉；缺 `connection` 后 `EdgeView.update()` 仍会重算 `routePoints`，但 attr 系统不再写 `d`，画布停在旧路径上。
- **修复**：`wireToX6Edge` 生成的 attrs 显式带上 `lines: { connection: true, strokeLinejoin: 'round' }` 与 `wrap: { strokeWidth: 10 }`（`packages/editor/src/x6Adapter.ts`），并在 `x6Adapter.test.ts` 断言。
- **效果**：17 份语料「穿器件」从 5 份共 413 个采样点降为 **0**，同时恢复 10px 的导线点击热区。
- **复测**：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（需 `pnpm --filter @elecanvs/editor preview --port 4173` 在跑）。

## 已修复 2：w8 / w9 的 manhattan 回退（padding 12 → 4）

- 在页面里包装 `EdgeView.updateConnection` 并统计 `console.warn` 增量后确认：布局完成后只有 w8、w9 两条边的 `findRoutePoints` 会触发 manhattan 失败并回退 orth（对 u1 微调一次产生 26 条警告：w8 ×24、w9 ×2；settled 后强制 `view.update()` 所有边仅新增 2 条：w8、w9）。
- 用 vitest 直接跑 X6 的 `manhattan` 路由（`server.deps.inline: ['@antv/x6']`）并喂入真实几何后复现 w8 失败：
  - `sourceBBox` / `targetBBox` 是**端口 magnet 元素**的 8×8 包围盒（不是器件包围盒），锚点为端口中心：source (133,179)、target (368,121)。
  - grid x=9.7917、y=9.6667；`from`=(117,163,32,32)、`to`=(352,105,32,32)（padding 12 膨胀后）。
  - START 候选点：top [133,159.7] ✗、right [152.6,179] ✗、bottom [133,198.3] ✓、left [113.4,179] ✗。
  - END 候选点**全部不可达**：top [368,101.7] 被上方 hl1 的膨胀障碍盒（100+12=112）盖住；right [387.6,121]、bottom [368,140.3]、left [348.4,121] 都落在 hl3 自身的膨胀盒（336..400,109..181）里 → `endPoints` 为空 → manhattan 直接失败 → 回退 orth，w8 从下往上穿过 hl3 本体（14 次端点穿入）。
- 试过但未采用：`maxLoopCount` 40000 / `step` 5 无效；`excludeTerminals: ['source','target']` 能让 w8 成功，但 17 份语料 `hits` 28、`endpointHits` 1175（大量导线穿过自身器件）。
- **采用**：manhattan `padding` 12 → 4。padding 4 时 w8 成功：`[133,189],[339,189],[339,111],[368,111]`（绕到 hl3 上方从顶部进入）。

| padding | 穿器件 hits | 端点穿入 | 交叉 | manhattanFallbacks |
| ------: | ----------: | -------: | ---: | -----------------: |
|   12 原 |           0 |       14 |  403 |                577 |
|      10 |           0 |       14 |  397 |                408 |
|       8 |           0 |       14 |  395 |                384 |
|       6 |           0 |       14 |  361 |                456 |
|    4 用 |           0 |        0 |  319 |                432 |

- 代价：`bridge-rectifier` 8→13、`estop-safety-relay` 110→113、`lighting-branch` 0→3、`traffic-light` 16→20 的交叉数略增；改善：`plc-io-wiring` 95→58、`forward-reverse-starter` 30→14、`vfd-wiring` 15→7、`transformer-feeder` 12→5、`dol-starter` 13→5、`robot-control-cabinet` 13→6、`distribution-board-bus` 42→34。
- 仍有 432 条 manhattan 回退警告（`forward-reverse-starter` 68、`plc-io-wiring` 64、`temperature-control` 62、`estop-safety-relay` 56、`distribution-board-bus` 46…），最终画布未穿器件（hits 0 / endpointHits 0），待继续。

## 已修复 3：长条布局（ELK wrapping + aspectRatio）

- `elk.aspectRatio` 单独设置对 `layered` 无效（跨度完全不变）。
- 加上 `elk.layered.wrapping.strategy: 'MULTI_EDGE'` 后 layered 会按宽高比把长链折成多列/多行，跨度明显更均衡。
- aspectRatio 扫描（wrapping MULTI_EDGE，其余不变）：1.2 → 交叉 287 / 警告 376；**1.6 → 272 / 376（采用）**；2.0 → 338 / 404。
- 效果：`ats-changeover` 197×767 → 404×532、`lighting-branch` 184×760 → 432×272、`plc-io-wiring` 983×258 → 890×512、`robot-control-cabinet` 1006×204 → 1006×445、`two-way-stair-light` 96×756 → 290×432、`dol-starter` 482×767 → 1001×568。
- 代价：`delayed-sequence-start` 25→31、`temperature-control` 11→28、`transformer-feeder` 5→11、`relay-self-hold` 0→2、`vfd-wiring` 7→8 的交叉数上升；改善：`estop-safety-relay` 113→57、`plc-io-wiring` 58→40、`dol-starter` 5→0。总交叉 319→272、警告 432→376。

## 发现的问题（修复后）

1. **交叉仍集中在少数语料**：`estop-safety-relay` 57、`plc-io-wiring` 40、`distribution-board-bus` 34、`delayed-sequence-start` 31、`temperature-control` 28、`traffic-light` 20、`forward-reverse-starter` 14、`bridge-rectifier` 13、`transformer-feeder` 11、`vfd-wiring` 8、`robot-control-cabinet` 6；其余 ≤3（`dol-starter` 0）。
2. **宽高比**：收敛到 0.67–2.30 后仍有两端：`two-way-stair-light` 0.67（290×432）、`ats-changeover` 0.76；`npn-common-emitter` 2.30（828×360）、`robot-control-cabinet` 2.26（1006×445）。
3. **manhattan 回退警告**：376 条（`temperature-control` 62、`forward-reverse-starter` 52、`distribution-board-bus` 46、`dol-starter` 40、`delayed-sequence-start` 36、`robot-control-cabinet` 36、`ats-changeover` 20、`estop-safety-relay` 20、`bridge-rectifier` 16、`npn-common-emitter` 16、`transformer-feeder` 16、`plc-io-wiring` 8、`vfd-wiring` 8），最终路径未穿器件，但需确认是否仍有边走了 orth 回退。
4. **手工视觉观察**：`bridge-rectifier` 的 D1–D4 顺序与常见画法不一致；`traffic-light` 三灯与 PLC 挤在一起；`dol-starter` 层次大体合理（电源→断路器→接触器→热继电器→电机）但多处标签被导线穿过。

## 根因线索（X6 侧）

- 布局算法只负责**节点位置**：`packages/editor/src/elkLayout.ts` 把器件/端口喂给 ELK（`nodeNode: 76`、`betweenLayers: 100`、`edgeNodeBetweenLayers: 44`、`portConstraints: FIXED_SIDE`），只取回节点坐标（对齐到 10 px 网格），**丢弃 ELK 计算出的正交边路由**，再由 X6 的 `manhattan` 路由器重新寻路（`x6Adapter.ts`：`padding: 4, step: 10, maxDirectionChange: 90, maxLoopCount: 4000`）。布局选项现为 `elk.layered.wrapping.strategy: MULTI_EDGE` + `elk.aspectRatio: 1.6`。
- `getManhattanExcludeNodes` 把标签节点放进 `excludeNodes`（允许线穿过标签），走线时标签不是障碍；X6 `manhattan` 的 `excludeTerminals` 默认为空 —— 端点器件本身也是障碍，起点/终点依赖从端口包围盒外扩的点绕开。
- 端口障碍依赖「端口 8×8 包围盒外扩 padding」得到候选点；相邻器件距离小时（如 hl1 下沿 100 与 hl3 上沿 121，padding 12 后 112 与 109 重叠）会把对侧候选点全部挡掉。

## 后续建议

1. 交叉优化：把 ELK 的边路由（`sections`）转成 X6 `vertices` 使用（`manualRoute`），不再二次寻路；或至少把端口顺序 / 固定端口位置约束喂给 ELK。
2. 定位并消除剩余 376 条 manhattan 回退警告（逐边看 routePoints 来源）。
3. 标签避让策略统一（当前 `excludeNodes` 允许穿过）。
4. 把 `audit-layout-corpus.mjs` 的 totals（overlaps / hits / endpointHits 均为 0）接入 CI 作为回归门禁。

## 已尝试未采用（2026-12-26）

基线为 `f9757be`：交叉 272、manhattanFallbacks 376、穿器件 0、端点穿入 0。以下实验都在此基线上单变量改动、全量重跑 17 份语料后回退：

| 尝试                                                         | 交叉 | 穿器件 | 端点穿入 | manhattanFallbacks | 结论   |
| ------------------------------------------------------------ | ---: | -----: | -------: | -----------------: | ------ |
| 每节点 `elk.portConstraints: FIXED_SIDE`                     |  326 |      0 |        0 |                392 | 未采用 |
| ELK `sections[].bendPoints` → X6 `vertices`（`manualRoute`） |  512 |    100 |      419 |                392 | 未采用 |
| `elk.layered.considerModelOrder.strategy: NODES_AND_EDGES`   |  371 |     30 |       84 |                307 | 未采用 |
| `elk.layered.nodePlacement.strategy: NETWORK_SIMPLEX`        |  289 |     21 |       41 |                375 | 未采用 |
| `elk.layered.nodePlacement.strategy: LINEAR_SEGMENTS`        |  306 |      0 |        0 |                368 | 未采用 |

- **端口侧约束**：只在根 graph 设 `elk.portConstraints: FIXED_SIDE` 时 ELK 0.12.2 并不遵守 `elk.port.side`（如 `u1.VCC` 被放到右侧）；把 `elk.portConstraints` 写到每个 child 的 `layoutOptions` 后端口才回到文档指定侧（`u1.VCC` x=-8）。但 ELK 对 `delayed-sequence-start`、`dol-starter`、`two-way-stair-light` 抛内部异常（`Cannot read properties of undefined`），需要 catch 后回退旧配置；全量交叉反而 272→326。
- **ELK 边路由直用**：`elk.layout()` 的 `edges[].sections[0]` 含 `startPoint/endPoint/bendPoints`（w1: (340,352)→(384,352),(384,249)→(448,249)）。把 bendPoints 按 10px 网格对齐写成 `vertices` 并设 `manualRoute: true` 后，X6 仍用 orth 路由器接锚点，端口锚点与 ELK 端口坐标有 1–5px 偏差，交叉 512、穿器件 100，明显变差。
- **模型顺序 / 节点摆放策略**：均未优于基线（见上表），其中 NETWORK_SIMPLEX 与 NODES_AND_EDGES 还引入了穿器件。

## 复现

- 语料：`node packages/editor/scripts/build-circuit-corpus.mjs`（确定性输出）。
- 审计：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（先 `pnpm --filter @elecanvs/editor preview --port 4173`）。
- 校验：`pnpm --filter @elecanvs/editor exec vitest run src/circuitCorpus.test.ts`（69 项）。

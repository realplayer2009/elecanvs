# 线路图语料与布局质量基线

配套 `examples/circuit-corpus/` 的 17 份公开线路图（器件 5–24、导线 5–33），用于观察 ELK 自动布局后的可读性。
数据来自 2026-12-26 的实测：编辑器 preview（`127.0.0.1:4173`，Chrome 1600×1000）逐份导入 → 顶栏「更多操作」→「ELK 自动正交布局」→ 等状态栏显示「自动正交布局完成」后读取画布 DOM 几何。

## 指标定义

| 指标          | 说明                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| 重叠对        | 两个器件本体包围盒（用 `getScreenCTM()` 把 IR 的 `width/height` 映射到屏幕，不含端口/标签外框）相交的对数 |
| 穿器件        | 导线可见 path 的采样点落入**非端点**器件本体包围盒内的次数（一次导线穿过多个器件会计多次）                |
| 交叉          | 两条导线的可见线段相交的次数（不含相邻段与端点相接）                                                      |
| spanX × spanY | 全部器件包围盒的横向/纵向跨度（屏幕 px，100% 缩放）                                                       |
| 紧凑度        | Σ 器件本体面积 ÷ 器件包围盒面积                                                                           |

## ELK 布局后结果

| 语料                    | 器件 | 导线 | 重叠对 | 穿器件 | 交叉 | spanX×spanY | 紧凑度 |
| ----------------------- | ---: | ---: | -----: | -----: | ---: | ----------: | -----: |
| ats-changeover          |    8 |    7 |      0 |      0 |    1 |     197×767 |  20.6% |
| bridge-rectifier        |    7 |    8 |      0 |      0 |    8 |     452×468 |  13.7% |
| delayed-sequence-start  |   22 |   31 |      0 |    148 |   30 |     451×767 |  14.5% |
| distribution-board-bus  |   15 |   18 |      0 |      0 |   25 |    1004×607 |  12.3% |
| dol-starter             |   18 |   20 |      0 |      0 |    8 |     482×767 |  13.6% |
| estop-safety-relay      |    9 |   17 |      0 |      0 |   52 |     342×729 |    16% |
| forward-reverse-starter |   24 |   33 |      0 |      0 |   18 |     635×767 |    11% |
| lighting-branch         |    6 |    6 |      0 |      0 |    0 |     184×760 |  16.9% |
| npn-common-emitter      |   11 |   12 |      0 |      0 |    5 |     828×360 |  14.1% |
| plc-io-wiring           |    9 |   15 |      0 |    120 |   27 |     983×258 |  19.5% |
| relay-self-hold         |    7 |    8 |      0 |      0 |    0 |     253×767 |  16.1% |
| robot-control-cabinet   |    9 |   17 |      0 |     64 |   16 |    1006×204 |  25.4% |
| temperature-control     |    8 |   12 |      0 |     42 |   10 |     295×749 |  17.8% |
| traffic-light           |    8 |   11 |      0 |     39 |   13 |     740×485 |  11.8% |
| transformer-feeder      |   12 |   13 |      0 |      0 |    5 |     374×767 |  15.8% |
| two-way-stair-light     |    5 |    5 |      0 |      0 |    1 |      96×756 |  29.9% |
| vfd-wiring              |   12 |   13 |      0 |      0 |    8 |     533×767 |  14.4% |

**结论**：ELK 布局把 17 份语料的器件重叠全部消除（0 对）；但导线质量参差 —— 5 份仍有导线穿过器件本体，交叉数从 0 到 52 不等。

## 发现的问题

1. **导线穿过器件本体**（穿器件计数 > 0 的 5 份）：
   - `delayed-sequence-start`：w15（km2.2T1→m2.U）穿过 sb2；共 148 次采样点命中。
   - `plc-io-wiring`：w5（ps1.V-→u1.GND_L）穿过 pe。
   - `robot-control-cabinet`：w5（ps1.V+→sd1.DC+）穿过 enc1。
   - `temperature-control`：w1（l.1→ps1.L）穿过 ssr1。
   - `traffic-light`：w7（u1.IO2→hl2.X1）穿过 hl3。
2. **交叉密集**：estop-safety-relay 52 次、delayed-sequence-start 30 次、plc-io-wiring 27 次、distribution-board-bus 25 次、forward-reverse-starter 18 次、robot-control-cabinet 16 次、traffic-light 13 次。
3. **长条布局**：多份语料 spanY 到 767（预览视口高度），ats-changeover 197×767（单列）、two-way-stair-light 96×756、lighting-branch 184×760，竖向拉得很长。
4. **手工视觉观察**：`bridge-rectifier` 的 D1–D4 顺序与常见画法不一致（菱形桥堆被排成一条线）；`traffic-light` 三灯与 PLC 挤在一起；`dol-starter` 层次大体合理（电源→断路器→接触器→热继电器→电机）但多处标签被导线穿过；`ats-changeover` 单列排布、`delayed-sequence-start` 器件与标签拥挤。

## 根因线索（X6 侧）

- 布局算法只负责**节点位置**：`packages/editor/src/elkLayout.ts` 把器件/端口喂给 ELK（`nodeNode: 76`、`betweenLayers: 100`、`edgeNodeBetweenLayers: 44`、`portConstraints: FIXED_SIDE`），只取回节点坐标（对齐到 10 px 网格），**丢弃 ELK 计算出的正交边路由**，再由 X6 的 `manhattan` 路由器重新寻路（`x6Adapter.ts`：`padding: 12, step: 10, maxDirectionChange: 90, maxLoopCount: 4000`）。
- 实测导入后控制台出现大量 `Unable to execute manhattan algorithm, use orth instead`（X6 3.1.x 的 manhattan 搜索失败时回退到不避障的 orth 路由），回退结果即「直线穿器件」。
- 将 `maxLoopCount` 提到 40000 无效；在布局完成后直接对 `traffic-light-w7` 调 `view.findRoutePoints([])` 能返回避开 hl3 的正确折线（`[{329,137},{225},{368,225}]`），但 DOM 中的 path 仍是布局前的旧路径（画布上存在同 id 的两份 `.x6-edge` 元素），说明**布局后边的路由/渲染刷新不完整**。
- `getManhattanExcludeNodes` 把标签节点放进 `excludeNodes`（允许线穿过标签），走线时标签不是障碍；且 X6 `manhattan` 的 `excludeTerminals` 默认为空 —— 端点器件本身也是障碍，起点/终点依赖从端口包围盒外扩的点绕开。

## 后续建议

1. 修 X6 侧：布局后强制重算全部边路由并重建（或替换）旧的 edge view，避免旧 path 残留。
2. 把 ELK 的边路由（`sections`）转成 X6 `vertices` 使用（`manualRoute`），不再二次寻路；或至少把端口顺序 / 固定端口位置约束喂给 ELK。
3. 针对 5 份穿器件语料补回归用例；把上表作为布局基线，后续改动对比 `重叠对/穿器件/交叉` 三项。
4. 标签避让：标签是障碍还是可穿过，需统一策略（当前 `excludeNodes` 允许穿过）。
5. 长条布局可考虑 ELK 方向 / 纵横比调参（当前多份竖向 767 顶满视口）。

## 复现

- 语料：`node packages/editor/scripts/build-circuit-corpus.mjs`（确定性输出）。
- 校验：`pnpm --filter @elecanvs/editor exec vitest run src/circuitCorpus.test.ts`（69 项）。
- 截图（临时目录，未入库）：`/tmp/corpus-shots/<id>.png`。

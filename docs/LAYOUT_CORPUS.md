# 线路图语料与布局质量基线

配套 `examples/circuit-corpus/` 的 17 份公开线路图（器件 5–24、导线 5–33），用于观察 ELK 自动布局后的可读性。
数据来自 2026-12-26 的实测（**修复「布局后导线路径不刷新」之后**）：编辑器 preview（`127.0.0.1:4173`，Chrome 1600×1000）逐份导入 → 顶栏「更多操作」→「ELK 自动正交布局」→ 等状态栏显示「自动正交布局完成」后读取画布 DOM 几何，原始结果见 `docs/layout-corpus-report.json`。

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
| ats-changeover          |    8 |    7 |      0 |      0 |    2 |     197×767 |  20.6% |
| bridge-rectifier        |    7 |    8 |      0 |      0 |    8 |     452×468 |  13.7% |
| delayed-sequence-start  |   22 |   31 |      0 |      0 |   29 |     451×767 |  14.5% |
| distribution-board-bus  |   15 |   18 |      0 |      0 |   42 |    1004×607 |  12.3% |
| dol-starter             |   18 |   20 |      0 |      0 |   13 |     482×767 |  13.6% |
| estop-safety-relay      |    9 |   17 |      0 |      0 |  110 |     342×729 |    16% |
| forward-reverse-starter |   24 |   33 |      0 |      0 |   30 |     635×767 |    11% |
| lighting-branch         |    6 |    6 |      0 |      0 |    0 |     184×760 |  16.9% |
| npn-common-emitter      |   11 |   12 |      0 |      0 |    6 |     828×360 |  14.1% |
| plc-io-wiring           |    9 |   15 |      0 |      0 |   95 |     983×258 |  19.5% |
| relay-self-hold         |    7 |    8 |      0 |      0 |    0 |     253×767 |  16.1% |
| robot-control-cabinet   |    9 |   17 |      0 |      0 |   13 |    1006×204 |  25.4% |
| temperature-control     |    8 |   12 |      0 |      0 |   11 |     295×749 |  17.8% |
| traffic-light           |    8 |   11 |      0 |      0 |   16 |     740×485 |  11.8% |
| transformer-feeder      |   12 |   13 |      0 |      0 |   12 |     374×767 |  15.8% |
| two-way-stair-light     |    5 |    5 |      0 |      0 |    1 |      96×756 |  29.9% |
| vfd-wiring              |   12 |   13 |      0 |      0 |   15 |     533×767 |  14.4% |

**结论**：ELK 布局把 17 份语料的器件重叠全部消除（0 对），**全部语料导线不再穿过其它器件本体（穿器件 0 次）**；交叉数 0–110 不等，长条布局（spanY 767）与交叉密度是下一阶段的主要问题。另发现**端点穿入 14 次**，全部来自 `traffic-light` 的 w8（`u1.PWM → hl3.X1`，目标端口在 hl3 上边，路由回退 orth 后从下往上穿过 hl3 本体）。控制台仍有 `Unable to execute manhattan algorithm, use orth instead` 警告（共 577 条，见 `manhattanFallbacks` 字段）。

### 残留：w8 / w9 的 manhattan 回退

- 在页面里包装 `EdgeView.updateConnection` 并统计 `console.warn` 增量后确认：布局完成后**只有 w8、w9 两条边**的 `findRoutePoints` 会触发 manhattan 失败并回退 orth（对 u1 微调一次会产生 26 条警告，其中 w8 ×24、w9 ×2；反复重试仍失败，不是一次性的中间态）。
- w8（`u1.PWM → hl3.X1`）回退后 routePoints 为 `[[368,179]]`：从 u1 底部 (133,179) 到 hl3 上方端口 (368,121) 的连线从 y=179 竖直向上穿进 hl3 本体（121..169），即上表的 14 次端点穿入。
- w9（`hl1.X2 → ps1.V-`）回退路线 `[[648,100]]`，当前未穿器件。
- 试过把 manhattan `padding` 从 12 调到 8（构建后复测）：traffic-light 的 36 / 82 条警告不变，其它语料警告 577→384、交叉 403→395，说明 padding 不是主因，未采用该改动；`maxLoopCount` 40000 同样无效。
- 待查方向：w8/w9 的起点/终点方向候选点（X6 `getRectPoints`）是否被相邻器件的膨胀障碍盒挡住（hl1 下沿 100+12=112 与 hl3 上沿 121−12=109 重叠），或 A* 的转向限制/网格对齐导致搜索失败。

## 已修复：布局后导线路径不刷新

- **现象**：ELK 布局后 `traffic-light` 的 w7/w8/w9/w11 在 DOM 里仍是布局前的旧 path（w7 横穿 hl3），而 `view.routePoints` / `view.getConnectionPathData()` 已是新的绕行路线。
- **根因**：X6 `edge` 形状的默认 attrs 里有 `lines: { connection: true }`（`groupSelector: 'lines'` 同时作用于 `wrap` 与 `line` 两个 path）和 `wrap: { strokeWidth: 10 }` 点击热区。文档同步对变更 cell 用 `setProp('attrs', ...)` **整体替换** attrs（`x6Adapter.ts`），把 `lines`/`wrap` 默认组丢掉；缺 `connection` 后 `EdgeView.update()` 仍会重算 `routePoints`，但 attr 系统不再写 `d`，画布停在旧路径上。
- **修复**：`wireToX6Edge` 生成的 attrs 显式带上 `lines: { connection: true, strokeLinejoin: 'round' }` 与 `wrap: { strokeWidth: 10 }`（`packages/editor/src/x6Adapter.ts`），并在 `x6Adapter.test.ts` 断言。
- **效果**：17 份语料「穿器件」从 5 份共 413 个采样点降为 **0**，同时恢复 10px 的导线点击热区。
- **复测**：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（需 `pnpm --filter @elecanvs/editor preview --port 4173` 在跑）。

## 发现的问题（修复后）

1. **交叉仍然密集**：`estop-safety-relay` 110、`plc-io-wiring` 95、`distribution-board-bus` 42、`forward-reverse-starter` 30、`delayed-sequence-start` 29、`traffic-light` 16、`vfd-wiring` 15、`dol-starter` 13、`robot-control-cabinet` 13、`transformer-feeder` 12、`temperature-control` 11、`bridge-rectifier` 8、`npn-common-emitter` 6、`ats-changeover` 2、`two-way-stair-light` 1；`lighting-branch`、`relay-self-hold` 为 0。
2. **长条布局**：多份语料 spanY 顶到 767（`ats-changeover` 197×767、`two-way-stair-light` 96×756、`lighting-branch` 184×760、`estop-safety-relay` 342×729 等）；横向超宽的 `robot-control-cabinet` 1006×204、`distribution-board-bus` 1004×607、`plc-io-wiring` 983×258。
3. **manhattan 回退警告**：577 条（`estop-safety-relay` 20、`distribution-board-bus` 126、`plc-io-wiring` 68、`vfd-wiring` 59、`temperature-control` 54、`transformer-feeder` 54、`forward-reverse-starter` 48…），最终路径未穿器件，但需确认是否仍有边走了 orth 回退。
4. **手工视觉观察**：`bridge-rectifier` 的 D1–D4 顺序与常见画法不一致；`traffic-light` 三灯与 PLC 挤在一起；`dol-starter` 层次大体合理（电源→断路器→接触器→热继电器→电机）但多处标签被导线穿过。

## 根因线索（X6 侧）

- 布局算法只负责**节点位置**：`packages/editor/src/elkLayout.ts` 把器件/端口喂给 ELK（`nodeNode: 76`、`betweenLayers: 100`、`edgeNodeBetweenLayers: 44`、`portConstraints: FIXED_SIDE`），只取回节点坐标（对齐到 10 px 网格），**丢弃 ELK 计算出的正交边路由**，再由 X6 的 `manhattan` 路由器重新寻路（`x6Adapter.ts`：`padding: 12, step: 10, maxDirectionChange: 90, maxLoopCount: 4000`）。
- `getManhattanExcludeNodes` 把标签节点放进 `excludeNodes`（允许线穿过标签），走线时标签不是障碍；X6 `manhattan` 的 `excludeTerminals` 默认为空 —— 端点器件本身也是障碍，起点/终点依赖从端口包围盒外扩的点绕开。
- 之前怀疑「画布存在同 id 的两份 `.x6-edge` 元素」不成立：每边只有一个 `.x6-edge[data-cell-id]` 元素，内部是 wrap + line 两个 path。

## 后续建议

0. 修掉 w8/w9 的 manhattan 回退（端点穿入 14 次）；之后把 `endpointHits` 也纳入 0 门禁。
1. 交叉优化：把 ELK 的边路由（`sections`）转成 X6 `vertices` 使用（`manualRoute`），不再二次寻路；或至少把端口顺序 / 固定端口位置约束喂给 ELK。
2. 长条布局：ELK `layered` 方向 / 纵横比参数调优，减少 767 高条与 1000+ 超宽。
3. 定位并消除 577 条 manhattan 回退警告（逐边看 routePoints 来源）。
4. 标签避让策略统一（当前 `excludeNodes` 允许穿过）。
5. 把 `audit-layout-corpus.mjs` 的 totals 接入 CI 作为回归门禁（当前 0 重叠 / 0 穿器件）。

## 复现

- 语料：`node packages/editor/scripts/build-circuit-corpus.mjs`（确定性输出）。
- 审计：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（先 `pnpm --filter @elecanvs/editor preview --port 4173`）。
- 校验：`pnpm --filter @elecanvs/editor exec vitest run src/circuitCorpus.test.ts`（69 项）。

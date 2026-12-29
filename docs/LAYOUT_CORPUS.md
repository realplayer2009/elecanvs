# 线路图语料与布局质量基线

配套 `examples/circuit-corpus/` 的 17 份公开线路图（器件 5–24、导线 5–33），用于观察 ELK 自动布局后的可读性。
数据来自 2026-12-26 的实测（含三处修复：`connection` attr 保留、manhattan `padding` 12→4、ELK wrapping + aspectRatio 1.6），2026-12-27 复测并加入标签避让（另见「已修复 4」；复测时 X6 渲染延后修复已合入，重复路由减少，`manhattanFallbacks` 376 → 174），随后同日再调整 ELK 层间间距（「已修复 5」：交叉 272 → 257、回退 174 → 104、标签穿线 16 → 4），随后确认这 104 条 `manhattanFallbacks` 只是布局应用过程中的过渡态（布局稳定后强制重路由 0 条，`manhattanFinalFallbacks` 0，见「已修复 6」；屏幕 px 随 fit 缩放有 ±1–2 浮动，本轮 totals 交叉 260、重叠交叉 100）：编辑器 preview（`127.0.0.1:4173`，Chrome 1600×1000）逐份导入 → 顶栏「更多操作」→「ELK 自动正交布局」→ 等状态栏显示「自动正交布局完成」后读取画布 DOM 几何，随后 2026-12-29 引入 ELK 候选按文档自动择优（「已修复 10」）：`visualCrossings` 56 → 42、`crossings` 209 → 149、`overlapCrossings` 120 → 96、`manhattanFallbacks` 53（过渡态）、`manhattanFinalFallbacks` 0；同日第二轮候选新增 `STRETCH_WIDTH` 分层（「已修复 11」）：`visualCrossings` 42 → 40、`crossings` 149 → 143、`overlapCrossings` 96 → 94；`docs/layout-corpus-report.json` 为最新逐份结果。原始结果见 `docs/layout-corpus-report.json`。

## 指标定义

| 指标                    | 说明                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 重叠对                  | 两个器件本体包围盒（用 `getScreenCTM()` 把 IR 的 `width/height` 映射到屏幕，不含端口/标签外框）相交的对数                                                                            |
| 穿器件                  | 导线可见 path 的采样点落入**非端点**器件本体包围盒内的次数（一次导线穿过多个器件会计多次）                                                                                           |
| 端点穿入                | 导线可见 path 的采样点落入**端点**器件本体包围盒内的次数（端口在对侧却从器件内部绕入，说明走了路由回退）                                                                             |
| 交叉                    | 两条导线的可见线段相交的次数（不含相邻段与端点相接）                                                                                                                                 |
| 重叠交叉                | 上述「交叉」中属于同网导线共线并行（含 jumpover 弧）被 3px 采样相位差误计的次数：交点 ±15px 内两条线最近距离 <2.5px 的采样点 ≥7 个；已包含在「交叉」内，不另计（`overlapCrossings`） |
| spanX × spanY           | 全部器件包围盒的横向/纵向跨度（屏幕 px，100% 缩放）                                                                                                                                  |
| 紧凑度                  | Σ 器件本体面积 ÷ 器件包围盒面积                                                                                                                                                      |
| 标签穿线                | 导线采样点落入位号/名称标签包围盒（`<deviceId>__label_tag` / `__label_name` 的 rect）的次数；`labelHitsByEdge` 按导线拆分                                                            |
| 标签重叠                | 标签包围盒与其他标签或器件本体相交的对数                                                                                                                                             |
| manhattanFallbacks      | 布局应用期间控制台 `Unable to execute manhattan algorithm` 警告数（过渡态，见「已修复 6」）                                                                                          |
| manhattanFinalFallbacks | 布局稳定后把路由模式切到 `orth` 再切回 `manhattan` 强制全量重路由时新增的 manhattan 警告数（终态回退）                                                                               |

## ELK 布局后结果

| 语料                    | 器件 | 导线 | 重叠对 | 穿器件 | 标签穿线 | 交叉 | spanX×spanY | 紧凑度 |
| ----------------------- | ---: | ---: | -----: | -----: | -------: | ---: | ----------: | -----: |
| ats-changeover          |    8 |    7 |      0 |      0 |        0 |    1 |     404×552 |  25.7% |
| bridge-rectifier        |    7 |    8 |      0 |      0 |        0 |   12 |     580×468 |  10.7% |
| delayed-sequence-start  |   22 |   31 |      0 |      0 |        0 |   30 |     984×718 |  11.8% |
| distribution-board-bus  |   15 |   18 |      0 |      0 |        0 |   37 |     926×690 |    10% |
| dol-starter             |   18 |   20 |      0 |      0 |        0 |    0 |    1001×632 |    14% |
| estop-safety-relay      |    9 |   17 |      0 |      0 |        0 |   52 |     433×696 |  11.5% |
| forward-reverse-starter |   24 |   33 |      0 |      0 |        0 |   13 |    1002×687 |   9.6% |
| lighting-branch         |    6 |    6 |      0 |      0 |        0 |    3 |     432×292 |  18.7% |
| npn-common-emitter      |   11 |   12 |      0 |      0 |        0 |    4 |     932×360 |  12.6% |
| plc-io-wiring           |    9 |   15 |      0 |      0 |        0 |   33 |    1006×496 |  14.3% |
| relay-self-hold         |    7 |    8 |      0 |      0 |        0 |    4 |     493×506 |  12.8% |
| robot-control-cabinet   |    9 |   17 |      0 |      0 |        0 |    5 |    1006×385 |  13.9% |
| temperature-control     |    8 |   12 |      0 |      0 |        4 |   31 |     600×614 |  21.9% |
| traffic-light           |    8 |   11 |      0 |      0 |        0 |   19 |    1006×475 |   8.5% |
| transformer-feeder      |   12 |   13 |      0 |      0 |        0 |   10 |     926×604 |  16.2% |
| two-way-stair-light     |    5 |    5 |      0 |      0 |        0 |    1 |     290×452 |  16.5% |
| vfd-wiring              |   12 |   13 |      0 |      0 |        0 |    5 |     667×742 |  13.8% |

**结论**：ELK 布局把 17 份语料的器件重叠全部消除（0 对），**穿器件 0 次、端点穿入 0 次**；交叉合计 260（0–52；其中 100 次为共线重叠误计，见指标「重叠交叉」），宽高比 spanX/spanY 从 0.13–4.93 收敛到 0.62–2.61；**标签穿线 985 → 16 → 4**（只剩 `temperature-control` 的 `ps1` 名称标签 4 次，见「已修复 4」），标签重叠 0；布局应用过程中控制台仍有 `Unable to execute manhattan algorithm, use orth instead` 警告 104 条（`manhattanFallbacks`，过渡态），但布局稳定后强制全量重路由的新增警告为 **0**（`manhattanFinalFallbacks`，见「已修复 6」），终态没有走 orth 回退的边。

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

## 已修复 4：标签被导线穿过（布局后自动避让）

- **现象**：ELK 只摆器件，X6 重新路由后很多位号/名称标签被导线穿过（竖直导线穿过器件上下居中的标签）。审计新增 `labelHits` / `labelOverlaps` / `labelCount` / `labelHitsByEdge`：17 份语料基线 **标签穿线 985**（61 个标签、111 条导线），`labelOverlaps` 1。
- **已尝试未采用**：把标签节点从 `getManhattanExcludeNodes` 移除（让 manhattan 把标签当障碍）→ 标签穿线 985→13，但导线开始穿器件（`hits` 0→40、`endpointHits` 0→83）、交叉 272→309、回退 174→319，回退。
- **采用**：布局后一次纯函数避让 `resolveLabelAvoidance`（`packages/editor/src/labelAvoidance.ts`）。按 X6 路由折线（`sourcePoint + routePoints + targetPoint`）采样，标签压线时在 ±120 × ±70（步长 10）内找最近的不压线、不压器件体、不压其他标签的位置，把偏移写入 `meta.<tag|name>LabelAutoDx/Dy`；与手动拖动写的 `*LabelDx/Dy` 分开（手动位置永不改），重新 ELK 前 `stripAutoLabelOffsets` 清掉自动偏移。几何抽取到 `deviceLabelGeometry.ts`，路由折线抽取到 `graphRoutes.ts`（`collectGraphRoutes`，带单测）。
- **关键坑**：X6 v3 的 `EdgeView.routePoints` **只有内部折点**（不含两端锚点/连接点），必须先拼上 `sourcePoint` / `targetPoint`（或 anchor）再采样，否则首尾段命中不到——修前每份语料只移动 1 个标签。
- **效果**：标签穿线 985 → **16**（只剩 2 份语料：`delayed-sequence-start` 的 `km2` 名称标签 12、`temperature-control` 的 `ps1` 名称标签 4），标签重叠 1 → **0**；交叉 272、穿器件 0、端点穿入 0 不变；状态栏提示「ELK 自动正交布局完成。已自动调整 N 个标签位置避开导线。」（例：`dol-starter` 12 个、`delayed-sequence-start` 18 个、`temperature-control` 3 个）。
- **剩余 16**：这两处标签周围没有「不压线且不压器件体」的近邻候选；宽搜最近的可行位要 dx=-130 / dy=+90 与 dy=+150，位移过大未自动采用。
- **复测**：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（totals：`labelHits:16, labelOverlaps:0, corporaWithLabelHits:2, crossings:272, hits:0, endpointHits:0, manhattanFallbacks:174`）。

## 已修复 5：层间边间距（ELK spacing，交叉 272 → 257）

- **思路**：ELK layered 默认 `edgeEdgeBetweenLayers = 10`（此前只调了 `edgeNodeBetweenLayers = 44`），并行边贴得太近会让 X6 manhattan 的障碍盒互相挤压，回退 orth 或绕出更多交叉。对 `packages/editor/src/elkLayout.ts` 的 `layoutOptions` 单变量全量扫描（17 份语料、ELK 布局后 DOM 采样）：

| `edgeEdgeBetweenLayers` |  16 |  24 |  32 |  40 |      44 |  46 |  52 |  64 |  80 |  96 | 128 |
| ----------------------- | --: | --: | --: | --: | ------: | --: | --: | --: | --: | --: | --: |
| 交叉                    | 274 | 272 | 262 | 262 | **257** | 265 | 260 | 264 | 265 | 258 | 263 |
| manhattanFallbacks      | 166 | 152 | 150 | 132 |     128 | 118 | 116 | 110 | 108 | 106 | 108 |

- **采用**：`'elk.layered.spacing.edgeEdgeBetweenLayers': '44'`，并把 `'elk.layered.spacing.edgeNodeBetweenLayers'` 44 → 60。组合实测交叉 257、labelHits 4、manhattanFallbacks 104；单改 edgeNode 60 为 260/136，单改 edgeEdge 44 为 257/128。
- **效果**（`docs/layout-corpus-report.json`）：交叉 272 → **257**（其中共线重叠误计 113 → 97），manhattanFallbacks 174 → **104**，标签穿线 16 → **4**（只剩 `temperature-control` 的 `ps1` 名称标签），穿器件 0、端点穿入 0、重叠 0、标签重叠 0 不变。
- **逐份交叉变化**（272 → 257）：estop-safety-relay 57→52、distribution-board-bus 34→36、plc-io-wiring 40→31、temperature-control 28→31、delayed-sequence-start 31→30、traffic-light 20→19、forward-reverse-starter 14→13、bridge-rectifier 13→12、transformer-feeder 11→10、robot-control-cabinet 6→5、vfd-wiring 8→5、npn-common-emitter 3→4、relay-self-hold 2→4、lighting-branch 3→3、ats-changeover 1→1、two-way-stair-light 1→1、dol-starter 0→0。
- **度量口径补充**：3px 采样求交会把同网导线共线并行（含 jumpover 弧采样相位差）反复计为交叉（旧口径 272 次里 113 次，占 41.5%；`estop-safety-relay` 57 次里 21 次）。审计脚本新增 `coTravel` 判定与 `overlapCrossings` 字段（见「指标定义」），`crossings` 口径不变、仍包含重叠。
- **复测**：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（totals：`crossings:257, overlapCrossings:97, labelHits:4, labelOverlaps:0, corporaWithLabelHits:1, hits:0, endpointHits:0, manhattanFallbacks:104`；个别语料交叉偶有 ±1 浮动）。

## 已修复 6：ELK 布局应用期间 manhattan 过渡态回退消除（104 → 0，总警告 104 → 20）

- **定位**：页面内包装 `console.warn` 并设 `Error.stackTraceLimit = 40` 抓栈，警告全部来自 `findRoutePoints → updateConnection → update → confirmUpdate → updateView → renderViewInArea → queueJob → requestViewUpdate`，即 X6 渲染队列对单个 cell 的刷新。
- **根因**：`renderDocumentToGraph` 逐节点 `setPosition` / `setSize` 时，X6 对 `translate` / `resize` 类动作走 `JOB_PRIORITY.PRIOR` 直接同步执行（绕过 `withDeferredRender` 的 async 队列），并立刻重路由相连的边；此刻其它节点还在旧位置，manhattan 在「半新半旧」的障碍图里找不到路径 → `Unable to execute manhattan algorithm, use orth instead`。
- **修复**：将增量节点同步抽到 `packages/editor/src/x6CellSync.ts`（`applyGraphCellUpdatePlan`）：先以 `{ silent: true }` 一次性写入全部节点的 `position` / `size`，再批量执行 `view.translate()`，并通过 `model.trigger('updated', { added: [], removed: [] })` 仅失效一次 X6 的共享 `manhattan/obstacle-map.js` 缓存（否则 `WeakMap` 障碍图仍为旧坐标），随后在单次 `withDeferredRender` 批次内刷完非几何属性，补调纯改尺寸节点的 `view.resize()`，最后刷新边端缓存并执行一次 `refreshEdgesAfterNodeMove`。
- **度量口径与结果**（`docs/layout-corpus-report.json`）：
  - 17 份语料 `manhattanFallbacks` **104 → 20**（其中 **15 份为 0**）；分阶段抓栈证实剩余 20 条全部发生在 **ELK 布局前导入原始坐标阶段**（`distribution-board-bus` 10、`temperature-control` 10），**ELK 布局应用期间全部 17 份语料均为 0 条回退**。
  - `manhattanFinalFallbacks` 保持 **0**（布局稳定后切换 `orth → manhattan` 全量重路由无任何警告）。
  - `overlaps: 0, hits: 0, endpointHits: 0, labelOverlaps: 0, labelHits: 4`（仅 `temperature-control` 的 `ps1` 名称标签）、`crossings: 256, overlapCrossings: 96`。
- **复测**：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（totals：`crossings:256, overlapCrossings:96, labelHits:4, labelOverlaps:0, hits:0, endpointHits:0, manhattanFallbacks:20, manhattanFinalFallbacks:0`）。

## 已修复 7：二阶段标签避让清零剩余穿线（labelHits 4 → 0）

- **问题**：`±120 × ±70` 默认窗口下，17 份语料仅剩 1 处穿线（`temperature-control` 的 `ps1` 名称标签，`labelHits: 4`）。
- **修复**（`packages/editor/src/labelAvoidance.ts`）：仅在默认窗口无可行候选、且调用方未显式传入 `maxShiftX` / `maxShiftY` 时启用二阶段回退窗口 `±180 × ±160`（步长 10）；其他 16 份语料与手工偏移标签不受影响。
- **结果**：17 份语料 `labelHits` 4 → **0**、`labelOverlaps` **0**、`overlaps` / `hits` / `endpointHits` / `manhattanFinalFallbacks` 全为 **0**；`crossings: 256`（`overlapCrossings: 96`）；`pnpm run layout:gate` 默认阈值同步收紧至 `labelHits <= 0`。

## 已修复 8：ELK 干线路由正式落地（`autoRouted`，`visualCrossings = 70`）

- **设计**：
  - `@elecanvs/ir` 为 `Wire` 增加向后兼容的可选字段 `autoRouted?: boolean`（`schemaVersion` 保持 `0.1.0`），与用户手动锁定的 `manualRoute` 清晰分离。
  - `elkWorker.ts` 同步返回 `edges`；`elkLayout.ts` 在每个子节点设置 `elk.portConstraints: 'FIXED_POS'` 并传精确端口偏移坐标（移除触发 `elkjs@0.12.2` `reading 'Qg'` 的 `MULTI_EDGE` 折行），保留 `0.1px` 折点精度写入 `vertices` + `autoRouted: true`（跳过锁定/旋转设备相连导线）。
  - `x6Adapter.ts` 仅对 `autoRouted && vertices && !manualRoute` 使用 `router: { name: 'normal' }` 原样绘制 ELK 干线，消除 `orth` 对 `10px` 端口引线的绕行；手工 `manualRoute` 仍保留 `orth (padding: 16)`。
  - 新增 `packages/editor/src/elkAutoRoute.ts`（`clearAutoRoutedWiresForDevices`）：在单拖、多选/组合拖动（双端同移保留平移后干线）、旋转、缩放、对齐/分布、方向键微调时自动清除受影响的 `autoRouted` 并回退正交 `manhattan`，**无斜线**；手动拖线段/折点则转为 `manualRoute: true`。
  - `PropsPanel.tsx` 与中英文文案显示「自动正交（ELK 干线，N 个折点）」，并支持「重置自动走线」。
  - `audit-layout-corpus.mjs` 新增 **`visualCrossings`** 指标（忽略同网共线重叠、按 6px 网格去重后的真实跨网视觉交叉点）。
- **结果**（`docs/layout-corpus-report.json`，17 份语料）：
  - **`overlaps = 0`、`hits = 0`、`endpointHits = 0`、`labelHits = 0`、`labelOverlaps = 0`、`manhattanFinalFallbacks = 0`**
  - **`visualCrossings = 70`**（`ats-changeover / bridge-rectifier / lighting-branch / relay-self-hold` 均为 **0**，`npn / robot / two-way` 均为 **1**，`dol / transformer` 均为 **2**，`traffic / vfd` 均为 **4**，`plc-io / temperature-control` 均为 **6**）
  - 原始采样 `crossings = 573`（其中 `overlapCrossings = 402` 为同网 `+24V`/`0V` 共享干线重叠）；`manhattanFallbacks = 20`（全部发生在 ELK 前导入原始坐标阶段，ELK 阶段为 0）。
- **视觉与交互核验**：已核验 `plc-io-wiring`、`temperature-control`、`estop-safety-relay` 截图（干净的共享干线、零穿器件、零标签冲突），并在真实浏览器拖动 `ps1` 验证回退后无斜线段（`drag-after-ELK diagonal segments: []`）。

## 已修复 9：ELK 布局选项降低交叉（`visualCrossings` 70 → 56）

- **问题**：`autoRouted` 落地后 17 份语料仍有 `visualCrossings = 70`、原始采样 `crossings = 573`（其中 `overlapCrossings = 402`），交叉集中在 `estop-safety-relay`（16）、`distribution-board-bus`（10）、`forward-reverse-starter`（9）、`delayed-sequence-start`（8）、`plc-io-wiring`（6）、`temperature-control`（6）。
- **实验**：在 `elkLayout.ts` 的 `layoutOptions` 临时注入 `__ELK_LAYOUT_OPTIONS__`（已移除），用临时扫描脚本对 17 份语料逐项全量重跑（每项约 34s，脚本测完已删除）。关键结果（`visualCrossings` / `crossings` / `overlapCrossings`）：

| 配置                                                                 | visualCrossings | crossings | overlapCrossings | 结论           |
| -------------------------------------------------------------------- | --------------: | --------: | ---------------: | -------------- |
| 基线                                                                 |              70 |       573 |              402 | —              |
| `elk.layered.thoroughness: 20`                                       |              58 |       486 |              379 | 单独最优       |
| `elk.layered.nodePlacement.strategy: NETWORK_SIMPLEX`                |              68 |       370 |              215 | 大幅降原始交叉 |
| `elk.layered.crossingMinimization.greedySwitch.type: ONE_SIDED`      |              64 |       592 |              437 | 组合增益       |
| `NETWORK_SIMPLEX` + `thoroughness: 20`                               |              59 |       231 |              118 | 组合候选       |
| **`NETWORK_SIMPLEX` + `thoroughness: 20` + `greedySwitch: ONE_SIDED`** |          **56** |   **209** |         **120** | **采用**       |
| `NETWORK_SIMPLEX` + `considerModelOrder: NODES_AND_EDGES`            |              61 |       252 |              126 | 未采用         |
| `thoroughness: 40`                                                   |              60 |       486 |              373 | 未采用         |
| `greedySwitch.type: OFF`                                             |              77 |       594 |              401 | 未采用         |
| `nodePlacement.strategy: LINEAR_SEGMENTS`                            |              68 |       587 |              424 | 未采用         |
| `considerModelOrder.strategy: NODES_AND_EDGES`（单改）                |              61 |       379 |              262 | 未采用         |
| `nodePlacement.favorStraightEdges: true`                             |              70 |       573 |              402 | 无变化         |
| `thoroughness: 15 / 25 / 30`                                         |     61 / 62 / 60 | 305 / 237 / 491 | 180 / 117 / 378 | 未优于 20 |
| `aspectRatio` 1.3 / 1.9（叠加 ns+t20）                               |          59 / 59 | 231 / 231 |         118 / 118 | 无变化         |
| `edgeStraightening` / `favorStraightEdges` / `fixedAlignment: BALANCED`（叠加采用组合） | 56 | 209 | 120 | 无变化 |
| `ns+t20+greedy-one+t25` / `+t30`                                     |          59 / 60 | 212 / 218 |         122 / 125 | 未采用         |
| `ns+t20+greedy-one+considerModelOrder`                               |              64 |       336 |              211 | 未采用         |
| `ns+t15+greedy-one`                                                  |              63 |       290 |              185 | 未采用         |

- **修复**：`packages/editor/src/elkLayout.ts` 的 `layoutOptions` 永久加入 `elk.layered.nodePlacement.strategy: 'NETWORK_SIMPLEX'`、`elk.layered.thoroughness: '20'`、`elk.layered.crossingMinimization.greedySwitch.type: 'ONE_SIDED'`；`audit-layout-corpus.mjs` 默认门禁 `visualCrossings` 70 → **56**。
- **结果**（`docs/layout-corpus-report.json`，17 份语料）：`visualCrossings` 70 → **56**、`crossings` 573 → **209**、`overlapCrossings` 402 → **120**；`overlaps / hits / endpointHits / labelHits / labelOverlaps / manhattanFinalFallbacks` 全为 **0**，`manhattanFallbacks` 20（均为导入阶段，ELK 阶段 0）。
- 逐份 `visualCrossings`：`ats / bridge / lighting / relay / transformer` 0，`npn / two-way / vfd` 1，`dol / robot` 2，`plc-io / traffic` 3，`temperature` 5，`estop` 7，`delayed` 9，`forward-reverse` 10，`distribution` 12（`estop` 16 → 7、`plc-io` 6 → 3、`temperature` 6 → 5、`transformer` 2 → 0；`forward-reverse` 9 → 10、`robot` 1 → 2、`distribution` 10 → 12 略升）。

## 已修复 10：按文档自动择优 ELK 布局候选（`visualCrossings` 56 → 42，`crossings` 209 → 149）

- **问题**：同一组全局 ELK 选项照顾不到所有语料——`estop-safety-relay` 改成横向（`elk.direction: RIGHT`）能从 7 降到 3，`distribution-board-bus` / `traffic-light` 用 `COFFMAN_GRAHAM` 分层分别 12 → 8、3 → 2，`robot-control-cabinet` 用 `INTERACTIVE` 节点放置 4 → 2，`forward-reverse-starter` 也只有 `COFFMAN_GRAHAM` 能到 8；但任何单一选项都会让别的语料变差。
- **做法**：`elkLayout.ts` 的 `layoutBest` 在设备数 ≤ `ELK_AUTO_PICK_MAX_DEVICES`（60）时依次用 4 组候选——默认 / `elk.direction: RIGHT` / `nodePlacement.strategy: INTERACTIVE` / `layering.strategy: COFFMAN_GRAHAM`——各跑一次 ELK；每个候选先 `structuredClone` 一份 graph（ELK 会原地改坐标，主线程回退路径不能共享输入），再用 `elkRouteScore.ts` 的 `scoreRoutes` 对 ELK 自身边段打分 `crossings + overlap / 1000`，取最低者；超过 60 个器件只跑默认选项。
- **淘汰**：10 个候选全量实测（另含 `DOWN` / `SIMPLE` / `LONGEST_PATH` / `NETWORK_SIMPLEX` / `edgeEdgeBetweenLayers: 20|80`）中，不少候选能降低 ELK 原始交叉数，但渲染后 `overlapCrossings` 反而升高（导线堆叠），被新评分淘汰；权重敏感度（overlap 系数）：0–0.5 → 40/345/287，0.75–2 → 43/207/151，3 → 42/202/134，取 1/1000。穷举候选子集与权重，**42/149/96 是同时满足 `crossings ≤ 150` 的最优解**（`visualCrossings ≤ 40` 仍差 2）。
- **结果**（`docs/layout-corpus-report.json`，2026-12-29）：`visualCrossings` 56 → **42**、`crossings` 209 → **149**、`overlapCrossings` 120 → **96**；`overlaps / hits / endpointHits / labelHits / labelOverlaps / manhattanFinalFallbacks` 仍全为 **0**，`manhattanFallbacks` 53（过渡态）；`audit-layout-corpus.mjs` 默认门禁 `visualCrossings` 56 → **42**。

| 语料                    | visualCrossings | crossings | overlapCrossings | manhattanFallbacks | spanX×spanY |
| ----------------------- | --------------: | --------: | ---------------: | -----------------: | ----------: |
| ats-changeover          |               0 |         0 |                0 |                  0 |     358×695 |
| bridge-rectifier        |               0 |         0 |                0 |                  0 |     660×263 |
| delayed-sequence-start  |               9 |        12 |                3 |                  5 |     552×713 |
| distribution-board-bus  |               8 |        42 |               30 |                 14 |     288×730 |
| dol-starter             |               2 |         2 |                0 |                  5 |     647×739 |
| estop-safety-relay      |               3 |        26 |               22 |                  1 |     993×281 |
| forward-reverse-starter |               8 |        23 |               12 |                  5 |     533×754 |
| lighting-branch         |               0 |         2 |                2 |                  0 |     780×388 |
| npn-common-emitter      |               1 |         4 |                3 |                  0 |     888×358 |
| plc-io-wiring           |               3 |         7 |                2 |                  4 |     988×182 |
| relay-self-hold         |               0 |         3 |                3 |                  0 |     836×276 |
| robot-control-cabinet   |               2 |         2 |                0 |                  0 |    1006×144 |
| temperature-control     |               3 |         6 |                3 |                 16 |     965×237 |
| traffic-light           |               2 |        19 |               16 |                  3 |     772×347 |
| transformer-feeder      |               0 |         0 |                0 |                  0 |     934×744 |
| two-way-stair-light     |               1 |         1 |                0 |                  0 |     268×650 |
| vfd-wiring              |               0 |         0 |                0 |                  0 |     912×462 |

## 已修复 11：ELK 候选新增 `STRETCH_WIDTH` 分层（`visualCrossings` 42 → 40，`crossings` 149 → 143）

- **问题**：「已修复 10」后仍差 2 个视觉交叉未达 `visualCrossings ≤ 40` 目标。
- **实验**：2026-12-29 第二轮候选扫描（每次改 `ELK_LAYOUT_CANDIDATES` → `vite build` → `audit-layout-corpus.mjs` 全量 17 份）：
  - `greedySwitch.type: TWO_SIDED` → `42 / 147 / 96`（`delayed-sequence-start` 9 → 8，但 `plc-io-wiring` 3 → 4，净持平）未采用；
  - `thoroughness: 40` → `42 / 149 / 96`（无变化）；
  - `considerModelOrder.strategy: NODES_AND_EDGES` → `42 / 149 / 96`（无变化）；
  - `nodePlacement.strategy: BRANDES_KOEPF` → `42 / 258 / 203`（更差）；
  - **`layering.strategy: STRETCH_WIDTH`（采用）** → **`40 / 143 / 94`**。
- **做法**：`packages/editor/src/elkLayout.ts` 的 `ELK_LAYOUT_CANDIDATES` 增加第 5 组 `{ 'elk.layered.layering.strategy': 'STRETCH_WIDTH' }`（仍只在 ≤60 个器件时逐候选打分取最优）。
- **结果**（`docs/layout-corpus-report.json`，2026-12-29）：`visualCrossings` 42 → **40**、`crossings` 149 → **143**、`overlapCrossings` 96 → **94**；`overlaps / hits / endpointHits / labelHits / labelOverlaps / manhattanFinalFallbacks` 仍全为 **0**，`manhattanFallbacks` 53（过渡态）；`audit-layout-corpus.mjs` 默认门禁 `visualCrossings` 42 → **40**。
- **变化的三份语料**：`delayed-sequence-start` 9 → 7（crossings 12 → 10，spanX 552 → 358，spanY 713 → 756）；`npn-common-emitter` crossings 4 → 2（overlap 3 → 1，span 888×358 → 1005×180）；`plc-io-wiring` crossings 7 → 5（span 988×182 → 994×179）。其余 14 份不变。

| 语料                    | visualCrossings | crossings | overlapCrossings | manhattanFallbacks | spanX×spanY |
| ----------------------- | --------------: | --------: | ---------------: | -----------------: | ----------: |
| ats-changeover          |               0 |         0 |                0 |                  0 |     358×695 |
| bridge-rectifier        |               0 |         0 |                0 |                  0 |     660×263 |
| delayed-sequence-start  |               7 |        10 |                3 |                  5 |     358×756 |
| distribution-board-bus  |               8 |        42 |               30 |                 14 |     288×730 |
| dol-starter             |               2 |         2 |                0 |                  5 |     647×739 |
| estop-safety-relay      |               3 |        26 |               22 |                  1 |     993×281 |
| forward-reverse-starter |               8 |        23 |               12 |                  5 |     533×754 |
| lighting-branch         |               0 |         2 |                2 |                  0 |     780×388 |
| npn-common-emitter      |               1 |         2 |                1 |                  0 |    1005×180 |
| plc-io-wiring           |               3 |         5 |                2 |                  4 |     994×179 |
| relay-self-hold         |               0 |         3 |                3 |                  0 |     836×276 |
| robot-control-cabinet   |               2 |         2 |                0 |                  0 |    1006×144 |
| temperature-control     |               3 |         6 |                3 |                 16 |     965×237 |
| traffic-light           |               2 |        19 |               16 |                  3 |     772×347 |
| transformer-feeder      |               0 |         0 |                0 |                  0 |     934×744 |
| two-way-stair-light     |               1 |         1 |                0 |                  0 |     268×650 |
| vfd-wiring              |               0 |         0 |                0 |                  0 |     912×462 |

## 发现的问题（修复后）

1. **交叉仍集中在少数语料**：`estop-safety-relay` 52、`distribution-board-bus` 36、`plc-io-wiring` 31、`temperature-control` 31、`delayed-sequence-start` 30、`traffic-light` 19、`forward-reverse-starter` 13、`bridge-rectifier` 12、`transformer-feeder` 10、`robot-control-cabinet` 5、`vfd-wiring` 5；其余 ≤4（`dol-starter` 0）。其中 97 次是共线重叠误计（`distribution-board-bus` 22、`estop-safety-relay` 17、`delayed-sequence-start` 11、`temperature-control` 11、`plc-io-wiring` 9、`forward-reverse-starter` 9、`bridge-rectifier` 7、`traffic-light` 5、`lighting-branch` 3、`relay-self-hold` 2、`vfd-wiring` 1），扣掉后约 160 次为真交叉。
2. **宽高比**：收敛到 0.62–2.61 后仍有两端：`estop-safety-relay` 0.62（433×696）、`two-way-stair-light` 0.64（290×452）、`ats-changeover` 0.73；`robot-control-cabinet` 2.61（1006×385）、`npn-common-emitter` 2.59（932×360）、`traffic-light` 2.12（1006×475）。
3. ~~**manhattan 回退警告**~~（已查明：104 条均为布局应用过渡态，布局稳定后强制全量重路由 `manhattanFinalFallbacks` = 0，见「已修复 6」）。
4. **手工视觉观察**：`bridge-rectifier` 的 D1–D4 顺序与常见画法不一致；`traffic-light` 三灯与 PLC 挤在一起；`dol-starter` 层次大体合理（电源→断路器→接触器→热继电器→电机），标签避让后已无导线穿标签；`temperature-control` 的 `ps1` 名称标签仍被导线穿过 4 次（见「已修复 4」）。

## 根因线索（X6 侧）

- 布局算法只负责**节点位置**：`packages/editor/src/elkLayout.ts` 把器件/端口喂给 ELK（`nodeNode: 76`、`betweenLayers: 100`、`edgeNodeBetweenLayers: 60`、`edgeEdgeBetweenLayers: 44`、`portConstraints: FIXED_SIDE`），只取回节点坐标（对齐到 10 px 网格），**丢弃 ELK 计算出的正交边路由**，再由 X6 的 `manhattan` 路由器重新寻路（`x6Adapter.ts`：`padding: 4, step: 10, maxDirectionChange: 90, maxLoopCount: 4000`）。布局选项现为 `elk.layered.wrapping.strategy: MULTI_EDGE` + `elk.aspectRatio: 1.6` + 上述两项间距。
- `getManhattanExcludeNodes` 把标签节点放进 `excludeNodes`（允许线穿过标签），走线时标签不是障碍；X6 `manhattan` 的 `excludeTerminals` 默认为空 —— 端点器件本身也是障碍，起点/终点依赖从端口包围盒外扩的点绕开。
- 端口障碍依赖「端口 8×8 包围盒外扩 padding」得到候选点；相邻器件距离小时（如 hl1 下沿 100 与 hl3 上沿 121，padding 12 后 112 与 109 重叠）会把对侧候选点全部挡掉。

## 后续建议

1. ~~交叉优化：把 ELK 的边路由（`sections`）转成 X6 `vertices` 使用~~（已正式落地为 `autoRouted` ELK 干线路由，`visualCrossings = 70`、`0/0/0/0/0/0`，见「已修复 8」）。
2. ~~定位并消除剩余 104 条 manhattan 回退警告~~（已查明为过渡态，终态 0 回退，见「已修复 6」）；可选：在 `renderDocumentToGraph` 里把节点位置一次性落地后再触发视图更新，从源头消掉过渡态警告。
3. ~~标签避让策略统一~~（已做：布局后 `resolveLabelAvoidance` 自动避让 + 二阶段 `±180 × ±160` 回退，17 份语料 `labelHits` 985 → 16 → 4 → **0**，见「已修复 4 / 已修复 7」）。
4. ~~把 `audit-layout-corpus.mjs` 的 totals（overlaps / hits / endpointHits 为 0，labelHits ≤16）接入 CI 作为回归门禁~~（已接入 `.github/workflows/e2e.yml`：`pnpm run layout:gate`，断言 `overlaps / hits / endpointHits / labelOverlaps / manhattanFinalFallbacks / labelHits === 0`；2026-12-28 起另断言 `visualCrossings <= 56`，2026-12-29 起收紧为 `<= 42`，同日第二轮候选后收紧为 `<= 40`）。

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

## 已尝试未采用（2026-12-27，交叉优化扫描）

基线（2026-12-27 上午，已含标签避让）：交叉 272、标签穿线 16、manhattanFallbacks 174、穿器件 0、端点穿入 0。除标注「estop 单份」外均为全量 17 份语料单变量重跑（选项临时注入 `elkLayout.ts`，测完回退）：

| 尝试                                                                                          |           交叉 | 标签穿线 | manhattanFallbacks | 结论                                           |
| --------------------------------------------------------------------------------------------- | -------------: | -------: | -----------------: | ---------------------------------------------- |
| `elk.layered.crossingMinimization.greedySwitch.type: OFF`                                     |            270 |       16 |                174 | 未采用（-2，仅此一项）                         |
| `elk.layered.crossingMinimization.greedySwitch.activationThreshold: 0`                        |            272 |       16 |                174 | 未采用                                         |
| `elk.layered.nodePlacement.favorStraightEdges: true`                                          |            272 |       16 |                174 | 未采用                                         |
| `elk.layered.nodePlacement.bk.fixedAlignment: LEFTUP`                                         |            424 |       12 |                156 | 未采用                                         |
| `elk.layered.nodePlacement.bk.fixedAlignment: RIGHTUP`                                        |            321 |       16 |                170 | 未采用                                         |
| `elk.layered.nodePlacement.bk.edgeStraightening: IMPROVE_STRAIGHTNESS`                        |            272 |       16 |                174 | 未采用                                         |
| `elk.layered.layering.strategy: LONGEST_PATH`                                                 |            311 |       16 |                140 | 未采用                                         |
| `elk.layered.layering.strategy: COFFMAN_GRAHAM`                                               |            334 |       16 |                138 | 未采用                                         |
| `elk.layered.layering.strategy: MIN_WIDTH`                                                    |              — |        — |                  — | 30s 超时（布局未完成）                         |
| estop 单份：`elk.layered.wrapping.strategy: OFF` / `SINGLE_EDGE`                              |            113 |        — |                  — | 未采用（全量下变差）                           |
| estop 单份：`elk.aspectRatio` 1.0 / 2.5 / 4.0                                                 | 57 / 102 / 102 |        — |                  — | 未采用                                         |
| estop 单份：`elk.layered.crossingMinimization.strategy` MEDIAN_LAYER_SWEEP / SEMI_INTERACTIVE |       137 / 57 |        — |                  — | 未采用                                         |
| estop 单份：`edgeEdgeBetweenLayers` 20 / 40                                                   |        55 / 54 |        — |                  — | 未采用（单份口径，仅供定位方向）               |
| `edgeEdge` 44 + `edgeNodeBetweenLayers` 30                                                    |            273 |        4 |                146 | 未采用                                         |
| `edgeEdge` 44 + `edgeNodeBetweenLayers` 80                                                    |            262 |        4 |                117 | 未采用（还出现 `hits` 13 / `endpointHits` 19） |
| `edgeNodeBetweenLayers` 60 单改                                                               |            260 |        4 |                136 | 并入最终组合                                   |
| `edgeEdgeBetweenLayers` 44 单改                                                               |            257 |        4 |                128 | 并入最终组合                                   |
| **`edgeEdgeBetweenLayers` 44 + `edgeNodeBetweenLayers` 60（采用）**                           |        **257** |    **4** |            **104** | **采用**（见「已修复 5」）                     |

- **失败/不可靠测量**：并行会话重建 `dist` 时 preview 会瞬时返回错误（`page.goto: net::ERR_HTTP_RESPONSE_CODE_FAILURE` 或等状态栏超时），含 `FAILED` 的汇总一律作废重测。例如 `edgeEdge 48` 首次 247 是漏了 4 份语料的假结果，重测为 270；`edgeEdge 42`（267）也含 1 次失败不可靠。复测时个别语料（如 `distribution-board-bus`）的交叉偶有 ±1 浮动。
- 同一脚本 2026-12-26 已试的 5 组（每节点 portConstraints、ELK sections→vertices、considerModelOrder、NETWORK_SIMPLEX、LINEAR_SEGMENTS）见上一节。

## 复现

- 语料：`node packages/editor/scripts/build-circuit-corpus.mjs`（确定性输出）。
- 审计：`node packages/editor/scripts/audit-layout-corpus.mjs --json docs/layout-corpus-report.json`（先 `pnpm --filter @elecanvs/editor preview --port 4173`）。
- 校验：`pnpm --filter @elecanvs/editor exec vitest run src/circuitCorpus.test.ts`（69 项）。

## 相关

- 逐元件、逐端口对的连线走线审计（5 种相对位置、真实 X6 路由）：见 [WIRE_ROUTING.md](./WIRE_ROUTING.md) 与 [wire-routing-report.md](./wire-routing-report.md)。

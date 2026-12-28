# 逐元件连线走线审计

按元件类型逐一测试「两个同类元件之间的每一对端口连线」，覆盖右侧、左侧、下方、上方、右下方 5 种相对位置，用真实 X6 图引擎检查走线是否折返、侧滑、穿体、对角、多余折弯或绕远。原始结果见 [wire-routing-report.md](./wire-routing-report.md)（自动生成，不手工编辑）。

## 测试方法

- 入口：`packages/editor/src/testHarness.tsx`（构建后为 `harness.html`，由 preview 提供）与脚本 `packages/editor/scripts/audit-wire-routing.mjs`。
- 每个符号实例化同型 A/B 两元件，B 位于 A 的右 / 左 / 下 / 上 / 右下（间距默认 160 px），枚举 A 的每个启用端口 × B 的每个启用端口各连一条导线（无端口符号跳过）。
- 每批 ≤ 160 条导线，避免触发大图 LOD（导线 > 200 条时强制 `orth`），保证测到的是 `manhattan` 路由。
- 每条导线读取 X6 实际生成的折线：首尾取 `EdgeView.sourcePoint / targetPoint`（裁剪到器件边框的连接点），中间折点取 `routePoints`。

| 指标                       | 说明                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 折数 / 平均折数 / 最大折数 | 折线折点数量；0 折即直连                                                                                           |
| 出/入线朝内（inward）      | 第一段（或最后一段）沿端口朝内的法线方向出发，进入器件本体                                                         |
| 出/入线侧滑（sideways）    | 第一段/最后一段与端口法线垂直（从端口侧边横着滑出），或逆着法线出线                                                |
| 穿越元件本体（bodyCross）  | 除端口 stub 外的线段穿过非端点元件本体                                                                             |
| 对角线段                   | 任一线段既不水平也不垂直                                                                                           |
| 掉头（uturn）              | 相邻两段共线反向                                                                                                   |
| 未直连（notStraight）      | 两端口朝向相对且对齐（同一水平/垂直线）却未 0 折直连                                                               |
| 超折（excessBends）        | 朝向相对、无遮挡且可直连的端口对却超过 2 折                                                                        |
| 长绕行（longDetour）       | 绕行比（折线长度 ÷ 两端连接点曼哈顿距离）> 2.5                                                                     |
| 回退                       | X6 `manhattan` 原生路由失败（`Unable to execute manhattan algorithm`），改由自定义避障正交路由器接管；不计入问题数 |

## 已修复问题

### 1. 端口出线方向未约束，导线侧滑或朝内

- **现象**：对 3 个代表符号做预审计（单端点、通用功能模块、安全继电器，共 1014 条连线），出线侧滑 51 条（单端点 3/3、通用功能模块 48/768），安全继电器另有 1 条出线朝内。
- **根因**：`wireToX6Edge` 只设置 `router: { name: 'manhattan', args: { padding, step } }`，未传 `startDirections / endDirections`，X6 manhattan 默认允许从端口任意一侧出线（四个方向都可能），因此会从端口侧边滑出、甚至在器件旋转后朝器件内部走。
- **修复**：`packages/editor/src/x6Adapter.ts` 新增 `getPortRoutingDirection(side, rotation)`，按端口所在边与器件旋转（`Math.round(rotation / 90)` 个 90° 顺时针）得到世界坐标下的朝外方向；`wireToX6Edge` 接收 `sourceDirection / targetDirection`，仅在非大图 LOD 的 `manhattan` 下写入 `startDirections: [sourceDirection]`、`endDirections: [targetDirection]`；`renderDocumentToGraph` 为每个设备每个端口预计算方向映射传入。`forceOrth` / 大图 LOD 保持 X6 默认。
- **效果**：上述 3 个符号侧滑 51 → 0，朝内 1 → 0。

### 2. 1px 偏移导致 manhattan 网格塌缩，原生失败后 `orth` 回退穿体

- **现象**：安全继电器右/左两个场景中 `S22 → 14`（端口 y 相差约 1 px，跨距约 420 px）由 X6 回退到 `orth` 路由器，导线直接穿过两个器件本体；安全继电器 243 条连线中 81 条触发 manhattan 原生失败告警（整个批次被标记）。
- **根因**：X6 manhattan 的网格 y 步长由两端 anchor 的偏移推导，1 px 偏移让 `grid.y = 1`，A* 搜索在 30 000 次扩展内无法结束而抛错；X6 捕获异常后打印 `Unable to execute manhattan algorithm` 并改用 `orth`（`orth` 忽略器件障碍）。
- **修复**：新增 `packages/editor/src/wireRouter.ts`，`ensureElecanvsManhattanRouter()` 以 `force: true` 包装 `manhattan` 路由：先调用原生 X6 manhattan，成功则原样返回；失败时调用 `routeOrthogonalWire` 避障正交路由器——以源 anchor 为锚点的固定步长网格（步长默认 16 px）加目标坐标线，A* 状态为 `(点, 进入方向)`，禁止掉头、转弯加罚、器件本体按 `padding` 扩边作为障碍、首个 stub 必须沿源端口朝外方向、搜索范围不足时最多 6 轮扩展走廊（上限 60 000 网格点 / 30 000 次扩展），输出合并共线点并去除端口 stub 内的折点。`x6Adapter.ts` 在模块加载时调用一次（幂等）。
- **效果**：`S22 → 14` 折线由穿体直穿变为 4 折绕行（绕行比 1.33），出/入线均沿端口朝外方向；安全继电器 405 条（5 场景）0 问题，仅 2 条（右/左）走自定义回退。

### 3. 回退路由绕行时贴边穿过器件端口

- **现象**：CI E2E 两条用例失败（`e2e/drag-blur.spec.ts` 的通用元件端口拖动、`e2e/generic-component.spec.ts` 的 Alt+拖动端口）：在端口圆心按下鼠标时命中的却是同位置的导线（选中导线而不是开始拖动端口）。
- **根因**：端口圆 `r = 4`、描边 1.5 px，圆心落在器件边框上，向外凸出约 4.75 px；导线 `wrap` 命中路径宽 10 px，且 X6 总是把边渲染在节点之上。回退路由器此前只按配置的导线安全距离（默认 2 px）扩障碍，绕行新放入的通用元件（220×160，正好挡在示例图 `sb1.14 → u1.4` 的连线上）时，导线沿器件左边缘外 4 px 通过，正好压过 `L1` 端口。
- **修复**：`routeOrthogonalWire` 在配置的安全距离之上再增加 `PORT_ROUTING_CLEARANCE = 5` px 扩器件障碍（覆盖端口外凸的 4.75 px），回退导线不再进入端口外凸区；X6 原生 manhattan 的 `padding` 保持原值，不改变既有原生路由。
- **效果**：CI 模式（内置 Chromium、单 worker）下 144 条 E2E 全部通过；全量审计 12275 条导线指标不变（0 朝内 / 侧滑 / 穿体 / 对角 / 未直连 / 超折 / 长绕行）。

### 4. 审计脚本自身修正

- 回退归因：按批标记会把整个批次都算作回退（安全继电器曾一次标 81 条），改为对命中回退的导线二分重放定位到具体导线（`fallbackWarnings` 只统计真正触发原生失败的导线）。
- 场景扩展：默认位置从右/下/右下 3 种扩展为右/左/下/上/右下 5 种，覆盖导线从另一侧绕行的情况。
- `--assert` 门槛：`fallbackWarnings` 不再直接判失败（回退由 `wireRouter.ts` 接管，其输出受 inward / sideways / bodyCross / diagonal / uturn / notStraight / excessBends / longDetour 约束），新增 `longDetour` 判失败；Markdown 场景描述与回退文案由结果动态生成。

## 修复后结果

5 场景全量（`--assert` 通过）：154 个符号、12275 条导线。

| 指标                               |                                                           结果 |
| ---------------------------------- | -------------------------------------------------------------: |
| 0 / 1 / 2 / 3 / 4 / 5+ 折          |                              286 / 96 / 4619 / 1734 / 5540 / 0 |
| 平均折数 / 最大折数                |                                                       2.99 / 4 |
| 出/入线朝内                        |                                                              0 |
| 出/入线侧滑                        |                                                              0 |
| 穿越元件本体                       |                                                              0 |
| 对角线段 / 掉头                    |                                                          0 / 0 |
| 朝向相对且对齐未直连               |                                        0（286 / 286 全部直连） |
| 超折                               |                                                              0 |
| 长绕行（绕行比 > 2.5）             |                                                              0 |
| 平均绕行比 / 最大绕行比            |                           1.15 / 2.12（`power_bus` 下/上场景） |
| manhattan 原生失败（走自定义回退） | 2（`safety_relay` 右/左 `S22 → 14`，4 折、绕行比 1.33 / 1.34） |

绕行比 > 1.5 的导线 298 / 12275 条（2.4%），主要是 `power_bus`（最大 2.12）与 `generic_component`（最大 1.87）这类长条/多端口元件在上下场景下为避开本体与相邻端口而绕行。

## 复测命令

```bash
# 终端 1：构建并启动 preview（harness.html 随编辑器一起构建，默认端口 4173）
pnpm --filter @elecanvs/editor build
pnpm --filter @elecanvs/editor preview --port 4173

# 终端 2：全量 5 场景审计并写出报告，--assert 有任何问题则非 0 退出
node packages/editor/scripts/audit-wire-routing.mjs \
  --json /tmp/wire-routing.json \
  --md docs/wire-routing-report.md \
  --assert

# 等价于：pnpm run wire:audit -- --assert --md docs/wire-routing-report.md

# 只测某几个符号或某几个位置
node packages/editor/scripts/audit-wire-routing.mjs --only safety_relay,functional_module --positions right,left
```

`--json` 全量结果约 30 MB（含逐线折点），只适合放临时目录；仓库内只提交 Markdown 报告与单测。

## 相关文件

- 路由器：`packages/editor/src/wireRouter.ts`、`packages/editor/src/wireRouter.test.ts`
- X6 适配与端口方向：`packages/editor/src/x6Adapter.ts`、`packages/editor/src/x6Adapter.test.ts`
- 审计入口与脚本：`packages/editor/src/testHarness.tsx`、`packages/editor/scripts/audit-wire-routing.mjs`
- 原始报告：[wire-routing-report.md](./wire-routing-report.md)
- 相关：布局语料审计 [LAYOUT_CORPUS.md](./LAYOUT_CORPUS.md)

# 导线布局优化：三条路线与离线评测

本文记录电气图导线优化的三条路线、边界和可复现实验入口。路线 1、2 的算法在编辑器中；路线 3 是离线评分与调参入口，不改变编辑器运行时的默认布局策略，也不引入 OR-Tools、OpenEvolve 或任何模型运行时依赖。

## 0. 当前进展（2027-01-01）

- 路线 1 的 ELK 节点/边布局参数保留，离线入口新增 `edgeEdge`、`overlapWeight` 与语义化布局设置候选；2027-01-01 复评中固定候选最优为 `elk-64`。
- 路线 2 已落地纯 TypeScript 通道分轨 `assignWireTracks()`，编辑器「更多 → 整理导线」按当前画布实际路径执行，结果进入撤销历史并支持异步布局守卫。
- 路线 3 已落地 17 份语料的确定性候选评测、JSON/Markdown 报告与共享评分器；尚未引入外部求解器或自动写参。
- 同时修复旧 `routeMode: "orth"` 与强制大图正交路径绕过障碍检测的问题：现在统一使用障碍感知的 Manhattan 路由；底边端口标签总宽超出器件时自动换行，不再互相覆盖。
- ELK 自动布局新增 4 套预设、高级参数、1–3 轮候选搜索与「锁定布局位置」；设置随图纸持久化，重新布局可反复执行并撤销。

## 1. 三条路线

### 路线 1：调整 ELK 节点/边布局参数

入口为 [`runElkAutoLayout()`](../packages/editor/src/elkLayout.ts)。它调用 elkjs 的 layered 布局，把设备、端口、导线转换为 ELK 图，再把 sections 还原为导线折点。Node 环境下没有 Worker 时直接回退 elkjs。

该函数本身会按当前图纸设置扫描基础配置、节点放置、分层策略和方向候选，再围绕最佳候选做局部间距/长宽比细化；不超过 60 个设备且开启自动择优时启用多候选。离线入口在此基础上比较显式的 `edgeEdge` 外层候选。

适合调整节点分布、端口方向和整体可读性。ELK 返回的是 IR 折线，不等于 X6 最终画布路径：X6 还可能按实际端口锚点、连线路由和缩放重新解释。

### 1.1 布局预设、多轮搜索与位置固定

顶栏「布局」用于重新执行自动布局；「布局设置」打开预设与高级参数。设置保存在 `metadata.elkLayout`，可随 IR / 项目包 / 草稿持久化。

| 预设             | 方向 | 节点间距 | 层间距 | 边–节点 | 边–边 | 目标长宽比 | 搜索轮数 | 整理导线 |
| ---------------- | ---- | -------: | -----: | ------: | ----: | ---------: | -------: | -------- |
| `balanced`       | 横向 |       72 |    100 |      56 |    24 |        1.6 |        2 | 否       |
| `compact`        | 横向 |       48 |     72 |      36 |    16 |        1.2 |        2 | 否       |
| `clear`          | 横向 |       96 |    128 |      72 |    32 |        1.8 |        3 | 是       |
| `power-vertical` | 纵向 |       72 |    120 |      56 |    24 |        0.7 |        2 | 否       |

- **搜索轮数**：1 仅跑首轮策略候选；2/3 再围绕当前最佳候选做局部间距与长宽比细化。横向或纵向每轮 3 个候选，自动方向首轮额外尝试反方向；全部尝试硬上限 18。
- **自动择优**：关闭后只执行当前配置；超过 60 个设备时也只执行当前配置，避免大图布局时间失控。
- **重新优化**：每次点击「布局」都会从当前图纸重新构建 ELK 图，可反复执行；结果进入撤销历史。已固定位置的设备保持坐标不变。
- **锁定布局位置**：属性面板可单独固定某个设备的自动布局位置；与 `meta.locked` 不同，它不禁止手动移动、缩放、端口编辑或删除。完全锁定的设备始终固定。
- **整理导线**：`clear` 预设会在 ELK 写入 IR 折线后、提交到撤销历史前执行纯 TS 通道分轨，无需等待 X6 渲染；「更多 → 整理导线」仍按画布实际路径单独执行。

### 路线 2：对布局后的导线做通道分轨

入口为 [`assignWireTracks()`](../packages/editor/src/wireTrackAssignment.ts)。输入完整 IR 后，它：

1. 根据端口 side/offset、设备旋转和 `wire.vertices` 还原每根导线的正交折线；
2. 按横/纵方向、坐标容差和网络对线段聚类；
3. 查找不同网络的共线重叠，尝试把线段移到相邻通道；
4. 用设备矩形作为 keep-out，增加必要折点，并重新检查路径安全性；
5. 返回 `{ wires, stats }`，其中 `stats` 包含 `movedSegments`、`separatedOverlaps`、`remainingOverlaps`、`affectedWireIds`。

适合处理布局阶段留下的共线重叠和通道拥挤。它不负责节点排布，也不是通用最短路或交叉最小化算法：非正交导线会跳过，端点相邻段保持固定，单次处理的线段数有上限。离线实验使用 `protectManualRoutes: false`，避免手动折点让语料结果不可比；这不是线上默认行为。

### 路线 3：离线评分、候选比较与参数调参

入口为 [`eval-layout-candidates.mjs`](../packages/editor/scripts/eval-layout-candidates.mjs)。它对 `examples/circuit-corpus/*.elecanvs.json` 做确定性比较：

1. 按文件名排序读取语料，原 doc 只读；
2. 对每个命名候选独立运行 `runElkAutoLayout()`；
3. 候选声明 `channel=on` 时，在该候选自己的 ELK 结果上运行 `assignWireTracks()`；
4. 使用编辑器相同的标签几何函数和 `resolveLabelAvoidance()` 处理标签；
5. 用 [`layout-corpus-metrics.mjs`](../packages/editor/scripts/layout-corpus-metrics.mjs) 评分，输出逐图候选、逐候选汇总和逐图最佳组合。

评分器同时被 [`audit-layout-corpus.mjs`](../packages/editor/scripts/audit-layout-corpus.mjs) 复用，不存在第二套交叉/重叠计算。报告 `config.auditBaseline` 携带现有 [`layout-corpus-report.json`](layout-corpus-report.json) 的 DOM 基线 totals，作为历史参考；两种坐标空间不同，不能直接相减计算线上收益。

脚本通过 Vite `createServer({ server: { middlewareMode: true, hmr: false, watch: null } })` 和 `ssrLoadModule()` 加载现有 TS 模块。它**不监听端口、不启动预览服务、不写 IndexedDB、不调用模型**。只有显式传入 `--json` / `--markdown` 才写指定报告文件。

## 2. 运行命令

在仓库根目录执行：

```bash
# 默认：17 份语料 × 13 个内置固定候选
pnpm run eval:layout
node packages/editor/scripts/eval-layout-candidates.mjs

# 只跑 traffic-light，并输出 JSON + Markdown
pnpm run eval:layout --only traffic-light \
  --json /tmp/elecanvs-traffic-light-eval.json \
  --markdown /tmp/elecanvs-traffic-light-eval.md

# 等价直接 Node 入口
node packages/editor/scripts/eval-layout-candidates.mjs \
  --only traffic-light \
  --json /tmp/elecanvs-traffic-light-eval.json \
  --markdown /tmp/elecanvs-traffic-light-eval.md

# 自定义独立候选；--candidates 可重复，传入后替换内置集合
node packages/editor/scripts/eval-layout-candidates.mjs \
  --candidates 'baseline=overlapWeight=1' \
  --candidates 'tuned=edgeEdge=24,overlapWeight=0' \
  --candidates 'channels=edgeEdge=24,channel=on,spacing=16' \
  --candidates 'clear=preset=clear,direction=auto,searchPasses=3,tidyWires=on' \
  --json /tmp/elecanvs-custom-eval.json

# 纯函数与 CLI 负向测试
node --test \
  packages/editor/scripts/eval-layout-candidates.test.mjs \
  packages/editor/scripts/layout-corpus-metrics.test.mjs
```

### 候选语法

```text
--candidates name=option=value,option=value,...
```

| 选项                     | 取值                                                           | 含义                                                          |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------- |
| `edgeEdge`               | 整数 1–1024                                                    | 覆盖 `elk.layered.spacing.edgeEdgeBetweenLayers`，单位文档 px |
| `overlapWeight`          | 整数 0–100                                                     | 候选排序中 `overlapCrossings` 的惩罚权重；不是 ELK 内部权重   |
| `channel`                | `on` / `off`                                                   | 是否在 ELK 后调用通道分轨                                     |
| `spacing`                | 整数 1–64                                                      | 通道间距；只有 `channel=on` 时合法                            |
| `preset`                 | `balanced` / `compact` / `clear` / `power-vertical` / `custom` | 使用对应 ELK 布局预设；其余设置字段可覆盖预设值               |
| `direction`              | `auto` / `horizontal` / `vertical`                             | 布局方向                                                      |
| `nodeSpacing`            | 整数 24–160                                                    | 节点间距                                                      |
| `layerSpacing`           | 整数 40–240                                                    | 层间距                                                        |
| `edgeNodeSpacing`        | 整数 16–160                                                    | 边与节点间距                                                  |
| `edgeEdgeSpacing`        | 整数 8–128                                                     | 边与边间距                                                    |
| `aspectRatio`            | 数字 0.4–4                                                     | 目标长宽比                                                    |
| `thoroughness`           | 整数 1–50                                                      | ELK 搜索强度                                                  |
| `searchPasses`           | 整数 1–3                                                       | 候选搜索/细化轮数                                             |
| `autoPick` / `tidyWires` | `on` / `off`                                                   | 是否多候选择优 / ELK 后是否整理导线                           |

候选名称必须匹配 `^[a-z][a-z0-9-]*$`，且不能重复。空选项、未知选项、重复选项、非数字、越界值、未知 CLI 参数和缺失参数值都会以非零状态退出。

默认内置候选：

- `baseline`；
- `elk-24/44/64/88`；
- `channels-off`（`edgeEdge=24`，明确关闭分轨）；
- `channels-8/12/16/24/32`（`edgeEdge=24` 后分轨）；
- `overlap-weight-0/4`（`edgeEdge=24`，改变候选排序的 overlap 惩罚）。

旧的 `--edge-edge <csv>` / `--track-spacing <csv>` 网格模式仍保留以兼容已有命令，但新实验应优先使用命名候选：网格模式会让 track 候选从“逐图最佳 ELK”开始，固定候选与逐图选择的收益不易归因。

## 3. 评分器契约

### 3.1 几何构建

- 节点来自 `doc.devices` 与 `doc.powerBuses`，使用 IR 的 `x/y/width/height`；
- 设备四角绕中心旋转后取 AABB；任意角度都支持，但 AABB 比真实旋转外形更保守；
- 端口锚点先按 `top/right/bottom/left` 和 `offset` 计算，再绕设备中心旋转；
- 母线没有显式 `ports` 时，按 `conductors` 生成底部端口：单导体居中，多导体在底部 12%–88% 范围内均分，重名加数字后缀；
- 导线路径为“源端口 → vertices → 目标端口”，只作为评分输入构造，不写回源 doc；重复的首尾端点会裁掉；
- 折线按 3 文档 px 采样；
- 标签使用 `getVisibleDeviceLabelKinds()` / `getDeviceLabelRect()`，然后执行与编辑器相同的标签避让；`labelCount` 是实际参与评分的标签框数量。

### 3.2 指标

| 指标                      | 含义                                                                            | 方向         |
| ------------------------- | ------------------------------------------------------------------------------- | ------------ |
| `crossings`               | 采样线段两两求交，排除线段端点；同一对导线按 4 px 网格去重                      | 越低越好     |
| `overlapCrossings`        | 两侧采样点持续接近（co-travel）的交点，用于捕获共线重叠及采样相位差造成的伪重复 | 越低越好     |
| `visualCrossings`         | 非 co-travel 交点按 6 px 网格去重；两条线有相同且非空的 `wire.netId` 时不计入   | 越低越好     |
| `hits`                    | 导线采样点进入非连接设备内部（距边框 3 px）的样本数                             | 越低越好     |
| `endpointHits`            | 导线进入其连接设备内部的采样点数，单独报告                                      | 越低越好     |
| `overlaps`                | 节点 AABB 两两相交的数量                                                        | 越低越好     |
| `labelHits`               | 导线采样点进入可见标签框内部的样本数                                            | 越低越好     |
| `labelOverlaps`           | 可见标签框两两相交的数量                                                        | 越低越好     |
| `spanX` / `spanY`         | 所有节点 AABB 的包围盒尺寸                                                      | 辅助指标     |
| `compactness`             | 节点框总面积 ÷ 节点包围盒面积 × 100%，保留 1 位小数                             | 越高越好     |
| `manhattanFinalFallbacks` | 固定为 `null`，并附原因字符串                                                   | 不可解释为 0 |

`manhattanFinalFallbacks=null` 是刻意的诚实边界：离线入口只执行 ELK 和通道分轨，不创建 X6 Graph/EdgeView，因此无法观测 X6 manhattan 最终回退次数。需要该指标时必须运行浏览器 DOM audit。

### 3.3 排序与汇总

固定候选的主排序键为：

```text
score = visualCrossings + overlapWeight × overlapCrossings
```

依次比较 `score`、`visualCrossings`、`overlapCrossings`、`crossings`、`compactness`（降序）、`spanX × spanY`（升序）、候选 id（自然数字顺序）。因此 `overlapWeight` 改变的是离线候选选择，不修改 ELK 的内部候选选择函数。

`totalsByCandidate` 将同一固定候选应用于全部语料后求和；`bestCandidateId` 是其中的最佳固定候选。`bestTotals` 是逐图分别选择最佳候选后的 oracle 汇总，不代表一个固定配置能在所有图上达到同样结果。

### 3.4 供离线演化器使用

外部演化程序应把本脚本当作黑盒评分器：

1. 只生成合法候选参数，通过重复的 `--candidates name=...` 提交；
2. 为每次评估指定独立 `--json` 路径，读取 `totalsByCandidate`、`bestCandidateId` 和逐图 `results`；
3. 用 `score` 或自行声明的目标函数排序，但不得修改语料或写入编辑器 IR；
4. 保留 Node、pnpm lockfile、elkjs 和语料版本；候选结果只在相同版本内可比；
5. 上线前仍须浏览器 DOM audit，不能把离线 `labelHits=0` 或 `manhattanFinalFallbacks=null` 当作线上证明。

本仓库**尚未接入 OpenEvolve**。以上只是可被演化循环调用的确定性评分契约。

## 4. 2026-12-31 实测

环境：Node v22.23.1，17 份语料，13 个内置候选，共 221 个逐图候选。所有候选的 `overlaps/hits/endpointHits/labelHits/labelOverlaps` 均为 0；`labelCount` 汇总为 260。

| 候选                                                                        | score | crossings | overlapCrossings | visualCrossings |
| --------------------------------------------------------------------------- | ----: | --------: | ---------------: | --------------: |
| `elk-24` / `channels-off` / `channels-8/12/16/24/32` / `overlap-weight-0/4` |    17 |        29 |                0 |              17 |
| `elk-64`                                                                    |    31 |        54 |                0 |              31 |
| `elk-88`                                                                    |    32 |        54 |                0 |              32 |
| `baseline` / `elk-44`                                                       |    33 |        56 |                0 |              33 |

**建议默认候选：`elk-24`。** 它的离线指标与 `channels-off` 及所有 track spacing 完全一致，但配置更简单。`channels-8` 仅因自然数字顺序成为报告中的并列最佳 id，不能据此宣称间距 8 更好。

所有 track 候选的 `movedSegments=0`、`separatedOverlaps=0`、`remainingOverlaps=0`、`affectedWireIds=[]`。当前语料的最佳 ELK 干线没有触发不同网络共线重叠，**分轨收益尚未被本语料证明**。`overlapWeight` 的 0/1/4 也没有改变结果，因为当前离线候选的 `overlapCrossings` 都为 0。

历史 DOM 基线 totals 为 crossings 143、overlapCrossings 94、visualCrossings 40。该基线测量浏览器 SVG 屏幕坐标，包含实际 X6 路由和 DOM 标签；本次离线测量 ELK IR 文档坐标。两者共享指标定义，但坐标空间和路径来源不同，**不能把 143→29 当作线上优化收益**。

### 4.1 2027-01-01 布局设置复评

加入预设、方向、间距、长宽比、搜索轮数与自动择优后，按同一 17 份语料和 13 个内置固定候选重新评测，共 221 个逐图候选。所有候选的 `overlaps/hits/endpointHits/labelHits/labelOverlaps` 仍为 0，`labelCount` 为 260。

| 候选                                                                 | crossings | overlapCrossings | visualCrossings |
| -------------------------------------------------------------------- | --------: | ---------------: | --------------: |
| `elk-64`                                                             |        36 |                2 |              27 |
| `elk-44`                                                             |        40 |                2 |              30 |
| `baseline` / `elk-24` / `elk-88` / `channels-*` / `overlap-weight-*` |        42 |                2 |              31 |

**当前固定候选最优为 `elk-64`，但尚未把它设为产品默认。** 它在这组语料上把 `visualCrossings` 从 31 降到 27；产品默认仍使用 `balanced` 预设，需要更多真实图纸验证后再决定是否调整。逐图最佳组合与 `elk-64` 的总分相同，说明本轮收益主要来自同一固定配置，而不是逐图 oracle 选择。

所有 track 候选仍为 `movedSegments=0`、`separatedOverlaps=0`、`remainingOverlaps=0`，因此本轮无法证明分轨收益。由于 `runElkAutoLayout()` 的搜索语义和候选构造已经变化，本节结果不能与上一节数字直接相减；它只用于同一版本内的候选比较。

## 5. 已知限制

1. **不是 DOM 终验。** 离线不包含 X6 最终路径、视口缩放、自定义符号和文字测量；标签使用同一几何/避让函数，但仍须浏览器审计。
2. **manhattan 回退不可观测。** 该指标固定为 `null`，只能由 DOM audit 提供。
3. **网络口径有限。** 评分只用 `wire.netId` 判断同网络，不调用 `buildNetlist()`；缺少 netId 时，同物理网络可能被计入视觉交叉。track 算法则默认使用 canonical netlist。
4. **旋转采用 AABB。** 非 90° 旋转会扩大评分节点框，可能高估 hits/overlaps。
5. **母线端口可能是推导值。** 无显式端口时按导体生成底部锚点；若实际渲染锚点不同，离线结果会有偏差。
6. **分轨收益尚未验证。** 当前 17 份语料没有触发分轨动作；应补已知共线重叠语料，或把 X6 最终路径通过 `paths` 选项交给分轨后再评分。
7. **参数空间有限。** 默认离线网格仍以 `edgeEdge` 与通道间距为主；预设、方向、长宽比和搜索轮数已可通过命名候选指定，但尚未穷举全部组合。
8. **并列 best id 不是配置推荐。** 应同时查看 `trackStats`、配置复杂度和并列关系；2027-01-01 复评推荐继续验证 `elk-64`，但不应仅凭 17 份语料直接改产品默认。

## 6. 验证记录

2026-12-31 实际执行：

```bash
node --test \
  packages/editor/scripts/eval-layout-candidates.test.mjs \
  packages/editor/scripts/layout-corpus-metrics.test.mjs
node packages/editor/scripts/eval-layout-candidates.mjs \
  --json /tmp/elecanvs-eval-full.json \
  --markdown /tmp/elecanvs-eval-full.md
node packages/editor/scripts/eval-layout-candidates.mjs \
  --json /tmp/elecanvs-eval-repeat.json \
  --markdown /tmp/elecanvs-eval-repeat.md
cmp /tmp/elecanvs-eval-full.json /tmp/elecanvs-eval-repeat.json
cmp /tmp/elecanvs-eval-full.md /tmp/elecanvs-eval-repeat.md
pnpm run docs:verify
```

- 16/16 测试通过，覆盖候选名称/选项解析、坏参数、缺失语料 CLI 非零退出、旋转/母线几何、采样、分轨应用、标签框命中、确定性、JSON/Markdown 结构、报告路径不得写入语料和共享评分器；
- 全量 17 × 13 = 221 个逐图候选成功；
- JSON 与 Markdown 重复运行逐字节一致；
- 报告不写回语料，只写命令指定的 `/tmp` 路径。

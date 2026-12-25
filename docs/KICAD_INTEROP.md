# KiCad 互通指南（原理图导入 · 网表导出）

elecanvs 与 KiCad 之间提供两条实用通道：把 KiCad 6–10 的 `.kicad_sch` 原理图读成 elecanvs 的 IR 继续编辑，或把 elecanvs 图纸导出为 KiCad `eeschema` 可读的 version E 网表（`.net`）用于 PCB 更新与网表对照。两条通道都只读写 `@elecanvs/ir` 的 `ElecanvsDocument`，不引入 KiCad 代码或 GPL 依赖。

| 方向             | 格式                                    | 编辑器入口                                                       | 编程接口                                                        |
| ---------------- | --------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------- |
| KiCad → elecanvs | `.kicad_sch`（KiCad 6–10 S-expression） | 右侧「导入导出」→「导入 JSON / YAML / QET / KiCad」选择文件      | `importKicadSchematic(text, options?)`（`@elecanvs/importers`） |
| elecanvs → KiCad | `.net`（version E 网表）                | 右侧「导入导出」→ 格式按钮「KiCad 网表 (.net)」→「下载当前文件」 | `exportKicadNetlist(doc, options?)`（`@elecanvs/ir`）           |

> 符号库方向（`.kicad_sym` / `.kicad_symdir` → 自定义符号包）见 [SYMBOL_IMPORT.md](SYMBOL_IMPORT.md) 的 KiCad 章节，由 `symbols:import` CLI 批量转换。

## 1. 导入 KiCad 原理图（`.kicad_sch`）

### 1.1 编辑器用法

1. 打开 elecanvs（`pnpm run dev` 或 `pnpm run start`）。
2. 右侧切到「导入导出」，点击「导入 JSON / YAML / QET / KiCad」并选择 `.kicad_sch` 文件。**层次化图纸可一次多选根图与全部子图**：编辑器按 `Sheetfile` 引用自动识别未被引用的根图，其余文件按文件名作为 `sheetFiles` 传入（同名文件取第一个，未使用的文件只做统计；只有 1 个文件时行为不变）。
3. 状态栏报告 `已导入 KiCad 原理图：<标题>（S 张图纸 / N 个符号 / M 根导线 / K 个网络，W 条提示）`；图纸作为新文档载入并自动缩放适配，可继续编辑、ERC、导出与保存为 `.elecanvs` 项目。
4. 导入会创建一条「导入」版本快照（版本历史抽屉可回退）。

### 1.2 支持范围

- **KiCad 6–10** 顶层 `.kicad_sch`（实际用 KiCad 10 demo `pic_programmer`、`ecc83-pp`、`complex_hierarchy` 验证）。
- **编辑器多文件导入**：`packages/editor/src/kicadImportFiles.ts` 的 `planKicadImport` 从多选文件中挑根图并生成 `sheetFiles`；根图候选为「没有被任何已选文件引用」的文件，多候选取引用已选文件最多者（全被引用时取首候选）。
- **层次化图纸**（`sheetFiles`）：`(sheet …)` 符号导入为子图纸块设备（`generic_component`，`meta.kicadSheetFile`），其 `pin` 成为块端口；子图纸内同名 `hierarchical_label` 生成接口设备（`terminal_block`，`meta.sheetInterface` / `interfacePortId` / `parentDeviceId`），并与父图纸 sheet pin 建立跨层连通。每张图纸独立建网（不同页同名标签不跨页合并）；支持多级递归，循环/重复引用只导入一次并告警；缺少 `sheetFiles`、文件解析失败或找不到同名 `hierarchical_label` 时给出提示。
- 嵌入的 `lib_symbols`：`rectangle` / `polyline` / `circle` / `arc` / `bezier` / `text` 等图形只用于包围盒估算；支持多单元（`unit`）、同文件 `(extends …)` 继承、`(power)` 电源符号。同一位号、同一库符号的多个 unit 会合并为一个设备，端口按 pin number 合并并保留 `kicadUnits` 元数据；同位号但不同库符号会保留为独立设备并告警。
- **引脚电气类型**映射到 IR `ElectricalType`；隐藏引脚默认跳过并告警；隐藏电源引脚仍参与电气连通（避免真实 KiCad 10 电源网络丢失）。`#FLG` / `PWR_FLAG` 不按同名电源规则全局短接。
- **位号优先级**：`instances → project → path → reference`（unit 匹配）优先，其次 `property "Reference"`；`#PWR…` 电源符号不生成设备。
- **变换**：镜像语义按 KiCad 实际变换（先旋转，再 `mirror x` 翻转库坐标 Y、`mirror y` 翻转库坐标 X，最后转为画布 Y-down）；坐标按 `scale`（默认 5）从 mm 转为画布像素。
- **连通性**：多段导线、`junction`、T 型分支、中部落点、同名 `label`（local/global/hierarchical）与电源网络用并查集合并；直接脚对脚导线逐根保留，其余引脚用星形拓扑补齐逻辑连通；同一设备不同引脚被短接时生成合法 `Wire` 并告警。
- 导入结束前调用 `validateDocument`，不通过会抛出中文错误，不会载入非法文档。

### 1.3 内置符号映射

当 KiCad 库符号类型匹配且**引脚数与内置端口数一致**时映射到内置符号，否则回退到通用矩形 `functional_module`（设备端口始终来自实际 KiCad 引脚）。

| KiCad 类型       | 内置符号           | 默认尺寸（px） | 端口数 |
| ---------------- | ------------------ | -------------: | -----: |
| `Device:R`       | `resistor`         |          84×56 |      2 |
| `Device:C*`      | `capacitor`        |          84×56 |      2 |
| Switch/Button NO | `pushbutton_no`    |          88×76 |      2 |
| Switch/Button NC | `pushbutton_nc`    |          88×76 |      2 |
| Connector        | `connector_6pin`   |        108×112 |      6 |
| Motor            | `motor`            |         112×92 |      4 |
| Relay coil       | `relay_coil`       |          84×68 |      2 |
| Relay module     | `relay_module`     |        180×168 |      8 |
| Relay module 1CO | `relay_module_1co` |        180×120 |      5 |
| Indicator/LED    | `indicator_lamp`   |          84×68 |      2 |
| Fuse             | `fuse_fu`          |          84×60 |      2 |
| Terminal block   | `terminal_block`   |          88×92 |      5 |

### 1.4 返回结果与 API

```ts
import { readFileSync } from 'node:fs'
import { importKicadSchematic } from '@elecanvs/importers'

const result = importKicadSchematic(readFileSync('pic_programmer.kicad_sch', 'utf8'), {
  title: 'PIC 编程器', // 可选；否则取 title_block.title，再否则“KiCad 导入图纸”
  id: 'kicad-pic-programmer', // 可选；默认 kicad_<时间戳>
  scale: 5, // 可选；mm → 画布 px，默认 5
  sheetFiles: {
    // 可选：层次化子图纸源码，键为 Sheetfile 属性值（或文件名）
    'sub/power.kicad_sch': readFileSync('sub/power.kicad_sch', 'utf8'),
  },
})
// result.document: ElecanvsDocument（已通过 validateDocument）
// result.stats: { symbols, wires, labels, nets, powerSymbols, skipped, buses, busEntries, busMembers, busEntryLinks }
// result.warnings: string[]（中文提示，含被忽略的图元统计）
```

- `stats.symbols` 统计放置的符号数（**含电源符号**）；`stats.wires` 统计原始导线段数；IR 中设备数不含电源符号、导线会合并/规范化，所以画布状态栏的设备/导线数可能小于这两个值（例如 3 个符号（含 GND）/ 2 段导线 → 设备 2 / 导线 1）。
- 跳过的不支持图元会聚合为一条警告，例如 `已忽略不支持的图纸图元：no_connect×1、text×1、polyline×1`。

### 1.5 已知边界

- 层次化图纸需调用方提供 `sheetFiles`（编辑器可一次多选根图与子图，`dsh` 工具 `elecanvs_import_kicad` 用 `sheetPaths` 传入子图纸相对路径，最多 32 个）；sheet pin 只按同名 `hierarchical_label` 建立接口（不展开总线成员）；同名 local/global label 不跨页合并；子图纸外观为简化功能符号。
- `bus` 只记录几何并参与边界计算（`stats.buses`），**不并入电气连通**（KiCad 的总线是一束网络）；`bus_entry` 按 `(at)` + `(size)` 的两点线段参与连通（`stats.busEntries`），把两端导线合并到同一网络。落在总线上的**向量总线标签**（`D[0..7]`、`DATA[7..0]`）按 KiCad 语义展开为成员网络 `D0…D7`（`stats.busMembers`，单条总线最多 256 个成员；组总线 `{A B}`、总线别名不展开），成员网络通过导线上的同名标签连接；`bus_entry` 一端落在总线上、另一端导线带成员标签时归属到该成员（`stats.busEntryLinks`），找不到匹配成员时给出中文警告且不归属。总线标签本身不生成网络，也不计入「未落在任何导线」的警告；同名网络标签仍按名称合并。
- `no_connect`、`text`、顶层图形只计数并告警，不保留；`extends` 仅支持同文件继承。
- 图形只用于尺寸估算，导入后的外观是 elecanvs 内置功能符号 / 通用矩形，不精确保留 KiCad 原始绘制细节。
- 多项目 `instances` 取第一个 unit 匹配的 path，不按项目名精确选择。

## 2. 导出 KiCad 网表（`.net`）

### 2.1 编辑器用法

右侧「导入导出」→ 格式按钮「KiCad 网表 (.net)」→ 预览区即时显示 S-expression →「下载当前文件」得到 `<doc.id>.net`（多页时可先选导出范围：全部图纸或指定页）。英文界面按钮为 `KiCad netlist (.net)`。

### 2.2 输出与语义

- 生成 KiCad 6/7/8 `eeschema` 可读取的 **version E** 网表（`(export (version "E") …)`）。
- 网络直接复用 `buildNetlist`：导线、端子排 `bridges`（含短接组）与跨层 `subdiagram` 端口绑定都与其他导出器一致。
- 网络按名称自然排序，`code` 从 1 连续递增；节点按 ref、pin 排序；重复位号按设备 id 顺序追加 `_2`、`_3`。
- 有电气端口的 `PowerBus` 会作为元件导出（保证网络节点引用可解析）；无端口母线、annotation 与无端口设备跳过；仅含已跳过端口的网络不输出。
- 引脚类型映射：`power_pos`/`ac_phase` → `power_out`；`power_neg`/`ac_neutral`/`ground` → `power_in`；`signal_io`/`can_h`/`can_l`/`ethercat`/`rs485` → `bidirectional`；其余 → `passive`。`pin` 优先 `pinNumber ?? port.id`，空标签或 `~` 的 pinfunction 回退为 `pin`。
- 封装取 `device.meta.footprint`（未配置时为空字符串）；`tstamps` 由设备 id 的 SHA-256 派生，固定 `options.date` 时输出逐字节稳定。
- 多页文档按 `doc.sheets` 层级输出多个 `(sheet (number …) (name …) (tstamps …))`：首个根为 `/` 与 `/`，子层为 `父路径 + name + "/"` 与 `父 tstamps + <sheet uuid>/`（uuid 由 sheet id 的 SHA-256 派生），其余根为 `/<name>/` 与 `/<uuid>/`；`number` 取 `folioNumber`，缺省用先序遍历序号。每个元件的 `Sheetname` / `Sheetfile` / `sheetpath` 取自其 `sheetId`，`Sheetfile` 优先用父块设备的 `meta.kicadSheetFile`，否则 `<sheet.id>.kicad_sch`。仅有一张 sheet 时保持旧的 `/` 输出逐字节不变。

```ts
import { exportKicadNetlist } from '@elecanvs/ir'

const text = exportKicadNetlist(doc, {
  source: 'elecanvs', // 默认 elecanvs
  date: '2026-12-24', // 默认当天日期；固定后输出可复现
  tool: 'elecanvs 0.3.0', // 默认 elecanvs 0.3.0
})
```

### 2.3 已知边界

- 不生成外层 `.kicad_sch` 图纸文件；多页文档只通过 `sheet` 表与 `sheetpath` 表达层级（`bus` 成员不展开）。
- 不导出图形、布局、线束物理属性；未配置 `meta.footprint` 时封装为空。
- 与 `buildNetlist` 一致，孤立端口也会形成单节点网络。

## 3. 验证

| 检查                                                                  | 命令                                                                        | 结果                             |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------- |
| 导入器单元测试（22 项 KiCad 专项、6 项层次化、11 项 QET）             | `pnpm --filter @elecanvs/importers test`                                    | 50/50 通过（含 golden fixtures） |
| 网表导出单元测试（15 项）                                             | `pnpm --filter @elecanvs/ir test`                                           | 242/242 通过                     |
| 无头 Chrome 交互核验（94 符号 / 7 模板 / 导入 / 网表下载 / 英文界面） | `cd packages/editor && node scripts/verify-kicad.mjs`（需 preview 在 4173） | 23/23 通过                       |
| 编辑器多文件规划单测（11 项）                                         | `pnpm --filter @elecanvs/editor test`                                       | `kicadImportFiles.test.ts` 通过  |
| Playwright E2E                                                        | `env -u CI pnpm run test:e2e`                                               | 99/99 通过                       |

**真实 KiCad 10 demo 文件 smoke**（文件来自 KiCad 官方仓库 demos，仅本地测试，未纳入本仓库）：

| 文件                          | 设备 | 网络 | 导线 | warnings | `validateDocument` |
| ----------------------------- | ---: | ---: | ---: | -------: | ------------------ |
| `pic_programmer.kicad_sch`    |   59 |   32 |   58 |        4 | valid              |
| `ecc83-pp.kicad_sch`          |   17 |    9 |   19 |        2 | valid              |
| `complex_hierarchy.kicad_sch` |   10 |    6 |   17 |        2 | valid              |

位号示例：`J1, U2, R1, R2, D2, D3, U2, R3`（pic_programmer）；`R1, R2, R4, R3, C2, P1, P2, P3`（ecc83-pp）。警告为未支持图元（`no_connect`/`text`/`polyline`）、同名网络择名，以及多单元符号中无可见引脚的单元（如 `pic_programmer` 的 6 个电源/标记单元）。

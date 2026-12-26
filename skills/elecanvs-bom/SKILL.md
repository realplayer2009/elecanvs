---
name: elecanvs-bom
description: 用 elecanvs 生成、解读和核对 BOM，审计元件型号、规格、制造商、额定参数、关联位号组与采购分组，并按用户提供的工程事实补全元件选型信息。适用于 BOM CSV、物料清单、选型、额定电压/电流、线圈电压、触点容量、防护等级和制造商字段。
license: MIT
---

# elecanvs-bom：BOM、选型与采购信息核对

## 何时使用

- 用户要生成或解读 BOM CSV、物料清单、采购清单、元件数量或位号分组。
- 用户要按型号、规格、制造商核对元件，或检查 `spec`、`manufacturer`、`crossRefGroup` 与 `Device.meta` 选型字段。
- 用户已提供负载、电压、电流、线圈电压、触点容量、安装方式等事实，要求整理选型候选或补全 IR。
- 用户要解释 BOM 与图纸设备是否一致、为什么同型号元件没有合并、哪些采购字段缺失。

不要用于：

- 只做 KiCad/WireViz/QET/DXF 格式转换：优先 `elecanvs-interchange`。
- 只查短路、悬空、CT、CAN 或线号规则：优先 `elecanvs-erc`。
- 用户没有给出负载、额定值或现场条件，却要求直接确定真实型号：先澄清，不编造选型。

## 铁律

1. **BOM 是报告，不是新事实源**：工程数据仍在 `.elecanvs.json`；不得只改 CSV 后宣称图纸已更新。
2. **先读后改**：先 `elecanvs_summary`，必要时 `elecanvs_explain_device` 和读取 IR 中的 `Device.meta`，确认真实设备 id、位号与现有字段。
3. **不猜工程参数**：型号、制造商、额定值、线径、保护配合和替代料必须来自用户或真实文档；缺失时列出待确认项。
4. **最小补丁**：只更新目标设备的 `spec`、`manufacturer`、`crossRefGroup` 或已确认的 `meta` 字段；先 `elecanvs_apply_patch(write:false)` 预览。
5. **确认后写入**：展示 diff、受影响位号和 ERC 计数，用户确认后用最新 hash/revision 写入，再 `elecanvs_validate` + `elecanvs_erc`。
6. **保护分组语义**：BOM 按 `symbolId + spec + manufacturer` 分组；改任一字段可能拆行或并行，必须复核数量与位号列表。
7. **说明导出边界**：当前 BOM CSV 只有序号、名称、符号类型、型号/规格、厂商、数量、位号列表；12 项元件参数不会全部进入 CSV。

## 工具与字段

| 任务           | 工具                                                             | 要点                                                  |
| -------------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| 读取图纸概况   | `elecanvs_summary`                                               | 确认文档、设备数量、图纸范围与真实位号                |
| 解释设备与连接 | `elecanvs_explain_device`                                        | 返回符号、规格、位置和引脚连接；不保证返回全部 `meta` |
| 查符号候选     | `elecanvs_search_symbols`                                        | 只确认符号存在与端口，不把符号名当真实采购型号        |
| 导出 BOM       | dsh `elecanvs_export_bom`；MCP `elecanvs_export({format:"bom"})` | dsh 返回 CSV 文本；MCP 传 `outPath` 才落盘            |
| 修改选型字段   | `elecanvs_apply_patch`                                           | 用 `update_device`，默认预览；写回需最新并发值        |
| 复核           | `elecanvs_validate`、`elecanvs_erc`                              | 写入后重跑；BOM 正确不等于电气设计正确                |

元件参数字段以 `docs/USER_GUIDE.md` 与 IR 为准：

| 字段                           | 存储位置                                                   |
| ------------------------------ | ---------------------------------------------------------- |
| 制造商                         | `Device.manufacturer`                                      |
| 关联位号组                     | `Device.crossRefGroup`                                     |
| 额定电压 / 电流 / 功率         | `Device.meta.ratedVoltage` / `ratedCurrent` / `ratedPower` |
| 线圈电压 / 触点容量 / 极数     | `Device.meta.coilVoltage` / `contactRating` / `poles`      |
| 防护等级 / 工作温度 / 安装方式 | `Device.meta.ipRating` / `operatingTemp` / `mounting`      |
| 备注                           | `Device.meta.notes`                                        |

`elecanvs_explain_device` 当前主要返回符号、规格、位置和引脚连接，不保证展示全部 `meta`。需要核对 12 项参数时，读取目标 IR 的对应设备对象，或使用编辑器属性面板；不要根据 BOM CSV 缺列推断字段不存在。

## 标准流程

1. **确定范围**：`elecanvs_summary` 读取文档，确认是整图 BOM、指定设备还是指定图纸页。完成标准：目标文件与设备范围明确。
2. **建立基线**：需要修改时先 `elecanvs_validate` + `elecanvs_erc`；只导出时至少确认文档可读。完成标准：已有问题与本次选型变更分开记录。
3. **读取设备事实**：用 `elecanvs_explain_device` 查位号、符号、规格和连接；对 `meta` 字段读取 IR 或编辑器属性。完成标准：每个目标设备使用真实 id，不靠标签猜对象。
4. **生成或解读 BOM**：dsh 调 `elecanvs_export_bom`，MCP 调 `elecanvs_export({path,format:"bom"})`。完成标准：数量、位号列表、分组键和缺失字段已核对。
5. **整理选型缺口**：列出必须由用户确认的负载、电压、电流、线圈电压、触点容量、极数、防护等级、温度、安装方式和替代料约束。完成标准：不把工程惯例当作用户设计值。
6. **构造最小 ops**：仅对已确认字段使用 `update_device`；涉及 `spec`、`manufacturer` 时预期 BOM 分组可能变化。完成标准：ops 只包含目标设备和已确认字段。
7. **预览与确认**：`elecanvs_apply_patch(write:false)`，展示 diff、BOM 分组影响和 ERC 计数；用户确认后带最新 hash/revision 写入。完成标准：预览与意图一致，未覆盖并发修改。
8. **复核与交付**：重新 `elecanvs_validate` + `elecanvs_erc`，再次导出 BOM 核对；报告输出路径、数量变化、剩余告警与待确认项。完成标准：CSV 与 IR 一致，未宣称 ERC 通过等于可采购或可送电。

## BOM 解读要点

- 分组键是 `symbolId || spec || manufacturer`；`spec` 或制造商不同会拆成多行，即使符号相同。
- `dc_bus_pos`、`dc_bus_neg`、`ground_symbol` 不进入 BOM；这是导出器规则，不代表这些对象不存在。
- 数量是分组内设备数，位号列表按文档顺序用 `/` 连接；核对时不要只比较总行数。
- BOM CSV 不包含额定电流、线圈电压、触点容量等全部 `meta` 字段；这些需回到 IR 或编辑器核对。
- 同一物理设备的线圈与触点可能用 `crossRefGroup` 关联，但 BOM 不按该字段合并。

## 常见错误

| 错误                                     | 下一步                                         |
| ---------------------------------------- | ---------------------------------------------- |
| 把 BOM CSV 当源文件直接改                | 回到 IR，用 `elecanvs_apply_patch` 修改设备    |
| 仅凭符号名称确定采购型号                 | 向用户索要负载、额定值、制造商限制和替代料要求 |
| 改 `spec` 后不复查分组                   | 重新导出 BOM，核对拆行/并行、数量和位号        |
| 认为 `explain_device` 会返回全部选型字段 | 读取 IR 的 `Device.meta` 或使用编辑器属性面板  |
| 用 `allowErcErrors:true` 绕过电气错误    | 先修复根因；只有用户明确授权才记录风险后放行   |
| 覆盖已有 BOM 文件                        | 换新路径，或明确确认后使用 `overwrite:true`    |

## 验证清单

- [ ] 目标文档、设备范围和 BOM 分组键已确认。
- [ ] 所有型号、制造商和额定值来自用户或真实文档。
- [ ] 需要时已读取 `Device.meta`，未把 CSV 缺列误判为字段缺失。
- [ ] 补丁只修改已确认字段，预览 diff 与 BOM 分组影响一致。
- [ ] 写入使用最新 hash/revision，写入后 validate/erc 已重跑。
- [ ] 最终 BOM 的数量、位号列表与 IR 一致。
- [ ] 交付包含剩余告警、选型待确认项和导出格式限制。

更多工具参数见 [工具速查](../elecanvs/references/tools.md)，补丁形状见 [IR 与补丁](../elecanvs/references/ir-and-patches.md)。

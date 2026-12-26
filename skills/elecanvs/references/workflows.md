# elecanvs 端到端工作流

以下配方使用仓库真实示例。示例含预置 ERC 问题，适合学习定位与复核，不应直接当作施工图。

## 1. 审查并修正 10kV 示例的 CT 二次回路

文件：`examples/10kv-secondary.elecanvs.json`。

1. 读取：`elecanvs_summary` + `elecanvs_validate`。
2. 审查：`elecanvs_erc`，记录 `WARN_CT_UNGROUNDED` 等基线。
3. 定位：`explain_device(path,"TA1")`；从 `ct_s2` 执行 `trace`，检查真实网络是否可达 `ground_symbol`。
4. 设计：根据用户提供的接地位置、端子类型、导线规格构造最小补丁；不要直接套用本文件的示意值。
5. 预览：`apply_patch(write:false)`，检查 diff 和 ERC 计数。
6. 确认后写入，重跑 validate/erc；汇报剩余 warning/info。

学习点：`WARN_CT_OPEN_CIRCUIT` 与 `WARN_CT_UNGROUNDED` 不同；前者查引脚是否有线，后者查真实接地网络。规则详见 [IR 与补丁](ir-and-patches.md)。

## 2. 修正机器人示例的 CAN 终端电阻

文件：`examples/robotics-harness.elecanvs.json`。

1. `summary` 确认设备与 CAN 网络；`erc` 找到 `WARN_CAN_NO_TERMINATION`。
2. 对 `rw10`（CAN_H）和 `rw11`（CAN_L）执行 `trace`，确认网络上没有 `can_terminator`。
3. `search_symbols({query:"CAN 终端电阻"})`，确认真实符号 id 与 H/L 端口。
4. 询问用户终端位置、数量、阻值和封装；根据总线拓扑创建两个真实终端设备并连到 CAN_H/CAN_L。
5. 预览补丁；确认后写入；重跑 erc，并用 trace 核对新增终端在网络中。
6. 若用户说明是单端 CAN，保留并解释 `INFO_CAN_SINGLE_TERMINATION`，不要强凑两端。

学习点：0/1/2/>2 个终端分别对应 warning/info/正常/warning；规则统计的是网络中的真实 `can_terminator` 设备，不是文字标签。

## 3. 从模板新建控制图并审查端子排

1. MCP：`elecanvs_create({outPath:"drawings/new-vfd.elecanvs.json",template:"vfd-cabinet"})`；CLI 使用 `create` 子命令。
2. `summary` + `validate`，确认真实设备 id、端口和图纸范围。
3. `terminal_list` 找端子排；`terminal_inspect` 读孔位、 bridges 和 shortingGroups；`terminal_check` 记录基线。
4. 按真实设计设置短接，例如预览 `terminal_shorting({path,strip,action:"set",text:"3-4-5",write:false})`。
5. 展示组数、桥数、保留旧桥和 ERC 计数；用户确认后写入。
6. `terminal_check` + `erc` + 关键端口 trace。
7. 用 dsh `terminal_export` 输出 SVG/CSV，或从 MCP 导出 BOM/wirelist。

学习点：MCP v1 可创建图和做短接，但创建/配置/追加/重编号/渲染导出端子排需 dsh 或编辑器；不要假装 MCP 有这些工具。

## 4. 把 KiCad 层次化原理图迁入新 IR

1. 确认 KiCad 版本、根图和子图列表；不直接覆盖现有 elecanvs 文件。
2. dsh：`elecanvs_import_kicad({kicadPath,outPath,sheetPaths})`，最多 32 个子图；MCP v1 只用 `inputPath`，不能处理 `sheetPaths`。
3. 不传 outPath 时先查看内存导入结果与 warnings。
4. 写入新文件后 `summary`/`validate`/`erc`；重点检查：
   - 未知符号回退 `generic_component` 的引脚类型；
   - 跨层端口与标签；
   - `bus` 几何不参与连通；
   - `bus_entry`、成员网络和告警。
5. 对关键设备 `explain_device`，对关键路径 `trace`；列出保真损失。
6. 需要时再导出 BOM/wirelist/KiCad `.net`，明确 `.net` 不是 `.kicad_sch`。

学习点：转换成功不等于电气等价；层次化、总线和未知符号必须按 `docs/KICAD_INTEROP.md` 的边界复核。

## 5. 只改线号的受控批处理

1. `summary` 导出受影响导线清单，核对 label、netId、端点和占用情况。
2. 用 `rename_wire_label` 构造最小 ops；不要用 `update_wire` 去猜其他字段。
3. `apply_patch(write:false)`，逐项检查 diff；同一网络可一致，不同网络不得误用同一线号。
4. 确认后带最新 hash/revision 写入；重跑 erc，关注 `WARN_DUPLICATE_WIRE_LABEL` 与 `INFO_UNASSIGNED_NET`。
5. 导出新 wirelist 作为核对报告，不覆盖旧报告。

学习点：`rename_wire_label` 只改显示线号，不合并/拆分网络；`WARN_DUPLICATE_WIRE_LABEL` 关心的是跨网络重复。

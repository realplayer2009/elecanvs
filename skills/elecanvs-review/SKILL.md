---
name: elecanvs-review
description: 用 elecanvs 对电气接线图、原理图、机器人线束、端子排和导入/修改结果做整体审图与变更复核，覆盖结构校验、ERC、关键路径追踪、设备引脚、跨页引用、端子校核和 BOM 一致性。适用于“审图”“审查这张图”“修改后复核”“导入后检查”和交付前质量检查。
license: MIT
---

# elecanvs-review：整体审图与变更复核

## 何时使用

- 用户说“审图”“审查这张图”“看看有没有问题”“修改后复核”“导入后检查”“交付前检查”。
- 变更范围涉及设备、导线、线号、跨页引用、端子短接或导入结果，需要确认没有意外副作用。
- 用户要一份按严重级排序、含证据和待确认项的审图报告，而不只是运行某一条 ERC 规则。

不要用于：

- 用户明确要求执行 ERC 并修复特定规则码：优先 `elecanvs-erc`。
- 用户只要求端子排短接或导出：优先 `elecanvs-terminals`。
- 用户只要求 BOM 选型或采购字段核对：优先 `elecanvs-bom`。
- 用户只要求格式转换：优先 `elecanvs-interchange`。

## 铁律

1. **先定义审查范围**：确认文件、图纸页、变更前后版本和用户关心的风险；范围不清先澄清。
2. **只读优先**：审图本身不修改 IR。发现需要修复时，给出证据和最小建议，另经用户确认后走对应专项技能。
3. **结构、规则、连通分开**：`elecanvs_validate` 管 schema/完整性，`elecanvs_erc` 管确定性规则，`elecanvs_trace` 管真实电气连通；三者不能互相替代。
4. **用真实对象举证**：每个发现记录设备位号/id、端口、导线 id、图纸页和 issue code；不得只写“图有问题”。
5. **不编造工程结论**：ERC 通过不代表符合全部规范、保护配合正确或可安全送电；选型、接地、线径和现场接线需人工确认。
6. **变更复核比较前后**：至少确认预期对象变化、非目标对象未变、关键路径仍连通、ERC 未新增 error。
7. **破坏性修复另确认**：删除设备/导线、清空短接、覆盖文件或放行 ERC error 不属于只读审图，必须单独确认。

## 审查矩阵

| 维度       | 工具                                                                      | 重点                                                 |
| ---------- | ------------------------------------------------------------------------- | ---------------------------------------------------- |
| 文档结构   | `elecanvs_summary`、`elecanvs_validate`                                   | schema、必填字段、页码、引用、端点和禁用端口         |
| 电气规则   | `elecanvs_erc`                                                            | error/warning/info、规则码、涉及设备与导线           |
| 真实连通   | `elecanvs_trace`                                                          | 导线、端子桥、跨层绑定形成的实际路径；不只看 `netId` |
| 设备引脚   | `elecanvs_explain_device`                                                 | 引脚角色、可选/停用状态、连接对端和悬空候选          |
| 端子排     | `terminal_list`、`terminal_inspect`、`terminal_check`                     | 两侧接线、桥接、短接组、压接数量和端子类型           |
| BOM 一致性 | `elecanvs_export_bom`、`elecanvs_explain_device`                          | 型号/规格/制造商、数量、位号列表与设备对象是否一致   |
| 导入结果   | `elecanvs_summary`、`elecanvs_validate`、`elecanvs_erc`、`elecanvs_trace` | warnings、符号回退、跨页/总线/标签保真损失           |

## 标准流程

1. **确认审查输入**：记录目标路径、页范围、用户关注的变更或风险。完成标准：能说明“审什么、和什么比、审到什么程度”。
2. **读取结构基线**：`elecanvs_summary` + `elecanvs_validate`，记录设备/导线/网络数量、图纸树和完整性问题。完成标准：结构问题与电气规则问题分开列出。
3. **运行 ERC**：`elecanvs_erc`，按 severity 和 code 分类，保留 info。完成标准：每个 error/warning 有对象定位，未把 total 下降当唯一成功标准。
4. **抽查关键路径**：对用户指定路径或高风险设备使用 `elecanvs_trace`；对引脚使用 `elecanvs_explain_device`。完成标准：关键连接有真实 hops/wireIds 证据，跨页与端子桥已考虑。
5. **专项校核**：涉及端子时运行 `terminal_list` / `terminal_inspect` / `terminal_check`；涉及 BOM 时运行 `elecanvs_export_bom` 并抽查设备字段。完成标准：专项结果与整体 ERC 不矛盾。
6. **变更对比**：若有修改前版本或补丁 diff，核对预期变化、非目标对象、关键路径和 ERC 回归。完成标准：能指出哪些是本次引入、哪些是预置问题。
7. **形成报告**：按 blocker/error、warning、info、待确认工程事实分组；每项含位置、证据、影响和建议。完成标准：用户能据此决定修复、补充资料或人工签核。
8. **只读交付**：报告审查范围、工具结果、剩余风险和未执行修改；需要修复时另走确认流程。完成标准：未在审图过程中静默写文件。

## 场景配方

### 修改线号后复核

1. `elecanvs_summary` 确认目标导线和所在网络。
2. `elecanvs_validate` + `elecanvs_erc` 记录基线。
3. `elecanvs_trace` 核对源/目标端口仍在同一真实路径。
4. 若有修改前 diff，确认只有目标 `label` 变化，`netId`、端点和连接未变。
5. 报告 `WARN_DUPLICATE_WIRE_LABEL`、`INFO_UNASSIGNED_NET` 等前后变化。

### 导入后复核

1. `elecanvs_summary` 比较设备、导线、页数统计。
2. `elecanvs_validate` + `elecanvs_erc` 检查结构和新规则问题。
3. 对未知符号回退设备使用 `elecanvs_explain_device`，核对引脚电气类型。
4. 对跨页、总线、标签关键路径使用 `elecanvs_trace`；`bus` 几何本身不证明连通。
5. 逐项列出导入 warnings 与保真损失，不把“导入成功”当“电气等价”。

### 端子短接后复核

1. `terminal_list` 确认真实 strip，`terminal_inspect` 读取 bridges/shortingGroups。
2. `terminal_check` 检查跨网络桥、单侧接线、压接数量和端子类型。
3. `elecanvs_trace` 核对被短接端口合并、非目标侧未被误合并。
4. `elecanvs_erc` 复核整体规则；报告保留的旧桥和剩余 warning。

## 报告格式

```text
审查范围：<文件、页、变更基线>
结论：<通过 / 有问题 / 资料不足>
错误：<code | 设备/端口/导线/页 | 证据 | 建议>
警告：<code | 设备/端口/导线/页 | 证据 | 建议>
提示：<info 与解释>
待确认：<接地、线径、额定值、现场接线、规范符合性>
本次未修改文件。
```

## 常见错误

| 错误                                | 下一步                                            |
| ----------------------------------- | ------------------------------------------------- |
| 只运行 ERC 就宣称完成审图           | 补结构校验、关键路径和专项校核                    |
| 只看 `netId` 判断连通               | 用 `elecanvs_trace` 检查真实导线、桥和跨层绑定    |
| 把 warning 全部当 error 或忽略 info | 保留 severity，解释工程影响和待确认项             |
| 审图时直接修复并写入                | 先输出证据和建议，另经用户确认                    |
| 导入后不查回退符号引脚              | `elecanvs_explain_device` + `elecanvs_trace` 抽查 |
| 只比较 ERC total                    | 对比 code、severity、对象和关键路径               |

## 验证清单

- [ ] 审查文件、页范围、用户关注的变更和基线已确认。
- [ ] summary/validate/erc 均已运行，问题按 severity 与 code 分类。
- [ ] 关键路径有 trace 证据，关键设备有 explain 证据。
- [ ] 涉及端子、BOM 或导入时已完成对应专项抽查。
- [ ] 每个发现含对象位置、证据、影响和建议。
- [ ] 已区分预置问题与本次变更引入的问题。
- [ ] 未在只读审图中静默修改文件。
- [ ] 交付明确 ERC 通过不等于工程安全或规范合规。

更多工具参数见 [工具速查](../elecanvs/references/tools.md)，ERC code 见 [IR 与补丁](../elecanvs/references/ir-and-patches.md)。

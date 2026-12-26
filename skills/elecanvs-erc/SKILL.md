---
name: elecanvs-erc
description: 用 elecanvs 运行和复核 ERC（电气规则检查），定位并最小修复短路、悬空引脚、线号重复、CT 二次回路开路或未接地、CAN 终端电阻缺失等问题。适用于修改接线图后的 ERC 审查、问题解释和修复闭环。
license: MIT
---

# elecanvs-erc：电气规则检查与修复闭环

## 何时使用

- 用户要求跑 ERC、电气规则检查、复核、查短路/悬空/线号重复。
- 图中出现 `ERR_DC_SHORT`、`WARN_CT_OPEN_CIRCUIT`、`WARN_CT_UNGROUNDED`、`WARN_DANGLING_PIN`、`WARN_CAN_NO_TERMINATION` 等。
- 修改导线、端子短接、跨页引用、设备引脚后需要回归检查。

## 铁律

- ERC 是发现问题的工具，不是“必须清零”的按钮。不得为清零删除真实负载、删掉 CT 回路、伪造 ground_symbol 或把普通引脚改为 optional。
- warning 不阻断普通写入，但必须在交付中说明；error 默认阻断写入。
- 先读图和追踪真实连接，再提出修复。`netId` 相同不代表导线实际连通。
- 修复只使用最小原子补丁，先预览、经用户确认、写入、重跑 ERC。
- 工程规范、接线正确性、屏蔽/接地/线径选型仍需持证电气工程师确认。

## 闭环步骤

1. **读取与确认范围**：`summary` + `validate`，确定文档、root、页码、设备和修改目标。
2. **分类**：`elecanvs_erc`。MCP 按 issue 的 `severity` 分 error/warning/info；dsh 返回 `total/errors/warnings/issues`，info 保留在 `issues`。
3. **逐项定位**：
   - `explain_device(path,device)`：读设备、引脚、电气类型与可选状态。
   - `trace(path,from,port?,to?)`：看两端口真实 hops、wireIds、netIds；用于短路、悬空、CT、CAN 网络定位。
   - 端子问题配合 `terminal_inspect` / `terminal_check`。
4. **解释根因**：区分“图面漏画”“实际设计待确认”“模型角色标注缺失”“规则误报候选”。记录设备、端口、导线 id 和 issue code。
5. **构造最小 ops**：优先补真实连接、补真实设备、修正引脚角色；不重排整张图。线号专用 `rename_wire_label`。
6. **预览**：`apply_patch(write:false)`，展示 diff、issues 和 ERC 计数。多问题可按依赖分批，但每批都要预览。
7. **写入**：用户确认后用最新 hash/revision；有 ERC error 时仍默认阻断。
8. **重跑**：validate + erc + 对关键路径 trace。比较修复前后 code/数量，不得只看 total 下降。
9. **交付**：列出已修复、剩余 warning/info、需用户确认的工程事实、导出的报告路径（如需）。

## 场景 A：CT 二次回路开路或未接地

真实 code：`WARN_CT_OPEN_CIRCUIT`、`WARN_CT_UNGROUNDED`。

1. 用 `explain_device` 确认它是 `ct_secondary`，且存在 `ct_s1/ct_s2` 引脚。
2. `trace` 从 `ct_s1` 和 `ct_s2` 分别查真实连接。
3. 若任一引脚无导线：这是开路候选。确认实际电流互感器二次侧、保护/测量装置、试验端子与接地方式后，再补真实导线/设备。
4. 若两侧有导线但 `ct_s2` 网络没有 `ground_symbol`：确认规范要求的接地点后，添加真实接地符号与导线。
5. 不把 CT 端子改成 ground，不用无关电源符号“骗过”接地检查；不要把未接的试验脚直接短接。

必须问人：现场互感器型号、极性、额定变比、二次负载、接地点位置、是否允许开路运行。没有这些事实时只报告，不补画。

## 场景 B：悬空引脚

真实 code：`WARN_DANGLING_PIN`。

1. `explain_device` 检查引脚 `optional`、是否 `single_endpoint`、是否 ground；这些情况下规则不会报悬空。
2. `trace` 查该引脚没有实际导线，且没有有效跨页绑定。
3. 对照原理图/接线表判断：应接线、明确备用、跨页连接还是引脚角色标错。
4. 应接线：补到真实端口的导线；明确备用：由用户决定是否设 `optional:true`；跨页：补齐引用、bindings 和子页端口设备。
5. 不得通过禁用引脚、删设备或改 optional 来隐藏真实漏接线。

必须问人：备用脚策略、跨页信号定义、现场是否已接线。

## 场景 C：CAN 终端电阻缺失或过多

真实 code：`WARN_CAN_NO_TERMINATION`、`WARN_CAN_EXCESS_TERMINATION`、`INFO_CAN_SINGLE_TERMINATION`。

1. 用 `trace` 从 CAN_H/CAN_L 看整条网络，检查所有 `can_terminator` 设备。
2. 0 个终端：warning。确认总线拓扑和两端设备后，补真实 120Ω 终端符号及 H/L 连接。
3. 1 个终端：info。可能是单端 CAN，也可能是漏画另一端；必须询问拓扑。
4. 2 个终端：正常；超过 2 个：warning，检查是否重复绘制、桥接或实际设计确实存在第三端。
5. 不得仅靠改 netId 或添加无连接设备让计数变化；检查真实导线和符号角色。

必须问人：CAN 拓扑、两端位置、终端电阻阻值/封装、是否中继器。典型两端 120Ω 是工程惯例，不替代用户设计值。

## 其他高频问题

| code | 处理重点 |
| --- | --- |
| `ERR_INVALID_ENDPOINT` | 检查端点的 deviceId/portId、两端 netId、缺失字段；不能只改 label |
| `ERR_DC_SHORT` | trace 两侧网络与导线，确认真实正负极是否被误接；不删除告警对象 |
| `WARN_DUPLICATE_WIRE_LABEL` | 同一 label 跨不同 netId；先确认是否同一等电位网络，再决定改线号或修网络 |
| `ERR_SHEET_CYCLE` / `ERR_BROKEN_CHILD_SHEET` | 修图纸层级和 childSheet 引用 |
| `WARN_REFERENCE_TARGET_SHEET` / `WARN_UNBOUND_SHEET_PORT` | 补齐跨页引用、bindings、子页端口设备 |
| `INFO_UNASSIGNED_NET` | 明确网络归属后 upsert_net/update_wire；不是连通性错误 |
| `TERM_MIXED_NETS` / `TERM_INVALID_BRIDGE` | 用端子检查定位跨网络桥；真实短接设计需人工确认 |

完整规则与对象结构见 [IR 与补丁](../elecanvs/references/ir-and-patches.md)，工具参数见 [工具速查](../elecanvs/references/tools.md)。

## 何时必须问人

- 需要决定真实电气连接、接地位置、CT 二次安全、线径/额定值、终端电阻数量。
- 修复要删除已有连接、覆盖文件、清空短接或让 ERC error 放行。
- 规则描述与现场/图纸冲突，或疑似误报但没有足够模型信息。
- 任何涉及送电安全、保护配合、绝缘或标准符合性的结论。

## 验证清单

- [ ] 已记录修复前 ERC 的 code、严重级、设备/导线 id。
- [ ] 每个 warning 都已 trace/explain 或明确标为待确认。
- [ ] 未删除真实问题，未伪造接地/终端/optional 状态。
- [ ] 预览 diff 与最小 ops 一致，写入使用最新 hash/revision。
- [ ] 写入后 validate/erc 重跑，关键连接 trace 复核。
- [ ] 汇报区分已修复、剩余告警、info 和人工决策项。

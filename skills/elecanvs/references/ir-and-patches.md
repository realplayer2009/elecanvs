# IR 结构与原子补丁

## 1. 文件与单一事实源

- 单页/多页图纸使用 `ElecanvsDocument` JSON，常见扩展名 `.elecanvs.json`。
- `.elecanvs` 项目包是 manifest + document + resources + SHA-256 完整性信息，包含项目内自定义符号；本技能的 MCP 工具读取文档 IR，不把 `.elecanvs` 当 `.elecanvs.json`。
- 画布、编辑器、dsh 工具、MCP、CLI 都应通过 `@elecanvs/ir` 校验/补丁/导出能力处理 IR。不得先手工改 JSON 再绕过补丁门禁。
- 坐标单位是画布像素，仅用于布局；电气连通由端口、导线、netId、bridges 和跨层绑定决定。

## 2. `ElecanvsDocument` 速查

```ts
interface ElecanvsDocument {
  schemaVersion: number
  id: string
  title: string
  domain: 'power-secondary' | 'robotics-harness' | 'hybrid'
  standard: 'GB/T 4728' | 'IEC 60617' | 'CUSTOM'
  metadata?: Record<string, unknown>
  sheets?: Sheet[]
  devices: Device[]
  groups?: DeviceGroup[]
  references?: CrossReference[]
  powerBuses?: PowerBus[]
  nets: Net[]
  wires: Wire[]
  harnesses?: Harness[]
}
```

| 对象 | 关键字段 | 说明 |
| --- | --- | --- |
| `Device` | `id,tag,symbolId,name,category,width,height,x,y`；`rotation,location,spec,manufacturer,ports,sheetId,bridges,crossRefGroup,meta` | `tag` 是位号；`id` 是工具引用对象用的全局 id |
| `DevicePort` | `id,label,side,offset,electricalType`；`pinNumber,voltage,maxCurrentA,optional,disabled,terminalKind,terminalSide` | `side` 为 top/bottom/left/right；offset 0..1；electricalType 见下 |
| `Wire` | `id,label,netId,source,target,signalType`；`sheetId,voltage,gauge,color,harnessId,manualRoute,vertices,labelPosition,notes` | source/target 均为 `{deviceId,portId}`；`routeMode` 为 auto/manual |
| `Net` | `id,name,signalType,voltage,color,description` | 网络声明；不能单独证明实际连通 |
| `Sheet` | `id,name,width,height,parentSheetId,childSheetId,bindings` | 多页层级；删除非末页有保护 |
| `Harness` | `id,name,wireIds` | 线束/导线集合，不自动新增连接 |

电气类型：`power_pos/power_neg/ac_phase/ac_neutral/ct_s1/ct_s2/vt_sec/coil/contact_no/contact_nc/signal_io/can_h/can_l/ethercat/rs485/shield/ground/terminal/generic`。信号类型：`dc_control/ac_power/ct_current/vt_voltage/power_24v/power_gnd/can_bus/ethercat/rs485/pwm/io_signal/safety/shield/ground/generic`。`Wire.netId` 不一致会触发 `ERR_INVALID_ENDPOINT`；未分配的导线仍可按端点追踪。

**id 规则**：图元 id 在同一文档全局唯一（`dev_`/`wire_`/`net_`/`sheet_`/`grp_`/`bus_` 等）；设备内 `ports[].id` 只需在该设备内唯一。工具优先使用全局对象 id；`explain_device` 和 trace 的 `from` 可接受 tag，但修改补丁必须使用真实 id。

## 3. 真实示例片段

来源：`examples/10kv-secondary.elecanvs.json` 与 `packages/ir/src/samples.ts`。这是已有图的一部分，**不是可独立通过校验的最小新文档**。

```json
{
  "id": "dev_s1",
  "tag": "S1",
  "symbolId": "contact_no",
  "name": "手车工作位置接点",
  "category": "10kV 控制触点",
  "width": 92,
  "height": 64,
  "x": 170,
  "y": 140,
  "ports": [
    { "id": "13", "label": "13", "side": "top", "offset": 0.5, "electricalType": "contact_no" },
    { "id": "14", "label": "14", "side": "bottom", "offset": 0.5, "electricalType": "contact_no" }
  ]
}
```

```json
{
  "id": "w2",
  "label": "101A",
  "netId": "net_101",
  "source": { "deviceId": "dev_s1", "portId": "14" },
  "target": { "deviceId": "dev_yc", "portId": "A1" },
  "signalType": "dc_control",
  "voltage": "DC220V",
  "gauge": "1.5mm²",
  "color": "OG"
}
```

新图不要复制这些 id。优先 `elecanvs_create` 选模板，再 `summary` 得到模板生成的真实对象。

## 4. `PatchOperation` 完整列表

每个操作都必须有 `op`。`changes` 只替换提供的字段，未提供字段保留。

| 分类 | 操作 | 形状/要点 |
| --- | --- | --- |
| 文档 | `update_document` | `{op,changes:{title?,domain?,standard?,metadata?}}` |
| 设备 | `add_device` / `update_device` / `remove_device` | add 用完整 `device`；update 用 `{id,changes}`；remove 用 `{id}` 并级联删除关联导线 |
| 分组 | `add_group` / `update_group` / `remove_group` | 分别使用完整 group / `{id,changes}` / `{id}` |
| 引用 | `add_reference` / `update_reference` / `remove_reference` | 跨页/跨引用；同组操作模式 |
| 母线 | `add_power_bus` / `update_power_bus` / `remove_power_bus` | remove 同样级联清理关联导线 |
| 导线 | `add_wire` / `update_wire` / `remove_wire` | add 用完整 `wire`；update 用 `{id,changes}`；remove 用 `{id}` |
| 网络 | `upsert_net` | `{op,net}`；存在则更新，不存在则新增 |
| 线号 | `rename_wire_label` | `{op,id,label}`；只改导线显示线号，不合并网络 |
| 图纸 | `add_sheet` / `update_sheet` / `remove_sheet` | 删除非末页返回 `SHEET_DELETE_BLOCKED`；用文档/API层处理整页删除 |
| 线束 | `add_harness` / `update_harness` / `remove_harness` | add 用完整 harness；update/remove 用 id |

### 最小补丁示例：改已有线号

先预览：

```json
[
  { "op": "rename_wire_label", "id": "w2", "label": "101A-1" }
]
```

MCP：

```json
{
  "path": "examples/10kv-secondary.elecanvs.json",
  "ops": [{ "op": "rename_wire_label", "id": "w2", "label": "101A-1" }],
  "write": false
}
```

确认 diff 后，带最新 `expectedHash` 或 `expectedRevision` 改为 `write:true`。该示例只演示补丁语法；`101A-1` 是否被占用、是否符合用户线号规则必须先检查。示例已有的 `w3` 线号是 `101B`，不要误当成空闲线号。

dsh：

```json
{
  "path": "examples/10kv-secondary.elecanvs.json",
  "ops": [{ "op": "rename_wire_label", "id": "w2", "label": "101A-1" }],
  "write": false
}
```

dsh 写回时必须附最新 `expectedHash`。dsh 没有 MCP 的 `elecanvs_create`；新建用模板、编辑器或 MCP/CLI。

## 5. 原子语义与错误

1. `applyPatch` 在文档深拷贝上执行整批操作；不逐条写盘。
2. 任一到 schema、完整性或 ERC 门禁失败：`applied:0`、`written:false`、`code:"PATCH_FAILED"`，保留原文档，未写入。
3. 失败 `issues[]` 包含 `opIndex`、`code`、`message`，可能含 `path/expected/actual/suggestion`；修正后整批重新预览。
4. `applyPatchAtomic` 以最新 hash/revision 为前提写入整个 JSON；并发冲突不覆盖别人的修改。
5. `write:false` 的预览返回 `diff` 和 `ercCount`，不代表已保存。

| issue/error code | 含义 | 修复 |
| --- | --- | --- |
| `SCHEMA_INVALID` | 字段形状/必填值不符合类型 | 对照真实对象和本文件，不补猜测字段 |
| `MISSING_FIELD` | 操作缺少字段 | 查看 issue.path 与 suggestion |
| `ID_CONFLICT` | 新增对象 id 已存在 | 换新 id；更新已有对象用 update |
| `NOT_FOUND` | update/remove 目标不存在 | summary/explain 后使用真实 id |
| `INTEGRITY_INVALID` | 端点、页码、引用等完整性校验失败 | 检查 deviceId/portId/sheetId 与关联对象 |
| `SHEET_DELETE_BLOCKED` | 非末页删除会丢子页 | 先整理页层级；使用文档 API 整页删除 |
| `UNKNOWN_OPERATION` | op 名不在联合类型 | 使用上表精确名称 |
| `HASH_CONFLICT` / `REVISION_CONFLICT` | 文档已被修改 | 重读并合并变化后重新构造 ops |
| `ERC_ERRORS`（MCP）/ `ERC_BLOCKED`（dsh） | ERC error 门禁 | 修复 error；只有明确授权才 allowErcErrors |

## 6. ERC 常见 code（来自 `packages/ir/src/erc/registry.ts`）

| code | severity | 触发/含义 |
| --- | --- | --- |
| `ERR_INVALID_ENDPOINT` | error | 导线端点不完整、不是设备引脚，或端点网络不一致 |
| `ERR_DC_SHORT` | error | 两个不同网络各自有 0V/DC+ 等直流正极，且被同一网络连通 |
| `ERR_SHEET_CYCLE` | error | 图纸父级循环 |
| `ERR_BROKEN_CHILD_SHEET` | error | 父图纸引用不存在的 childSheet |
| `WARN_DANGLING_PIN` | warning | 非 optional/非 single_endpoint/非 ground 引脚无导线，且未跨页绑定；optional 接线不报 |
| `WARN_CT_OPEN_CIRCUIT` | warning | CT 任一 ct_s1/ct_s2 无导线；检查真实二次回路 |
| `WARN_CT_UNGROUNDED` | warning | CT 至少一侧有导线，但 ct_s2 网络没有 ground_symbol |
| `WARN_CAN_NO_TERMINATION` | warning | CAN 网络无 can_terminator；建议检查两端 120Ω |
| `WARN_CAN_EXCESS_TERMINATION` | warning | CAN 网络超过 2 个终端电阻 |
| `INFO_CAN_SINGLE_TERMINATION` | info | CAN 网络仅 1 个终端电阻，可能为单端 CAN |
| `WARN_DUPLICATE_WIRE_LABEL` | warning | 同一 label 跨不同 netId（未分配网络按每根线算） |
| `WARN_REFERENCE_TARGET_SHEET` | warning | 跨页引用目标页不存在 |
| `WARN_UNBOUND_SHEET_PORT` | warning | 跨页引用未绑定到 child sheet 的端口设备 |
| `INFO_UNASSIGNED_NET` | info | 导线未分配 netId |

补充：CT 未连任何导线时只报开路，不重复报未接地。设备命名中的 `ct` 和引脚命名中的 `ct_` 不是充分条件。MCP/dsh 的 ERC 入口使用默认规则域；源 ERC 包另有领域 profile，但当前工具没有 profile 参数。

## 7. 扩展指引

- 找不到符号：在编辑器安装 `general-electrical` / `industrial-control` 扩展包，或按仓库 `docs/SYMBOL_IMPORT.md` 导入 QET/SVG/Symblr/KiCad 库。
- 外部符号默认 `generic_component` 与 `electricalType:"generic"`；端口电气类型、CT/CAN 等角色需人工校正，否则 ERC 不能识别。
- 多页跨页连接需 `CrossReference` + `Sheet.bindings` + child sheet 的端口设备；只复制导线或写 netId 不够。
- 端子短接组存于设备 `bridges`，共享 `groupId`；由端子引擎/`terminal_shorting` 管理，不手工拼 pairwise 数据。
- `.elecanvs` 项目包可保存自定义符号；普通 JSON 文档不包含项目资源，迁移时同时保留扩展包/项目包。
- 修改核心模型时同步更新 `packages/ir/src/types.ts`、`patch.ts`、`validate.ts`、工具 schema 与本技能，不用旧字段教 Agent。

# 线束 / 电缆 IR（M4）

`ElecanvsDocument.harnesses` 描述电缆的物理构成与接插件映射；导线仍负责电气连通。扩展字段全部可选，旧文档只使用 `id / tag / cableType / shielded / lengthMm / wireIds` 时仍可通过校验，原线表 / WireViz 字段与连接序号不变。

完整可运行示例：[`examples/shielded-twisted-harness.elecanvs.json`](../examples/shielded-twisted-harness.elecanvs.json)（四芯屏蔽电缆、CAN 双绞、24V 芯线、两端接插件与两个分支）。

## 模型

| 字段                             | 类型                 | 说明                                                                  |
| -------------------------------- | -------------------- | --------------------------------------------------------------------- |
| `Harness.cores`                  | `HarnessCore[]`      | 有序芯线列表；`number` 是印在电缆上的芯线号，`id` 是文档内引用键      |
| `Harness.shield`                 | `HarnessShield`      | `braid / foil / spiral / drain`，可记录材料、覆盖率、接地状态与引流线 |
| `Harness.twistedPairs`           | `TwistedPair[]`      | 每个双绞对恰好引用两个不同芯线，可记录扭距                            |
| `Harness.branches`               | `HarnessBranch[]`    | 分支标签与芯线集合；一个芯线可属于多个分支                            |
| `Harness.connectors`             | `HarnessConnector[]` | `source / target` 端的设备或母线、端口与芯线逐芯映射                  |
| `Wire.harnessId` + `Wire.coreId` | `string`             | 导线所属线束及芯线；必须同时提供                                      |

`HarnessCore` 可记录 `color / gauge / lengthMm / wireId / signalType / notes`。芯线未填长度时，线表使用 `Harness.lengthMm`；未填颜色或线径时，线表回退到 `Wire.color / Wire.gauge`。`wireIds` 是线束包含的电气导线集合，`cores` 是物理芯线集合，两者不必等长（预留芯线、未画出的接地线可以不建导线）。

## 示例

```json
{
  "id": "wh1",
  "tag": "W_CAN",
  "cableType": "2 x 0.5mm² 屏蔽电缆",
  "shielded": true,
  "lengthMm": 2500,
  "wireIds": ["w-can-h", "w-can-l"],
  "cores": [
    { "id": "c1", "number": "1", "color": "VT", "gauge": "0.5mm²", "wireId": "w-can-h" },
    { "id": "c2", "number": "2", "color": "BU", "gauge": "0.5mm²", "wireId": "w-can-l" }
  ],
  "shield": { "type": "braid", "coverage": 85, "terminated": true },
  "twistedPairs": [{ "id": "tp-can", "coreIds": ["c1", "c2"], "twistPitchMm": 12 }],
  "branches": [{ "id": "br-can", "label": "CAN 分支", "coreIds": ["c1", "c2"] }],
  "connectors": [
    {
      "id": "x1",
      "side": "source",
      "deviceId": "plc",
      "corePorts": [
        { "coreId": "c1", "portId": "CAN_H" },
        { "coreId": "c2", "portId": "CAN_L" }
      ]
    }
  ]
}
```

对应导线使用 `"harnessId": "wh1", "coreId": "c1"`。`coreId` 是芯线 id，不是芯线号 `number`。

## 校验

- 结构约束在 TypeScript Schema 与公开 JSON Schema 中同步：非负长度、覆盖率 0–100、正扭距、双绞对恰好两项、分支至少一项等。
- `validateDocument` 额外检查：线束 id 唯一；芯线 id / 芯线号唯一；芯线导线存在且属于本线束；双绞对成员存在且不重复占用；分支芯线存在；接插件设备与端口存在；同一接插件内芯线和端口映射不重复；屏蔽引流线存在；导线 `coreId` 与芯线 `wireId` 一致。
- `validateDocumentIntegrity` 继续负责跨实体引用完整性。Schema 通过不等于语义校验通过。

## 与导出的关系

| 导出                 | 线束信息                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| BOM CSV              | 每个 `Harness` 追加一条 `电缆/线束`，规格含电缆型号、芯数、屏蔽形式、双绞对数与长度，数量为 1              |
| 线表 CSV             | 追加芯线号、芯线颜色、芯线线径、芯线长度、双绞对 id 与分支标签列                                           |
| WireViz YAML         | 电缆按芯线顺序输出数量与颜色，保留屏蔽与长度；连接使用芯线在 `cores` 中的序号，旧线束回退到 `wireIds` 序号 |
| Netlist / KiCad 网表 | 保持既有 `harnessIds` / 线束归属，不把物理电缆当作电气网络                                                 |

CSV 新列追加在既有列之后、备注列之前；旧列名与旧线束输出保持稳定。

## 当前限制与后续

- 编辑器 UI 尚未提供芯线、屏蔽、双绞、分支与接插件编辑面板；可通过 JSON / Patch 的 `add_harness / update_harness` 编辑。
- 接插件映射描述“设备端口 ↔ 芯线”，目前不强制它等于某条导线的端点，也不自动生成接插件符号或端子排。
- 屏蔽层是物理元数据，不自动创建接地导线；需要电气接地时显式建立导线与网络。
- 分支标签用于制造与筛选，不会改变电气连通；也不支持分支长度自动累计、电缆选型校验或双绞阻抗计算。
- 尚未新增独立 WireViz 往返导入；现有 WireViz 兼容导出只使用其通用电缆字段。

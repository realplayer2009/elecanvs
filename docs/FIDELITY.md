# 导入导出保真度说明

本文档定义 elecanvs 与外部电气图格式之间的保真度等级、测试范围与已知损失。等级不是“能否打开文件”，而是“往返后哪些工程语义仍可比较”。

## 等级定义

| 等级 | 含义                                                                |
| ---- | ------------------------------------------------------------------- |
| A    | 几何、连接语义、设备/导线属性均可往返，除明确列出的显示细节外无损失 |
| B    | 连接语义与主要设备/线束属性可往返；布局、符号外观或部分显示属性有损 |
| C    | 仅几何或可视化信息可导出/读取；不能恢复工程连接语义                 |
| D    | 仅能打开或查看，字段映射不完整                                      |

## WireViz YAML：B（连接语义往返）

**方向：** elecanvs IR → WireViz-compatible YAML → elecanvs IR。

**保留：**

- 文档标题、标准、修订号、备注；
- 连接器位号、名称、规格、引脚标签、引脚数量、连接器备注；
- 线束位号、类别、屏蔽、长度、备注、导线数量；
- 每根导线的源/目标设备与引脚、信号类型推断、线束归属；
- 同一线束内线径一致时保留线径；所有芯线均有颜色时按线束顺序保留颜色；
- 线束内导线芯号按 `wireIds` 顺序导出，往返后线号保持唯一。

**已知损失：**

- 设备坐标、宽高、旋转、符号 ID、分类、厂商、位置；
- 端口方向、归一化位置、电气类型、引脚编号、电压/电流等端口元数据；
- 导线手工路径、折点、标签位置、网络 ID、 twisted-pair 与逐线备注；
- 图纸页、分组框、跨页引用、母线、自定义符号与通用元件配置；
- 同一线束内线径不一致时，WireViz 的线束级 `gauge` 无法表达，往返后线径为空；部分芯线缺色时，整组 `colors` 不导出，避免错位。

**自动测试：** `packages/importers/src/fidelity.test.ts` 覆盖机器人示例与自定义线束的连接器、线束、导线属性往返，并验证线号唯一性。

## AutoCAD DXF R12：C（几何导出）

**方向：** elecanvs IR → DXF R12 ASCII。当前没有 DXF → IR 导入器，因此不存在语义往返。

**保留为几何：**

- 设备矩形框、位号、名称文本；
- 端口圆点与端口标签；
- 导线折线/正交路径、线号文本、信号类型对应的图层颜色；
- `DEVICES`、`WIRES`、`PORTS`、`TAGS`、`LABELS` 图层；
- 手工折点与线号标签位置。

**已知损失：**

- 设备、端口、导线之间的连接关系与 IR ID；
- 符号外观、端子排内部结构、母线、线束、网络与 ERC 信息；
- 旋转后的设备轮廓按未旋转矩形导出；
- 文本使用 DXF `TEXT` 实体，不嵌入字体。

**自动测试：** `packages/importers/src/fidelity.test.ts` 解析导出的 DXF 实体，核对设备框、端口圆、导线段、标签数量与端口坐标。

## QElectroTech QET：B（导入语义，单向）

**方向：** QElectroTech `.qet` XML → elecanvs IR。当前没有 QET 导出器，因此不存在 QET 往返。

**保留：**

- 所有 diagram folio 的标题、页号与 Sheet 归属；Sheet ID 全局唯一（重复页号自动加后缀），设备/导线 ID 同样全局唯一；
- 元件 UUID、位号、注释、坐标、符号类别映射；
- 端子 ID、名称、方向与稳定端口 ID；conductor 带 `element1`/`element2` 时按 folio 内 `(elementUuid, terminalId)` 精确定位，不受其他元件同号端子影响；
- 导线线号、线径、颜色、源/目标端点和信号类型推断；
- 单/双引号属性、自闭合元件、嵌套端子、conductor 文本、注释/PI/CDATA/DOCTYPE/实体。

**已知损失：**

- QET 原生符号外观与精确几何不还原，仅映射到 elecanvs 符号；
- 未知符号回退为 `generic_component`；
- QET 项目级配置、自定义属性与未映射的导线属性不保留；
- 旧式 conductor 不带 `element` 字段时，只有 `terminalId` 在全文唯一才可解析；同号（含跨 folio 重号）会保守跳过；
- 无法解析的 conductor、重复/不支持的图纸节点与元件节点会跳过并进入 `warnings`（同时汇总到 `metadata.description`），不会静默误接或静默丢弃。

**自动测试：** `packages/importers/src/qet.test.ts`（11 项）覆盖 XML 解析、稳定 ID、符号映射、导线元数据/信号类型、同号端子按 element 精确解析、跨 folio 唯一 Sheet/设备归属、歧义跳过与显式警告。

## 导入 golden fixtures

`packages/importers/test-fixtures/fidelity/` 保存可复核的输入与期望摘要，`packages/importers/src/golden-fidelity.test.ts` 逐项比较：

- KiCad：`kicad-direct-multiunit.kicad_sch` → `kicad-direct-multiunit.expected.json`，锁定同一位号多 unit 合并、直接脚对脚导线保留，以及不支持图元 `bus` 的显式警告；
- QET：`qet-multifolio.qet` → `qet-multifolio.expected.json`，锁定双 folio、同号端子按 element 解析、坏 conductor 跳过与不支持节点警告；
- WireViz：`wireviz-harness.yml` → `wireviz-harness.expected.json`，并执行 import → export → import，确认连接器、线束、线径/颜色与线号语义不变。

约定：导入器可以明确告警后丢弃不支持项，但不得静默改变连接关系；golden 摘要变化必须与文档和变更说明一起评审。

## 回归命令

```bash
pnpm --filter @elecanvs/ir build
pnpm --filter @elecanvs/importers test
```

# EPLAN 风格开放格式交换与厂商 CSV 导入

> **兼容性声明**：本模块实现的是可公开描述的 **EPLAN 风格开放子集**，并非 EPLAN 私有项目格式的完整实现，也未获得 EPLAN / Autodesk 官方认证。AutoCAD Electrical 功能是常见 CSV 报表的容错读取器，不是 AutoCAD 项目 API。请先以本仓库 fixture 验证，再用真实项目做人工核对。

## 能力边界

| 格式                        | 方向        | 支持内容                                                                                                           | 明确不支持                                                                  |
| --------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `eplan-open-subset` XML v1  | 导出 + 导入 | 图纸/页、设备、端口、端子桥接、端子元数据、导线/线号、网络、折点、项目元数据                                       | EPLAN 私有 XML/项目数据库、宏、部件库、黑盒、外部文档、图形坐标体系完整还原 |
| EPLAN 风格 CSV              | 导出        | `sheets.csv`、`devices.csv`、`terminals.csv`、`wires.csv` 审阅表                                                   | 用 CSV 反向恢复完整 IR；CSV 仅为审阅/二次加工输出                           |
| AutoCAD Electrical 风格 CSV | 导入        | 常见元件表 `CAT/NAME/MFG/ASSEMBLY/LOCATION/SHEET`、线号表 `WIRENO/FROM_COMPONENT/FROM_PIN/TO_COMPONENT/TO_PIN/NET` | `.dwg`/`.dxf` 电气语义、Accelerate API、官方导出模板的全部版本差异          |
| 厂商 CSV                    | 导入        | 端子表、元件表、线号/线缆表；中文/英文列名、自定义列映射、严格/容错模式                                            | 任意私有模板的无配置识别、Excel 公式、二进制 `.xls`                         |

开放 XML 不导出 `groups`、`references`、`powerBuses`、`harnesses` 等 IR 区段，并以 `warnings` 明确报告。线束专用导线若无法保留 harness 引用会清除该字段；非开放端点导线会跳过并报告。因此完整项目往返应以 IR JSON 为准，本格式适合目录/BOM/接线清单交换。

## API

从 `@elecanvs/importers` 根入口导入，浏览器与 Node 均可使用，不读取文件系统：

```ts
import {
  exportEplanExchange,
  importEplanExchange,
  importAutocadElectricalCsv,
  importVendorCsv,
} from '@elecanvs/importers'

const exported = exportEplanExchange(document, { date: '2025-01-01T00:00:00.000Z' })
exported.text // XML
exported.files // XML + 四张 CSV
exported.warnings // 未导出/跳过项
exported.stats

const restored = importEplanExchange(exported.text)
restored.document // 通过 IR schema 与引用完整性校验的 ElecanvsDocument
restored.warnings // 未识别的 XML 区段
```

### EPLAN 开放 XML

- `format="eplan-open-subset"`、`version="1"` 是唯一接受的格式标识。
- 固定 `options.date` 可消除时间差异；默认使用 `document.metadata.updatedAt`，再回退到 Unix epoch。
- 输出顺序完全由 IR 数组/对象顺序决定，不调用时钟、随机数或文件 API。
- 必填错误会指出元素路径、设备或导线编号；缺端口、非法数值、非法枚举、错误图纸/网络/线束引用均拒绝导入。
- XML 解析器支持注释、CDATA、数字实体、命名空间和自闭合标签；默认上限 10 MiB，拒绝 DTD/实体声明。

### AutoCAD Electrical 风格 CSV

```ts
const components = importAutocadElectricalCsv(componentReport, { kind: 'components' })
const wires = importAutocadElectricalCsv(wireReport, { kind: 'wires', strict: true })
const explicit = importAutocadElectricalCsv(customReport, {
  kind: 'wires',
  columnMap: {
    wireNumber: '线号',
    source: '起点设备',
    sourcePin: '起点端口',
    target: '终点设备',
    targetPin: '终点端口',
  },
})
```

可用 `AUTOCAD_COMPONENT_COLUMNS` / `AUTOCAD_WIRE_COLUMNS` 作为完整 Autodesk 风格表头映射起点。若报表标题位于表头前，可传 `headers` 指定实际表头；未指定时自动寻找常见列名。线号表会根据设备标记创建通用元件，并按 `FROM_PIN` / `TO_PIN` 创建或复用端口。

### 厂商 CSV

```ts
const result = importVendorCsv(csv, {
  kind: 'terminals', // components | terminals | wires
  vendor: 'Phoenix Contact',
  columnMap: {
    tag: '位号',
    name: '名称',
    manufacturer: '制造商',
    spec: '规格型号',
    ports: '端子号',
  },
  strict: false,
})
```

- 列名忽略大小写、空格、下划线、连字符与 BOM；支持中英文常见别名。自定义 `columnMap` 的值必须是**实际表头**，映射优先于别名。
- `kind: 'terminals'` 自动使用端子类别和 `electricalType: 'terminal'`；引脚列表支持 `1|2|3`、分号和逗号。
- `strict: true` 将缺必填值、列数不匹配、元件位号重复变为错误；默认容错跳过并返回带物理行号的 `warnings`。
- `strict: true` 且 `allowUnknownColumns: false` 时拒绝未映射列。
- CSV 中的页号会生成最小 `Sheet` 记录，网络列会生成最小 `Net` 记录，避免悬空引用。
- 通用元件采用 `generic_component`，仅表达清单与接线关系，不声称还原厂商专有符号或几何。

## 往返与保真度

已用 fixture 覆盖：固定日期确定性、XML 转义、多页、端子桥接、网络、导线折点、线号/厂商/规格、CSV 引号/逗号/换行、BOM、分号/制表符、正反例与错误信息。XML round-trip 的设备、端子端口/桥接、网络、导线、图纸与元数据逐项比较。

验证命令：

```bash
pnpm --filter @elecanvs/importers test
pnpm --filter @elecanvs/importers exec tsc -p tsconfig.json --noEmit
node scripts/verify-docs.mjs
```

fixture 位于 [packages/importers/src/eplanFixtures.ts](../packages/importers/src/eplanFixtures.ts)，手工编写的独立 XML 示例位于 [examples/eplan-open-subset/](../examples/eplan-open-subset/)。

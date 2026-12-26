# 交付互通格式：BOM XLSX、逐页 SVG 与接线卡模板

本文说明 `@elecanvs/ir` 的零依赖交付 API 与 CLI 选项。所有 API 都在浏览器和 Node.js 中可用；IR 根入口不引用 `node:fs`、`node:path` 或 `node:zlib`。现有 CSV、Markdown、逐页 SVG 和默认交付文件行为保持不变。

## BOM XLSX 双向工作簿

```ts
import { applyBomWorkbook, exportBomXlsx, importBomXlsx, parseBomXlsx } from '@elecanvs/ir'

const bytes = exportBomXlsx(doc, { sheetName: 'BOM' })
const parsed = parseBomXlsx(bytes)
const edited = parsed.rows.map((row) =>
  row.id === 'd:device-1' ? { ...row, spec: 'NEW-42', tags: '-Q1' } : row,
)
const next = applyBomWorkbook(doc, { ...parsed, rows: edited })
// 若未修改工作簿，也可直接往返：importBomXlsx(doc, bytes)
```

- `exportBomXlsx(doc, options?)` 返回 `Uint8Array`，可写入 `.xlsx` 文件或通过 Blob 下载。
- `parseBomXlsx(bytes, options?)` 返回 `{ sheetName, columns, rows }`，不修改文档。
- `applyBomWorkbook(doc, workbook, options?)` 对已解析数据执行校验并返回新文档。
- `importBomXlsx(doc, bytes, options?)` 是“解析 + 应用”的组合入口；只有全部行通过后才返回，输入文档不被修改。
- `encodeBomWorkbook(columns, rows, sheetName?)` 是低层确定性写入器，供集成测试和自定义工具使用。

工作表默认名为 `BOM`；导入可传 `sheetName` 或零基 `sheetIndex`。列可重排，但八个列名必须齐全、不能重复，也不能添加未知列：

| 列名        | 含义                                                        |
| ----------- | ----------------------------------------------------------- |
| `id`        | 稳定导入身份：设备组 `d:<device-id>`，线束 `h:<harness-id>` |
| `序号`      | 正整数展示序号                                              |
| `名称`      | 设备组名称或线束名称，必填                                  |
| `符号类型`  | IR `symbolId`，必填；不能改成另一类型                       |
| `型号/规格` | 设备型号；线束为结构化元数据的只读展示                      |
| `厂商`      | 可留空；清空会移除设备原有 `manufacturer`                   |
| `数量`      | 正整数，必须与位号数量一致                                  |
| `位号列表`  | 以 `/` 分隔的位号，必填且不能重复                           |

导入规则：

1. 同一 `symbolId + spec + manufacturer` 的设备合并为一行，`id` 固定锚定该组第一台设备；修改规格后仍可定位原设备组。
2. 支持编辑设备名称、规格、厂商和位号，并同步更新该组全部设备；不支持在表内增加/删除设备或修改合并后的数量。
3. 所有行必须通过必填列、未知 id、重复 id、重复位号、位号/数量一致性检查。默认不允许省略行；确实需要忽略删除时可显式使用 `allowMissingRows: true`，此时不会删除 IR 实体。
4. 线束可改位号，但不能用扁平规格覆盖铜芯、屏蔽、双绞、长度等结构化数据；需要修改这些字段时请编辑 IR JSON。
5. 应用结果必须通过现有 IR 完整性校验；任一错误都会抛出 `TypeError` 并保留原文档。

格式实现为最小 OOXML 工作簿 + ZIP store 写入，CRC32 自行计算。读取端支持 ZIP store、固定/动态 Huffman deflate、共享字符串和内联字符串。当前限制：不支持 ZIP64、加密条目、公式、样式、图片、宏、合并单元格和外部链接；不保留 Excel 的展示格式，仅交换 BOM 语义数据。单条解压数据上限 64 MiB。

## 逐页 SVG

```ts
import { exportSchematicSheetSvg } from '@elecanvs/ir'

const svg = exportSchematicSheetSvg(doc, { sheetId: 'sheet-main' })
```

`exportSchematicSheetSvg(doc, options?)` 按 `sheetId` 选择图纸；`options.date` 固定标题栏日期。交付包继续生成首页 `schematic.svg`、每页 `sheets/sheet-01.svg` 等文件和 `schematic.html`，PDF 仍由 CLI 的 `--pdf` 通过现有 Chromium 路径生成，没有改变 PDF 内容或导入能力。

## 可配置接线卡

```ts
import {
  renderTerminalCardsCsv,
  renderTerminalCardsMarkdown,
  renderTerminalCardSvg,
} from '@elecanvs/ir'

const template = {
  title: '{project} 端子接线卡 · {date}',
  stripTitle: '端子排 {tag}：{name}',
  header: '项目：{project}\n核对后签字：__________',
  footer: '生成日期：{date}',
  columns: [
    { key: 'position', label: '孔位' },
    { key: 'internalPorts', label: '柜内' },
    { key: 'externalPorts', label: '柜外' },
    { key: 'nets', label: '网络' },
  ],
}

const markdown = renderTerminalCardsMarkdown(doc, template, '2026-01-01')
const csv = renderTerminalCardsCsv(doc, template)
const svg = renderTerminalCardSvg(doc, { template, date: '2026-01-01' })
```

`title`、`stripTitle`、`header`、`footer`、`emptyMessage` 可展开 `{project}`、`{date}`；分节标题另支持 `{tag}`、`{name}`。CSV 的字段标签采用自定义列名；Markdown 和内置 SVG 同步使用自定义列顺序与标签。默认 CSV 仍输出完整字段，默认 Markdown/SVG 仍为五列，调用方不传模板时行为不变。

`DeliveryPackageOptions.terminalCardTemplate` 可同时影响交付包中的聚合 CSV、Markdown 与新增内置 SVG。若传入原有 `terminalCardSvg` 回调，CLI 的端子排图形渲染器仍优先用于旧版逐条 SVG 文件；模板不会改变该回调签名。内置 SVG 沿用逐端子排目录，例如 `terminals/X1.svg`。

## CLI 示例

```bash
pnpm run delivery:export -- examples/cabinet-wiring.elecanvs.json --out /tmp/elecanvs-delivery --date 2026-01-01 --xlsx-bom
pnpm run delivery:export -- examples/cabinet-wiring.elecanvs.json --out /tmp/elecanvs-delivery --date 2026-01-01 --xlsx-bom --card-template examples/terminal-card-template.json --card-svg
```

- `--xlsx-bom`：在保留 `bom.csv` 的同时新增 `bom.xlsx`；manifest 记录二进制原始字节数、媒体类型和 SHA-256。
- `--card-template <json>`：读取模板 JSON，用于聚合接线卡。
- `--card-svg`：输出 `terminals/<tag>.svg`；可单独使用默认模板，也可与 `--card-template` 组合；不改变默认文件名。
- `--pdf`、`--chrome`、`--date`、`--out` 沿用原有语义。

模板示例见 [terminal-card-template.json](../examples/terminal-card-template.json)。模板校验失败会在写文件前报错；列不能为空、字段不能重复、key 必须属于 `TerminalCardColumnKey`。

## 兼容性与边界

- E2 只扩展交付数据交换，不把 PDF 当作可编辑 BOM；PDF 继续是人工审阅用渲染结果。
- XLSX 导入针对“由本工具导出的 BOM 工作簿”定义稳定往返契约；第三方工作簿若没有这八个列名，需要先映射表头。
- 接线卡模板只控制展示，不改变端子、桥接组或网络连通语义。
- SVG 是确定性文本输出；日期必须显式传入，不读取系统时钟。

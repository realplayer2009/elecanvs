# 05 · 导入导出与保真度

## 目标

在 elecanvs 与外部格式之间交换数据：导入 IR JSON、WireViz YAML、QElectroTech QET；导出 SVG、PNG、PDF、整本 PDF、Excel、DXF 与 CSV，并理解每种格式的保真度边界。

## 前置条件

- 已完成教程 01。
- 准备一份自己备份的 IR JSON；WireViz/QET 示例可先使用 `examples/` 下的测试文件。
- 所有导入都建议先在副本上操作，导出前保存原始 IR。

## 编号步骤

### 1. 打开导入导出面板

右侧切换到「导入导出」。格式按钮包括 WireViz YAML、BOM CSV、接线表 CSV、端子排 CSV、DXF R12、IR JSON；下方提供预览与「下载当前文件」。

如果文档有多页，先用「导出范围」选择「全部图纸」或某一页。选择单页会过滤该页相关数据，文件名附加页 ID。

### 2. 导入 IR JSON

1. 点击「导入 JSON / YAML / QET」。
2. 选择 `.json` 文件。
3. 系统解析 JSON 并运行 `validateDocument`；失败时在状态栏显示 issues。
4. 成功后检查页数、设备、导线与跨图引用，再按 `Ctrl+S` 另存。

下面是最小合法 IR 文档，可作为导入冒烟测试。保存为 `minimal.elecanvs.json` 后导入：

```json elecanvs-doc
{
  "schemaVersion": "0.1.0",
  "id": "tutorial-minimal",
  "title": "教程最小图纸",
  "domain": "hybrid",
  "standard": "GB/T 4728",
  "metadata": {
    "author": "elecanvs tutorial",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  },
  "sheets": [
    { "id": "S1", "name": "主图纸", "folioNumber": "01", "sheetKind": "overview" }
  ],
  "devices": [],
  "nets": [],
  "wires": [],
  "harnesses": []
}
```

### 3. 导入 WireViz YAML

选择 `.yml` 或 `.yaml` 文件。导入器把 WireViz 连接转换为 elecanvs IR，但不会尝试还原原图的视觉布局。导入后运行 ERC，并重点核对连接器、线缆、针脚、颜色与线径。

AI 场景可调用 `elecanvs_import_wireviz`；给出 `outPath` 会写新文件，必须先确认来源、目标路径与写入意图。

### 4. 导入 QElectroTech QET

选择 `.qet` 或 `.xml` 文件。QET 是单向导入，不支持 QET → elecanvs → QET 的无损往返；当前只处理首个 folio，未知符号会映射为通用元件。导入后检查页结构、符号外观与线号。

AI 场景对应 `elecanvs_import_qet`，同样在指定 `outPath` 前确认。

### 5. 导出 SVG、PNG 与 PDF

1. 选中当前页并调整视图；导出使用当前图纸内容，不是侧栏缩略图。
2. 顶栏 `SVG`：可缩放的矢量图，适合文档与后续排版。
3. 顶栏 `PNG`：位图，适合快速插入聊天或报告。
4. 顶栏 `PDF`：当前页矢量 PDF。
5. 多页文档在「导入导出」点击「整本 PDF」，生成含目录的层级 PDF。

空画布不能导出图片。若 AI Patch 正在预览，导入导出面板会明确提示导出的是预览态文档，文件名附加 `-preview`。

### 6. 导出 Excel 工作簿

点击「导出 XLSX」。工作簿面向制造交付，包含 BOM、接线表等多 sheet 数据。它不是图片，也不包含画布布局。

### 7. 导出 DXF 与 CSV

在「导入导出」选择格式并点击「下载当前文件」：

- `DXF R12`：AutoCAD 可读的 ASCII 线框几何，含 DEVICES、WIRES、PORTS、TAGS、LABELS 图层。
- `BOM CSV`：设备位号、名称、规格等物料数据。
- `接线表 CSV`：针到针连接数据。
- `端子排 CSV`：端子排专项数据。
- `IR JSON`：最完整的 elecanvs 原生格式，用于重新打开与编辑。

### 8. 往返验证

1. 导出 IR JSON，重新导入并比较页、设备、导线数量。
2. 导出 WireViz YAML 再导入，核对连接语义而非像素布局。
3. 用 CAD 软件打开 DXF，检查图层和尺寸；不要把 DXF 当作可编辑 IR。
4. 保存原始 IR 作为唯一编辑源，其他格式视为交换/交付产物。

## 保真度与已知限制

| 格式 | 方向 | 等级 | 主要限制 |
| --- | --- | --- | --- |
| IR JSON | elecanvs ↔ elecanvs | A（原生） | 仍建议往返检查；外部系统可能不识别扩展字段 |
| SVG / PNG / PDF | elecanvs → 查看/打印 | 展示用途 | 不是可编辑 IR，图片不承载电气语义 |
| 整本 PDF | elecanvs → 文档 | 层级 + 矢量 | 含目录，但不是多页编辑格式 |
| XLSX | elecanvs → 报表 | 数据表 | 不含画布布局 |
| WireViz YAML | elecanvs → WireViz | B | 线缆可往返；坐标、旋转、符号外观、端口元数据、手工路径、页/分组/引用/母线等可能丢失；异线径或缺色连接有损 |
| WireViz YAML | WireViz → elecanvs | 转换 | 不还原 WireViz 原始视觉布局，需 ERC 与人工核对 |
| DXF R12 | elecanvs → CAD | C（仅几何） | 无 DXF → IR 导入；旋转设备轮廓可能按未旋转矩形导出；不含完整电气关系 |
| QET | QET → elecanvs | B（单向） | 仅首个 folio；未知符号转通用元件；丢 QET 原生外观与项目配置 |
| CSV | elecanvs → 表格 | 数据表 | BOM/接线表/端子排字段不同，不能代替完整图纸 |

## 预期结果

你成功重新导入最小 IR 示例，理解了 WireViz/QET 的转换方向，导出了至少一种图片、一种数据表和 IR JSON，并能明确说出哪些字段在交换过程中会丢失。

## 常见问题

- **导入 JSON 失败**：查看状态栏 issues，检查必填字段、枚举值、唯一 ID 与端点引用。
- **导入后页变少**：QET 当前只取首个 folio；多页请使用 elecanvs 原生 IR。
- **WireViz 往返后样式变了**：这是已知保真度边界，不是导入失败；保留原始 IR 作为编辑源。
- **DXF 不能导回**：DXF R12 仅用于 CAD 几何交付。
- **导出单页没有整本目录**：整本目录只在多页「整本 PDF」中提供。

## 相关文档

- [中文使用说明书](../USER_GUIDE.md) · [English User Guide](../USER_GUIDE.en.md)
- [保真度与回归说明](../FIDELITY.md)
- [02 多页与多层嵌套](02-multi-sheet.md)
- [03 端子排与短接组](03-terminal-strip.md)
- [04 AI 工作流](04-ai-workflow.md)

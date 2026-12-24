# 05 · Import, export, and fidelity

## Goal

Exchange data between elecanvs and external formats: import IR JSON, WireViz YAML, and QElectroTech QET; export SVG, PNG, PDF, booklet PDF, Excel, DXF, and CSV; understand each format's fidelity boundary.

## Prerequisites

- Complete Tutorial 01.
- Keep a backup IR JSON file. Start WireViz/QET experiments with files from `examples/`.
- Try imports on copies and save the original IR before exporting.

## Numbered steps

### 1. Open Import & Export

Open **Import & Export** on the right. Formats include WireViz YAML, BOM CSV, connection CSV, terminal-strip CSV, DXF R12, and IR JSON, with a preview and **Download current file**.

For multi-sheet documents, choose **All sheets** or a specific sheet in **Export scope**. Single-sheet export filters related data and appends the sheet ID to the filename.

### 2. Import IR JSON

1. Click **Import JSON / YAML / QET**.
2. Select a `.json` file.
3. The file is parsed and checked with `validateDocument`; issues appear in the status line.
4. Review sheet, device, wire, and reference counts, then press `Ctrl+S` to save a new copy.

Save this minimal valid document as `minimal.elecanvs.json` and use it as an import smoke test:

```json elecanvs-doc
{
  "schemaVersion": "0.1.0",
  "id": "tutorial-minimal",
  "title": "Tutorial minimal sheet",
  "domain": "hybrid",
  "standard": "GB/T 4728",
  "metadata": {
    "author": "elecanvs tutorial",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  },
  "sheets": [
    { "id": "S1", "name": "Main sheet", "folioNumber": "01", "sheetKind": "overview" }
  ],
  "devices": [],
  "nets": [],
  "wires": [],
  "harnesses": []
}
```

### 3. Import WireViz YAML

Select a `.yml` or `.yaml` file. The importer converts WireViz connections to elecanvs IR; it does not reconstruct the original visual layout. Run ERC and review connectors, cables, pins, colors, and gauges.

For AI-driven work, call `elecanvs_import_wireviz`. If `outPath` is supplied, a new file is written—confirm the source, destination, and write intent first.

### 4. Import QElectroTech QET

Select a `.qet` or `.xml` file. QET import is one-way: QET → elecanvs → QET is not a lossless round trip. Only the first folio is processed, and unknown symbols become generic components. Review page structure, symbol appearance, and labels.

The corresponding AI tool is `elecanvs_import_qet`; confirm `outPath` before writing.

### 5. Export SVG, PNG, and PDF

1. Select the current sheet and adjust the view. Export uses drawing content, not a sidebar thumbnail.
2. Top-bar `SVG`: scalable vector graphics for documents and layout.
3. Top-bar `PNG`: raster images for reports and quick sharing.
4. Top-bar `PDF`: vector PDF for the current sheet.
5. For multi-sheet documents, choose **Booklet PDF** in **Import & Export** to generate a hierarchical PDF with contents.

Empty canvases cannot be exported as images. If an AI patch is being previewed, Import & Export warns that you are exporting the preview document and appends `-preview` to its filename.

### 6. Export an Excel workbook

Click **Export XLSX**. The manufacturing-oriented workbook contains BOM and connection data across multiple worksheets. It is not an image and does not contain canvas layout.

### 7. Export DXF and CSV

Choose a format in **Import & Export**, then click **Download current file**:

- `DXF R12`: ASCII wireframe geometry for AutoCAD, with DEVICES, WIRES, PORTS, TAGS, and LABELS layers.
- `BOM CSV`: tags, names, specifications, and other material data.
- `Connection CSV`: pin-to-pin data.
- `Terminal-strip CSV`: strip-specific data.
- `IR JSON`: the complete native elecanvs format for reopening and editing.

### 8. Verify the round trip

1. Export IR JSON, re-import it, and compare sheet/device/wire counts.
2. Export WireViz YAML and re-import it; compare connection semantics rather than pixel layout.
3. Open DXF in CAD software and inspect layers and dimensions; do not treat DXF as editable IR.
4. Preserve the original IR as the single editing source and treat other formats as exchange/delivery artifacts.

## Fidelity and known limitations

| Format | Direction | Fidelity | Main limitations |
| --- | --- | --- | --- |
| IR JSON | elecanvs ↔ elecanvs | A (native) | Still verify round trips; external systems may not understand extensions |
| SVG / PNG / PDF | elecanvs → viewing/printing | Presentation | Not editable IR; images carry no electrical semantics |
| Booklet PDF | elecanvs → document | Hierarchy + vector | Has contents, but is not a multi-sheet editing format |
| XLSX | elecanvs → report | Tabular | No canvas layout |
| WireViz YAML | elecanvs → WireViz | B | Cables can round-trip; coordinates, rotation, symbol appearance, port metadata, manual routing, sheets/groups/references/buses may be lost; mixed gauges or missing colors are lossy |
| WireViz YAML | WireViz → elecanvs | Conversion | Does not recreate WireViz's visual layout; ERC and human review are required |
| DXF R12 | elecanvs → CAD | C (geometry only) | No DXF → IR import; rotated device contours may export as unrotated rectangles; no complete electrical relations |
| QET | QET → elecanvs | B (one-way) | First folio only; unknown symbols become generic components; native QET appearance/project settings are lost |
| CSV | elecanvs → table | Tabular | BOM, connection, and strip fields differ; CSV cannot replace the drawing |

## Expected result

You have re-imported the minimal IR example, understood the direction of WireViz/QET conversion, exported at least one image, one data table, and IR JSON, and can identify which fields are lost during exchange.

## Troubleshooting

- **JSON import fails:** read status-line issues and check required fields, enum values, unique IDs, and endpoint references.
- **Fewer sheets after import:** QET currently uses only the first folio. Use native IR for multi-sheet documents.
- **Styles changed after WireViz round-trip:** this is a documented fidelity boundary, not an import failure. Keep the original IR for editing.
- **DXF cannot be re-imported:** DXF R12 is for CAD geometry delivery only.
- **No booklet contents in a single-sheet export:** contents are provided by multi-sheet **Booklet PDF**, not by top-bar PDF.

## Related documentation

- [English User Guide](../../USER_GUIDE.en.md) · [中文使用说明书](../../USER_GUIDE.md)
- [Fidelity and regression notes](../../FIDELITY.md)
- [02 Multi-sheet drawings and nested hierarchies](02-multi-sheet.md)
- [03 Terminal strips and shorting groups](03-terminal-strip.md)
- [04 AI workflow](04-ai-workflow.md)

# 交付包（M6）

`@elecanvs/ir` 提供纯函数交付包构建器；`scripts/export-delivery.mjs` 提供一键写盘 CLI。
交付包把规范化文档、BOM、接线表、端子卡、KiCad 网表、可打印图纸与校验清单放在同一目录。

## 一键导出

先构建 `@elecanvs/ir` 与 `@elecanvs/terminal-plugin`（CLI 使用它们的 `dist`）：

```bash
pnpm --filter @elecanvs/ir build
pnpm --filter @elecanvs/terminal-plugin build
node scripts/export-delivery.mjs examples/cabinet-wiring.elecanvs.json \
  --out /tmp/elecanvs-delivery --date 2026-01-01
```

也可以使用根脚本：

```bash
pnpm run delivery:export -- examples/cabinet-wiring.elecanvs.json \
  --out /tmp/elecanvs-delivery --date 2026-01-01
```

- 输入支持普通 `.json` 与含 manifest/资源的 `.elecanvs` 项目包。
- `--date` 必须为真实日历日期 `YYYY-MM-DD`；省略时固定为 `1970-01-01`，不会读取当前时间。
- 输出目录可以不存在；重复导出会覆盖同名交付文件，但不会删除目录中的其他文件。

## 文件清单

| 文件                                   | 内容                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `document.json`                        | 递归按键排序、无多余空白的规范化 IR；数组顺序保持原样                                                        |
| `manifest.json`                        | 格式版本、生成器版本、固定日期、文档摘要、统计、ERC 计数、各文件字节数/SHA-256                               |
| `bom.csv`                              | BOM 物料清单                                                                                                 |
| `wirelist.csv`                         | 接线表                                                                                                       |
| `terminal-cards.csv` / `.md`           | 每个端子排的孔位、内外侧端口、网络与桥接组                                                                   |
| `terminals/<tag>.svg`                  | CLI 模式下复用 terminal-plugin `buildTerminalStripSvg` 生成的 DIN 导轨端子卡；默认纯函数模式为每排一个 `.md` |
| `netlist.net`                          | KiCad version E 网表，使用固定 `date`                                                                        |
| `schematic.svg`                        | 第一张/默认图纸的稳定别名                                                                                    |
| `sheets/sheet-01.svg`、`sheet-02.svg`… | 每张图纸一页，含设备框、位号/名称、端口、导线折线、标签与标题栏                                              |
| `schematic.html`                       | 内嵌全部图纸 SVG 的打印入口，每页一张；浏览器打印选择 A3 横向并关闭页眉页脚                                  |
| `report.md`                            | 项目概要、数量统计与 ERC 明细                                                                                |

`manifest.json` 的 `files` 不包含它自身（避免循环哈希）；`filesSha256` 是对该文件清单的规范化 JSON 求 SHA-256。
CLI 生成 PDF 后会把 `schematic.pdf` 加入清单并重新计算 `filesSha256`。

## PDF 图纸

默认交付包含可打印 SVG 与 HTML，不引入新 npm 依赖。若需要真正的 PDF：

```bash
node scripts/export-delivery.mjs examples/cabinet-wiring.elecanvs.json \
  --out /tmp/elecanvs-delivery --date 2026-01-01 --pdf
```

PDF 使用本机 Chrome/Chromium headless，从 `schematic.html` 打印为 `schematic.pdf`，包含全部图纸页。
自动探测 macOS 的 Chrome/Chromium/Brave 与 Linux 的 `google-chrome`/`chromium`；也可显式指定：

```bash
node scripts/export-delivery.mjs input.json --out /tmp/delivery --pdf \
  --chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# 或设置 ELECANVS_CHROME=/path/to/chrome
```

要求本机已安装 Chrome/Chromium；未安装时会明确失败，不会伪造 PDF。CLI 仅使用 Node 内置模块，
不修改根依赖。PDF 会固定 Chromium 写入的 `CreationDate`/`ModDate`，并把 PDF `/ID` 清零，
且保持原字节长度以不破坏交叉引用表。不同 Chrome 版本/系统字体仍可能产生不同 PDF 渲染结果；
需要严格复现时固定 Chrome 版本与字体环境。

## 浏览器 / Node API

```ts
import { buildDeliveryPackage } from '@elecanvs/ir'

const result = buildDeliveryPackage(doc, {
  date: '2026-01-01',
  // 可选：浏览器可注入自己的 SVG 端子卡渲染器。
  // Node CLI 注入 terminal-plugin 的 buildTerminalStripSvg，避免包依赖成环。
  terminalCardSvg: (devices, { date }) => devices.map(renderTerminalStrip).join('\n'),
})

for (const file of result.files) {
  // file.path 是安全相对 POSIX 路径；file.content 是 UTF-8 文本；file.sha256 已计算。
  console.log(file.path, file.sha256)
}
console.log(result.manifest.statistics, result.manifest.filesSha256)
```

`buildDeliveryPackage`：

- 不引用 `node:fs`、`node:path` 或其他平台 API，可在浏览器和 Node 中运行。
- 先校验 IR schema 与引用完整性；非法输入抛出 `TypeError`，包含首个错误路径。
- 不读取系统时间、不使用随机值、不修改输入文档。
- 同一文档与同一 `date` 生成相同 UTF-8 文件字节；对象键顺序不影响结果，数组顺序仍是输入语义的一部分。
- `terminalCardSvg` 为可选回调；不传时仍生成确定性的 CSV/MD 端子卡。

底层图纸渲染器也可单独使用：

```ts
import { renderSchematicSvg, renderSchematicSheetSvg } from '@elecanvs/ir'

const firstPage = renderSchematicSvg(doc, { date: '2026-01-01' })
const allPages = doc.sheets?.map((sheet) =>
  renderSchematicSheetSvg(doc, sheet, { date: '2026-01-01' }),
)
```

## 验证

```bash
pnpm --filter @elecanvs/ir test
pnpm --filter @elecanvs/ir typecheck
pnpm exec eslint packages/ir/src/deliveryPackage.ts packages/ir/src/schematicSvg.ts
pnpm exec prettier --check packages/ir/src/deliveryPackage.ts packages/ir/src/schematicSvg.ts \
  packages/ir/test/deliveryPackage.test.ts scripts/export-delivery.mjs
node scripts/verify-docs.mjs
```

测试覆盖完整文件清单、逐文件 SHA-256/UTF-8 字节数、固定日期、同字节复现、对象键规范化、多页图纸、
端子卡渲染回调、非法日期、非法 IR、悬空端点、XML 文本转义与空文档。

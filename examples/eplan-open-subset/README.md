# EPLAN 风格开放子集示例

这些文件仅用于验证公开可描述的开放交换子集，**不是 EPLAN 官方格式，也不能作为私有项目文件导入 EPLAN**。格式边界见 [EPLAN_EXCHANGE.md](../../docs/EPLAN_EXCHANGE.md)。

- `open-subset.xml`：手写 XML，含设备、端口、端子、页、网络和导线折点。
- `autocad-components.csv`：AutoCAD Electrical 风格元件报表示例。
- `autocad-wires.csv`：AutoCAD Electrical 风格线号报表示例。
- `vendor-terminals.csv`：中文厂商端子表示例（UTF-8、分号分隔）。

```ts
import { readFile } from 'node:fs/promises' // 仅示例调用方；importers 根入口不使用 Node API
import {
  importEplanExchange,
  importAutocadElectricalCsv,
  importVendorCsv,
} from '@elecanvs/importers'

const xml = await readFile('examples/eplan-open-subset/open-subset.xml', 'utf8')
importEplanExchange(xml)
```

CSV 导入不需要文件 API，直接传入文件文本即可。

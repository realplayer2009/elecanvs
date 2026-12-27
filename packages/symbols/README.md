# @elecanvs/symbols

Elecanvs 内置 IEC 60617 / GB/T 4728、10 kV 与机器人符号库，包含端口锚点、中英文元数据、检索和自定义符号校验。

```ts
import { SYMBOL_LIBRARY, searchSymbols } from '@elecanvs/symbols'

// 支持中文、English、全拼（duanluqi）与拼音首字母（dlq）检索
const hits = searchSymbols(SYMBOL_LIBRARY, { query: 'dlq' })
```

外部符号批量导入从 `@elecanvs/symbols/bulk-import` 导出。MIT 许可，格式说明见仓库 [SYMBOL_IMPORT](https://github.com/realplayer2009/elecanvs/blob/main/docs/SYMBOL_IMPORT.md)。

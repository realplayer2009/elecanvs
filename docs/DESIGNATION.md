# IEC 81346 / GB/T 5094 代号与 IEC 61082 图纸约定

`@elecanvs/ir` 提供同构、无副作用的代号解析、文档检查和线圈—触点互引 API。检查均为**按需调用**，不会自动修改现有文档，也不会把旧式单级位号（如 `K1`、`QF1`）判为非法。

## 1. 结构代号

支持 GB/T 5094 / IEC 81346 常用的三层前缀结构：

```text
=A1+B2-K3
│  │  └─ 产品（-）
│  └──── 位置（+）
└─────── 功能面 / 功能单元（=）
```

- 层级顺序固定为 `=` → `+` → `-`，同一层级最多出现一次。
- 每段值以字母或下划线开始，后续可含字母、数字、`_`、`.`、`-`。
- 输入不去除首尾空白；最大长度为 128 个字符。
- 无前缀的 `K1` 视为旧式单级产品代号，并原样往返。
- `=A1-K3`、`-K3`、`+B2-K3` 等缺少前置层级的写法允许；顺序错误、重复层级和空段不允许。

```ts
import { formatDesignation, parseDesignation } from '@elecanvs/ir'

const result = parseDesignation('=A1+B2-K3')
if (result.ok) {
  console.log(result.designation.segments)
  // [{ level: 'function', prefix: '=', value: 'A1' }, ...]
  console.log(formatDesignation(result.designation)) // =A1+B2-K3
} else {
  console.error(result.errors)
}
```

`parseDesignation(input)` 返回 `{ ok: true, designation }` 或 `{ ok: false, errors }`。错误码如下：

| 错误码                            | 含义                                          |
| --------------------------------- | --------------------------------------------- |
| `DESIGNATION_EMPTY`               | 代号为空                                      |
| `DESIGNATION_TOO_LONG`            | 超过 128 个字符                               |
| `DESIGNATION_INVALID_CHARACTER`   | 含空白、中文、路径分隔符等非法字符            |
| `DESIGNATION_MISSING_VALUE`       | 前缀后缺少内容                                |
| `DESIGNATION_INVALID_VALUE_START` | 段值不以字母/下划线开始，或含其他非法段内字符 |
| `DESIGNATION_DUPLICATE_LEVEL`     | 同一层级出现多次                              |
| `DESIGNATION_LEVEL_ORDER`         | 层级顺序不是 `=`、`+`、`-`                    |

## 2. 文档级校验

```ts
import { validateDesignations } from '@elecanvs/ir'

const issues = validateDesignations(doc)
```

问题对象含 `code`、`severity`、`path`、`message`，设备相关问题另含 `deviceId`，图纸引用问题含 `sheetId`。

| 问题码                          | 级别    | 检查                                        |
| ------------------------------- | ------- | ------------------------------------------- |
| `INVALID_DESIGNATION`           | error   | 电气设备 `tag` 不符合上述语法               |
| `DUPLICATE_DESIGNATION`         | error   | 电气设备代号重复（忽略大小写）              |
| `MISSING_CROSS_REFERENCE_GROUP` | warning | `crossRefGroup` 找不到同名的完整设备代号    |
| `MISSING_SHEET_REFERENCE`       | error   | `sheetId` / `childSheetId` 指向不存在的图纸 |

`itemKind: 'annotation'` 的说明点允许空位号，不参与代号查重。

## 3. IEC 61082 轻量图纸约定检查

```ts
import { validateDrawingConventions } from '@elecanvs/ir'

const issues = validateDrawingConventions(doc)
```

检查 IR 中已能表达的标题栏信息：

- 文档：`title`、`metadata.project`、`metadata.projectCode`、非负整数 `metadata.revisionNumber`。
- 每页：`name`（页名）、`folioNumber`（图号/页号）、`paperSize`、`scale`。
- `folioNumber` 只允许字母、数字、`_`、`.`、`-`，不得含空白或路径分隔符；全图不得重复。
- `paperSize` 支持 `A0`–`A4`；`scale` 必须为正数形式的 `n:m`，不接受 `1:0`。

问题码为 `DRAWING_FIELD_MISSING`、`DRAWING_FIELD_INVALID`、`DRAWING_FOLIO_INVALID`、`DRAWING_FOLIO_DUPLICATE`、`DRAWING_SCALE_INVALID`。

> 这是 IEC 61082 的**轻量一致性检查**，不是完整标准合规认证；不检查图框几何、线型、字体、尺寸标注或签审流程。未提供 `sheets` 时按单页 `S1` / `主图纸` / `01` 检查。

## 4. 线圈—触点与跨页引用

```ts
import { applyCrossReferences, generateCrossReferences } from '@elecanvs/ir'

const references = generateCrossReferences(doc)
const updated = applyCrossReferences(doc) // 不可变更新，保留其他 meta 字段
```

分组规则：

1. 优先使用设备 `crossRefGroup`；未设置时按 IEC 产品段（如 `K1`）分组。
2. 线圈由 `electricalType: 'coil'` 端口识别；触点由 `contact_no`、`contact_nc`、`contact_changeover` 端口识别。
3. 普通常开/常闭触点按端口顺序两两配对，保留既有工程标签，例如 `13-14`、`21-22`。
4. 只有“至少一个线圈且至少一个触点”或“至少两个触点”的组才生成互引；孤立设备不生成。
5. 继电器组 `relay_strip` 按 `U{n}_COM/NO/NC` 端口分路，使用 `relayPrefix`、`relayStartNumber`、`relayChannelModes`、`relayDisabledPorts` 与端口 `disabled`，输出 `COM-NO/NC`、`COM-NO`、`COM-NC`。
6. 引用文字包含页号和页名，例如 `K1:13-14 (2.3 控制)` 和 `K1 (01 供电)`；多层结构代号保留完整形式，如 `=A1+B2-K1:13-14 (2.3 控制)`。

返回值 `CrossReferenceMap` 以设备 ID 为键：

```ts
{
  coilDeviceId: {
    coils: [],
    contacts: [{ deviceId, designation, sheet: { sheetId, folioNumber, title }, contactPairs, label }]
  },
  contactDeviceId: {
    coils: [{ deviceId, designation, sheet, label }],
    contacts: []
  }
}
```

`applyCrossReferences(doc, references?)` 把每个设备的引用写入：

- `meta.iecCrossReferences`：上述设备引用对象的 JSON 字符串。
- `meta.iecCrossReferencesVersion`：当前为 `'1'`。

该函数不修改输入；重复调用结果相等。设备退出互引组后，旧的生成字段会被清除，其他 `meta` 字段保持不变。API 只生成结构化数据与文字，不负责编辑器中的自动排版或显示。

## 5. 示例与验证

带完整 IEC 代号、两页图册和已生成互引的示例：[`iec-designation-cross-references.elecanvs.json`](../examples/iec-designation-cross-references.elecanvs.json)。

```bash
pnpm --filter @elecanvs/ir test
pnpm --filter @elecanvs/ir typecheck
pnpm --filter @elecanvs/ir build
node scripts/verify-docs.mjs
```

加载示例后，可调用 `validateDesignations(doc)` 与 `validateDrawingConventions(doc)`，两者均应返回空数组；调用 `applyCrossReferences(doc)` 应与示例中的生成字段一致。

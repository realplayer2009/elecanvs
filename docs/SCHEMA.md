# ElecanvsDocument JSON Schema

`ElecanvsDocument` 的公开 JSON Schema 用于让编辑器、AI 工具、CI 和第三方软件在不依赖 TypeScript 源码的情况下校验电气接线图 IR。

## 版本与规范

- Schema 版本：`0.1.0`
- JSON Schema 规范：Draft 2020-12
- `$id`：`https://elecanvs.dev/schema/0.1.0/elecanvs-document.schema.json`
- 规范文件：[`packages/ir/schema/elecanvs-document.schema.json`](../packages/ir/schema/elecanvs-document.schema.json)
- TypeScript 镜像：`ELECANVS_DOCUMENT_SCHEMA`，从 `@elecanvs/ir` 根入口导出

线束 / 电缆的芯线、屏蔽、双绞对、分支与接插件可选字段见 [HARNESS.md](HARNESS.md)，完整样例见 [`examples/shielded-twisted-harness.elecanvs.json`](../examples/shielded-twisted-harness.elecanvs.json)。

Schema 版本与 npm 包版本相互独立。当前文档的 `schemaVersion` 必须精确为 `0.1.0`；`SUPPORTED_SCHEMA_VERSIONS` 目前也只包含该版本。

历史 `0.0.x` 文档需先通过 `migrateDocument` 显式迁移并重新校验；支持范围、迁移保证与新增步骤见 [COMPATIBILITY.md 的 schema 版本与迁移](COMPATIBILITY.md#schema-版本与迁移)。

## 获取 Schema

### Node ESM

Node.js 22.13 及以上支持带导入属性的 JSON 导入：

```js
import schema from '@elecanvs/ir/schema' with { type: 'json' }

console.log(schema.$id)
```

### CommonJS / createRequire

```js
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const schema = require('@elecanvs/ir/schema')

console.log(schema.$id)
```

### 文件系统

`@elecanvs/ir/schema` 是包内真实 JSON 文件的导出，不经过构建或运行时转换。需要直接读取文件时，可先解析子路径：

```js
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const schemaPath = require.resolve('@elecanvs/ir/schema')
const schema = JSON.parse(readFileSync(schemaPath, 'utf8'))
```

在仓库内也可以直接读取 [`packages/ir/schema/elecanvs-document.schema.json`](../packages/ir/schema/elecanvs-document.schema.json)。该文件会随 `@elecanvs/ir` npm 包一起发布。

## 使用 Ajv 校验

`@elecanvs/ir` 已依赖 Ajv，并内置 Draft 2020-12 校验器。第三方项目可复用同一份公开 Schema：

```js
import Ajv2020 from 'ajv/dist/2020.js'
import schema from '@elecanvs/ir/schema' with { type: 'json' }

const ajv = new Ajv2020({
  allErrors: true,
  strictNumbers: true,
  allowUnionTypes: true,
})
const validate = ajv.compile(schema)

const document = JSON.parse(process.argv[2] ?? '{}')
if (!validate(document)) {
  console.error(validate.errors)
  process.exitCode = 1
}
```

其他支持 Draft 2020-12 的 JSON Schema 校验器也可以使用同一份文件。若校验器不支持 `oneOf`、`$defs` 或 Draft 2020-12，请先升级校验器。

## 与 `validateDocument` 的关系

`@elecanvs/ir` 提供两层校验：

| API                             | 校验范围                               | 适用场景                               |
| ------------------------------- | -------------------------------------- | -------------------------------------- |
| `validateDocumentSchema(input)` | 仅 JSON Schema 结构约束                | 外部工具、编辑器输入提示、CI 结构门禁  |
| `validateDocument(input)`       | 先执行 JSON Schema，再执行语义专有检查 | 保存、导入、Patch 应用前的完整文档校验 |

对可由 JSON 表达的文档，结构层面的判定一致：Schema 拒绝的文档，`validateDocument` 一定拒绝。但 Schema 通过不等于 `validateDocument` 通过，因为还有 JSON Schema 无法表达的跨条目语义约束。

当前 `validateDocument` 的有意语义专有检查包括：

- 设备、导线、分组框、跨图引用、电源母线之间的 cell id 唯一性；
- 单台设备或单个电源母线内部的端口 id 唯一性；
- 与结构约束重复的可读性检查，用于给出更友好的中文错误信息。
- 线束芯线号与引用、双绞对成员、分支芯线、接插件设备 / 端口映射及导线 `coreId` 的一致性（详见 [HARNESS.md](HARNESS.md#校验)）。

测试在 [`packages/ir/src/schema.test.ts`](../packages/ir/src/schema.test.ts) 中使用表驱动 corpus 锁定这些行为：结构性非法样例由两者共同拒绝；重复 id 等语义专有样例显式断言 Schema 通过、`validateDocument` 拒绝。

> `NaN`、`Infinity` 等不是合法 JSON 数值。内置 Ajv 使用 `strictNumbers: true`，因此这类 JavaScript 值在 Schema 层就会被拒绝，不属于“Schema 通过、仅语义层拒绝”的差异。

跨实体引用完整性（例如导线引用了不存在的设备端口）由独立的 `validateDocumentIntegrity` 负责；ERC 电气规则检查也独立于 Schema。需要完整工程校验时，应同时运行相应检查。

## 兼容政策

- 同一 `0.1.0` Schema 内只接受不改变判定结果的描述、格式或文档修正。
- 新增可选字段、扩展枚举或放宽约束属于向后兼容变更，但仍应提升 Schema 版本并更新迁移说明。
- 删除字段、修改字段类型、收紧约束或改变必填关系属于破坏性变更，必须发布新的 `schemaVersion`，并提供迁移步骤与往返测试。
- Schema 对大多数结构对象设置 `additionalProperties: false`；未知字段会被拒绝。扩展 IR 时必须同步更新 Schema、TypeScript 类型、示例和测试。
- Schema 只描述结构与局部约束，不承诺替代语义校验、引用完整性校验或 ERC。

## 验证

```bash
pnpm --filter @elecanvs/ir test
pnpm --filter @elecanvs/ir typecheck
npm pack --dry-run --json
```

`npm pack --dry-run --json` 应在 `@elecanvs/ir` 包目录执行，用于确认 `schema/elecanvs-document.schema.json` 包含在发布文件中。

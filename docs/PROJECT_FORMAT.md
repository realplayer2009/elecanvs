# `.elecanvs` 项目包格式（v1）

`.elecanvs` 是 elecanvs 的单文件项目交换格式：一个 UTF-8 JSON 文本，包含图纸 IR、项目清单及可选资源。文件扩展名为 `.elecanvs`，`format` 固定为 `elecanvs-project`，`formatVersion` 当前为 `1`。

实现位于同构包 `@elecanvs/ir`，浏览器与 Node 共用，根入口不依赖 `node:*`，也不引入额外运行时依赖。

## 与普通 IR JSON 的区别

| 格式             | 用途                           | 内容                                                                         |
| ---------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| `.elecanvs.json` | 编辑器保存/加载单张 IR 图纸    | 仅 `ElecanvsDocument`，由 `validateDocumentSchema` 校验                      |
| `.elecanvs`      | 项目打包、迁移、版本归档与交换 | `manifest` + `document` + `resources`，带清单、资源大小与 SHA-256 完整性校验 |

普通 IR JSON 不包含项目名称、应用版本、创建/更新时间、资源清单或完整性摘要。项目包内嵌的 `document` 仍是标准的 `ElecanvsDocument`，因此原有 IR 校验、迁移与绘图逻辑可以继续复用。

## 顶层结构

```ts
interface ElecanvsProjectPackage {
  format: 'elecanvs-project'
  formatVersion: 1
  manifest: ProjectManifest
  document: ElecanvsDocument
  resources: ProjectResource[]
}
```

示例（省略了文档内部字段）：

```json
{
  "format": "elecanvs-project",
  "formatVersion": 1,
  "manifest": {
    "id": "project-fixed-id",
    "name": "风机控制柜",
    "appVersion": "0.2.0",
    "schemaVersion": "0.1.0",
    "createdAt": "2026-01-01T00:00:00.000Z",
    "updatedAt": "2026-01-02T00:00:00.000Z",
    "documentHash": "<64 位小写 SHA-256 hex>",
    "resources": [
      {
        "path": "symbols/custom-symbols.json",
        "mediaType": "application/json",
        "size": 42,
        "sha256": "<64 位小写 SHA-256 hex>"
      }
    ]
  },
  "document": { "schemaVersion": "0.1.0", "...": "完整 ElecanvsDocument" },
  "resources": [
    {
      "path": "symbols/custom-symbols.json",
      "mediaType": "application/json",
      "content": "[]",
      "size": 2,
      "sha256": "<64 位小写 SHA-256 hex>"
    }
  ]
}
```

### manifest 字段

| 字段            | 类型     | 说明                                                                            |
| --------------- | -------- | ------------------------------------------------------------------------------- |
| `id`            | `string` | 项目 id；创建时优先使用 `crypto.randomUUID()`，无该 API 时回退到时间戳 + 随机串 |
| `name`          | `string` | 项目显示名；默认 `document.title`                                               |
| `appVersion`    | `string` | 写入项目包的 elecanvs 应用版本                                                  |
| `schemaVersion` | `string` | 内嵌 IR 的 schema 版本，创建时取 `document.schemaVersion`                       |
| `createdAt`     | `string` | ISO 8601 创建时间                                                               |
| `updatedAt`     | `string` | ISO 8601 更新时间                                                               |
| `documentHash`  | `string` | 规范化文档的 SHA-256，64 位小写 hex                                             |
| `resources`     | `array`  | 资源摘要，**不含 `content`**；与 `resources` 按 `path` 一一对应                 |

创建包时若未提供时间戳，`createdAt` 与 `updatedAt` 使用同一次 `new Date().toISOString()`。固定 `id`、时间和输入后，序列化结果确定。

### resource 字段

| 字段        | 类型     | 说明                                                        |
| ----------- | -------- | ----------------------------------------------------------- |
| `path`      | `string` | 安全的相对 POSIX 风格路径，如 `symbols/custom-symbols.json` |
| `mediaType` | `string` | MIME 类型，如 `application/json`、`text/plain`              |
| `content`   | `string` | 资源文本内容；当前版本不定义二进制资源编码                  |
| `size`      | `number` | `content` 按 UTF-8 编码后的字节数，非负安全整数             |
| `sha256`    | `string` | `content` 原始文本按 UTF-8 编码后的 SHA-256，64 位小写 hex  |

`createProjectPackage({ customSymbols })` 会将自定义符号数组以 2 空格缩进 JSON 写入 `symbols/custom-symbols.json`，并在 `manifest.resources` 中登记摘要。`getProjectCustomSymbols` 只读取该固定路径；内容缺失、不是合法 JSON 或不是数组时返回 `null`。

## 哈希算法

### 文档哈希

1. 对 `document` 生成 canonical JSON：对象键按字典序递归排序，数组保持原顺序，无空格或换行。
2. 将 canonical JSON 按 UTF-8 编码。
3. 计算 SHA-256，输出 64 位小写 hex。
4. 与 `manifest.documentHash` 比较。

```ts
documentHash = sha256Hex(canonicalJson(document))
```

canonical JSON 采用 JSON 语义：非有限数转为 `null`，对象中 `undefined` 属性被省略，数组中 `undefined`/空位转为 `null`。循环引用会抛 `TypeError`；由 JSON 解析得到的项目文档不存在循环引用。

### 资源哈希

资源哈希直接针对 `content` 文本，不进行 canonical JSON 排序：

```ts
size = new TextEncoder().encode(content).byteLength
sha256 = sha256Hex(content)
```

即使资源 MIME 为 JSON，也不会改变其原始字节。读取时同时核对资源声明的 `size`/`sha256` 与 `manifest.resources` 摘要。

> SHA-256 用于检测意外损坏和内容不一致，不是数字签名。格式不提供来源认证或防恶意篡改承诺；不要仅凭哈希成功就信任并执行资源内容。

## 安全限制

默认上限（可通过 `parseProjectPackage` 的 options 单独调小或调整）：

| 限制                    | 默认值                       |
| ----------------------- | ---------------------------- |
| 整个项目包 UTF-8 字节数 | `20 * 1024 * 1024`（20 MiB） |
| 资源数量                | `64`                         |
| 单个资源 UTF-8 字节数   | `5 * 1024 * 1024`（5 MiB）   |

资源路径规则：

- 非空、相对路径，只允许 `[A-Za-z0-9._/-]`。
- 不得以 `/` 开头，不得包含反斜杠、控制字符或空路径段。
- 不得包含 `.` 或 `..` 路径段，不得以 `/` 结尾。
- `resources` 中不得重复；`manifest.resources` 中也不得重复。

解析器只把资源当作文本数据，不解析 SVG/XML、不加载 URL、不访问文件系统，也不执行资源内容。调用方若将资源写入磁盘或渲染，仍应使用额外的路径约束和内容安全策略。

## 校验与错误

`parseProjectPackage(text, options?)` 永不抛异常，返回：

```ts
type ProjectParseResult =
  | { ok: true; project: ElecanvsProjectPackage; warnings: string[] }
  | { ok: false; issues: ProjectIssue[] }
```

每个 issue 包含 `code`、`message`，可附带 `path`、`expected`、`actual`、`suggestion`。主要错误码：

| 错误码                         | 含义                                  |
| ------------------------------ | ------------------------------------- |
| `PROJECT_TOO_LARGE`            | 包超过字节上限                        |
| `PROJECT_JSON_INVALID`         | JSON 语法错误                         |
| `PROJECT_FORMAT_INVALID`       | 根节点或 `format` 不合法              |
| `PROJECT_VERSION_UNSUPPORTED`  | `formatVersion` 不受支持              |
| `PROJECT_MANIFEST_INVALID`     | 清单字段、类型或摘要格式错误          |
| `PROJECT_DOCUMENT_INVALID`     | 内嵌 IR 未通过 JSON Schema            |
| `PROJECT_RESOURCE_UNSAFE_PATH` | 资源路径不安全                        |
| `PROJECT_RESOURCE_TOO_LARGE`   | 单资源超过字节上限                    |
| `PROJECT_RESOURCE_TOO_MANY`    | 资源数量超过上限                      |
| `PROJECT_RESOURCE_DUPLICATE`   | 资源路径重复                          |
| `PROJECT_RESOURCE_INVALID`     | 资源字段或清单对应关系错误            |
| `PROJECT_HASH_MISMATCH`        | 文档/资源内容与声明的大小或哈希不一致 |

校验可能一次返回多个问题。文档 schema 错误使用首条错误定位到 `document.<path>`；哈希错误给出重新计算的 `expected` 与包内声明的 `actual`。

## API

```ts
export function sha256Hex(input: string | Uint8Array): string
export function canonicalJson(value: unknown): string
export function isSafeProjectResourcePath(path: unknown): path is string
export function createProjectPackage(input: {
  document: ElecanvsDocument
  name?: string
  appVersion: string
  id?: string
  createdAt?: string
  updatedAt?: string
  customSymbols?: unknown[]
}): ElecanvsProjectPackage
export function serializeProjectPackage(pkg: ElecanvsProjectPackage): string
export function parseProjectPackage(
  text: string,
  options?: { maxBytes?: number; maxResources?: number; maxResourceBytes?: number },
): ProjectParseResult
export function getProjectResourceText(project: ElecanvsProjectPackage, path: string): string | null
export function getProjectCustomSymbols(project: ElecanvsProjectPackage): unknown[] | null
```

`createProjectPackage` 在文档不合法时抛 `Error`，消息包含首条 schema 错误路径与原因。`serializeProjectPackage` 输出 2 空格缩进 JSON；文件编码为 UTF-8。

## 版本策略

- `formatVersion` 与 IR 的 `schemaVersion` 是两条独立版本线。
- 当前读取器只接受 `formatVersion === 1`。未来若引入不兼容的字段、资源编码或校验语义，应递增格式版本。
- 不兼容版本返回 `PROJECT_VERSION_UNSUPPORTED`，不应静默按旧规则解释。
- 兼容性新增（如新的可选字段）可在 v1 内演进，但读取器应忽略未知字段，且不得改变既有文档/资源哈希的计算方式。
- 旧版 IR 应先通过 `@elecanvs/ir` 的迁移能力升级，再封装为项目包；项目包读取器不会自动改写 `document`。

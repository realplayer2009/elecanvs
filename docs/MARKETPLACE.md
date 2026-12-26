# 符号与模板市场（E5）

`@elecanvs/symbols/marketplace` 是**离线、纯函数**的市场索引与安装模块。调用方提供已获取的 JSON；模块不发起网络请求、不读写文件、不执行插件代码。

```ts
import {
  validateMarketplaceIndex,
  validateMarketplacePackage,
  installMarketplacePackage,
} from '@elecanvs/symbols/marketplace'

const index = validateMarketplaceIndex(indexJson)
if (!index.valid || !index.value) throw new Error(JSON.stringify(index.issues))
const ref = index.value.packages[0]!
const checked = validateMarketplacePackage(ref, packageJson)
const installed = installMarketplacePackage(ref, packageJson)
if (!installed.valid) throw new Error(JSON.stringify(installed.issues))
// 宿主持久化 installed.customSymbols 与 installed.templates；可另存 installed.symbolPack。
```

完整可运行 fixture 与安装示例见 [examples/plugins/marketplace/index.json](../examples/plugins/marketplace/index.json) 与 [examples/plugins/README.md](../examples/plugins/README.md)。

## 索引格式

```json
{
  "format": "elecanvs-marketplace-index",
  "formatVersion": 1,
  "name": "Example community index",
  "packages": [
    {
      "id": "community-pack",
      "version": "1.0.0",
      "name": "Community pack",
      "description": "Optional description",
      "author": "Community",
      "license": "MIT",
      "source": { "kind": "inline" },
      "sha256": "<64 lowercase hex characters>",
      "entries": [
        { "kind": "symbol", "id": "community_sensor" },
        { "kind": "template", "id": "community-cell" }
      ]
    }
  ]
}
```

- 包 id 使用小写标识符，允许字母、数字与 `-`、`_`、`.` 分段；版本必须是完整 SemVer。
- `id + version` 在索引内唯一；`entries` 内 `kind + id` 唯一且非空。
- `source.kind` 为 `inline`（内容已随调用提供）、`local` 或 `git`；后两者要求非空 `source.uri`。
- `license` 必填，建议使用 SPDX 标识符。
- `sha256` 是**包内容**的哈希，不是索引文件、下载响应或压缩包字节的哈希。

## 包格式与哈希

```json
{
  "format": "elecanvs-marketplace-package",
  "formatVersion": 1,
  "id": "community-pack",
  "version": "1.0.0",
  "symbols": [],
  "templates": [{ "key": "community-cell", "title": "Community cell", "document": {} }]
}
```

`symbols` 和 `templates` 至少存在一个；提供时不得是空数组。符号通过 `normalizeCustomSymbol` 校验，模板通过 IR `validateDocument` 校验。包 id/version 必须与索引一致，内容中的符号 id/模板 key 必须与 `entries` 双向对应。

哈希算法：

1. 将包 JSON 递归规范化：对象键按字典序排序，数组保持顺序。
2. 使用无空格的紧凑 JSON 字符串。
3. 对 UTF-8 字节计算 SHA-256，输出 64 位小写十六进制。

```ts
import { canonicalMarketplaceJson, hashMarketplacePackage } from '@elecanvs/symbols/marketplace'

const canonical = canonicalMarketplaceJson(packageJson)
const sha256 = hashMarketplacePackage(packageJson)
```

因此 `{"b":1,"a":[2]}` 的规范化结果为 `{"a":[2],"b":1}`；重新序列化、格式化或改变对象键顺序不影响哈希。模板内自动生成的 id、日期等内容则属于包内容，会改变哈希。

## 校验与信任模型

`validateMarketplaceIndex` 校验结构、来源元数据、版本、哈希格式和重复项；`validateMarketplacePackage` 进一步校验：

- 包格式版本、id 与版本是否匹配索引。
- 规范化内容 SHA-256 是否等于索引声明值。
- 符号是否合法：id、SVG 安全性、几何、端口、名称等，复用现有 customSymbol 校验。
- 模板 IR 是否合法：schema、唯一性、语义约束，复用现有 IR 校验。
- 是否遗漏、伪造或重复索引条目。

**哈希不是信任证明**：攻击者若能同时控制内容和索引，可以重新计算哈希。SHA-256 只保证内容与受信索引声明一致。生产环境还需固定索引来源、人工审核许可证与发布者、签名/可复现构建、隔离渲染；不要仅凭哈希执行内容。

## 一键安装

`installMarketplacePackage(ref, packageJson)` 是原子纯函数：全部校验通过才返回 `{ valid: true, ... }`，否则返回 `{ valid: false, issues }`。

成功结果：

| 字段                               | 用途                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| `packageId` / `version` / `sha256` | 安装记录与审计                                                                         |
| `customSymbols`                    | 可直接合并到本地自定义符号的已验证数据                                                 |
| `symbolPack`                       | 存在符号时生成 `elecanvs-symbol-pack`，附 provenance（包、版本、发布者、许可证、来源） |
| `templates`                        | `{ key, title, document }` 数组，可直接加入模板注册表                                  |

调用方应自行实现持久化、冲突策略与撤销。例如符号 id/模板 key 已存在时可选择拒绝、覆盖或保留两者；本模块不读取当前本地状态，也不静默覆盖。当前安装结果不含持久化副作用，可在写入前自由检查或丢弃。

## 错误与限制

- 结构化错误为 `{ path, code, message }`，例如 `SHA256_MISMATCH`、`PACKAGE_VERSION_MISMATCH`、`UNSAFE_SVG_SCRIPT`、`DUPLICATE_SYMBOL`、`IR_VALIDATION`、`MISSING_CONTENT`。
- 不下载包、不验证 TLS、不解析 git、不做真实网络安装；`source.uri` 仅作为来源/provenance 元数据。
- 不提供远程仓库、用户评分、签名、撤销列表或沙箱。
- 不支持包间依赖、增量更新、冲突自动合并和真实卸载。
- 内容大小、索引分页与下载重试由宿主实现；校验是同步的，超大内容应由宿主预先限制大小或放入 worker。

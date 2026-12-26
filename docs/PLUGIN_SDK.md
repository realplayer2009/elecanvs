# 插件 SDK（E4）

`@elecanvs/plugin-sdk` 提供零运行时依赖、浏览器/Node 同构的 TypeScript 插件契约。SDK 负责**声明、清单校验、SemVer 兼容检查和生命周期编排**；宿主负责模块解析、沙箱、权限、数据校验与持久化。

## 快速开始

```ts
import { definePlugin } from '@elecanvs/plugin-sdk'

export default definePlugin({
  manifest: {
    format: 'elecanvs-plugin',
    formatVersion: 1,
    id: 'my-symbol-pack',
    name: 'My symbol pack',
    version: '1.0.0',
    entry: './dist/plugin.js',
    sdk: '^1.0.0',
    elecanvs: '^1.1.0',
    license: 'MIT',
  },
  contributions: [
    {
      kind: 'symbolPack',
      id: 'my-symbols',
      name: 'My symbols',
      version: '1.0.0',
      symbols: [],
    },
  ],
  activate() {},
})
```

可直接运行的仓库外示例见 [examples/plugins/README.md](../examples/plugins/README.md)。示例覆盖 symbolPack、templatePack、exporter 三类钩子，并演示市场包安装。

## 清单格式

清单是普通 JSON 对象，不执行其中任何字段。

| 字段                                 | 必填 | 规则                                                                       |
| ------------------------------------ | ---- | -------------------------------------------------------------------------- |
| `format`                             | 是   | 固定 `elecanvs-plugin`                                                     |
| `formatVersion`                      | 是   | 固定整数 `1`，未来不兼容变更递增                                           |
| `id`                                 | 是   | 小写 kebab-case，如 `community-demo-plugin`                                |
| `name`                               | 是   | 非空展示名                                                                 |
| `version`                            | 是   | SemVer，如 `1.2.3`                                                         |
| `entry`                              | 否   | 默认 `./index.js`；必须是 `./` 开头的相对路径，不得含 `..`、反斜杠或 `://` |
| `description` / `author` / `license` | 否   | 展示与分发元数据                                                           |
| `sdk`                                | 否   | SDK SemVer range，默认 `^1.0.0`；必须接受当前 SDK `1.0.0`                  |
| `elecanvs`                           | 否   | 宿主 elecanvs 版本范围，默认 `*`                                           |
| `requires`                           | 否   | 需先安装的插件 id 数组                                                     |

`validatePluginManifest(input)` 返回 `{ valid, issues, manifest? }`，校验后对象才带默认值。`formatPluginError(issue)` 输出单行 `[CODE] message | path=… | fix=…`，可直接展示给用户。

## 扩展点

```ts
type PluginContribution =
  | { kind: 'symbolPack'; id: string; name: string; version: string; symbols: readonly unknown[] }
  | {
      kind: 'templatePack'
      id: string
      name: string
      version: string
      templates: readonly { key: string; title: string; document: unknown }[]
    }
  | {
      kind: 'exporter'
      id: string
      formats: readonly string[]
      export(input: { document: unknown }, options?: unknown): unknown
    }
```

- **symbolPack**：数据由宿主复用 `@elecanvs/symbols` 的 customSymbol 校验；SDK 不猜测内部结构。
- **templatePack**：`document` 必须是 `ElecanvsDocument`，由宿主调用 `validateDocument`。
- **exporter**：纯函数导出钩子；宿主决定支持的格式、输出位置和权限。

扩展点描述的是能力，不是 UI 组件注册。插件不能借此直接访问画布、编辑器状态或文件系统。

## 加载与生命周期

```ts
import { loadPlugin } from '@elecanvs/plugin-sdk'

const loaded = await loadPlugin({
  host: { sdkVersion: '1.0.0', elecanvsVersion: '1.1.0', register },
  load: () => import('./my-plugin.js'),
  installedPluginIds: ['base-plugin'],
})
if (!loaded.ok) throw new Error(JSON.stringify(loaded.issues))
await loaded.deactivate() // 幂等
```

1. 校验宿主 SDK 与插件 SDK 兼容性。
2. 调用宿主提供的 `load` 工厂，SDK **不会**按 `entry` 自动读取或导入文件。
3. 重新校验插件返回的清单，检查宿主版本与 `requires`。
4. 校验 contributions 数组与各钩子的函数/数组形状，逐项调用 `host.register`。
5. 调用 `activate(host)`；失败时尝试 `deactivate` 并保留原始错误。
6. `deactivate()` 由加载结果提供且幂等；宿主仍须自行撤销 `register` 产生的注册项。

错误码包括 `UNSUPPORTED_FORMAT_VERSION`、`UNSUPPORTED_SDK`、`UNSUPPORTED_HOST_VERSION`、`MISSING_DEPENDENCY`、`INVALID_ENTRY`、`INVALID_SYMBOL_PACK`、`INVALID_TEMPLATE_PACK`、`INVALID_EXPORTER`、`UNKNOWN_CONTRIBUTION`、`FACTORY_FAILED` 和 `ACTIVATION_FAILED`。

## 版本策略

- 插件版本遵循 SemVer；清单格式版本独立管理，当前仅接受 `1`。
- `^1.0.0` 接受 `[1.0.0, 2.0.0)`；零主版 `^0.2.3` 仅接受 `[0.2.3, 0.3.0)`。
- 支持 `*`、精确/部分版本、`>`/`>=`/`<`/`<=`/`=`、`^`、`~`、`||` 与 `1.0.0 - 2.0.0` 连字符范围；比较遵循 SemVer prerelease 优先级。
- SDK 破坏性 API 变更递增主版本；新增可选能力递增次版本；兼容修复递增补丁版本。
- `elecanvs` range 是声明，不是授权。宿主仍可基于安全策略拒绝加载。

## 安全与限制

- **信任边界在宿主**：清单、contribution 数据、工厂返回值和 exporter 输出均不可信。
- SDK 零依赖、无网络/文件系统/进程 API；其源码不导入 `node:*`。Node 专用 loader、哈希工具与持久化应放宿主或独立子路径。
- `loadPlugin` 不是沙箱。任意 JS 工厂和 exporter 都可能产生副作用；生产环境必须使用隔离的 worker/iframe/进程。
- 注册不是事务：如果后续 contribution 或 activate 失败，已注册项可能仍存在。宿主应使用临时注册表，成功时合并，失败时丢弃。
- SDK 不校验符号 SVG、模板 IR、导出内容安全；宿主必须复用 symbols/IR 校验器。
- 示例与 SDK 不包含真实市场下载器，也不实现插件 UI。

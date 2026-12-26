# 兼容性与弃用政策

本文定义 elecanvs 的版本承诺、稳定边界与迁移规则。发布流程见 [RELEASE.md](RELEASE.md)，IR 与项目包字段见 [SCHEMA.md](SCHEMA.md) 和 [PROJECT_FORMAT.md](PROJECT_FORMAT.md)，dsh 宿主验证结果见 [DSH_INTEGRATION.md](DSH_INTEGRATION.md)。

## 版本与 SemVer

- 项目当前为 `1.0.0`。自 `1.0.0` 起，npm 包版本遵循 SemVer：不兼容的公共 API 变更必须提升 major，兼容新增提升 minor，兼容修复提升 patch。
- `0.x` 阶段的兼容约定已结束：当时同一 patch 内保持兼容，minor 可增加能力，破坏性变更至少提升 minor。`1.x` 期间破坏性变更只在下一个 major 版本发生，并提前在 [RELEASE.md](RELEASE.md) 与 CHANGELOG 中给出迁移与弃用说明。
- 版本号、`schemaVersion` 与 `.elecanvs` 的 `formatVersion` 是三条独立版本线，不能互相推断。包升级不自动升级文件格式，文件升级也不要求同步升级所有 npm 包。
- 文档标注“已验证”不等于承诺支持所有未测试的版本；支持范围以本文和发布说明为准。

## 稳定级别与承诺表面

| 表面                                            | 稳定级别                      | 同一 minor 的承诺                                                           | 升级前必须检查                          |
| ----------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------- | --------------------------------------- |
| `ElecanvsDocument` / JSON Schema                | 数据契约，优先兼容            | 既有合法文档可读取、校验并往返；校验结论不因补丁升级改变                    | `schemaVersion`、迁移说明、往返 fixture |
| `.elecanvs` 项目包 `formatVersion: 1`           | 持久化契约                    | 既有项目包可打开；新增资源 / 可选字段不改变旧文件含义                       | manifest、SHA-256 与资源路径            |
| `@elecanvs/ir` 根导出                           | 公共库 API，持续演进          | 函数签名、默认行为、错误码与既有类型不被破坏                                | API 导出、schema 子路径与迁移           |
| `@elecanvs/bridge-protocol`                     | 跨宿主消息契约                | 既有消息类型、校验器与失败语义保持兼容                                      | editor / dsh-plugin 同步版本            |
| `@elecanvs/symbols` 与符号包 v1                 | 资产 / 导入契约               | 既有符号 id 与包字段不重命名；新增符号为兼容扩展                            | 自定义符号、符号包 provenance           |
| `@elecanvs/importers`                           | 格式 API，持续演进            | 既有导入函数可调用；已支持格式不被静默删除                                  | 输入版本范围与导入统计字段              |
| `@elecanvs/terminal-plugin`                     | 公共库 + 工具 API，持续演进   | 既有导出、`terminal_*` 工具必需参数与返回语义保持兼容                       | 端子设备 / 短接数据与工具错误码         |
| `@elecanvs/dsh-plugin` 与 `@elecanvs/dsh-utils` | 宿主集成                      | 既有 `elecanvs_*` 工具名、必需参数、输出 schema 与 `clientTabName` 保持兼容 | DSH 版本、Cordis patch 与桥接协议       |
| `@elecanvs/mcp-server`                          | MCP / CLI 契约，持续演进      | 既有工具名、必需参数、退出码与 JSON 语义保持兼容                            | 客户端版本、默认写行为与沙箱配置        |
| `@elecanvs/editor`                              | 私有产品，不提供 npm API 保证 | 文件格式兼容；UI 和内部模块可演进                                           | 编辑器归档版本与示例项目                |

公共 TypeScript 类型与运行时导出也属于 API；即使 JavaScript 可调用，收紧类型、改变默认值或改变错误类型仍可能破坏调用方。

## schema 版本与迁移

当前唯一支持读写与校验的文档版本是 `schemaVersion: 0.1.0`，`SUPPORTED_SCHEMA_VERSIONS` 也只包含该版本。Schema 以 `@elecanvs/ir/schema` 发布，`$id` 固定为 `https://elecanvs.dev/schema/0.1.0/elecanvs-document.schema.json`。字段规则见 [SCHEMA.md](SCHEMA.md)。

为兼容早期文件，`migrateDocument` 另外接受两类历史输入，但它们不是可持久化读写的目标版本：

| 历史输入                               | 迁移路径                  | 处理                                                         |
| -------------------------------------- | ------------------------- | ------------------------------------------------------------ |
| 缺少 `schemaVersion` 的 `0.0.0` 旧文档 | `0.0.0 -> 0.0.1 -> 0.1.0` | 标记历史版本，为缺失的 `metadata` 补空对象，再升级至 `0.1.0` |
| 显式 `schemaVersion: 0.0.1`            | `0.0.1 -> 0.1.0`          | 为缺失的 `metadata` 补空对象，再升级至 `0.1.0`               |

其他历史版本、未来版本与无法识别的版本号均返回 `UNSUPPORTED_SCHEMA_VERSION`；格式错误的版本值返回 `INVALID_DOCUMENT`。迁移器不会按“最接近版本”猜测解析。

- **同一 `schemaVersion` 内**只做不改变校验结论的描述 / 注释修正；需要修改机器可读约束时必须发布新版本。
- 新增可选字段、扩展枚举或放宽约束虽然对旧文档更友好，也属于 schema 演进，应提升 schema 版本，避免不同工具对同一版本号产生不同判定。
- 删除字段、改变类型、把可选改为必填、收紧约束、改变默认值含义或新增互斥规则属于破坏性变更。
- 破坏性变更必须提供迁移步骤，且不会静默丢弃字段、修改接线语义或降低 ERC 阻断级别。
- 读取到未知 `schemaVersion` 时返回 `UNSUPPORTED_SCHEMA_VERSION`，不得按“最接近版本”猜测解析。
- `packages/ir/src/migrations` 已注册上述历史迁移链；旧版本 fixture 位于 `packages/ir/src/migrations/fixtures/legacy-0.0.0.json`，测试覆盖多跳、显式中间版本、幂等、未知版本与坏文档。
- 迁移是显式调用：`migrateDocument(input, targetVersion?)` 不修改输入，按注册顺序执行最短迁移路径，并在结束后重新执行 `validateDocument` 的结构与语义校验。读取旧文档与写入新文档应显式区分，自动保存不得偷偷升级格式。
- 迁移失败返回 `INVALID_DOCUMENT`，不会返回部分迁移结果；已处于 `0.1.0` 的合法文档返回 `migrated: false` 与空 `steps`。

### 如何新增迁移步骤

1. 在 `packages/ir/src/schema.ts` 更新 `ELECANVS_SCHEMA_VERSION` 与 `SUPPORTED_SCHEMA_VERSIONS`，并同步 `packages/ir/schema/elecanvs-document.schema.json` 和 TypeScript Schema 镜像，保持 parity 测试通过。
2. 在 `packages/ir/src/migrations/fixtures/` 增加旧版本 JSON fixture；fixture 必须能复现真实旧文件形状，不得直接复制新版本后只改版本号。
3. 在 `packages/ir/src/migrations/index.ts` 的 `MIGRATIONS` 注册一个纯函数步骤，声明 `from`、`to`、`description` 与 `migrate`；每一步只做可解释的规范化，不删除字段或改变接线语义。
4. 在 `packages/ir/src/migrations/migrations.test.ts` 覆盖单步、多跳、幂等、输入不可变、迁移后 `validateDocument` 通过，以及未知版本、错误目标和坏文档的拒绝路径。
5. 更新本章与 [SCHEMA.md](SCHEMA.md)，然后运行 `pnpm --filter @elecanvs/ir test`、`pnpm --filter @elecanvs/ir typecheck` 和文档校验。

## 弃用周期

对公共 API、工具名、CLI 标志、配置项与文档标记：

1. 在 CHANGELOG、对应指南和运行时错误 / 警告中标注弃用，并给出替代项；
2. 至少在**两个后续 minor 版本且不少于 90 天**内继续可用，以较晚者为准；重大安全漏洞或法律风险可缩短，但必须说明；
3. 弃用期结束后才可在下一个 major 中移除；
4. 移除必须同步更新测试、示例、Skill 与客户端配置，并在发布说明给出迁移。

仅打印“deprecated”而不说明替代项和移除版本，不视为完成弃用。

## MCP 与 dsh 工具契约

“工具契约”包括工具名、参数名、必需性、参数类型、默认值、错误码、返回 JSON 的结构与副作用。以下属于兼容扩展：

- 新增可选参数，既有调用不传时行为不变；
- 新增工具、子命令或只读能力；
- 在调用方可安全忽略新增字段的前提下增加返回字段。

以下属于破坏性变更：

- 删除 / 重命名工具、参数、命令或标志；把已有可选参数改为必填；
- 改变 `write`、`read-only`、预览、ERC 门禁、原子写、沙箱或并发检查的默认语义；
- 改变退出码、错误码含义或既有 JSON 字段的类型 / 必需性；
- 让既有合法请求开始返回错误，或让既有错误请求开始被接受并产生副作用。

MCP 传输端点与 HTTP 状态语义同样受此约束。dsh 内部 API 由宿主维护，不属于 elecanvs 能独立承诺的 SemVer 表面；elecanvs 保证的是已验证宿主范围内的插件行为与清晰的失败提示。支持矩阵见 [DSH_INTEGRATION.md](DSH_INTEGRATION.md)。

## CLI 契约

- `elecanvs-mcp` 的已记录子命令、长 / 短标志、`--help` 与 JSON 输出属于公共 CLI。
- 退出码固定为：`0` 成功，`1` 操作失败，`2` 用法错误。
- 脚本和 CI 应解析 stdout 的 JSON 并检查退出码，不应依赖面向人的 stderr 文案。
- 新增标志与子命令属于兼容扩展；移除、重命名或改变既有退出码 / 输出语义属于破坏性变更。

## Node、包管理器与平台支持

| 环境                   | 支持状态                       | 说明                                                               |
| ---------------------- | ------------------------------ | ------------------------------------------------------------------ |
| Node.js 22，`>=22.13`  | 开发与 CI 基线                 | 根 `engines.node` 与 CI 一致；低于 22.13 的版本不受支持            |
| Node.js 24             | 宿主组合已验证，未列为 CI 基线 | 当前 dsh 验证记录使用 Node 24.22.3；不代表所有 24.x 小版本均已认证 |
| Node.js 20 及更早      | 不支持                         | 不满足根 `engines.node`                                            |
| pnpm 11                | 开发与 CI 基线                 | 锁定依赖与 workspace 安装；不要用 npm / Yarn 生成的锁文件替代      |
| macOS arm64 桌面分发包 | 发布产物支持                   | 由 `desktop:package` 构建与校验                                    |
| Windows x64 桌面分发包 | 发布产物支持                   | 由 `desktop:package` 构建与校验                                    |
| Linux / 其他架构       | 源码环境，未提供桌面发布保证   | 需要满足 Node 要求；未纳入桌面产物支持矩阵                         |

Node 基线变化、桌面目标删除或新增正式支持平台属于支持政策变更，应提前发布说明并同步 CI / 打包脚本。

## 破坏性变更流程

1. 先开 issue；涉及跨包契约、安全边界或迁移时，按 [RFC 流程](rfc/README.md) 提交 RFC。
2. 在 PR 中明确列出受影响表面、旧 / 新行为、迁移成本、弃用起点与移除版本。
3. 增加旧版本 fixture、迁移测试、CLI / MCP / dsh 契约测试与负例，证明拒绝路径不会静默降级。
4. 同步 CHANGELOG、[RELEASE.md](RELEASE.md)、[SCHEMA.md](SCHEMA.md)、相关用户指南、示例与 Skill；新增公共标记时运行 `pnpm run docs:verify`。
5. 通过 `pnpm run verify` 与发布前门禁；无法保持兼容时按本文提升版本，不以“修复 bug”为名绕过 major / minor 规则。
6. 发布后在迁移说明中提供回退边界：旧版本能否读取新文件、是否需先导出旧格式，必须如实写明。

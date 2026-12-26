# Good First Issues

以下是适合首次贡献的候选任务，来自 [长期路线图](LONG_TERM_PLAN.md) 与 [ROADMAP](ROADMAP.md)。它们范围较小、验收明确，不需要先理解整个编辑器；**候选不等于已创建 GitHub issue**。认领前请检查现有 issue / PR，并在对应 issue 中说明计划，避免重复劳动。

通用要求：先阅读 [CONTRIBUTING.md](../CONTRIBUTING.md)、[AGENTS.md](../AGENTS.md) 与被改目录的局部说明；使用 Node `>=22.13`、pnpm 11；只改任务所需文件，补充测试和文档；提交 PR 前运行相关测试与 `pnpm run docs:verify`。

## GFI-01：为 MCP `tools/list` 增加契约快照测试

- 路线图：T1 本地 MCP 服务器
- 难度：入门
- 文件：`packages/mcp-server/test/`、`packages/mcp-server/src/`（只读清单与 schema）
- 内容：为现有 MCP 工具增加名称、必需参数、参数类型与输出 schema 的确定性断言，防止无意改名或把可选参数改成必填。
- 验收：测试不依赖网络；新增 / 删除 / 重命名工具时测试明确失败；不硬编码整个 JSON 后拒绝所有兼容新增字段。
- 依赖：无。

## GFI-02：为 MCP resources / prompts 边界增加测试

- 路线图：T1 本地 MCP 服务器，后续 resources / prompts
- 难度：入门到中等
- 文件：`packages/mcp-server/test/`、`packages/mcp-server/src/`
- 内容：在当前尚无 resources / prompts 的版本上，验证客户端发现结果与文档一致；实现落地后改为验证资源 / 提示清单和错误响应。
- 验收：测试同时覆盖空清单或新增能力，不依赖特定客户端；README / MCP 文档与测试结论一致。
- 依赖：需先确认 T1 对应实现尚未由其他 PR 完成；若已完成，改为审查其契约测试缺口。

## GFI-03：补充 Cursor / Codex 的 MCP 配置示例

- 路线图：T1 客户端接入
- 难度：入门
- 文件：`docs/MCP.md`、`docs/tutorials/`、`packages/mcp-server/README.md`（若存在）
- 内容：为 Cursor 和 Codex 增加可复制的本地 stdio 配置，注明绝对 root 路径、Node 要求与只读模式。
- 验收：配置字段来自实际 CLI / 文档，不包含令牌或本机私人路径；每个示例说明如何用 `--help` 或健康检查验证；`docs:verify` 通过。
- 依赖：无；不要顺手实现新客户端功能。

## GFI-04：为真实 schema 迁移添加样例与往返测试

- 路线图：M2 真实迁移样例
- 难度：中等
- 文件：`packages/ir/src/migrations/`、`packages/ir/src/migrations/migrations.test.ts`、`docs/SCHEMA.md`
- 内容：在产生第一个真实 schema 升级时，增加旧版本 fixture、迁移结果 fixture 与往返测试，验证未知字段、枚举和跨实体引用不会被静默丢弃。
- 验收：迁移后可重新通过结构与语义校验；未支持的版本返回 `UNSUPPORTED_SCHEMA_VERSION`；迁移测试和文档版本一致。
- 依赖：必须先有真实破坏性 schema 变更；当前 `MIGRATIONS` 为空，不应为了任务虚构迁移步骤。

## GFI-05：为领域模板增加 schema fixture

- 路线图：M11 领域资产与 T2 10 kV 资产
- 难度：入门
- 文件：`packages/ir/src/domainTemplates.ts`、`packages/ir/src/domainTemplates.test.ts`、`docs/DOMAIN_TEMPLATES.md`（新增）
- 内容：为现有 10 kV、变频伺服柜、机器人模板各增加一个可独立校验的 JSON fixture，并与代码生成结果保持一致。
- 验收：fixture 通过 `validateDocument`；字段、页数与模板导出一致；测试不依赖编辑器或网络。
- 依赖：无；若仓库已有等价 fixture，先找出未覆盖的模板或断言缺口。

## GFI-06：为 MCP 初始化配置增加 schema 示例

- 路线图：T6 L6 客户端初始化
- 难度：入门到中等
- 文件：`packages/mcp-server/src/` 配置 schema、`packages/mcp-server/test/`、`docs/MCP.md`
- 内容：为 `root`、`host`、`port`、`readOnly` 等配置增加合法与非法 JSON 示例，说明端口边界、相对路径与未知字段行为。
- 验收：示例与运行时 schema 一致；非法值有确定错误码；不把 token 写入示例；测试与文档同步。
- 依赖：无；若配置 schema 尚未独立导出，先与维护者确认最小范围。

## GFI-07：增加 dsh 未知版本兼容测试

- 路线图：T7 治理与 T6 dsh 集成
- 难度：中等
- 文件：`packages/dsh-plugin/test/`、`packages/bridge-protocol/test/`、`docs/DSH_INTEGRATION.md`
- 内容：为未知 dsh 版本或缺失客户端 capability 增加契约测试，验证只警告、不崩溃、不假装已验证。
- 验收：兼容矩阵中的“已验证”和“未验证”行为有测试依据；测试不要求安装多个 dsh 版本；文档不把未知版本写成支持。
- 依赖：无；需要先阅读现有 bridge / host 检测逻辑。

## GFI-08：把治理文档纳入 docs:verify

- 路线图：T7 治理与 E12 文档示例
- 难度：中等
- 文件：`scripts/verify-docs.mjs`、对应测试、`docs/rfc/`、`docs/COMPATIBILITY.md`
- 内容：检查新增治理文档中的相对链接、RFC 状态值、编号唯一性与示例文件存在性。
- 验收：脚本能发现断裂链接、重复 RFC 编号和非法状态；正常仓库通过；错误 fixture 能触发失败；不修改其他 agent 正在改的同一行逻辑。
- 依赖：**E12 正在实施该脚本，必须与 E12 负责人协调后认领**；优先选择其中一个独立检查项，避免整文件冲突。

## 认领与完成

1. 在对应 issue / PR 下留言，说明准备修改的文件与验收方式；等待维护者确认范围。
2. 小步提交，遵循 Conventional Commits；不要在一个 PR 中混入无关格式化。
3. 在 PR 中写明测试命令、结果、文档变化与兼容性影响；如果发现任务已被完成，改为验证现有实现并关闭重复 issue。
4. 首次 PR 不要求架构决策；遇到跨包契约、安全或迁移问题，先停下来讨论，必要时提交 RFC。

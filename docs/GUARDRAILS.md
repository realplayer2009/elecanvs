# 防幻觉护栏（M12）

## 目标与边界

模型可以提出新值，但不能凭空引用已有实体。`@elecanvs/dsh-utils` 提供纯函数护栏：设备 id、设备位号、引脚、导线 id、线号、网络 id/网络名、端子排、短接组、图纸、线束、母线、分组、跨页引用与符号 id，必须出现在此前**成功执行的工具返回**中。

护栏不是 IR 校验器，也不保证业务逻辑正确。它只阻止“无证据引用”；最终写入仍由 IR Patch、ERC、工作流意图判断和写审批共同约束。新建实体的 id/tag/name/label 是用户意图中的新值，不要求预先存在；创建设备时的 `symbolId` 仍是符号目录引用，必须有证据。

## 规则

| 场景                                | 校验方式                                                              |
| ----------------------------------- | --------------------------------------------------------------------- |
| `rename_wire_label` / `remove_wire` | `id` 必须是已返回的导线 id；新 `label` 不限制                         |
| `update_wire`                       | `source/target.deviceId`、`portId`、`wireId` 必须来自 evidence        |
| `update_device` / `remove_device`   | 引用已有设备 id；`changes.tag` 是新值，不按引用拦截                   |
| `elecanvs_trace`                    | `from` / `to` 支持设备 id 或 `位号.引脚`，两者均需证据                |
| `terminal_*`                        | `strip` 可匹配端子排 id 或位号；短接 `groupIds` 必须来自 inspect 结果 |
| 新建设备 / `upsert_net`             | 新实体标识和新名称不拦截；已有字段仍逐项校验                          |
| 无 evidence 的引用                  | fail closed，返回 `EVIDENCE_REFERENCE_MISSING`                        |

证据来源包括：

- DSH `tool/result` 会话事件（含 MCP 风格 `content[].text` JSON）；
- MCP `CallToolResult` 原始对象或其 `content` 文本；
- `summary` 的 `devices/nets/wireSample`、完整 IR、端子 `terminal_list` / `terminal_inspect` 等结构化返回值。

`isError=true` 的工具结果不进入 evidence。普通自然语言文本中的实体叙述不会被当作可信 evidence，避免模型复述工具结果时“自证”。

## API

文件：[`packages/dsh-utils/src/evidenceGuard.ts`](../packages/dsh-utils/src/evidenceGuard.ts)，从 `@elecanvs/dsh-utils` 根入口导出。

```ts
const evidence = extractEvidence(successfulToolResults)
const result = validateToolEvidenceReferences('elecanvs_apply_patch', args, evidence)
if (!result.valid) throw new Error(formatEvidenceViolation(result))

// 任意模型计划
const planResult = validatePlanEvidenceReferences(plan, evidence)
// 通用显式引用字段
const refResult = validateEvidenceReferences(candidate, evidence, { toolName })
```

`EvidenceSet` 同时提供单数集合名（`wireId`）与复数别名（`wireIds`）。违规项包含 `kind`、`value`、JSON `path` 和中文 `message`。错误统一以 `[EVIDENCE_REFERENCE_MISSING]` 开头，明确要求先调用只读工具核对，禁止猜测。

## DSH 运行时接线

[`workflowGuard.ts`](../packages/dsh-plugin/src/workflowGuard.ts) 的 `tools/pre-execute` listener 现在依次执行：

1. 原有工作流门禁：最新人类指令为 `clarify` / `unsupported` 时拒绝写入；
2. evidence 门禁：从当前 session 的 `tool/result` 提取证据，校验本次写入参数；
3. 现有写审批：通过前两层后才进入 `ask` / `allow`。

只读调用、预览调用和无 session 的程序化调用保持原有行为。带 session 的写入若引用了未返回过的实体，会在执行前 deny，不进入审批或落盘。

## MCP 接线状态

护栏模块本身不依赖 Node 或 dsh，可由 `packages/mcp-server/src` 直接复用：从成功 MCP 工具结果调用 `extractEvidence`，在写入工具入口调用 `validateToolEvidenceReferences`，失败时返回 `isError=true` 和 `formatEvidenceViolation`。

**本任务未修改 `packages/mcp-server/src`。MCP 服务器集成由主智能体接线**：需在 mcp-server 包依赖中加入 `@elecanvs/dsh-utils`，并在其通用写工具、端子写工具以及 `--read-only` 相邻的权限层接入。当前不能声称 MCP 服务端已启用该门禁。

## 负例测试

[`evidenceGuard.test.ts`](../packages/dsh-utils/src/evidenceGuard.test.ts) 与 [`workflowGuard.test.ts`](../packages/dsh-plugin/src/workflowGuard.test.ts) 覆盖：

- 编造导线 id 的 `rename_wire_label` 被拒；
- 编造设备 id、位号、线号、网络名被拒；
- 编造 trace 端点与端子排被拒；
- 计划中的工具参数被逐项校验；
- 新线号、新实体 id、新网络名允许；
- MCP / DSH 包装结果中的成功证据可提取，错误结果被忽略；
- 运行时 session 中存在真实导线证据时放行，不存在时在审批前 deny。

运行：

```bash
pnpm --filter @elecanvs/dsh-utils test
pnpm --filter @elecanvs/dsh-plugin test
```

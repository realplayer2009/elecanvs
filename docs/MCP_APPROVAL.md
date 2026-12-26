# MCP 写操作审批与审计

`@elecanvs/mcp-server` 的 MCP、stdio 与 CLI 共用同一套写操作策略。默认审批关闭，保持既有自动化兼容；需要人工确认时显式开启。审批不是多用户身份系统，而是绑定到**具体工具、参数、路径、风险和写前 hash**的授权；写前 hash 不变时授权记录可复用。

## 风险分级

| 风险          | 含义                             | 示例                                                                           |
| ------------- | -------------------------------- | ------------------------------------------------------------------------------ |
| `read`        | 不修改文件                       | summary、validate、erc、trace、端子查询                                        |
| `preview`     | 返回变更预览，不落盘             | `elecanvs_apply_patch` 未传 `write:true`                                       |
| `write`       | 创建、追加、更新或导出文件       | create、写回 Patch、端子追加、带 `outPath` 的 export/import                    |
| `destructive` | 覆盖已有文件或删除图元/短接/桥接 | `overwrite:true`、`remove_*` Patch、清空短接、移除桥接、修改端子数（可能缩减） |

非只读工具的返回结果增加 `risk` 字段，表示**本次调用**的实际风险。MCP `tools/list` 的 `destructiveHint` 表示该工具**可能**达到的最高风险，不会把普通 create/append 误标为破坏性操作。

## 开启审批

`ELECANVS_MCP_APPROVAL` 支持：

- `off`（默认）：不审批，仍记录审计。
- `required`：所有 `write` / `destructive` 操作均需审批；`preview` 不受影响。
- `destructive`：只审批 `destructive` 操作。

开启后必须配置本地审批文件或可执行 hook，否则启动失败（`APPROVAL_NOT_CONFIGURED`）。只读模式始终优先：即使持有审批，`--read-only` / `ELECANVS_MCP_READ_ONLY=1` 仍返回 `READ_ONLY`。

### 方式 A：本地审批文件

设置 `ELECANVS_MCP_APPROVALS_FILE=/absolute/path/approvals.json`。文件格式：

```json
{
  "version": 1,
  "grants": [
    {
      "requestId": "从未审批调用返回的 requestId",
      "approved": true,
      "approvedBy": "alice",
      "expiresAt": "2026-12-31T23:59:59.000Z"
    }
  ]
}
```

1. 先调用目标写操作。没有授权时返回 `APPROVAL_REQUIRED`，附带 `requestId`、`risk`、`hashBefore`、`written:false`，磁盘不变。
2. 人工核对参数后，把对应 `requestId` 加入审批文件，`approved:true`，填写 `approvedBy`；可选 `expiresAt`。
3. 原样重试调用。授权绑定完整输入与写前 hash：任何参数、目标文件或风险变化都需要新的 `requestId`；文件已变化时旧授权自动失效。
4. `approved:false` 返回 `APPROVAL_DENIED`；缺失、过期、非法时间或文件不可读分别返回 `APPROVAL_REQUIRED` / `APPROVAL_EXPIRED` / `APPROVAL_INVALID` / `APPROVAL_UNAVAILABLE`。

审批文件应由运行 MCP 服务器的用户独占写入（建议权限 `0600`）。多进程同时更新文件时，调用方负责原子替换；服务端只读取，不修改审批文件。

### 方式 B：环境变量 hook

设置 `ELECANVS_MCP_APPROVAL_HOOK=/absolute/path/to/approval-hook`。服务器以当前用户直接执行该文件，不经过 shell：

- stdin：一行 `ApprovalRequest` JSON（`requestId`、`tool`、`path`、`risk`、`hashBefore`、`input`）。
- stdout：一行 `{ "approved": true, "approvedBy": "alice" }` 或 `{ "approved": false, "approvedBy": "bob", "reason": "..." }`。
- 默认超时 5 秒，输出上限 64 KiB；非零退出、超时、输出非法或执行失败均拒绝写入。

同时配置文件与 hook 时，**hook 优先且为最终决定**。hook 可以连接宿主审批界面；当前版本不依赖 MCP elicitation，便于无 UI 的 stdio/CLI 与自动化测试。

## 审计日志

所有非只读工具调用（包括预览、拒绝与失败）追加一条 JSON Lines：

```json
{
  "ts": "2026-12-26T06:00:00.000Z",
  "tool": "elecanvs_apply_patch",
  "path": "draft.elecanvs.json",
  "hashBefore": "sha256:...",
  "hashAfter": "sha256:...",
  "write": true,
  "risk": "write",
  "decision": "approved",
  "approvedBy": "alice",
  "outcome": "success",
  "requestId": "..."
}
```

字段：`ts`、`tool`、`path`、`hashBefore` / `hashAfter`、`write`、`risk`、`decision`（`not-required` / `approved` / `denied` / `read-only` / `failed`）、`approvedBy`、`outcome`（`success` / `preview` / `denied` / `error`），可选 `requestId` / `code` / `message`。拒绝时 `hashBefore === hashAfter`；文件尚不存在时 hash 为 `null`。

- 默认位置：`$XDG_STATE_HOME/elecanvs-mcp/audit-<root哈希>.jsonl`；未设置 `XDG_STATE_HOME` 时为 `$HOME/.local/state/elecanvs-mcp/audit-<root哈希>.jsonl`，最终回退 `/tmp`。
- `ELECANVS_MCP_AUDIT_LOG` 可指定其他路径；相对路径按进程当前目录解析。
- 默认审计位于 root 沙箱外，因此只读模式不会在图纸目录产生文件。变更前会先尝试打开审计目标，失败时返回 `AUDIT_FAILED`；运行中追加失败也会显式报错，不会静默丢失记录。
- HTTP 的 413 / 429 拒绝在配置审计路径时也记录 `tool:"http"`、`path:"/mcp"`。

查询最近记录（按实际路径替换）：

```sh
tail -n 20 "$HOME/.local/state/elecanvs-mcp"/audit-*.jsonl
```

审计日志可能包含路径与工具参数等敏感信息；日志文件创建权限为 `0600`，不要提交到版本库。日志轮转和长期保留策略由部署方负责。

## 配置速查

| 变量                          | 默认                | 说明                                  |
| ----------------------------- | ------------------- | ------------------------------------- |
| `ELECANVS_MCP_APPROVAL`       | `off`               | `off` / `required` / `destructive`    |
| `ELECANVS_MCP_APPROVALS_FILE` | 未设置              | 本地授权记录 JSON                     |
| `ELECANVS_MCP_APPROVAL_HOOK`  | 未设置              | 可执行审批 hook；配置后优先于审批文件 |
| `ELECANVS_MCP_AUDIT_LOG`      | root 外用户状态目录 | JSON Lines 审计日志                   |

完整传输配置见 [MCP.md](MCP.md)。

# 团队协作：共享服务、文档锁与冲突提示

本文说明 `@elecanvs/ir` 的 E8 协作原语：单机共享文档锁、基于 revision/hash 的乐观并发检查，以及三路合并恢复计划。它们是**可嵌入宿主服务的纯函数 / 内存状态机**，不是实时协同编辑器，也不替代审批、认证或持久化。

相关文档：[变更集](CHANGE_SETS.md)、[分支与三路合并](BRANCHING.md)、[MCP 审批与审计](MCP_APPROVAL.md)、[MCP 服务](MCP.md)。

## 能力边界

| 能力       | E8 提供                                                                    | E8 不提供                                      |
| ---------- | -------------------------------------------------------------------------- | ---------------------------------------------- |
| 文档编辑锁 | acquire / renew / release、TTL、过期回收、owner 校验、同一文档互斥         | 分布式锁、跨进程互斥、自动崩溃恢复、身份认证   |
| 并发检测   | `expectedRevision` / `expectedHash`、结构化冲突、语义 diff、作者与时间提示 | 自动解决冲突、覆盖远端修改、历史作者审计数据库 |
| 冲突恢复   | 调用 M13 三路合并并分类：双方修改、删除对修改、双方不同新增                | 代替工程师选择电气意图、OT/CRDT、实时同步      |
| 状态保存   | JSON 可序列化锁快照、实例内共享状态                                        | 锁的数据库存储、多副本一致性                   |

`@elecanvs/ir` 不新增依赖，也不从根入口引入 Node 内置模块；浏览器与 Node 宿主都可使用。

## 共享服务模式

单机 HTTP/MCP 服务在一个进程内持有一个 `DocumentLockService`：

```text
Client A ──acquire(doc, owner)──┐
Client B ──acquire(doc, owner)──┼──> DocumentLockService ──> LockSnapshot
Client A ──renew / release──────┘             │
                                              └──> 宿主持久化 / 审计
```

服务应把 `owner` 定义为宿主已经认证的用户或会话标识；IR 只校验它是否非空，不验证身份。每次进程重启或服务故障后，从持久化的锁快照恢复：

```ts
import { DocumentLockService, deserializeLockSnapshot, serializeLockSnapshot } from '@elecanvs/ir'

const locks = new DocumentLockService(deserializeLockSnapshot(savedSnapshot))
const acquired = locks.acquire('doc-10kv', {
  owner: authenticatedUser.id,
  ttlMs: 60_000,
})
if (!acquired.ok) {
  // 409: acquired.code / acquired.lock / acquired.actual
} else {
  try {
    await applyEditWithConcurrencyCheck()
  } finally {
    locks.release('doc-10kv', authenticatedUser.id)
  }
}

// 在宿主的事务/原子文件中保存新快照。
const nextSnapshot = serializeLockSnapshot(locks.snapshot())
```

所有命令都会先清除过期租约，返回**新快照**，不修改输入快照。`DocumentLockService` 在实例内保存最新快照；各实例彼此独立，不能把两个服务对象当作同一个锁域。

## 锁协议

### 租约规则

- 锁以 `documentId` 为键；同一文档同时最多一个有效持有者。
- 默认 TTL 为 `60_000 ms`；`ttlMs` 必须是正整数。
- 时间格式为 ISO-8601；测试可通过 `at` 注入时间，生产默认使用当前时间。
- `expiresAt <= now` 即过期。过期租约由下一次 acquire/renew/release/get/list 自动清除。
- 同一 owner 在有效期内重复 acquire 是幂等的，返回原租约，不延期、不增加续租次数。
- renew 从**当前时间**重新计算 `expiresAt = now + ttlMs`，而不是从旧到期时间顺延；`renewalCount` 加一。
- renew/release 只允许当前 owner；错误 owner 不改变快照。
- 过期租约的旧 owner 不能续租或释放，会收到 `LOCK_NOT_FOUND`，应重新获取租约。
- `lockId` 用于审计与关联，不能在同一快照中重复；默认由文档 id 和获取时间生成。

### 返回码

| `ok`    | `code`                | 含义 / 建议                                           |
| ------- | --------------------- | ----------------------------------------------------- |
| `true`  | —                     | 操作成功，返回新快照与租约副本                        |
| `false` | `LOCK_HELD`           | 其他 owner 持有有效租约；等待、刷新持有者或走只读流程 |
| `false` | `LOCK_NOT_FOUND`      | 无有效租约：从未获取、已释放或已过期；重新 acquire    |
| `false` | `LOCK_OWNER_MISMATCH` | 当前会话不是持有者；不要冒用 owner 重试               |

非法参数或持久化数据抛 `CollaborationError`，例如 `INVALID_INPUT`、`SNAPSHOT_INVALID`；错误含 `code`、`expected`、`actual`、`details`，方便宿主映射为 JSON-RPC / HTTP 错误。

### 快照格式

`LockSnapshot` 包含 `schemaVersion: "1.0.0"` 和按 `documentId` 排序的 `locks[]`。每条锁包含 `documentId`、`owner`、`lockId`、`acquiredAt`、`expiresAt`、`renewalCount`。`validateLockSnapshot` 检查 schema、字段、唯一 id、时间递增性和续租计数；`deserializeLockSnapshot` 拒绝损坏 JSON 或不受支持的格式。

序列化只保存租约，不保存锁服务的并发日志。宿主若需要审计，应记录实际请求中的 owner、时间、操作、结果和文档 id。

## 乐观并发：revision / hash

锁用于减少重叠编辑；并发检查用于防止**基于旧快照的修改被静默写入**。二者必须配合持久化写入，不能只调用锁 API。

```ts
import { checkDocumentConcurrency, hashBranchDocument } from '@elecanvs/ir'

const result = checkDocumentConcurrency(baseDocument, sharedDocument, {
  expectedRevision: baseDocument.metadata.revision,
  expectedHash: hashBranchDocument(baseDocument),
})

if (!result.ok) {
  // 409: 返回 result.conflict，不写入、不覆盖共享文档。
  return result.conflict
}
```

规则：

1. `base` 是调用方开始编辑时看到的文档，`current` 是服务此刻读到的共享文档；两者必须具有相同 `id`，且通过 IR 校验。
2. revision 默认读取 `metadata.revision`，缺失时读取 `metadata.revisionNumber`；宿主可用 `currentRevision` 覆盖，例如使用文件系统或数据库的 revision。
3. hash 默认使用 `hashBranchDocument` 的语义 SHA-256：对象键顺序和实体数组顺序不影响结果，但**文档元数据也参与 hash**。若 MCP/文件层比较序列化字节的 SHA-256，应传入 `currentHash`，不能混用两种 hash。
4. 未提供的期望维度不参与检查；两个期望都不提供时结果总是 `{ ok: true }`。revision 缺失而调用方期望 revision 时视为冲突。
5. 冲突不会修改任何输入；`assertDocumentUnchanged` 是抛 `CollaborationError` 的写入管线变体，错误的 `details.conflict` 保留同一份结构化提示。

### 冲突提示

```text
REVISION_CONFLICT / HASH_CONFLICT / REVISION_AND_HASH_CONFLICT
documentId
expected: { expectedRevision?, expectedHash? }
actual:   { revision?, hash }
baseChange:    { author?, at? }
currentChange: { author?, at? }
diff:          { added, removed, modified, changes, fromHash, toHash }
changedEntities: [{ entityType, id }]
message
```

- 作者与时间来自 `metadata.author` / `metadata.updatedAt`；宿主可用 `baseAttribution` / `currentAttribution` 覆盖。未提供时明确显示“未知作者 / 未知时间”。
- `diff.changes` 提供实体字段路径与前后值，`changedEntities` 是去重后的受影响实体清单。
- 该提示描述**调用方基线与当前共享文档的差异**，不是完整的编辑历史。要回答“谁在何时改了哪个字段”，宿主还需把每次写入的作者、时间、change set 与 revision 关联持久化；不能仅凭当前文档元数据推断全部中间修改者。

## 与 change set、分支的关系

- [Change set](CHANGE_SETS.md) 是变更交付证据。提交 change set 时携带 `baseRevision` / `baseHash`；宿主在应用到分支 head 前调用并发检查，过期则拒绝并返回冲突提示。不要通过更新 base hash 来“修复”冲突。
- [Branching](BRANCHING.md) 提供基线、分支和三路合并。冲突确认后，以“共同基线 base、本地 ours、最新共享 theirs”调用 `planDocumentMerge`。
- `planDocumentMerge` 复用 `mergeDocuments`，返回完整 `MergeReport` 与逐冲突建议：

| `strategy`          | 条件                         | 下一步                                                                |
| ------------------- | ---------------------------- | --------------------------------------------------------------------- |
| `auto_merge`        | 无冲突且合并结果通过 IR 校验 | 继续 change set 审阅 / 审批                                           |
| `manual_resolution` | 有冲突或合并结果无效         | 检查 `validationIssues`，逐项裁决后由宿主执行 `resolveMergeConflicts` |

冲突分类：`both_modified`（双方修改同一字段）、`delete_modify`（一方删除、一方修改）、`added_differently`（双方新增内容不同）。E8 只给建议，不擅自选择 ours/theirs；删除设备、修改接线等决定必须由工程师确认。

建议写入顺序：读取共享文档与版本 → 获取文档锁 → **再次读取并检查 revision/hash** → 应用补丁 → 校验 → 原子写入并提升 revision → 记录 change set/审计 → `finally` 释放锁。锁与版本检查之间、检查与落盘之间仍需由宿主的存储事务或单写者队列保证原子性。

## 与 MCP 的关系

`@elecanvs/mcp-server` 已对写路径提供 `expectedHash` / `expectedRevision` 乐观并发和原子写。E8 不改 MCP 工具清单或资源快照，避免把可选锁工具变成协议兼容性变更；宿主可以在现有工具处理器中复用本模块。

MCP 审批绑定的是某次工具调用、参数、路径、风险和写前 hash，**不是文档租约**。审批通过后若文档被他人修改，仍必须执行并发检查；审批 token 不能替代新 revision。

## 限制与后续路线

- 锁仅在一个 Node/浏览器进程内有效。多实例、多设备或 serverless 场景需要数据库/Redis 等原子租约，并使用 fencing token 防止旧持有者写盘。
- TTL 依赖调用方时钟；跨进程部署需统一时钟并考虑时钟漂移。本实现不提供后台定时器，过期回收是按需的。
- 持久化快照与文档写入不是同一事务。若快照丢失，可能出现两个进程分别认为自己是唯一持有者；单机部署也必须把快照保存和状态恢复纳入服务生命周期。
- 锁是协作提示而非安全边界：恶意调用方仍可伪造 owner 或绕过 API。认证、授权和审计由宿主负责。
- 自动合并结果必须经过 ERC / IR 校验和人工审阅；语义无冲突不代表电气设计正确。
- 实时协同、OT/CRDT、光标共享、字段级权限不在 E8 范围内，见[长期路线图](LONG_TERM_PLAN.md)。

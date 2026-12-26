# M5 变更集（Change Set）与审阅记录

`@elecanvs/ir` 提供浏览器/Node 同构的变更集模型：把一组 IR Patch、完整 base 快照、审阅批注、审批决定和合并/回滚证据保存在同一个可序列化对象中。它面向「生成 → 审阅 → 批准 → 写入 → 回滚」流程，不负责文件持久化或编辑器 UI；调用方负责存储导出的 JSON。

相关文档：[长期路线图](LONG_TERM_PLAN.md)、[IR 与 Patch](../skills/elecanvs/references/ir-and-patches.md)、[项目包格式](PROJECT_FORMAT.md)。

## 模型

```ts
interface ChangeSet {
  schemaVersion: '1.0.0'
  id: string
  title: string
  description?: string
  documentId: string
  author: string
  requiredApprovers: string[]
  baseRevision?: string | number
  base: ElecanvsDocument
  baseHash: string
  ops: PatchOperation[]
  status: 'draft' | 'in_review' | 'approved' | 'rejected' | 'merged'
  comments: ChangeSetComment[]
  approvals: ChangeSetApproval[]
  events: ChangeSetEvent[]
  createdAt: string
  updatedAt: string
  merge?: {
    appliedAt: string
    appliedBy: string
    beforeHash: string
    afterHash: string
    afterRevision?: string | number
    document: ElecanvsDocument
  }
  rollback?: {
    rolledBackAt: string
    rolledBackBy: string
    fromHash: string
    toHash: string
  }
}
```

- `base` 是创建时的完整文档快照；`baseHash` 使用 `hashDocument()` 对规范化 JSON 计算 SHA-256。对象键顺序不影响 hash，数组顺序参与 hash。
- `ops` 复用现有 `PatchOperation[]`，建议用 `buildPatch(from, to)` 生成依赖安全的补丁。操作顺序具有语义，导出时不会重排。
- `comments[]` 包含 `id`、`author`、`body`、`createdAt` 和可选 `anchor`。锚点可为 `{ opIndex }`、`{ entityType, entityId }`，或两者同时提供；`entityType` 支持设备、导线、网络、图纸、分组、跨图引用、母线和线束。
- `approvals[]` 是不可追加变更的决定记录：`approver`、`decision: 'approved' | 'rejected'`、可选 `comment` 和 `at`。
- `events[]` 按 `sequence` 记录创建、批注、提交、审批、状态变化、合并与回滚，形成完整审计时间线。
- `merge.document` 保存合并后的完整快照，回滚不依赖可能丢失信息的 Patch 重放。

## 状态机与权限

```text
draft --submit(author)--> in_review --approve(reviewer/quorum)--> approved --apply(author)--> merged
                                  \--reject(reviewer)-----------> rejected（终态）
merged --rollback(author, 当前文档仍等于 merge.document)--> 恢复 base，保留 merged 状态和 rollback 记录
```

- `actor` 是调用方声明的可信身份；本模块不实现登录或签名。持久化层/host 必须在使用 API 前完成身份认证，不能把未认证用户输入直接当作 `actor`。
- 创建、提交、合并、回滚只能由 `author` 执行。
- 作者不能审批自己的变更集。
- `approvers` 非空时，只有列出的审批人可以决定，且必须全部批准才进入 `approved`；任一有权审批人驳回即进入 `rejected`。
- `approvers` 为空（默认）时，任意非作者都可以审批，一次批准即进入 `approved`。
- 同一审批人不能重复提交决定。`approved`、`rejected`、`merged` 均不能再审批。
- 批注可在 `draft` / `in_review` 添加；审批完成后冻结，防止审阅证据被静默改写。
- 提交和合并都会检查 `documentId`、可选 `baseRevision` 与 `baseHash`。基础文档被外部修改时抛出 `BASE_CHANGED`，不会覆盖外部工作。
- 合并使用 `applyPatchAtomic()`，并再次执行 `validateDocument()`；失败时不改变变更集或当前文档。
- 回滚要求当前文档仍与 `merge.afterHash` 相同，否则拒绝覆盖。每个变更集只能回滚一次；回滚后保留 `status: 'merged'` 与 `rollback` 证据，以区分「曾合并」和「已撤销」。

## API

所有命令均返回新对象，不修改传入的变更集。`ChangeSetContext` 提供 `actor`（必填）、可选 ISO-8601 `at` 和可选稳定 `id`，便于测试与归档复现。

| API                                                             | 作用                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| `createChangeSet(document, options)`                            | 校验 base，创建 `draft` 与 `created` 事件             |
| `addChangeSetComment(changeSet, options)`                       | 添加批注与审计事件                                    |
| `submitChangeSetForReview(changeSet, currentDocument, context)` | 作者提交，校验 base 未漂移                            |
| `approveChangeSet(changeSet, context)`                          | 记录批准，必要时完成审批 quorum                       |
| `rejectChangeSet(changeSet, context)`                           | 记录驳回并进入终态                                    |
| `applyChangeSet(changeSet, currentDocument, context)`           | 原子合并，返回 `{ changeSet, document }`              |
| `rollbackChangeSet(changeSet, currentDocument, context)`        | 恢复 base，返回 `{ changeSet, document }`             |
| `validateChangeSet(input)`                                      | 检查模型、唯一 id、快照 hash 与审批一致性             |
| `hashDocument(document)` / `stableJsonStringify(value)`         | 规范化 JSON 与内容 hash                               |
| `exportChangeSetJson(changeSet)`                                | 稳定排序的 JSON 字符串                                |
| `exportChangeSetMarkdown(changeSet)`                            | 稳定审阅报告，包含操作、批注、审批、时间线及原始 JSON |

错误统一为 `ChangeSetError`，含 `code`、`expected`、`actual` 和可选 `details`。主要错误码：`INVALID_INPUT`、`INVALID_TRANSITION`、`FORBIDDEN`、`DUPLICATE_APPROVAL`、`BASE_CHANGED`、`DOCUMENT_MISMATCH`、`PATCH_INVALID`、`DOCUMENT_INVALID`、`CHANGE_SET_INVALID`、`ROLLBACK_ALREADY_APPLIED`。

## 用法

```ts
import {
  addChangeSetComment,
  applyChangeSet,
  approveChangeSet,
  buildPatch,
  createChangeSet,
  exportChangeSetJson,
  exportChangeSetMarkdown,
  rejectChangeSet,
  rollbackChangeSet,
  submitChangeSetForReview,
} from '@elecanvs/ir'

const base = /* 当前 ElecanvsDocument */
const target = /* 审阅目标文档 */
const draft = createChangeSet(base, {
  actor: 'alice',
  title: '新增 QF1 断路器',
  description: '核对型号与端子接线',
  approvers: ['bob', 'carol'],
  ops: buildPatch(base, target),
})

const review = submitChangeSetForReview(draft, base, { actor: 'alice' })
const commented = addChangeSetComment(review, {
  actor: 'bob',
  body: '请确认断路器额定电流',
  anchor: { entityType: 'device', entityId: 'd1' },
})
const firstApproval = approveChangeSet(commented, {
  actor: 'bob',
  comment: '型号已确认',
})
const approved = approveChangeSet(firstApproval, { actor: 'carol' })

// 将 approved 的 JSON 持久化，等待写入。
const merged = applyChangeSet(approved, base, { actor: 'alice' })
const json = exportChangeSetJson(merged.changeSet)
const report = exportChangeSetMarkdown(merged.changeSet)

// 若 merged.document 自合并后没有被外部编辑，可撤销：
const restored = rollbackChangeSet(merged.changeSet, merged.document, { actor: 'alice' })

// 驳回示例（终态，不能重新提交）：
// const rejected = rejectChangeSet(review, { actor: 'bob', comment: '规格不符' })
```

导出是确定性的：批注按时间/id、审批按时间/审批人、事件按 sequence 排序；JSON 对象键递归排序；不附加导出时的 wall-clock 时间。同一变更集重复导出得到完全相同的字符串，且不会修改原对象。

## 验证

```bash
pnpm --filter @elecanvs/ir test
pnpm --filter @elecanvs/ir typecheck
pnpm exec eslint packages/ir/src
pnpm exec prettier --check "packages/ir/src/**/*.{ts,tsx,css}"
node scripts/verify-docs.mjs
```

`src/changeSet.test.ts` 覆盖创建/校验、批注锚点、状态机、越权与重复审批、base 漂移、原子失败、合并/回滚、稳定排序与 Markdown 快照。现有 ElecanvsDocument JSON Schema 未改变，因此 schema parity 与既有导入格式保持兼容。

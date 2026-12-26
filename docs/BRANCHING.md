# 分支、基线与三路合并（M13）

`@elecanvs/ir` 提供纯函数、浏览器 / Node 同构的分支仓库 API。所有命令返回新值，不修改传入的文档或仓库；仓库及其快照在返回时深度冻结，读取文档时返回可编辑的深拷贝。

本模块只依赖 IR 类型、`validateDocument`、同步 SHA-256 与变更集，不访问文件系统，也不执行 Git 命令。持久化时由调用方将 `serializeBranchRepository()` 的结果写入自己的存储。

## 数据模型

- `Baseline`：`id`、`name`、`sha256`、`createdAt`、`author` 和不可变 `document` 快照。
- `Branch`：名称、分支点 `base`、`headHash`、`headCommitId`、创建时间和作者。分支点可以是基线或另一个分支。
- `BranchCommit`：`baseHash`、`parentCommitId`、`documentHash`、标题、作者、时间，以及可选的 `changeSetId` 审计关联。
- `BranchRepository`：`schemaVersion: '1.0.0'`、文档 id、基线 / 分支 / 提交数组和 `activeBranchId`。

`createBranchRepository()` 会同时创建初始基线和默认激活的 `main` 分支。`switchBranch()` 只改变当前分支；其他读写 API 也可显式传入分支 id。

## 基线、分支与提交

```ts
import {
  commitBranch,
  createBaseline,
  createBranch,
  createBranchRepository,
  getBranchDocument,
  listBaselines,
  listBranches,
  switchBranch,
} from '@elecanvs/ir'

const at = '2026-01-01T00:00:00.000Z'
const repo = createBranchRepository(document, {
  id: 'repo-1',
  branchId: 'main',
  baselineId: 'baseline-initial',
  author: 'Alice',
  at,
})

const withBaseline = createBaseline(repo, getBranchDocument(repo), {
  id: 'baseline-review',
  name: '评审基线',
  author: 'Alice',
  at,
})

const withFeature = createBranch(withBaseline, {
  id: 'feature',
  name: 'feature',
  from: { type: 'branch', id: 'main' },
  author: 'Bob',
  at,
})

const edited = getBranchDocument(withFeature, 'feature')
edited.devices[0].name = 'QF1 更新'
const saved = commitBranch(withFeature, 'feature', edited, {
  id: 'commit-1',
  title: '更新断路器名称',
  author: 'Bob',
  at,
})

listBaselines(saved.repository) // 按创建时间、id 排序
listBranches(saved.repository) // 按名称、id 排序
switchBranch(saved.repository, 'main')
```

`getBranchDocument(repository, branchId?)` 默认读取 `activeBranchId`。`getBranchCommit(repository, commitId)` 返回历史提交的深拷贝。

## 追加已审批变更集

```ts
import {
  appendChangeSetToBranch,
  approveChangeSet,
  createChangeSet,
  getBranchDocument,
  submitChangeSetForReview,
} from '@elecanvs/ir'

const base = getBranchDocument(repo, 'main')
const draft = createChangeSet(base, {
  id: 'cs-1',
  title: '更新规格',
  actor: 'Bob',
  at,
  ops: [{ op: 'update_device', id: 'QF1', changes: { spec: 'AC400V' } }],
})
const inReview = submitChangeSetForReview(draft, base, { actor: 'Bob', at })
const approved = approveChangeSet(inReview, { actor: 'Reviewer', at })
const result = appendChangeSetToBranch(repo, 'main', approved, {
  id: 'commit-cs-1',
  author: 'Bob',
  at,
})
```

`appendChangeSetToBranch()` 原子完成「检查 base 未漂移 → 应用补丁 → 校验文档 → 创建提交」，提交通过 `changeSetId` 关联变更集。变更集审批 / 应用错误会包装为 `BranchingError('CHANGE_SET_INVALID')`，原始错误码保留在 `details.changeSetErrorCode`。

## 三路合并与冲突解决

```ts
import {
  commitBranch,
  createBranch,
  getBranchDocument,
  mergeDocuments,
  resolveMergeConflicts,
} from '@elecanvs/ir'

const base = getBranchDocument(repo, 'main')
const branched = createBranch(repo, {
  id: 'feature',
  name: 'feature',
  from: { type: 'branch', id: 'main' },
  author: 'Bob',
  at,
})
const theirs = getBranchDocument(branched, 'feature')
theirs.devices[0].spec = 'AC690V'
const theirsRepo = commitBranch(branched, 'feature', theirs, {
  id: 'commit-theirs',
  title: '调整规格',
  author: 'Bob',
  at,
}).repository

const ours = getBranchDocument(repo, 'main')
ours.devices[0].name = '新名称'
const merge = mergeDocuments(base, ours, getBranchDocument(theirsRepo, 'feature'))

if (merge.complete) {
  // merge.document 已通过 validateDocument，可继续提交到目标分支。
} else {
  const resolved = resolveMergeConflicts(
    base,
    ours,
    getBranchDocument(theirsRepo, 'feature'),
    merge,
    'theirs', // 或 'ours'
  )
  // resolved.complete === true，resolved.document 已通过 validateDocument。
}
```

### 合并规则

- 三个文档必须具有相同 `id`，且各自通过 `validateDocument`。
- 顶层集合 `devices`、`wires`、`nets`、`sheets`、`groups`、`references`、`powerBuses`、`harnesses` 按实体 `id` 对应；设备端口等嵌套 id 数组也按 id 合并。
- 一方修改、另一方未修改：采用修改值；双方修改为相同值：采用该值；双方新增不同字段：保留双方；一方删除、另一方未修改：删除。
- 双方修改同一字段为不同值，或一方删除实体 / 字段而另一方修改：产生冲突。冲突包含 `entityType`、`entityId`、`field`、`path`、`fieldPath`、`base`、`ours`、`theirs`。
- 冲突报告中 `applied` 是按路径排序的自动合并记录；`conflicts` 是按稳定 id 排序的冲突列表；`complete` 仅在无冲突时为 `true`。有冲突时 `document` 是以 ours 为主的暂存结果，仅在其通过校验时提供。
- `resolveMergeConflicts()` 接受全局 `'ours'` / `'theirs'`，或 `Record<conflictId, 'ours' | 'theirs'>` 逐冲突选择。来源哈希或冲突集变化会抛出 `MERGE_INPUT_CHANGED`，解决后再次执行 `validateDocument`，失败抛出 `MERGE_INVALID`。

## 稳定 JSON 与语义 diff

```ts
import {
  diffBranchDocuments,
  hashBranchDocument,
  serializeBranchRepository,
  stableBranchJsonStringify,
} from '@elecanvs/ir'

const json = stableBranchJsonStringify(repo)
const restored = JSON.parse(serializeBranchRepository(repo))
const diff = diffBranchDocuments(beforeDocument, afterDocument)
const hash = hashBranchDocument(afterDocument)
```

- 对象键按代码单元字典序排列；所有元素具有字符串 `id` 的数组按 `id` 排序；primitive 数组顺序仍视为语义。
- 调整设备 / 导线 / 网络 / 端口顺序或对象键不会改变 `hashBranchDocument()`。
- `serializeBranchRepository()` 输出完整仓库的规范 JSON。提交可能按 id 而非时间排序，`validateBranchRepository()` 因此通过 `parentCommitId` 重建每条分支链，不依赖数组顺序。
- `diffBranchDocuments()` 输出 `added`、`removed`、`modified` 和字段级 `changes`，路径形如 `devices/QF1/ports/1/label`，结果按实体类型 / id / 路径稳定排序。

## API 与错误码

核心导出：

- 仓库：`createBranchRepository`、`serializeBranchRepository`、`validateBranchRepository`
- 基线：`createBaseline`、`listBaselines`、`compareBaselines`
- 分支：`createBranch`、`listBranches`、`switchBranch`、`getBranchDocument`
- 提交：`commitBranch`、`getBranchCommit`、`appendChangeSetToBranch`
- 合并：`mergeDocuments`、`resolveMergeConflicts`
- 语义 diff / JSON：`diffBranchDocuments`、`stableBranchJsonStringify`、`hashBranchDocument`

所有模块错误使用 `BranchingError`，格式为 `[CODE] message`，并携带 `code`、`expected`、`actual`、`details`。错误码包括：

`INVALID_INPUT`、`NOT_FOUND`、`DUPLICATE_ID`、`DUPLICATE_NAME`、`DOCUMENT_MISMATCH`、`DOCUMENT_INVALID`、`REPOSITORY_INVALID`、`BASE_CHANGED`、`CHANGE_SET_INVALID`、`MERGE_CONFLICT`、`MERGE_INVALID`、`MERGE_INPUT_CHANGED`、`INVALID_RESOLUTION`。

## 边界

- 本模块不提供分支删除 / 重命名、Git 对象存储、远端同步或编辑器 UI。
- 三路合并输出文档，不自动改写目标分支；调用方可将 `merge.document` 或解决后的文档传给 `commitBranch()`。
- 文档校验遵循 `validateDocument` 的边界，不等同于 ERC 或所有跨文档引用完整性检查。
- 默认 id 使用时间与随机后缀；需要可复现输出时请显式传入 id 和 `at`。

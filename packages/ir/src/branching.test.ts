import { describe, expect, it } from 'vitest'
import {
  BranchingError,
  appendChangeSetToBranch,
  commitBranch,
  compareBaselines,
  createBaseline,
  createBranch,
  createBranchRepository,
  diffBranchDocuments,
  getBranchDocument,
  hashBranchDocument,
  listBaselines,
  listBranches,
  mergeDocuments,
  resolveMergeConflicts,
  serializeBranchRepository,
  stableBranchJsonStringify,
  switchBranch,
  validateBranchRepository,
} from './branching.js'
import { approveChangeSet, createChangeSet, submitChangeSetForReview } from './changeSet.js'
import type { ElecanvsDocument } from './types.js'

const AT = '2026-01-02T03:04:05.000Z'

function makeDoc(title = 'M13 测试图'): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-m13',
    title,
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: { author: '测试作者' },
    devices: [
      {
        id: 'dev-a',
        tag: 'QF1',
        symbolId: 'circuit_breaker',
        name: '断路器',
        category: '配电',
        width: 80,
        height: 40,
        x: 10,
        y: 20,
        ports: [
          { id: '1', label: '进线', side: 'left', offset: 0.5, electricalType: 'ac_phase' },
          { id: '2', label: '出线', side: 'right', offset: 0.5, electricalType: 'ac_phase' },
        ],
      },
    ],
    nets: [{ id: 'net-a', name: 'L1', signalType: 'ac_power' }],
    wires: [
      {
        id: 'wire-a',
        label: 'L1',
        source: { deviceId: 'dev-a', portId: '1' },
        target: { deviceId: 'dev-a', portId: '2' },
        signalType: 'ac_power',
      },
    ],
    harnesses: [],
  }
}

function repository() {
  return createBranchRepository(makeDoc(), {
    id: 'repo-m13',
    branchId: 'main',
    baselineId: 'baseline-main',
    name: 'main',
    baselineName: '初始发布基线',
    author: 'Alice',
    at: AT,
  })
}

describe('基线与分支仓库', () => {
  it('创建不可变基线、默认 main 分支和深拷贝文档', () => {
    const doc = makeDoc()
    const repo = createBranchRepository(doc, {
      id: 'repo-m13',
      branchId: 'main',
      baselineId: 'baseline-main',
      name: 'main',
      baselineName: '初始发布基线',
      author: 'Alice',
      at: AT,
    })
    expect(listBaselines(repo)).toHaveLength(1)
    expect(listBaselines(repo)[0]).toMatchObject({
      id: 'baseline-main',
      name: '初始发布基线',
      documentId: doc.id,
      author: 'Alice',
      createdAt: AT,
    })
    expect(listBaselines(repo)[0].sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(Object.isFrozen(repo.baselines[0].document.devices[0])).toBe(true)
    expect(listBranches(repo).map((branch) => branch.name)).toEqual(['main'])
    expect(repo.activeBranchId).toBe('main')
    expect(getBranchDocument(repo)).toEqual(doc)
    expect(getBranchDocument(repo)).not.toBe(doc)

    doc.devices[0].name = '外部修改'
    expect(getBranchDocument(repo).devices[0].name).toBe('断路器')
  })

  it('从基线或分支创建分支、切换并记录父子提交哈希', () => {
    const repo = repository()
    const forked = createBranch(repo, {
      id: 'feature',
      name: 'feature/电气改造',
      from: { type: 'baseline', id: 'baseline-main' },
      author: 'Bob',
      at: AT,
    })
    expect(listBranches(forked).map((branch) => branch.id)).toEqual(['feature', 'main'])
    expect(getBranchDocument(forked, 'feature').title).toBe('M13 测试图')

    const firstDoc = makeDoc('第一次提交')
    const first = commitBranch(forked, 'feature', firstDoc, {
      id: 'commit-1',
      title: '修改标题',
      author: 'Bob',
      at: AT,
    })
    expect(first.commit).toMatchObject({
      id: 'commit-1',
      branchId: 'feature',
      baseHash: repo.baselines[0].sha256,
    })
    expect(first.commit.parentCommitId).toBeUndefined()
    expect(first.repository.branches.find((branch) => branch.id === 'feature')?.headHash).toBe(
      first.commit.documentHash,
    )
    const second = commitBranch(first.repository, 'feature', makeDoc('第二次提交'), {
      id: 'commit-2',
      title: '再次修改标题',
      author: 'Bob',
      at: AT,
    })
    expect(second.commit.parentCommitId).toBe('commit-1')
    expect(second.commit.baseHash).toBe(first.commit.documentHash)

    const child = createBranch(second.repository, {
      id: 'child',
      name: 'child',
      from: { type: 'branch', id: 'feature' },
      author: 'Carol',
      at: AT,
    })
    expect(getBranchDocument(child, 'child').title).toBe('第二次提交')
    const switched = switchBranch(child, 'main')
    expect(switched.activeBranchId).toBe('main')
    expect(switched).not.toBe(child)
    expect(child.activeBranchId).toBe('child')
  })

  it('可追加基线并输出按 id 排序的语义比较', () => {
    const repo = repository()
    const nextDoc = makeDoc('第二次发布')
    nextDoc.devices[0].spec = 'AC400V'
    const withBaseline = createBaseline(repo, nextDoc, {
      id: 'baseline-2',
      name: '第二次发布',
      author: 'Alice',
      at: AT,
    })
    const diff = compareBaselines(withBaseline, 'baseline-main', 'baseline-2')
    expect(diff.added.map((entry) => entry.id)).toEqual([])
    expect(diff.removed).toEqual([])
    expect(diff.modified.map((entry) => entry.id)).toEqual(['dev-a'])
    expect(diff.changes.map((change) => change.path)).toEqual(['devices/dev-a/spec', 'title'])
    expect(withBaseline.baselines[1].sha256).not.toBe(withBaseline.baselines[0].sha256)
  })

  it('拒绝未知引用与非法文档，并保留结构化错误信息', () => {
    const repo = repository()
    expect(() =>
      createBranch(repo, {
        id: 'bad',
        name: 'bad',
        from: { type: 'baseline', id: 'missing' },
        author: 'Bob',
        at: AT,
      }),
    ).toThrowError(BranchingError)
    const invalid = makeDoc()
    invalid.title = ''
    expect(() =>
      commitBranch(repo, 'main', invalid, { title: '坏文档', author: 'Bob', at: AT }),
    ).toThrow('[DOCUMENT_INVALID]')
  })

  it('把已审批变更集原子追加到分支提交并保留审计关联', () => {
    const repo = repository()
    const base = getBranchDocument(repo)
    const draft = createChangeSet(base, {
      id: 'cs-m13',
      title: '更新断路器规格',
      actor: 'Bob',
      at: AT,
      ops: [{ op: 'update_device', id: 'dev-a', changes: { spec: 'AC400V' } }],
    })
    const inReview = submitChangeSetForReview(draft, base, { actor: 'Bob', at: AT })
    const approved = approveChangeSet(inReview, { actor: 'Reviewer', at: AT })
    const appended = appendChangeSetToBranch(repo, 'main', approved, {
      author: 'Bob',
      at: AT,
      id: 'commit-cs',
    })
    expect(appended.changeSet.status).toBe('merged')
    expect(appended.commit).toMatchObject({ id: 'commit-cs', changeSetId: 'cs-m13' })
    expect(getBranchDocument(appended.repository).devices[0].spec).toBe('AC400V')
    expect(getBranchDocument(repo).devices[0].spec).toBeUndefined()
    expect(() => appendChangeSetToBranch(repo, 'main', draft, { author: 'Bob', at: AT })).toThrow(
      '[CHANGE_SET_INVALID]',
    )
  })

  it('稳定 JSON 与语义哈希忽略对象键和 id 数组顺序', () => {
    const doc = makeDoc()
    const reordered = structuredClone(doc)
    reordered.devices.reverse()
    reordered.wires.reverse()
    reordered.nets.reverse()
    reordered.devices[0].ports.reverse()
    expect(hashBranchDocument(reordered)).toBe(hashBranchDocument(doc))
    expect(diffBranchDocuments(doc, reordered).changes).toEqual([])
    const json = stableBranchJsonStringify({ z: 1, devices: reordered.devices, a: 2 })
    expect(json.indexOf('"a"')).toBeLessThan(json.indexOf('"devices"'))
    expect(json.indexOf('"devices"')).toBeLessThan(json.indexOf('"z"'))
    expect(Object.keys(JSON.parse(json))).toEqual(['a', 'devices', 'z'])
  })

  it('校验序列化仓库的 id、引用、哈希和提交父链', () => {
    const first = commitBranch(repository(), 'main', makeDoc('提交'), {
      id: 'commit-1',
      title: '提交',
      author: 'Bob',
      at: AT,
    })
    expect(validateBranchRepository(first.repository).valid).toBe(true)
    const tampered = structuredClone(first.repository)
    tampered.commits[0].documentHash = '0'.repeat(64)
    const result = validateBranchRepository(tampered)
    expect(result.valid).toBe(false)
    expect(result.issues.join('；')).toContain('documentHash')
    const badParent = structuredClone(first.repository)
    badParent.commits[0].parentCommitId = 'missing'
    expect(validateBranchRepository(badParent).valid).toBe(false)
  })

  it('三路自动合并双方不同字段、实体增删并保证原文档不可变', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.devices[0].name = '我方命名'
    theirs.devices[0].spec = '690V'
    theirs.devices.push({ ...structuredClone(base.devices[0]), id: 'dev-c', tag: 'C' })
    ours.devices.push({ ...structuredClone(base.devices[0]), id: 'dev-b', tag: 'B' })
    ours.wires = []
    theirs.title = '对方标题'
    const before = structuredClone(base)
    const result = mergeDocuments(base, ours, theirs)
    expect(result.complete).toBe(true)
    expect(result.conflicts).toEqual([])
    expect(result.validationIssues).toEqual([])
    expect(result.document?.devices.map((entry) => entry.id)).toEqual(['dev-a', 'dev-b', 'dev-c'])
    expect(result.document?.devices[0]).toMatchObject({ name: '我方命名', spec: '690V' })
    expect(result.document?.wires).toEqual([])
    expect(result.document?.title).toBe('对方标题')
    expect(result.applied.map((entry) => entry.path)).toContain('devices/dev-a/name')
    expect(base).toEqual(before)
    expect(Object.isFrozen(base)).toBe(false)
    expect(Object.isFrozen(result.document)).toBe(true)
  })

  it('无变更合并不新增可选集合', () => {
    const base = makeDoc()
    const unchanged = mergeDocuments(base, base, base)
    expect(unchanged.document).toEqual(base)
    expect(hashBranchDocument(unchanged.document!)).toBe(hashBranchDocument(base))
  })

  it('检测同字段不同值冲突并分别选择 ours/theirs 完成合并', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.devices[0].spec = '400V'
    theirs.devices[0].spec = '690V'
    ours.devices[0].name = '相同名称'
    theirs.devices[0].name = '相同名称'
    const result = mergeDocuments(base, ours, theirs)
    expect(result.complete).toBe(false)
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0]).toMatchObject({
      entityType: 'device',
      entityId: 'dev-a',
      field: 'spec',
      ours: '400V',
      theirs: '690V',
    })
    expect(result.applied.map((entry) => entry.path)).toContain('devices/dev-a/name')
    const resolvedOurs = resolveMergeConflicts(base, ours, theirs, result, 'ours')
    expect(resolvedOurs.complete).toBe(true)
    expect(resolvedOurs.document?.devices[0].spec).toBe('400V')
    const resolvedTheirs = resolveMergeConflicts(base, ours, theirs, result, 'theirs')
    expect(resolvedTheirs.document?.devices[0].spec).toBe('690V')
    expect(result.conflicts).toHaveLength(1)
  })

  it('检测实体删除与修改冲突，并可按冲突分别裁决', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.devices = []
    ours.wires = []
    theirs.devices[0].spec = '690V'
    theirs.devices[0].name = '修改'
    theirs.title = '新标题'
    ours.title = '旧标题'
    const snapshots = [base, ours, theirs].map((document) => stableBranchJsonStringify(document))
    const result = mergeDocuments(base, ours, theirs)
    expect(result.complete).toBe(false)
    expect(result.conflicts).toHaveLength(2)
    expect([base, ours, theirs].map(stableBranchJsonStringify)).toEqual(snapshots)
    expect(result.baseHash).toBe(hashBranchDocument(base))
    expect(result.oursHash).toBe(hashBranchDocument(ours))
    expect(result.theirsHash).toBe(hashBranchDocument(theirs))
    const choices = Object.fromEntries(
      result.conflicts.map((conflict) => [
        conflict.id,
        conflict.entityType === 'device' ? 'ours' : 'theirs',
      ]),
    )
    const resolved = resolveMergeConflicts(base, ours, theirs, result, choices)
    expect(resolved.complete).toBe(true)
    expect(resolved.document?.devices).toEqual([])
    expect(resolved.document?.wires).toEqual([])
    expect(resolved.document?.title).toBe('新标题')
  })

  it('拒绝来源哈希变化或产生无效文档的合并', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.title = 'A'
    theirs.title = 'B'
    const result = mergeDocuments(base, ours, theirs)
    expect(() =>
      resolveMergeConflicts(base, ours, { ...theirs, title: 'C' }, result, 'ours'),
    ).toThrow('[MERGE_INPUT_CHANGED]')
    const invalid = structuredClone(base)
    invalid.devices[0].ports[0].electricalType = 'invalid' as never
    expect(() => mergeDocuments(base, invalid, base)).toThrow('[MERGE_INVALID]')
  })

  it('稳定序列化后仍能校验分支点、父链与历史提交', () => {
    const repo = repository()
    const feature = createBranch(repo, {
      id: 'feature',
      name: 'feature',
      from: { type: 'branch', id: 'main' },
      author: 'Bob',
      at: AT,
    })
    const first = commitBranch(
      feature,
      'feature',
      { ...makeDoc(), title: '一' },
      {
        id: 'z-commit',
        title: '一',
        author: 'Bob',
        at: AT,
      },
    )
    const second = commitBranch(
      first.repository,
      'feature',
      { ...makeDoc(), title: '二' },
      {
        id: 'a-commit',
        title: '二',
        author: 'Bob',
        at: AT,
      },
    )
    const serialized = serializeBranchRepository(second.repository)
    const restored = JSON.parse(serialized)
    expect(restored.commits.map((entry: { id: string }) => entry.id)).toEqual([
      'a-commit',
      'z-commit',
    ])
    expect(validateBranchRepository(restored)).toEqual({ valid: true, issues: [] })
    restored.commits.reverse()
    expect(validateBranchRepository(restored).valid).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import {
  CHANGE_SET_SCHEMA_VERSION,
  ChangeSetError,
  addChangeSetComment,
  applyChangeSet,
  approveChangeSet,
  createChangeSet,
  exportChangeSetJson,
  exportChangeSetMarkdown,
  hashDocument,
  rejectChangeSet,
  rollbackChangeSet,
  stableJsonStringify,
  submitChangeSetForReview,
  validateChangeSet,
  validateDocument,
  type ChangeSet,
  type ChangeSetErrorCode,
  type ElecanvsDocument,
  type PatchOperation,
} from './index.js'

const AT = '2026-01-01T00:00:00.000Z'
const LATER = '2026-01-02T00:00:00.000Z'

function makeDoc(): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-1',
    title: '原图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: { author: 'Alice', revisionNumber: 3 },
    sheets: [{ id: 'S1', name: '主图' }],
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
  }
}

function makeOps(): PatchOperation[] {
  return [
    { op: 'update_document', changes: { title: '新图' } },
    {
      op: 'add_device',
      device: {
        id: 'd1',
        tag: 'QF1',
        symbolId: 'breaker',
        name: '断路器',
        category: '配电',
        width: 80,
        height: 50,
        x: 10,
        y: 20,
        ports: [],
      },
    },
  ]
}

function makeDraft(approvers?: string[]): ChangeSet {
  return createChangeSet(makeDoc(), {
    actor: 'alice',
    at: AT,
    id: 'cs-1',
    title: '新增断路器',
    description: 'M5 审阅样例',
    ops: makeOps(),
    approvers,
  })
}

function makeInReview(approvers?: string[]): ChangeSet {
  return submitChangeSetForReview(makeDraft(approvers), makeDoc(), {
    actor: 'alice',
    at: LATER,
    id: 'event-submit',
  })
}

function makeApproved(): ChangeSet {
  return approveChangeSet(makeInReview(), { actor: 'bob', at: LATER, id: 'event-approve' })
}

function expectCode(run: () => unknown, code: ChangeSetErrorCode): ChangeSetError {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(ChangeSetError)
    expect((error as ChangeSetError).code).toBe(code)
    return error as ChangeSetError
  }
  throw new Error(`expected ${code}`)
}

function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .reverse()
        .map(([key, entry]) => [key, reverseKeys(entry)]),
    )
  }
  return value
}

describe('ChangeSet 创建与校验', () => {
  it('从完整快照创建 draft，记录规范化 hash，且不与调用方共享可变对象', () => {
    const document = makeDoc()
    const ops = makeOps()
    const changeSet = createChangeSet(document, {
      actor: 'alice',
      at: AT,
      id: 'cs-1',
      title: '新增断路器',
      ops,
      baseRevision: 3,
    })
    expect(changeSet.schemaVersion).toBe(CHANGE_SET_SCHEMA_VERSION)
    expect(changeSet.status).toBe('draft')
    expect(changeSet.baseHash).toBe(hashDocument(document))
    expect(changeSet.events).toMatchObject([
      { sequence: 1, type: 'created', actor: 'alice', at: AT, to: 'draft' },
    ])
    expect(validateChangeSet(changeSet)).toEqual({ valid: true, issues: [] })

    document.title = '外部修改'
    ops[0] = { op: 'update_document', changes: { title: '外部修改' } }
    expect(changeSet.base.title).toBe('原图')
    expect(changeSet.ops).toEqual(makeOps())
  })

  it('hash 对对象键顺序稳定，数组顺序仍参与 hash', () => {
    expect(hashDocument(reverseKeys(makeDoc()) as ElecanvsDocument)).toBe(hashDocument(makeDoc()))
    expect(stableJsonStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
    const reordered = makeDoc()
    reordered.devices = [
      {
        id: 'd2',
        tag: 'KM1',
        symbolId: 'contactor',
        name: '接触器',
        category: '控制',
        width: 70,
        height: 50,
        x: 0,
        y: 0,
        ports: [],
      },
      {
        id: 'd1',
        tag: 'QF1',
        symbolId: 'breaker',
        name: '断路器',
        category: '配电',
        width: 80,
        height: 50,
        x: 0,
        y: 0,
        ports: [],
      },
    ]
    expect(hashDocument(reordered)).not.toBe(
      hashDocument({ ...reordered, devices: [...reordered.devices].reverse() }),
    )
  })

  it('拒绝非法 base、空 ops、空标题和非法时间', () => {
    expectCode(
      () =>
        createChangeSet(
          { ...makeDoc(), title: '' },
          { actor: 'alice', title: 'x', ops: makeOps() },
        ),
      'DOCUMENT_INVALID',
    )
    expectCode(
      () => createChangeSet(makeDoc(), { actor: 'alice', title: 'x', ops: [] }),
      'INVALID_INPUT',
    )
    expectCode(
      () => createChangeSet(makeDoc(), { actor: 'alice', title: ' ', ops: makeOps() }),
      'INVALID_INPUT',
    )
    expectCode(
      () =>
        createChangeSet(makeDoc(), {
          actor: 'alice',
          title: 'x',
          ops: makeOps(),
          at: 'not-a-date',
        }),
      'INVALID_INPUT',
    )
  })

  it('禁止作者自审批，并对指定审批人去重', () => {
    expectCode(() => makeDraft(['alice']), 'FORBIDDEN')
    const changeSet = makeDraft(['bob', 'bob'])
    expect(changeSet.requiredApprovers).toEqual(['bob'])
  })

  it('validateChangeSet 能发现快照哈希被篡改', () => {
    const changeSet = makeDraft()
    changeSet.base.title = '篡改'
    expect(validateChangeSet(changeSet)).toMatchObject({
      valid: false,
      issues: expect.arrayContaining([expect.stringContaining('baseHash')]),
    })
    expectCode(
      () => submitChangeSetForReview(changeSet, makeDoc(), { actor: 'alice' }),
      'CHANGE_SET_INVALID',
    )
  })
})

describe('ChangeSet 批注与状态机', () => {
  it('支持一般批注、op 锚点和实体锚点，且不可变更新', () => {
    const draft = makeDraft()
    const first = addChangeSetComment(draft, {
      actor: 'bob',
      at: AT,
      id: 'comment-1',
      body: '请核对断路器型号',
      anchor: { opIndex: 1 },
    })
    const second = addChangeSetComment(first, {
      actor: 'carol',
      at: LATER,
      id: 'comment-2',
      body: '网络 n1 也需要说明',
      anchor: { entityType: 'net', entityId: 'n1' },
    })
    expect(draft.comments).toHaveLength(0)
    expect(second.comments).toHaveLength(2)
    expect(second.events.map((event) => event.sequence)).toEqual([1, 2, 3])
    expect(second.events.at(-1)).toMatchObject({ type: 'comment_added', actor: 'carol' })
  })

  it('拒绝重复批注 id、越界 op 和不完整实体锚点', () => {
    const draft = makeDraft()
    const first = addChangeSetComment(draft, { actor: 'bob', id: 'c1', body: '意见' })
    expectCode(
      () => addChangeSetComment(first, { actor: 'bob', id: 'c1', body: '重复' }),
      'INVALID_INPUT',
    )
    expectCode(
      () => addChangeSetComment(draft, { actor: 'bob', body: '意见', anchor: { opIndex: 2 } }),
      'INVALID_INPUT',
    )
    expectCode(
      () =>
        addChangeSetComment(draft, {
          actor: 'bob',
          body: '意见',
          anchor: { entityType: 'device' },
        }),
      'INVALID_INPUT',
    )
    expectCode(
      () =>
        addChangeSetComment(draft, {
          actor: 'bob',
          body: '意见',
          anchor: { entityType: 'unknown' } as never,
        }),
      'INVALID_INPUT',
    )
  })

  it('只有作者能提交；审批结束后冻结批注，且不能重复提交', () => {
    expectCode(
      () => submitChangeSetForReview(makeDraft(), makeDoc(), { actor: 'bob' }),
      'FORBIDDEN',
    )
    const review = makeInReview()
    expect(review.status).toBe('in_review')
    expectCode(
      () => submitChangeSetForReview(review, makeDoc(), { actor: 'alice' }),
      'INVALID_TRANSITION',
    )
    const approved = approveChangeSet(review, { actor: 'bob', at: LATER })
    expectCode(
      () => addChangeSetComment(approved, { actor: 'bob', body: '审批后不能再改' }),
      'INVALID_TRANSITION',
    )
  })

  it('提交和合并都会检测外部 base 修改（包括仅 revision 修改）', () => {
    const changed = makeDoc()
    changed.title = '外部修改'
    const error = expectCode(
      () => submitChangeSetForReview(makeDraft(), changed, { actor: 'alice' }),
      'BASE_CHANGED',
    )
    expect(error.expected).toBe(hashDocument(makeDoc()))
    expect(error.actual).toBe(hashDocument(changed))

    const approved = makeApproved()
    const revisionOnly = makeDoc()
    revisionOnly.metadata.revisionNumber = 4
    expectCode(() => applyChangeSet(approved, revisionOnly, { actor: 'alice' }), 'BASE_CHANGED')
    expectCode(
      () => applyChangeSet(approved, { ...makeDoc(), id: 'other' }, { actor: 'alice' }),
      'DOCUMENT_MISMATCH',
    )
  })

  it('draft 不能直接批准、驳回或合并', () => {
    const draft = makeDraft()
    expectCode(() => approveChangeSet(draft, { actor: 'bob' }), 'INVALID_TRANSITION')
    expectCode(() => rejectChangeSet(draft, { actor: 'bob' }), 'INVALID_TRANSITION')
    expectCode(() => applyChangeSet(draft, makeDoc(), { actor: 'alice' }), 'INVALID_TRANSITION')
  })

  it('单审批人模式：任意非作者批准后进入 approved', () => {
    const approved = makeApproved()
    expect(approved.status).toBe('approved')
    expect(approved.approvals).toEqual([{ approver: 'bob', decision: 'approved', at: LATER }])
    expect(approved.events.at(-1)).toMatchObject({
      type: 'status_changed',
      from: 'in_review',
      to: 'approved',
      sequence: 4,
    })
  })

  it('多审批人模式：必须全部批准；重复审批与越权审批报明确错误', () => {
    const review = makeInReview(['bob', 'carol'])
    expectCode(() => approveChangeSet(review, { actor: 'alice' }), 'FORBIDDEN')
    expectCode(() => approveChangeSet(review, { actor: 'dave' }), 'FORBIDDEN')
    const first = approveChangeSet(review, { actor: 'bob', at: LATER })
    expect(first.status).toBe('in_review')
    expectCode(() => approveChangeSet(first, { actor: 'bob', at: LATER }), 'DUPLICATE_APPROVAL')
    const second = approveChangeSet(first, { actor: 'carol', at: LATER })
    expect(second.status).toBe('approved')
    expect(second.approvals.map((approval) => approval.approver)).toEqual(['bob', 'carol'])
    expectCode(() => rejectChangeSet(second, { actor: 'bob' }), 'INVALID_TRANSITION')
  })

  it('任一有权审批人驳回后进入终态 rejected', () => {
    const rejected = rejectChangeSet(makeInReview(), {
      actor: 'bob',
      at: LATER,
      comment: '型号不符合规格',
    })
    expect(rejected.status).toBe('rejected')
    expect(rejected.approvals[0]).toMatchObject({ decision: 'rejected', comment: '型号不符合规格' })
    expectCode(() => applyChangeSet(rejected, makeDoc(), { actor: 'alice' }), 'INVALID_TRANSITION')
    expectCode(() => approveChangeSet(rejected, { actor: 'carol' }), 'INVALID_TRANSITION')
  })
})

describe('ChangeSet 合并、回滚与原子失败', () => {
  it('批准后原子合并，记录 before/after hash、新 revision 和完整文档', () => {
    const base = makeDoc()
    const approved = makeApproved()
    const result = applyChangeSet(approved, base, { actor: 'alice', at: LATER, id: 'event-merge' })
    expect(result.changeSet.status).toBe('merged')
    expect(result.document?.title).toBe('新图')
    expect(result.document?.devices.map((device) => device.id)).toEqual(['d1'])
    expect(validateDocument(result.document).valid).toBe(true)
    expect(result.changeSet.merge).toMatchObject({
      appliedAt: LATER,
      appliedBy: 'alice',
      beforeHash: hashDocument(base),
      afterHash: hashDocument(result.document!),
      afterRevision: 3,
    })
    expect(result.changeSet.events.at(-1)).toMatchObject({
      type: 'merged',
      from: 'approved',
      to: 'merged',
    })
    expect(validateChangeSet(result.changeSet).valid).toBe(true)

    expectCode(
      () => applyChangeSet(result.changeSet, result.document!, { actor: 'alice' }),
      'INVALID_TRANSITION',
    )
    expectCode(() => approveChangeSet(result.changeSet, { actor: 'bob' }), 'INVALID_TRANSITION')
  })

  it('补丁失败不会改变变更集或当前文档', () => {
    const approved = makeApproved()
    approved.ops.push({ op: 'update_device', id: 'missing', changes: { tag: 'QF2' } })
    const current = makeDoc()
    const snapshot = structuredClone(current)
    const error = expectCode(
      () => applyChangeSet(approved, current, { actor: 'alice' }),
      'PATCH_INVALID',
    )
    expect(error.details?.issues).toBeDefined()
    expect(approved.status).toBe('approved')
    expect(current).toEqual(snapshot)
  })

  it('合并后 validateDocument 失败会拒绝写入', () => {
    const approved = makeApproved()
    approved.ops = [
      {
        op: 'add_device',
        device: {
          id: 'bad',
          tag: 'BAD',
          symbolId: 'generic',
          name: '坏设备',
          category: 'x',
          width: 10,
          height: 10,
          x: 0,
          y: 0,
        } as never,
      },
    ]
    expectCode(() => applyChangeSet(approved, makeDoc(), { actor: 'alice' }), 'PATCH_INVALID')
    expect(approved.status).toBe('approved')
  })

  it('只有作者能合并和回滚', () => {
    expectCode(() => applyChangeSet(makeApproved(), makeDoc(), { actor: 'bob' }), 'FORBIDDEN')
    const merged = applyChangeSet(makeApproved(), makeDoc(), { actor: 'alice', at: LATER })
    expectCode(
      () => rollbackChangeSet(merged.changeSet, merged.document!, { actor: 'bob' }),
      'FORBIDDEN',
    )
  })

  it('回滚恢复完整 base 快照并记录双向 hash；不可重复回滚', () => {
    const base = makeDoc()
    const merged = applyChangeSet(makeApproved(), base, { actor: 'alice', at: LATER })
    const result = rollbackChangeSet(merged.changeSet, merged.document!, {
      actor: 'alice',
      at: '2026-01-03T00:00:00.000Z',
      id: 'event-rollback',
    })
    expect(result.document).toEqual(base)
    expect(result.document?.title).toBe('原图')
    expect(result.changeSet.status).toBe('merged')
    expect(result.changeSet.rollback).toMatchObject({
      fromHash: hashDocument(merged.document!),
      toHash: hashDocument(base),
    })
    expect(result.changeSet.events.at(-1)).toMatchObject({
      type: 'rolled_back',
      from: 'merged',
      to: 'merged',
    })
    expect(validateChangeSet(result.changeSet).valid).toBe(true)
    expectCode(
      () => rollbackChangeSet(result.changeSet, result.document!, { actor: 'alice' }),
      'ROLLBACK_ALREADY_APPLIED',
    )
  })

  it('合并后发生外部修改时回滚拒绝覆盖', () => {
    const merged = applyChangeSet(makeApproved(), makeDoc(), { actor: 'alice', at: LATER })
    const external = structuredClone(merged.document!)
    external.title = '外部编辑'
    expectCode(
      () => rollbackChangeSet(merged.changeSet, external, { actor: 'alice' }),
      'BASE_CHANGED',
    )
  })
})

describe('ChangeSet 导出', () => {
  it('JSON/Markdown 可复现、稳定排序且不修改原变更集', () => {
    let changeSet = makeDraft(['bob', 'carol'])
    changeSet = addChangeSetComment(changeSet, {
      actor: 'bob',
      at: LATER,
      id: 'comment-z',
      body: '第二条 | 意见\n换行',
    })
    changeSet = addChangeSetComment(changeSet, {
      actor: 'carol',
      at: AT,
      id: 'comment-a',
      body: '第一条',
      anchor: { entityType: 'device', entityId: 'd1' },
    })
    changeSet = submitChangeSetForReview(changeSet, makeDoc(), { actor: 'alice', at: LATER })
    changeSet = approveChangeSet(changeSet, { actor: 'bob', at: LATER })
    changeSet = approveChangeSet(changeSet, { actor: 'carol', at: LATER })
    changeSet = applyChangeSet(changeSet, makeDoc(), { actor: 'alice', at: LATER }).changeSet

    const before = structuredClone(changeSet)
    const json = exportChangeSetJson(changeSet)
    const markdown = exportChangeSetMarkdown(changeSet)
    expect(exportChangeSetJson(changeSet)).toBe(json)
    expect(exportChangeSetMarkdown(changeSet)).toBe(markdown)
    expect(changeSet).toEqual(before)
    expect(JSON.parse(json).comments.map((comment: { id: string }) => comment.id)).toEqual([
      'comment-a',
      'comment-z',
    ])
    expect(markdown).toContain('# 变更集审阅报告：新增断路器')
    expect(markdown).toContain('第二条 \\| 意见<br>换行')
    expect(markdown).toContain('device:d1')
    expect(markdown).toContain('## 合并与回滚')
    expect(markdown).toContain('## 原始 JSON')
    expect(markdown).not.toContain('undefined')
    expect(json.indexOf('"approvals"')).toBeLessThan(json.indexOf('"author"'))
    expect(json.indexOf('"afterHash"')).toBeLessThan(json.indexOf('"appliedAt"'))

    const reordered = structuredClone(changeSet)
    reordered.comments.reverse()
    reordered.approvals.reverse()
    reordered.events.reverse()
    expect(exportChangeSetJson(reordered)).toBe(json)
    expect(exportChangeSetMarkdown(reordered)).toBe(markdown)
  })

  it('完整审阅报告快照', () => {
    let changeSet = makeInReview()
    changeSet = addChangeSetComment(changeSet, {
      actor: 'bob',
      at: LATER,
      id: 'comment-1',
      body: '请核对型号',
      anchor: { opIndex: 1 },
    })
    changeSet = approveChangeSet(changeSet, {
      actor: 'bob',
      at: LATER,
      id: 'event-approve',
      comment: '确认无误',
    })
    changeSet = applyChangeSet(changeSet, makeDoc(), {
      actor: 'alice',
      at: LATER,
      id: 'event-merge',
    }).changeSet
    expect(exportChangeSetMarkdown(changeSet)).toMatchSnapshot()
  })
})

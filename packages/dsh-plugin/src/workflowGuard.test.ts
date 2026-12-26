import { describe, expect, it } from 'vitest'
import { apply, type DshContextLike } from './index.js'
import {
  BLOCKED_WORKFLOW_IDS,
  createWorkflowGuardListener,
  evaluateWorkflowGuard,
  latestHumanInstruction,
  sessionEvidence,
  type WorkflowGuardExecutionLike,
} from './workflowGuard.js'

interface FakeEvent {
  type: string
  data: {
    role?: string
    source?: { kind?: string }
    content?: Array<{ type: string; text?: string }>
  }
}

function humanEvent(text: string): FakeEvent {
  return {
    type: 'user/message',
    data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] },
  }
}

function contextEvent(text: string): FakeEvent {
  return {
    type: 'user/message',
    data: { role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text }] },
  }
}

function sessionWith(events: FakeEvent[]): { snapshotEvents: () => FakeEvent[] } {
  return { snapshotEvents: () => events }
}

const ALLOW = async () => ({ kind: 'allow' as const })

describe('latestHumanInstruction', () => {
  it('reads the last direct human prompt and ignores injected context and tool results', () => {
    const session = sessionWith([
      humanEvent('统计 examples/robot.elecanvs.json 的设备'),
      contextEvent('system reminder with 检查 and 导出 keywords'),
      humanEvent('把 examples/robot.elecanvs.json 中 w1 重命名为 101'),
      contextEvent('time-context'),
    ])
    expect(latestHumanInstruction(session)).toBe(
      '把 examples/robot.elecanvs.json 中 w1 重命名为 101',
    )
  })

  it('returns null for unreadable, empty, or non-human sessions', () => {
    expect(latestHumanInstruction(undefined)).toBeNull()
    expect(latestHumanInstruction({})).toBeNull()
    expect(latestHumanInstruction(sessionWith([]))).toBeNull()
    expect(latestHumanInstruction(sessionWith([contextEvent('runtime')]))).toBeNull()
    expect(
      latestHumanInstruction({
        snapshotEvents() {
          throw new Error('boom')
        },
      }),
    ).toBeNull()
  })

  it('falls back to ownEvents when snapshotEvents is absent', () => {
    const session = { ownEvents: () => [humanEvent('执行 ERC 校验 a.elecanvs.json')] }
    expect(latestHumanInstruction(session)).toBe('执行 ERC 校验 a.elecanvs.json')
  })
})

describe('evaluateWorkflowGuard', () => {
  it('blocks write-classified calls when the latest human instruction is clarify', () => {
    const verdict = evaluateWorkflowGuard(
      'elecanvs_apply_patch',
      { path: 'x.json', write: true },
      '你好',
    )
    expect(verdict.blocked).toBe(true)
    expect(verdict.planId).toBe('clarify')
    expect(verdict.reason).toContain('[WORKFLOW_BLOCKED]')
    expect(verdict.reason).toContain('clarify')
  })

  it('blocks writes for unsupported terminal mutations', () => {
    const verdict = evaluateWorkflowGuard(
      'terminal_configure',
      { path: 'x.json', strip: 'X1', write: true },
      '把 examples/robot.elecanvs.json 中端子排 X1 删除',
    )
    expect(verdict.blocked).toBe(true)
    expect(verdict.planId).toBe('unsupported')
    expect(verdict.reason).toContain('unsupported')
  })

  it('never blocks read-only calls, previews, or calls without a human instruction', () => {
    expect(evaluateWorkflowGuard('elecanvs_summary', { path: 'x.json' }, '你好').blocked).toBe(
      false,
    )
    expect(
      evaluateWorkflowGuard('elecanvs_apply_patch', { path: 'x.json', write: false }, '你好')
        .blocked,
    ).toBe(false)
    expect(
      evaluateWorkflowGuard('elecanvs_import_wireviz', { yamlPath: 'in.yml' }, '你好').blocked,
    ).toBe(false)
    expect(
      evaluateWorkflowGuard('elecanvs_apply_patch', { path: 'x.json', write: true }, null).blocked,
    ).toBe(false)
  })

  it('allows writes once the user supplies a supported instruction', () => {
    const patch = evaluateWorkflowGuard(
      'elecanvs_apply_patch',
      { path: 'x.json', write: true },
      '把 examples/robot.elecanvs.json 中 w1 重命名为 101',
    )
    expect(patch).toMatchObject({ blocked: false, planId: 'patch' })
    const imported = evaluateWorkflowGuard(
      'elecanvs_import_kicad',
      { kicadPath: 'a.kicad_sch', outPath: 'out.json' },
      '导入 examples/demo.kicad_sch 并保存为 examples/demo-imported.elecanvs.json',
    )
    expect(imported).toMatchObject({ blocked: false, planId: 'import' })
  })

  it('allows writes when a composite instruction names an explicit write workflow', () => {
    const verdict = evaluateWorkflowGuard(
      'elecanvs_apply_patch',
      { path: 'x.json', write: true },
      '先调用 elecanvs_summary 核对导线，再调用 elecanvs_erc 记录基线，随后把 w1 重命名为 101，最后再执行 ERC',
    )
    expect(verdict).toMatchObject({ blocked: false, planId: 'clarify' })
  })

  it('keeps blocking composite instructions without any write workflow', () => {
    const verdict = evaluateWorkflowGuard(
      'elecanvs_apply_patch',
      { path: 'x.json', write: true },
      '对 a.elecanvs.json 执行 ERC，然后导出 BOM',
    )
    expect(verdict.blocked).toBe(true)
  })

  it('re-plans on every call, so a later clarifying message unblocks the write', () => {
    const blocked = evaluateWorkflowGuard(
      'elecanvs_apply_patch',
      { path: 'x.json', write: true },
      '你好',
    )
    expect(blocked.blocked).toBe(true)
    const unblocked = evaluateWorkflowGuard(
      'elecanvs_apply_patch',
      { path: 'x.json', write: true },
      '把 a.elecanvs.json 中 w1 重命名为 101',
    )
    expect(unblocked.blocked).toBe(false)
    expect(BLOCKED_WORKFLOW_IDS.has('clarify')).toBe(true)
    expect(BLOCKED_WORKFLOW_IDS.has('unsupported')).toBe(true)
    expect(BLOCKED_WORKFLOW_IDS.has('patch')).toBe(false)
  })
})

describe('createWorkflowGuardListener', () => {
  const exec = (
    name: string,
    args: Record<string, unknown>,
    session?: unknown,
  ): WorkflowGuardExecutionLike => ({
    name,
    arguments: args,
    ...(session !== undefined ? { agent: { session } } : {}),
  })

  it('denies a clarify write before the approval listener runs', async () => {
    const listener = createWorkflowGuardListener()
    let nextCalls = 0
    const decision = await listener(
      exec(
        'elecanvs_apply_patch',
        { path: 'x.json', write: true },
        sessionWith([humanEvent('你好')]),
      ),
      async () => {
        nextCalls += 1
        return { kind: 'allow' }
      },
    )
    expect(decision.kind).toBe('deny')
    expect(nextCalls).toBe(0)
  })

  it('delegates allowed writes and read-only calls to next()', async () => {
    const listener = createWorkflowGuardListener()
    const allowed = await listener(
      exec(
        'elecanvs_apply_patch',
        { path: 'x.json', write: true },
        sessionWith([humanEvent('把 a.elecanvs.json 中 w1 重命名为 101')]),
      ),
      ALLOW,
    )
    expect(allowed).toEqual({ kind: 'allow' })

    const readOnly = await listener(
      exec('elecanvs_summary', { path: 'x.json' }, sessionWith([humanEvent('你好')])),
      ALLOW,
    )
    expect(readOnly).toEqual({ kind: 'allow' })

    const noSession = await listener(
      exec('elecanvs_apply_patch', { path: 'x.json', write: true }),
      ALLOW,
    )
    expect(noSession).toEqual({ kind: 'allow' })
  })

  it('denies a write that references an id not present in session tool evidence', async () => {
    const listener = createWorkflowGuardListener()
    let nextCalls = 0
    const decision = await listener(
      exec(
        'elecanvs_apply_patch',
        { path: 'x.json', write: true, ops: [{ op: 'remove_wire', id: 'wire_fabricated' }] },
        sessionWith([humanEvent('把 a.elecanvs.json 中 w1 重命名为 101')]),
      ),
      async () => {
        nextCalls += 1
        return { kind: 'allow' }
      },
    )
    expect(decision.kind).toBe('deny')
    expect(decision.reason).toContain('[EVIDENCE_GUARD_BLOCKED]')
    expect(decision.reason).toContain('wire_fabricated')
    expect(nextCalls).toBe(0)
  })

  it('allows a write whose reference was observed in a successful tool result', async () => {
    const event = {
      type: 'tool/result',
      data: {
        message: {
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_1',
              isError: false,
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({ wireSample: [{ id: 'wire_e2e_1', label: 'E2E-001' }] }),
                },
              ],
            },
          ],
        },
      },
    }
    const session = sessionWith([
      humanEvent('把 a.elecanvs.json 中 w1 重命名为 101'),
      event as unknown as FakeEvent,
    ])
    expect(sessionEvidence(session)?.wireIds).toContain('wire_e2e_1')
    const decision = await createWorkflowGuardListener()(
      exec(
        'elecanvs_apply_patch',
        { path: 'x.json', write: true, ops: [{ op: 'remove_wire', id: 'wire_e2e_1' }] },
        session,
      ),
      ALLOW,
    )
    expect(decision).toEqual({ kind: 'allow' })
  })
})

describe('apply() pre-execute composition', () => {
  it('runs the workflow gate first and the write approval gate second', async () => {
    let listener:
      | ((
          exec: {
            name?: string
            arguments?: Record<string, unknown>
            agent?: { session?: unknown }
          },
          next: () => Promise<{ kind: 'allow' }>,
        ) => Promise<{ kind: string; reason?: string }>)
      | undefined
    const ctx = {
      tools: { register: () => undefined },
      on: (event: string, fn: typeof listener) => {
        if (event === 'tools/pre-execute') listener = fn
      },
    } as unknown as DshContextLike
    apply(ctx, { rootDir: '/tmp/elecanvs-root' })
    expect(listener).toBeDefined()

    const blocked = await listener!(
      {
        name: 'elecanvs_apply_patch',
        arguments: { path: 'x.json', write: true },
        agent: { session: sessionWith([humanEvent('你好')]) },
      },
      ALLOW,
    )
    expect(blocked.kind).toBe('deny')
    expect(blocked.reason).toContain('[WORKFLOW_BLOCKED]')

    const asked = await listener!(
      {
        name: 'elecanvs_apply_patch',
        arguments: { path: 'x.json', write: true },
        agent: { session: sessionWith([humanEvent('把 a.elecanvs.json 中 w1 重命名为 101')]) },
      },
      ALLOW,
    )
    expect(asked.kind).toBe('ask')
  })
})

/**
 * Runtime enforcement for the pure orchestrator planner (P4-2).
 *
 * `planWorkflow` classifies the latest human instruction into a workflow.
 * Previously that conclusion was advisory only. This module turns the two
 * "cannot act yet" conclusions (`clarify` / `unsupported`) into a hard
 * `tools/pre-execute` gate: write-classified tool calls are denied until the
 * user supplies an instruction the planner can route to a concrete workflow.
 *
 * Read-only calls (previews, summaries, ERC, trace, list/inspect/check) are
 * never blocked: only calls that `classifyElecanvsWrite` would send to the
 * approval gate are checked.
 */

import {
  classifyElecanvsWrite,
  extractEvidence,
  formatEvidenceViolation,
  validateToolEvidenceReferences,
} from '@elecanvs/dsh-utils'
import type { EvidenceSet, PreToolDecisionLike, PreToolExecutionLike } from '@elecanvs/dsh-utils'
import { planWorkflow } from './orchestrator.js'
import type { WorkflowPlan } from './orchestrator.js'

export interface WorkflowGuardExecutionLike extends PreToolExecutionLike {
  agent?: { session?: unknown } | null
}

export type WorkflowGuardListener = (
  exec: WorkflowGuardExecutionLike,
  next: () => Promise<PreToolDecisionLike> | PreToolDecisionLike,
) => Promise<PreToolDecisionLike>

/** Planner conclusions that mean "no concrete workflow could be routed yet". */
export const BLOCKED_WORKFLOW_IDS: ReadonlySet<WorkflowPlan['id']> = new Set([
  'clarify',
  'unsupported',
])

/**
 * Workflows whose tools can actually write to disk. A composite instruction
 * that names one of these is not ambiguous about wanting a write — it just
 * lists several steps — so the guard lets it through to the approval and
 * evidence gates instead of demanding the user split the sentence.
 */
const WRITE_CAPABLE_WORKFLOWS: ReadonlySet<WorkflowPlan['id']> = new Set([
  'patch',
  'terminal',
  'import',
])

/** Text blocks of a DSH user message; non-text blocks are ignored. */
function messageText(message: unknown): string {
  if (!message || typeof message !== 'object') return ''
  const content = (message as { content?: unknown }).content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (block && typeof block === 'object') {
      const { type, text } = block as { type?: unknown; text?: unknown }
      if (type === 'text' && typeof text === 'string' && text.trim()) parts.push(text.trim())
    }
  }
  return parts.join('\n')
}

function sessionEvents(session: unknown): readonly unknown[] | null {
  if (!session || typeof session !== 'object') return null
  const candidate = session as { snapshotEvents?: unknown; ownEvents?: unknown }
  try {
    if (typeof candidate.snapshotEvents === 'function') {
      const events = (candidate.snapshotEvents as () => unknown).call(session)
      if (Array.isArray(events)) return events
    }
    if (typeof candidate.ownEvents === 'function') {
      const events = (candidate.ownEvents as () => unknown).call(session)
      if (Array.isArray(events)) return events
    }
  } catch {
    // A session shape we cannot read must not block tool calls.
  }
  return null
}

/**
 * Latest direct human prompt in the session log.
 *
 * DSH stores injected context (runtime-context / time-context /
 * agent-instructions) and tool results as separate `user/message` events whose
 * `source.kind` is not `user`; only a real human prompt counts as the
 * instruction being enforced. Returns null when the session is unreadable or
 * has no human message yet (programmatic callers stay unaffected).
 */
export function latestHumanInstruction(session: unknown): string | null {
  const events = sessionEvents(session)
  if (events === null) return null
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i] as { type?: unknown; data?: unknown } | null
    if (!event || event.type !== 'user/message') continue
    const message = event.data as {
      role?: unknown
      source?: { kind?: unknown }
      content?: unknown
    } | null
    if (!message || message.source?.kind !== 'user') continue
    const text = messageText(message)
    if (text) return text
  }
  return null
}

/** Successful tool results observed in the current DSH session. */
export function sessionEvidence(session: unknown): EvidenceSet | null {
  const events = sessionEvents(session)
  if (events === null) return null
  return extractEvidence(
    events.filter((event) => {
      const type = (event as { type?: unknown } | null)?.type
      return type === 'tool/result'
    }),
  )
}

export interface WorkflowGuardVerdict {
  blocked: boolean
  planId?: WorkflowPlan['id']
  reason?: string
}

function blockedReason(plan: WorkflowPlan, toolName: string): string {
  const label =
    plan.id === 'clarify'
      ? '最近一条用户指令意图不明确（clarify）'
      : '最近一条用户指令不受支持（unsupported）'
  const question = plan.question ? ` ${plan.question}` : ''
  return `[WORKFLOW_BLOCKED] ${label}，已拒绝写入类工具 ${toolName}。${question} 请先向用户追问澄清或改用只读工具；用户补充明确指令后会自动重新规划。 / The latest human instruction is ${plan.id}; write tool ${toolName} was blocked until the user clarifies.`
}

/**
 * Pure verdict for one would-be write call: blocks only when the latest human
 * instruction plans to `clarify` / `unsupported`. A missing instruction (no
 * human message / unreadable session) allows the call to proceed to `next()`.
 */
export function evaluateWorkflowGuard(
  name: string,
  args: Record<string, unknown>,
  instruction: string | null,
  plan: (text: string) => WorkflowPlan = planWorkflow,
): WorkflowGuardVerdict {
  if (instruction === null) return { blocked: false }
  if (classifyElecanvsWrite(name, args) === undefined) return { blocked: false }
  const result = plan(instruction)
  if (!BLOCKED_WORKFLOW_IDS.has(result.id)) return { blocked: false, planId: result.id }
  if (
    result.id === 'clarify' &&
    result.composite?.some((workflow) => WRITE_CAPABLE_WORKFLOWS.has(workflow))
  ) {
    return { blocked: false, planId: result.id }
  }
  return { blocked: true, planId: result.id, reason: blockedReason(result, name) }
}

/**
 * `tools/pre-execute` listener: evaluate the latest human instruction before
 * delegating. A deny short-circuits the waterfall (the write approval listener
 * is never asked); otherwise `next()` runs the remaining permission pipeline.
 */
export function createWorkflowGuardListener(
  plan: (text: string) => WorkflowPlan = planWorkflow,
): WorkflowGuardListener {
  return async (exec, next) => {
    const args =
      exec.arguments && typeof exec.arguments === 'object'
        ? (exec.arguments as Record<string, unknown>)
        : {}
    const name = String(exec.name ?? '')
    if (classifyElecanvsWrite(name, args) !== undefined) {
      const instruction = latestHumanInstruction(exec.agent?.session)
      const verdict = evaluateWorkflowGuard(name, args, instruction, plan)
      if (verdict.blocked) {
        return {
          kind: 'deny',
          reason: verdict.reason ?? '[WORKFLOW_BLOCKED] 指令不明确，已拒绝写入',
        }
      }
      const evidence = sessionEvidence(exec.agent?.session)
      if (evidence !== null) {
        const result = validateToolEvidenceReferences(name, args, evidence)
        if (!result.valid) {
          return {
            kind: 'deny',
            reason: `[EVIDENCE_GUARD_BLOCKED] 写入参数引用未在工具返回中出现，已拒绝执行。\n${formatEvidenceViolation(result)}`,
          }
        }
      }
    }
    return next()
  }
}

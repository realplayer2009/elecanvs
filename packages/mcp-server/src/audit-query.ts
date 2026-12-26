import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import type { AuditRecord } from './policy.js'

export interface AuditQuery {
  tool?: string
  decision?: AuditRecord['decision']
  outcome?: AuditRecord['outcome']
  requestId?: string
  contains?: string
  since?: string
  until?: string
  last?: number
}

export interface AuditQueryResult {
  file: string
  records: AuditRecord[]
}

export interface AuditSummary {
  file: string
  recordsMatched: number
  recordsScanned: number
  firstTs: string | null
  lastTs: string | null
  byTool: Record<string, number>
  byDecision: Record<string, number>
  byOutcome: Record<string, number>
  byRisk: Record<string, number>
  byApprovedBy: Record<string, number>
}

function timestamp(value: string, name: string): number {
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) throw new Error(`${name} 必须是有效 ISO 日期`)
  return parsed
}

function validateQuery(query: AuditQuery): { since?: number; until?: number } {
  if (query.last !== undefined && (!Number.isInteger(query.last) || query.last < 1)) {
    throw new Error('--last 必须是正整数')
  }
  const since = query.since === undefined ? undefined : timestamp(query.since, '--since')
  const until = query.until === undefined ? undefined : timestamp(query.until, '--until')
  if (since !== undefined && until !== undefined && since > until) {
    throw new Error('--since 不能晚于 --until')
  }
  return { since, until }
}

function matches(record: AuditRecord, query: AuditQuery, since?: number, until?: number): boolean {
  if (query.tool !== undefined && record.tool !== query.tool) return false
  if (query.decision !== undefined && record.decision !== query.decision) return false
  if (query.outcome !== undefined && record.outcome !== query.outcome) return false
  if (query.requestId !== undefined && record.requestId !== query.requestId) return false
  if (query.contains !== undefined && !JSON.stringify(record).includes(query.contains)) return false
  const time = Date.parse(record.ts)
  return (since === undefined || time >= since) && (until === undefined || time <= until)
}

async function* scanAudit(file: string): AsyncGenerator<{ record: AuditRecord; line: number }> {
  const input = createReadStream(file, { encoding: 'utf8' })
  const lines = createInterface({ input, crlfDelay: Infinity })
  let line = 0
  for await (const text of lines) {
    line += 1
    if (!text.trim()) continue
    let record: AuditRecord
    try {
      const value: unknown = JSON.parse(text)
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('记录必须是 JSON 对象')
      }
      record = value as AuditRecord
      if (typeof record.ts !== 'string' || typeof record.tool !== 'string') {
        throw new Error('记录缺少字符串 ts/tool')
      }
      if (!Number.isFinite(Date.parse(record.ts))) throw new Error('ts 不是有效日期')
    } catch (error) {
      throw new Error(
        `审计文件格式错误 ${file}:${line}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    yield { record, line }
  }
}

/** Stream a JSONL audit file, failing loudly on malformed records instead of hiding evidence. */
export async function queryAuditLog(
  file: string,
  query: AuditQuery = {},
): Promise<AuditQueryResult> {
  const { since, until } = validateQuery(query)
  const matched: AuditRecord[] = []
  const tail: AuditRecord[] = []
  for await (const { record } of scanAudit(file)) {
    if (!matches(record, query, since, until)) continue
    if (query.last === undefined) {
      matched.push(record)
    } else {
      tail.push(record)
      if (tail.length > query.last) tail.shift()
    }
  }
  return { file, records: query.last === undefined ? matched : tail }
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1
}

export async function summarizeAuditLog(
  file: string,
  query: AuditQuery = {},
): Promise<AuditSummary> {
  const { since, until } = validateQuery(query)
  const summary: AuditSummary = {
    file,
    recordsMatched: 0,
    recordsScanned: 0,
    firstTs: null,
    lastTs: null,
    byTool: {},
    byDecision: {},
    byOutcome: {},
    byRisk: {},
    byApprovedBy: {},
  }
  for await (const { record } of scanAudit(file)) {
    summary.recordsScanned += 1
    if (!matches(record, query, since, until)) continue
    summary.recordsMatched += 1
    if (summary.firstTs === null || Date.parse(record.ts) < Date.parse(summary.firstTs)) {
      summary.firstTs = record.ts
    }
    if (summary.lastTs === null || Date.parse(record.ts) > Date.parse(summary.lastTs)) {
      summary.lastTs = record.ts
    }
    increment(summary.byTool, record.tool)
    increment(summary.byDecision, String(record.decision))
    increment(summary.byOutcome, String(record.outcome))
    increment(summary.byRisk, String(record.risk))
    increment(summary.byApprovedBy, record.approvedBy ?? '(none)')
  }
  return summary
}

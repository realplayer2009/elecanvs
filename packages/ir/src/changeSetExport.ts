import {
  stableJsonStringify,
  type ChangeSet,
  type ChangeSetApproval,
  type ChangeSetComment,
  type ChangeSetEvent,
} from './changeSet.js'

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function byTimeThenId<T extends { at: string; id: string }>(a: T, b: T): number {
  return a.at < b.at ? -1 : a.at > b.at ? 1 : byId(a, b)
}

function sortedComments(comments: ChangeSetComment[]): ChangeSetComment[] {
  return [...comments].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : byId(a, b),
  )
}

function sortedApprovals(approvals: ChangeSetApproval[]): ChangeSetApproval[] {
  return [...approvals].sort((a, b) => {
    if (a.at !== b.at) return a.at < b.at ? -1 : 1
    return a.approver < b.approver ? -1 : a.approver > b.approver ? 1 : 0
  })
}

function sortedEvents(events: ChangeSetEvent[]): ChangeSetEvent[] {
  return [...events].sort((a, b) => a.sequence - b.sequence || byTimeThenId(a, b))
}

function exportProjection(changeSet: ChangeSet): ChangeSet {
  return {
    ...structuredClone(changeSet),
    comments: sortedComments(changeSet.comments),
    approvals: sortedApprovals(changeSet.approvals),
    events: sortedEvents(changeSet.events),
  }
}

function sortJsonKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, record[key]]),
  )
}

/**
 * Deterministic JSON export. Audit collections are stably sorted; patch order is
 * preserved because it is semantically significant. No wall-clock export time is added.
 */
export function exportChangeSetJson(changeSet: ChangeSet): string {
  return `${JSON.stringify(exportProjection(changeSet), sortJsonKeys, 2)}\n`
}

function markdownText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

function anchorLabel(comment: ChangeSetComment): string {
  const anchor = comment.anchor
  if (!anchor) return '—'
  const parts: string[] = []
  if (anchor.opIndex !== undefined) parts.push(`ops[${anchor.opIndex}]`)
  if (anchor.entityType !== undefined && anchor.entityId !== undefined) {
    parts.push(`${anchor.entityType}:${anchor.entityId}`)
  }
  return parts.length > 0 ? parts.join(' / ') : '—'
}

/** Stable, human-readable review report suitable for archiving and pull-request discussion. */
export function exportChangeSetMarkdown(changeSet: ChangeSet): string {
  const projected = exportProjection(changeSet)
  const lines: string[] = [
    `# 变更集审阅报告：${markdownText(changeSet.title)}`,
    '',
    `- 变更集 ID：\`${changeSet.id}\``,
    `- 文档 ID：\`${changeSet.documentId}\``,
    `- 状态：\`${changeSet.status}\``,
    `- 作者：${markdownText(changeSet.author)}`,
    `- 创建时间：${changeSet.createdAt}`,
    `- 更新时间：${changeSet.updatedAt}`,
    `- Base revision：${changeSet.baseRevision === undefined ? '—' : changeSet.baseRevision}`,
    `- Base hash：\`${changeSet.baseHash}\``,
    `- 操作数：${changeSet.ops.length}`,
    `- 指定审批人：${changeSet.requiredApprovers.length > 0 ? changeSet.requiredApprovers.map(markdownText).join('、') : '任意非作者审阅人'}`,
  ]
  if (changeSet.description !== undefined) {
    lines.push('', '## 描述', '', markdownText(changeSet.description))
  }

  lines.push('', '## 变更操作', '', '| # | 操作 | JSON |', '| --- | --- | --- |')
  changeSet.ops.forEach((op, index) => {
    lines.push(`| ${index} | \`${op.op}\` | \`${markdownText(stableJsonStringify(op))}\` |`)
  })

  lines.push('', '## 审阅批注', '')
  if (projected.comments.length === 0) lines.push('无批注。')
  else {
    lines.push('| ID | 作者 | 时间 | 锚点 | 内容 |', '| --- | --- | --- | --- | --- |')
    for (const comment of projected.comments) {
      lines.push(
        `| \`${markdownText(comment.id)}\` | ${markdownText(comment.author)} | ${comment.createdAt} | ${markdownText(anchorLabel(comment))} | ${markdownText(comment.body)} |`,
      )
    }
  }

  lines.push('', '## 审批记录', '')
  if (projected.approvals.length === 0) lines.push('暂无审批。')
  else {
    lines.push('| 审批人 | 决定 | 时间 | 意见 |', '| --- | --- | --- | --- |')
    for (const approval of projected.approvals) {
      lines.push(
        `| ${markdownText(approval.approver)} | \`${approval.decision}\` | ${approval.at} | ${approval.comment === undefined ? '—' : markdownText(approval.comment)} |`,
      )
    }
  }

  lines.push('', '## 审计时间线', '')
  if (projected.events.length === 0) lines.push('暂无事件。')
  else {
    lines.push('| # | 事件 | 作者 | 时间 | 状态流转 |', '| --- | --- | --- | --- | --- |')
    for (const event of projected.events) {
      const transition = event.from || event.to ? `${event.from ?? '—'} → ${event.to ?? '—'}` : '—'
      lines.push(
        `| ${event.sequence} | \`${event.type}\` | ${markdownText(event.actor)} | ${event.at} | ${transition} |`,
      )
    }
  }

  lines.push('', '## 合并与回滚', '')
  if (!changeSet.merge) lines.push('尚未合并。')
  else {
    lines.push(
      `- 合并时间：${changeSet.merge.appliedAt}`,
      `- 合并人：${markdownText(changeSet.merge.appliedBy)}`,
      `- Before hash：\`${changeSet.merge.beforeHash}\``,
      `- After hash：\`${changeSet.merge.afterHash}\``,
      `- After revision：${changeSet.merge.afterRevision ?? '—'}`,
    )
    if (changeSet.rollback) {
      lines.push(
        `- 回滚时间：${changeSet.rollback.rolledBackAt}`,
        `- 回滚人：${markdownText(changeSet.rollback.rolledBackBy)}`,
        `- 回滚 from hash：\`${changeSet.rollback.fromHash}\``,
        `- 回滚 to hash：\`${changeSet.rollback.toHash}\``,
      )
    } else lines.push('- 尚未回滚。')
  }

  lines.push('', '## 原始 JSON', '', '```json', stableJsonStringify(projected), '```', '')
  return lines.join('\n')
}

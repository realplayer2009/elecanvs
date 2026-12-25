import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GitCompareArrows, History, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { createVersionSnapshot, diffVersionSnapshots, summarizeVersionDiff } from '@elecanvs/ir'
import type { ElecanvsDocument, VersionSnapshot, VersionSnapshotReason } from '@elecanvs/ir'
import { deleteSnapshot, listSnapshots, putSnapshot } from '../historyStore.js'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'

interface HistoryDrawerProps {
  open: boolean
  doc: ElecanvsDocument
  refreshToken: number
  onClose: () => void
  onRestore: (snapshot: VersionSnapshot) => void
  onStatusMsg: (msg: string) => void
}

const REASON_KEYS: Record<VersionSnapshotReason, string> = {
  manual: '手动快照',
  auto: '自动快照',
  restore: '回退快照',
  import: '导入快照',
  initial: '初始快照',
  template: '模板快照',
  'before-replace': '替换前快照',
}

function formatTime(ts: number, lang: 'zh' | 'en'): string {
  try {
    return new Date(ts).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return new Date(ts).toISOString()
  }
}

export function HistoryDrawer({
  open,
  doc,
  refreshToken,
  onClose,
  onRestore,
  onStatusMsg,
}: HistoryDrawerProps) {
  const { lang, lt } = useI18n()
  const [snapshots, setSnapshots] = useState<VersionSnapshot[]>([])
  const [loading, setLoading] = useState(true)
  const [label, setLabel] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef<HTMLElement>(null)
  useModalFocusTrap(dialogRef, open)

  const reload = useCallback(async () => {
    const items = await listSnapshots(doc.id)
    setSnapshots(items)
    setLoading(false)
  }, [doc.id])

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setState 发生在 await IndexedDB 之后，非同步级联渲染
    void reload()
  }, [open, refreshToken, reload])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  const selected = useMemo(
    () => snapshots.find((snapshot) => snapshot.id === selectedId) ?? null,
    [snapshots, selectedId],
  )

  const diff = useMemo(() => {
    if (!selected) return null
    const current = diffVersionSnapshots(selected.doc, doc)
    const beforeDevices = new Map(selected.doc.devices.map((d) => [d.id, d]))
    const afterDevices = new Map(doc.devices.map((d) => [d.id, d]))
    const beforeWires = new Map(selected.doc.wires.map((w) => [w.id, w]))
    const afterWires = new Map(doc.wires.map((w) => [w.id, w]))
    const beforeSheets = new Map((selected.doc.sheets ?? []).map((s) => [s.id, s]))
    const afterSheets = new Map((doc.sheets ?? []).map((s) => [s.id, s]))
    const deviceLabel = (id: string, side: 'added' | 'removed' | 'modified') => {
      const d =
        (side === 'removed' ? beforeDevices : afterDevices).get(id) ??
        afterDevices.get(id) ??
        beforeDevices.get(id)
      return d ? `${d.tag} — ${d.name}` : id
    }
    const wireLabel = (id: string, side: 'added' | 'removed' | 'modified') => {
      const w =
        (side === 'removed' ? beforeWires : afterWires).get(id) ??
        afterWires.get(id) ??
        beforeWires.get(id)
      return w ? (w.label ? `${w.label} (${id})` : id) : id
    }
    const sheetLabel = (id: string, side: 'added' | 'removed' | 'modified') => {
      const s =
        (side === 'removed' ? beforeSheets : afterSheets).get(id) ??
        afterSheets.get(id) ??
        beforeSheets.get(id)
      return s ? `${s.id} ${s.name}` : id
    }
    return {
      summary: summarizeVersionDiff(current),
      devices: {
        added: current.addedDeviceIds.map((id) => deviceLabel(id, 'added')),
        removed: current.removedDeviceIds.map((id) => deviceLabel(id, 'removed')),
        modified: current.modifiedDeviceIds.map((id) => deviceLabel(id, 'modified')),
      },
      wires: {
        added: current.addedWireIds.map((id) => wireLabel(id, 'added')),
        removed: current.removedWireIds.map((id) => wireLabel(id, 'removed')),
        modified: current.modifiedWireIds.map((id) => wireLabel(id, 'modified')),
      },
      sheets: {
        added: current.addedSheetIds.map((id) => sheetLabel(id, 'added')),
        removed: current.removedSheetIds.map((id) => sheetLabel(id, 'removed')),
        modified: current.modifiedSheetIds.map((id) => sheetLabel(id, 'modified')),
      },
    }
  }, [selected, doc])

  if (!open) return null

  const handleCreate = async () => {
    if (busy) return
    setBusy(true)
    const snapshot = createVersionSnapshot(doc, {
      ...(label.trim() ? { label: label.trim() } : {}),
      reason: 'manual',
    })
    const removed = await putSnapshot(snapshot)
    setBusy(false)
    if (removed === null) {
      onStatusMsg(lt('版本历史不可用：浏览器 IndexedDB 被禁用。'))
      return
    }
    setLabel('')
    onStatusMsg(lt('已保存版本：{label}', { label: snapshot.label }))
    await reload()
  }

  const handleDelete = async (snapshot: VersionSnapshot) => {
    if (busy) return
    setBusy(true)
    const ok = await deleteSnapshot(snapshot.id)
    setBusy(false)
    if (!ok) {
      onStatusMsg(lt('版本历史不可用：浏览器 IndexedDB 被禁用。'))
      return
    }
    if (selectedId === snapshot.id) setSelectedId(null)
    onStatusMsg(lt('已删除版本：{label}', { label: snapshot.label }))
    await reload()
  }

  const handleRestore = (snapshot: VersionSnapshot) => {
    onRestore(snapshot)
    onClose()
  }

  const renderGroup = (title: string, items: string[], tone: 'added' | 'removed' | 'modified') =>
    items.length > 0 ? (
      <div className={`history-diff-group ${tone}`}>
        <span className="history-diff-title">{title}</span>
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    ) : null

  const hasChanges =
    diff !== null &&
    diff.devices.added.length +
      diff.devices.removed.length +
      diff.devices.modified.length +
      diff.wires.added.length +
      diff.wires.removed.length +
      diff.wires.modified.length +
      diff.sheets.added.length +
      diff.sheets.removed.length +
      diff.sheets.modified.length >
      0

  return (
    <div className="history-backdrop" role="presentation" onClick={onClose}>
      <aside
        ref={dialogRef}
        className="history-drawer"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={lt('版本历史')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="history-head">
          <div className="history-title">
            <History size={16} />
            <span>{lt('版本历史')}</span>
            <span className="history-count">{snapshots.length}</span>
          </div>
          <button type="button" className="icon-btn" aria-label={lt('关闭')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="history-toolbar">
          <input
            type="text"
            className="history-input"
            data-autofocus
            value={label}
            aria-label={lt('版本标签（可选）')}
            placeholder={lt('版本标签（可选），例如：短接修改前')}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleCreate()
              }
            }}
          />
          <button
            type="button"
            className="tb-btn primary history-save-btn"
            disabled={busy}
            onClick={() => void handleCreate()}
          >
            <Save size={14} />
            <span>{lt('保存当前版本')}</span>
          </button>
        </div>

        <div className="history-hint">
          {lt(
            '编辑停止约 20 秒后会自动生成快照（每个文档最多保留 30 个）。回退会以新的 Patch 应用并记入版本历史，可用撤销恢复。',
          )}
        </div>

        <div className="history-body">
          {loading && snapshots.length === 0 && (
            <div className="history-empty">{lt('正在加载版本…')}</div>
          )}
          {!loading && snapshots.length === 0 && (
            <div className="history-empty">
              {lt('暂无版本记录。点击「保存当前版本」创建第一个快照。')}
            </div>
          )}
          {snapshots.map((snapshot) => {
            const isSelected = snapshot.id === selectedId
            return (
              <div
                key={snapshot.id}
                className={`history-item${isSelected ? ' selected' : ''}`}
                data-snapshot-id={snapshot.id}
              >
                <div className="history-item-main">
                  <div className="history-item-title">
                    <span className="history-label">{snapshot.label}</span>
                    <span className={`history-reason ${snapshot.reason}`}>
                      {lt(REASON_KEYS[snapshot.reason] ?? '手动快照')}
                    </span>
                  </div>
                  <div className="history-item-meta">
                    <span>{formatTime(snapshot.createdAt, lang)}</span>
                    <span>
                      {lt('{devices} 设备 · {wires} 导线 · {sheets} 页', {
                        devices: snapshot.stats.devices,
                        wires: snapshot.stats.wires,
                        sheets: snapshot.stats.sheets,
                      })}
                    </span>
                  </div>
                </div>
                <div className="history-item-actions">
                  <button
                    type="button"
                    className="history-btn"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedId(isSelected ? null : snapshot.id)}
                  >
                    <GitCompareArrows size={13} />
                    <span>{isSelected ? lt('收起对比') : lt('对比当前')}</span>
                  </button>
                  <button
                    type="button"
                    className="history-btn primary"
                    onClick={() => handleRestore(snapshot)}
                  >
                    <RotateCcw size={13} />
                    <span>{lt('回退到此版本')}</span>
                  </button>
                  <button
                    type="button"
                    className="history-btn icon-only"
                    aria-label={lt('删除版本')}
                    title={lt('删除版本')}
                    disabled={busy}
                    onClick={() => void handleDelete(snapshot)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                {isSelected && diff && (
                  <div className="history-diff">
                    <div className="history-diff-summary">
                      {lt('相对当前版本的变化：{summary}', { summary: diff.summary })}
                    </div>
                    {!hasChanges && <div className="history-diff-same">{lt('与当前版本一致')}</div>}
                    {renderGroup(lt('新增设备'), diff.devices.added, 'added')}
                    {renderGroup(lt('修改设备'), diff.devices.modified, 'modified')}
                    {renderGroup(lt('删除设备'), diff.devices.removed, 'removed')}
                    {renderGroup(lt('新增导线'), diff.wires.added, 'added')}
                    {renderGroup(lt('修改导线'), diff.wires.modified, 'modified')}
                    {renderGroup(lt('删除导线'), diff.wires.removed, 'removed')}
                    {renderGroup(lt('新增图纸'), diff.sheets.added, 'added')}
                    {renderGroup(lt('修改图纸'), diff.sheets.modified, 'modified')}
                    {renderGroup(lt('删除图纸'), diff.sheets.removed, 'removed')}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </aside>
    </div>
  )
}

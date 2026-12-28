import { isDeviceTagLocked, resolveSubdiagramPortBindings } from '@elecanvs/ir'
import type { Device, ElecanvsDocument, Sheet } from '@elecanvs/ir'
import { ArrowRight, Box, Lock, LockOpen, PanelsTopLeft, RefreshCw, Trash2 } from 'lucide-react'
import type { EditorDocumentCommand } from '../../editorCommands.js'
import { getSubsheetViewParentDeviceId } from '../../subsheetView.js'

interface SubsheetViewPanelProps {
  doc: ElecanvsDocument
  sheets: Sheet[]
  device: Device
  activeSheetId: string
  locked: boolean
  onCommand: (command: EditorDocumentCommand) => void
  onDeleteSelected: () => void
  onEnterSubdiagram?: (sheetId: string) => void
  onEnsureSubsheetInterfaces?: (deviceId: string) => void
  onConvertSubsheetViewToComponent?: (deviceId: string) => void
  onJumpToSheet?: (
    targetSheetId: string,
    opts?: { focusCellId?: string; status?: string },
  ) => boolean
  onStatusMsg: (msg: string) => void
}

/**
 * Property panel for an embedded sub-sheet view. Keeps only the fields that make
 * sense for a read-only internal diagram: title, target sheet, drill-down and
 * interface maintenance, instead of port/BOM editors meant for real devices.
 */
export function SubsheetViewPanel({
  doc,
  sheets,
  device,
  activeSheetId,
  locked,
  onCommand,
  onDeleteSelected,
  onEnterSubdiagram,
  onEnsureSubsheetInterfaces,
  onConvertSubsheetViewToComponent,
  onJumpToSheet,
  onStatusMsg,
}: SubsheetViewPanelProps) {
  const parentId = getSubsheetViewParentDeviceId(device)
  const parent = parentId ? doc.devices.find((item) => item.id === parentId) : undefined
  const targetSheetId = device.childSheetId ?? ''
  const targetSheet = sheets.find((sheet) => sheet.id === targetSheetId)
  const hostSheetId = device.sheetId ?? activeSheetId
  const candidateSheets = sheets.filter((sheet) => sheet.id !== hostSheetId)
  const report = resolveSubdiagramPortBindings(doc)
  const bindings = report.bindings.filter(
    (binding) =>
      binding.childSheetId === targetSheetId && (!parentId || binding.parentDeviceId === parentId),
  )
  const unbound = report.unboundParentPorts.filter(
    (item) =>
      item.childSheetId === targetSheetId && (!parentId || item.parentDeviceId === parentId),
  )
  const isEn = false
  const tagLocked = isDeviceTagLocked(device)

  const patch = (changes: Partial<Pick<Device, 'tag' | 'name' | 'childSheetId'>>) => {
    onCommand({ type: 'patch-device', id: device.id, patch: changes })
  }

  return (
    <div data-testid="subsheet-view-panel">
      <div className="field">
        <label>内嵌内部图</label>
        <div className="hint-box">
          只读预览目标子图的内部接线与接口节点；父图与内部图可在同一页打印。双击画布上的内部图或点击「进入子图」可编辑子图，修改后自动刷新。
        </div>
      </div>
      <div className="field">
        <label>位号 (Tag)</label>
        <input
          data-testid="subsheet-view-tag"
          value={device.tag}
          disabled={tagLocked}
          onChange={(event) => patch({ tag: event.target.value })}
        />
        <button
          type="button"
          className="btn secondary full-width"
          data-testid="subsheet-view-tag-lock"
          aria-pressed={tagLocked}
          title="只锁定位号，不影响标题、参数和位置"
          onClick={() =>
            onCommand({
              type: 'patch-device-meta',
              id: device.id,
              meta: { tagLocked: !tagLocked },
            })
          }
        >
          {tagLocked ? <Lock size={13} /> : <LockOpen size={13} />}{' '}
          {tagLocked ? '位号已锁定 · 点击解锁' : '锁定位号'}
        </button>
      </div>
      <div className="field">
        <label>标题</label>
        <input
          data-testid="subsheet-view-name"
          value={device.name}
          onChange={(event) => patch({ name: event.target.value })}
        />
      </div>
      <div className="field">
        <label>目标子图</label>
        <select
          data-testid="subsheet-view-target"
          value={targetSheetId}
          onChange={(event) => patch({ childSheetId: event.target.value })}
        >
          <option value="">— 未关联 —</option>
          {targetSheetId && !targetSheet && (
            <option value={targetSheetId}>{targetSheetId}（不存在）</option>
          )}
          {candidateSheets.map((sheet) => (
            <option key={sheet.id} value={sheet.id}>
              {sheet.id} · {sheet.name}
            </option>
          ))}
        </select>
        {!targetSheet && (
          <div className="subdiagram-warning" data-testid="subsheet-view-missing">
            {targetSheetId ? '目标子图不存在，请重新选择或删除此内部图。' : '尚未关联子图。'}
          </div>
        )}
      </div>
      <div className="field">
        <label>接口节点</label>
        <div className="hint-box" data-testid="subsheet-view-summary">
          {parent
            ? `源模块：${parent.tag}${parent.name ? ` · ${parent.name}` : ''}`
            : '源模块已删除或未记录'}
          {targetSheet ? `；已绑定接口 ${bindings.length} 个` : ''}
        </div>
        {unbound.length > 0 && (
          <div className="subdiagram-warning" data-testid="subsheet-view-unbound">
            子图缺少以下接口节点：{unbound.map((item) => item.portId).join(' / ')}
          </div>
        )}
      </div>
      <div className="field">
        <div className="subsheet-view-actions">
          <button
            type="button"
            className="btn secondary full-width"
            data-testid="subsheet-view-enter"
            disabled={!targetSheet || !onEnterSubdiagram}
            onClick={() => targetSheetId && onEnterSubdiagram?.(targetSheetId)}
          >
            <ArrowRight size={13} /> 进入子图
          </button>
          {parent && onJumpToSheet && (
            <button
              type="button"
              className="btn secondary full-width"
              data-testid="subsheet-view-parent"
              onClick={() =>
                onJumpToSheet(parent.sheetId ?? activeSheetId, {
                  focusCellId: parent.id,
                  status: `已定位到源模块 ${parent.tag}`,
                })
              }
            >
              <PanelsTopLeft size={13} /> 定位源模块 {parent.tag}
            </button>
          )}
          {parent && onEnsureSubsheetInterfaces && (
            <button
              type="button"
              className="btn secondary full-width"
              data-testid="subsheet-view-ensure"
              onClick={() => onEnsureSubsheetInterfaces(parent.id)}
            >
              <RefreshCw size={13} /> 补齐接口节点
            </button>
          )}
          <button
            type="button"
            className="btn primary full-width"
            data-testid="subsheet-view-to-component"
            disabled={!targetSheet || locked || !onConvertSubsheetViewToComponent}
            title={locked ? '已锁定，解锁后才能转换为元件' : '生成可接线、可复制、可下钻的子图元件'}
            onClick={() => onConvertSubsheetViewToComponent?.(device.id)}
          >
            <Box size={13} /> 转为子图元件
          </button>
          <button
            type="button"
            className="btn secondary full-width"
            data-testid="subsheet-view-lock"
            onClick={() =>
              onCommand({
                type: 'patch-device-meta',
                id: device.id,
                meta: { locked: !locked },
              })
            }
          >
            {locked ? <Lock size={13} /> : <LockOpen size={13} />}{' '}
            {locked ? '已锁定 · 点击解锁' : '未锁定 · 点击锁定'}
          </button>
          <button
            type="button"
            className="btn danger full-width"
            data-testid="subsheet-view-delete"
            disabled={locked}
            title={locked ? '已锁定，解锁后才能删除' : undefined}
            onClick={() => {
              if (locked) {
                onStatusMsg(`${device.tag} 已锁定，请先解锁后再删除`)
                return
              }
              onDeleteSelected()
            }}
          >
            <Trash2 size={13} /> 删除内部图
          </button>
        </div>
      </div>
      {isEn ? null : null}
    </div>
  )
}

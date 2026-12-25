import { useEffect, useRef, useState } from 'react'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import {
  configureTerminalStrip,
  createTerminalStrip,
  getTerminalStripSpec,
  parseTerminalShortingText,
  removeTerminalShorting,
  resetTerminalStripUnitPitch,
  setTerminalShortings,
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripSvg,
  resolveTerminalStripFontSize,
  TERMINAL_STRIP_MAX_FONT_SIZE,
  TERMINAL_STRIP_MAX_UNIT_PITCH,
  TERMINAL_STRIP_MIN_FONT_SIZE,
  TERMINAL_STRIP_MIN_UNIT_PITCH,
  TERMINAL_STRIP_UNIT_PITCH,
} from '@elecanvs/terminal-plugin'
import type {
  BlockedTerminalPort,
  TerminalShortingGroupInput,
  SimpleTerminalKind,
  TerminalCheckIssue,
  TerminalOrientation,
  TerminalShortingError,
  TerminalShortingGroup,
  TerminalStripSpec,
  TerminalStripSummary,
  TerminalStripView,
} from '@elecanvs/terminal-plugin'
import { CheckCircle2, Download, Plus } from 'lucide-react'
import { downloadText } from '../../constants.js'
import type { HighlightedTerminalUnit } from '../../constants.js'
import { localize, useI18n } from '../../i18n.js'
import type { EditorDocumentCommand } from '../../editorCommands.js'

interface ShortingDraftRow {
  key: string
  unitsText: string
  label?: string
}

/**
 * 端子排短接 = 柜内侧用短接片（插片）把几个端子的内部侧连成等电位。
 * 编辑器只编辑这种「内部插片短接」；经 dsh 工具写入的柜外侧/跳线桥保持原样。
 */
function isManagedInternalShortingBar(g: TerminalShortingGroup): boolean {
  return g.side === 'internal' && g.kind === 'shorting_bar' && g.groupId.startsWith('sg:internal:')
}

function renderShortingPreview(
  text: string,
  index: number,
  lt: (zhText: string, vars?: Record<string, string | number>) => string,
): { ok: boolean; text: string } | null {
  if (!text.trim()) return null
  const parsed = parseTerminalShortingText(text)
  if (parsed.errors.length > 0) {
    return {
      ok: false,
      text: lt('第 {i} 组端子号无效，请输入如 3 4 5 或 3-5', { i: index + 1 }),
    }
  }
  if (parsed.groups.length === 0) return null
  if (parsed.groups.length > 1) {
    return {
      ok: false,
      text: lt('每行只能写一组端子；多组请点击「+ 新增一组」'),
    }
  }
  const units = parsed.groups[0].units.map((u) => String(u))
  if (units.length < 2) {
    return {
      ok: false,
      text: lt('第 {i} 组至少需要 2 个端子', { i: index + 1 }),
    }
  }
  return {
    ok: true,
    text: `→ ${units.join(', ')}`,
  }
}

function shortingDraftRows(groups: TerminalShortingGroup[]): ShortingDraftRow[] {
  return groups.filter(isManagedInternalShortingBar).map((g) => ({
    key: g.groupId,
    unitsText: g.units.join(' '),
    ...(g.label !== undefined ? { label: g.label } : {}),
  }))
}

function describeShortingErrors(errors: TerminalShortingError[]): string {
  return errors
    .map((e) => {
      switch (e.code) {
        case 'GROUP_TOO_SMALL':
          return localize('第 {i} 组至少需要 2 个端子', { i: e.groupIndex + 1 })
        case 'DUPLICATE_UNIT':
          return localize('端子 {unit} 在同一短接组中重复出现', { unit: e.unit ?? '' })
        case 'UNKNOWN_UNIT':
          return localize('端子 {unit} 不存在（可用端子号：{available}）', {
            unit: e.unit ?? '',
            available: (e.availableUnits ?? []).join(', '),
          })
        case 'UNIT_CONFLICT':
          return localize('端子 {unit} 已在同侧其他短接组中，同一端子不能重复成组', {
            unit: e.unit ?? '',
          })
        case 'BAD_KIND':
          return localize('短接类型无效（应为 shorting_bar 或 jumper）')
        case 'BAD_SIDE':
          return localize('短接侧无效（应为 internal 或 external）')
        default:
          return e.message
      }
    })
    .join(' | ')
}

interface TerminalPanelProps {
  doc: ElecanvsDocument
  terminalStrips: TerminalStripSummary[]
  activeStripTag: string
  activeStripView: TerminalStripView | null
  activeStripDevice: Device | undefined
  terminalIssues: TerminalCheckIssue[]
  highlightedTerminalUnit: HighlightedTerminalUnit | null
  onCommand: (command: EditorDocumentCommand) => void
  onSelectStripTag: (tag: string) => void
  onHighlightUnit: (unit: HighlightedTerminalUnit | null) => void
  onSelectNode: (nodeId: string) => void
  onFocusIssue: (deviceIds: string[], wireIds: string[]) => void
  onEnsureNodeVisible: (deviceId: string) => void
  onEnsureNodeInArea: (deviceId: string) => void
  onStatusMsg: (msg: string) => void
}

export function TerminalPanel({
  doc,
  terminalStrips,
  activeStripTag,
  activeStripView,
  activeStripDevice,
  terminalIssues,
  highlightedTerminalUnit,
  onCommand,
  onSelectStripTag,
  onHighlightUnit,
  onSelectNode,
  onFocusIssue,
  onEnsureNodeVisible,
  onEnsureNodeInArea,
  onStatusMsg,
}: TerminalPanelProps) {
  const { lt } = useI18n()
  const terminalSvgBoxRef = useRef<HTMLDivElement | null>(null)
  const [specDraft, setSpecDraft] = useState<TerminalStripSpec | null>(() =>
    activeStripDevice ? getTerminalStripSpec(activeStripDevice) : null,
  )
  const [specError, setSpecError] = useState<{
    message: string
    blockedPorts?: BlockedTerminalPort[]
  } | null>(null)
  const [specOkMsg, setSpecOkMsg] = useState('')
  const [shortingRows, setShortingRows] = useState<ShortingDraftRow[]>([])
  const [shortingError, setShortingError] = useState('')
  const [shortingOkMsg, setShortingOkMsg] = useState('')
  const shortingKeySeq = useRef(0)
  const shortingGroups = activeStripView?.shortingGroups ?? []
  const shortingSignature = shortingGroups
    .map((g) => `${g.groupId}:${g.kind}:${g.side}:${g.units.join(',')}`)
    .join('|')
  const [prevShortingSignature, setPrevShortingSignature] = useState<string | null>(null)
  if (prevShortingSignature !== shortingSignature) {
    setPrevShortingSignature(shortingSignature)
    setShortingRows(shortingDraftRows(shortingGroups))
    setShortingError('')
  }
  const [prevShortingStripId, setPrevShortingStripId] = useState<string | undefined>(
    activeStripView?.deviceId,
  )
  if (prevShortingStripId !== activeStripView?.deviceId) {
    setPrevShortingStripId(activeStripView?.deviceId)
    setShortingOkMsg('')
    setShortingError('')
  }

  // Sync spec draft when active strip device changes
  const [prevStripDevice, setPrevStripDevice] = useState<Device | undefined>(activeStripDevice)
  const [prevStripDeviceId, setPrevStripDeviceId] = useState<string | undefined>(
    activeStripDevice?.id,
  )
  if (prevStripDeviceId !== activeStripDevice?.id) {
    setPrevStripDeviceId(activeStripDevice?.id)
    setSpecOkMsg('')
  }
  if (prevStripDevice !== activeStripDevice) {
    setPrevStripDevice(activeStripDevice)
    setSpecDraft(activeStripDevice ? getTerminalStripSpec(activeStripDevice) : null)
    setSpecError(null)
  }

  // Auto font size shown as the placeholder while the field is left blank.
  const autoFontSize = resolveTerminalStripFontSize({
    unitPitch: specDraft?.unitPitch ?? TERMINAL_STRIP_UNIT_PITCH,
  })

  // Auto-scroll highlighted terminal row into view in the right panel
  useEffect(() => {
    if (!highlightedTerminalUnit) return
    const el = terminalSvgBoxRef.current?.querySelector('.term-unit-row[data-highlighted="true"]')
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedTerminalUnit, activeStripView])

  const updateShortingRow = (key: string, unitsText: string) => {
    setShortingRows((rows) => rows.map((r) => (r.key === key ? { ...r, unitsText } : r)))
    setShortingError('')
    setShortingOkMsg('')
  }

  const addShortingRow = () => {
    shortingKeySeq.current += 1
    const key = `new-${shortingKeySeq.current}`
    setShortingRows((rows) => [...rows, { key, unitsText: '' }])
    setShortingError('')
    setShortingOkMsg('')
  }

  const removeShortingRow = (key: string) => {
    setShortingRows((rows) => rows.filter((r) => r.key !== key))
    setShortingError('')
    setShortingOkMsg('')
  }

  const applyShorting = () => {
    if (!activeStripView) return
    const inputs: TerminalShortingGroupInput[] = []
    const parseErrors: string[] = []
    shortingRows.forEach((row, i) => {
      const parsed = parseTerminalShortingText(row.unitsText)
      if (parsed.errors.length > 0) {
        parseErrors.push(localize('第 {i} 组端子号无效，请输入如 3 4 5 或 3-5', { i: i + 1 }))
        return
      }
      if (parsed.groups.length === 0) {
        parseErrors.push(localize('第 {i} 组至少需要 2 个端子', { i: i + 1 }))
        return
      }
      if (parsed.groups.length > 1) {
        parseErrors.push(localize('每行只能写一组端子；多组请点击「+ 新增一组」'))
        return
      }
      inputs.push({
        units: parsed.groups[0].units.map((u) => String(u)),
        side: 'internal',
        kind: 'shorting_bar',
        ...(row.label !== undefined ? { label: row.label } : {}),
      })
    })
    if (parseErrors.length > 0) {
      const msg = parseErrors.join(' | ')
      setShortingError(msg)
      setShortingOkMsg('')
      onStatusMsg(msg)
      return
    }
    // The engine replaces only plugin-managed internal bars and preserves legacy,
    // external, jumper and custom-group bridges untouched.
    const res = setTerminalShortings(doc, activeStripView.tag, inputs)
    if (!res.ok) {
      const msg = describeShortingErrors(res.errors)
      setShortingError(msg)
      setShortingOkMsg('')
      onStatusMsg(msg)
      return
    }
    onCommand({ type: 'terminal-set-shortings', tag: activeStripView.tag, groups: inputs })
    setShortingRows(shortingDraftRows(res.groups))
    setShortingError('')
    const okMsg = localize('已应用 {tag} 的短接设定：{n} 组短接', {
      tag: activeStripView.tag,
      n: res.groups.length,
    })
    setShortingOkMsg(okMsg)
    onStatusMsg(okMsg)
  }

  const cancelShortingGroup = (g: TerminalShortingGroup) => {
    if (!activeStripView) return
    if (!isManagedInternalShortingBar(g)) {
      onStatusMsg(localize('该短接组由外部工具写入，编辑器只读；请用对应工具修改'))
      return
    }
    const res = removeTerminalShorting(doc, activeStripView.tag, {
      groupId: g.groupId,
      units: g.units,
      side: g.side,
    })
    if (!res.ok) {
      setShortingError(res.message)
      setShortingOkMsg('')
      onStatusMsg(res.message)
      return
    }
    onCommand({
      type: 'terminal-remove-shorting',
      tag: activeStripView.tag,
      ref: { groupId: g.groupId, units: g.units, side: g.side },
    })
    setShortingError('')
    const label = g.units.join('-')
    const okMsg = localize('已取消短接组 {label}（移除 {n} 个短接桥）', {
      label,
      n: res.removedBridgeCount,
    })
    setShortingOkMsg(okMsg)
    onStatusMsg(okMsg)
  }

  const clearAllShortings = () => {
    if (!activeStripView) return
    onCommand({ type: 'terminal-clear-shortings', tag: activeStripView.tag })
    setShortingRows([])
    setShortingError('')
    const okMsg = localize('已取消 {tag} 的全部短接', { tag: activeStripView.tag })
    setShortingOkMsg(okMsg)
    onStatusMsg(okMsg)
  }

  return (
    <div>
      <div className="btn-row terminal-actions">
        <button
          className={`btn ${terminalStrips.length === 0 ? 'primary' : 'secondary'}`}
          onClick={() => {
            const nextIdx = terminalStrips.length + 1
            const tag = `XT${nextIdx}`
            const res = createTerminalStrip(doc, {
              tag,
              unitCount: 4,
              kind: doc.domain === 'power-secondary' ? 'test' : 'feed_through',
              x: 860 + (nextIdx - 1) * 40,
              y: 160 + (nextIdx - 1) * 30,
            })
            onCommand({ type: 'add-device', device: res.stripDevice })
            onSelectStripTag(tag)
            onSelectNode(res.stripDevice.id)
            onStatusMsg(localize('已新建 DIN 导轨端子排 {tag}（4 位）', { tag }))
          }}
        >
          <Plus size={12} /> {lt('新建端子排')}
        </button>
        {activeStripView && (
          <>
            <button
              className="btn secondary"
              onClick={() => {
                onCommand({
                  type: 'terminal-append',
                  tag: activeStripView.tag,
                  count: 1,
                  kind: activeStripView.units[0]?.kind ?? 'feed_through',
                })
                onStatusMsg(localize('已向 {tag} 追加 1 位端子', { tag: activeStripView.tag }))
              }}
            >
              {lt('+1 端子位')}
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                onCommand({ type: 'terminal-renumber', tag: activeStripView.tag })
                onStatusMsg(localize('已自动重排 {tag} 端子号', { tag: activeStripView.tag }))
              }}
            >
              {lt('重排号')}
            </button>
          </>
        )}
      </div>

      {terminalStrips.length === 0 ? (
        <div className="hint-box">
          {lt('当前图纸暂无端子排。点击上方「新建端子排」，或从左侧符号库拖入「端子排 (X/1D)」。')}
        </div>
      ) : (
        <>
          <div className="field">
            <label>{lt('当前端子排')}</label>
            <select
              value={activeStripTag}
              onChange={(e) => {
                onSelectStripTag(e.target.value)
                onHighlightUnit(null)
                const st = terminalStrips.find((s) => s.tag === e.target.value)
                if (st) onFocusIssue([st.deviceId], [])
              }}
            >
              {!activeStripTag && <option value="">{lt('请选择端子排…')}</option>}
              {terminalStrips.map((s) => (
                <option key={s.deviceId} value={s.tag}>
                  {lt('{tag} — {name}（{used}/{total} 在用）', {
                    tag: s.tag,
                    name: s.name,
                    used: s.usedUnits,
                    total: s.totalUnits,
                  })}
                </option>
              ))}
            </select>
          </div>

          {!activeStripView && (
            <div className="hint-box" data-testid="terminal-select-hint">
              {lt('在画布上点击一个端子排，这里只显示该端子排的短接与参数设定。')}
            </div>
          )}

          {activeStripView && (
            <>
              {specDraft && (
                <details className="term-config-box" open>
                  <summary>{lt('端子排参数配置')}</summary>
                  <div className="term-config-grid">
                    <div className="field">
                      <label>{lt('数量')}</label>
                      <input
                        type="number"
                        min={1}
                        max={128}
                        value={specDraft.unitCount}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            unitCount: Math.max(
                              1,
                              Math.min(128, Math.floor(Number(e.target.value) || 1)),
                            ),
                          })
                        }}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="terminal-unit-pitch">{lt('节距')}</label>
                      <input
                        id="terminal-unit-pitch"
                        type="number"
                        min={TERMINAL_STRIP_MIN_UNIT_PITCH}
                        max={TERMINAL_STRIP_MAX_UNIT_PITCH}
                        step={1}
                        value={specDraft.unitPitch}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            unitPitch: Math.max(
                              TERMINAL_STRIP_MIN_UNIT_PITCH,
                              Math.min(
                                TERMINAL_STRIP_MAX_UNIT_PITCH,
                                Math.floor(Number(e.target.value) || TERMINAL_STRIP_UNIT_PITCH),
                              ),
                            ),
                          })
                        }}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="terminal-font-size">{lt('字体大小')}</label>
                      <input
                        id="terminal-font-size"
                        data-testid="terminal-font-size"
                        type="number"
                        min={TERMINAL_STRIP_MIN_FONT_SIZE}
                        max={TERMINAL_STRIP_MAX_FONT_SIZE}
                        step={0.5}
                        placeholder={lt('自动 ({n}px)', { n: autoFontSize })}
                        value={specDraft.fontSize ?? ''}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          const raw = e.target.value.trim()
                          if (!raw) {
                            // Explicit `undefined` so applying clears `meta.term_fontSize`
                            // and the labels fall back to pitch-based auto scaling.
                            setSpecDraft({ ...specDraft, fontSize: undefined })
                            return
                          }
                          const parsed = Number(raw)
                          if (!Number.isFinite(parsed)) return
                          setSpecDraft({
                            ...specDraft,
                            fontSize: Math.max(
                              TERMINAL_STRIP_MIN_FONT_SIZE,
                              Math.min(TERMINAL_STRIP_MAX_FONT_SIZE, parsed),
                            ),
                          })
                        }}
                      />
                    </div>
                    <div className="field">
                      <label>{lt('进线孔')}</label>
                      <select
                        value={specDraft.inCount}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            inCount: Number(e.target.value) as 1 | 2 | 3 | 4,
                          })
                        }}
                      >
                        <option value={1}>1</option>
                        <option value={2}>2</option>
                        <option value={3}>3</option>
                        <option value={4}>4</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>{lt('出线孔')}</label>
                      <select
                        value={specDraft.outCount}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            outCount: Number(e.target.value) as 1 | 2 | 3 | 4,
                          })
                        }}
                      >
                        <option value={1}>1</option>
                        <option value={2}>2</option>
                        <option value={3}>3</option>
                        <option value={4}>4</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>{lt('方向')}</label>
                      <select
                        value={specDraft.orientation}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            orientation: e.target.value as TerminalOrientation,
                          })
                        }}
                      >
                        <option value="vertical">{lt('竖排')}</option>
                        <option value="horizontal">{lt('横排')}</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>{lt('类型')}</label>
                      <select
                        value={specDraft.kind}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            kind: e.target.value as SimpleTerminalKind,
                          })
                        }}
                      >
                        <option value="feed_through">{lt('直通')}</option>
                        <option value="test">{lt('试验')}</option>
                        <option value="ground">{lt('接地')}</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>{lt('编号前缀')}</label>
                      <input
                        type="text"
                        placeholder={lt('如 U')}
                        value={specDraft.numbering.prefix}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            numbering: { ...specDraft.numbering, prefix: e.target.value },
                          })
                        }}
                      />
                    </div>
                    <div className="field">
                      <label>{lt('起始号')}</label>
                      <input
                        type="number"
                        min={0}
                        value={specDraft.numbering.start}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            numbering: {
                              ...specDraft.numbering,
                              start: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                            },
                          })
                        }}
                      />
                    </div>
                    <div className="field">
                      <label>{lt('步长')}</label>
                      <input
                        type="number"
                        min={1}
                        value={specDraft.numbering.step}
                        onChange={(e) => {
                          setSpecOkMsg('')
                          setSpecDraft({
                            ...specDraft,
                            numbering: {
                              ...specDraft.numbering,
                              step: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                            },
                          })
                        }}
                      />
                    </div>
                  </div>
                  <div className="btn-row">
                    <button
                      className="btn secondary"
                      onClick={() => {
                        const targetDeviceId = activeStripView.deviceId
                        const res = configureTerminalStrip(doc, activeStripView.tag, {
                          ...specDraft,
                          fontSize: specDraft.fontSize,
                        })
                        if (res.ok) {
                          onCommand({
                            type: 'terminal-configure',
                            tag: activeStripView.tag,
                            patch: { ...specDraft, fontSize: specDraft.fontSize },
                          })
                          setSpecError(null)
                          setSpecOkMsg(res.message)
                          onStatusMsg(res.message)
                          setTimeout(() => onEnsureNodeInArea(targetDeviceId), 60)
                        } else {
                          setSpecOkMsg('')
                          setSpecError({ message: res.message, blockedPorts: res.blockedPorts })
                          onStatusMsg(res.message)
                        }
                      }}
                    >
                      {lt('应用参数')}
                    </button>
                    <button
                      className="btn secondary"
                      onClick={() => {
                        const targetDeviceId = activeStripView.deviceId
                        const res = resetTerminalStripUnitPitch(doc, activeStripView.tag)
                        if (res.ok && res.stripDevice) {
                          onCommand({ type: 'terminal-reset-pitch', tag: activeStripView.tag })
                          setSpecDraft(getTerminalStripSpec(res.stripDevice))
                          setSpecError(null)
                          setSpecOkMsg(res.message)
                          onStatusMsg(res.message)
                          setTimeout(() => onEnsureNodeInArea(targetDeviceId), 60)
                        } else {
                          setSpecOkMsg('')
                          setSpecError({ message: res.message, blockedPorts: res.blockedPorts })
                          onStatusMsg(res.message)
                        }
                      }}
                    >
                      {lt('恢复标准节距 ({pitch})', { pitch: TERMINAL_STRIP_UNIT_PITCH })}
                    </button>
                  </div>
                  {specError && (
                    <div className="term-config-error">
                      <div className="term-config-error-title">{specError.message}</div>
                      {specError.blockedPorts && specError.blockedPorts.length > 0 && (
                        <ul>
                          {specError.blockedPorts.map((bp) => (
                            <li key={bp.portId}>
                              <code>{bp.portId}</code>: {bp.wireLabels.join(', ')}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {specOkMsg && <div className="term-config-ok">{specOkMsg}</div>}
                </details>
              )}

              <details className="term-shorting-box" open>
                <summary>{lt('短接设定')}</summary>
                <div className="term-shorting-hint">
                  {lt(
                    '内部插片短接：同一行的端子内部侧用短接片连在一起，如 1 2 表示内部 1 与 2 短接。',
                  )}
                </div>
                <div className="term-shorting-rows">
                  {shortingRows.length === 0 ? (
                    <div className="term-shorting-empty">
                      {lt('暂无短接组。点击「+ 新增一组」添加，如 1 2。')}
                    </div>
                  ) : (
                    shortingRows.map((row, idx) => {
                      const preview = renderShortingPreview(row.unitsText, idx, lt)
                      return (
                        <div key={row.key}>
                          <div
                            className="term-shorting-row"
                            data-side="internal"
                            data-kind="shorting_bar"
                          >
                            <input
                              className="term-shorting-input"
                              type="text"
                              aria-label={lt('第 {i} 组端子号', { i: idx + 1 })}
                              placeholder={lt('端子号，如 1 2 或 3-5')}
                              value={row.unitsText}
                              onChange={(e) => updateShortingRow(row.key, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  applyShorting()
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="term-shorting-row-remove"
                              title={lt('移除第 {i} 组', { i: idx + 1 })}
                              aria-label={lt('移除第 {i} 组', { i: idx + 1 })}
                              onClick={() => removeShortingRow(row.key)}
                            >
                              ×
                            </button>
                          </div>
                          {preview && (
                            <div
                              className="term-shorting-preview"
                              data-valid={preview.ok ? 'true' : 'false'}
                            >
                              {preview.text}
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn secondary term-shorting-add"
                    onClick={addShortingRow}
                  >
                    {lt('+ 新增一组')}
                  </button>
                  <button
                    type="button"
                    className="btn primary term-shorting-apply"
                    onClick={applyShorting}
                  >
                    {lt('应用短接设定')}
                  </button>
                  <button
                    type="button"
                    className="btn ghost term-shorting-clear"
                    disabled={shortingGroups.length === 0}
                    onClick={clearAllShortings}
                  >
                    {lt('取消全部短接')}
                  </button>
                </div>
                {shortingError && (
                  <div className="term-shorting-error">
                    <div className="term-config-error-title">{shortingError}</div>
                  </div>
                )}
                {shortingOkMsg && <div className="term-shorting-ok">{shortingOkMsg}</div>}
                <div className="term-shorting-current">
                  <div className="term-shorting-current-title">{lt('当前短接组')}</div>
                  {shortingGroups.length === 0 ? (
                    <div className="term-shorting-empty">
                      {lt('暂无短接组。点击「+ 新增一组」添加，如 1 2。')}
                    </div>
                  ) : (
                    <ul className="term-shorting-chips">
                      {shortingGroups.map((g) => {
                        const label = g.units.join('-')
                        return (
                          <li
                            key={g.groupId}
                            className="term-shorting-chip"
                            data-group-id={g.groupId}
                            data-side={g.side}
                          >
                            <span className="term-shorting-chip-label">{label}</span>
                            <span className="term-shorting-chip-meta">
                              {isManagedInternalShortingBar(g)
                                ? lt('内部插片短接')
                                : `${g.side === 'external' ? lt('柜外侧') : lt('柜内侧')} · ${g.kind === 'jumper' ? lt('跳线') : lt('短接片')}`}
                            </span>
                            {isManagedInternalShortingBar(g) && (
                              <button
                                type="button"
                                className="term-shorting-chip-remove"
                                title={lt('取消 {label}', { label })}
                                aria-label={lt('取消 {label}', { label })}
                                onClick={() => cancelShortingGroup(g)}
                              >
                                ×
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </details>

              <div
                ref={terminalSvgBoxRef}
                className="terminal-svg-box"
                onClick={(e) => {
                  const row = (e.target as Element | null)?.closest('.term-unit-row')
                  if (!row) return
                  const stripDeviceId = row.getAttribute('data-strip-device-id')
                  const unitNumber = row.getAttribute('data-unit-number')
                  const portIds = (row.getAttribute('data-port-ids') ?? '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                  if (!stripDeviceId || !unitNumber) return
                  if (
                    highlightedTerminalUnit?.stripDeviceId === stripDeviceId &&
                    highlightedTerminalUnit.unitNumber === unitNumber
                  ) {
                    onHighlightUnit(null)
                    onStatusMsg(
                      localize('已取消高亮端子 {tag}:{n}', {
                        tag: activeStripView.tag,
                        n: unitNumber,
                      }),
                    )
                    return
                  }
                  onHighlightUnit({ stripDeviceId, unitNumber, portIds })
                  onSelectNode(stripDeviceId)
                  onStatusMsg(
                    localize('已联动高亮端子 {tag}:{n}（孔位：{ports}）', {
                      tag: activeStripView.tag,
                      n: unitNumber,
                      ports: portIds.join(', '),
                    }),
                  )
                  onEnsureNodeVisible(stripDeviceId)
                }}
                dangerouslySetInnerHTML={{
                  __html: renderTerminalStripSvg(activeStripView, {
                    highlightedUnitNumber:
                      highlightedTerminalUnit?.stripDeviceId === activeStripView.deviceId
                        ? highlightedTerminalUnit.unitNumber
                        : undefined,
                  }),
                }}
              />
              <div className="btn-row terminal-export-actions">
                <button
                  className="btn ghost"
                  onClick={() =>
                    downloadText(
                      `${doc.id}-${activeStripView.tag}.svg`,
                      renderTerminalStripSvg(activeStripView),
                      'image/svg+xml;charset=utf-8',
                    )
                  }
                >
                  <Download size={12} /> {lt('SVG 图')}
                </button>
                <button
                  className="btn ghost"
                  onClick={() =>
                    downloadText(
                      `${doc.id}-${activeStripView.tag}.html`,
                      renderTerminalStripHtml(activeStripView),
                      'text/html;charset=utf-8',
                    )
                  }
                >
                  <Download size={12} /> {lt('打印卡 HTML')}
                </button>
                <button
                  className="btn ghost"
                  onClick={() =>
                    downloadText(
                      `${doc.id}-${activeStripView.tag}.csv`,
                      renderTerminalStripCsv(activeStripView),
                    )
                  }
                >
                  <Download size={12} /> {lt('CSV 表')}
                </button>
              </div>

              <div className="field">
                <label>{lt('端子排专项校核（{n}）', { n: terminalIssues.length })}</label>
                {terminalIssues.length === 0 ? (
                  <div className="hint-box">
                    <CheckCircle2 size={13} className="terminal-check-icon" />
                    {lt(
                      '端子排 {tag} 校核通过（无单侧悬空 / 过压接 / 混接网络 / CT 端子类型异常）。',
                      { tag: activeStripView.tag },
                    )}
                  </div>
                ) : (
                  terminalIssues.map((ti) => (
                    <div
                      key={ti.id}
                      className={`erc-item ${ti.severity}`}
                      onClick={() => onFocusIssue([ti.stripDeviceId], [])}
                    >
                      <div className="erc-code">{ti.code}</div>
                      <div className="erc-msg">{ti.message}</div>
                      <div className="erc-sug">{lt('建议：{s}', { s: ti.suggestion })}</div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

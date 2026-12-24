import { useEffect, useRef, useState } from 'react'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  configureTerminalStrip,
  createTerminalStrip,
  getTerminalStripSpec,
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripSvg,
} from '@elecanvs/terminal-plugin'
import type {
  BlockedTerminalPort,
  SimpleTerminalKind,
  TerminalCheckIssue,
  TerminalOrientation,
  TerminalStripSpec,
  TerminalStripSummary,
  TerminalStripView,
} from '@elecanvs/terminal-plugin'
import { CheckCircle2, Download, Plus } from 'lucide-react'
import { downloadText } from '../../constants.js'
import type { HighlightedTerminalUnit } from '../../constants.js'

interface TerminalPanelProps {
  doc: ElecanvsDocument
  terminalStrips: TerminalStripSummary[]
  activeStripTag: string
  activeStripView: TerminalStripView | null
  activeStripDevice: Device | undefined
  terminalIssues: TerminalCheckIssue[]
  highlightedTerminalUnit: HighlightedTerminalUnit | null
  onCommitDoc: (next: ElecanvsDocument) => void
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
  onCommitDoc,
  onSelectStripTag,
  onHighlightUnit,
  onSelectNode,
  onFocusIssue,
  onEnsureNodeVisible,
  onEnsureNodeInArea,
  onStatusMsg,
}: TerminalPanelProps) {
  const terminalSvgBoxRef = useRef<HTMLDivElement | null>(null)
  const [specDraft, setSpecDraft] = useState<TerminalStripSpec | null>(() =>
    activeStripDevice ? getTerminalStripSpec(activeStripDevice) : null,
  )
  const [specError, setSpecError] = useState<{
    message: string
    blockedPorts?: BlockedTerminalPort[]
  } | null>(null)
  const [specOkMsg, setSpecOkMsg] = useState('')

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

  // Auto-scroll highlighted terminal row into view in the right panel
  useEffect(() => {
    if (!highlightedTerminalUnit) return
    const el = terminalSvgBoxRef.current?.querySelector('.term-unit-row[data-highlighted="true"]')
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedTerminalUnit, activeStripView])

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 8 }}>
        <button
          className="btn primary"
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
            onCommitDoc(res.document)
            onSelectStripTag(tag)
            onStatusMsg(`已新建 DIN 导轨端子排 ${tag}（4 位）`)
          }}
        >
          <Plus size={12} /> 新建端子排
        </button>
        {activeStripView && (
          <>
            <button
              className="btn"
              onClick={() => {
                onCommitDoc(
                  appendTerminals(
                    doc,
                    activeStripView.tag,
                    1,
                    activeStripView.units[0]?.kind ?? 'feed_through',
                  ),
                )
                onStatusMsg(`已向 ${activeStripView.tag} 追加 1 位端子`)
              }}
            >
              +1 端子位
            </button>
            <button
              className="btn"
              onClick={() => {
                const u1 = activeStripView.units[0]?.internalPortIds[0]
                const u2 = activeStripView.units[1]?.internalPortIds[0]
                if (!u1 || !u2) return
                onCommitDoc(
                  addTerminalBridge(doc, activeStripView.tag, u1, u2, 'shorting_bar', '短接'),
                )
                onStatusMsg(`已在 ${activeStripView.tag} 添加短接片 ${u1}↔${u2}`)
              }}
            >
              短接 1↔2
            </button>
            <button
              className="btn"
              onClick={() => {
                onCommitDoc(autoRenumberTerminals(doc, activeStripView.tag))
                onStatusMsg(`已自动重排 ${activeStripView.tag} 端子号`)
              }}
            >
              重排号
            </button>
          </>
        )}
      </div>

      {terminalStrips.length === 0 ? (
        <div className="hint-box">
          当前图纸暂无端子排。点击上方「新建端子排」，或从左侧符号库拖入「端子排 (X/1D)」。
        </div>
      ) : (
        <>
          <div className="field">
            <label>当前端子排</label>
            <select
              value={activeStripTag}
              onChange={(e) => {
                onSelectStripTag(e.target.value)
                onHighlightUnit(null)
                const st = terminalStrips.find((s) => s.tag === e.target.value)
                if (st) onFocusIssue([st.deviceId], [])
              }}
            >
              {terminalStrips.map((s) => (
                <option key={s.deviceId} value={s.tag}>
                  {s.tag} — {s.name}（{s.usedUnits}/{s.totalUnits} 在用）
                </option>
              ))}
            </select>
          </div>

          {activeStripView && (
            <>
              {specDraft && (
                <details className="term-config-box" open>
                  <summary>端子排参数配置</summary>
                  <div className="term-config-grid">
                    <div className="field">
                      <label>数量</label>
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
                      <label>进线孔</label>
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
                      <label>出线孔</label>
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
                      <label>方向</label>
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
                        <option value="vertical">竖排</option>
                        <option value="horizontal">横排</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>类型</label>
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
                        <option value="feed_through">直通</option>
                        <option value="test">试验</option>
                        <option value="ground">接地</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>编号前缀</label>
                      <input
                        type="text"
                        placeholder="如 U"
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
                      <label>起始号</label>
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
                      <label>步长</label>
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
                      className="btn primary"
                      onClick={() => {
                        const targetDeviceId = activeStripView.deviceId
                        const res = configureTerminalStrip(doc, activeStripView.tag, specDraft)
                        if (res.ok) {
                          onCommitDoc(res.document)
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
                      应用参数
                    </button>
                  </div>
                  {specError && (
                    <div className="term-config-error">
                      <div className="term-config-error-title">{specError.message}</div>
                      {specError.blockedPorts && specError.blockedPorts.length > 0 && (
                        <ul>
                          {specError.blockedPorts.map((bp) => (
                            <li key={bp.portId}>
                              <code>{bp.portId}</code>：{bp.wireLabels.join('、')}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {specOkMsg && <div className="term-config-ok">{specOkMsg}</div>}
                </details>
              )}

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
                    onStatusMsg(`已取消高亮端子 ${activeStripView.tag}:${unitNumber}`)
                    return
                  }
                  onHighlightUnit({ stripDeviceId, unitNumber, portIds })
                  onSelectNode(stripDeviceId)
                  onStatusMsg(
                    `已联动高亮端子 ${activeStripView.tag}:${unitNumber}（孔位：${portIds.join('、')}）`,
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
              <div className="btn-row" style={{ marginBottom: 10 }}>
                <button
                  className="btn"
                  onClick={() =>
                    downloadText(
                      `${doc.id}-${activeStripView.tag}.svg`,
                      renderTerminalStripSvg(activeStripView),
                      'image/svg+xml;charset=utf-8',
                    )
                  }
                >
                  <Download size={12} /> SVG 图
                </button>
                <button
                  className="btn"
                  onClick={() =>
                    downloadText(
                      `${doc.id}-${activeStripView.tag}.html`,
                      renderTerminalStripHtml(activeStripView),
                      'text/html;charset=utf-8',
                    )
                  }
                >
                  <Download size={12} /> 打印卡 HTML
                </button>
                <button
                  className="btn"
                  onClick={() =>
                    downloadText(
                      `${doc.id}-${activeStripView.tag}.csv`,
                      renderTerminalStripCsv(activeStripView),
                    )
                  }
                >
                  <Download size={12} /> CSV 表
                </button>
              </div>

              <div className="field">
                <label>端子排专项校核（{terminalIssues.length}）</label>
                {terminalIssues.length === 0 ? (
                  <div className="hint-box">
                    <CheckCircle2
                      size={13}
                      color="#16a34a"
                      style={{ verticalAlign: -2, marginRight: 4 }}
                    />
                    端子排 {activeStripView.tag} 校核通过（无单侧悬空 / 过压接 / 混接网络 / CT
                    端子类型异常）。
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
                      <div className="erc-sug">建议：{ti.suggestion}</div>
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

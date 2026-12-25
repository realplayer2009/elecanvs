import { useState } from 'react'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { Plus } from 'lucide-react'
import { localize, useI18n } from '../../i18n.js'
import {
  RELAY_STRIP_DEFAULT_UNITS,
  RELAY_STRIP_MAX_NUMBER,
  RELAY_STRIP_MAX_UNITS,
  RELAY_STRIP_MIN_NUMBER,
  RELAY_STRIP_MIN_UNITS,
  computeRelayStripLayout,
  configureRelayStrip,
  createRelayStrip,
  findRelayStripSpawnPosition,
  getRelayStripSpec,
  getRelayStripWiredPortIds,
  suggestRelayStripTag,
  type RelayStripOrientation,
} from '../../relayStrip.js'

interface RelayDraft {
  unitCount: string
  startNumber: string
  prefix: string
  orientation: RelayStripOrientation
}

interface RelayStripPanelProps {
  doc: ElecanvsDocument
  relayStrips: Device[]
  activeRelayDevice: Device | undefined
  onCommitDoc: (next: ElecanvsDocument) => void
  onSelectRelayTag: (tag: string) => void
  onSelectNode: (nodeId: string) => void
  onStatusMsg: (msg: string) => void
}

export function RelayStripPanel(props: RelayStripPanelProps) {
  const {
    doc,
    relayStrips,
    activeRelayDevice,
    onCommitDoc,
    onSelectRelayTag,
    onSelectNode,
    onStatusMsg,
  } = props
  const { lt } = useI18n()
  const [draftOverride, setDraftOverride] = useState<{ key: string; value: RelayDraft } | null>(
    null,
  )
  const [errorMsg, setErrorMsg] = useState('')
  const [okMsg, setOkMsg] = useState('')

  const activeSpec = activeRelayDevice ? getRelayStripSpec(activeRelayDevice) : undefined
  const draftKey =
    activeRelayDevice && activeSpec
      ? `${activeRelayDevice.id}:${activeSpec.unitCount}:${activeSpec.startNumber}:${activeSpec.prefix}:${activeSpec.orientation}`
      : ''
  const draft: RelayDraft | null =
    activeSpec && draftOverride && draftOverride.key === draftKey
      ? draftOverride.value
      : activeSpec
        ? {
            unitCount: String(activeSpec.unitCount),
            startNumber: String(activeSpec.startNumber),
            prefix: activeSpec.prefix,
            orientation: activeSpec.orientation,
          }
        : null
  const updateDraft = (next: RelayDraft) => {
    setOkMsg('')
    setErrorMsg('')
    if (draftKey) setDraftOverride({ key: draftKey, value: next })
  }
  const units = activeSpec ? computeRelayStripLayout(activeSpec).units : []
  const wiredPortIds = activeRelayDevice
    ? getRelayStripWiredPortIds(doc, activeRelayDevice.id)
    : new Set<string>()

  function handleCreate() {
    const tag = suggestRelayStripTag(doc)
    try {
      const spawn = findRelayStripSpawnPosition(doc, {
        unitCount: RELAY_STRIP_DEFAULT_UNITS,
        orientation: 'horizontal',
      })
      const res = createRelayStrip(doc, {
        tag,
        unitCount: RELAY_STRIP_DEFAULT_UNITS,
        x: spawn.x,
        y: spawn.y,
      })
      onCommitDoc(res.document)
      onSelectNode(res.relayDevice.id)
      onSelectRelayTag(res.relayDevice.tag)
      setErrorMsg('')
      setOkMsg('')
      onStatusMsg(
        localize('已新建多路继电器组 {tag}（{count} 路，每路 NO / COM / NC）', {
          tag,
          count: RELAY_STRIP_DEFAULT_UNITS,
        }),
      )
    } catch (error) {
      setOkMsg('')
      setErrorMsg(error instanceof Error ? error.message : String(error))
    }
  }

  function handleApply() {
    if (!activeRelayDevice || !draft) return
    const res = configureRelayStrip(doc, activeRelayDevice.id, {
      unitCount: Number(draft.unitCount),
      startNumber: Number(draft.startNumber),
      prefix: draft.prefix,
      orientation: draft.orientation,
    })
    if (!res.ok) {
      setOkMsg('')
      setErrorMsg(res.error)
      return
    }
    const nextSpec = getRelayStripSpec(res.relayDevice)
    onCommitDoc(res.document)
    setDraftOverride(null)
    setErrorMsg('')
    setOkMsg(
      localize('已更新 {tag}：{count} 路，每组 NO / COM / NC（COM 居中）', {
        tag: res.relayDevice.tag,
        count: nextSpec.unitCount,
      }),
    )
    onStatusMsg(
      localize('已更新多路继电器组 {tag}：{count} 路', {
        tag: res.relayDevice.tag,
        count: nextSpec.unitCount,
      }),
    )
  }

  return (
    <div className="relay-strip-panel" data-testid="relay-strip-panel">
      <div className="btn-row terminal-actions">
        <button
          type="button"
          className={`btn ${relayStrips.length === 0 ? 'primary' : 'secondary'}`}
          data-testid="relay-strip-create"
          onClick={handleCreate}
        >
          <Plus size={12} /> {lt('新建继电器组')}
        </button>
      </div>

      {relayStrips.length === 0 ? (
        <div className="hint-box">
          {lt(
            '当前图纸暂无多路继电器组。点击上方「新建继电器组」一次生成 4 路，每路 NO / COM / NC 三个接线端，COM 居中。',
          )}
        </div>
      ) : (
        <>
          <div className="field">
            <label>{lt('当前继电器组')}</label>
            <select
              data-testid="relay-strip-select"
              value={activeRelayDevice?.tag ?? ''}
              onChange={(e) => {
                const tag = e.target.value
                if (!tag) return
                setErrorMsg('')
                setOkMsg('')
                onSelectRelayTag(tag)
              }}
            >
              {!activeRelayDevice && <option value="">{lt('请选择继电器组…')}</option>}
              {relayStrips.map((device) => (
                <option key={device.id} value={device.tag}>
                  {lt('{tag} — {name}', { tag: device.tag, name: device.name })}
                </option>
              ))}
            </select>
          </div>

          {!activeRelayDevice && (
            <div className="hint-box" data-testid="relay-strip-select-hint">
              {lt('在画布上点击一个多路继电器组，这里显示它的路数、编号与排列方向。')}
            </div>
          )}

          {activeRelayDevice && activeSpec && draft && (
            <>
              <details className="term-config-box relay-config-box" open>
                <summary>{lt('继电器组参数配置')}</summary>
                <div className="term-config-grid relay-config-grid">
                  <div className="field">
                    <label>{lt('路数')}</label>
                    <input
                      type="number"
                      data-testid="relay-unit-count"
                      min={RELAY_STRIP_MIN_UNITS}
                      max={RELAY_STRIP_MAX_UNITS}
                      value={draft.unitCount}
                      onChange={(e) => {
                        updateDraft({ ...draft, unitCount: e.target.value })
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>{lt('编号前缀')}</label>
                    <input
                      type="text"
                      data-testid="relay-prefix"
                      maxLength={8}
                      value={draft.prefix}
                      onChange={(e) => {
                        updateDraft({ ...draft, prefix: e.target.value })
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>{lt('起始编号')}</label>
                    <input
                      type="number"
                      data-testid="relay-start-number"
                      min={RELAY_STRIP_MIN_NUMBER}
                      max={RELAY_STRIP_MAX_NUMBER}
                      value={draft.startNumber}
                      onChange={(e) => {
                        updateDraft({ ...draft, startNumber: e.target.value })
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>{lt('排列方向')}</label>
                    <select
                      data-testid="relay-orientation"
                      value={draft.orientation}
                      onChange={(e) => {
                        updateDraft({
                          ...draft,
                          orientation: e.target.value as RelayStripOrientation,
                        })
                      }}
                    >
                      <option value="horizontal">{lt('横向排列（一排多路）')}</option>
                      <option value="vertical">{lt('竖向排列（一列多路）')}</option>
                    </select>
                  </div>
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn primary"
                    data-testid="relay-config-apply"
                    onClick={handleApply}
                  >
                    {lt('应用参数')}
                  </button>
                </div>
                {errorMsg && (
                  <div className="term-config-error" data-testid="relay-config-error" role="alert">
                    {errorMsg}
                  </div>
                )}
                {okMsg && (
                  <div className="term-config-ok" data-testid="relay-config-ok">
                    {okMsg}
                  </div>
                )}
              </details>

              <div className="relay-unit-box">
                <div className="relay-unit-box-title">
                  {lt('通道接线端（{count} 路）', { count: activeSpec.unitCount })}
                </div>
                <div className="relay-unit-list">
                  {units.map((unit) => (
                    <div
                      key={unit.index}
                      className="relay-unit-row"
                      data-testid={`relay-unit-${unit.tag}`}
                    >
                      <span className="relay-unit-tag">{unit.tag}</span>
                      {unit.ports.map((port) => (
                        <span
                          key={port.kind}
                          className={`relay-port-chip ${port.kind === 'COM' ? 'is-com' : ''} ${
                            wiredPortIds.has(port.portId) ? 'is-wired' : ''
                          }`}
                          data-kind={port.kind}
                        >
                          {port.label}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="relay-unit-note">
                  {lt(
                    'NO = 常开，COM = 公共端（居中），NC = 常闭；横向排列时从左到右依次为 NO / COM / NC。',
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

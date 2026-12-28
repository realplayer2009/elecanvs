import { useState } from 'react'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { Plus } from 'lucide-react'
import { isDeviceLocked } from '../../deviceLock.js'
import { localize, useI18n } from '../../i18n.js'
import type { EditorDocumentCommand } from '../../editorCommands.js'
import {
  RELAY_STRIP_DEFAULT_PITCH,
  RELAY_STRIP_DEFAULT_UNITS,
  RELAY_STRIP_GROUND_PORT_ID,
  RELAY_STRIP_MAX_PITCH,
  RELAY_STRIP_MAX_NUMBER,
  RELAY_STRIP_MAX_UNITS,
  RELAY_STRIP_MIN_PITCH,
  RELAY_STRIP_MODE_KINDS,
  RELAY_STRIP_MIN_NUMBER,
  RELAY_STRIP_MIN_UNITS,
  computeRelayStripLayout,
  configureRelayStrip,
  createRelayStrip,
  findRelayStripSpawnPosition,
  getRelayStripSpec,
  getRelayStripWiredPortIds,
  relayStripPortId,
  suggestRelayStripTag,
  type RelayStripChannelKind,
  type RelayStripContactMode,
  type RelayStripControlType,
  type RelayStripOrientation,
} from '../../relayStrip.js'

interface RelayDraft {
  unitCount: string
  startNumber: string
  prefix: string
  orientation: RelayStripOrientation
  unitPitch: string
  channelModes: RelayStripContactMode[]
  controlType: RelayStripControlType
  disabledPorts: string[]
}

interface RelayStripPanelProps {
  doc: ElecanvsDocument
  relayStrips: Device[]
  activeRelayDevice: Device | undefined
  onCommand: (command: EditorDocumentCommand) => void
  onSelectRelayTag: (tag: string) => void
  onSelectNode: (nodeId: string) => void
  onStatusMsg: (msg: string) => void
}

export function RelayStripPanel(props: RelayStripPanelProps) {
  const {
    doc,
    relayStrips,
    activeRelayDevice,
    onCommand,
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
  const deviceLocked = isDeviceLocked(activeRelayDevice)

  const activeSpec = activeRelayDevice ? getRelayStripSpec(activeRelayDevice) : undefined
  const draftKey =
    activeRelayDevice && activeSpec
      ? `${activeRelayDevice.id}:${activeSpec.unitCount}:${activeSpec.startNumber}:${activeSpec.prefix}:${activeSpec.orientation}:${activeSpec.unitPitch}:${activeSpec.controlType}:${activeSpec.channelModes.join(',')}:${activeSpec.disabledPorts.join(',')}`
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
            unitPitch: String(activeSpec.unitPitch),
            channelModes: [...activeSpec.channelModes],
            controlType: activeSpec.controlType,
            disabledPorts: [...activeSpec.disabledPorts],
          }
        : null
  const updateDraft = (next: RelayDraft) => {
    setOkMsg('')
    setErrorMsg('')
    if (draftKey) setDraftOverride({ key: draftKey, value: next })
  }
  const activeLayout = activeSpec ? computeRelayStripLayout(activeSpec) : undefined
  const units = activeLayout?.units ?? []
  const coilPorts = activeLayout?.coilPorts ?? []
  const controlPorts = activeLayout?.controlPorts ?? []
  const wiredPortIds = activeRelayDevice
    ? getRelayStripWiredPortIds(doc, activeRelayDevice.id)
    : new Set<string>()
  const draftModes = (index: number): RelayStripContactMode => draft?.channelModes[index] ?? 'spdt'
  const isPortDisabled = (index: number, kind: RelayStripChannelKind) => {
    if (!draft) return false
    const mode = draftModes(index)
    if (!RELAY_STRIP_MODE_KINDS[mode].includes(kind)) return true
    return draft.disabledPorts.includes(relayStripPortId(index, kind))
  }
  const bulkMode: RelayStripContactMode | 'mixed' = draft
    ? draft.channelModes.length > 0 &&
      draft.channelModes.every((mode) => mode === draft.channelModes[0])
      ? draft.channelModes[0]
      : 'mixed'
    : 'spdt'

  function resizeDraftModes(next: RelayDraft, rawCount: string): RelayDraft {
    const parsed = Number(rawCount)
    const count = Number.isInteger(parsed)
      ? Math.min(RELAY_STRIP_MAX_UNITS, Math.max(RELAY_STRIP_MIN_UNITS, parsed))
      : (activeSpec?.unitCount ?? RELAY_STRIP_DEFAULT_UNITS)
    const channelModes = Array.from(
      { length: count },
      (_, index) => next.channelModes[index] ?? 'spdt',
    )
    const disabledPorts = next.disabledPorts.filter((id) => {
      const match = /^U(\d+)_/.exec(id)
      return match ? Number(match[1]) <= count : false
    })
    return { ...next, channelModes, disabledPorts }
  }

  function togglePort(unitIndex: number, kind: RelayStripChannelKind) {
    if (!draft || !activeSpec || deviceLocked) return
    const portId = relayStripPortId(unitIndex, kind)
    const mode = draftModes(unitIndex)
    const modeAllows = RELAY_STRIP_MODE_KINDS[mode].includes(kind)
    const explicit = draft.disabledPorts.includes(portId)
    const disabled = !modeAllows || explicit
    const length = Math.max(draft.channelModes.length, activeSpec.unitCount, unitIndex + 1)
    const nextModes = Array.from({ length }, (_, index) => draft.channelModes[index] ?? 'spdt')
    let nextDisabled = draft.disabledPorts.filter((id) => id !== portId)
    if (disabled) {
      // 由“触点形式”停用的端口，点击后恢复为两路开关；显式停用的端口则直接启用。
      if (!modeAllows) nextModes[unitIndex] = 'spdt'
    } else {
      nextDisabled = [...nextDisabled, portId]
    }
    updateDraft({ ...draft, channelModes: nextModes, disabledPorts: nextDisabled })
  }

  function handleCreate() {
    const tag = suggestRelayStripTag(doc)
    try {
      const spawn = findRelayStripSpawnPosition(doc, {
        unitCount: RELAY_STRIP_DEFAULT_UNITS,
        orientation: 'horizontal',
        unitPitch: RELAY_STRIP_DEFAULT_PITCH,
      })
      const res = createRelayStrip(doc, {
        tag,
        unitCount: RELAY_STRIP_DEFAULT_UNITS,
        unitPitch: RELAY_STRIP_DEFAULT_PITCH,
        x: spawn.x,
        y: spawn.y,
      })
      onCommand({ type: 'add-device', device: res.relayDevice })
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
    if (deviceLocked) {
      const message = localize('元件已锁定，请先解锁后再修改继电器组参数。')
      setOkMsg('')
      setErrorMsg(message)
      onStatusMsg(message)
      return
    }
    const res = configureRelayStrip(doc, activeRelayDevice.id, {
      unitCount: Number(draft.unitCount),
      startNumber: Number(draft.startNumber),
      prefix: draft.prefix,
      orientation: draft.orientation,
      unitPitch: Number(draft.unitPitch),
      channelModes: draft.channelModes,
      controlType: draft.controlType,
      disabledPorts: draft.disabledPorts,
    })
    if (!res.ok) {
      setOkMsg('')
      setErrorMsg(res.error)
      return
    }
    const nextSpec = getRelayStripSpec(res.relayDevice)
    onCommand({
      type: 'relay-configure',
      deviceId: activeRelayDevice.id,
      patch: {
        unitCount: Number(draft.unitCount),
        startNumber: Number(draft.startNumber),
        prefix: draft.prefix,
        orientation: draft.orientation,
        unitPitch: Number(draft.unitPitch),
        channelModes: draft.channelModes,
        controlType: draft.controlType,
        disabledPorts: draft.disabledPorts,
      },
    })
    setDraftOverride(null)
    setErrorMsg('')
    setOkMsg(
      localize('已更新 {tag}：{count} 路，节距 {pitch} px，触点形式与停用端口已保存', {
        tag: res.relayDevice.tag,
        count: nextSpec.unitCount,
        pitch: nextSpec.unitPitch,
      }),
    )
    onStatusMsg(
      localize('已更新多路继电器组 {tag}：{count} 路 · 节距 {pitch} px', {
        tag: res.relayDevice.tag,
        count: nextSpec.unitCount,
        pitch: nextSpec.unitPitch,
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
            '当前图纸暂无多路继电器组。点击上方「新建继电器组」一次生成 4 路，每路 NO / COM / NC 三个接线端，COM 居中；左侧提供 4 个线圈驱动节点（IN1–IN4）与 1 个共享 GND 共地节点。',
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
              {deviceLocked && (
                <div className="hint-box" data-testid="relay-strip-locked-hint">
                  {lt('元件已锁定：解锁后可修改路数、排列方向、节距与端口设置。')}
                </div>
              )}
              <details className="term-config-box relay-config-box" open>
                <summary>{lt('继电器组参数配置')}</summary>
                <div className="term-config-grid relay-config-grid">
                  <div className="field">
                    <label>{lt('路数')}</label>
                    <input
                      type="number"
                      data-testid="relay-unit-count"
                      disabled={deviceLocked}
                      min={RELAY_STRIP_MIN_UNITS}
                      max={RELAY_STRIP_MAX_UNITS}
                      value={draft.unitCount}
                      onChange={(e) => {
                        updateDraft(
                          resizeDraftModes({ ...draft, unitCount: e.target.value }, e.target.value),
                        )
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>{lt('编号前缀')}</label>
                    <input
                      type="text"
                      data-testid="relay-prefix"
                      disabled={deviceLocked}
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
                      disabled={deviceLocked}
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
                      disabled={deviceLocked}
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
                  <div className="field relay-field-wide">
                    <label>{lt('控制类型')}</label>
                    <select
                      data-testid="relay-control-type"
                      disabled={deviceLocked}
                      value={draft.controlType}
                      onChange={(e) => {
                        updateDraft({
                          ...draft,
                          controlType: e.target.value as RelayStripControlType,
                        })
                      }}
                    >
                      <option value="coil">{lt('线圈驱动（GND + IN1–INn）')}</option>
                      <option value="rs485">{lt('485 总线（VDC / GND / RS485A / RS485B）')}</option>
                    </select>
                    <div className="relay-pitch-hint">
                      {draft.controlType === 'rs485'
                        ? lt(
                            '485 型无论 4 路还是 16 路，左侧固定为 VDC / GND / RS485A / RS485B 四个端口。',
                          )
                        : lt(
                            '线圈驱动型左侧为共享 GND 与每路一个 IN 节点；路数变化时 IN 节点同步增减。',
                          )}
                    </div>
                  </div>
                  <div className="field relay-field-wide">
                    <label>{lt('节距 (px)')}</label>
                    <div className="relay-pitch-control">
                      <input
                        type="number"
                        data-testid="relay-unit-pitch"
                        disabled={deviceLocked}
                        min={RELAY_STRIP_MIN_PITCH}
                        max={RELAY_STRIP_MAX_PITCH}
                        step={1}
                        value={draft.unitPitch}
                        onChange={(e) => {
                          updateDraft({ ...draft, unitPitch: e.target.value })
                        }}
                      />
                      <button
                        type="button"
                        className="btn"
                        data-testid="relay-pitch-reset"
                        disabled={deviceLocked}
                        title={lt('恢复默认节距')}
                        onClick={() => {
                          updateDraft({ ...draft, unitPitch: String(RELAY_STRIP_DEFAULT_PITCH) })
                          setOkMsg(localize(`已恢复默认节距 ${RELAY_STRIP_DEFAULT_PITCH} px`))
                        }}
                      >
                        {lt('恢复默认节距')}
                      </button>
                    </div>
                    <div className="relay-pitch-hint">
                      {lt('相邻继电器的中心间距（60–240 px）；数值越小越紧凑')}
                    </div>
                  </div>
                  <div className="field relay-field-wide">
                    <label>{lt('全部通道触点形式')}</label>
                    <select
                      data-testid="relay-bulk-mode"
                      disabled={deviceLocked}
                      value={bulkMode}
                      onChange={(e) => {
                        if (e.target.value === 'mixed') return
                        const mode = e.target.value as RelayStripContactMode
                        const length = draft.channelModes.length || activeSpec.unitCount
                        updateDraft({
                          ...draft,
                          channelModes: Array.from({ length }, () => mode),
                        })
                      }}
                    >
                      {bulkMode === 'mixed' && <option value="mixed">{lt('逐路自定义')}</option>}
                      <option value="spdt">{lt('两路开关（NO / COM / NC）')}</option>
                      <option value="spst_no">{lt('一路开关 · 常开（NO / COM）')}</option>
                      <option value="spst_nc">{lt('一路开关 · 常闭（NC / COM）')}</option>
                    </select>
                  </div>
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn primary"
                    data-testid="relay-config-apply"
                    disabled={deviceLocked}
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

              <div className="relay-control-row" data-testid="relay-control-ports">
                <div>
                  {activeSpec.controlType === 'rs485' ? (
                    <>
                      <div className="relay-ground-title">{lt('485 控制端口（固定 4 个）')}</div>
                      <div className="relay-ground-hint">
                        {lt(
                          'VDC 为模块供电，GND 为共地，RS485A / RS485B 为总线通信；4 路与 16 路使用完全相同的左侧控制端口。',
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="relay-ground-title">
                        {lt('左侧线圈驱动端（{count} 路 + GND）', {
                          count: activeSpec.unitCount,
                        })}
                      </div>
                      <div className="relay-ground-hint">
                        {lt(
                          '每路一个驱动节点：IN1 与 GND 之间加驱动电压时 K1 动作，IN2 驱动 K2，依此类推；GND 为整组共享公共地。路数变化时 IN 节点数量同步增减。',
                        )}
                      </div>
                    </>
                  )}
                </div>
                <div className="relay-control-chips">
                  {activeSpec.controlType === 'rs485'
                    ? controlPorts.map((port) => (
                        <span
                          key={port.id}
                          className={`relay-port-chip ${
                            port.id === RELAY_STRIP_GROUND_PORT_ID
                              ? 'is-ground'
                              : port.electricalType === 'rs485'
                                ? 'is-rs485'
                                : 'is-power'
                          } ${wiredPortIds.has(port.id) ? 'is-wired' : ''}`}
                          data-testid={`relay-rs485-chip-${port.id}`}
                        >
                          {port.label}
                        </span>
                      ))
                    : units.map((unit, index) => (
                        <span
                          key={unit.tag}
                          className={`relay-port-chip is-coil ${
                            wiredPortIds.has(coilPorts[index]?.id ?? '') ? 'is-wired' : ''
                          }`}
                          data-testid={`relay-coil-chip-${unit.tag}`}
                          title={lt('{tag} 线圈驱动端（对应左侧 {label}）', {
                            tag: unit.tag,
                            label: coilPorts[index]?.label ?? `IN${index + 1}`,
                          })}
                        >
                          {coilPorts[index]?.label ?? `IN${index + 1}`}
                        </span>
                      ))}
                  {activeSpec.controlType === 'coil' && (
                    <span
                      className={`relay-port-chip is-ground ${
                        wiredPortIds.has(RELAY_STRIP_GROUND_PORT_ID) ? 'is-wired' : ''
                      }`}
                      data-testid="relay-ground-chip"
                    >
                      {RELAY_STRIP_GROUND_PORT_ID}
                    </span>
                  )}
                </div>
              </div>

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
                      <select
                        className="relay-unit-mode"
                        data-testid={`relay-unit-mode-${unit.tag}`}
                        disabled={deviceLocked}
                        aria-label={lt('{tag} 触点形式', { tag: unit.tag })}
                        value={draftModes(unit.index)}
                        onChange={(e) => {
                          if (!draft) return
                          const mode = e.target.value as RelayStripContactMode
                          const length = Math.max(draft.channelModes.length, activeSpec.unitCount)
                          const nextModes = Array.from(
                            { length },
                            (_, index) => draft.channelModes[index] ?? 'spdt',
                          )
                          nextModes[unit.index] = mode
                          updateDraft({ ...draft, channelModes: nextModes })
                        }}
                      >
                        <option value="spdt">{lt('两路开关')}</option>
                        <option value="spst_no">{lt('一路常开')}</option>
                        <option value="spst_nc">{lt('一路常闭')}</option>
                      </select>
                      {unit.ports.map((port) => {
                        const disabled = isPortDisabled(unit.index, port.kind)
                        return (
                          <button
                            type="button"
                            key={port.kind}
                            className={`relay-port-chip ${port.kind === 'COM' ? 'is-com' : ''} ${
                              wiredPortIds.has(port.portId) ? 'is-wired' : ''
                            } ${disabled ? 'is-disabled' : ''}`}
                            data-kind={port.kind}
                            data-disabled={disabled ? 'true' : 'false'}
                            data-testid={`relay-port-${unit.tag}-${port.kind}`}
                            aria-pressed={!disabled}
                            disabled={deviceLocked}
                            title={
                              disabled
                                ? lt('未使用端口（画布显示为 X），点击启用')
                                : lt('点击停用此端口（画布显示为 X）')
                            }
                            onClick={() => togglePort(unit.index, port.kind)}
                          >
                            {port.label}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
                <div className="relay-unit-note">
                  {activeSpec.controlType === 'rs485'
                    ? lt(
                        '485 控制型左侧固定为 VDC / GND / RS485A / RS485B，4 路与 16 路一致，不提供 IN1–INn。NO = 常开，COM = 公共端（居中），NC = 常闭；可逐路选择触点形式或停用未用端口（画布显示为 X，不能接线）。',
                      )
                    : lt(
                        'NO = 常开，COM = 公共端（居中），NC = 常闭；横向排列时从左到右依次为 NO / COM / NC。左侧 IN1–INn 为各路线圈驱动端（INi 对应第 i 路），GND 为整组共享共地节点。可逐路选择两路开关或一路开关，也可点击触点端口将其停用（未用端口在画布上显示为 X，不能接线）。',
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

import { useState } from 'react'
import {
  GROUP_LABEL_FONT_SIZE_PRESETS,
  GROUP_LABEL_MAX_FONT_SIZE,
  GROUP_LABEL_MIN_FONT_SIZE,
  getGroupLabelFontSize,
  mergeDevicePortMetadata,
  normalizeGroupLabelFontSize,
  parseDevicePortDefinitions,
  serializeDevicePortDefinitions,
} from '@elecanvs/ir'
import type {
  CrossSheetReference,
  DiagramDomain,
  DiagramStandard,
  DocumentSummary,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
  Sheet,
  SignalType,
  Wire,
} from '@elecanvs/ir'
import { ArrowRight, Check, MousePointer2, Settings2, Trash2 } from 'lucide-react'
import type { RouteMode } from '../../constants.js'
import type { EditorDocumentCommand } from '../../editorCommands.js'
import { localize, useI18n } from '../../i18n.js'
import { WIRE_COLOR_PRESETS, isWireColorActive, swatchForeground } from '../../wireStyle.js'
import { NumberField } from '../NumberField.js'
import { DeviceConnectionsSection } from './DeviceConnectionsSection.js'
import { SheetPropsCard } from './SheetPropsCard.js'

export function GroupPropsSection({
  group,
  onCommand,
  onDeleteSelected,
}: {
  group: GroupBox
  onCommand: (command: EditorDocumentCommand) => boolean | void
  onDeleteSelected: () => void
}) {
  const { lt } = useI18n()
  return (
    <>
      <div className="field">
        <label>{lt('功能分组名称')}</label>
        <textarea
          rows={2}
          data-testid="group-label-input"
          placeholder={lt('支持多行，过长自动换行')}
          value={group.label}
          onChange={(e) =>
            onCommand({ type: 'patch-group', id: group.id, patch: { label: e.target.value } })
          }
        />
      </div>
      <div className="field">
        <label>{lt('字号')}</label>
        <NumberField
          data-testid="group-label-font-size"
          min={GROUP_LABEL_MIN_FONT_SIZE}
          max={GROUP_LABEL_MAX_FONT_SIZE}
          integer
          live
          value={getGroupLabelFontSize(group)}
          onCommit={(value) => {
            if (value === null) return
            onCommand({
              type: 'patch-group',
              id: group.id,
              patch: { labelFontSize: normalizeGroupLabelFontSize(value) },
            })
          }}
        />
        <div className="btn-row text-annotation-presets">
          {GROUP_LABEL_FONT_SIZE_PRESETS.map((size) => (
            <button
              key={size}
              type="button"
              className={`btn ${getGroupLabelFontSize(group) === size ? 'primary' : 'ghost'}`}
              data-testid={`group-label-font-size-preset-${size}`}
              aria-pressed={getGroupLabelFontSize(group) === size}
              onClick={() =>
                onCommand({ type: 'patch-group', id: group.id, patch: { labelFontSize: size } })
              }
            >
              {size}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>{lt('说明')}</label>
        <textarea
          rows={3}
          value={group.description ?? ''}
          onChange={(e) =>
            onCommand({
              type: 'patch-group',
              id: group.id,
              patch: { description: e.target.value },
            })
          }
        />
      </div>
      <div className="field">
        <label>{lt('宽度')}</label>
        <NumberField
          min={80}
          step={1}
          value={group.width ?? 320}
          onCommit={(value) => {
            if (value === null) return
            onCommand({ type: 'patch-group', id: group.id, patch: { width: value } })
          }}
        />
      </div>
      <div className="field">
        <label>{lt('高度')}</label>
        <NumberField
          min={60}
          step={1}
          value={group.height ?? 180}
          onCommit={(value) => {
            if (value === null) return
            onCommand({ type: 'patch-group', id: group.id, patch: { height: value } })
          }}
        />
      </div>
      <button className="btn danger" onClick={onDeleteSelected}>
        <Trash2 size={13} /> {lt('删除分组框')}
      </button>
    </>
  )
}

export function ReferencePropsSection({
  reference,
  sheets,
  onCommand,
  onJumpToSheet,
  onDeleteSelected,
}: {
  reference: CrossSheetReference
  sheets: Sheet[]
  onCommand: (command: EditorDocumentCommand) => boolean | void
  onJumpToSheet: (sheetId: string, options?: { focusCellId?: string; status?: string }) => void
  onDeleteSelected: () => void
}) {
  const { lt } = useI18n()
  const targetSheet = sheets.find((s) => s.id === reference.targetSheetId)
  return (
    <>
      <div className="field">
        <label>{lt('信号 / 线号')}</label>
        <input
          value={reference.signal}
          onChange={(e) =>
            onCommand({
              type: 'patch-reference',
              id: reference.id,
              patch: { signal: e.target.value },
            })
          }
        />
      </div>
      <div className="field">
        <label>{lt('目标图纸')}</label>
        <select
          value={reference.targetSheetId}
          onChange={(e) =>
            onCommand({
              type: 'patch-reference',
              id: reference.id,
              patch: { targetSheetId: e.target.value },
            })
          }
        >
          {!sheets.some((s) => s.id === reference.targetSheetId) && (
            <option value={reference.targetSheetId}>
              {reference.targetSheetId}
              {lt('（不存在）')}
            </option>
          )}
          {sheets.map((sheet) => (
            <option key={sheet.id} value={sheet.id}>
              {sheet.id} · {sheet.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <button
          type="button"
          className="btn primary full-width"
          disabled={!targetSheet}
          onClick={() => {
            if (!targetSheet) return
            onJumpToSheet(targetSheet.id, {
              status: localize('已从跨图引用（{signal}）跳转到 {id} · {name}', {
                signal: reference.signal,
                id: targetSheet.id,
                name: targetSheet.name,
              }),
            })
          }}
        >
          <ArrowRight size={13} />
          {targetSheet
            ? lt('跳转到目标图纸（{id} · {name}）', {
                id: targetSheet.id,
                name: targetSheet.name,
              })
            : lt('目标图纸不存在（{id}）', { id: reference.targetSheetId })}
        </button>
        {!targetSheet && (
          <div className="ref-missing-warning">
            {lt('目标图纸「{id}」不存在，请重新选择目标图纸或新建对应页签。', {
              id: reference.targetSheetId,
            })}
          </div>
        )}
      </div>
      <div className="field">
        <label>{lt('目标端子 / 设备')}</label>
        <input
          value={reference.targetRef ?? ''}
          onChange={(e) =>
            onCommand({
              type: 'patch-reference',
              id: reference.id,
              patch: { targetRef: e.target.value },
            })
          }
        />
      </div>
      <div className="field">
        <label>{lt('箭头方向')}</label>
        <select
          value={reference.direction ?? 'right'}
          onChange={(e) =>
            onCommand({
              type: 'patch-reference',
              id: reference.id,
              patch: { direction: e.target.value as 'left' | 'right' | 'up' | 'down' },
            })
          }
        >
          <option value="right">{lt('向右')}</option>
          <option value="left">{lt('向左')}</option>
          <option value="up">{lt('向上')}</option>
          <option value="down">{lt('向下')}</option>
        </select>
      </div>
      <button className="btn danger" onClick={onDeleteSelected}>
        <Trash2 size={13} /> {lt('删除跨图引用')}
      </button>
    </>
  )
}

export function PowerBusPropsSection({
  doc,
  sheets,
  activeSheetId,
  bus,
  onCommand,
  onStatusMsg,
  onDeleteSelected,
  onSelectNode,
  onJumpToSheet,
}: {
  doc?: ElecanvsDocument
  sheets?: Sheet[]
  activeSheetId?: string
  bus: PowerBus
  onCommand: (command: EditorDocumentCommand) => boolean | void
  onStatusMsg: (msg: string) => void
  onDeleteSelected: () => void
  onSelectNode?: (nodeId: string) => void
  onJumpToSheet?: (
    targetSheetId: string,
    opts?: { focusCellId?: string; status?: string },
  ) => boolean
}) {
  const { lt } = useI18n()
  const [busConductorsDraft, setBusConductorsDraft] = useState(bus.conductors.join(', '))
  const [busPortDraft, setBusPortDraft] = useState(serializeDevicePortDefinitions(bus.ports ?? []))
  const [busPortMsg, setBusPortMsg] = useState('')
  const [prevBusId, setPrevBusId] = useState(bus.id)
  const [prevConductors, setPrevConductors] = useState(bus.conductors)
  const [prevPorts, setPrevPorts] = useState(bus.ports)
  if (prevBusId !== bus.id) {
    setPrevBusId(bus.id)
    setBusPortMsg('')
  }
  if (prevBusId !== bus.id || prevConductors !== bus.conductors) {
    setPrevConductors(bus.conductors)
    setBusConductorsDraft(bus.conductors.join(', '))
  }
  if (prevBusId !== bus.id || prevPorts !== bus.ports) {
    setPrevPorts(bus.ports)
    setBusPortDraft(serializeDevicePortDefinitions(bus.ports ?? []))
  }

  const updatePowerBus = (changes: Partial<PowerBus>) =>
    onCommand({ type: 'patch-power-bus', id: bus.id, patch: changes })

  const applyBusConductors = () => {
    const conductors = busConductorsDraft
      .split(/[,，/\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (conductors.length === 0) {
      setBusConductorsDraft(bus.conductors.join(', '))
      return
    }
    if (conductors.join(',') === bus.conductors.join(',')) {
      setBusConductorsDraft(bus.conductors.join(', '))
      return
    }
    if (updatePowerBus({ conductors }) === false) return
    onStatusMsg(localize('{tag} 导体标识已更新', { tag: bus.tag }))
  }

  const applyBusPortDefinitions = () => {
    try {
      const previousPorts = bus.ports ?? []
      const ports = mergeDevicePortMetadata(previousPorts, parseDevicePortDefinitions(busPortDraft))
      const portIds = new Set(ports.map((port) => port.id))
      const removedCount = previousPorts.filter((port) => !portIds.has(port.id)).length
      if (updatePowerBus({ ports }) === false) return
      setBusPortMsg(
        localize('已应用 {n} 个母线端口{removed}。', {
          n: ports.length,
          removed: removedCount ? localize('，移除 {n} 个旧端口及其导线', { n: removedCount }) : '',
        }),
      )
      onStatusMsg(localize('{tag} 母线端口已更新', { tag: bus.tag }))
    } catch (error) {
      setBusPortMsg(
        localize('母线端口配置错误：{msg}', {
          msg: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }

  return (
    <>
      <div className="field">
        <label>{lt('位号 (Tag)')}</label>
        <input value={bus.tag} onChange={(e) => updatePowerBus({ tag: e.target.value })} />
      </div>
      <div className="field">
        <label>{lt('母线名称')}</label>
        <input value={bus.name} onChange={(e) => updatePowerBus({ name: e.target.value })} />
      </div>
      <div className="field">
        <label>{lt('额定参数')}</label>
        <input
          value={bus.voltage ?? ''}
          onChange={(e) => updatePowerBus({ voltage: e.target.value })}
        />
      </div>
      <div className="field">
        <label>{lt('信号类型')}</label>
        <select
          value={bus.signalType}
          onChange={(e) => updatePowerBus({ signalType: e.target.value as SignalType })}
        >
          <option value="dc_control">{lt('dc_control (直流控制)')}</option>
          <option value="ac_power">{lt('ac_power (电机三相/交流)')}</option>
          <option value="ct_current">{lt('ct_current (CT 电流)')}</option>
          <option value="vt_voltage">{lt('vt_voltage (VT 电压)')}</option>
          <option value="power_24v">{lt('power_24v (24V/12V 电源)')}</option>
          <option value="power_gnd">power_gnd (GND)</option>
          <option value="can_bus">{lt('can_bus (CAN 总线)')}</option>
          <option value="ethercat">ethercat (EtherCAT)</option>
          <option value="rs485">rs485 (RS485)</option>
          <option value="pwm">pwm (PWM)</option>
          <option value="io_signal">{lt('io_signal (IO 信号)')}</option>
          <option value="safety">{lt('safety (急停安全)')}</option>
          <option value="shield">{lt('shield (屏蔽)')}</option>
          <option value="ground">{lt('ground (PE 接地)')}</option>
          <option value="generic">{lt('generic (通用)')}</option>
        </select>
      </div>
      <div className="field">
        <label>{lt('导体标识（逗号分隔）')}</label>
        <input
          value={busConductorsDraft}
          onChange={(e) => setBusConductorsDraft(e.target.value)}
          onBlur={applyBusConductors}
          placeholder="N, L1, L2, L3, PE"
        />
        <div className="hint-box hint-spaced">
          {lt('用于母线标签；未配置显式端口时，自动布局会按顺序生成底部端口。')}
        </div>
      </div>
      <details className="field port-editor" open>
        <summary className="panel-section-summary">{lt('母线端口配置')}</summary>
        <textarea
          rows={8}
          value={busPortDraft}
          onChange={(e) => setBusPortDraft(e.target.value)}
          spellCheck={false}
        />
        <div className="hint-box hint-spaced">
          {lt('每行一个：id|名称|侧别|电气类型|可选|电压。侧别：top / bottom / left / right。')}
        </div>
        <button className="btn secondary port-apply" onClick={applyBusPortDefinitions}>
          {lt('应用母线端口配置')}
        </button>
        {busPortMsg && (
          <div
            className="port-message"
            data-state={busPortMsg.startsWith(localize('母线端口配置错误')) ? 'error' : 'success'}
          >
            {busPortMsg}
          </div>
        )}
      </details>
      {doc && sheets && activeSheetId && (
        <DeviceConnectionsSection
          doc={doc}
          entityId={bus.id}
          sheets={sheets}
          activeSheetId={activeSheetId}
          onSelectNode={onSelectNode}
          onJumpToSheet={onJumpToSheet}
        />
      )}
      <button className="btn danger" onClick={onDeleteSelected}>
        <Trash2 size={13} /> {lt('删除母线')}
      </button>
    </>
  )
}

export function WirePropsSection({
  wire,
  routeMode,
  onCommand,
  onStatusMsg,
  onDeleteSelected,
}: {
  wire: Wire
  routeMode: RouteMode
  onCommand: (command: EditorDocumentCommand) => boolean | void
  onStatusMsg: (msg: string) => void
  onDeleteSelected: () => void
}) {
  const { lt } = useI18n()
  return (
    <>
      <div className="field wire-direction-field">
        <label>{lt('前进方向（箭头）')}</label>
        <div className="wire-arrow-toggles" role="group" aria-label={lt('前进方向（箭头）')}>
          <label className="wire-arrow-toggle">
            <input
              type="checkbox"
              className="checkbox-input"
              data-testid="wire-arrow-start"
              checked={Boolean(wire.arrowStart)}
              onChange={(e) =>
                onCommand({
                  type: 'patch-wire',
                  id: wire.id,
                  patch: { arrowStart: e.target.checked },
                })
              }
            />
            {lt('起点端箭头')}
          </label>
          <label className="wire-arrow-toggle">
            <input
              type="checkbox"
              className="checkbox-input"
              data-testid="wire-arrow-end"
              checked={Boolean(wire.arrowEnd)}
              onChange={(e) =>
                onCommand({
                  type: 'patch-wire',
                  id: wire.id,
                  patch: { arrowEnd: e.target.checked },
                })
              }
            />
            {lt('终点端箭头')}
          </label>
        </div>
        <div className="wire-style-hint">
          {lt('默认无箭头；起点端 → 终点端为前进方向，勾选后在该端显示箭头。')}
        </div>
      </div>
      <div className="field">
        <label>{lt('线号 / 回路标号')}</label>
        <input
          value={wire.label}
          onChange={(e) =>
            onCommand({ type: 'patch-wire', id: wire.id, patch: { label: e.target.value } })
          }
        />
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            className="checkbox-input"
            checked={wire.labelVisible === true}
            onChange={(e) =>
              onCommand({
                type: 'patch-wire',
                id: wire.id,
                patch: { labelVisible: e.target.checked },
              })
            }
          />
          {lt('在画布上显示线号 / 回路标号')}
        </label>
      </div>
      <div className="field">
        <label>{lt('信号类型')}</label>
        <select
          value={wire.signalType}
          onChange={(e) =>
            onCommand({
              type: 'patch-wire',
              id: wire.id,
              patch: { signalType: e.target.value as SignalType },
            })
          }
        >
          <option value="dc_control">{lt('dc_control (直流控制)')}</option>
          <option value="ct_current">{lt('ct_current (CT 电流)')}</option>
          <option value="vt_voltage">{lt('vt_voltage (VT 电压)')}</option>
          <option value="power_24v">{lt('power_24v (24V/12V 电源)')}</option>
          <option value="power_gnd">power_gnd (GND)</option>
          <option value="safety">{lt('safety (急停安全)')}</option>
          <option value="can_bus">{lt('can_bus (CAN 总线)')}</option>
          <option value="ethercat">ethercat (EtherCAT)</option>
          <option value="ac_power">{lt('ac_power (电机三相/交流)')}</option>
          <option value="ground">{lt('ground (PE 接地)')}</option>
          <option value="io_signal">{lt('io_signal (IO 信号)')}</option>
        </select>
      </div>
      <div className="field">
        <label>{lt('线径 / 截面积')}</label>
        <input
          value={wire.gauge ?? ''}
          placeholder={lt('如 1.5mm² / 20AWG')}
          onChange={(e) =>
            onCommand({ type: 'patch-wire', id: wire.id, patch: { gauge: e.target.value } })
          }
        />
      </div>
      <div className="field">
        <label>{lt('显示粗细 (px)')}</label>
        <NumberField
          data-testid="wire-stroke-width-input"
          aria-label={lt('显示粗细 (px)')}
          min={0.5}
          max={12}
          step={0.1}
          live
          allowEmpty
          value={wire.strokeWidth ?? null}
          placeholder={lt('默认 1.8 / 2.4')}
          onCommit={(value) =>
            onCommand({
              type: 'patch-wire',
              id: wire.id,
              patch: { strokeWidth: value ?? undefined },
            })
          }
        />
      </div>
      <div className="field">
        <label>{lt('导线颜色')}</label>
        <div className="wire-color-swatches" role="group" aria-label={lt('导线颜色')}>
          {WIRE_COLOR_PRESETS.map((preset) => {
            const active = isWireColorActive(wire.color, preset.value)
            return (
              <button
                key={preset.key}
                type="button"
                className={`wire-color-swatch${active ? ' is-active' : ''}`}
                data-testid={`wire-color-${preset.key}`}
                data-color={preset.value}
                title={lt(preset.label)}
                aria-label={lt('颜色：{name}', { name: lt(preset.label) })}
                aria-pressed={active}
                style={{
                  backgroundColor: preset.value,
                  color: swatchForeground(preset.value),
                }}
                onClick={() =>
                  onCommand({ type: 'patch-wire', id: wire.id, patch: { color: preset.value } })
                }
              >
                {active && <Check size={12} strokeWidth={3} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <input
          value={wire.color ?? ''}
          placeholder={lt('自定义：如 RD / BU / VT / GNYE / #2563eb')}
          onChange={(e) =>
            onCommand({ type: 'patch-wire', id: wire.id, patch: { color: e.target.value } })
          }
        />
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            className="checkbox-input"
            checked={Boolean(wire.shielded)}
            onChange={(e) =>
              onCommand({
                type: 'patch-wire',
                id: wire.id,
                patch: { shielded: e.target.checked },
              })
            }
          />
          {lt('屏蔽线（画布虚线显示）')}
        </label>
      </div>
      <div className="hint-box wire-hint">
        <strong>{lt('走线模式：')}</strong>
        {wire.manualRoute && (wire.vertices?.length ?? 0) > 0
          ? lt('手动锁定（{n} 个折点）', { n: wire.vertices?.length ?? 0 })
          : wire.autoRouted && (wire.vertices?.length ?? 0) > 0
            ? lt('自动正交（ELK 干线，{n} 个折点）', { n: wire.vertices?.length ?? 0 })
            : lt('自动正交（{mode}）', { mode: wire.routeMode ?? routeMode })}
        {wire.labelPosition && (
          <>
            <br />
            <strong>{lt('标签位置：')}</strong>distance {wire.labelPosition.distance}
            {wire.labelPosition.offset !== undefined
              ? ` · offset ${JSON.stringify(wire.labelPosition.offset)}`
              : ''}
          </>
        )}
        <br />
        <span className="wire-hint-detail">
          {lt(
            '可悬停/选中后平行拖线段；选中后双击导线新增折点、拖动折点、双击折点删除；直接拖动线号标签调整位置。',
          )}
        </span>
      </div>
      <div className="btn-row">
        {(wire.manualRoute || wire.autoRouted || (wire.vertices?.length ?? 0) > 0) && (
          <button
            className="btn"
            onClick={() => {
              onCommand({
                type: 'patch-wire',
                id: wire.id,
                patch: { manualRoute: undefined, autoRouted: undefined, vertices: undefined },
              })
              onStatusMsg(
                localize('已将导线 {wire} 重置为自动走线', { wire: wire.label || wire.id }),
              )
            }}
          >
            {lt('重置自动走线')}
          </button>
        )}
        {wire.labelPosition && (
          <button
            className="btn"
            onClick={() => {
              onCommand({
                type: 'patch-wire',
                id: wire.id,
                patch: { labelPosition: undefined },
              })
              onStatusMsg(localize('已重置导线 {wire} 标签位置', { wire: wire.label || wire.id }))
            }}
          >
            {lt('重置标签位置')}
          </button>
        )}
        <button className="btn danger" onClick={onDeleteSelected}>
          <Trash2 size={13} /> {lt('删除导线')}
        </button>
      </div>
    </>
  )
}

export function DocumentEmptyPropsSection({
  doc,
  sheets,
  activeSheetId,
  summary,
  onCommand,
  onDuplicateSheet,
  onReorderSheet,
  onStatusMsg,
}: {
  doc: ElecanvsDocument
  sheets: Sheet[]
  activeSheetId: string
  summary: DocumentSummary
  onCommand: (command: EditorDocumentCommand) => boolean | void
  onDuplicateSheet: (sheetId: string) => void
  onReorderSheet: (sheetId: string, toIndex: number) => void
  onStatusMsg: (msg: string) => void
}) {
  const { t, lt } = useI18n()
  const [showDocumentSettings, setShowDocumentSettings] = useState(false)
  return (
    <>
      <div className="props-empty">
        <span className="props-empty-icon">
          <MousePointer2 size={22} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <p>{t('props.emptyMessage')}</p>
        <button
          type="button"
          className="btn secondary"
          aria-expanded={showDocumentSettings}
          aria-controls="props-document-settings"
          onClick={() => setShowDocumentSettings((visible) => !visible)}
        >
          <Settings2 size={14} aria-hidden="true" /> {t('props.documentSettings')}
        </button>
      </div>
      <section
        id="props-document-settings"
        className="props-document-settings"
        hidden={!showDocumentSettings}
      >
        <div className="props-document-summary">
          <strong>{summary.title}</strong>
          <span>
            {lt('标准：{standard} · 设备：{devices} · 导线：{wires} · 网络：{nets}', {
              standard: summary.standard,
              devices: summary.deviceCount,
              wires: summary.wireCount,
              nets: summary.netCount,
            })}
          </span>
        </div>
        <SheetPropsCard
          doc={doc}
          sheets={sheets}
          activeSheetId={activeSheetId}
          onCommand={onCommand}
          onDuplicateSheet={onDuplicateSheet}
          onReorderSheet={onReorderSheet}
          onStatusMsg={onStatusMsg}
        />
        <div className="field">
          <label htmlFor="doc-title-input">{lt('图纸名称')}</label>
          <input
            id="doc-title-input"
            value={doc.title}
            onChange={(e) =>
              onCommand({ type: 'patch-document', patch: { title: e.target.value } })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="doc-standard-select">{lt('标准')}</label>
          <select
            id="doc-standard-select"
            value={doc.standard}
            onChange={(e) =>
              onCommand({
                type: 'patch-document',
                patch: { standard: e.target.value as DiagramStandard },
              })
            }
          >
            <option value="GB/T 4728">GB/T 4728</option>
            <option value="IEC 60617">IEC 60617</option>
            <option value="CUSTOM">CUSTOM</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="doc-domain-select">{lt('领域')}</label>
          <select
            id="doc-domain-select"
            value={doc.domain}
            onChange={(e) =>
              onCommand({
                type: 'patch-document',
                patch: { domain: e.target.value as DiagramDomain },
              })
            }
          >
            <option value="power-secondary">{lt('power-secondary（电力二次）')}</option>
            <option value="robotics-harness">{lt('robotics-harness（机器人线束）')}</option>
            <option value="hybrid">{lt('hybrid（混合）')}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="doc-project-input">{lt('项目名称')}</label>
          <input
            id="doc-project-input"
            value={doc.metadata.project ?? ''}
            placeholder={lt('输入项目名称')}
            onChange={(e) =>
              onCommand({
                type: 'patch-document',
                patch: { metadata: { project: e.target.value } },
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="doc-revision-input">{lt('修订版')}</label>
          <input
            id="doc-revision-input"
            value={doc.metadata.revision ?? ''}
            placeholder={lt('如 v0.1')}
            onChange={(e) =>
              onCommand({
                type: 'patch-document',
                patch: { metadata: { revision: e.target.value } },
              })
            }
          />
        </div>
      </section>
    </>
  )
}

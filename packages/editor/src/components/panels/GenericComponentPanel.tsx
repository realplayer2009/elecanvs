import { useState } from 'react'
import { ChevronDown, Plus, Save, Trash2 } from 'lucide-react'
import type { Device, DevicePort, ElectricalType, PortSide } from '@elecanvs/ir'
import { isDeviceLocked } from '../../deviceLock.js'
import {
  appendGenericPort,
  canAddGenericPort,
  canSetGenericMinPortSpacing,
  distributeGenericPorts,
  enforceGenericPortSpacing,
  GENERIC_COMPONENT_MAX_PORT_FONT_SIZE,
  GENERIC_COMPONENT_MAX_PORT_SPACING,
  GENERIC_COMPONENT_MAX_SIZE,
  GENERIC_COMPONENT_MIN_PORT_FONT_SIZE,
  GENERIC_COMPONENT_MIN_PORT_SPACING,
  GENERIC_COMPONENT_MIN_SIZE,
  getGenericMinPortSpacing,
  getGenericPortCapacity,
  getGenericPortLabelFontSize,
  getGenericPortOffsetForMove,
  resizeGenericComponent,
} from '../../genericComponent.js'
import { localize, useI18n } from '../../i18n.js'

interface GenericComponentPanelProps {
  device: Device
  onChange: (device: Device) => void
  onStatusMsg: (message: string) => void
  onSaveToLibrary: (device: Device) => void
}

const SIDE_ORDER: PortSide[] = ['top', 'right', 'bottom', 'left']

const SIDE_LABELS: Record<PortSide, string> = {
  top: '上边',
  bottom: '下边',
  left: '左边',
  right: '右边',
}

const ELECTRICAL_TYPE_LABELS: Record<ElectricalType, { zh: string; en: string }> = {
  power_pos: { zh: '电源正极', en: 'Power positive' },
  power_neg: { zh: '电源负极', en: 'Power negative' },
  ac_phase: { zh: '交流相线', en: 'AC phase' },
  ac_neutral: { zh: '交流中性线', en: 'AC neutral' },
  ct_s1: { zh: 'CT S1', en: 'CT S1' },
  ct_s2: { zh: 'CT S2', en: 'CT S2' },
  vt_sec: { zh: 'PT 二次', en: 'PT secondary' },
  coil: { zh: '线圈', en: 'Coil' },
  contact_no: { zh: '常开触点', en: 'NO contact' },
  contact_nc: { zh: '常闭触点', en: 'NC contact' },
  signal_io: { zh: '信号 IO', en: 'Signal I/O' },
  can_h: { zh: 'CAN H', en: 'CAN H' },
  can_l: { zh: 'CAN L', en: 'CAN L' },
  ethercat: { zh: 'EtherCAT', en: 'EtherCAT' },
  rs485: { zh: 'RS485', en: 'RS485' },
  shield: { zh: '屏蔽', en: 'Shield' },
  ground: { zh: '接地', en: 'Ground' },
  terminal: { zh: '端子', en: 'Terminal' },
  generic: { zh: '通用', en: 'Generic' },
}

/** Compact pictograms: each electrical type gets a distinct tiny badge. */
const TYPE_GLYPHS: Record<ElectricalType, { glyph: string; color: string }> = {
  power_pos: { glyph: '+', color: '#dc2626' },
  power_neg: { glyph: '−', color: '#2563eb' },
  ac_phase: { glyph: '~', color: '#b45309' },
  ac_neutral: { glyph: 'N', color: '#1d4ed8' },
  ct_s1: { glyph: 'S1', color: '#7c3aed' },
  ct_s2: { glyph: 'S2', color: '#7c3aed' },
  vt_sec: { glyph: 'PT', color: '#7c3aed' },
  coil: { glyph: '⌁', color: '#0f766e' },
  contact_no: { glyph: 'NO', color: '#16a34a' },
  contact_nc: { glyph: 'NC', color: '#16a34a' },
  signal_io: { glyph: 'IO', color: '#0891b2' },
  can_h: { glyph: 'H', color: '#ea580c' },
  can_l: { glyph: 'L', color: '#ea580c' },
  ethercat: { glyph: 'EC', color: '#9333ea' },
  rs485: { glyph: '485', color: '#0d9488' },
  shield: { glyph: '屏', color: '#64748b' },
  ground: { glyph: '地', color: '#15803d' },
  terminal: { glyph: 'T', color: '#475569' },
  generic: { glyph: '·', color: '#64748b' },
}

function TypeGlyph({ type }: { type: ElectricalType }) {
  const meta = TYPE_GLYPHS[type]
  return (
    <span
      className="generic-type-glyph"
      data-type={type}
      style={{ color: meta.color, borderColor: meta.color }}
      aria-hidden="true"
    >
      {meta.glyph}
    </span>
  )
}

function getPortPercent(offset: number): number {
  return Math.round(offset * 1000) / 10
}

function PortPositionInput({
  port,
  onCommit,
  disabled = false,
}: {
  port: DevicePort
  onCommit: (offset: number) => void
  disabled?: boolean
}) {
  const value = String(getPortPercent(port.offset))
  const [draft, setDraft] = useState<string | null>(null)
  const display = draft ?? value

  const commit = () => {
    const parsed = Number(display)
    if (display.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(null)
      return
    }
    const percent = Math.min(100, Math.max(0, Math.round(parsed * 10) / 10))
    setDraft(null)
    if (percent / 100 !== port.offset) onCommit(percent / 100)
  }

  return (
    <input
      type="number"
      aria-label={localize('位置')}
      disabled={disabled}
      min={0}
      max={100}
      step={1}
      value={display}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        if (event.key === 'Escape') setDraft(null)
      }}
    />
  )
}

export function GenericComponentPanel({
  device,
  onChange,
  onStatusMsg,
  onSaveToLibrary,
}: GenericComponentPanelProps) {
  const { lt, lang, t } = useI18n()
  const [activeSide, setActiveSide] = useState<PortSide>('left')
  const [openTypePortId, setOpenTypePortId] = useState<string | null>(null)
  const [widthDraft, setWidthDraft] = useState<string | null>(null)
  const [heightDraft, setHeightDraft] = useState<string | null>(null)
  const [spacingDraft, setSpacingDraft] = useState<string | null>(null)
  const [fontDraft, setFontDraft] = useState<string | null>(null)
  const deviceLocked = isDeviceLocked(device)
  const minPortSpacing = getGenericMinPortSpacing(device)
  const portFontSize = getGenericPortLabelFontSize(device)
  const widthValue = widthDraft ?? String(device.width)
  const heightValue = heightDraft ?? String(device.height)
  const spacingValue = spacingDraft ?? String(minPortSpacing)
  const fontValue = fontDraft ?? String(portFontSize)
  const visiblePorts = device.ports.filter((port) => port.side === activeSide)
  const sideCounts = Object.fromEntries(
    SIDE_ORDER.map((side) => [side, device.ports.filter((port) => port.side === side).length]),
  ) as Record<PortSide, number>

  const [prevDeviceId, setPrevDeviceId] = useState(device.id)
  if (prevDeviceId !== device.id) {
    setPrevDeviceId(device.id)
    setActiveSide('left')
    setOpenTypePortId(null)
  }

  const commitSize = (axis: 'width' | 'height', raw: string) => {
    if (deviceLocked) {
      setWidthDraft(null)
      setHeightDraft(null)
      return
    }
    const parsed = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setWidthDraft(null)
      setHeightDraft(null)
      return
    }
    const next = resizeGenericComponent(
      device,
      axis === 'width' ? parsed : device.width,
      axis === 'height' ? parsed : device.height,
    )
    setWidthDraft(null)
    setHeightDraft(null)
    if (next.width !== device.width || next.height !== device.height) onChange(next)
  }

  const commitSpacing = (raw: string) => {
    if (deviceLocked) {
      setSpacingDraft(null)
      return
    }
    const parsed = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setSpacingDraft(null)
      return
    }
    const next = Math.round(
      Math.min(
        GENERIC_COMPONENT_MAX_PORT_SPACING,
        Math.max(GENERIC_COMPONENT_MIN_PORT_SPACING, parsed),
      ),
    )
    setSpacingDraft(null)
    if (next === minPortSpacing) return
    if (!canSetGenericMinPortSpacing(device, next)) {
      onStatusMsg(t('generic.spacingCapacityError'))
      return
    }
    onChange(
      enforceGenericPortSpacing({
        ...device,
        meta: { ...device.meta, genericMinPortSpacing: next },
      }),
    )
    onStatusMsg(t('generic.spacingUpdated', { n: next }))
  }

  const commitPortFontSize = (raw: string) => {
    const parsed = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setFontDraft(null)
      return
    }
    const next =
      Math.round(
        Math.min(
          GENERIC_COMPONENT_MAX_PORT_FONT_SIZE,
          Math.max(GENERIC_COMPONENT_MIN_PORT_FONT_SIZE, parsed),
        ) * 2,
      ) / 2
    setFontDraft(null)
    if (next === portFontSize) return
    onChange({ ...device, meta: { ...device.meta, genericPortLabelFontSize: next } })
    onStatusMsg(localize('端口名称字号已统一设为 {n} px', { n: next }))
  }

  const updatePort = (portId: string, changes: Partial<DevicePort>) => {
    const current = device.ports.find((port) => port.id === portId)
    if (!current) return
    if (deviceLocked && (changes.side !== undefined || changes.offset !== undefined)) {
      onStatusMsg(localize('元件已锁定，请先解锁后再调整端口。'))
      return
    }
    if (changes.side && changes.side !== current.side) {
      const targetCount = device.ports.filter(
        (port) => port.id !== portId && port.side === changes.side,
      ).length
      if (targetCount + 1 > getGenericPortCapacity(device, changes.side)) {
        onStatusMsg(t('generic.portCapacityError'))
        return
      }
    }
    const nextChanges = { ...changes }
    if (changes.side !== undefined || changes.offset !== undefined) {
      const nextPorts = device.ports.map((port) =>
        port.id === portId ? { ...port, ...changes } : port,
      )
      const nextPort = nextPorts.find((port) => port.id === portId)
      if (nextPort) {
        nextChanges.offset = getGenericPortOffsetForMove(
          device,
          nextPorts,
          portId,
          changes.offset ?? nextPort.offset,
        )
      }
    }
    onChange({
      ...device,
      ports: device.ports.map((port) => (port.id === portId ? { ...port, ...nextChanges } : port)),
    })
  }

  const addPort = () => {
    if (deviceLocked) {
      onStatusMsg(localize('元件已锁定，请先解锁后再调整端口。'))
      return
    }
    if (!canAddGenericPort(device, activeSide, device.ports)) {
      onStatusMsg(t('generic.portCapacityError'))
      return
    }
    const next = appendGenericPort(device, activeSide)
    const port = next.ports[next.ports.length - 1]
    setOpenTypePortId(null)
    onChange(next)
    onStatusMsg(
      localize('已为 {tag} 添加{side}端口 {port}', {
        tag: device.tag,
        side: localize(SIDE_LABELS[port.side]),
        port: port.label,
      }),
    )
  }

  const removePort = (portId: string) => {
    if (deviceLocked) {
      onStatusMsg(localize('元件已锁定，请先解锁后再调整端口。'))
      return
    }
    const port = device.ports.find((item) => item.id === portId)
    if (openTypePortId === portId) setOpenTypePortId(null)
    onChange({ ...device, ports: device.ports.filter((item) => item.id !== portId) })
    onStatusMsg(
      localize('已移除 {tag} 端口 {port}', {
        tag: device.tag,
        port: port?.label ?? portId,
      }),
    )
  }

  return (
    <details className="field generic-component-panel" open>
      <summary className="generic-component-summary">{lt('通用元件配置')}</summary>
      <button
        type="button"
        className="btn primary generic-save-library"
        disabled={device.ports.length === 0}
        title={device.ports.length === 0 ? t('generic.saveNeedsPort') : t('generic.saveToLibrary')}
        onClick={() => onSaveToLibrary(device)}
      >
        <Save size={13} aria-hidden="true" /> {t('generic.saveToLibrary')}
      </button>
      {device.ports.length === 0 && (
        <div className="generic-component-hint">{t('generic.saveNeedsPort')}</div>
      )}
      <div className="generic-size-grid">
        <label>
          {lt('宽度')}
          <input
            type="number"
            min={GENERIC_COMPONENT_MIN_SIZE}
            max={GENERIC_COMPONENT_MAX_SIZE}
            step={1}
            value={widthValue}
            disabled={deviceLocked}
            onChange={(event) => setWidthDraft(event.target.value)}
            onBlur={(event) => commitSize('width', event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitSize('width', event.currentTarget.value)
            }}
          />
        </label>
        <label>
          {lt('高度')}
          <input
            type="number"
            min={GENERIC_COMPONENT_MIN_SIZE}
            max={GENERIC_COMPONENT_MAX_SIZE}
            step={1}
            value={heightValue}
            disabled={deviceLocked}
            onChange={(event) => setHeightDraft(event.target.value)}
            onBlur={(event) => commitSize('height', event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitSize('height', event.currentTarget.value)
            }}
          />
        </label>
      </div>

      <div className="generic-size-grid generic-style-grid">
        <label className="generic-spacing-field">
          {t('generic.minPortSpacing')}
          <input
            type="number"
            disabled={deviceLocked}
            min={GENERIC_COMPONENT_MIN_PORT_SPACING}
            max={GENERIC_COMPONENT_MAX_PORT_SPACING}
            step={1}
            value={spacingValue}
            onChange={(event) => setSpacingDraft(event.target.value)}
            onBlur={(event) => commitSpacing(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitSpacing(event.currentTarget.value)
            }}
          />
        </label>
        <label className="generic-port-font-field">
          {lt('端口名称字号')}
          <input
            type="number"
            aria-label={lt('端口名称字号')}
            min={GENERIC_COMPONENT_MIN_PORT_FONT_SIZE}
            max={GENERIC_COMPONENT_MAX_PORT_FONT_SIZE}
            step={0.5}
            value={fontValue}
            onChange={(event) => setFontDraft(event.target.value)}
            onBlur={(event) => commitPortFontSize(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitPortFontSize(event.currentTarget.value)
            }}
          />
        </label>
      </div>
      <div className="generic-component-hint">
        {t('generic.minPortSpacingHint', {
          n: minPortSpacing,
          capacity: getGenericPortCapacity(device, activeSide),
        })}
      </div>

      <div className="hint-box generic-component-hint">
        {lt('从端口拖出即可连线；按住 Alt 拖动端口可调整位置，也可在下方精确设置。')}
      </div>
      {deviceLocked && (
        <div className="hint-box generic-component-hint" data-testid="generic-locked-hint">
          {lt('元件已锁定：解锁后可调整尺寸、端口侧别与位置。')}
        </div>
      )}

      <div className="generic-side-tabs" role="tablist" aria-label={lt('端口侧别')}>
        {SIDE_ORDER.map((side) => (
          <button
            key={side}
            type="button"
            role="tab"
            aria-label={lt(SIDE_LABELS[side])}
            aria-selected={activeSide === side}
            className={`generic-side-tab${activeSide === side ? ' is-active' : ''}`}
            onClick={() => {
              setActiveSide(side)
              setOpenTypePortId(null)
            }}
          >
            {lt(SIDE_LABELS[side])}
            <span className="generic-side-count">{sideCounts[side]}</span>
          </button>
        ))}
      </div>

      <div className="generic-port-toolbar">
        <button
          type="button"
          className="btn primary"
          onClick={addPort}
          disabled={deviceLocked || !canAddGenericPort(device, activeSide, device.ports)}
          title={
            canAddGenericPort(device, activeSide, device.ports)
              ? t('generic.addPort')
              : t('generic.portCapacityError')
          }
        >
          <Plus size={13} aria-hidden="true" /> {lt('添加端口')} · {lt(SIDE_LABELS[activeSide])}
        </button>
      </div>

      <div className="generic-port-list">
        {device.ports.length === 0 && (
          <div className="generic-port-empty">{lt('暂无端口，请选择侧别后添加。')}</div>
        )}
        {device.ports.length > 0 && visiblePorts.length === 0 && (
          <div className="generic-port-empty">{lt('当前侧暂无端口，切换上方侧别或点击添加。')}</div>
        )}
        {visiblePorts.map((port) => (
          <div
            className="generic-port-card"
            key={port.id}
            data-port-id={port.id}
            data-side={port.side}
          >
            <div className="generic-port-card-head">
              <span className="generic-port-id">{port.id}</span>
              <input
                className="generic-port-name"
                aria-label={lt('端口名称')}
                value={port.label}
                maxLength={24}
                onChange={(event) => updatePort(port.id, { label: event.target.value })}
              />
              <button
                type="button"
                className="btn icon-only danger"
                title={lt('删除端口')}
                aria-label={lt('删除端口')}
                disabled={deviceLocked}
                onClick={() => removePort(port.id)}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </div>
            <div className="generic-port-controls">
              <select
                className="generic-port-side"
                aria-label={lt('侧别')}
                disabled={deviceLocked}
                value={port.side}
                onChange={(event) => updatePort(port.id, { side: event.target.value as PortSide })}
              >
                {SIDE_ORDER.map((side) => (
                  <option key={side} value={side}>
                    {lt(SIDE_LABELS[side])}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="generic-type-trigger"
                aria-label={lt('电气类型')}
                aria-expanded={openTypePortId === port.id}
                aria-haspopup="listbox"
                data-electrical-type={port.electricalType}
                title={`${lt('电气类型')}：${ELECTRICAL_TYPE_LABELS[port.electricalType][lang]}`}
                onClick={() =>
                  setOpenTypePortId((current) => (current === port.id ? null : port.id))
                }
              >
                <TypeGlyph type={port.electricalType} />
                <span className="generic-type-label">
                  {ELECTRICAL_TYPE_LABELS[port.electricalType][lang]}
                </span>
                <ChevronDown size={10} aria-hidden="true" />
              </button>
              <label className="generic-port-position">
                <span className="sr-only">{lt('位置')}</span>
                <input
                  type="range"
                  aria-label={lt('位置')}
                  disabled={deviceLocked}
                  min={0}
                  max={100}
                  step={0.1}
                  value={getPortPercent(port.offset)}
                  onChange={(event) =>
                    updatePort(port.id, { offset: Number(event.target.value) / 100 })
                  }
                />
                <span className="generic-port-range-row">
                  <PortPositionInput
                    port={port}
                    disabled={deviceLocked}
                    onCommit={(offset) => updatePort(port.id, { offset })}
                  />
                  <span className="generic-port-percent">%</span>
                </span>
              </label>
            </div>
            {openTypePortId === port.id && (
              <div className="generic-type-palette" role="listbox" aria-label={lt('电气类型')}>
                {(Object.keys(ELECTRICAL_TYPE_LABELS) as ElectricalType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    role="option"
                    aria-selected={port.electricalType === type}
                    aria-label={ELECTRICAL_TYPE_LABELS[type][lang]}
                    title={ELECTRICAL_TYPE_LABELS[type][lang]}
                    className={`generic-type-option${
                      port.electricalType === type ? ' is-active' : ''
                    }`}
                    onClick={() => {
                      updatePort(port.id, { electricalType: type })
                      setOpenTypePortId(null)
                    }}
                  >
                    <TypeGlyph type={type} />
                    <span>{ELECTRICAL_TYPE_LABELS[type][lang]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        className="btn generic-port-distribute"
        disabled={deviceLocked || device.ports.length === 0}
        onClick={() => {
          if (deviceLocked) return
          onChange({ ...device, ports: distributeGenericPorts(device.ports, device) })
          onStatusMsg(localize('已按侧别均分 {tag} 的端口', { tag: device.tag }))
        }}
      >
        {lt('按侧均分端口')}
      </button>
    </details>
  )
}

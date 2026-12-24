import { useEffect, useState } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import type { Device, DevicePort, ElectricalType, PortSide } from '@elecanvs/ir'
import { isDeviceLocked } from '../../deviceLock.js'
import {
  canAddGenericPort,
  canSetGenericMinPortSpacing,
  createGenericPort,
  distributeGenericPorts,
  enforceGenericPortSpacing,
  GENERIC_COMPONENT_MAX_PORT_SPACING,
  GENERIC_COMPONENT_MAX_SIZE,
  GENERIC_COMPONENT_MIN_PORT_SPACING,
  GENERIC_COMPONENT_MIN_SIZE,
  getGenericMinPortSpacing,
  getGenericPortCapacity,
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

function getPortPercent(offset: number): number {
  return Math.round(offset * 1000) / 10
}

function PortPositionInput({
  port,
  onCommit,
}: {
  port: DevicePort
  onCommit: (offset: number) => void
}) {
  const value = String(getPortPercent(port.offset))
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const commit = () => {
    const parsed = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(value)
      return
    }
    const percent = Math.min(100, Math.max(0, Math.round(parsed * 10) / 10))
    setDraft(String(percent))
    if (percent / 100 !== port.offset) onCommit(percent / 100)
  }

  return (
    <input
      type="number"
      min={0}
      max={100}
      step={1}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        if (event.key === 'Escape') setDraft(value)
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
  const [newPortSide, setNewPortSide] = useState<PortSide>('left')
  const [widthDraft, setWidthDraft] = useState(String(device.width))
  const [heightDraft, setHeightDraft] = useState(String(device.height))
  const deviceLocked = isDeviceLocked(device)
  const minPortSpacing = getGenericMinPortSpacing(device)
  const [spacingDraft, setSpacingDraft] = useState(String(minPortSpacing))

  useEffect(() => {
    setWidthDraft(String(device.width))
  }, [device.width])

  useEffect(() => {
    setHeightDraft(String(device.height))
  }, [device.height])

  useEffect(() => {
    setSpacingDraft(String(minPortSpacing))
  }, [minPortSpacing])

  const commitSize = (axis: 'width' | 'height', raw: string) => {
    if (deviceLocked) {
      setWidthDraft(String(device.width))
      setHeightDraft(String(device.height))
      return
    }
    const parsed = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setWidthDraft(String(device.width))
      setHeightDraft(String(device.height))
      return
    }
    const next = resizeGenericComponent(
      device,
      axis === 'width' ? parsed : device.width,
      axis === 'height' ? parsed : device.height,
    )
    setWidthDraft(String(next.width))
    setHeightDraft(String(next.height))
    if (next.width !== device.width || next.height !== device.height) onChange(next)
  }

  const commitSpacing = (raw: string) => {
    const parsed = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setSpacingDraft(String(minPortSpacing))
      return
    }
    const next = Math.round(
      Math.min(
        GENERIC_COMPONENT_MAX_PORT_SPACING,
        Math.max(GENERIC_COMPONENT_MIN_PORT_SPACING, parsed),
      ),
    )
    setSpacingDraft(String(next))
    if (next === minPortSpacing) return
    if (!canSetGenericMinPortSpacing(device, next)) {
      setSpacingDraft(String(minPortSpacing))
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

  const updatePort = (portId: string, changes: Partial<DevicePort>) => {
    const current = device.ports.find((port) => port.id === portId)
    if (!current) return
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
    if (!canAddGenericPort(device, newPortSide, device.ports)) {
      onStatusMsg(t('generic.portCapacityError'))
      return
    }
    const port = createGenericPort(newPortSide, device.ports, device)
    const nextPorts = [...device.ports, port]
    const enforcedPorts = enforceGenericPortSpacing({ ...device, ports: nextPorts }).ports
    const sideOffsets = new Map(
      enforcedPorts
        .filter((item) => item.side === newPortSide)
        .map((item) => [item.id, item.offset]),
    )
    onChange({
      ...device,
      ports: nextPorts.map((item) =>
        item.side === newPortSide
          ? { ...item, offset: sideOffsets.get(item.id) ?? item.offset }
          : item,
      ),
    })
    onStatusMsg(
      localize('已为 {tag} 添加{side}端口 {port}', {
        tag: device.tag,
        side: localize(SIDE_LABELS[port.side]),
        port: port.label,
      }),
    )
  }

  const removePort = (portId: string) => {
    const port = device.ports.find((item) => item.id === portId)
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
        <Save size={13} /> {t('generic.saveToLibrary')}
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
            value={widthDraft}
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
            value={heightDraft}
            disabled={deviceLocked}
            onChange={(event) => setHeightDraft(event.target.value)}
            onBlur={(event) => commitSize('height', event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitSize('height', event.currentTarget.value)
            }}
          />
        </label>
      </div>

      <label className="generic-spacing-field">
        {t('generic.minPortSpacing')}
        <input
          type="number"
          min={GENERIC_COMPONENT_MIN_PORT_SPACING}
          max={GENERIC_COMPONENT_MAX_PORT_SPACING}
          step={1}
          value={spacingDraft}
          onChange={(event) => setSpacingDraft(event.target.value)}
          onBlur={(event) => commitSpacing(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitSpacing(event.currentTarget.value)
          }}
        />
      </label>
      <div className="generic-component-hint">
        {t('generic.minPortSpacingHint', {
          n: minPortSpacing,
          capacity: getGenericPortCapacity(device, newPortSide),
        })}
      </div>

      <div className="hint-box generic-component-hint">
        {lt('从端口拖出即可连线；按住 Alt 拖动端口可调整位置，也可在下方精确设置。')}
      </div>

      <div className="generic-port-toolbar">
        <select
          aria-label={lt('新端口侧别')}
          value={newPortSide}
          onChange={(event) => setNewPortSide(event.target.value as PortSide)}
        >
          {(Object.keys(SIDE_LABELS) as PortSide[]).map((side) => (
            <option key={side} value={side}>
              {lt(SIDE_LABELS[side])}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn primary"
          onClick={addPort}
          disabled={!canAddGenericPort(device, newPortSide, device.ports)}
          title={
            canAddGenericPort(device, newPortSide, device.ports)
              ? t('generic.addPort')
              : t('generic.portCapacityError')
          }
        >
          <Plus size={13} /> {lt('添加端口')}
        </button>
      </div>

      <div className="generic-port-list">
        {device.ports.length === 0 && (
          <div className="generic-port-empty">{lt('暂无端口，请选择侧别后添加。')}</div>
        )}
        {device.ports.map((port) => (
          <div className="generic-port-card" key={port.id}>
            <div className="generic-port-card-head">
              <span>
                {port.id} · {lt(SIDE_LABELS[port.side])}
              </span>
              <button
                type="button"
                className="btn icon-only danger"
                title={lt('删除端口')}
                onClick={() => removePort(port.id)}
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div className="generic-port-field-grid">
              <label>
                {lt('侧别')}
                <select
                  value={port.side}
                  onChange={(event) =>
                    updatePort(port.id, { side: event.target.value as PortSide })
                  }
                >
                  {(Object.keys(SIDE_LABELS) as PortSide[]).map((side) => (
                    <option key={side} value={side}>
                      {lt(SIDE_LABELS[side])}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {lt('端口名称')}
                <input
                  value={port.label}
                  maxLength={24}
                  onChange={(event) => updatePort(port.id, { label: event.target.value })}
                />
              </label>
            </div>
            <label className="generic-port-electrical-type">
              {lt('电气类型')}
              <select
                value={port.electricalType}
                onChange={(event) =>
                  updatePort(port.id, { electricalType: event.target.value as ElectricalType })
                }
              >
                {(Object.keys(ELECTRICAL_TYPE_LABELS) as ElectricalType[]).map((type) => (
                  <option key={type} value={type}>
                    {ELECTRICAL_TYPE_LABELS[type][lang]}
                  </option>
                ))}
              </select>
            </label>
            <label className="generic-port-position">
              <span>
                {lt('位置')} {getPortPercent(port.offset)}%
              </span>
              <div className="generic-port-range-row">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.1}
                  value={getPortPercent(port.offset)}
                  onChange={(event) =>
                    updatePort(port.id, { offset: Number(event.target.value) / 100 })
                  }
                />
                <PortPositionInput
                  port={port}
                  onCommit={(offset) => updatePort(port.id, { offset })}
                />
              </div>
            </label>
          </div>
        ))}
      </div>

      <button
        type="button"
        className="btn generic-port-distribute"
        disabled={device.ports.length === 0}
        onClick={() => {
          onChange({ ...device, ports: distributeGenericPorts(device.ports, device) })
          onStatusMsg(localize('已按侧别均分 {tag} 的端口', { tag: device.tag }))
        }}
      >
        {lt('按侧均分端口')}
      </button>
    </details>
  )
}

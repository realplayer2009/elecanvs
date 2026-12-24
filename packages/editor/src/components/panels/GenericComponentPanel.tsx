import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Device, DevicePort, PortSide } from '@elecanvs/ir'
import {
  createGenericPort,
  distributeGenericPorts,
  GENERIC_COMPONENT_MAX_SIZE,
  GENERIC_COMPONENT_MIN_SIZE,
  resizeGenericComponent,
} from '../../genericComponent.js'
import { localize, useI18n } from '../../i18n.js'

interface GenericComponentPanelProps {
  device: Device
  onChange: (device: Device) => void
  onStatusMsg: (message: string) => void
}

const SIDE_LABELS: Record<PortSide, string> = {
  top: '上边',
  bottom: '下边',
  left: '左边',
  right: '右边',
}

export function GenericComponentPanel({
  device,
  onChange,
  onStatusMsg,
}: GenericComponentPanelProps) {
  const { lt } = useI18n()
  const [newPortSide, setNewPortSide] = useState<PortSide>('left')

  const updatePort = (portId: string, changes: Partial<DevicePort>) => {
    onChange({
      ...device,
      ports: device.ports.map((port) => (port.id === portId ? { ...port, ...changes } : port)),
    })
  }

  const addPort = () => {
    const port = createGenericPort(newPortSide, device.ports)
    onChange({ ...device, ports: [...device.ports, port] })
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
      <div className="generic-size-grid">
        <label>
          {lt('宽度')}
          <input
            type="number"
            min={GENERIC_COMPONENT_MIN_SIZE}
            max={GENERIC_COMPONENT_MAX_SIZE}
            step={1}
            value={device.width}
            onChange={(event) =>
              onChange(resizeGenericComponent(device, Number(event.target.value), device.height))
            }
          />
        </label>
        <label>
          {lt('高度')}
          <input
            type="number"
            min={GENERIC_COMPONENT_MIN_SIZE}
            max={GENERIC_COMPONENT_MAX_SIZE}
            step={1}
            value={device.height}
            onChange={(event) =>
              onChange(resizeGenericComponent(device, device.width, Number(event.target.value)))
            }
          />
        </label>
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
        <button type="button" className="btn primary" onClick={addPort}>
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
            <label className="generic-port-position">
              <span>
                {lt('位置')} {Math.round(port.offset * 100)}%
              </span>
              <div className="generic-port-range-row">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(port.offset * 100)}
                  onChange={(event) =>
                    updatePort(port.id, { offset: Number(event.target.value) / 100 })
                  }
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(port.offset * 100)}
                  onChange={(event) =>
                    updatePort(port.id, {
                      offset: Math.min(1, Math.max(0, Number(event.target.value) / 100)),
                    })
                  }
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
          onChange({ ...device, ports: distributeGenericPorts(device.ports) })
          onStatusMsg(localize('已按侧别均分 {tag} 的端口', { tag: device.tag }))
        }}
      >
        {lt('按侧均分端口')}
      </button>
    </details>
  )
}

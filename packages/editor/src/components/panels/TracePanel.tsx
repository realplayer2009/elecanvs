import type { Device, TraceResult } from '@elecanvs/ir'
import { Route } from 'lucide-react'
import { useI18n } from '../../i18n.js'

interface TracePanelProps {
  devices: Device[]
  traceFrom: string
  traceTo: string
  traceResult: TraceResult | null
  onChangeFrom: (value: string) => void
  onChangeTo: (value: string) => void
  onRunTrace: () => void
  onClearTrace: () => void
}

export function TracePanel({
  devices,
  traceFrom,
  traceTo,
  traceResult,
  onChangeFrom,
  onChangeTo,
  onRunTrace,
  onClearTrace,
}: TracePanelProps) {
  const { lt } = useI18n()
  return (
    <div>
      <div className="field">
        <label>{lt('起始设备（位号或 ID）')}</label>
        <select value={traceFrom} onChange={(e) => onChangeFrom(e.target.value)}>
          <option value="">{lt('选择设备...')}</option>
          {devices.map((d) => (
            <option key={d.id} value={d.tag}>
              {d.tag} — {d.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>{lt('目标设备（留空则追踪整个连通回路）')}</label>
        <select value={traceTo} onChange={(e) => onChangeTo(e.target.value)}>
          <option value="">{lt('（整个回路）')}</option>
          {devices.map((d) => (
            <option key={d.id} value={d.tag}>
              {d.tag} — {d.name}
            </option>
          ))}
        </select>
      </div>
      <div className="btn-row" style={{ marginBottom: 10 }}>
        <button className="btn primary" onClick={onRunTrace}>
          <Route size={13} /> {lt('开始追踪')}
        </button>
        <button className="btn" onClick={onClearTrace}>
          {lt('清除高亮')}
        </button>
      </div>
      {traceResult && (
        <div className="hint-box">
          <strong>{traceResult.summary}</strong>
          <br />
          <br />
          {traceResult.hops.map((h, i) => (
            <div key={i}>
              {i === 0 ? lt('起点') : `→ [${h.wireLabel ?? h.wireId}]`}{' '}
              <strong>{h.deviceTag}</strong>.{h.portId}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

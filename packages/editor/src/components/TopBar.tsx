import {
  Download,
  LayoutGrid,
  Maximize2,
  Redo2,
  Undo2,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { RouteMode, SampleKey } from '../constants.js'

interface TopBarProps {
  sampleKey: SampleKey
  routeMode: RouteMode
  canUndo: boolean
  canRedo: boolean
  onSwitchSample: (key: SampleKey) => void
  onChangeRouteMode: (mode: RouteMode) => void
  onUndo: () => void
  onRedo: () => void
  onAutoLayout: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomToFit: () => void
  onExportSvg: () => void
}

export function TopBar({
  sampleKey,
  routeMode,
  canUndo,
  canRedo,
  onSwitchSample,
  onChangeRouteMode,
  onUndo,
  onRedo,
  onAutoLayout,
  onZoomIn,
  onZoomOut,
  onZoomToFit,
  onExportSvg,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <Zap size={18} color="#38bdf8" />
        <span>elecanvs</span>
        <span className="brand-badge">dsh · MIT</span>
      </div>

      <div className="toolbar-group">
        <select
          className="toolbar-select"
          value={sampleKey}
          onChange={(e) => onSwitchSample(e.target.value as SampleKey)}
        >
          <option value="10kv">示例：10kV 二次分合闸与 CT 回路</option>
          <option value="cabinet">示例：柜内端子接线图（GB/T 4728）</option>
          <option value="robotics">示例：机器人内部线束（24V/急停/CAN）</option>
        </select>

        <select
          className="toolbar-select"
          value={routeMode}
          onChange={(e) => onChangeRouteMode(e.target.value as RouteMode)}
          title="走线算法"
        >
          <option value="manhattan">避障正交 (Manhattan)</option>
          <option value="orth">标准正交 (Orth)</option>
          <option value="er">ER 折线</option>
        </select>
      </div>

      <div className="toolbar-group">
        <button className="tb-btn" onClick={onUndo} disabled={!canUndo} title="撤销">
          <Undo2 size={14} />
        </button>
        <button className="tb-btn" onClick={onRedo} disabled={!canRedo} title="重做">
          <Redo2 size={14} />
        </button>
        <button className="tb-btn" onClick={onAutoLayout} title="ELK 自动正交布局">
          <LayoutGrid size={14} /> 自动布局
        </button>
        <button className="tb-btn" onClick={onZoomIn} title="放大">
          <ZoomIn size={14} />
        </button>
        <button className="tb-btn" onClick={onZoomOut} title="缩小">
          <ZoomOut size={14} />
        </button>
        <button className="tb-btn" onClick={onZoomToFit} title="适配画布">
          <Maximize2 size={14} />
        </button>
        <button className="tb-btn primary" onClick={onExportSvg}>
          <Download size={14} /> 导出 SVG
        </button>
      </div>
    </header>
  )
}

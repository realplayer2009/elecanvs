import { useRef, useState } from 'react'
import {
  Download,
  FilePlus2,
  ImageDown,
  LayoutGrid,
  Maximize2,
  Redo2,
  Undo2,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { DocumentSourceKey, RouteMode, SampleKey } from '../constants.js'

interface TopBarProps {
  sampleKey: DocumentSourceKey
  docTitle: string
  routeMode: RouteMode
  canUndo: boolean
  canRedo: boolean
  onNewCanvas: () => void
  onRenameDocument: (title: string) => void
  onSwitchSample: (key: SampleKey) => void
  onChangeRouteMode: (mode: RouteMode) => void
  onUndo: () => void
  onRedo: () => void
  onAutoLayout: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomToFit: () => void
  onExportSvg: () => void
  onExportPng: () => void
}

export function TopBar({
  sampleKey,
  docTitle,
  routeMode,
  canUndo,
  canRedo,
  onNewCanvas,
  onRenameDocument,
  onSwitchSample,
  onChangeRouteMode,
  onUndo,
  onRedo,
  onAutoLayout,
  onZoomIn,
  onZoomOut,
  onZoomToFit,
  onExportSvg,
  onExportPng,
}: TopBarProps) {
  const [titleDraft, setTitleDraft] = useState(docTitle)
  const [prevDocTitle, setPrevDocTitle] = useState(docTitle)
  const skipBlurCommitRef = useRef(false)

  if (prevDocTitle !== docTitle) {
    setPrevDocTitle(docTitle)
    setTitleDraft(docTitle)
  }

  const commitTitle = () => {
    const trimmed = titleDraft.trim()
    if (!trimmed) {
      setTitleDraft(docTitle)
      return
    }
    setTitleDraft(trimmed)
    if (trimmed !== docTitle) {
      onRenameDocument(trimmed)
    }
  }

  return (
    <header className="topbar">
      <div className="brand">
        <Zap size={18} color="#38bdf8" />
        <span>elecanvs</span>
        <span className="brand-badge">dsh · MIT</span>
      </div>

      <div className="toolbar-group toolbar-main">
        <button className="tb-btn" onClick={onNewCanvas} title="新建空白画布">
          <FilePlus2 size={14} />
          <span>新建</span>
        </button>

        <input
          type="text"
          className="topbar-title-input"
          aria-label="图纸名称"
          title="编辑图纸名称"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false
              return
            }
            commitTitle()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              skipBlurCommitRef.current = true
              setTitleDraft(docTitle)
              e.currentTarget.blur()
            }
          }}
        />

        <select
          className="toolbar-select sample-select"
          value={sampleKey}
          aria-label="选择图纸来源"
          onChange={(e) => {
            const val = e.target.value as DocumentSourceKey
            if (val !== 'custom') onSwitchSample(val)
          }}
        >
          {sampleKey === 'custom' && <option value="custom">当前：{docTitle}</option>}
          <option value="10kv">示例：10kV 二次分合闸与 CT 回路</option>
          <option value="cabinet">示例：柜内端子接线图（GB/T 4728）</option>
          <option value="robotics">示例：机器人内部线束（24V/急停/CAN）</option>
        </select>

        <select
          className="toolbar-select route-select"
          value={routeMode}
          onChange={(e) => onChangeRouteMode(e.target.value as RouteMode)}
          title="走线算法"
        >
          <option value="manhattan">避障正交 (Manhattan)</option>
          <option value="orth">标准正交 (Orth)</option>
          <option value="er">ER 折线</option>
        </select>
      </div>

      <div className="toolbar-group toolbar-actions">
        <button className="tb-btn icon-only" onClick={onUndo} disabled={!canUndo} title="撤销">
          <Undo2 size={14} />
        </button>
        <button className="tb-btn icon-only" onClick={onRedo} disabled={!canRedo} title="重做">
          <Redo2 size={14} />
        </button>
        <button className="tb-btn" onClick={onAutoLayout} title="ELK 自动正交布局">
          <LayoutGrid size={14} />
          <span>布局</span>
        </button>
        <button className="tb-btn icon-only" onClick={onZoomIn} title="放大">
          <ZoomIn size={14} />
        </button>
        <button className="tb-btn icon-only" onClick={onZoomOut} title="缩小">
          <ZoomOut size={14} />
        </button>
        <button className="tb-btn icon-only" onClick={onZoomToFit} title="适配画布">
          <Maximize2 size={14} />
        </button>
        <button className="tb-btn primary" onClick={onExportSvg} title="导出 SVG">
          <Download size={14} />
          <span>SVG</span>
        </button>
        <button className="tb-btn primary" onClick={onExportPng} title="导出 PNG">
          <ImageDown size={14} />
          <span>PNG</span>
        </button>
      </div>
    </header>
  )
}

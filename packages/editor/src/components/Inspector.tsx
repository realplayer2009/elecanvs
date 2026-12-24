import type {
  CrossSheetReference,
  Device,
  DocumentSummary,
  ElecanvsDocument,
  ErcIssue,
  GroupBox,
  PowerBus,
  Sheet,
  TraceResult,
  Wire,
} from '@elecanvs/ir'
import type {
  TerminalCheckIssue,
  TerminalStripSummary,
  TerminalStripView,
} from '@elecanvs/terminal-plugin'
import type { HighlightedTerminalUnit, RouteMode, TabKey } from '../constants.js'
import { PropsPanel } from './panels/PropsPanel.js'
import { TracePanel } from './panels/TracePanel.js'
import { ErcPanel } from './panels/ErcPanel.js'
import { TerminalPanel } from './panels/TerminalPanel.js'
import { AiPatchPanel } from './panels/AiPatchPanel.js'
import { IoPanel } from './panels/IoPanel.js'

interface InspectorProps {
  activeTab: TabKey
  onChangeTab: (tab: TabKey) => void
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  sheets: Sheet[]
  summary: DocumentSummary
  routeMode: RouteMode
  selectedDevice: Device | undefined
  selectedGroup: GroupBox | undefined
  selectedReference: CrossSheetReference | undefined
  selectedPowerBus: PowerBus | undefined
  selectedWire: Wire | undefined
  ercIssues: ErcIssue[]
  ercErrorCount: number
  ercWarnCount: number
  terminalStrips: TerminalStripSummary[]
  activeStripTag: string
  activeStripView: TerminalStripView | null
  activeStripDevice: Device | undefined
  terminalIssues: TerminalCheckIssue[]
  highlightedTerminalUnit: HighlightedTerminalUnit | null
  traceFrom: string
  traceTo: string
  traceResult: TraceResult | null
  patchJson: string
  patchMsg: string
  previewDoc: ElecanvsDocument | null
  onCommitDoc: (next: ElecanvsDocument) => void
  onUpdateBaseDoc: (updater: (current: ElecanvsDocument) => ElecanvsDocument) => void
  onDeleteSelected: () => void
  onTraceFromDevice: (device: Device) => void
  onJumpToSheet: (
    targetSheetId: string,
    opts?: { focusCellId?: string; status?: string },
  ) => boolean
  onChangeTraceFrom: (value: string) => void
  onChangeTraceTo: (value: string) => void
  onRunTrace: () => void
  onClearTrace: () => void
  onFocusIssue: (deviceIds: string[], wireIds: string[]) => void
  onSelectStripTag: (tag: string) => void
  onHighlightUnit: (unit: HighlightedTerminalUnit | null) => void
  onSelectNode: (nodeId: string) => void
  onEnsureNodeVisible: (deviceId: string) => void
  onEnsureNodeInArea: (deviceId: string) => void
  onChangePatchJson: (value: string) => void
  onChangePatchMsg: (value: string) => void
  onPreviewPatch: () => void
  onApplyPreview: () => void
  onRejectPreview: () => void
  onImportDocument: (imported: ElecanvsDocument) => void
  onStatusMsg: (msg: string) => void
}

export function Inspector(props: InspectorProps) {
  const { activeTab, onChangeTab, ercIssues, terminalStrips } = props

  return (
    <aside className="inspector">
      <div className="tab-bar">
        <button
          className={`tab-btn ${activeTab === 'props' ? 'active' : ''}`}
          onClick={() => onChangeTab('props')}
        >
          属性
        </button>
        <button
          className={`tab-btn ${activeTab === 'trace' ? 'active' : ''}`}
          onClick={() => onChangeTab('trace')}
        >
          追踪
        </button>
        <button
          className={`tab-btn ${activeTab === 'erc' ? 'active' : ''}`}
          onClick={() => onChangeTab('erc')}
        >
          ERC {ercIssues.length > 0 ? `(${ercIssues.length})` : ''}
        </button>
        <button
          className={`tab-btn ${activeTab === 'terminal' ? 'active' : ''}`}
          onClick={() => onChangeTab('terminal')}
        >
          端子排 {terminalStrips.length > 0 ? `(${terminalStrips.length})` : ''}
        </button>
        <button
          className={`tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => onChangeTab('ai')}
        >
          AI 补丁
        </button>
        <button
          className={`tab-btn ${activeTab === 'io' ? 'active' : ''}`}
          onClick={() => onChangeTab('io')}
        >
          导入导出
        </button>
      </div>

      <div className="inspector-body">
        {activeTab === 'props' && (
          <PropsPanel
            doc={props.doc}
            effectiveDoc={props.effectiveDoc}
            sheets={props.sheets}
            summary={props.summary}
            routeMode={props.routeMode}
            selectedDevice={props.selectedDevice}
            selectedGroup={props.selectedGroup}
            selectedReference={props.selectedReference}
            selectedPowerBus={props.selectedPowerBus}
            selectedWire={props.selectedWire}
            onCommitDoc={props.onCommitDoc}
            onUpdateBaseDoc={props.onUpdateBaseDoc}
            onDeleteSelected={props.onDeleteSelected}
            onTraceFromDevice={props.onTraceFromDevice}
            onJumpToSheet={props.onJumpToSheet}
            onStatusMsg={props.onStatusMsg}
          />
        )}

        {activeTab === 'trace' && (
          <TracePanel
            devices={props.effectiveDoc.devices}
            traceFrom={props.traceFrom}
            traceTo={props.traceTo}
            traceResult={props.traceResult}
            onChangeFrom={props.onChangeTraceFrom}
            onChangeTo={props.onChangeTraceTo}
            onRunTrace={props.onRunTrace}
            onClearTrace={props.onClearTrace}
          />
        )}

        {activeTab === 'erc' && (
          <ErcPanel
            ercIssues={props.ercIssues}
            ercErrorCount={props.ercErrorCount}
            ercWarnCount={props.ercWarnCount}
            onFocusIssue={props.onFocusIssue}
          />
        )}

        {activeTab === 'terminal' && (
          <TerminalPanel
            doc={props.doc}
            terminalStrips={props.terminalStrips}
            activeStripTag={props.activeStripTag}
            activeStripView={props.activeStripView}
            activeStripDevice={props.activeStripDevice}
            terminalIssues={props.terminalIssues}
            highlightedTerminalUnit={props.highlightedTerminalUnit}
            onCommitDoc={props.onCommitDoc}
            onSelectStripTag={props.onSelectStripTag}
            onHighlightUnit={props.onHighlightUnit}
            onSelectNode={props.onSelectNode}
            onFocusIssue={props.onFocusIssue}
            onEnsureNodeVisible={props.onEnsureNodeVisible}
            onEnsureNodeInArea={props.onEnsureNodeInArea}
            onStatusMsg={props.onStatusMsg}
          />
        )}

        {activeTab === 'ai' && (
          <AiPatchPanel
            patchJson={props.patchJson}
            patchMsg={props.patchMsg}
            previewDoc={props.previewDoc}
            onChangePatchJson={props.onChangePatchJson}
            onChangePatchMsg={props.onChangePatchMsg}
            onPreviewPatch={props.onPreviewPatch}
            onApplyPreview={props.onApplyPreview}
            onRejectPreview={props.onRejectPreview}
          />
        )}

        {activeTab === 'io' && (
          <IoPanel
            doc={props.doc}
            effectiveDoc={props.effectiveDoc}
            onImportDocument={props.onImportDocument}
            onStatusMsg={props.onStatusMsg}
          />
        )}
      </div>
    </aside>
  )
}

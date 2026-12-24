import type {
  CrossSheetReference,
  ElecanvsProjectPackage,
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
import { useI18n } from '../i18n.js'

interface InspectorProps {
  activeTab: TabKey
  onChangeTab: (tab: TabKey) => void
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  sheets: Sheet[]
  activeSheetId: string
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
  onDuplicateSheet: (sheetId: string) => void
  onReorderSheet: (sheetId: string, toIndex: number) => void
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
  onSaveGenericComponent: (device: Device) => void
  onEnterSubdiagram?: (sheetId: string) => void
  onWrapAsSubdiagram?: (deviceId: string) => void
  onExportBookletPdf?: () => void
  onImportProject?: (project: ElecanvsProjectPackage) => void
  onSaveProject?: () => void
}

export function Inspector(props: InspectorProps) {
  const { activeTab, onChangeTab, ercIssues, terminalStrips } = props
  const { t, lt } = useI18n()
  const ercProblemCount = ercIssues.filter(
    (issue) => issue.severity === 'error' || issue.severity === 'warning',
  ).length
  const ercInfoCount = ercIssues.filter((issue) => issue.severity === 'info').length
  const ercTabLabel = ercProblemCount > 0 ? `${t('tab.erc')} (${ercProblemCount})` : t('tab.erc')
  const ercTabTitle =
    ercInfoCount > 0
      ? lt('ERC：{problems} 个错误/告警，{info} 条提示（共 {total} 条）', {
          problems: ercProblemCount,
          info: ercInfoCount,
          total: ercIssues.length,
        })
      : undefined

  return (
    <aside className="inspector" aria-label={t('inspector.aria')}>
      <div className="tab-bar">
        <button
          className={`tab-btn ${activeTab === 'props' ? 'active' : ''}`}
          onClick={() => onChangeTab('props')}
        >
          {t('tab.props')}
        </button>
        <button
          className={`tab-btn ${activeTab === 'trace' ? 'active' : ''}`}
          onClick={() => onChangeTab('trace')}
        >
          {t('tab.trace')}
        </button>
        <button
          className={`tab-btn ${activeTab === 'erc' ? 'active' : ''}`}
          onClick={() => onChangeTab('erc')}
          title={ercTabTitle}
          aria-label={ercTabTitle}
        >
          {ercTabLabel}
        </button>
        <button
          className={`tab-btn ${activeTab === 'terminal' ? 'active' : ''}`}
          onClick={() => onChangeTab('terminal')}
        >
          {t('tab.terminal')} {terminalStrips.length > 0 ? `(${terminalStrips.length})` : ''}
        </button>
        <button
          className={`tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => onChangeTab('ai')}
        >
          {t('tab.ai')}
        </button>
        <button
          className={`tab-btn ${activeTab === 'io' ? 'active' : ''}`}
          onClick={() => onChangeTab('io')}
        >
          {t('tab.io')}
        </button>
      </div>

      <div className="inspector-body">
        {activeTab === 'props' && (
          <PropsPanel
            doc={props.doc}
            effectiveDoc={props.effectiveDoc}
            sheets={props.sheets}
            activeSheetId={props.activeSheetId}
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
            onDuplicateSheet={props.onDuplicateSheet}
            onReorderSheet={props.onReorderSheet}
            onStatusMsg={props.onStatusMsg}
            onSaveGenericComponent={props.onSaveGenericComponent}
            onEnterSubdiagram={props.onEnterSubdiagram}
            onWrapAsSubdiagram={props.onWrapAsSubdiagram}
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
            onExportBookletPdf={props.onExportBookletPdf}
            onImportProject={props.onImportProject}
            onSaveProject={props.onSaveProject}
          />
        )}
      </div>
    </aside>
  )
}

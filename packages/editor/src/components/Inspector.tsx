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
import type { SymbolDefinition } from '@elecanvs/symbols'
import {
  ArrowDownUp,
  CircuitBoard,
  ListOrdered,
  Settings2,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from 'lucide-react'
import type { HighlightedTerminalUnit, RouteMode, TabKey } from '../constants.js'
import { PropsPanel } from './panels/PropsPanel.js'
import { TracePanel } from './panels/TracePanel.js'
import { ErcPanel } from './panels/ErcPanel.js'
import { TerminalPanel } from './panels/TerminalPanel.js'
import { RelayStripPanel } from './panels/RelayStripPanel.js'
import { AiPatchPanel } from './panels/AiPatchPanel.js'
import { IoPanel } from './panels/IoPanel.js'
import { useI18n } from '../i18n.js'
import type { EditorDocumentCommand } from '../editorCommands.js'
import './Inspector.css'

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
  relayStrips: Device[]
  activeRelayDevice: Device | undefined
  terminalIssues: TerminalCheckIssue[]
  highlightedTerminalUnit: HighlightedTerminalUnit | null
  traceFrom: string
  traceTo: string
  traceResult: TraceResult | null
  patchJson: string
  patchMsg: string
  previewDoc: ElecanvsDocument | null
  onCommand: (command: EditorDocumentCommand) => void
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
  onSelectRelayTag: (tag: string) => void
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
  onCreateSubsheetView?: (deviceId: string) => void
  onEnsureSubsheetInterfaces?: (deviceId: string) => void
  onConvertSubsheetViewToComponent?: (deviceId: string) => void
  onExportBookletPdf?: () => void
  onExportSheetGraphics?: (format: 'svg' | 'pdf', sheetId: string) => void | Promise<void>
  onImportProject?: (project: ElecanvsProjectPackage) => void
  onSaveProject?: () => void
  onOpenLocalFolder?: () => void
  onSaveLocalFolder?: () => void
  localProjectDirName?: string
  localProjectBusy?: boolean
  localFolderSupported?: boolean
  desktopLibrary?: import('../desktopLibrary.js').DesktopLibraryInfo | null
  onOpenDesktopProject?: (folder: string) => void
  onRefreshDesktopLibrary?: () => void
  /** Resolves built-in and custom symbols so the property panel can tell which carry body text. */
  resolveSymbol?: (symbolId: string) => SymbolDefinition | undefined
}

export function Inspector(props: InspectorProps) {
  const { activeTab, onChangeTab, ercIssues, terminalStrips } = props
  const { t, lt } = useI18n()
  const ercProblemCount = ercIssues.filter(
    (issue) => issue.severity === 'error' || issue.severity === 'warning',
  ).length
  const ercInfoCount = ercIssues.filter((issue) => issue.severity === 'info').length
  const ercTabTitle =
    ercInfoCount > 0
      ? lt('ERC：{problems} 个错误/告警，{info} 条提示（共 {total} 条）', {
          problems: ercProblemCount,
          info: ercInfoCount,
          total: ercIssues.length,
        })
      : undefined
  const tabs: Array<{
    key: TabKey
    label: string
    shortLabel: string
    icon: typeof Settings2
    count?: number
    title?: string
  }> = [
    { key: 'props', label: t('tab.props'), shortLabel: t('tab.short.props'), icon: Settings2 },
    { key: 'trace', label: t('tab.trace'), shortLabel: t('tab.short.trace'), icon: Waypoints },
    {
      key: 'erc',
      label: t('tab.erc'),
      shortLabel: t('tab.short.erc'),
      icon: ShieldCheck,
      count: ercProblemCount,
      title: ercTabTitle,
    },
    {
      key: 'terminal',
      label: t('tab.terminal'),
      shortLabel: t('tab.short.terminal'),
      icon: ListOrdered,
      count: terminalStrips.length,
    },
    {
      key: 'relay',
      label: t('tab.relay'),
      shortLabel: t('tab.short.relay'),
      icon: CircuitBoard,
      count: props.relayStrips.length,
    },
    { key: 'ai', label: t('tab.ai'), shortLabel: t('tab.short.ai'), icon: Sparkles },
    {
      key: 'io',
      label: t('tab.io'),
      shortLabel: t('tab.short.io'),
      icon: ArrowDownUp,
    },
  ]

  return (
    <aside className="inspector" aria-label={t('inspector.aria')}>
      <div className="tab-bar">
        {tabs.map(({ key, label, shortLabel, icon: Icon, count, title }) => {
          const isActive = activeTab === key
          const accessibleLabel = title ?? `${label}${count ? ` (${count})` : ''}`
          return (
            <button
              key={key}
              type="button"
              className={`tab-btn ${isActive ? 'active' : ''}`}
              onClick={() => onChangeTab(key)}
              title={accessibleLabel}
              aria-label={accessibleLabel}
              aria-pressed={isActive}
            >
              <Icon className="tab-icon" size={15} strokeWidth={1.8} aria-hidden="true" />
              <span className="tab-label">
                {shortLabel}
                {shortLabel !== label && <span className="sr-only"> {label}</span>}
                {count ? (
                  <>
                    <span className="sr-only"> ({count})</span>
                    <span className="tab-count" data-count={count} aria-hidden="true" />
                  </>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>

      <div className="inspector-body">
        {activeTab === 'props' && (
          <fieldset
            className="inspector-readonly-fieldset"
            data-testid="preview-readonly-fields"
            disabled={Boolean(props.previewDoc)}
          >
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
              onCommand={props.onCommand}
              onDeleteSelected={props.onDeleteSelected}
              onTraceFromDevice={props.onTraceFromDevice}
              onJumpToSheet={props.onJumpToSheet}
              onDuplicateSheet={props.onDuplicateSheet}
              onReorderSheet={props.onReorderSheet}
              onStatusMsg={props.onStatusMsg}
              onSaveGenericComponent={props.onSaveGenericComponent}
              onSelectNode={props.onSelectNode}
              onEnterSubdiagram={props.onEnterSubdiagram}
              onWrapAsSubdiagram={props.onWrapAsSubdiagram}
              onCreateSubsheetView={props.onCreateSubsheetView}
              onEnsureSubsheetInterfaces={props.onEnsureSubsheetInterfaces}
              onConvertSubsheetViewToComponent={props.onConvertSubsheetViewToComponent}
              resolveSymbol={props.resolveSymbol}
            />
          </fieldset>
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
          <fieldset
            className="inspector-readonly-fieldset"
            data-testid="preview-readonly-fields"
            disabled={Boolean(props.previewDoc)}
          >
            <TerminalPanel
              doc={props.doc}
              terminalStrips={props.terminalStrips}
              activeStripTag={props.activeStripTag}
              activeStripView={props.activeStripView}
              activeStripDevice={props.activeStripDevice}
              terminalIssues={props.terminalIssues}
              highlightedTerminalUnit={props.highlightedTerminalUnit}
              onCommand={props.onCommand}
              onSelectStripTag={props.onSelectStripTag}
              onHighlightUnit={props.onHighlightUnit}
              onSelectNode={props.onSelectNode}
              onFocusIssue={props.onFocusIssue}
              onEnsureNodeVisible={props.onEnsureNodeVisible}
              onEnsureNodeInArea={props.onEnsureNodeInArea}
              onStatusMsg={props.onStatusMsg}
            />
          </fieldset>
        )}

        {activeTab === 'relay' && (
          <fieldset
            className="inspector-readonly-fieldset"
            data-testid="preview-readonly-fields"
            disabled={Boolean(props.previewDoc)}
          >
            <RelayStripPanel
              doc={props.doc}
              relayStrips={props.relayStrips}
              activeRelayDevice={props.activeRelayDevice}
              onCommand={props.onCommand}
              onSelectRelayTag={props.onSelectRelayTag}
              onSelectNode={props.onSelectNode}
              onStatusMsg={props.onStatusMsg}
            />
          </fieldset>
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
            onExportSheetGraphics={props.onExportSheetGraphics}
            onImportProject={props.onImportProject}
            onSaveProject={props.onSaveProject}
            onOpenLocalFolder={props.onOpenLocalFolder}
            onSaveLocalFolder={props.onSaveLocalFolder}
            localProjectDirName={props.localProjectDirName}
            localProjectBusy={props.localProjectBusy}
            localFolderSupported={props.localFolderSupported}
            desktopLibrary={props.desktopLibrary}
            onOpenDesktopProject={props.onOpenDesktopProject}
            onRefreshDesktopLibrary={props.onRefreshDesktopLibrary}
          />
        )}
      </div>
    </aside>
  )
}

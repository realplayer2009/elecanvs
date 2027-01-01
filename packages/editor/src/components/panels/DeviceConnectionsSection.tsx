import { useMemo } from 'react'
import {
  buildConnectivityGraph,
  buildCrossReferenceIndex,
  getEntityPortConnections,
  tracePortNextHops,
} from '@elecanvs/ir'
import type { ElecanvsDocument, PortConnectionTarget, Sheet } from '@elecanvs/ir'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { useI18n } from '../../i18n.js'

interface DeviceConnectionsSectionProps {
  doc: ElecanvsDocument
  entityId: string
  sheets: Sheet[]
  activeSheetId: string
  onSelectNode?: (nodeId: string) => void
  onJumpToSheet?: (
    targetSheetId: string,
    opts?: { focusCellId?: string; status?: string },
  ) => boolean
}

/**
 * Interactive port-by-port connection list inside the Properties panel.
 * Lets users inspect what each pin connects to next along wires, bridges,
 * terminal units or hierarchy links, and click straight to the wire or target.
 */
export function DeviceConnectionsSection({
  doc,
  entityId,
  sheets,
  activeSheetId,
  onSelectNode,
  onJumpToSheet,
}: DeviceConnectionsSectionProps) {
  const { lang } = useI18n()
  const graph = useMemo(() => buildConnectivityGraph(doc), [doc])
  const model = useMemo(
    () => getEntityPortConnections(doc, entityId, graph),
    [doc, entityId, graph],
  )
  const crossRef = useMemo(() => buildCrossReferenceIndex(doc), [doc])
  const selfZone = crossRef.zoneByDeviceId.get(entityId)
  const crossRefPartners = crossRef.byDeviceId.get(entityId) ?? []
  const sheetNameById = useMemo(
    () => new Map(sheets.map((sheet) => [sheet.id, sheet.name || sheet.id])),
    [sheets],
  )

  if (!model || model.ports.length === 0) return null

  const connectedPorts = model.ports.filter((port) => port.connections.length > 0)
  const unconnectedPorts = model.ports.filter((port) => port.connections.length === 0)

  const handleSelectTarget = (conn: PortConnectionTarget) => {
    if (!conn.targetEntityId) return
    if (conn.targetSheetId && conn.targetSheetId !== activeSheetId && onJumpToSheet) {
      onJumpToSheet(conn.targetSheetId, {
        focusCellId: conn.targetEntityId,
        status:
          lang === 'en'
            ? `Jumped to ${conn.targetTag}.${conn.targetPortId} (${conn.targetSheetId})`
            : `已跳转到 ${conn.targetTag}.${conn.targetPortId}（${conn.targetSheetId}）`,
      })
      return
    }
    onSelectNode?.(conn.targetEntityId)
  }

  const formatVia = (conn: PortConnectionTarget) => {
    if (conn.kind === 'terminal_unit') return lang === 'en' ? 'Same terminal' : '端子同片'
    if (conn.kind === 'bridge') return conn.bridgeLabel || (lang === 'en' ? 'Bridge' : '短接')
    if (conn.kind === 'hierarchy') return lang === 'en' ? 'Subsheet' : '跨页'
    const label = conn.wireLabel || conn.wireId || ''
    return conn.gauge ? `${label} (${conn.gauge})` : label
  }

  return (
    <details className="field device-connections" open data-testid="device-connections-section">
      <summary className="panel-section-summary">
        <span>{lang === 'en' ? 'Connections' : '连接去向'}</span>
        <span className="device-connections-meta">
          {selfZone && (
            <span
              className="device-connections-zone"
              data-testid="device-zone-badge"
              title={
                lang === 'en' ? `Sheet zone ${selfZone.refText}` : `图纸分区 ${selfZone.refText}`
              }
            >
              {selfZone.refText}
            </span>
          )}
          <span className="device-connections-count" data-testid="device-connections-count">
            {connectedPorts.length}/{model.ports.length}
          </span>
        </span>
      </summary>
      {crossRefPartners.length > 0 && (
        <div className="device-crossref-bar" data-testid="device-crossref-bar">
          <span className="device-crossref-label">
            {lang === 'en' ? 'Cross-ref: ' : '关联互引：'}
          </span>
          {crossRefPartners.map((partner) => {
            const isCrossSheet = partner.sheetId !== activeSheetId
            const clickable = Boolean(isCrossSheet ? onJumpToSheet : onSelectNode)
            const handleClick = () => {
              if (isCrossSheet && onJumpToSheet) {
                onJumpToSheet(partner.sheetId, {
                  focusCellId: partner.deviceId,
                  status:
                    lang === 'en'
                      ? `Jumped to ${partner.tag} (${partner.refText})`
                      : `已跳转到 ${partner.tag}（${partner.refText}）`,
                })
                return
              }
              onSelectNode?.(partner.deviceId)
            }
            return clickable ? (
              <button
                key={partner.deviceId}
                type="button"
                className="device-connection-link device-crossref-chip"
                data-testid={`crossref-partner-${partner.deviceId}`}
                title={
                  partner.name
                    ? `${partner.tag} — ${partner.name} (${partner.refText})`
                    : `${partner.tag} (${partner.refText})`
                }
                onClick={handleClick}
              >
                {partner.tag} {partner.refText}
                {isCrossSheet && <ExternalLink size={10} aria-hidden="true" />}
              </button>
            ) : (
              <span
                key={partner.deviceId}
                className="device-crossref-chip"
                data-testid={`crossref-partner-${partner.deviceId}`}
              >
                {partner.tag} {partner.refText}
              </span>
            )
          })}
        </div>
      )}
      {connectedPorts.length === 0 ? (
        <div className="device-connections-empty">
          {lang === 'en' ? 'No wired connections yet.' : '当前元件暂无导线连接。'}
        </div>
      ) : (
        <ul className="device-connections-list">
          {connectedPorts.map((port) =>
            port.connections.map((conn) => {
              const isCrossSheet = Boolean(
                conn.targetSheetId && conn.targetSheetId !== activeSheetId,
              )
              const canSelectWire = Boolean(conn.wireId && onSelectNode)
              const canSelectTarget = Boolean(
                conn.targetEntityId && (isCrossSheet ? onJumpToSheet : onSelectNode),
              )
              const nextHops = conn.targetEntityId
                ? tracePortNextHops(doc, conn.targetEntityId, conn.targetPortId, conn.edgeId, {
                    maxHops: 2,
                    graph,
                    excludeEntityIds: [entityId],
                  })
                : []
              const viaText = formatVia(conn)
              return (
                <li
                  key={`${port.portId}:${conn.edgeId}`}
                  className="device-connection-row"
                  data-testid={`connection-row-${port.portId}`}
                >
                  <span className="device-connection-port" title={port.portLabel}>
                    {port.portLabel && port.portLabel !== port.portId
                      ? `${port.portId}·${port.portLabel}`
                      : port.portId}
                  </span>
                  <span className="device-connection-via">
                    {canSelectWire ? (
                      <button
                        type="button"
                        className="device-connection-link device-connection-wire"
                        data-testid={`connection-wire-${conn.wireId}`}
                        title={lang === 'en' ? `Select wire ${viaText}` : `选中导线 ${viaText}`}
                        onClick={() => onSelectNode?.(conn.wireId!)}
                      >
                        {viaText}
                      </button>
                    ) : (
                      <span className="device-connection-kind">{viaText}</span>
                    )}
                    <ArrowRight size={11} className="device-connection-arrow" aria-hidden="true" />
                  </span>
                  {canSelectTarget ? (
                    <button
                      type="button"
                      className="device-connection-link device-connection-target"
                      data-testid={`connection-target-${conn.targetEntityId}`}
                      title={
                        conn.targetName
                          ? `${conn.targetTag}.${conn.targetPortId} — ${conn.targetName}`
                          : `${conn.targetTag}.${conn.targetPortId}`
                      }
                      onClick={() => handleSelectTarget(conn)}
                    >
                      <span className="device-connection-target-main">
                        {conn.targetTag}.{conn.targetPortId}
                      </span>
                      {isCrossSheet && (
                        <span
                          className="device-connection-sheet"
                          title={sheetNameById.get(conn.targetSheetId!) ?? conn.targetSheetId}
                        >
                          {conn.targetSheetId}
                          <ExternalLink size={10} aria-hidden="true" />
                        </span>
                      )}
                      {conn.targetName && (
                        <span className="device-connection-target-name">{conn.targetName}</span>
                      )}
                    </button>
                  ) : (
                    <span className="device-connection-target">
                      <span className="device-connection-target-main">
                        {conn.targetTag}.{conn.targetPortId}
                      </span>
                      {conn.targetName && (
                        <span className="device-connection-target-name">{conn.targetName}</span>
                      )}
                    </span>
                  )}
                  {nextHops.length > 0 && (
                    <div
                      className="device-connection-chain"
                      data-testid={`connection-chain-${port.portId}`}
                    >
                      {nextHops.map((hop) => {
                        const hopCrossSheet = Boolean(
                          hop.targetSheetId && hop.targetSheetId !== activeSheetId,
                        )
                        const hopClickable = Boolean(
                          hop.targetEntityId && (hopCrossSheet ? onJumpToSheet : onSelectNode),
                        )
                        return (
                          <span
                            key={`${hop.edgeId}:${hop.targetPortId}`}
                            className="device-connection-hop"
                          >
                            <ArrowRight
                              size={10}
                              className="device-connection-arrow"
                              aria-hidden="true"
                            />
                            {hopClickable ? (
                              <button
                                type="button"
                                className="device-connection-link"
                                data-testid={`connection-hop-${hop.targetEntityId}`}
                                onClick={() => handleSelectTarget(hop)}
                              >
                                {hop.targetTag}.{hop.targetPortId}
                                {hopCrossSheet ? ` (${hop.targetSheetId})` : ''}
                              </button>
                            ) : (
                              <span>
                                {hop.targetTag}.{hop.targetPortId}
                                {hopCrossSheet ? ` (${hop.targetSheetId})` : ''}
                              </span>
                            )}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </li>
              )
            }),
          )}
        </ul>
      )}
      {unconnectedPorts.length > 0 && (
        <div
          className="device-connections-unconnected"
          data-testid="device-connections-unconnected"
        >
          {lang === 'en' ? 'Unconnected: ' : '未连接：'}
          {unconnectedPorts
            .map((port) =>
              port.portLabel && port.portLabel !== port.portId
                ? `${port.portId}(${port.portLabel})`
                : port.portId,
            )
            .join('、')}
        </div>
      )}
    </details>
  )
}

import { useState } from 'react'
import type { ErcIssue } from '@elecanvs/ir'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { useI18n } from '../../i18n.js'

type SeverityFilter = 'all' | 'error' | 'warning' | 'info'

interface ErcPanelProps {
  ercIssues: ErcIssue[]
  ercErrorCount: number
  ercWarnCount: number
  onFocusIssue: (deviceIds: string[], wireIds: string[]) => void
}

export function ErcPanel({ ercIssues, onFocusIssue }: ErcPanelProps) {
  const { lt } = useI18n()
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all')
  const [showInfo, setShowInfo] = useState(false)

  const errCount = ercIssues.filter((issue) => issue.severity === 'error').length
  const warnCount = ercIssues.filter((issue) => issue.severity === 'warning').length
  const infoCount = ercIssues.filter((issue) => issue.severity === 'info').length
  const problemCount = errCount + warnCount

  const effectiveFilter: SeverityFilter =
    (severityFilter === 'error' && errCount === 0) ||
    (severityFilter === 'warning' && warnCount === 0) ||
    (severityFilter === 'info' && infoCount === 0)
      ? 'all'
      : severityFilter

  const infoVisibleInAll = problemCount === 0 || showInfo
  const visibleIssues = ercIssues.filter((issue) => {
    if (effectiveFilter !== 'all') return issue.severity === effectiveFilter
    if (issue.severity === 'info') return infoVisibleInAll
    return true
  })
  const hiddenInfoCount = effectiveFilter === 'all' && problemCount > 0 && !showInfo ? infoCount : 0

  const toggleFilter = (next: Exclude<SeverityFilter, 'all'>) => {
    setSeverityFilter((prev) => (prev === next ? 'all' : next))
  }

  return (
    <div>
      <div className="erc-filter-bar">
        <button
          type="button"
          className={`badge erc-filter ${errCount > 0 ? 'err' : 'ok'}${
            effectiveFilter === 'error' ? ' active' : ''
          }`}
          disabled={errCount === 0}
          aria-pressed={effectiveFilter === 'error'}
          title={errCount > 0 ? lt('仅筛选错误') : undefined}
          onClick={() => toggleFilter('error')}
        >
          {lt('错误 {n}', { n: errCount })}
        </button>
        <button
          type="button"
          className={`badge erc-filter ${warnCount > 0 ? 'warn' : 'ok'}${
            effectiveFilter === 'warning' ? ' active' : ''
          }`}
          disabled={warnCount === 0}
          aria-pressed={effectiveFilter === 'warning'}
          title={warnCount > 0 ? lt('仅筛选告警') : undefined}
          onClick={() => toggleFilter('warning')}
        >
          {lt('告警 {n}', { n: warnCount })}
        </button>
        <button
          type="button"
          className={`badge erc-filter ${infoCount > 0 ? 'info' : 'ok'}${
            effectiveFilter === 'info' ? ' active' : ''
          }`}
          disabled={infoCount === 0}
          aria-pressed={effectiveFilter === 'info'}
          title={infoCount > 0 ? lt('仅筛选提示') : undefined}
          onClick={() => toggleFilter('info')}
        >
          {lt('提示 {n}', { n: infoCount })}
        </button>
        {problemCount === 0 && infoCount > 0 && (
          <span className="badge ok">
            <CheckCircle2 size={11} style={{ marginRight: 3 }} />
            {lt('无错误/告警')}
          </span>
        )}
        {problemCount > 0 && infoCount > 0 && (
          <button
            type="button"
            className={`badge erc-filter neutral${
              effectiveFilter === 'all' && showInfo ? ' active' : ''
            }`}
            aria-pressed={effectiveFilter === 'all' && showInfo}
            title={lt('显示所有级别')}
            onClick={() => {
              if (effectiveFilter !== 'all') {
                setSeverityFilter('all')
                setShowInfo(true)
              } else {
                setShowInfo((prev) => !prev)
              }
            }}
          >
            {effectiveFilter === 'all' && showInfo ? lt('隐藏提示') : lt('显示全部')}
          </button>
        )}
      </div>

      {ercIssues.length === 0 ? (
        <div className="hint-box">
          <CheckCircle2 size={14} color="#16a34a" style={{ verticalAlign: -2, marginRight: 4 }} />
          {lt('未发现电气规则问题！')}
        </div>
      ) : (
        <>
          {visibleIssues.map((issue) => (
            <div
              key={issue.id}
              className={`erc-item ${issue.severity}`}
              onClick={() => onFocusIssue(issue.deviceIds, issue.wireIds)}
            >
              <div className="erc-code">
                {issue.severity === 'info' ? (
                  <Info size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                ) : (
                  <AlertTriangle size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                )}
                {issue.code}
              </div>
              <div className="erc-msg">{issue.message}</div>
              <div className="erc-sug">{lt('建议：{s}', { s: issue.suggestion })}</div>
            </div>
          ))}
          {hiddenInfoCount > 0 && (
            <div className="erc-hidden-note">
              {lt('已隐藏 {n} 条提示信息', { n: hiddenInfoCount })}
            </div>
          )}
        </>
      )}
    </div>
  )
}

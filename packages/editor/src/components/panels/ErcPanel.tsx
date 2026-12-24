import type { ErcIssue } from '@elecanvs/ir'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'

interface ErcPanelProps {
  ercIssues: ErcIssue[]
  ercErrorCount: number
  ercWarnCount: number
  onFocusIssue: (deviceIds: string[], wireIds: string[]) => void
}

export function ErcPanel({ ercIssues, ercErrorCount, ercWarnCount, onFocusIssue }: ErcPanelProps) {
  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 10 }}>
        <span className={`badge ${ercErrorCount > 0 ? 'err' : 'ok'}`}>错误 {ercErrorCount}</span>
        <span className={`badge ${ercWarnCount > 0 ? 'warn' : 'ok'}`}>告警 {ercWarnCount}</span>
      </div>
      {ercIssues.length === 0 ? (
        <div className="hint-box">
          <CheckCircle2 size={14} color="#16a34a" style={{ verticalAlign: -2, marginRight: 4 }} />
          未发现电气规则问题！
        </div>
      ) : (
        ercIssues.map((issue) => (
          <div
            key={issue.id}
            className={`erc-item ${issue.severity}`}
            onClick={() => onFocusIssue(issue.deviceIds, issue.wireIds)}
          >
            <div className="erc-code">
              <AlertTriangle size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
              {issue.code}
            </div>
            <div className="erc-msg">{issue.message}</div>
            <div className="erc-sug">建议：{issue.suggestion}</div>
          </div>
        ))
      )}
    </div>
  )
}

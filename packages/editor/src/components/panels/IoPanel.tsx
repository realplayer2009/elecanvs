import { useMemo, useState } from 'react'
import { exportDxf, importQetXml, importWireVizYaml } from '@elecanvs/importers'
import {
  exportBomCsv,
  exportTerminalStripCsv,
  exportWireListCsv,
  exportWireVizYaml,
  validateDocument,
} from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { Download, FileSpreadsheet } from 'lucide-react'
import { downloadText } from '../../constants.js'
import type { IoFormat } from '../../constants.js'
import { localize, useI18n } from '../../i18n.js'
import { exportWorkbookXlsx } from '../../exportWorkbook.js'

interface IoPanelProps {
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  onImportDocument: (imported: ElecanvsDocument) => void
  onStatusMsg: (msg: string) => void
}

const FORMAT_LABELS: Array<{ key: IoFormat; label: string }> = [
  { key: 'wireviz', label: 'WireViz YAML' },
  { key: 'bom', label: 'BOM CSV' },
  { key: 'wirelist', label: '接线表 CSV' },
  { key: 'terminal', label: '端子排 CSV' },
  { key: 'dxf', label: 'DXF R12' },
  { key: 'json', label: 'IR JSON' },
]

export function IoPanel({ doc, effectiveDoc, onImportDocument, onStatusMsg }: IoPanelProps) {
  const { t, lt } = useI18n()
  const [ioFormat, setIoFormat] = useState<IoFormat>('wireviz')

  const exportContent = useMemo(() => {
    if (ioFormat === 'wirelist') return exportWireListCsv(effectiveDoc)
    if (ioFormat === 'bom') return exportBomCsv(effectiveDoc)
    if (ioFormat === 'terminal') return exportTerminalStripCsv(effectiveDoc)
    if (ioFormat === 'wireviz') return exportWireVizYaml(effectiveDoc)
    if (ioFormat === 'dxf') return exportDxf(effectiveDoc)
    return JSON.stringify(effectiveDoc, null, 2)
  }, [effectiveDoc, ioFormat])

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 8 }}>
        {FORMAT_LABELS.map((fmt) => (
          <button
            key={fmt.key}
            className={`btn ${ioFormat === fmt.key ? 'primary' : ''}`}
            onClick={() => setIoFormat(fmt.key)}
          >
            {lt(fmt.label)}
          </button>
        ))}
      </div>
      <div className="code-preview" style={{ marginBottom: 10 }}>
        {exportContent}
      </div>
      <div className="btn-row">
        <button
          className="btn primary"
          onClick={() => {
            const ext =
              ioFormat === 'json'
                ? 'elecanvs.json'
                : ioFormat === 'wireviz'
                  ? 'yml'
                  : ioFormat === 'dxf'
                    ? 'dxf'
                    : 'csv'
            downloadText(`${doc.id}.${ext}`, exportContent)
          }}
        >
          <Download size={13} /> {lt('下载当前文件')}
        </button>
        <label className="btn" style={{ cursor: 'pointer' }}>
          {lt('导入 JSON / YAML / QET')}
          <input
            type="file"
            accept=".json,.yml,.yaml,.qet,.xml"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const text = await file.text()
              const lower = file.name.toLowerCase()
              try {
                let imported: ElecanvsDocument
                if (lower.endsWith('.yml') || lower.endsWith('.yaml')) {
                  imported = importWireVizYaml(text)
                } else if (lower.endsWith('.qet') || lower.endsWith('.xml')) {
                  imported = importQetXml(text)
                } else {
                  const res = validateDocument(JSON.parse(text))
                  if (!res.valid || !res.document) {
                    onStatusMsg(
                      localize('导入失败：{msg}', {
                        msg: res.issues.map((i) => i.message).join('; '),
                      }),
                    )
                    return
                  }
                  imported = res.document
                }
                onImportDocument(imported)
              } catch (err) {
                onStatusMsg(localize('导入失败：{msg}', { msg: (err as Error).message }))
              }
            }}
          />
        </label>
        <button
          className="btn"
          onClick={async () => {
            onStatusMsg(localize('正在生成 XLSX...'))
            const result = await exportWorkbookXlsx(effectiveDoc, doc.title || doc.id)
            onStatusMsg(result.message)
          }}
        >
          <FileSpreadsheet size={13} /> {t('io.exportXlsx')}
        </button>
      </div>
    </div>
  )
}

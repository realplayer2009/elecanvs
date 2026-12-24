import { useEffect, useMemo, useState } from 'react'
import {
  exportDxf,
  importKicadSchematic,
  importQetXml,
  importWireVizYaml,
} from '@elecanvs/importers'
import {
  exportBomCsv,
  exportKicadNetlist,
  exportTerminalStripCsv,
  exportWireListCsv,
  exportWireVizYaml,
  filterDocumentBySheet,
  getDocumentSheets,
  parseProjectPackage,
  validateDocument,
} from '@elecanvs/ir'
import type { ElecanvsDocument, ElecanvsProjectPackage } from '@elecanvs/ir'
import { Download, FileSpreadsheet, FolderOpen, Package } from 'lucide-react'
import { downloadText } from '../../constants.js'
import type { IoFormat } from '../../constants.js'
import { localize, useI18n } from '../../i18n.js'
import { exportWorkbookXlsx } from '../../exportWorkbook.js'

interface IoPanelProps {
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  onImportDocument: (imported: ElecanvsDocument) => void
  onStatusMsg: (msg: string) => void
  onExportBookletPdf?: () => void
  /** 6.1: import a self-contained `.elecanvs` project package (document + custom symbols). */
  onImportProject?: (project: ElecanvsProjectPackage) => void
  /** 6.1: save the current document (and custom symbols) as a `.elecanvs` project package. */
  onSaveProject?: () => void
}

const FORMAT_LABELS: Array<{ key: IoFormat; label: string }> = [
  { key: 'wireviz', label: 'WireViz YAML' },
  { key: 'bom', label: 'BOM CSV' },
  { key: 'wirelist', label: '接线表 CSV' },
  { key: 'terminal', label: '端子排 CSV' },
  { key: 'dxf', label: 'DXF R12' },
  { key: 'kicad-net', label: 'KiCad 网表 (.net)' },
  { key: 'json', label: 'IR JSON' },
]

export function IoPanel({
  doc,
  effectiveDoc,
  onImportDocument,
  onStatusMsg,
  onExportBookletPdf,
  onImportProject,
  onSaveProject,
}: IoPanelProps) {
  const { lang, t, lt } = useI18n()
  const [ioFormat, setIoFormat] = useState<IoFormat>('wireviz')
  const [selectedSheetId, setSelectedSheetId] = useState<string>('all')

  const isPreviewing = effectiveDoc !== doc
  const sheets = useMemo(() => getDocumentSheets(effectiveDoc), [effectiveDoc])
  const sheetExists =
    selectedSheetId === 'all' || sheets.some((sheet) => sheet.id === selectedSheetId)
  const resolvedSheetId = sheetExists ? selectedSheetId : 'all'

  useEffect(() => {
    if (!sheetExists) {
      setSelectedSheetId('all')
    }
  }, [sheetExists])

  const exportDoc = useMemo(
    () =>
      resolvedSheetId === 'all'
        ? effectiveDoc
        : filterDocumentBySheet(effectiveDoc, resolvedSheetId),
    [effectiveDoc, resolvedSheetId],
  )

  const fileSuffix = `${resolvedSheetId === 'all' ? '' : `-${resolvedSheetId}`}${
    isPreviewing ? '-preview' : ''
  }`

  const exportContent = useMemo(() => {
    if (ioFormat === 'wirelist') return exportWireListCsv(exportDoc)
    if (ioFormat === 'bom') return exportBomCsv(exportDoc)
    if (ioFormat === 'terminal') return exportTerminalStripCsv(exportDoc)
    if (ioFormat === 'wireviz') return exportWireVizYaml(exportDoc)
    if (ioFormat === 'dxf') return exportDxf(exportDoc)
    if (ioFormat === 'kicad-net') return exportKicadNetlist(exportDoc)
    return JSON.stringify(exportDoc, null, 2)
  }, [exportDoc, ioFormat])

  return (
    <div>
      {isPreviewing && (
        <div
          className="hint-box"
          role="status"
          style={{
            marginBottom: 8,
            borderColor: '#d97706',
            background: '#fffbeb',
            color: '#92400e',
          }}
        >
          {lang === 'en'
            ? 'AI patch preview is active. Exports reflect the previewed document (-preview suffix).'
            : '当前正在预览 AI 补丁，导出内容为预览态文档（文件名将附加 -preview）。'}
        </div>
      )}
      {sheets.length > 1 && (
        <div className="field" style={{ marginBottom: 8 }}>
          <label htmlFor="io-export-scope">{lang === 'en' ? 'Export scope' : '导出范围'}</label>
          <select
            id="io-export-scope"
            value={resolvedSheetId}
            onChange={(e) => setSelectedSheetId(e.target.value)}
          >
            <option value="all">{lang === 'en' ? 'All sheets' : '全部图纸'}</option>
            {sheets.map((sheet) => (
              <option key={sheet.id} value={sheet.id}>
                {sheet.id} · {sheet.name}
              </option>
            ))}
          </select>
        </div>
      )}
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
      {(onSaveProject || onImportProject) && (
        <div className="project-io-box">
          <div className="project-io-title">
            <Package size={13} />{' '}
            {lang === 'en' ? 'Project package (.elecanvs)' : '项目包（.elecanvs）'}
          </div>
          <div className="project-io-hint">
            {lang === 'en'
              ? 'A single self-contained file with the document, manifest and SHA-256 checksums (custom symbols included).'
              : '单文件自包含：图纸 + 清单 + SHA-256 校验，并附带自定义符号；可在另一台电脑的「导入」中重新打开。'}
          </div>
          <div className="btn-row">
            {onSaveProject && (
              <button
                type="button"
                className="btn primary"
                onClick={onSaveProject}
                data-testid="save-project-btn"
              >
                <Package size={13} />{' '}
                {lang === 'en' ? 'Save project (.elecanvs)' : '保存项目 (.elecanvs)'}
              </button>
            )}
            {onImportProject && (
              <label className="btn" style={{ cursor: 'pointer' }}>
                <FolderOpen size={13} />{' '}
                {lang === 'en' ? 'Open project (.elecanvs)' : '打开项目 (.elecanvs)'}
                <input
                  type="file"
                  accept=".elecanvs,application/json"
                  hidden
                  data-testid="project-file-input"
                  onChange={async (e) => {
                    const input = e.currentTarget
                    try {
                      const file = input.files?.[0]
                      if (!file) return
                      const text = await file.text()
                      const result = parseProjectPackage(text)
                      if (!result.ok) {
                        onStatusMsg(
                          localize('导入失败：{msg}', {
                            msg: result.issues
                              .map((issue) => `[${issue.code}] ${issue.message}`)
                              .join('; '),
                          }),
                        )
                        return
                      }
                      onImportProject(result.project)
                    } catch (err) {
                      onStatusMsg(localize('导入失败：{msg}', { msg: (err as Error).message }))
                    } finally {
                      input.value = ''
                    }
                  }}
                />
              </label>
            )}
          </div>
        </div>
      )}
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
                    : ioFormat === 'kicad-net'
                      ? 'net'
                      : 'csv'
            downloadText(`${doc.id}${fileSuffix}.${ext}`, exportContent)
          }}
        >
          <Download size={13} /> {lt('下载当前文件')}
        </button>
        <label className="btn secondary io-file-button">
          {lt('导入 JSON / YAML / QET / KiCad')}
          <input
            type="file"
            accept=".json,.yml,.yaml,.qet,.xml,.elecanvs,.kicad_sch"
            hidden
            onChange={async (e) => {
              const input = e.currentTarget
              try {
                const file = input.files?.[0]
                if (!file) return
                const text = await file.text()
                const lower = file.name.toLowerCase()
                if (lower.endsWith('.elecanvs') && onImportProject) {
                  const parsed = parseProjectPackage(text)
                  if (!parsed.ok) {
                    onStatusMsg(
                      localize('导入失败：{msg}', {
                        msg: parsed.issues
                          .map((issue) => `[${issue.code}] ${issue.message}`)
                          .join('; '),
                      }),
                    )
                    return
                  }
                  onImportProject(parsed.project)
                  return
                }
                let imported: ElecanvsDocument
                if (lower.endsWith('.yml') || lower.endsWith('.yaml')) {
                  imported = importWireVizYaml(text)
                } else if (lower.endsWith('.qet') || lower.endsWith('.xml')) {
                  imported = importQetXml(text)
                } else if (lower.endsWith('.kicad_sch')) {
                  const result = importKicadSchematic(text)
                  imported = result.document
                  onImportDocument(imported)
                  onStatusMsg(
                    localize(
                      '已导入 KiCad 原理图：{title}（{symbols} 个符号 / {wires} 根导线 / {nets} 个网络，{warnings} 条提示）',
                      {
                        title: imported.title,
                        symbols: result.stats.symbols,
                        wires: result.stats.wires,
                        nets: result.stats.nets,
                        warnings: result.warnings.length,
                      },
                    ),
                  )
                  return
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
              } finally {
                input.value = ''
              }
            }}
          />
        </label>
        <span className="io-import-hint">
          {lang === 'en'
            ? 'Import: .json / .yml / .qet / .kicad_sch / .elecanvs'
            : '可导入 .json / .yml / .qet / .kicad_sch / .elecanvs'}
        </span>
        <button
          className="btn"
          onClick={async () => {
            onStatusMsg(localize('正在生成 XLSX...'))
            const result = await exportWorkbookXlsx(
              exportDoc,
              `${doc.title || doc.id}${fileSuffix}`,
            )
            onStatusMsg(result.message)
          }}
        >
          <FileSpreadsheet size={13} /> {t('io.exportXlsx')}
        </button>
        {onExportBookletPdf && sheets.length > 1 && (
          <button
            type="button"
            className="btn"
            onClick={onExportBookletPdf}
            title={
              lang === 'en'
                ? 'Export all sheets as a hierarchical PDF booklet with TOC'
                : '按图纸层级顺序导出含目录页的整本矢量 PDF'
            }
          >
            <Download size={13} /> {lang === 'en' ? 'Booklet PDF' : '整本 PDF'}
          </button>
        )}
      </div>
    </div>
  )
}

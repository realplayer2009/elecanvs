import { useMemo, useState } from 'react'
import {
  exportDxf,
  importKicadSchematic,
  importQetXml,
  importWireVizYaml,
} from '@elecanvs/importers'
import {
  exportBomCsv,
  exportKicadNetlist,
  exportWireListCsv,
  exportWireVizYaml,
  exportWiringSopCsv,
  exportWiringSopMarkdown,
  filterDocumentBySheet,
  getDocumentSheets,
  parseProjectPackage,
  renderTerminalCardPrintHtml,
  validateDocument,
} from '@elecanvs/ir'
import type { ElecanvsDocument, ElecanvsProjectPackage } from '@elecanvs/ir'
import { buildTerminalScheduleCsv } from '../../terminalScheduleSheet.js'
import { Download, FileSpreadsheet, FolderOpen, HardDrive, Package, Save } from 'lucide-react'
import { downloadText } from '../../constants.js'
import type { IoFormat } from '../../constants.js'
import { localize, useI18n } from '../../i18n.js'
import { exportWorkbookXlsx } from '../../exportWorkbook.js'
import { planKicadImport } from '../../kicadImportFiles.js'
import type { DesktopLibraryInfo } from '../../desktopLibrary.js'

interface IoPanelProps {
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  onImportDocument: (imported: ElecanvsDocument) => void
  onStatusMsg: (msg: string) => void
  onExportBookletPdf?: () => void
  /** Export the selected range as standalone single-page SVG / PDF files (one page per sheet). */
  onExportSheetGraphics?: (format: 'svg' | 'pdf', sheetId: string) => void | Promise<void>
  /** 6.1: import a self-contained `.elecanvs` project package (document + custom symbols). */
  onImportProject?: (project: ElecanvsProjectPackage) => void
  /** 6.1: save the current document (and custom symbols) as a `.elecanvs` project package. */
  onSaveProject?: () => void
  onOpenLocalFolder?: () => void
  onSaveLocalFolder?: () => void
  localProjectDirName?: string
  localProjectBusy?: boolean
  localFolderSupported?: boolean
  desktopLibrary?: DesktopLibraryInfo | null
  onOpenDesktopProject?: (folder: string) => void
  onRefreshDesktopLibrary?: () => void
}

const FORMAT_LABELS: Array<{ key: IoFormat; label: string }> = [
  { key: 'wireviz', label: 'WireViz YAML' },
  { key: 'bom', label: 'BOM CSV' },
  { key: 'wirelist', label: '接线表 CSV' },
  { key: 'sop-md', label: 'SOP 清单 MD' },
  { key: 'sop-csv', label: 'SOP 接线表 CSV' },
  { key: 'terminal-card-html', label: '端子卡 HTML' },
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
  onExportSheetGraphics,
  onImportProject,
  onSaveProject,
  onOpenLocalFolder,
  onSaveLocalFolder,
  localProjectDirName,
  localProjectBusy = false,
  localFolderSupported = true,
  desktopLibrary,
  onOpenDesktopProject,
  onRefreshDesktopLibrary,
}: IoPanelProps) {
  const { lang, t, lt } = useI18n()
  const [ioFormat, setIoFormat] = useState<IoFormat>('wireviz')
  const [selectedSheetId, setSelectedSheetId] = useState<string>('all')

  const isPreviewing = effectiveDoc !== doc
  const sheets = useMemo(() => getDocumentSheets(effectiveDoc), [effectiveDoc])
  const sheetExists =
    selectedSheetId === 'all' || sheets.some((sheet) => sheet.id === selectedSheetId)
  const resolvedSheetId = sheetExists ? selectedSheetId : 'all'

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
    if (ioFormat === 'sop-md') return exportWiringSopMarkdown(exportDoc)
    if (ioFormat === 'sop-csv') return exportWiringSopCsv(exportDoc)
    if (ioFormat === 'terminal-card-html') {
      return renderTerminalCardPrintHtml(exportDoc)
    }
    if (ioFormat === 'bom') return exportBomCsv(exportDoc)
    if (ioFormat === 'terminal') {
      return buildTerminalScheduleCsv(exportDoc, lang)
    }
    if (ioFormat === 'wireviz') return exportWireVizYaml(exportDoc)
    if (ioFormat === 'dxf') return exportDxf(exportDoc)
    if (ioFormat === 'kicad-net') return exportKicadNetlist(exportDoc)
    return JSON.stringify(exportDoc, null, 2)
  }, [exportDoc, ioFormat, lang])

  return (
    <div>
      {isPreviewing && (
        <div className="hint-box io-preview-notice" role="status">
          {lang === 'en'
            ? 'AI patch preview is active. Exports reflect the previewed document (-preview suffix).'
            : '当前正在预览 AI 补丁，导出内容为预览态文档（文件名将附加 -preview）。'}
        </div>
      )}
      {sheets.length > 1 && (
        <div className="field io-scope-field">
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
      <div className="btn-row io-format-row">
        {FORMAT_LABELS.map((fmt) => (
          <button
            key={fmt.key}
            className={`btn ${ioFormat === fmt.key ? 'format-active' : 'ghost'}`}
            onClick={() => setIoFormat(fmt.key)}
            aria-pressed={ioFormat === fmt.key}
          >
            {lt(fmt.label)}
          </button>
        ))}
      </div>
      <div className="code-preview io-code-preview">{exportContent}</div>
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
                className="btn secondary"
                onClick={onSaveProject}
                data-testid="save-project-btn"
              >
                <Package size={13} />{' '}
                {lang === 'en' ? 'Save project (.elecanvs)' : '保存项目 (.elecanvs)'}
              </button>
            )}
            {onImportProject && (
              <label className="btn secondary io-file-button" htmlFor="project-file-input">
                <FolderOpen size={13} />{' '}
                {lang === 'en' ? 'Open project (.elecanvs)' : '打开项目 (.elecanvs)'}
              </label>
            )}
          </div>
        </div>
      )}
      {desktopLibrary && (
        <div className="project-io-box desktop-library-box" data-testid="desktop-library-box">
          <div className="project-io-title">
            <HardDrive size={13} /> {lang === 'en' ? 'Documents drawing library' : '文档图纸库'}
          </div>
          <div className="project-io-hint" data-testid="desktop-library-root">
            {lang === 'en'
              ? `Each drawing has its own folder under ${desktopLibrary.root}. Saving overwrites the opened drawing in place instead of creating a new file.`
              : `每张图纸在 ${desktopLibrary.root} 下拥有独立文件夹；打开后点「保存」直接覆盖当前图纸，不再生成新文件。`}
          </div>
          {desktopLibrary.projects.length > 0 && (
            <ul className="desktop-library-list">
              {desktopLibrary.projects.map((project) => (
                <li key={project.folder} className="desktop-library-item">
                  <span className="desktop-library-name">{project.title || project.folder}</span>
                  <span className="desktop-library-meta">
                    {project.folder} · {project.deviceCount ?? 0}{' '}
                    {lang === 'en' ? 'devices' : '设备'}
                  </span>
                  <button
                    type="button"
                    className="btn secondary"
                    data-testid={`open-desktop-project-${project.folder}`}
                    disabled={localProjectBusy}
                    onClick={() => onOpenDesktopProject?.(project.folder)}
                  >
                    {lang === 'en' ? 'Open' : '打开'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {onRefreshDesktopLibrary && (
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                data-testid="refresh-desktop-library-btn"
                disabled={localProjectBusy}
                onClick={onRefreshDesktopLibrary}
              >
                {lang === 'en' ? 'Refresh list' : '刷新列表'}
              </button>
            </div>
          )}
        </div>
      )}
      {!desktopLibrary && (onOpenLocalFolder || onSaveLocalFolder) && (
        <div className="project-io-box local-project-io-box">
          <div className="project-io-title">
            <HardDrive size={13} /> {lang === 'en' ? 'Local project folder' : '本地文件夹暂存'}
          </div>
          <div className="project-io-hint">
            {lang === 'en'
              ? 'Choose a local folder as the project workspace. Saving again overwrites project.elecanvs and document.json in place instead of creating new timestamped files.'
              : '选择本地文件夹作为项目目录。打开后再次保存会原地覆盖该目录中的 project.elecanvs / document.json，不再生成新的带时间戳文件。'}
          </div>
          {localProjectDirName && (
            <div className="local-project-dir" data-testid="local-project-dir">
              <FolderOpen size={13} /> <span>{localProjectDirName}</span>
            </div>
          )}
          <div className="btn-row">
            {onOpenLocalFolder && (
              <button
                type="button"
                className="btn secondary"
                onClick={onOpenLocalFolder}
                disabled={!localFolderSupported || localProjectBusy}
                data-testid="open-local-folder-btn"
              >
                <FolderOpen size={13} />{' '}
                {localProjectBusy
                  ? lang === 'en'
                    ? 'Working…'
                    : '正在处理…'
                  : lang === 'en'
                    ? 'Open local folder'
                    : '打开本地文件夹'}
              </button>
            )}
            {onSaveLocalFolder && (
              <button
                type="button"
                className="btn primary"
                onClick={onSaveLocalFolder}
                disabled={!localFolderSupported || localProjectBusy}
                data-testid="save-local-folder-btn"
              >
                <Save size={13} />{' '}
                {localProjectBusy
                  ? lang === 'en'
                    ? 'Working…'
                    : '正在处理…'
                  : localProjectDirName
                    ? lang === 'en'
                      ? 'Save to current folder'
                      : '保存到当前文件夹'
                    : lang === 'en'
                      ? 'Save to local folder'
                      : '保存到本地文件夹'}
              </button>
            )}
          </div>
          {!localFolderSupported && (
            <div className="hint-box" role="status">
              {lang === 'en'
                ? 'This browser does not support local folder access. Use Chrome / Edge or the desktop app; .elecanvs file import/export remains available.'
                : '当前浏览器不支持本地文件夹访问，请使用 Chrome / Edge 或桌面版；仍可导入导出 .elecanvs 文件。'}
            </div>
          )}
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
                      : ioFormat === 'sop-md'
                        ? 'sop.md'
                        : ioFormat === 'sop-csv'
                          ? 'sop.csv'
                          : ioFormat === 'terminal-card-html'
                            ? 'terminal-cards.html'
                            : 'csv'
            downloadText(
              `${doc.id}${fileSuffix}.${ext}`,
              exportContent,
              ioFormat === 'terminal-card-html' ? 'text/html;charset=utf-8' : undefined,
            )
          }}
        >
          <Download size={13} /> {lt('下载当前文件')}
        </button>
        <label className="btn secondary io-file-button">
          {lt('导入 JSON / YAML / QET / KiCad')}
          <input
            type="file"
            accept=".json,.yml,.yaml,.qet,.xml,.elecanvs,.kicad_sch"
            multiple
            hidden
            onChange={async (e) => {
              const input = e.currentTarget
              try {
                const files = Array.from(input.files ?? [])
                if (files.length === 0) return
                const kicadFiles = files.filter((f) => f.name.toLowerCase().endsWith('.kicad_sch'))
                if (kicadFiles.length > 0) {
                  const loaded = await Promise.all(
                    kicadFiles.map(async (f) => ({ name: f.name, text: await f.text() })),
                  )
                  const plan = planKicadImport(loaded)
                  const result = importKicadSchematic(plan.root.text, {
                    sheetFiles: plan.sheetFiles,
                  })
                  const imported = result.document
                  onImportDocument(imported)
                  onStatusMsg(
                    localize(
                      '已导入 KiCad 原理图：{title}（{sheets} 张图纸 / {symbols} 个符号 / {wires} 根导线 / {nets} 个网络，{warnings} 条提示）',
                      {
                        title: imported.title,
                        sheets: imported.sheets?.length ?? 1,
                        symbols: result.stats.symbols,
                        wires: result.stats.wires,
                        nets: result.stats.nets,
                        warnings: result.warnings.length,
                      },
                    ),
                  )
                  return
                }
                const file = files[0]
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
          className="btn ghost"
          onClick={async () => {
            onStatusMsg(localize('正在生成 XLSX...'))
            const result = await exportWorkbookXlsx(
              exportDoc,
              `${doc.title || doc.id}${fileSuffix}`,
              lang,
            )
            onStatusMsg(result.message)
          }}
        >
          <FileSpreadsheet size={13} /> {t('io.exportXlsx')}
        </button>
        {onExportBookletPdf && sheets.length > 1 && (
          <button
            type="button"
            className="btn ghost"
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
        {onExportSheetGraphics && (
          <>
            <button
              type="button"
              className="btn ghost"
              data-testid="io-export-svg-btn"
              onClick={() => void onExportSheetGraphics('svg', resolvedSheetId)}
              title={
                lang === 'en'
                  ? 'Export the selected range as standalone single-page SVG files (zipped when several)'
                  : '按上方导出范围逐页导出单页 SVG 文件（多张时打包为 zip）'
              }
            >
              <Download size={13} /> {lang === 'en' ? 'SVG (per sheet)' : '逐页 SVG'}
            </button>
            <button
              type="button"
              className="btn ghost"
              data-testid="io-export-pdf-btn"
              onClick={() => void onExportSheetGraphics('pdf', resolvedSheetId)}
              title={
                lang === 'en'
                  ? 'Export the selected range as standalone single-page PDF files, one page per sheet (zipped when several)'
                  : '按上方导出范围逐页导出单页 PDF 文件，每张图纸单独一页（多张时打包为 zip）'
              }
            >
              <Download size={13} /> {lang === 'en' ? 'PDF (per sheet)' : '逐页 PDF'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

import { useRef, useState } from 'react'
import { Bot, CircuitBoard, Cpu, Factory, LayoutTemplate, Workflow, X, Zap } from 'lucide-react'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import { STARTER_TEMPLATES, type TemplateKey } from '../templates.js'

interface NewCanvasDialogProps {
  defaultSheetId: string
  onClose: () => void
  onCreate: (doc: ElecanvsDocument, templateKey: TemplateKey | null) => void
}

function renderTemplateIcon(key: TemplateKey) {
  switch (key) {
    case 'control-panel':
      return <CircuitBoard size={22} aria-hidden="true" />
    case 'plc-io':
      return <Workflow size={22} aria-hidden="true" />
    case 'device-block':
      return <Cpu size={22} aria-hidden="true" />
    case '10kv-feeder':
      return <Zap size={22} aria-hidden="true" />
    case 'vfd-cabinet':
      return <Factory size={22} aria-hidden="true" />
    case 'robot-cell':
      return <Bot size={22} aria-hidden="true" />
    case 'blank':
      return <LayoutTemplate size={22} aria-hidden="true" />
  }
}

export function NewCanvasDialog({ defaultSheetId, onClose, onCreate }: NewCanvasDialogProps) {
  const { t, lang } = useI18n()
  const isEn = lang === 'en'
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(dialogRef)
  const [name, setName] = useState(isEn ? 'Untitled drawing' : '未命名电气图')
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateKey | null>(null)

  const createFromTemplate = (templateKey: TemplateKey | null) => {
    const title = name.trim() || (isEn ? 'Untitled drawing' : '未命名图纸')
    const template =
      STARTER_TEMPLATES.find((item) => item.key === templateKey) ?? STARTER_TEMPLATES[0]
    const nextDoc: ElecanvsDocument = template.build(title)
    // eslint-disable-next-line react-hooks/purity -- 仅在按钮事件处理器中生成一次性文档 ID
    nextDoc.id = `drawing_${Date.now()}`
    nextDoc.title = title
    onCreate(nextDoc, templateKey)
  }

  const handleCreate = () => createFromTemplate(selectedTemplate)

  return (
    <div
      className="new-canvas-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="new-canvas-dialog"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="new-canvas-title"
        aria-describedby="new-canvas-description"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
            return
          }
          if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
            event.preventDefault()
            handleCreate()
          }
        }}
      >
        <div className="new-canvas-header">
          <div>
            <h2 id="new-canvas-title">{isEn ? 'Create new drawing' : '新建图纸'}</h2>
            <p id="new-canvas-description">
              {isEn
                ? 'Start blank or create a ready-to-edit drawing from a sample.'
                : '从空白画布开始，或基于示例快速创建可编辑图纸。'}
            </p>
          </div>
          <button
            type="button"
            className="new-canvas-close"
            onClick={onClose}
            aria-label={isEn ? 'Close' : '关闭'}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="new-canvas-body">
          <label className="new-canvas-field">
            <span>{isEn ? 'Drawing name' : '图纸名称'}</span>
            <input
              autoFocus
              data-autofocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label={t('topbar.docTitleAria')}
            />
          </label>

          <div className="new-canvas-template-head">
            <LayoutTemplate size={15} aria-hidden="true" />
            <span>{isEn ? 'Start from a template (optional)' : '基于模板创建（可选）'}</span>
          </div>
          <div className="new-canvas-template-grid">
            {STARTER_TEMPLATES.map((template) => {
              const selected = selectedTemplate === template.key
              return (
                <button
                  type="button"
                  key={template.key}
                  data-template-key={template.key}
                  className={`new-canvas-template-card${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => setSelectedTemplate(template.key)}
                  onDoubleClick={() => createFromTemplate(template.key)}
                >
                  <span className={`new-canvas-template-icon template-${template.key}`}>
                    {renderTemplateIcon(template.key)}
                  </span>
                  <span className="new-canvas-template-title">
                    {isEn ? template.titleEn : template.titleZh}
                  </span>
                  <span className="new-canvas-template-description">
                    {isEn ? template.descEn : template.descZh}
                  </span>
                  <span className="new-canvas-tags">
                    <span className="new-canvas-tag">
                      {isEn ? `Default sheet: ${defaultSheetId}` : `默认页：${defaultSheetId}`}
                    </span>
                    {(isEn ? template.tagsEn : template.tagsZh).map((tag) => (
                      <span className="new-canvas-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="new-canvas-footer">
          <button type="button" className="new-canvas-button secondary" onClick={onClose}>
            {isEn ? 'Cancel' : '取消'}
          </button>
          <button type="button" className="new-canvas-button primary" onClick={handleCreate}>
            {isEn ? 'Create drawing' : '创建图纸'}
          </button>
        </div>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { Boxes, Cpu, FilePlus2, GitBranch, X } from 'lucide-react'
import { useI18n } from '../i18n.js'
import { STARTER_TEMPLATES } from '../templates.js'
import type { TemplateKey } from '../templates.js'

interface NewCanvasDialogProps {
  open: boolean
  onClose: () => void
  onCreate: (doc: ElecanvsDocument, templateKey: TemplateKey) => void
}

function renderTemplateIcon(key: TemplateKey) {
  if (key === 'control-panel') return <Cpu size={18} color="#0284c7" />
  if (key === 'plc-io') return <Boxes size={18} color="#0d9488" />
  if (key === 'device-block') return <GitBranch size={18} color="#7c3aed" />
  return <FilePlus2 size={18} color="#475569" />
}

export function NewCanvasDialog({ open, onClose, onCreate }: NewCanvasDialogProps) {
  const { lang } = useI18n()
  const isEn = lang === 'en'
  const [selected, setSelected] = useState<TemplateKey>('blank')
  const [title, setTitle] = useState('')

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  const activeTpl = STARTER_TEMPLATES.find((t) => t.key === selected) ?? STARTER_TEMPLATES[0]

  const handleConfirm = () => {
    const trimmed = title.trim()
    const nextDoc = activeTpl.build(trimmed || (isEn ? activeTpl.titleEn : activeTpl.titleZh))
    setTitle('')
    onCreate(nextDoc, selected)
  }

  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.42)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Create new drawing' : '新建图纸'}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 620,
          background: '#ffffff',
          borderRadius: 12,
          border: '1px solid #cbd5e1',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.2)',
          overflow: 'hidden',
          color: '#0f172a',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid #e2e8f0',
            background: '#f8fafc',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 14 }}>
            {isEn ? 'New Drawing / Template' : '新建图纸 / 选择入门模板'}
          </div>
          <button
            type="button"
            aria-label={isEn ? 'Close' : '关闭'}
            onClick={onClose}
            style={{
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: '#64748b',
              padding: 4,
              borderRadius: 4,
              display: 'inline-flex',
            }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <span style={{ fontWeight: 600, color: '#334155' }}>
              {isEn ? 'Drawing title (optional)' : '图纸名称（可选）'}
            </span>
            <input
              type="text"
              autoFocus
              value={title}
              placeholder={isEn ? activeTpl.titleEn : activeTpl.titleZh}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleConfirm()
                }
              }}
              style={{
                padding: '7px 10px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                fontSize: 13,
                outline: 'none',
              }}
            />
          </label>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 10,
            }}
          >
            {STARTER_TEMPLATES.map((tpl) => {
              const isSelected = tpl.key === selected
              return (
                <button
                  key={tpl.key}
                  type="button"
                  data-template-key={tpl.key}
                  aria-pressed={isSelected}
                  onClick={() => setSelected(tpl.key)}
                  onDoubleClick={() => {
                    const trimmed = title.trim()
                    const nextDoc = tpl.build(trimmed || (isEn ? tpl.titleEn : tpl.titleZh))
                    setTitle('')
                    onCreate(nextDoc, tpl.key)
                  }}
                  style={{
                    textAlign: 'left',
                    padding: 12,
                    borderRadius: 8,
                    border: isSelected ? '2px solid #0284c7' : '1px solid #cbd5e1',
                    background: isSelected ? '#f0f9ff' : '#ffffff',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {renderTemplateIcon(tpl.key)}
                    <span style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
                      {isEn ? tpl.titleEn : tpl.titleZh}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#475569', lineHeight: 1.45 }}>
                    {isEn ? tpl.descEn : tpl.descZh}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 5,
                      marginTop: 'auto',
                      paddingTop: 4,
                    }}
                  >
                    {(isEn ? tpl.tagsEn : tpl.tagsZh).map((tag) => (
                      <span
                        key={tag}
                        style={{
                          fontSize: 10.5,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: isSelected ? '#e0f2fe' : '#f1f5f9',
                          color: isSelected ? '#0369a1' : '#475569',
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                    <span style={{ fontSize: 10.5, color: '#64748b', marginLeft: 'auto' }}>
                      {isEn
                        ? `${tpl.stats.sheets}S · ${tpl.stats.devices}D · ${tpl.stats.wires}W`
                        : `${tpl.stats.sheets}页 · ${tpl.stats.devices}设备 · ${tpl.stats.wires}线`}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '10px 16px',
            borderTop: '1px solid #e2e8f0',
            background: '#f8fafc',
          }}
        >
          <button type="button" className="btn" onClick={onClose}>
            {isEn ? 'Cancel' : '取消'}
          </button>
          <button type="button" className="btn primary" onClick={handleConfirm}>
            {isEn ? 'Create drawing' : '创建图纸'}
          </button>
        </div>
      </div>
    </div>
  )
}

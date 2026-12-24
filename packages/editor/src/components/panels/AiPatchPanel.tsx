import type { ElecanvsDocument } from '@elecanvs/ir'
import { Plus, Sparkles } from 'lucide-react'
import { DEFAULT_PATCH_PRESETS } from '../../constants.js'
import { useI18n } from '../../i18n.js'

interface AiPatchPanelProps {
  patchJson: string
  patchMsg: string
  previewDoc: ElecanvsDocument | null
  onChangePatchJson: (value: string) => void
  onChangePatchMsg: (value: string) => void
  onPreviewPatch: () => void
  onApplyPreview: () => void
  onRejectPreview: () => void
}

export function AiPatchPanel({
  patchJson,
  patchMsg,
  previewDoc,
  onChangePatchJson,
  onChangePatchMsg,
  onPreviewPatch,
  onApplyPreview,
  onRejectPreview,
}: AiPatchPanelProps) {
  const { lt } = useI18n()
  return (
    <div>
      <div className="hint-box" style={{ marginBottom: 10 }}>
        <strong>{lt('AI 结构化补丁 (Patch + Diff 预览)')}</strong>
        <br />
        {lt('在 ')}
        <code>dsh</code>
        {lt(' 中 Agent 调用 ')}
        <code>elecanvs_apply_patch</code>
        {lt(' 会生成如下 JSON 操作。先点击「预览 Diff」在画布上高亮审阅，再决定是否应用。')}
      </div>
      <div className="btn-row" style={{ marginBottom: 8 }}>
        {DEFAULT_PATCH_PRESETS.map((p) => (
          <button
            key={p.label}
            className="btn"
            onClick={() => {
              onChangePatchJson(JSON.stringify(p.ops, null, 2))
              onChangePatchMsg('')
            }}
          >
            <Plus size={12} /> {lt(p.label)}
          </button>
        ))}
      </div>
      <div className="field">
        <label>PatchOperation[] JSON</label>
        <textarea rows={9} value={patchJson} onChange={(e) => onChangePatchJson(e.target.value)} />
      </div>
      <div className="btn-row" style={{ marginBottom: 10 }}>
        <button className="btn primary" onClick={onPreviewPatch}>
          <Sparkles size={13} /> {lt('预览 Diff')}
        </button>
        {previewDoc && (
          <>
            <button
              className="btn primary"
              style={{ background: '#16a34a', borderColor: '#16a34a' }}
              onClick={onApplyPreview}
            >
              {lt('确认应用')}
            </button>
            <button className="btn" onClick={onRejectPreview}>
              {lt('放弃')}
            </button>
          </>
        )}
      </div>
      {patchMsg && (
        <div className="hint-box" style={{ whiteSpace: 'pre-wrap' }}>
          {patchMsg}
        </div>
      )}
    </div>
  )
}

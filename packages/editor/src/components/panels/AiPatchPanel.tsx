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
      <div className="hint-box hint-box-spaced">
        <strong>{lt('AI 结构化补丁 (Patch + Diff 预览)')}</strong>
        <br />
        {lt('在 ')}
        <code>dsh</code>
        {lt(' 中 Agent 调用 ')}
        <code>elecanvs_apply_patch</code>
        {lt(' 会生成如下 JSON 操作。先点击「预览 Diff」在画布上高亮审阅，再决定是否应用。')}
      </div>
      {previewDoc && (
        <div className="hint-box hint-box-spaced" data-testid="preview-readonly-notice">
          <strong>{lt('Diff 预览只读中')}</strong>
          <br />
          {lt('当前画布与属性面板已锁定；请先点击「确认应用」或「放弃」再继续编辑。')}
        </div>
      )}
      <div className="btn-row btn-row-compact">
        {DEFAULT_PATCH_PRESETS.map((p) => (
          <button
            key={p.label}
            className="btn"
            disabled={Boolean(previewDoc)}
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
        <textarea
          rows={9}
          value={patchJson}
          disabled={Boolean(previewDoc)}
          onChange={(e) => onChangePatchJson(e.target.value)}
        />
      </div>
      <div className="btn-row btn-row-spaced">
        <button className="btn primary" onClick={onPreviewPatch} disabled={Boolean(previewDoc)}>
          <Sparkles size={13} /> {lt('预览 Diff')}
        </button>
        {previewDoc && (
          <>
            <button className="btn primary success" onClick={onApplyPreview}>
              {lt('确认应用')}
            </button>
            <button className="btn" onClick={onRejectPreview}>
              {lt('放弃')}
            </button>
          </>
        )}
      </div>
      {patchMsg && <div className="hint-box hint-box-pre">{patchMsg}</div>}
    </div>
  )
}

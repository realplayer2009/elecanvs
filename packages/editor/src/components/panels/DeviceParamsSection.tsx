import { getDocumentSheets } from '@elecanvs/ir'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { ArrowRight, PanelsTopLeft, Settings2 } from 'lucide-react'
import { DEVICE_PARAM_FIELDS } from '../../deviceParams.js'
import {
  POWER_SUPPLY_OUTPUT_VOLTAGE_OPTIONS,
  getPowerSupplyOutputVoltage,
} from '../../powerSupplyVoltage.js'
import type { EditorDocumentCommand } from '../../editorCommands.js'
import { useI18n } from '../../i18n.js'

interface DeviceParamsSectionProps {
  device: Device
  isPowerSupply: boolean
  onCommand: (command: EditorDocumentCommand) => void
  onUpdateMeta: (patch: Record<string, string | number | boolean | undefined>) => void
  onUpdatePowerSupplyVoltage: (voltage: string) => void
}

/** Editable BOM / selection metadata section for standard devices. */
export function DeviceParamsSection({
  device,
  isPowerSupply,
  onCommand,
  onUpdateMeta,
  onUpdatePowerSupplyVoltage,
}: DeviceParamsSectionProps) {
  const { lt } = useI18n()
  return (
    <details className="field device-params-box" open>
      <summary className="panel-section-summary">{lt('元件参数（选型 / BOM）')}</summary>
      <div className="device-params-grid">
        <div className="field">
          <label>{lt('制造商')}</label>
          <input
            data-testid="device-manufacturer"
            value={device.manufacturer ?? ''}
            placeholder={lt('如 正泰 / 施耐德 / 西门子')}
            onChange={(e) =>
              onCommand({
                type: 'patch-device',
                id: device.id,
                patch: { manufacturer: e.target.value },
              })
            }
          />
        </div>
        <div className="field">
          <label>{lt('关联位号组')}</label>
          <input
            data-testid="device-cross-ref"
            value={device.crossRefGroup ?? ''}
            placeholder={lt('如 KM1 / KA2')}
            onChange={(e) =>
              onCommand({
                type: 'patch-device',
                id: device.id,
                patch: { crossRefGroup: e.target.value },
              })
            }
          />
        </div>
        {DEVICE_PARAM_FIELDS.map((field) => {
          const outputVoltage = isPowerSupply && field.key === 'ratedVoltage'
          const label = outputVoltage ? lt('输出电压') : lt(field.label)
          return (
            <div key={field.key} className={`field ${field.wide ? 'is-wide' : ''}`}>
              <label>{label}</label>
              <input
                data-testid={`device-param-${field.key}`}
                aria-label={label}
                value={
                  outputVoltage
                    ? getPowerSupplyOutputVoltage(device)
                    : String(device.meta?.[field.key] ?? '')
                }
                placeholder={lt(outputVoltage ? '如 DC 24V' : field.placeholder)}
                list={outputVoltage ? 'power-supply-output-voltage-options' : undefined}
                onChange={(e) =>
                  outputVoltage
                    ? onUpdatePowerSupplyVoltage(e.target.value)
                    : onUpdateMeta({ [field.key]: e.target.value })
                }
              />
            </div>
          )
        })}
      </div>
      {isPowerSupply && (
        <datalist id="power-supply-output-voltage-options">
          {POWER_SUPPLY_OUTPUT_VOLTAGE_OPTIONS.map((voltage) => (
            <option key={voltage} value={voltage} />
          ))}
        </datalist>
      )}
    </details>
  )
}

interface DeviceSubdiagramSectionProps {
  doc: ElecanvsDocument
  device: Device
  activeSheetId: string
  onChangeChildSheetId: (sheetId: string) => void
  onEnterSubdiagram?: (sheetId: string) => void
  onWrapAsSubdiagram?: (deviceId: string) => void
  onCreateSubsheetView?: (deviceId: string) => void
  onEnsureSubsheetInterfaces?: (deviceId: string) => void
}

/** Nested subdiagram link/open/embed/wrap controls for a device. */
export function DeviceSubdiagramSection({
  doc,
  device,
  activeSheetId,
  onChangeChildSheetId,
  onEnterSubdiagram,
  onWrapAsSubdiagram,
  onCreateSubsheetView,
  onEnsureSubsheetInterfaces,
}: DeviceSubdiagramSectionProps) {
  const { lt, lang } = useI18n()
  const currentSheetId = device.sheetId ?? activeSheetId
  const candidateSheets = getDocumentSheets(doc).filter((s) => s.id !== currentSheetId)
  const linkedId = device.childSheetId ?? ''
  const linkedSheet = linkedId ? candidateSheets.find((s) => s.id === linkedId) : undefined

  return (
    <details
      className={`field subdiagram-field ${linkedId ? 'is-linked' : ''}`}
      open={Boolean(linkedId)}
    >
      <summary className="subdiagram-summary">
        <span>{lang === 'en' ? 'Nested subdiagram' : '嵌套子图'}</span>
        {linkedId && <span className="subdiagram-chip">{linkedId}</span>}
      </summary>
      <div className="subdiagram-content">
        <select
          aria-label={lang === 'en' ? 'Nested subdiagram' : '嵌套子图'}
          value={linkedId}
          onChange={(e) => onChangeChildSheetId(e.target.value)}
        >
          <option value="">{lang === 'en' ? '— Unlinked —' : '— 未关联 —'}</option>
          {linkedId && !linkedSheet && (
            <option value={linkedId}>
              {linkedId}
              {lang === 'en' ? ' (missing)' : '（不存在）'}
            </option>
          )}
          {candidateSheets.map((sheet) => (
            <option key={sheet.id} value={sheet.id}>
              {sheet.id} · {sheet.name}
            </option>
          ))}
        </select>
        {linkedId ? (
          <>
            <button
              type="button"
              className="btn secondary full-width"
              disabled={!linkedSheet || !onEnterSubdiagram}
              onClick={() => onEnterSubdiagram?.(linkedId)}
            >
              <ArrowRight size={13} /> {lang === 'en' ? 'Open subdiagram' : '进入子图'}
            </button>
            {onCreateSubsheetView && (
              <button
                type="button"
                className="btn secondary full-width"
                data-testid="create-subsheet-view-btn"
                onClick={() => onCreateSubsheetView(device.id)}
              >
                <PanelsTopLeft size={13} />{' '}
                {lang === 'en' ? 'Embed internal diagram' : '内嵌内部图'}
              </button>
            )}
            {onEnsureSubsheetInterfaces && (
              <button
                type="button"
                className="btn secondary full-width"
                data-testid="ensure-subsheet-interfaces-btn"
                onClick={() => onEnsureSubsheetInterfaces(device.id)}
              >
                <Settings2 size={13} /> {lang === 'en' ? 'Ensure interface nodes' : '补齐接口节点'}
              </button>
            )}
            {!linkedSheet && (
              <div className="subdiagram-warning">
                {lt('目标子图「{id}」不存在，请重新选择或解除关联。', { id: linkedId })}
              </div>
            )}
          </>
        ) : (
          onWrapAsSubdiagram && (
            <button
              type="button"
              className="btn secondary full-width"
              onClick={() => onWrapAsSubdiagram(device.id)}
            >
              {lang === 'en' ? 'Wrap as subdiagram' : '生成内部子图'}
            </button>
          )
        )}
      </div>
    </details>
  )
}

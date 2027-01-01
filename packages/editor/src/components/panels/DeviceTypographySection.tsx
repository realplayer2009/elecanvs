import {
  DEVICE_FONT_SIZE_MAX,
  DEVICE_FONT_SIZE_META_KEYS,
  DEVICE_FONT_SIZE_MIN,
  getDeviceFontSize,
  normalizeDeviceFontSize,
} from '@elecanvs/ir'
import type { Device } from '@elecanvs/ir'
import { isPowerFlagSymbolId, type SymbolDefinition } from '@elecanvs/symbols'
import {
  deviceSupportsLabelVisibility,
  deviceSupportsPortLabelVisibility,
  isDeviceLabelHidden,
  isDevicePortLabelsHidden,
  type DeviceLabelKind,
} from '../../deviceLabelVisibility.js'
import { isGenericComponent } from '../../genericComponent.js'
import { isRelayStripDevice } from '../../relayStrip.js'
import { useI18n } from '../../i18n.js'
import { NumberField } from '../NumberField.js'

/** Quick-pick sizes offered for per-device text overrides (px). */
const DEVICE_FONT_SIZE_PRESETS = [10, 12, 14, 18, 24] as const

interface DeviceFontSizeRowProps {
  label: string
  testId: string
  value: number | undefined
  placeholder: string
  onChange: (value: number | undefined) => void
}

/** One editable text layer of a device: numeric input plus quick-pick buttons. */
function DeviceFontSizeRow({
  label,
  testId,
  value,
  placeholder,
  onChange,
}: DeviceFontSizeRowProps) {
  return (
    <div className="field">
      <label>{label}</label>
      <NumberField
        data-testid={testId}
        aria-label={label}
        min={DEVICE_FONT_SIZE_MIN}
        max={DEVICE_FONT_SIZE_MAX}
        step={0.5}
        live
        allowEmpty
        value={value ?? null}
        placeholder={placeholder}
        onCommit={(next) => onChange(normalizeDeviceFontSize(next))}
      />
      <div className="btn-row text-annotation-presets">
        {DEVICE_FONT_SIZE_PRESETS.map((size) => (
          <button
            key={size}
            type="button"
            className={`btn ${value === size ? 'primary' : 'ghost'}`}
            data-testid={`${testId}-preset-${size}`}
            aria-pressed={value === size}
            onClick={() => onChange(size)}
          >
            {size}
          </button>
        ))}
      </div>
    </div>
  )
}

interface DeviceLabelVisibilityControlsProps {
  device: Device
  onToggleLabelVisibility: (kind: DeviceLabelKind, visible: boolean) => void
  onTogglePortLabelsVisibility: (visible: boolean) => void
}

/** Checkboxes controlling tag/name/port-label visibility on the canvas. */
export function DeviceLabelVisibilityControls({
  device,
  onToggleLabelVisibility,
  onTogglePortLabelsVisibility,
}: DeviceLabelVisibilityControlsProps) {
  const { lt } = useI18n()
  return (
    <>
      {deviceSupportsLabelVisibility(device) && (
        <div className="field">
          <label>{lt('位号 / 名称标签')}</label>
          <div className="device-label-toggles" data-testid="device-label-toggles">
            <label>
              <input
                type="checkbox"
                className="checkbox-input"
                data-testid="device-tag-label-visible"
                checked={!isDeviceLabelHidden(device, 'tag')}
                onChange={(e) => onToggleLabelVisibility('tag', e.target.checked)}
              />
              {lt('显示位号')}
            </label>
            <label>
              <input
                type="checkbox"
                className="checkbox-input"
                data-testid="device-name-label-visible"
                checked={!isDeviceLabelHidden(device, 'name')}
                onChange={(e) => onToggleLabelVisibility('name', e.target.checked)}
              />
              {lt('显示名称')}
            </label>
          </div>
        </div>
      )}
      {deviceSupportsPortLabelVisibility(device) && (
        <div className="field">
          <label>{lt('引脚名称')}</label>
          <div className="device-label-toggles" data-testid="device-port-label-toggles">
            <label>
              <input
                type="checkbox"
                className="checkbox-input"
                data-testid="device-port-labels-visible"
                checked={!isDevicePortLabelsHidden(device)}
                onChange={(e) => onTogglePortLabelsVisibility(e.target.checked)}
              />
              {lt('显示引脚名称')}
            </label>
          </div>
        </div>
      )}
    </>
  )
}

interface DeviceFontSizeSectionProps {
  device: Device
  resolveSymbol?: (symbolId: string) => SymbolDefinition | undefined
  onUpdateMeta: (patch: Record<string, string | number | boolean | undefined>) => void
}

/** Per-device font size controls for tag, name, pin and embedded symbol text. */
export function DeviceFontSizeSection({
  device,
  resolveSymbol,
  onUpdateMeta,
}: DeviceFontSizeSectionProps) {
  const { lt } = useI18n()
  const showsLabelFonts = deviceSupportsLabelVisibility(device)
  const showsPortFont = deviceSupportsPortLabelVisibility(device) && !isGenericComponent(device)
  const showsSymbolFont =
    isGenericComponent(device) ||
    isPowerFlagSymbolId(device.symbolId) ||
    isRelayStripDevice(device) ||
    Boolean(resolveSymbol?.(device.symbolId)?.svgBody.includes('font-size'))
  if (!showsLabelFonts && !showsPortFont && !showsSymbolFont) return null
  const symbolPlaceholder =
    isGenericComponent(device) || isPowerFlagSymbolId(device.symbolId)
      ? lt('自动适配')
      : isRelayStripDevice(device)
        ? lt('默认 10.5')
        : lt('默认')

  return (
    <div className="field" data-testid="device-font-size-section">
      <label>{lt('文字大小')}</label>
      {showsLabelFonts && (
        <>
          <DeviceFontSizeRow
            label={lt('位号字号')}
            testId="device-tag-font-size"
            value={getDeviceFontSize(device, 'tag')}
            placeholder={lt('默认 11.5')}
            onChange={(value) => onUpdateMeta({ [DEVICE_FONT_SIZE_META_KEYS.tag]: value })}
          />
          <DeviceFontSizeRow
            label={lt('名称字号')}
            testId="device-name-font-size"
            value={getDeviceFontSize(device, 'name')}
            placeholder={lt('默认 10.5')}
            onChange={(value) => onUpdateMeta({ [DEVICE_FONT_SIZE_META_KEYS.name]: value })}
          />
        </>
      )}
      {showsPortFont && (
        <DeviceFontSizeRow
          label={lt('引脚字号')}
          testId="device-port-font-size"
          value={getDeviceFontSize(device, 'port')}
          placeholder={lt('默认 8.5')}
          onChange={(value) => onUpdateMeta({ [DEVICE_FONT_SIZE_META_KEYS.port]: value })}
        />
      )}
      {showsSymbolFont && (
        <DeviceFontSizeRow
          label={lt('符号内文字字号')}
          testId="device-symbol-font-size"
          value={getDeviceFontSize(device, 'symbol')}
          placeholder={symbolPlaceholder}
          onChange={(value) => onUpdateMeta({ [DEVICE_FONT_SIZE_META_KEYS.symbol]: value })}
        />
      )}
    </div>
  )
}

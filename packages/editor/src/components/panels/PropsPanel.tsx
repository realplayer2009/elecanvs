import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import {
  DEVICE_FONT_SIZE_MAX,
  DEVICE_FONT_SIZE_META_KEYS,
  DEVICE_FONT_SIZE_MIN,
  explainDevice,
  getDeviceFontSize,
  isDeviceTagLocked,
  getDocumentSheets,
  mergeDevicePortMetadata,
  normalizeDeviceFontSize,
  parseDevicePortDefinitions,
  serializeDevicePortDefinitions,
} from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  DocumentSummary,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
  Sheet,
  Wire,
} from '@elecanvs/ir'
import {
  POWER_FLAG_MAX_TEXT_LENGTH,
  POWER_FLAG_TEXT_META_KEY,
  getPowerFlagPreset,
  isPowerFlagSymbolId,
  resolvePowerFlagText,
  type SymbolDefinition,
} from '@elecanvs/symbols'
import {
  ArrowRight,
  Lock,
  LockOpen,
  Maximize2,
  PanelsTopLeft,
  RotateCcw,
  RotateCw,
  Route,
  Settings2,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { RouteMode } from '../../constants.js'
import { isDeviceLayoutPinned, isDeviceLocked } from '../../deviceLock.js'
import { normalizeDeviceLabelText } from '../../deviceLabelGeometry.js'
import {
  DEVICE_LABEL_HIDDEN_META_KEYS,
  PORT_LABELS_HIDDEN_META_KEY,
  deviceSupportsLabelVisibility,
  deviceSupportsPortLabelVisibility,
  isDeviceLabelHidden,
  isDevicePortLabelsHidden,
  type DeviceLabelKind,
} from '../../deviceLabelVisibility.js'
import {
  MAX_DEVICE_SCALE,
  MIN_DEVICE_SCALE,
  getDeviceScale,
  resetDeviceSize,
  scaleDevice,
  setDeviceScale,
} from '../../deviceScale.js'
import { DEVICE_PARAM_FIELDS } from '../../deviceParams.js'
import { isGenericComponent } from '../../genericComponent.js'
import {
  POWER_SUPPLY_OUTPUT_VOLTAGE_OPTIONS,
  getPowerSupplyOutputVoltage,
  setPowerSupplyOutputVoltage,
} from '../../powerSupplyVoltage.js'
import { isSubsheetViewDevice } from '../../subsheetView.js'
import { isRelayStripDevice } from '../../relayStrip.js'
import { localize, useI18n } from '../../i18n.js'
import {
  NOTE_POINT_FONT_SIZE_PRESETS,
  NOTE_POINT_MAX_FONT_SIZE,
  NOTE_POINT_MIN_FONT_SIZE,
  getNotePointStyle,
  isNotePointDevice,
  normalizeNotePointDotStyle,
} from '../../notePoint.js'
import {
  TEXT_ANNOTATION_FONT_SIZE_PRESETS,
  getTextAnnotationFontSize,
} from '../../textAnnotation.js'
import type { EditorDocumentCommand } from '../../editorCommands.js'
import { NumberField } from '../NumberField.js'
import { GenericComponentPanel } from './GenericComponentPanel.js'
import { SubsheetViewPanel } from './SubsheetViewPanel.js'
import {
  DocumentEmptyPropsSection,
  GroupPropsSection,
  PowerBusPropsSection,
  ReferencePropsSection,
  WirePropsSection,
} from './EntityPropsSections.js'
import { DeviceConnectionsSection } from './DeviceConnectionsSection.js'

/** Quick-pick font sizes offered for text annotations (px). */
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

interface PropsPanelProps {
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  sheets: Sheet[]
  activeSheetId: string
  summary: DocumentSummary
  routeMode: RouteMode
  selectedDevice: Device | undefined
  selectedGroup: GroupBox | undefined
  selectedReference: CrossSheetReference | undefined
  selectedPowerBus: PowerBus | undefined
  selectedWire: Wire | undefined
  onCommand: (command: EditorDocumentCommand) => void
  onDeleteSelected: () => void
  onTraceFromDevice: (device: Device) => void
  onJumpToSheet: (
    targetSheetId: string,
    opts?: { focusCellId?: string; status?: string },
  ) => boolean
  onDuplicateSheet: (sheetId: string) => void
  onReorderSheet: (sheetId: string, toIndex: number) => void
  onStatusMsg: (msg: string) => void
  onSaveGenericComponent: (device: Device) => void
  onSelectNode?: (nodeId: string) => void
  onEnterSubdiagram?: (sheetId: string) => void
  onWrapAsSubdiagram?: (deviceId: string) => void
  onCreateSubsheetView?: (deviceId: string) => void
  onEnsureSubsheetInterfaces?: (deviceId: string) => void
  onConvertSubsheetViewToComponent?: (deviceId: string) => void
  /** Resolves built-in and custom symbols so the panel can detect symbols carrying body text. */
  resolveSymbol?: (symbolId: string) => SymbolDefinition | undefined
}

export function PropsPanel({
  doc,
  effectiveDoc,
  sheets,
  activeSheetId,
  summary,
  routeMode,
  selectedDevice,
  selectedGroup,
  selectedReference,
  selectedPowerBus,
  selectedWire,
  onCommand,
  onDeleteSelected,
  onTraceFromDevice,
  onJumpToSheet,
  onDuplicateSheet,
  onReorderSheet,
  onStatusMsg,
  onSaveGenericComponent,
  onSelectNode,
  onEnterSubdiagram,
  onWrapAsSubdiagram,
  onCreateSubsheetView,
  onEnsureSubsheetInterfaces,
  onConvertSubsheetViewToComponent,
  resolveSymbol,
}: PropsPanelProps) {
  const { lt, lang } = useI18n()
  const [portDraft, setPortDraft] = useState('')
  const [portMsg, setPortMsg] = useState('')
  const deviceNameInputRef = useRef<HTMLTextAreaElement | null>(null)

  // Grow the multi-line name editor with its content so explicit Ctrl+Enter
  // line breaks are visible while editing; very long names scroll internally.
  useLayoutEffect(() => {
    const input = deviceNameInputRef.current
    if (!input) return
    input.style.height = 'auto'
    const nextHeight = Math.min(Math.max(input.scrollHeight, 32), 180)
    input.style.height = `${nextHeight}px`
    input.style.overflowY = input.scrollHeight > 180 ? 'auto' : 'hidden'
  }, [selectedDevice?.id, selectedDevice?.name])

  const applyDeviceName = (value: string) => {
    if (!selectedDevice) return
    onCommand({
      type: 'patch-device',
      id: selectedDevice.id,
      patch: { name: normalizeDeviceLabelText(value) },
    })
  }

  const handleDeviceNameKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      const input = event.currentTarget
      const start = input.selectionStart ?? input.value.length
      const end = input.selectionEnd ?? start
      applyDeviceName(`${input.value.slice(0, start)}\n${input.value.slice(end)}`)
      requestAnimationFrame(() => {
        if (!input.isConnected) return
        input.focus()
        const caret = start + 1
        input.setSelectionRange(caret, caret)
      })
      return
    }
    // Plain Enter must not add a line break; only Ctrl/Cmd+Enter does.
    event.preventDefault()
  }

  // Sync draft state when selected device or its ports change externally
  const [prevDevId, setPrevDevId] = useState<string | undefined>(selectedDevice?.id)
  const [prevDevPorts, setPrevDevPorts] = useState(selectedDevice?.ports)
  if (prevDevId !== selectedDevice?.id || prevDevPorts !== selectedDevice?.ports) {
    setPrevDevId(selectedDevice?.id)
    setPrevDevPorts(selectedDevice?.ports)
    if (!selectedDevice) {
      setPortDraft('')
      setPortMsg('')
    } else {
      setPortDraft(serializeDevicePortDefinitions(selectedDevice.ports))
      setPortMsg('')
    }
  }

  const applyPortDefinitions = () => {
    if (!selectedDevice) return
    try {
      const ports = mergeDevicePortMetadata(
        selectedDevice.ports,
        parseDevicePortDefinitions(portDraft),
      )
      const portIds = new Set(ports.map((p) => p.id))
      const removedCount = selectedDevice.ports.filter((p) => !portIds.has(p.id)).length
      onCommand({ type: 'patch-device', id: selectedDevice.id, patch: { ports } })
      setPortMsg(
        localize('已应用 {n} 个引脚{removed}。', {
          n: ports.length,
          removed: removedCount ? localize('，移除 {n} 个旧引脚及其导线', { n: removedCount }) : '',
        }),
      )
      onStatusMsg(localize('{tag} 引脚配置已更新', { tag: selectedDevice.tag }))
    } catch (error) {
      setPortMsg(localize('引脚配置错误：{msg}', { msg: (error as Error).message }))
    }
  }

  const setDeviceRotation = (rotation: number) => {
    if (!selectedDevice) return
    if (isDeviceLocked(selectedDevice)) return
    const normalized = ((Math.round(rotation) % 360) + 360) % 360
    onCommand({ type: 'patch-device', id: selectedDevice.id, patch: { rotation: normalized } })
    onStatusMsg(localize('{tag} 已旋转至 {angle}°', { tag: selectedDevice.tag, angle: normalized }))
  }

  const setDeviceCoordinate = (axis: 'x' | 'y', value: number) => {
    if (!selectedDevice || isDeviceLocked(selectedDevice) || !Number.isFinite(value)) return
    onCommand({
      type: 'patch-device',
      id: selectedDevice.id,
      patch: { [axis]: Math.round(value) },
    })
  }

  const scaleSelectedDevice = (factor: number) => {
    if (!selectedDevice) return
    if (isDeviceLocked(selectedDevice)) return
    const next = scaleDevice(selectedDevice, factor)
    onCommand({ type: 'update-device', device: next })
    onStatusMsg(
      localize('{tag} 已缩放至 {scale}%', {
        tag: selectedDevice.tag,
        scale: Math.round(getDeviceScale(next) * 100),
      }),
    )
  }

  /** Apply an absolute scale (1 = original size) from the editable percentage input. */
  const setSelectedDeviceScale = (scale: number) => {
    if (!selectedDevice) return
    if (isDeviceLocked(selectedDevice)) return
    const next = setDeviceScale(selectedDevice, scale)
    onCommand({ type: 'update-device', device: next })
    onStatusMsg(
      localize('{tag} 已缩放至 {scale}%', {
        tag: selectedDevice.tag,
        scale: Math.round(getDeviceScale(next) * 100),
      }),
    )
  }

  const resetSelectedDeviceSize = () => {
    if (!selectedDevice) return
    if (isDeviceLocked(selectedDevice)) return
    const next = resetDeviceSize(selectedDevice)
    onCommand({ type: 'update-device', device: next })
    onStatusMsg(localize('{tag} 尺寸已复原', { tag: selectedDevice.tag }))
  }

  const setDeviceChildSheetId = (nextSheetId: string) => {
    if (!selectedDevice) return
    const trimmed = nextSheetId.trim()
    onCommand({
      type: 'patch-device',
      id: selectedDevice.id,
      patch: { childSheetId: trimmed || undefined },
    })
    onStatusMsg(
      trimmed
        ? localize('已将 {tag} 关联到子图 {sheet}', {
            tag: selectedDevice.tag,
            sheet: trimmed,
          })
        : localize('已解除 {tag} 的子图关联', { tag: selectedDevice.tag }),
    )
  }

  const updateSelectedDevice = (next: Device) => {
    const portIds = new Set(next.ports.map((port) => port.id))
    const removedPortIds = new Set(
      (selectedDevice?.ports ?? []).filter((port) => !portIds.has(port.id)).map((port) => port.id),
    )
    const affectedWires =
      removedPortIds.size === 0
        ? []
        : doc.wires.filter(
            (wire) =>
              (wire.source.deviceId === next.id && removedPortIds.has(wire.source.portId)) ||
              (wire.target.deviceId === next.id && removedPortIds.has(wire.target.portId)),
          )
    if (
      affectedWires.length > 0 &&
      !window.confirm(
        localize('删除 {count} 个端口将同时删除 {wires} 条已连接导线，是否继续？', {
          count: removedPortIds.size,
          wires: affectedWires.length,
        }),
      )
    ) {
      return
    }
    onCommand({ type: 'update-device', device: next })
  }

  const deviceLocked = isDeviceLocked(selectedDevice)
  const deviceLayoutPinned = isDeviceLayoutPinned(selectedDevice)
  const deviceTagLocked = isDeviceTagLocked(selectedDevice)
  const isPowerSupply = selectedDevice?.symbolId === 'power_supply'
  if (selectedDevice && isSubsheetViewDevice(selectedDevice)) {
    return (
      <SubsheetViewPanel
        doc={doc}
        sheets={sheets}
        device={selectedDevice}
        activeSheetId={activeSheetId}
        locked={deviceLocked}
        onCommand={onCommand}
        onDeleteSelected={onDeleteSelected}
        onEnterSubdiagram={onEnterSubdiagram}
        onEnsureSubsheetInterfaces={onEnsureSubsheetInterfaces}
        onConvertSubsheetViewToComponent={onConvertSubsheetViewToComponent}
        onJumpToSheet={onJumpToSheet}
        onStatusMsg={onStatusMsg}
      />
    )
  }
  const notePointStyle =
    selectedDevice && isNotePointDevice(selectedDevice)
      ? getNotePointStyle(selectedDevice)
      : undefined
  const updateSelectedDeviceMeta = (
    changes: Record<string, string | number | boolean | undefined>,
  ) => {
    if (!selectedDevice) return
    onCommand({ type: 'patch-device-meta', id: selectedDevice.id, meta: changes })
  }
  const updatePowerSupplyOutputVoltage = (value: string) => {
    if (!selectedDevice) return
    const next = setPowerSupplyOutputVoltage(selectedDevice, value)
    onCommand({
      type: 'patch-device',
      id: selectedDevice.id,
      patch: { meta: next.meta, ports: next.ports, spec: next.spec },
    })
  }
  const updateNotePointMeta = (changes: Record<string, string | number | boolean>) => {
    if (!selectedDevice) return
    onCommand({ type: 'patch-device-meta', id: selectedDevice.id, meta: changes })
  }
  const toggleDeviceLock = () => {
    if (!selectedDevice) return
    const locked = !deviceLocked
    onCommand({ type: 'patch-device-meta', id: selectedDevice.id, meta: { locked } })
    onStatusMsg(
      locked
        ? localize('{tag} 已锁定，位置与尺寸保持不变', { tag: selectedDevice.tag })
        : localize('{tag} 已解锁，可以重新调整', { tag: selectedDevice.tag }),
    )
  }
  const toggleDeviceLayoutPosition = () => {
    if (!selectedDevice || deviceLocked) return
    const layoutPinned = !deviceLayoutPinned
    updateSelectedDeviceMeta({ layoutPinned })
    onStatusMsg(
      layoutPinned
        ? lang === 'en'
          ? `${selectedDevice.tag} position pinned for automatic layout; manual editing remains available`
          : localize('{tag} 已固定布局位置，仍可手动编辑', { tag: selectedDevice.tag })
        : lang === 'en'
          ? `${selectedDevice.tag} position unpinned for automatic layout`
          : localize('{tag} 已取消固定布局位置', { tag: selectedDevice.tag }),
    )
  }
  const toggleDeviceTagLock = () => {
    if (!selectedDevice) return
    const locked = !deviceTagLocked
    onCommand({
      type: 'patch-device-meta',
      id: selectedDevice.id,
      meta: { tagLocked: locked },
    })
    onStatusMsg(
      locked
        ? localize('{tag} 位号已锁定，名称与参数不受影响', { tag: selectedDevice.tag })
        : localize('{tag} 位号已解锁', { tag: selectedDevice.tag }),
    )
  }
  const toggleDeviceLabelVisibility = (kind: DeviceLabelKind, visible: boolean) => {
    if (!selectedDevice) return
    onCommand({
      type: 'patch-device-meta',
      id: selectedDevice.id,
      meta: { [DEVICE_LABEL_HIDDEN_META_KEYS[kind]]: visible ? undefined : true },
    })
    const label = kind === 'tag' ? localize('位号') : localize('名称')
    onStatusMsg(
      visible
        ? localize('{tag} 的{label}已显示', { tag: selectedDevice.tag, label })
        : localize('{tag} 的{label}已隐藏', { tag: selectedDevice.tag, label }),
    )
  }
  const toggleDevicePortLabelsVisibility = (visible: boolean) => {
    if (!selectedDevice) return
    onCommand({
      type: 'patch-device-meta',
      id: selectedDevice.id,
      meta: { [PORT_LABELS_HIDDEN_META_KEY]: visible ? undefined : true },
    })
    onStatusMsg(
      visible
        ? localize('{tag} 的{label}已显示', {
            tag: selectedDevice.tag,
            label: localize('引脚名称'),
          })
        : localize('{tag} 的{label}已隐藏', {
            tag: selectedDevice.tag,
            label: localize('引脚名称'),
          }),
    )
  }

  // Text layers that carry an editable font size for the selected device.
  const deviceShowsLabelFonts = selectedDevice
    ? deviceSupportsLabelVisibility(selectedDevice)
    : false
  const deviceShowsPortFont =
    selectedDevice !== undefined &&
    deviceSupportsPortLabelVisibility(selectedDevice) &&
    !isGenericComponent(selectedDevice)
  const deviceShowsSymbolFont =
    selectedDevice !== undefined &&
    (isGenericComponent(selectedDevice) ||
      isPowerFlagSymbolId(selectedDevice.symbolId) ||
      isRelayStripDevice(selectedDevice) ||
      Boolean(resolveSymbol?.(selectedDevice.symbolId)?.svgBody.includes('font-size')))
  const deviceSymbolFontPlaceholder = selectedDevice
    ? isGenericComponent(selectedDevice) || isPowerFlagSymbolId(selectedDevice.symbolId)
      ? lt('自动适配')
      : isRelayStripDevice(selectedDevice)
        ? lt('默认 10.5')
        : lt('默认')
    : ''

  return (
    <div>
      {selectedDevice ? (
        <>
          <div className="field">
            <label>{lt('位号 (Tag)')}</label>
            <input
              data-testid="device-tag-input"
              value={selectedDevice.tag}
              disabled={deviceTagLocked}
              onChange={(e) =>
                onCommand({
                  type: 'patch-device',
                  id: selectedDevice.id,
                  patch: { tag: e.target.value },
                })
              }
            />
            <button
              type="button"
              className="btn secondary full-width"
              data-testid="device-tag-lock"
              aria-pressed={deviceTagLocked}
              title={lt('只锁定位号，不影响名称、参数和位置')}
              onClick={toggleDeviceTagLock}
            >
              {deviceTagLocked ? <Lock size={14} /> : <LockOpen size={14} />}
              {deviceTagLocked ? lt('位号已锁定 · 点击解锁') : lt('锁定位号')}
            </button>
          </div>
          <div className="field">
            <label>{lt('名称')}</label>
            <textarea
              ref={deviceNameInputRef}
              className="device-name-input"
              data-testid="device-name-input"
              aria-label={lt('名称')}
              value={selectedDevice.name}
              rows={1}
              onChange={(e) => applyDeviceName(e.target.value)}
              onKeyDown={handleDeviceNameKeyDown}
            />
            <div className="hint-box hint-spaced">{lt('Ctrl+Enter 换行')}</div>
          </div>
          {deviceSupportsLabelVisibility(selectedDevice) && (
            <div className="field">
              <label>{lt('位号 / 名称标签')}</label>
              <div className="device-label-toggles" data-testid="device-label-toggles">
                <label>
                  <input
                    type="checkbox"
                    className="checkbox-input"
                    data-testid="device-tag-label-visible"
                    checked={!isDeviceLabelHidden(selectedDevice, 'tag')}
                    onChange={(e) => toggleDeviceLabelVisibility('tag', e.target.checked)}
                  />
                  {lt('显示位号')}
                </label>
                <label>
                  <input
                    type="checkbox"
                    className="checkbox-input"
                    data-testid="device-name-label-visible"
                    checked={!isDeviceLabelHidden(selectedDevice, 'name')}
                    onChange={(e) => toggleDeviceLabelVisibility('name', e.target.checked)}
                  />
                  {lt('显示名称')}
                </label>
              </div>
            </div>
          )}
          {deviceSupportsPortLabelVisibility(selectedDevice) && (
            <div className="field">
              <label>{lt('引脚名称')}</label>
              <div className="device-label-toggles" data-testid="device-port-label-toggles">
                <label>
                  <input
                    type="checkbox"
                    className="checkbox-input"
                    data-testid="device-port-labels-visible"
                    checked={!isDevicePortLabelsHidden(selectedDevice)}
                    onChange={(e) => toggleDevicePortLabelsVisibility(e.target.checked)}
                  />
                  {lt('显示引脚名称')}
                </label>
              </div>
            </div>
          )}
          {isPowerFlagSymbolId(selectedDevice.symbolId) && (
            <div className="field">
              <label>{lt('电源文字')}</label>
              <input
                data-testid="power-flag-text"
                aria-label={lt('电源文字')}
                value={resolvePowerFlagText(selectedDevice)}
                maxLength={POWER_FLAG_MAX_TEXT_LENGTH}
                placeholder={getPowerFlagPreset(selectedDevice.symbolId)?.label ?? ''}
                onChange={(e) => {
                  const text = e.target.value
                  onCommand({
                    type: 'patch-device-meta',
                    id: selectedDevice.id,
                    meta: { [POWER_FLAG_TEXT_META_KEY]: text },
                  })
                }}
              />
              <div className="hint-box hint-spaced">
                {lt('显示在符号内的文字，最多 {n} 个字符；留空则不显示文字。', {
                  n: POWER_FLAG_MAX_TEXT_LENGTH,
                })}
              </div>
            </div>
          )}
          {(deviceShowsLabelFonts || deviceShowsPortFont || deviceShowsSymbolFont) && (
            <div className="field" data-testid="device-font-size-section">
              <label>{lt('文字大小')}</label>
              {deviceShowsLabelFonts && (
                <>
                  <DeviceFontSizeRow
                    label={lt('位号字号')}
                    testId="device-tag-font-size"
                    value={getDeviceFontSize(selectedDevice, 'tag')}
                    placeholder={lt('默认 11.5')}
                    onChange={(value) =>
                      updateSelectedDeviceMeta({ [DEVICE_FONT_SIZE_META_KEYS.tag]: value })
                    }
                  />
                  <DeviceFontSizeRow
                    label={lt('名称字号')}
                    testId="device-name-font-size"
                    value={getDeviceFontSize(selectedDevice, 'name')}
                    placeholder={lt('默认 10.5')}
                    onChange={(value) =>
                      updateSelectedDeviceMeta({ [DEVICE_FONT_SIZE_META_KEYS.name]: value })
                    }
                  />
                </>
              )}
              {deviceShowsPortFont && (
                <DeviceFontSizeRow
                  label={lt('引脚字号')}
                  testId="device-port-font-size"
                  value={getDeviceFontSize(selectedDevice, 'port')}
                  placeholder={lt('默认 8.5')}
                  onChange={(value) =>
                    updateSelectedDeviceMeta({ [DEVICE_FONT_SIZE_META_KEYS.port]: value })
                  }
                />
              )}
              {deviceShowsSymbolFont && (
                <DeviceFontSizeRow
                  label={lt('符号内文字字号')}
                  testId="device-symbol-font-size"
                  value={getDeviceFontSize(selectedDevice, 'symbol')}
                  placeholder={deviceSymbolFontPlaceholder}
                  onChange={(value) =>
                    updateSelectedDeviceMeta({ [DEVICE_FONT_SIZE_META_KEYS.symbol]: value })
                  }
                />
              )}
            </div>
          )}
          <div className="field">
            <label>{lt('元件锁定')}</label>
            <button
              type="button"
              className="btn secondary"
              data-testid="device-lock-toggle"
              aria-pressed={deviceLocked}
              onClick={toggleDeviceLock}
            >
              {deviceLocked ? <Lock size={14} /> : <LockOpen size={14} />}
              {deviceLocked ? lt('已锁定 · 点击解锁') : lt('未锁定 · 点击锁定')}
            </button>
          </div>
          <div className="field">
            <label>
              <input
                type="checkbox"
                className="checkbox-input"
                data-testid="device-layout-position-pin"
                checked={deviceLayoutPinned}
                disabled={deviceLocked}
                aria-describedby="device-layout-position-hint"
                onChange={toggleDeviceLayoutPosition}
              />
              {lang === 'en' ? 'Pin layout position' : lt('锁定布局位置')}
            </label>
            <div
              className="hint-box hint-spaced"
              id="device-layout-position-hint"
              data-testid="device-layout-position-hint"
            >
              {deviceLocked
                ? lang === 'en'
                  ? 'The device is fully locked, so automatic layout always keeps its current position.'
                  : lt('元件已锁定，自动布局始终固定当前位置；此处开关不可用。')
                : lang === 'en'
                  ? 'Pin only the automatic layout position. Moving, resizing, editing, port editing and deletion remain available.'
                  : lt('仅固定自动布局位置，仍可手动移动、缩放、编辑、修改端口和删除。')}
            </div>
          </div>
          <div className="field">
            <label>{lt('元件坐标')}</label>
            <div className="coordinate-control">
              <label>
                {lt('X 坐标')}
                <NumberField
                  data-testid="device-x"
                  step={1}
                  integer
                  disabled={deviceLocked}
                  value={selectedDevice.x}
                  onCommit={(value) => {
                    if (value !== null) setDeviceCoordinate('x', value)
                  }}
                />
              </label>
              <label>
                {lt('Y 坐标')}
                <NumberField
                  data-testid="device-y"
                  step={1}
                  integer
                  disabled={deviceLocked}
                  value={selectedDevice.y}
                  onCommit={(value) => {
                    if (value !== null) setDeviceCoordinate('y', value)
                  }}
                />
              </label>
            </div>
          </div>
          {selectedDevice.symbolId !== 'text_annotation' && !isNotePointDevice(selectedDevice) && (
            <div className="field">
              <label>{lt('旋转角度')}</label>
              <div className="rotation-control">
                <button
                  type="button"
                  className="btn icon-only"
                  disabled={deviceLocked}
                  title={lt('逆时针旋转 90°')}
                  onClick={() => setDeviceRotation((selectedDevice.rotation ?? 0) - 90)}
                >
                  <RotateCcw size={14} />
                </button>
                <NumberField
                  disabled={deviceLocked}
                  step={15}
                  integer
                  value={selectedDevice.rotation ?? 0}
                  onCommit={(value) => {
                    if (value !== null) setDeviceRotation(value)
                  }}
                />
                <button
                  type="button"
                  className="btn icon-only"
                  disabled={deviceLocked}
                  title={lt('顺时针旋转 90°')}
                  onClick={() => setDeviceRotation((selectedDevice.rotation ?? 0) + 90)}
                >
                  <RotateCw size={14} />
                </button>
              </div>
            </div>
          )}
          {selectedDevice.symbolId !== 'text_annotation' && !isNotePointDevice(selectedDevice) && (
            <div className="field">
              <label>{lt('元件缩放')}</label>
              <div className="scale-control">
                <button
                  type="button"
                  className="btn icon-only"
                  disabled={deviceLocked}
                  title={lt('等比例缩小')}
                  onClick={() => scaleSelectedDevice(1 / 1.2)}
                >
                  <ZoomOut size={14} />
                </button>
                <span className="scale-value">
                  <NumberField
                    data-testid="device-scale-input"
                    aria-label={lt('缩放百分比')}
                    min={Math.round(MIN_DEVICE_SCALE * 100)}
                    max={Math.round(MAX_DEVICE_SCALE * 100)}
                    integer
                    disabled={deviceLocked}
                    value={Math.round(getDeviceScale(selectedDevice) * 100)}
                    onCommit={(value) => {
                      if (value !== null) setSelectedDeviceScale(value / 100)
                    }}
                  />
                  %
                </span>
                <button
                  type="button"
                  className="btn icon-only"
                  disabled={deviceLocked}
                  title={lt('等比例放大')}
                  onClick={() => scaleSelectedDevice(1.2)}
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  className="btn scale-reset"
                  disabled={deviceLocked}
                  title={lt('复原到缩放前的尺寸')}
                  onClick={resetSelectedDeviceSize}
                >
                  <Maximize2 size={13} /> {lt('复原')}
                </button>
              </div>
            </div>
          )}
          {isNotePointDevice(selectedDevice) && notePointStyle ? (
            <>
              <div className="field">
                <label>{lt('说明文字')}</label>
                <textarea
                  rows={3}
                  data-testid="note-point-input"
                  placeholder={lt('输入说明文字（支持多行，自动换行）')}
                  value={selectedDevice.name}
                  onChange={(e) => {
                    const text = e.target.value
                    onCommand({
                      type: 'patch-device',
                      id: selectedDevice.id,
                      patch: { name: text },
                    })
                  }}
                />
              </div>
              <div className="field">
                <label>{lt('圆点样式')}</label>
                <select
                  data-testid="note-point-dot-style"
                  value={notePointStyle.dotStyle}
                  onChange={(e) =>
                    updateNotePointMeta({ dotStyle: normalizeNotePointDotStyle(e.target.value) })
                  }
                >
                  <option value="hollow">{lt('空心点（可选点）')}</option>
                  <option value="solid">{lt('实心点')}</option>
                  <option value="none">{lt('不显示圆点（仅文字）')}</option>
                </select>
              </div>
              <div className="field">
                <label>{lt('字号')}</label>
                <NumberField
                  data-testid="note-point-font-size"
                  min={NOTE_POINT_MIN_FONT_SIZE}
                  max={NOTE_POINT_MAX_FONT_SIZE}
                  integer
                  value={notePointStyle.fontSize}
                  onCommit={(value) => {
                    if (value !== null) updateNotePointMeta({ fontSize: value })
                  }}
                />
                <div className="btn-row text-annotation-presets">
                  {NOTE_POINT_FONT_SIZE_PRESETS.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`btn ${notePointStyle.fontSize === size ? 'primary' : 'ghost'}`}
                      data-testid={`note-point-font-size-preset-${size}`}
                      aria-pressed={notePointStyle.fontSize === size}
                      onClick={() => updateNotePointMeta({ fontSize: size })}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>{lt('文字颜色')}</label>
                <input
                  type="color"
                  data-testid="note-point-color"
                  value={notePointStyle.color}
                  onChange={(e) => updateNotePointMeta({ color: e.target.value })}
                />
              </div>
              <div className="hint-box">
                {lt(
                  '点击“说明点”后在画布上添加“圆点 + 说明文字”；圆点默认是空心的，可切换为实心或隐藏，文字自动换行。',
                )}
              </div>
            </>
          ) : selectedDevice.symbolId === 'text_annotation' ? (
            <>
              <div className="field">
                <label>{lt('文字内容')}</label>
                <textarea
                  rows={4}
                  data-testid="text-annotation-input"
                  placeholder={lt('输入图纸说明或备注（支持多行）')}
                  value={selectedDevice.name}
                  onChange={(e) =>
                    onCommand({
                      type: 'patch-device',
                      id: selectedDevice.id,
                      patch: { name: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>{lt('字号')}</label>
                <NumberField
                  data-testid="text-annotation-font-size"
                  min={8}
                  max={72}
                  step={1}
                  value={getTextAnnotationFontSize(selectedDevice)}
                  onCommit={(value) => {
                    if (value !== null) updateSelectedDeviceMeta({ fontSize: value })
                  }}
                />
                <div className="btn-row text-annotation-presets">
                  {TEXT_ANNOTATION_FONT_SIZE_PRESETS.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`btn ${
                        getTextAnnotationFontSize(selectedDevice) === size ? 'primary' : 'ghost'
                      }`}
                      data-testid={`text-annotation-font-size-preset-${size}`}
                      aria-pressed={getTextAnnotationFontSize(selectedDevice) === size}
                      onClick={() => updateSelectedDeviceMeta({ fontSize: size })}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>
                  <input
                    type="checkbox"
                    className="checkbox-input"
                    data-testid="text-annotation-bg"
                    checked={selectedDevice.meta?.showBackground === true}
                    onChange={(e) => updateSelectedDeviceMeta({ showBackground: e.target.checked })}
                  />
                  {lt('显示底色与边框')}
                </label>
              </div>
              <div className="field">
                <label>{lt('文字颜色')}</label>
                <input
                  type="color"
                  value={String(selectedDevice.meta?.color ?? '#334155')}
                  onChange={(e) =>
                    onCommand({
                      type: 'patch-device-meta',
                      id: selectedDevice.id,
                      meta: { color: e.target.value },
                    })
                  }
                />
              </div>
            </>
          ) : (
            <>
              <div className="field">
                <label>{lt('型号 / 规格 (BOM)')}</label>
                <input
                  value={selectedDevice.spec ?? ''}
                  onChange={(e) =>
                    onCommand({
                      type: 'patch-device',
                      id: selectedDevice.id,
                      patch: { spec: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>{lt('安装位置 / 柜号')}</label>
                <input
                  value={selectedDevice.location ?? ''}
                  onChange={(e) =>
                    onCommand({
                      type: 'patch-device',
                      id: selectedDevice.id,
                      patch: { location: e.target.value },
                    })
                  }
                />
              </div>
              <details className="field device-params-box" open>
                <summary className="panel-section-summary">{lt('元件参数（选型 / BOM）')}</summary>
                <div className="device-params-grid">
                  <div className="field">
                    <label>{lt('制造商')}</label>
                    <input
                      data-testid="device-manufacturer"
                      value={selectedDevice.manufacturer ?? ''}
                      placeholder={lt('如 正泰 / 施耐德 / 西门子')}
                      onChange={(e) =>
                        onCommand({
                          type: 'patch-device',
                          id: selectedDevice.id,
                          patch: { manufacturer: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>{lt('关联位号组')}</label>
                    <input
                      data-testid="device-cross-ref"
                      value={selectedDevice.crossRefGroup ?? ''}
                      placeholder={lt('如 KM1 / KA2')}
                      onChange={(e) =>
                        onCommand({
                          type: 'patch-device',
                          id: selectedDevice.id,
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
                              ? getPowerSupplyOutputVoltage(selectedDevice)
                              : String(selectedDevice.meta?.[field.key] ?? '')
                          }
                          placeholder={lt(outputVoltage ? '如 DC 24V' : field.placeholder)}
                          list={outputVoltage ? 'power-supply-output-voltage-options' : undefined}
                          onChange={(e) =>
                            outputVoltage
                              ? updatePowerSupplyOutputVoltage(e.target.value)
                              : updateSelectedDeviceMeta({ [field.key]: e.target.value })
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
              {(() => {
                const currentSheetId = selectedDevice.sheetId ?? activeSheetId
                const candidateSheets = getDocumentSheets(doc).filter(
                  (s) => s.id !== currentSheetId,
                )
                const linkedId = selectedDevice.childSheetId ?? ''
                const linkedSheet = linkedId
                  ? candidateSheets.find((s) => s.id === linkedId)
                  : undefined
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
                        onChange={(e) => setDeviceChildSheetId(e.target.value)}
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
                            <ArrowRight size={13} />{' '}
                            {lang === 'en' ? 'Open subdiagram' : '进入子图'}
                          </button>
                          {onCreateSubsheetView && (
                            <button
                              type="button"
                              className="btn secondary full-width"
                              data-testid="create-subsheet-view-btn"
                              onClick={() => onCreateSubsheetView(selectedDevice.id)}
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
                              onClick={() => onEnsureSubsheetInterfaces(selectedDevice.id)}
                            >
                              <Settings2 size={13} />{' '}
                              {lang === 'en' ? 'Ensure interface nodes' : '补齐接口节点'}
                            </button>
                          )}
                          {!linkedSheet && (
                            <div className="subdiagram-warning">
                              {lt('目标子图「{id}」不存在，请重新选择或解除关联。', {
                                id: linkedId,
                              })}
                            </div>
                          )}
                        </>
                      ) : (
                        onWrapAsSubdiagram && (
                          <button
                            type="button"
                            className="btn secondary full-width"
                            onClick={() => onWrapAsSubdiagram(selectedDevice.id)}
                          >
                            {lang === 'en' ? 'Wrap as subdiagram' : '生成内部子图'}
                          </button>
                        )
                      )}
                    </div>
                  </details>
                )
              })()}
              {isGenericComponent(selectedDevice) ? (
                <GenericComponentPanel
                  device={selectedDevice}
                  onChange={updateSelectedDevice}
                  onStatusMsg={onStatusMsg}
                  onSaveToLibrary={onSaveGenericComponent}
                />
              ) : selectedDevice.ports.length === 2 ? null : (
                <details className="field port-editor" open>
                  <summary className="panel-section-summary">{lt('引脚 / 端口配置')}</summary>
                  <textarea
                    rows={9}
                    value={portDraft}
                    onChange={(e) => setPortDraft(e.target.value)}
                    spellCheck={false}
                  />
                  <div className="hint-box hint-spaced">
                    {lt(
                      '每行一个：id|名称|侧别|电气类型|可选|电压。侧别：top / bottom / left / right。',
                    )}
                  </div>
                  <button className="btn secondary port-apply" onClick={applyPortDefinitions}>
                    {lt('应用引脚配置')}
                  </button>
                  {portMsg && (
                    <div
                      className="port-message"
                      data-state={
                        portMsg.startsWith(localize('引脚配置错误')) ? 'error' : 'success'
                      }
                    >
                      {portMsg}
                    </div>
                  )}
                </details>
              )}
              <DeviceConnectionsSection
                doc={effectiveDoc}
                entityId={selectedDevice.id}
                sheets={sheets}
                activeSheetId={activeSheetId}
                onSelectNode={onSelectNode}
                onJumpToSheet={onJumpToSheet}
              />
              <details className="field" open>
                <summary className="panel-section-summary">{lt('AI 语义解读（引脚连接）')}</summary>
                <div className="code-preview">{explainDevice(effectiveDoc, selectedDevice.id)}</div>
              </details>
            </>
          )}
          <div className="btn-row">
            {selectedDevice.symbolId !== 'text_annotation' &&
              !isNotePointDevice(selectedDevice) && (
                <button className="btn primary" onClick={() => onTraceFromDevice(selectedDevice)}>
                  <Route size={13} /> {lt('追踪关联回路')}
                </button>
              )}
            <button
              className="btn danger"
              onClick={onDeleteSelected}
              disabled={deviceLocked}
              title={deviceLocked ? lt('已锁定，请先解锁后删除') : undefined}
            >
              <Trash2 size={13} /> {deviceLocked ? lt('已锁定') : lt('删除设备')}
            </button>
          </div>
        </>
      ) : selectedGroup ? (
        <GroupPropsSection
          group={selectedGroup}
          onCommand={onCommand}
          onDeleteSelected={onDeleteSelected}
        />
      ) : selectedReference ? (
        <ReferencePropsSection
          reference={selectedReference}
          sheets={sheets}
          onCommand={onCommand}
          onJumpToSheet={onJumpToSheet}
          onDeleteSelected={onDeleteSelected}
        />
      ) : selectedPowerBus ? (
        <PowerBusPropsSection
          doc={effectiveDoc}
          sheets={sheets}
          activeSheetId={activeSheetId}
          bus={selectedPowerBus}
          onCommand={onCommand}
          onStatusMsg={onStatusMsg}
          onDeleteSelected={onDeleteSelected}
          onSelectNode={onSelectNode}
          onJumpToSheet={onJumpToSheet}
        />
      ) : selectedWire ? (
        <WirePropsSection
          wire={selectedWire}
          routeMode={routeMode}
          onCommand={onCommand}
          onStatusMsg={onStatusMsg}
          onDeleteSelected={onDeleteSelected}
        />
      ) : (
        <DocumentEmptyPropsSection
          doc={doc}
          sheets={sheets}
          activeSheetId={activeSheetId}
          summary={summary}
          onCommand={onCommand}
          onDuplicateSheet={onDuplicateSheet}
          onReorderSheet={onReorderSheet}
          onStatusMsg={onStatusMsg}
        />
      )}
    </div>
  )
}

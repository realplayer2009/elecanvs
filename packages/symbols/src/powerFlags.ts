import { getDeviceFontSize } from '@elecanvs/ir'
import type { Device, ElectricalType } from '@elecanvs/ir'

/** Device.meta key that stores the editable text drawn inside a power flag. */
export const POWER_FLAG_TEXT_META_KEY = 'powerText'
/** Maximum number of characters accepted for a power flag's custom text. */
export const POWER_FLAG_MAX_TEXT_LENGTH = 16
/** Drawing width (viewBox units) shared by every single-terminal power flag. */
export const POWER_FLAG_WIDTH = 56
/** Drawing height (viewBox units) shared by every single-terminal power flag. */
export const POWER_FLAG_HEIGHT = 46

export interface PowerFlagPreset {
  id: string
  /** Default text shown inside the symbol (also the default tag prefix base). */
  label: string
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  color: string
  electricalType: ElectricalType
  defaultSpec: string
  aliases: string[]
  keywords: string[]
}

/**
 * Single-terminal power flags: one bottom port and no decorative frame.
 * They carry a potential label (L/N/L1/L2/L3/PE/+24V/0V) that can be renamed
 * per placed device through `device.meta.powerText`. The generic `power_flag_generic`
 * preset starts without any inner text and is simply named "电源" / "Power".
 */
export const POWER_FLAG_PRESETS: readonly PowerFlagPreset[] = Object.freeze([
  {
    id: 'power_flag_l',
    label: 'L',
    nameZh: '单端电源 L（火线）',
    nameEn: 'Single-terminal Power L (Live)',
    descriptionZh:
      '单端点交流电源标记，表示火线（L）电位；图形内文字可自定义为现场线号，如 L、L1 或进线编号。',
    descriptionEn:
      'Single-terminal AC power flag marking the live (L) potential; the text inside the symbol is editable to match site wire numbers such as L, L1 or an incoming feeder label.',
    color: '#dc2626',
    electricalType: 'ac_phase',
    defaultSpec: 'AC220V',
    aliases: ['L', '火线', '相线', 'live', 'line', 'AC220V', 'huoxian', 'dianyuan biaoji'],
    keywords: ['电源', '火线', '相线', 'L', '电源标记', '单端'],
  },
  {
    id: 'power_flag_n',
    label: 'N',
    nameZh: '单端电源 N（零线）',
    nameEn: 'Single-terminal Power N (Neutral)',
    descriptionZh: '单端点交流电源标记，表示零线/中性线（N）电位；图形内文字可自定义为现场线号。',
    descriptionEn:
      'Single-terminal AC power flag marking the neutral (N) potential; the text inside the symbol is editable to match site wire numbers.',
    color: '#2563eb',
    electricalType: 'ac_neutral',
    defaultSpec: 'AC220V',
    aliases: ['N', '零线', '中性线', 'neutral', 'AC220V', 'lingxian', 'zhongxingxian'],
    keywords: ['电源', '零线', '中性线', 'N', '电源标记', '单端'],
  },
  {
    id: 'power_flag_l1',
    label: 'L1',
    nameZh: '单端电源 L1（第一相）',
    nameEn: 'Single-terminal Power L1 (Phase 1)',
    descriptionZh:
      '单端点三相交流电源标记，表示 L1 相电位；图形内文字可自定义为 L1、A 相或现场编号。',
    descriptionEn:
      'Single-terminal three-phase AC power flag marking the L1 potential; the text inside the symbol is editable to L1, phase A or a site label.',
    color: '#ca8a04',
    electricalType: 'ac_phase',
    defaultSpec: 'AC380V',
    aliases: ['L1', 'A相', '第一相', 'phase 1', 'phase A', 'AC380V', 'diyi xiang'],
    keywords: ['电源', '三相', 'L1', 'A相', '第一相', '电源标记', '单端'],
  },
  {
    id: 'power_flag_l2',
    label: 'L2',
    nameZh: '单端电源 L2（第二相）',
    nameEn: 'Single-terminal Power L2 (Phase 2)',
    descriptionZh:
      '单端点三相交流电源标记，表示 L2 相电位；图形内文字可自定义为 L2、B 相或现场编号。',
    descriptionEn:
      'Single-terminal three-phase AC power flag marking the L2 potential; the text inside the symbol is editable to L2, phase B or a site label.',
    color: '#16a34a',
    electricalType: 'ac_phase',
    defaultSpec: 'AC380V',
    aliases: ['L2', 'B相', '第二相', 'phase 2', 'phase B', 'AC380V', 'dier xiang'],
    keywords: ['电源', '三相', 'L2', 'B相', '第二相', '电源标记', '单端'],
  },
  {
    id: 'power_flag_l3',
    label: 'L3',
    nameZh: '单端电源 L3（第三相）',
    nameEn: 'Single-terminal Power L3 (Phase 3)',
    descriptionZh:
      '单端点三相交流电源标记，表示 L3 相电位；图形内文字可自定义为 L3、C 相或现场编号。',
    descriptionEn:
      'Single-terminal three-phase AC power flag marking the L3 potential; the text inside the symbol is editable to L3, phase C or a site label.',
    color: '#b91c1c',
    electricalType: 'ac_phase',
    defaultSpec: 'AC380V',
    aliases: ['L3', 'C相', '第三相', 'phase 3', 'phase C', 'AC380V', 'disan xiang'],
    keywords: ['电源', '三相', 'L3', 'C相', '第三相', '电源标记', '单端'],
  },
  {
    id: 'power_flag_pe',
    label: 'PE',
    nameZh: '单端保护接地 PE',
    nameEn: 'Single-terminal Protective Earth PE',
    descriptionZh:
      '单端点保护接地标记，表示 PE 保护导体电位；图形内文字可自定义为 PE、E 或现场编号。',
    descriptionEn:
      'Single-terminal protective-earth flag marking the PE conductor potential; the text inside the symbol is editable to PE, E or a site label.',
    color: '#0f766e',
    electricalType: 'ground',
    defaultSpec: 'PE',
    aliases: [
      'PE',
      '保护接地',
      '接地',
      'earth',
      'ground',
      'protective earth',
      'baohu jiedi',
      'jiedi',
    ],
    keywords: ['电源', '接地', 'PE', '保护接地', '电源标记', '单端'],
  },
  {
    id: 'power_flag_24v',
    label: '+24V',
    nameZh: '单端电源 +24V',
    nameEn: 'Single-terminal Power +24V',
    descriptionZh:
      '单端点直流电源标记，表示 +24V 正极电位；图形内文字可自定义为 +24V、VCC 或现场编号。',
    descriptionEn:
      'Single-terminal DC power flag marking the +24V positive potential; the text inside the symbol is editable to +24V, VCC or a site label.',
    color: '#ea580c',
    electricalType: 'power_pos',
    defaultSpec: 'DC24V',
    aliases: ['+24V', '24V', 'VCC', '24V+', '正极', 'DC24V', 'zhengji'],
    keywords: ['电源', '直流', '+24V', 'VCC', '正极', '电源标记', '单端'],
  },
  {
    id: 'power_flag_0v',
    label: '0V',
    nameZh: '单端电源 0V',
    nameEn: 'Single-terminal Power 0V',
    descriptionZh:
      '单端点直流电源标记，表示 0V 参考/负极电位；图形内文字可自定义为 0V、GND 或 COM。',
    descriptionEn:
      'Single-terminal DC power flag marking the 0V reference/negative potential; the text inside the symbol is editable to 0V, GND or COM.',
    color: '#475569',
    electricalType: 'power_neg',
    defaultSpec: 'DC24V',
    aliases: ['0V', 'GND', 'COM', '负极', '参考地', 'DC24V', 'fuji'],
    keywords: ['电源', '直流', '0V', 'GND', '负极', '电源标记', '单端'],
  },
  {
    id: 'power_flag_generic',
    label: '',
    nameZh: '电源',
    nameEn: 'Power',
    descriptionZh:
      '通用单端点电源标记，图形内不预置任何文字；可在属性面板的「电源文字」中输入所需电位或名称（如 +5V、VCC、AC220V），留空时只显示电源符号。',
    descriptionEn:
      'Generic single-terminal power flag with no preset inner text; enter any potential or name (such as +5V, VCC or AC220V) in the Power text field in Properties, or leave it blank to show only the power glyph.',
    color: '#ea580c',
    electricalType: 'power_pos',
    defaultSpec: '',
    aliases: ['电源', 'power', 'PWR', '供电', '通用电源', '电源标记', 'dianyuan'],
    keywords: ['电源', '通用', '可自定义', '电源标记', '单端', 'power'],
  },
])

export type PowerFlagDoc = {
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  aliases: string[]
}

/** Bilingual docs for the single-terminal power flags, merged into SYMBOL_DOCS. */
export const POWER_FLAG_DOCS: Record<string, PowerFlagDoc> = Object.fromEntries(
  POWER_FLAG_PRESETS.map((preset) => [
    preset.id,
    {
      nameEn: preset.nameEn,
      descriptionZh: preset.descriptionZh,
      descriptionEn: preset.descriptionEn,
      aliases: [...preset.aliases],
    },
  ]),
)

const PRESET_BY_ID = new Map(POWER_FLAG_PRESETS.map((preset) => [preset.id, preset]))

export function isPowerFlagSymbolId(symbolId: string): boolean {
  return PRESET_BY_ID.has(symbolId)
}

export function getPowerFlagPreset(symbolId: string): PowerFlagPreset | undefined {
  return PRESET_BY_ID.get(symbolId)
}

/** Escape XML-sensitive characters for inline SVG text content. */
export function escapePowerFlagText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Resolve the text drawn inside a power flag. A string stored in
 * `device.meta.powerText` always wins (including an explicit empty string);
 * otherwise the preset's default label is used. Line breaks are collapsed and
 * the result is capped at POWER_FLAG_MAX_TEXT_LENGTH characters.
 */
export function resolvePowerFlagText(
  device: Pick<Device, 'symbolId'> & { meta?: Device['meta'] },
): string {
  const preset = getPowerFlagPreset(device.symbolId)
  if (!preset) return ''
  const raw = device.meta?.[POWER_FLAG_TEXT_META_KEY]
  if (typeof raw !== 'string') return preset.label
  const normalized = raw.replace(/[\r\n\t]+/g, ' ')
  return [...normalized].slice(0, POWER_FLAG_MAX_TEXT_LENGTH).join('')
}

function textUnits(text: string): number {
  let units = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code > 0x2e80) units += 1
    else if (ch === ' ') units += 0.35
    else if ('ilI1.,:;|!'.includes(ch)) units += 0.34
    else if ('MW@#%&'.includes(ch)) units += 0.86
    else units += 0.62
  }
  return units
}

/**
 * Render the frameless power-flag glyph: label text on top, a short horizontal
 * bar with a centre junction dot, and a vertical stem down to the single port.
 */
export function buildPowerFlagSvgBody(
  text: string,
  color: string,
  fontSizeOverride?: number,
): string {
  const cx = POWER_FLAG_WIDTH / 2
  const barY = 24
  const barHalf = 18
  const maxTextWidth = POWER_FLAG_WIDTH - 10
  const units = Math.max(textUnits(text), 0.5)
  let fontSize = Math.min(13, Math.floor((maxTextWidth / units) * 10) / 10)
  let lengthAttr = ''
  if (fontSizeOverride !== undefined && Number.isFinite(fontSizeOverride)) {
    // An explicit user font size wins; the label is allowed to grow past the
    // flag body instead of being squeezed back to fit.
    fontSize = fontSizeOverride
  } else if (fontSize < 8) {
    fontSize = 8
    lengthAttr = ` textLength="${maxTextWidth}" lengthAdjust="spacingAndGlyphs"`
  }
  const label = text
    ? `<text x="${cx}" y="16" text-anchor="middle" font-family="Inter, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="${fontSize}" font-weight="700" fill="${color}"${lengthAttr}>${escapePowerFlagText(text)}</text>`
    : ''
  return [
    label,
    `<line x1="${cx - barHalf}" y1="${barY}" x2="${cx + barHalf}" y2="${barY}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`,
    `<line x1="${cx}" y1="${barY}" x2="${cx}" y2="${POWER_FLAG_HEIGHT - 2}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`,
    `<circle cx="${cx}" cy="${barY}" r="2.4" fill="${color}"/>`,
  ]
    .filter(Boolean)
    .join('\n      ')
}

export type PowerFlagDevice = Pick<Device, 'symbolId'> & { meta?: Device['meta'] }

/**
 * Build the live SVG data URL for a placed power flag, using its editable
 * `meta.powerText` value. Returns an empty string for non-power-flag devices.
 */
export function buildPowerFlagSvgDataUrl(device: PowerFlagDevice): string {
  const preset = getPowerFlagPreset(device.symbolId)
  if (!preset) return ''
  const text = resolvePowerFlagText(device)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${POWER_FLAG_WIDTH}" height="${POWER_FLAG_HEIGHT}" viewBox="0 0 ${POWER_FLAG_WIDTH} ${POWER_FLAG_HEIGHT}">
    ${buildPowerFlagSvgBody(text, preset.color, getDeviceFontSize(device, 'symbol'))}
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

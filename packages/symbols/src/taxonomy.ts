/**
 * Single source of truth for how symbols are organised in the editor palette.
 *
 * Symbol definitions store their Chinese category label (kept stable for
 * backward compatibility with saved projects and custom symbols). This module
 * maps those labels to a small, ordered set of palette groups and supplies
 * bilingual labels so the palette no longer renders 25 flat, ad-hoc buckets.
 */

/** Top-level sections shown in the symbol palette, in display order. */
export type PaletteGroupId =
  'power' | 'control' | 'electronics' | 'cabinet' | 'custom' | 'deleted' | 'recent'

export const PALETTE_GROUP_ORDER: readonly PaletteGroupId[] = [
  'power',
  'control',
  'electronics',
  'cabinet',
  'custom',
  'deleted',
  'recent',
]

/** Categories that only hold symbols registered from extension packs / imports. */
export const CUSTOM_SYMBOL_CATEGORY = '自定义符号'

export interface SymbolCategoryDefinition {
  /** Canonical Chinese category label stored on `SymbolDefinition.category`. */
  id: string
  labelZh: string
  labelEn: string
  group: Exclude<PaletteGroupId, 'custom' | 'recent'>
}

export const SYMBOL_CATEGORY_DEFINITIONS: readonly SymbolCategoryDefinition[] = [
  // ---- 电源与配电 (power) ----
  { id: '电源与配电', labelZh: '电源与配电', labelEn: 'Power & Distribution', group: 'power' },
  {
    id: '电力一次设备',
    labelZh: '电力一次设备',
    labelEn: 'Primary Power Equipment',
    group: 'power',
  },
  { id: '动力设备', labelZh: '动力设备', labelEn: 'Power Loads', group: 'power' },
  // ---- 控制与保护 (control) ----
  { id: '开关与保护', labelZh: '开关与保护', labelEn: 'Switching & Protection', group: 'control' },
  { id: '主令电器', labelZh: '主令电器', labelEn: 'Operator Devices', group: 'control' },
  { id: '信号与报警', labelZh: '信号与报警', labelEn: 'Signals & Alarms', group: 'control' },
  { id: '传感与测量', labelZh: '传感与测量', labelEn: 'Sensing & Measurement', group: 'control' },
  {
    id: '测量与保护',
    labelZh: '测量与保护',
    labelEn: 'Measurement & Protection',
    group: 'control',
  },
  // ---- 电子与机器人 (electronics) ----
  { id: '电子元件', labelZh: '电子元件', labelEn: 'Electronic Components', group: 'electronics' },
  { id: '机器人系统', labelZh: '机器人系统', labelEn: 'Robotics', group: 'electronics' },
  // ---- 柜体与接线 (cabinet) ----
  { id: '端子与接地', labelZh: '端子与接地', labelEn: 'Terminals & Earthing', group: 'cabinet' },
  {
    id: '柜内通用图元',
    labelZh: '柜内通用图元',
    labelEn: 'Cabinet General Symbols',
    group: 'cabinet',
  },
  {
    id: '端子接线图',
    labelZh: '端子接线图',
    labelEn: 'Terminal Wiring Diagrams',
    group: 'cabinet',
  },
]

const BY_ID = new Map(SYMBOL_CATEGORY_DEFINITIONS.map((def) => [def.id, def]))
const ORDER = new Map(SYMBOL_CATEGORY_DEFINITIONS.map((def, index) => [def.id, index]))

/** Ordered canonical category ids. */
export const SYMBOL_CATEGORY_ORDER: readonly string[] = SYMBOL_CATEGORY_DEFINITIONS.map(
  (def) => def.id,
)

/** Legacy category labels folded into the new, smaller taxonomy. */
export const LEGACY_CATEGORY_ALIASES: Readonly<Record<string, string>> = {
  '10kV 电源与母线': '电源与配电',
  '10kV 执行机构': '开关与保护',
  '10kV 控制触点': '主令电器',
  '10kV 信号指示': '信号与报警',
  '10kV 测量保护': '测量与保护',
  '10kV 一次/开关': '电力一次设备',
  控制与保护: '开关与保护',
  操作器件: '主令电器',
  电气元件: '电子元件',
  辅助设备: '动力设备',
  过程仪表与控制: '测量与保护',
  机器人电源与安全: '机器人系统',
  机器人控制与驱动: '机器人系统',
  机器人执行器: '机器人系统',
  机器人接插件与线束: '机器人系统',
  机器人安全与人机: '机器人系统',
}

/** Resolve a (possibly legacy) category label to its canonical id. */
export function normalizeSymbolCategory(category: string): string {
  return LEGACY_CATEGORY_ALIASES[category] ?? category
}

/** Look up the taxonomy entry for a category, accepting legacy aliases. */
export function getSymbolCategoryDefinition(
  category: string,
): SymbolCategoryDefinition | undefined {
  return BY_ID.get(normalizeSymbolCategory(category))
}

/** Bilingual category label; unknown/custom categories fall back to their raw label. */
export function getTaxonomyCategoryLabel(category: string, lang: 'zh' | 'en'): string {
  const def = getSymbolCategoryDefinition(category)
  if (!def) return category
  return lang === 'en' ? def.labelEn : def.labelZh
}

/** Palette group for a category. Unknown/custom categories land in `custom`. */
export function getSymbolCategoryGroup(category: string): Exclude<PaletteGroupId, 'recent'> {
  if (category === CUSTOM_SYMBOL_CATEGORY) return 'custom'
  return getSymbolCategoryDefinition(category)?.group ?? 'custom'
}

/** Sort key for a category; unknown categories sort last (alphabetically stable). */
export function getSymbolCategoryOrder(category: string): number {
  const canonical = normalizeSymbolCategory(category)
  const index = ORDER.get(canonical)
  return index === undefined ? SYMBOL_CATEGORY_DEFINITIONS.length : index
}

/** Sort category labels into taxonomy order, keeping unknown ones at the end. */
export function sortSymbolCategories(categories: readonly string[]): string[] {
  return [...categories].sort((a, b) => {
    const diff = getSymbolCategoryOrder(a) - getSymbolCategoryOrder(b)
    return diff !== 0 ? diff : a.localeCompare(b, 'zh-Hans-CN')
  })
}

/**
 * Map a raw category label (legacy or canonical) to the category id used for
 * grouping sections inside a palette group.
 */
export function getPaletteSectionId(category: string): string {
  return normalizeSymbolCategory(category)
}

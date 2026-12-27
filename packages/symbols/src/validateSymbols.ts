import type {
  DiagramDomain,
  DiagramStandard,
  ElectricalType,
  PortSide,
  TerminalKind,
} from '@elecanvs/ir'
import type { SymbolDefinition } from './index.js'

export interface SymbolValidationIssue {
  code: string
  path: string
  message: string
  symbolId?: string
}

export interface SymbolValidationResult {
  valid: boolean
  issues: SymbolValidationIssue[]
}

const VALID_DOMAINS: ReadonlySet<string> = new Set<DiagramDomain>([
  'power-secondary',
  'robotics-harness',
  'hybrid',
])

const VALID_STANDARDS: ReadonlySet<string> = new Set<DiagramStandard>([
  'GB/T 4728',
  'IEC 60617',
  'CUSTOM',
])

const VALID_SIDES: ReadonlySet<string> = new Set<PortSide>(['top', 'bottom', 'left', 'right'])

const VALID_ITEM_KINDS: ReadonlySet<string> = new Set(['electrical', 'annotation'])

const VALID_TERMINAL_KINDS: ReadonlySet<string> = new Set<TerminalKind>([
  'feed_through',
  'test',
  'ground',
  'fuse',
  'disconnect',
  'double_level',
])

const VALID_TERMINAL_SIDES: ReadonlySet<string> = new Set(['internal', 'external'])

const VALID_ELECTRICAL_TYPES: ReadonlySet<string> = new Set<ElectricalType>([
  'power_pos',
  'power_neg',
  'ac_phase',
  'ac_neutral',
  'ct_s1',
  'ct_s2',
  'vt_sec',
  'coil',
  'contact_no',
  'contact_nc',
  'signal_io',
  'can_h',
  'can_l',
  'ethercat',
  'rs485',
  'shield',
  'ground',
  'terminal',
  'generic',
])

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * Validate a single SymbolDefinition against structural and semantic invariants.
 * Pure isomorphic TypeScript with zero Node.js built-in dependencies.
 */
export function validateSymbolDefinition(symbol: SymbolDefinition): SymbolValidationResult {
  const issues: SymbolValidationIssue[] = []
  const symbolId = isNonEmptyString(symbol?.id) ? symbol.id : undefined

  const push = (code: string, path: string, message: string) => {
    issues.push({
      code,
      path,
      message,
      ...(symbolId ? { symbolId } : {}),
    })
  }

  if (!symbol || typeof symbol !== 'object') {
    return {
      valid: false,
      issues: [
        { code: 'INVALID_SYMBOL', path: '', message: 'Symbol definition must be an object' },
      ],
    }
  }

  if (!isNonEmptyString(symbol.id)) {
    push('INVALID_ID', 'id', 'Symbol id must be a non-empty string')
  }
  if (!isNonEmptyString(symbol.name)) {
    push('INVALID_NAME', 'name', 'Symbol name must be a non-empty string')
  }
  if (!isNonEmptyString(symbol.defaultTagPrefix)) {
    push(
      'INVALID_TAG_PREFIX',
      'defaultTagPrefix',
      'Symbol defaultTagPrefix must be a non-empty string',
    )
  }
  if (!isNonEmptyString(symbol.category)) {
    push('INVALID_CATEGORY', 'category', 'Symbol category must be a non-empty string')
  }
  if (typeof symbol.domain !== 'string' || !VALID_DOMAINS.has(symbol.domain)) {
    push(
      'INVALID_DOMAIN',
      'domain',
      `Symbol domain must be one of: ${[...VALID_DOMAINS].join(', ')}`,
    )
  }
  if (typeof symbol.standard !== 'string' || !VALID_STANDARDS.has(symbol.standard)) {
    push(
      'INVALID_STANDARD',
      'standard',
      `Symbol standard must be one of: ${[...VALID_STANDARDS].join(', ')}`,
    )
  }
  if (!isPositiveFiniteNumber(symbol.width)) {
    push('INVALID_WIDTH', 'width', 'Symbol width must be a positive finite number')
  }
  if (!isPositiveFiniteNumber(symbol.height)) {
    push('INVALID_HEIGHT', 'height', 'Symbol height must be a positive finite number')
  }
  if (
    symbol.minPortSpacing !== undefined &&
    (typeof symbol.minPortSpacing !== 'number' ||
      !Number.isFinite(symbol.minPortSpacing) ||
      symbol.minPortSpacing < 12 ||
      symbol.minPortSpacing > 120)
  ) {
    push(
      'INVALID_MIN_PORT_SPACING',
      'minPortSpacing',
      'minPortSpacing must be a finite number between 12 and 120',
    )
  }
  if (
    symbol.portLabelFontSize !== undefined &&
    (typeof symbol.portLabelFontSize !== 'number' ||
      !Number.isFinite(symbol.portLabelFontSize) ||
      symbol.portLabelFontSize < 6 ||
      symbol.portLabelFontSize > 20)
  ) {
    push(
      'INVALID_PORT_LABEL_FONT_SIZE',
      'portLabelFontSize',
      'portLabelFontSize must be a finite number between 6 and 20',
    )
  }
  if (!isNonEmptyString(symbol.accent)) {
    push('INVALID_ACCENT', 'accent', 'Symbol accent must be a non-empty string')
  }
  if (!isNonEmptyString(symbol.svgBody)) {
    push('EMPTY_SVG_BODY', 'svgBody', 'Symbol svgBody must be a non-empty string')
  }

  if (symbol.itemKind !== undefined && !VALID_ITEM_KINDS.has(symbol.itemKind)) {
    push('INVALID_ITEM_KIND', 'itemKind', 'Symbol itemKind must be "electrical" or "annotation"')
  }
  if (symbol.keywords !== undefined) {
    if (!Array.isArray(symbol.keywords) || symbol.keywords.some((kw) => !isNonEmptyString(kw))) {
      push('INVALID_KEYWORDS', 'keywords', 'Symbol keywords must be an array of non-empty strings')
    }
  }

  if (!Array.isArray(symbol.ports)) {
    push('INVALID_PORTS', 'ports', 'Symbol ports must be an array')
  } else {
    const seenPortIds = new Set<string>()
    for (let i = 0; i < symbol.ports.length; i++) {
      const port = symbol.ports[i]
      const portPath = `ports[${i}]`
      if (!port || typeof port !== 'object') {
        push('INVALID_PORT', portPath, 'Port entry must be an object')
        continue
      }
      if (!isNonEmptyString(port.id)) {
        push('INVALID_PORT_ID', `${portPath}.id`, 'Port id must be a non-empty string')
      } else if (seenPortIds.has(port.id)) {
        push('DUPLICATE_PORT_ID', `${portPath}.id`, `Duplicate port id "${port.id}" within symbol`)
      } else {
        seenPortIds.add(port.id)
      }

      if (typeof port.label !== 'string') {
        push('INVALID_PORT_LABEL', `${portPath}.label`, 'Port label must be a string')
      }
      if (typeof port.side !== 'string' || !VALID_SIDES.has(port.side)) {
        push(
          'INVALID_PORT_SIDE',
          `${portPath}.side`,
          `Port side must be one of: ${[...VALID_SIDES].join(', ')}`,
        )
      }
      if (
        typeof port.offset !== 'number' ||
        !Number.isFinite(port.offset) ||
        port.offset < 0 ||
        port.offset > 1
      ) {
        push(
          'INVALID_PORT_OFFSET',
          `${portPath}.offset`,
          'Port offset must be a finite number in [0, 1]',
        )
      }
      if (
        typeof port.electricalType !== 'string' ||
        !VALID_ELECTRICAL_TYPES.has(port.electricalType)
      ) {
        push(
          'INVALID_PORT_ELECTRICAL_TYPE',
          `${portPath}.electricalType`,
          `Port electricalType "${String(port.electricalType)}" is not valid`,
        )
      }
      if (
        port.maxCurrentA !== undefined &&
        (typeof port.maxCurrentA !== 'number' || !Number.isFinite(port.maxCurrentA))
      ) {
        push(
          'INVALID_PORT_MAX_CURRENT',
          `${portPath}.maxCurrentA`,
          'Port maxCurrentA must be a finite number',
        )
      }
      if (port.terminalKind !== undefined && !VALID_TERMINAL_KINDS.has(port.terminalKind)) {
        push(
          'INVALID_PORT_TERMINAL_KIND',
          `${portPath}.terminalKind`,
          `Port terminalKind "${String(port.terminalKind)}" is not valid`,
        )
      }
      if (port.terminalSide !== undefined && !VALID_TERMINAL_SIDES.has(port.terminalSide)) {
        push(
          'INVALID_PORT_TERMINAL_SIDE',
          `${portPath}.terminalSide`,
          'Port terminalSide must be "internal" or "external"',
        )
      }
    }
  }

  return { valid: issues.length === 0, issues }
}

/**
 * Validate a symbol library array, enforcing per-symbol rules and library-wide unique IDs.
 * Pure isomorphic TypeScript with zero Node.js built-in dependencies.
 */
export function validateSymbolLibrary(
  symbols: readonly SymbolDefinition[],
): SymbolValidationResult {
  if (!Array.isArray(symbols)) {
    return {
      valid: false,
      issues: [{ code: 'INVALID_LIBRARY', path: '', message: 'Symbol library must be an array' }],
    }
  }

  const issues: SymbolValidationIssue[] = []
  const seenIds = new Map<string, number>()

  for (let i = 0; i < symbols.length; i++) {
    const symbol = symbols[i]
    const result = validateSymbolDefinition(symbol)
    for (const issue of result.issues) {
      issues.push({
        ...issue,
        path: issue.path ? `[${i}].${issue.path}` : `[${i}]`,
      })
    }

    if (symbol && isNonEmptyString(symbol.id)) {
      const prevIndex = seenIds.get(symbol.id)
      if (prevIndex !== undefined) {
        issues.push({
          code: 'DUPLICATE_SYMBOL_ID',
          path: `[${i}].id`,
          message: `Duplicate symbol id "${symbol.id}" (already defined at index ${prevIndex})`,
          symbolId: symbol.id,
        })
      } else {
        seenIds.set(symbol.id, i)
      }
    }
  }

  return { valid: issues.length === 0, issues }
}

import type { DevicePort } from '@elecanvs/ir'
import type { SymbolDefinition } from './index.js'
import { validateSymbolDefinition, type SymbolValidationIssue } from './validateSymbols.js'

export interface CustomSymbolResult {
  valid: boolean
  issues: SymbolValidationIssue[]
  /** Present only when valid. */
  symbol?: SymbolDefinition
}

const ID_PATTERN = /^[a-z][a-z0-9_]{1,63}$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$/
const MAX_SVG_LENGTH = 24_000
const MAX_PORTS = 64

/** Substrings that must never appear inside a user supplied SVG fragment. */
const FORBIDDEN_SVG_PATTERNS: Array<{ pattern: RegExp; code: string; message: string }> = [
  {
    pattern: /<\s*script\b/i,
    code: 'UNSAFE_SVG_SCRIPT',
    message: 'svgBody must not contain <script>',
  },
  {
    pattern: /<\s*(foreignObject|iframe|object|embed|image|audio|video)\b/i,
    code: 'UNSAFE_SVG_ELEMENT',
    message:
      'svgBody must not contain foreignObject, iframe, object, embed, image, audio or video elements',
  },
  {
    pattern: /\son[a-z]+\s*=/i,
    code: 'UNSAFE_SVG_EVENT',
    message: 'svgBody must not contain inline event handlers (on...=)',
  },
  {
    pattern: /javascript\s*:/i,
    code: 'UNSAFE_SVG_URI',
    message: 'svgBody must not contain javascript: URIs',
  },
  {
    pattern: /<\s*style\b|@import/i,
    code: 'UNSAFE_SVG_STYLE',
    message: 'svgBody must not contain <style> blocks or @import',
  },
  {
    pattern: /<\s*use\b[^>]*href\s*=\s*["']?(?!#)/i,
    code: 'UNSAFE_SVG_USE',
    message: 'svgBody <use> may only reference local #fragments',
  },
  {
    pattern: /(?:xlink:)?href\s*=\s*["']?\s*(?:https?:|data:|file:)/i,
    code: 'UNSAFE_SVG_HREF',
    message: 'svgBody must not contain external or data URIs',
  },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/**
 * Validate and normalize an untrusted JSON object into a custom SymbolDefinition.
 * Pure isomorphic code: safe to run in the browser before adding the symbol to a project.
 */
export function normalizeCustomSymbol(input: unknown): CustomSymbolResult {
  const issues: SymbolValidationIssue[] = []
  const push = (code: string, path: string, message: string) => issues.push({ code, path, message })

  if (!isRecord(input)) {
    return {
      valid: false,
      issues: [
        { code: 'INVALID_SYMBOL', path: '', message: 'Symbol definition must be a JSON object' },
      ],
    }
  }

  const id = typeof input.id === 'string' ? input.id.trim() : ''
  if (!ID_PATTERN.test(id)) {
    push(
      'INVALID_ID',
      'id',
      'id must match ^[a-z][a-z0-9_]{1,63}$ (lowercase letters, digits, underscore)',
    )
  }

  const rawSvgBody = typeof input.svgBody === 'string' ? input.svgBody.trim() : ''
  // Legacy generic-component snapshots used a very light frame; darken them on
  // load so existing saved custom symbols match the current canvas rendering.
  const svgBody = rawSvgBody.replace(
    /stroke="#cbd5e1" stroke-width="1\.25"/g,
    'stroke="#0f172a" stroke-width="1.5"',
  )
  if (!svgBody) {
    push('EMPTY_SVG_BODY', 'svgBody', 'svgBody must be a non-empty SVG fragment')
  } else if (svgBody.length > MAX_SVG_LENGTH) {
    push('SVG_TOO_LARGE', 'svgBody', `svgBody must be at most ${MAX_SVG_LENGTH} characters`)
  } else if (/<\s*(svg|html|body|!doctype)\b/i.test(svgBody)) {
    push(
      'SVG_WRAPPER_NOT_ALLOWED',
      'svgBody',
      'svgBody must be an inner SVG fragment without <svg>/<html>/<body> wrappers',
    )
  } else {
    for (const rule of FORBIDDEN_SVG_PATTERNS) {
      if (rule.pattern.test(svgBody)) push(rule.code, 'svgBody', rule.message)
    }
    // The fragment must be well-formed XML: parse it inside a throwaway <svg> root.
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(
        `<svg xmlns="http://www.w3.org/2000/svg">${svgBody}</svg>`,
        'image/svg+xml',
      )
      if (doc.getElementsByTagName('parsererror').length > 0) {
        push('SVG_MALFORMED', 'svgBody', 'svgBody is not well-formed XML/SVG')
      }
    }
  }

  const width = typeof input.width === 'number' ? input.width : Number.NaN
  const height = typeof input.height === 'number' ? input.height : Number.NaN
  if (!Number.isFinite(width) || width < 8 || width > 2000) {
    push('INVALID_WIDTH', 'width', 'width must be a number between 8 and 2000')
  }
  if (!Number.isFinite(height) || height < 8 || height > 2000) {
    push('INVALID_HEIGHT', 'height', 'height must be a number between 8 and 2000')
  }
  const minPortSpacing = typeof input.minPortSpacing === 'number' ? input.minPortSpacing : undefined
  if (
    input.minPortSpacing !== undefined &&
    (minPortSpacing === undefined ||
      !Number.isFinite(minPortSpacing) ||
      minPortSpacing < 12 ||
      minPortSpacing > 120)
  ) {
    push(
      'INVALID_MIN_PORT_SPACING',
      'minPortSpacing',
      'minPortSpacing must be a number between 12 and 120',
    )
  }

  const portLabelFontSize =
    typeof input.portLabelFontSize === 'number' ? input.portLabelFontSize : undefined
  if (
    input.portLabelFontSize !== undefined &&
    (portLabelFontSize === undefined ||
      !Number.isFinite(portLabelFontSize) ||
      portLabelFontSize < 6 ||
      portLabelFontSize > 20)
  ) {
    push(
      'INVALID_PORT_LABEL_FONT_SIZE',
      'portLabelFontSize',
      'portLabelFontSize must be a number between 6 and 20',
    )
  }

  const accent = optionalString(input.accent) ?? '#0f172a'
  if (!COLOR_PATTERN.test(accent)) {
    push('INVALID_ACCENT', 'accent', 'accent must be a hex colour such as #0f172a')
  }

  const rawPorts = input.ports
  const ports: DevicePort[] = []
  if (!Array.isArray(rawPorts)) {
    push('INVALID_PORTS', 'ports', 'ports must be an array (at least one port is required)')
  } else if (rawPorts.length === 0) {
    push('NO_PORTS', 'ports', 'A custom symbol needs at least one port')
  } else if (rawPorts.length > MAX_PORTS) {
    push('TOO_MANY_PORTS', 'ports', `A custom symbol may have at most ${MAX_PORTS} ports`)
  } else {
    for (const raw of rawPorts) {
      if (isRecord(raw)) ports.push({ ...(raw as unknown as DevicePort) })
    }
  }

  const aliasesRaw = input.aliases
  const aliases = Array.isArray(aliasesRaw)
    ? aliasesRaw
        .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        .map((a) => a.trim())
    : []

  if (issues.length > 0) return { valid: false, issues }

  const symbol: SymbolDefinition = {
    id,
    name: String(input.name ?? '').trim(),
    nameEn: optionalString(input.nameEn),
    defaultTagPrefix: String(input.defaultTagPrefix ?? 'CUSTOM').trim(),
    category: optionalString(input.category) ?? '自定义符号',
    domain: (optionalString(input.domain) ?? 'hybrid') as SymbolDefinition['domain'],
    standard: (optionalString(input.standard) ?? 'CUSTOM') as SymbolDefinition['standard'],
    width,
    height,
    ...(minPortSpacing !== undefined ? { minPortSpacing } : {}),
    ...(portLabelFontSize !== undefined ? { portLabelFontSize } : {}),
    accent,
    svgBody,
    ports,
    defaultSpec: optionalString(input.defaultSpec),
    itemKind: input.itemKind === 'annotation' ? 'annotation' : 'electrical',
    standardReference: optionalString(input.standardReference),
    usage: optionalString(input.usage),
    keywords: Array.isArray(input.keywords)
      ? input.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      : [],
    descriptionZh: optionalString(input.descriptionZh),
    descriptionEn: optionalString(input.descriptionEn),
    aliases,
  }

  const check = validateSymbolDefinition(symbol)
  if (!check.valid) return { valid: false, issues: check.issues }
  return { valid: true, issues: [], symbol }
}

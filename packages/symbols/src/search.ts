import type { DiagramDomain, DiagramStandard } from '@elecanvs/ir'
import type { SymbolDefinition } from './index.js'
import { pinyinReadings } from './pinyin.js'
import { sortSymbolCategories } from './taxonomy.js'

export interface SymbolSearchOptions {
  /**
   * Free text: name, English name, id, aliases, keywords, category, description,
   * and pinyin (full syllables or initials, e.g. "duanluqi" / "dlq").
   */
  query?: string
  domain?: DiagramDomain | 'all'
  category?: string | 'all'
  standard?: DiagramStandard | 'all'
  /** Restrict to these ids (e.g. the user's favourites). */
  onlyIds?: readonly string[]
  lang?: 'zh' | 'en'
  limit?: number
}

export interface SymbolSearchHit {
  symbol: SymbolDefinition
  score: number
  /** Which fields contributed to the match, for debugging and tests. */
  matchedFields: string[]
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s_\-/]+/g, ' ')
    .trim()
}

interface Field {
  name: string
  weight: number
  text: string
}

/**
 * Append pinyin match fields derived from a Chinese text. The compact reading
 * matches full pinyin ("duanluqi", prefix "duanl") and the initials reading
 * matches acronym-style queries ("dlq", prefix "dl"). Polyphonic characters
 * contribute one pair of fields per reading.
 */
function pushPinyinFields(
  fields: Field[],
  kind: string,
  text: string,
  compactWeight: number,
  initialsWeight: number,
): void {
  for (const reading of pinyinReadings(text)) {
    fields.push({ name: `${kind}Pinyin`, weight: compactWeight, text: reading.compact })
    fields.push({ name: `${kind}Initials`, weight: initialsWeight, text: reading.initials })
  }
}

function fieldsOf(symbol: SymbolDefinition): Field[] {
  const fields: Field[] = [
    { name: 'id', weight: 30, text: normalize(symbol.id) },
    { name: 'name', weight: 50, text: normalize(symbol.name) },
    { name: 'nameEn', weight: 50, text: normalize(symbol.nameEn ?? '') },
    { name: 'defaultTagPrefix', weight: 18, text: normalize(symbol.defaultTagPrefix) },
    { name: 'category', weight: 14, text: normalize(symbol.category) },
    { name: 'defaultSpec', weight: 10, text: normalize(symbol.defaultSpec ?? '') },
    {
      name: 'descriptionZh',
      weight: 8,
      text: normalize(symbol.descriptionZh ?? symbol.usage ?? ''),
    },
    { name: 'descriptionEn', weight: 8, text: normalize(symbol.descriptionEn ?? '') },
  ]
  pushPinyinFields(fields, 'name', symbol.name, 40, 26)
  pushPinyinFields(fields, 'category', symbol.category, 12, 8)
  for (const alias of symbol.aliases ?? []) {
    fields.push({ name: 'alias', weight: 34, text: normalize(alias) })
    pushPinyinFields(fields, 'alias', alias, 28, 18)
  }
  for (const keyword of symbol.keywords ?? []) {
    fields.push({ name: 'keyword', weight: 24, text: normalize(keyword) })
    pushPinyinFields(fields, 'keyword', keyword, 20, 12)
  }
  return fields
}

/**
 * Score one symbol against the normalized query tokens.
 * Every token must match at least one field (AND semantics); the score is the sum of
 * the best match per token, with bonuses for exact and prefix matches.
 */
function scoreSymbol(
  symbol: SymbolDefinition,
  tokens: string[],
): { score: number; matched: Set<string> } {
  const fields = fieldsOf(symbol).filter((f) => f.text.length > 0)
  if (tokens.length === 0) return { score: 0, matched: new Set() }

  let total = 0
  const matched = new Set<string>()
  for (const token of tokens) {
    let best = 0
    for (const field of fields) {
      let tokenScore = 0
      if (field.text === token) {
        tokenScore = field.weight * 3
      } else if (field.text.startsWith(token)) {
        tokenScore = field.weight * 2
      } else if (field.text.includes(token)) {
        tokenScore = field.weight
      } else if (field.name === 'descriptionEn' || field.name === 'descriptionZh') {
        // word-prefix match inside a sentence ("term" matches "terminals")
        const words = field.text.split(/[^a-z0-9\u4e00-\u9fff]+/)
        if (words.some((w) => w.startsWith(token))) tokenScore = field.weight
      }
      if (tokenScore > 0) {
        matched.add(field.name)
        if (tokenScore > best) best = tokenScore
      }
    }
    if (best === 0) return { score: 0, matched: new Set() }
    total += best
  }
  // Shorter names are usually better matches for the same score.
  total += Math.max(0, 20 - symbol.name.length) * 0.1
  return { score: total, matched }
}

/**
 * Filter and rank the symbol library. Pure, deterministic and isomorphic.
 */
export function searchSymbols(
  library: readonly SymbolDefinition[],
  options: SymbolSearchOptions = {},
): SymbolSearchHit[] {
  const { query = '', domain = 'all', category = 'all', standard = 'all', onlyIds, limit } = options
  const tokens = normalize(query)
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const allowed = onlyIds ? new Set(onlyIds) : null

  const hits: SymbolSearchHit[] = []
  for (const symbol of library) {
    if (domain !== 'all' && symbol.domain !== domain) continue
    if (category !== 'all' && symbol.category !== category) continue
    if (standard !== 'all' && symbol.standard !== standard) continue
    if (allowed && !allowed.has(symbol.id)) continue
    const { score, matched } = scoreSymbol(symbol, tokens)
    if (tokens.length > 0 && score <= 0) continue
    hits.push({ symbol, score, matchedFields: [...matched] })
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.symbol.name.localeCompare(b.symbol.name, 'zh-Hans-CN')
  })
  return typeof limit === 'number' && limit >= 0 ? hits.slice(0, limit) : hits
}

/** Distinct categories present in a library, in first-seen order. */
export function listSymbolCategories(library: readonly SymbolDefinition[]): string[] {
  const seen = new Set<string>()
  for (const symbol of library) seen.add(symbol.category)
  return sortSymbolCategories([...seen])
}

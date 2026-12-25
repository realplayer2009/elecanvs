import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ELECANVS_FEW_SHOTS,
  ELECANVS_SYSTEM_PROMPT,
  ELECANVS_SYSTEM_PROMPT_EN,
  ELECANVS_SYSTEM_PROMPT_MD,
} from './prompts.js'

const ELECANVS_TOOL_NAMES = [
  'elecanvs_summary',
  'elecanvs_explain_device',
  'elecanvs_trace',
  'elecanvs_erc',
  'elecanvs_apply_patch',
  'elecanvs_export_bom',
  'elecanvs_export_wirelist',
  'elecanvs_export_wireviz',
  'elecanvs_export_dxf',
  'elecanvs_export_kicad_netlist',
  'elecanvs_terminal_strip',
  'elecanvs_import_wireviz',
  'elecanvs_import_qet',
  'elecanvs_import_kicad',
]

describe('elecanvs prompt constants', () => {
  it('provides non-empty Chinese and English prompts', () => {
    expect(ELECANVS_SYSTEM_PROMPT.length).toBeGreaterThan(1000)
    expect(ELECANVS_SYSTEM_PROMPT_EN.length).toBeGreaterThan(1000)
    expect(ELECANVS_SYSTEM_PROMPT).toContain('角色与边界')
    expect(ELECANVS_SYSTEM_PROMPT_EN).toContain('Role and boundaries')
  })

  it.each(ELECANVS_TOOL_NAMES)('documents %s in both languages', (tool) => {
    expect(ELECANVS_SYSTEM_PROMPT).toContain(tool)
    expect(ELECANVS_SYSTEM_PROMPT_EN).toContain(tool)
  })

  it('documents every terminal tool and the write-confirmation rule', () => {
    for (const tool of [
      'terminal_list',
      'terminal_inspect',
      'terminal_check',
      'terminal_create',
      'terminal_configure',
      'terminal_append',
      'terminal_bridge',
      'terminal_shorting',
      'terminal_auto_renumber',
      'terminal_export',
    ]) {
      expect(ELECANVS_SYSTEM_PROMPT).toContain(tool)
      expect(ELECANVS_SYSTEM_PROMPT_EN).toContain(tool)
    }
    expect(ELECANVS_SYSTEM_PROMPT).toContain('write=false')
    expect(ELECANVS_SYSTEM_PROMPT).toContain('write=true')
    expect(ELECANVS_SYSTEM_PROMPT_EN).toContain('write=false')
    expect(ELECANVS_SYSTEM_PROMPT_EN).toContain('write=true')
  })

  it('keeps constants synchronized with the Markdown manual', () => {
    const markdown = readFileSync(
      new URL('../prompts/elecanvs-assistant.md', import.meta.url),
      'utf8',
    )
    const zh = markdown
      .split('<!-- PROMPT_ZH_START -->')[1]
      .split('<!-- PROMPT_ZH_END -->')[0]
      .trim()
    const en = markdown
      .split('<!-- PROMPT_EN_START -->')[1]
      .split('<!-- PROMPT_EN_END -->')[0]
      .trim()
    expect(ELECANVS_SYSTEM_PROMPT).toBe(zh)
    expect(ELECANVS_SYSTEM_PROMPT_EN).toBe(en)
    expect(ELECANVS_SYSTEM_PROMPT_MD).toBe(`${zh}\n\n---\n\n${en}`)
  })

  it('provides at least four non-empty bilingual few-shot examples', () => {
    expect(ELECANVS_FEW_SHOTS.length).toBeGreaterThanOrEqual(4)
    for (const example of ELECANVS_FEW_SHOTS) {
      expect(example.input.trim()).not.toBe('')
      expect(example.plan.trim()).not.toBe('')
    }
    expect(ELECANVS_FEW_SHOTS.some((example) => /[\u4e00-\u9fff]/.test(example.input))).toBe(true)
    expect(ELECANVS_FEW_SHOTS.some((example) => /[A-Za-z]{4}/.test(example.input))).toBe(true)
  })

  it('covers real patch operations, recovery, and clarification rules', () => {
    for (const prompt of [ELECANVS_SYSTEM_PROMPT, ELECANVS_SYSTEM_PROMPT_EN]) {
      expect(prompt).toContain('add_device')
      expect(prompt).toContain('add_wire')
      expect(prompt).toContain('rename_wire_label')
      expect(prompt).toContain('REVISION_CONFLICT')
      expect(prompt).toContain('HASH_CONFLICT')
    }
    expect(ELECANVS_SYSTEM_PROMPT).toContain('缺失参数追问规则')
    expect(ELECANVS_SYSTEM_PROMPT_EN).toContain('Missing-parameter clarification')
  })
})

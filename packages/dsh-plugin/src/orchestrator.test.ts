import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { listToolNames, planWorkflow } from './orchestrator.js'
import type { WorkflowId } from './orchestrator.js'

interface EvalInstruction {
  id: string
  instruction: string
  expectedWorkflow: WorkflowId
  expectedTools: string[]
  requiresConfirmation: boolean
  notes?: string
}

const evalSet = JSON.parse(
  readFileSync(new URL('../eval/instructions.json', import.meta.url), 'utf8'),
) as EvalInstruction[]

describe('planWorkflow', () => {
  it('ships twenty evaluation instructions covering every workflow', () => {
    expect(evalSet).toHaveLength(20)
    expect(new Set(evalSet.map((item) => item.expectedWorkflow))).toEqual(
      new Set<WorkflowId>([
        'summarize',
        'explain',
        'trace',
        'erc',
        'patch',
        'export',
        'import',
        'terminal',
        'clarify',
        'unsupported',
      ]),
    )
  })

  it.each(evalSet)('$id matches its expected workflow and tools', (item) => {
    const plan = planWorkflow(item.instruction)
    expect(plan.id).toBe(item.expectedWorkflow)
    expect(plan.steps.map((step) => step.tool)).toEqual(item.expectedTools)
    expect(plan.requiresConfirmation).toBe(item.requiresConfirmation)
    expect(plan.missing).toBeUndefined()
    for (const step of plan.steps) {
      expect(listToolNames()).toContain(step.tool)
    }
  })

  it('plans patch as read → baseline ERC → preview → confirmed write', () => {
    const plan = planWorkflow('把 a.elecanvs.json 中 w1 重命名为 101')
    expect(plan.steps.map((step) => step.tool)).toEqual([
      'elecanvs_summary',
      'elecanvs_erc',
      'elecanvs_apply_patch',
      'elecanvs_apply_patch',
    ])
    expect(plan.steps.filter((step) => step.write === true)).toHaveLength(1)
    const previewIndex = plan.steps.findIndex((step) => step.write === false)
    const writeIndex = plan.steps.findIndex((step) => step.write === true)
    expect(previewIndex).toBeGreaterThan(-1)
    expect(writeIndex).toBeGreaterThan(previewIndex)
    expect(plan.steps[writeIndex].purpose).toMatch(/确认/)
    expect(plan.requiresConfirmation).toBe(true)
  })

  it.each([
    ['导出 BOM', 'elecanvs_export_bom'],
    ['导出接线表 CSV', 'elecanvs_export_wirelist'],
    ['export WireViz YAML', 'elecanvs_export_wireviz'],
    ['export DXF', 'elecanvs_export_dxf'],
    ['导出 KiCad 网表', 'elecanvs_export_kicad_netlist'],
    ['export KiCad netlist', 'elecanvs_export_kicad_netlist'],
  ])('selects the export tool for %s', (instruction, tool) => {
    expect(planWorkflow(`${instruction} a.elecanvs.json`).steps.map((step) => step.tool)).toContain(
      tool,
    )
  })

  it.each([
    ['import QET a.qet', 'elecanvs_import_qet'],
    ['导入 WireViz a.yaml', 'elecanvs_import_wireviz'],
    ['导入 KiCad 原理图 a.kicad_sch', 'elecanvs_import_kicad'],
    ['import KiCad a.kicad_sch', 'elecanvs_import_kicad'],
  ])('selects the import tool for %s and then runs ERC', (instruction, tool) => {
    const plan = planWorkflow(instruction)
    expect(plan.steps.map((step) => step.tool)).toEqual([tool, 'elecanvs_erc'])
    expect(plan.requiresConfirmation).toBe(false)
  })

  it.each([
    'Configure terminal strip X1 in a.elecanvs.json',
    '配置 a.elecanvs.json 的端子排 X1',
    '给 a.elecanvs.json 的端子排 X1 添加短接片',
  ])('previews and confirms terminal mutations: %s', (instruction) => {
    const plan = planWorkflow(instruction)
    expect(plan.id).toBe('terminal')
    expect(plan.requiresConfirmation).toBe(true)
    expect(plan.steps.some((step) => step.write === false)).toBe(true)
    expect(plan.steps.at(-1)?.write).toBe(true)
  })

  it.each([
    '统计设备数量',
    'Explain pins',
    'Trace the circuit',
    'Run ERC',
    '添加设备',
    'Export BOM',
    'Import QET',
    'List terminal strips',
  ])('asks for a missing path instead of guessing: %s', (instruction) => {
    const plan = planWorkflow(instruction)
    expect(plan.missing).toEqual(['path'])
    expect(plan.question).toBeTruthy()
  })

  it('honors explicit absence of a file even when text contains a path', () => {
    const plan = planWorkflow('统计 a.elecanvs.json 的设备', { hasFile: false })
    expect(plan.missing).toEqual(['path'])
  })

  it('uses the attached file context when no path appears in text', () => {
    const plan = planWorkflow('统计设备数量', { hasFile: true, fileName: 'drawing.elecanvs.json' })
    expect(plan.id).toBe('summarize')
    expect(plan.missing).toBeUndefined()
  })

  it('returns a question and no tools for empty or unrelated input', () => {
    for (const input of ['', '   ', '你好', '今天天气不错']) {
      const plan = planWorkflow(input)
      expect(plan.id).toBe('clarify')
      expect(plan.steps).toEqual([])
      expect(plan.question).toBeTruthy()
    }
  })

  it('is deterministic and does not mutate context', () => {
    const context = { hasFile: true, fileName: 'a.elecanvs.json' }
    const snapshot = JSON.stringify(context)
    expect(planWorkflow('统计设备', context)).toEqual(planWorkflow('统计设备', context))
    expect(JSON.stringify(context)).toBe(snapshot)
  })

  it('lists all 24 real tools without duplicates', () => {
    expect(listToolNames()).toHaveLength(24)
    expect(new Set(listToolNames()).size).toBe(24)
    expect(listToolNames()).toContain('terminal_shorting')
    expect(listToolNames()).toContain('elecanvs_export_kicad_netlist')
    expect(listToolNames()).toContain('elecanvs_import_kicad')
  })

  it('routes KiCad schematic import to elecanvs_import_kicad then elecanvs_erc', () => {
    const plan = planWorkflow('导入 KiCad 原理图 a.kicad_sch')
    expect(plan.id).toBe('import')
    expect(plan.steps.map((step) => step.tool)).toEqual(['elecanvs_import_kicad', 'elecanvs_erc'])
    expect(plan.missing).toBeUndefined()
    expect(plan.requiresConfirmation).toBe(false)
  })

  it('routes KiCad netlist export to elecanvs_export_kicad_netlist', () => {
    const plan = planWorkflow('导出 KiCad 网表 a.elecanvs.json')
    expect(plan.id).toBe('export')
    expect(plan.steps.map((step) => step.tool)).toContain('elecanvs_export_kicad_netlist')
  })

  it('routes grouped shorting requests to terminal_shorting with preview and confirmation', () => {
    const plan = planWorkflow(
      '把 a.elecanvs.json 端子排 X1 的 3 4 5 短接成一组，20 21 22 短接成一组',
    )
    expect(plan.id).toBe('terminal')
    expect(plan.requiresConfirmation).toBe(true)
    const tools = plan.steps.map((step) => step.tool)
    expect(tools).toContain('terminal_shorting')
    expect(tools).not.toContain('terminal_bridge')
    expect(
      plan.steps.filter((step) => step.tool === 'terminal_shorting').map((step) => step.write),
    ).toEqual([false, true])
  })

  it.each([
    '把 a.elecanvs.json 中端子排 X1 删除',
    '删除端子排 X1',
    '把 a.elecanvs.json 的端子排 X1 重命名为 X2',
    'rename terminal strip X1 in a.elecanvs.json',
    '把端子排 X1 的标签改成 X2',
  ])('returns unsupported without tools or guessed parameters: %s', (instruction) => {
    const plan = planWorkflow(instruction)
    expect(plan.id).toBe('unsupported')
    expect(plan.steps).toEqual([])
    expect(plan.requiresConfirmation).toBe(false)
    expect(plan.question).toMatch(/不支持|Unsupported/)
    expect(plan.missing).toBeUndefined()
  })

  it.each([
    ['对 a.elecanvs.json 执行 ERC，然后导出 BOM', ['erc', 'export']],
    ['统计设备数量并导出接线表 a.elecanvs.json', ['summarize', 'export']],
    ['Run ERC then export BOM for a.elecanvs.json', ['erc', 'export']],
    ['把 a.elecanvs.json 中 w1 重命名为 101 并解释 DRV1 的引脚', ['patch', 'explain']],
  ])('asks the user to split composite intents: %s', (instruction, intents) => {
    const plan = planWorkflow(instruction)
    expect(plan.id).toBe('clarify')
    expect(plan.steps).toEqual([])
    expect(plan.requiresConfirmation).toBe(false)
    expect(plan.missing).toBeUndefined()
    for (const intent of intents) expect(plan.question).toContain(intent)
  })

  it('exposes the detected workflows on a composite clarify plan', () => {
    const plan = planWorkflow('对 a.elecanvs.json 执行 ERC，然后导出 BOM')
    expect(plan.id).toBe('clarify')
    expect(plan.composite).toEqual(['erc', 'export'])
  })

  it('keeps single-workflow conjunctions on one plan', () => {
    const grouped = planWorkflow(
      '把 a.elecanvs.json 端子排 X1 的 3 4 5 短接成一组，20 21 22 短接成一组',
    )
    expect(grouped.id).toBe('terminal')
    expect(grouped.steps.some((step) => step.tool === 'terminal_shorting')).toBe(true)

    const multiExport = planWorkflow('导出 BOM 并导出接线表 a.elecanvs.json')
    expect(multiExport.id).toBe('export')
    expect(multiExport.steps.map((step) => step.tool)).toEqual([
      'elecanvs_export_bom',
      'elecanvs_export_wirelist',
    ])
  })
})

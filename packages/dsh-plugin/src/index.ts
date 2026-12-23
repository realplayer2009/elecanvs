/**
 * DeepSeek Harness (dsh) Cordis plugin for elecanvs.
 *
 * Exposes 12 model-facing tools over `.elecanvs.json`, WireViz YAML, and
 * QElectroTech `.qet` XML files, strictly compatible with real `dsh`
 * (`@deepseek-ai/cordis` + `@deepseek-ai/dsh-tools` `ToolRuntime`):
 *   - Every tool includes `parameters`, `output.schema`, `output.render`, and `execute`.
 *   - `Config` implements Standard Schema v1 so Cordis validates `rootDir` on load.
 *   - All return values are normalized to lossless JSON so `dsh-tools` accepts them cleanly.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import {
  applyPatch,
  explainDevice,
  exportBomCsv,
  exportTerminalStripCsv,
  exportWireListCsv,
  exportWireVizYaml,
  generateTerminalStrips,
  runErc,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  validateDocument,
} from '@elecanvs/ir'
import type { ElecanvsDocument, PatchOperation } from '@elecanvs/ir'
import { exportDxf, importQetXml, importWireVizYaml } from '@elecanvs/importers'

export interface ElecanvsPluginConfig {
  /** Workspace root every file argument is confined to. */
  rootDir: string
}

/** Standard Schema v1 validator accepted by Cordis plugin loader without coupling to workspace deps. */
export const Config = {
  '~standard': {
    version: 1 as const,
    vendor: 'elecanvs',
    validate(value: unknown) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { issues: [{ message: 'elecanvs config 必须是对象，且包含 rootDir 字符串' }] }
      }
      const rootDir = (value as Record<string, unknown>).rootDir
      if (typeof rootDir !== 'string' || !rootDir.trim()) {
        return { issues: [{ message: 'elecanvs config.rootDir 必须是非空字符串路径' }] }
      }
      return { value: { rootDir: rootDir.trim() } satisfies ElecanvsPluginConfig }
    },
  },
}

export interface DshToolOutputRenderBlock {
  type: 'text'
  text: string
}

export interface DshToolDescriptor {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: {
    schema: Record<string, unknown>
    render(args: Record<string, unknown>, value: unknown): DshToolOutputRenderBlock[]
  }
  execute(args: Record<string, unknown>): Promise<unknown>
}

export interface DshToolRegistryLike {
  register(tool: DshToolDescriptor): unknown
}

export interface DshContextLike {
  tools: DshToolRegistryLike
}

type DshToolSpec = Omit<DshToolDescriptor, 'parameters'> & {
  parameters: Record<string, Record<string, unknown>>
}

export const name = 'dsh-elecanvs'
export const inject = ['tools']

function toJsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function renderJsonText(_args: Record<string, unknown>, value: unknown): DshToolOutputRenderBlock[] {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function resolveSafePath(rootDir: string, relativePath: string): string {
  const root = resolve(rootDir)
  const target = resolve(root, relativePath)
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error(`路径越界: ${relativePath}`)
  }
  return target
}

async function loadDoc(rootDir: string, filePath: string): Promise<{ absPath: string; doc: ElecanvsDocument }> {
  const absPath = resolveSafePath(rootDir, filePath)
  const raw = await readFile(absPath, 'utf8')
  const parsed: unknown = JSON.parse(raw)
  const res = validateDocument(parsed)
  if (!res.valid || !res.document) {
    throw new Error(`无效的 elecanvs 文档: ${res.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`)
  }
  return { absPath, doc: res.document }
}

const OPEN_OBJECT_SCHEMA = { type: 'object', additionalProperties: true } as const

/** Compile the author-friendly per-property DSL into the raw JSON Schema dsh sends to models. */
function compileParameterSchema(spec: Record<string, Record<string, unknown>>): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [name, definition] of Object.entries(spec)) {
    const { required: isRequired, ...schema } = definition
    properties[name] = schema
    if (isRequired === true) required.push(name)
  }
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

export function createElecanvsTools(config: ElecanvsPluginConfig): DshToolDescriptor[] {
  const { rootDir } = config

  const tools: DshToolSpec[] = [
    {
      name: 'elecanvs_summary',
      description: '读取 .elecanvs.json 电气接线图的结构化摘要（设备、网络、引脚连接统计与导线列表采样）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return toJsonValue(summarizeDocument(doc))
      },
    },
    {
      name: 'elecanvs_explain_device',
      description: '解释指定设备位号（如 YC、TA1、DRV1）的所有引脚及其连接对端。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
        device: { type: 'string', required: true, description: '设备 id 或位号 tag' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            text: { type: 'string' },
          },
          required: ['text'],
        },
        render: (_args, value) => [{ type: 'text', text: String((value as { text: string }).text) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return { text: explainDevice(doc, String(args.device)) }
      },
    },
    {
      name: 'elecanvs_trace',
      description: '电气回路追踪：传入 from（可选 port）追踪整个连通回路；传入 from 和 to 计算最短路径。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
        from: { type: 'string', required: true, description: '起始设备 id 或位号 tag' },
        port: { type: 'string', description: '可选起始引脚 id' },
        to: { type: 'string', description: '可选目标设备 id 或位号 tag（传入则返回最短路径）' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: (_args, value) => {
          const v = value as { found?: boolean; summary?: string }
          return [{ type: 'text', text: v.summary ?? JSON.stringify(value, null, 2) }]
        },
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        if (args.to) {
          const path = tracePath(doc, String(args.from), String(args.to))
          if (!path) {
            return { found: false, summary: `未找到从 ${String(args.from)} 到 ${String(args.to)} 的电气通路` }
          }
          return toJsonValue({ found: true, ...path })
        }
        return toJsonValue({
          found: true,
          ...traceConnectedComponent(doc, String(args.from), args.port ? String(args.port) : undefined),
        })
      },
    },
    {
      name: 'elecanvs_erc',
      description: '对电气接线图执行确定性规则检查（DC 正负极直连短路、10kV CT 二次开路/未接地、悬空引脚、线号重复、CAN 缺终端电阻等）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        const issues = runErc(doc)
        return toJsonValue({
          total: issues.length,
          errors: issues.filter((i) => i.severity === 'error').length,
          warnings: issues.filter((i) => i.severity === 'warning').length,
          issues,
        })
      },
    },
    {
      name: 'elecanvs_apply_patch',
      description: '对 .elecanvs.json 应用结构化 Patch（增删改设备/导线/网络/重命名线号），可选 write=true 落盘并返回 Diff 摘要与最新 ERC 结果。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
        ops: {
          type: 'array',
          required: true,
          items: { type: 'object', additionalProperties: true },
          description: 'PatchOperation 数组',
        },
        write: { type: 'boolean', description: '是否写回原文件（默认 false，仅预览 diff）' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const ops = (Array.isArray(args.ops) ? args.ops : []) as PatchOperation[]
        const result = applyPatch(doc, ops)
        if (args.write === true && result.errors.length === 0) {
          await writeFile(absPath, JSON.stringify(result.document, null, 2), 'utf8')
        }
        return toJsonValue({
          applied: result.applied,
          errors: result.errors,
          written: args.write === true && result.errors.length === 0,
          diff: result.diff,
          ercCount: runErc(result.document).length,
        })
      },
    },
    {
      name: 'elecanvs_export_bom',
      description: '导出 BOM 清单 CSV。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { csv: { type: 'string' } },
          required: ['csv'],
        },
        render: (_args, value) => [{ type: 'text', text: String((value as { csv: string }).csv) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return { csv: exportBomCsv(doc) }
      },
    },
    {
      name: 'elecanvs_export_wirelist',
      description: '导出 Pin-to-Pin 接线表 CSV。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { csv: { type: 'string' } },
          required: ['csv'],
        },
        render: (_args, value) => [{ type: 'text', text: String((value as { csv: string }).csv) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return { csv: exportWireListCsv(doc) }
      },
    },
    {
      name: 'elecanvs_export_wireviz',
      description: '导出兼容 WireViz 的声明式线束 YAML。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { yaml: { type: 'string' } },
          required: ['yaml'],
        },
        render: (_args, value) => [{ type: 'text', text: String((value as { yaml: string }).yaml) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return { yaml: exportWireVizYaml(doc) }
      },
    },
    {
      name: 'elecanvs_export_dxf',
      description: '导出 AutoCAD / LibreCAD / 中望CAD 可直接打开的 DXF R12 ASCII 图纸。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { dxf: { type: 'string' } },
          required: ['dxf'],
        },
        render: (_args, value) => [{ type: 'text', text: String((value as { dxf: string }).dxf) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return { dxf: exportDxf(doc) }
      },
    },
    {
      name: 'elecanvs_terminal_strip',
      description: '生成 10kV 二次柜端子排接线表（结构化 JSON + CSV），列出每个端子的线号与对端设备/引脚。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 文件路径' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: (_args, value) => [{ type: 'text', text: String((value as { csv: string }).csv) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return toJsonValue({
          strips: generateTerminalStrips(doc),
          csv: exportTerminalStripCsv(doc),
        })
      },
    },
    {
      name: 'elecanvs_import_wireviz',
      description: '将 WireViz YAML 线束文件导入并转换为 .elecanvs.json。',
      parameters: {
        yamlPath: { type: 'string', required: true, description: '相对工作区的 WireViz YAML 文件路径' },
        outPath: { type: 'string', description: '可选：保存转换后的 .elecanvs.json 路径' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const absIn = resolveSafePath(rootDir, String(args.yamlPath))
        const raw = await readFile(absIn, 'utf8')
        const doc = importWireVizYaml(raw)
        if (args.outPath) {
          const absOut = resolveSafePath(rootDir, String(args.outPath))
          await writeFile(absOut, JSON.stringify(doc, null, 2), 'utf8')
        }
        return toJsonValue({
          title: doc.title,
          deviceCount: doc.devices.length,
          wireCount: doc.wires.length,
          written: Boolean(args.outPath),
          ercCount: runErc(doc).length,
        })
      },
    },
    {
      name: 'elecanvs_import_qet',
      description: '将 QElectroTech .qet XML 原理图导入并转换为 .elecanvs.json。',
      parameters: {
        qetPath: { type: 'string', required: true, description: '相对工作区的 .qet 文件路径' },
        outPath: { type: 'string', description: '可选：保存转换后的 .elecanvs.json 路径' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const absIn = resolveSafePath(rootDir, String(args.qetPath))
        const raw = await readFile(absIn, 'utf8')
        const doc = importQetXml(raw)
        if (args.outPath) {
          const absOut = resolveSafePath(rootDir, String(args.outPath))
          await writeFile(absOut, JSON.stringify(doc, null, 2), 'utf8')
        }
        return toJsonValue({
          title: doc.title,
          deviceCount: doc.devices.length,
          wireCount: doc.wires.length,
          written: Boolean(args.outPath),
          ercCount: runErc(doc).length,
        })
      },
    },
  ]

  return tools.map((tool) => ({
    ...tool,
    parameters: compileParameterSchema(tool.parameters),
  }))
}

export function apply(ctx: DshContextLike, config: ElecanvsPluginConfig): void {
  for (const tool of createElecanvsTools(config)) {
    ctx.tools.register(tool)
  }
}

/**
 * DeepSeek Harness (dsh) Cordis plugin for dedicated terminal strip engineering.
 *
 * Exposes 9 model-facing tools strictly compatible with `@deepseek-ai/dsh-tools`:
 *   - terminal_list         : list all terminal strips in a drawing
 *   - terminal_inspect      : detailed internal/external view + bridges
 *   - terminal_check        : terminal-specific ERC (single-sided, over-crimped, CT test type, mixed nets)
 *   - terminal_create       : create a new DIN-rail terminal strip
 *   - terminal_configure    : configure unitCount, multi-in/out, orientation, numbering, and kind safely
 *   - terminal_append       : append terminals to an existing strip
 *   - terminal_bridge       : add/remove jumper or shorting bar bridge
 *   - terminal_auto_renumber: renumber units neatly (1, 2, 3...)
 *   - terminal_export       : export SVG diagram / printable HTML / Markdown / CSV
 */

import { readFile, writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { validateDocument } from '@elecanvs/ir'
import type { ElecanvsDocument, TerminalKind } from '@elecanvs/ir'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  checkTerminalStrips,
  configureTerminalStrip,
  createTerminalStrip,
  inspectTerminalStrip,
  listTerminalStrips,
  removeTerminalBridge,
} from './engine.js'
import type { SimpleTerminalKind, TerminalOrientation, TerminalStripSpec } from './types.js'
import {
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripMarkdown,
  renderTerminalStripSvg,
} from './render.js'

export interface TerminalPluginConfig {
  rootDir: string
}

export const Config = {
  '~standard': {
    version: 1 as const,
    vendor: 'elecanvs-terminal-plugin',
    validate(value: unknown) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { issues: [{ message: 'terminal-plugin config 必须是对象，且包含 rootDir 字符串' }] }
      }
      const rootDir = (value as Record<string, unknown>).rootDir
      if (typeof rootDir !== 'string' || !rootDir.trim()) {
        return { issues: [{ message: 'terminal-plugin config.rootDir 必须是非空字符串路径' }] }
      }
      return { value: { rootDir: rootDir.trim() } satisfies TerminalPluginConfig }
    },
  },
}

export interface DshToolDescriptor {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: {
    schema: Record<string, unknown>
    render(args: Record<string, unknown>, value: unknown): Array<{ type: 'text'; text: string }>
  }
  execute(args: Record<string, unknown>): Promise<unknown>
}

type DshToolSpec = Omit<DshToolDescriptor, 'parameters'> & {
  parameters: Record<string, Record<string, unknown>>
}

export const name = 'dsh-elecanvs-terminal'
export const inject = ['tools']

const OPEN_OBJECT_SCHEMA = { type: 'object', additionalProperties: true } as const
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const renderJson = (_args: Record<string, unknown>, v: unknown) => [
  { type: 'text' as const, text: JSON.stringify(v, null, 2) },
]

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
  const res = validateDocument(JSON.parse(raw))
  if (!res.valid || !res.document) {
    throw new Error(`无效的 elecanvs 文档: ${res.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`)
  }
  return { absPath, doc: res.document }
}

export function createTerminalTools(config: TerminalPluginConfig): DshToolDescriptor[] {
  const { rootDir } = config

  const tools: DshToolSpec[] = [
    {
      name: 'terminal_list',
      description: '列出电气图中所有端子排（含总位数、已用数、备用数与短接片数）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        return json({ strips: listTerminalStrips(doc) })
      },
    },
    {
      name: 'terminal_inspect',
      description: '查看指定端子排（如 1D / X1）的完整柜内侧 ↔ 端子 ↔ 柜外侧接线视图和短接片。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: (_args, value) => {
          const v = value as { found: boolean; markdown?: string }
          return [{ type: 'text', text: v.markdown ?? JSON.stringify(value, null, 2) }]
        },
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        const view = inspectTerminalStrip(doc, String(args.strip))
        if (!view) return { found: false, message: `未找到端子排 ${String(args.strip)}` }
        return json({ found: true, strip: view, markdown: renderTerminalStripMarkdown(view) })
      },
    },
    {
      name: 'terminal_check',
      description: '对端子排执行专项工程校核（单侧悬空、同孔压接>2根、CT 回路未用试验端子、混接不同网络、无效短接片）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', description: '可选：仅检查指定端子排' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        const issues = checkTerminalStrips(doc, args.strip ? String(args.strip) : undefined)
        return json({
          total: issues.length,
          errors: issues.filter((i) => i.severity === 'error').length,
          warnings: issues.filter((i) => i.severity === 'warning').length,
          issues,
        })
      },
    },
    {
      name: 'terminal_create',
      description: '新增一条 DIN 导轨端子排（可选 write=true 落盘）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        tag: { type: 'string', required: true, description: '端子排位号，如 XT1 / 2D' },
        unitCount: { type: 'integer', required: true, description: '端子位数（1-64）' },
        kind: { type: 'string', description: '端子类型：feed_through/test/ground/fuse/disconnect/double_level' },
        spec: { type: 'string', description: '型号规格，如 UK-6N-TEST' },
        location: { type: 'string', description: '安装位置，如 =K01+TERM' },
        write: { type: 'boolean', description: '是否写回原文件' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const res = createTerminalStrip(doc, {
          tag: String(args.tag),
          unitCount: Number(args.unitCount),
          kind: (args.kind ? String(args.kind) : 'feed_through') as TerminalKind,
          spec: args.spec ? String(args.spec) : undefined,
          location: args.location ? String(args.location) : undefined,
        })
        if (args.write === true) {
          await writeFile(absPath, JSON.stringify(res.document, null, 2), 'utf8')
        }
        return json({
          deviceId: res.stripDevice.id,
          tag: res.stripDevice.tag,
          written: args.write === true,
        })
      },
    },
    {
      name: 'terminal_configure',
      description: '参数化配置端子排（位数、多进多出、横竖排方向、起始号/前缀/步长、类型）；若拟删端子孔仍有连线则阻断并返回 blockedPorts。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        unitCount: { type: 'integer', description: '端子位数（1-128）' },
        inCount: { type: 'integer', description: '每单元柜内侧/进线孔数（1-4）' },
        outCount: { type: 'integer', description: '每单元柜外侧/出线孔数（1-4）' },
        orientation: { type: 'string', description: '排布方向：vertical 或 horizontal' },
        numberStart: { type: 'integer', description: '起始编号（非负整数）' },
        numberPrefix: { type: 'string', description: '编号前缀（如 XT）' },
        numberStep: { type: 'integer', description: '编号步长（正整数）' },
        kind: { type: 'string', description: '端子类型：feed_through / test / ground' },
        write: { type: 'boolean', description: '是否写回原文件' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const patch: Partial<TerminalStripSpec> = {}
        if (args.unitCount !== undefined) patch.unitCount = Number(args.unitCount)
        if (args.inCount !== undefined) patch.inCount = Number(args.inCount) as 1 | 2 | 3 | 4
        if (args.outCount !== undefined) patch.outCount = Number(args.outCount) as 1 | 2 | 3 | 4
        if (args.orientation !== undefined) patch.orientation = String(args.orientation) as TerminalOrientation
        if (args.kind !== undefined) patch.kind = String(args.kind) as SimpleTerminalKind
        if (args.numberStart !== undefined || args.numberPrefix !== undefined || args.numberStep !== undefined) {
          patch.numbering = {
            ...(args.numberStart !== undefined ? { start: Number(args.numberStart) } : {}),
            ...(args.numberPrefix !== undefined ? { prefix: String(args.numberPrefix) } : {}),
            ...(args.numberStep !== undefined ? { step: Number(args.numberStep) } : {}),
          } as TerminalStripSpec['numbering']
        }

        const res = configureTerminalStrip(doc, String(args.strip), patch)
        if (!res.ok) {
          return json({
            ok: false,
            blocked: Boolean(res.blockedPorts && res.blockedPorts.length > 0),
            blockedPorts: res.blockedPorts ?? [],
            message: res.message,
            written: false,
          })
        }
        if (args.write === true) {
          await writeFile(absPath, JSON.stringify(res.document, null, 2), 'utf8')
        }
        return json({
          ok: true,
          spec: res.spec,
          strip: inspectTerminalStrip(res.document, res.stripDevice?.id ?? String(args.strip)),
          written: Boolean(args.write),
        })
      },
    },
    {
      name: 'terminal_append',
      description: '向已有端子排末尾追加端子位（可选 write=true 落盘）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        count: { type: 'integer', required: true, description: '追加端子位数' },
        kind: { type: 'string', description: '端子类型' },
        write: { type: 'boolean', description: '是否写回原文件' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const next = appendTerminals(
          doc,
          String(args.strip),
          Number(args.count),
          (args.kind ? String(args.kind) : 'feed_through') as TerminalKind,
        )
        if (args.write === true) {
          await writeFile(absPath, JSON.stringify(next, null, 2), 'utf8')
        }
        const view = inspectTerminalStrip(next, String(args.strip))
        return json({ totalUnits: view?.totalUnits ?? 0, written: args.write === true })
      },
    },
    {
      name: 'terminal_bridge',
      description: '为端子排添加或移除短接片 / 试验短接块（jumper / shorting_bar）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        action: { type: 'string', required: true, description: 'add 或 remove' },
        fromPortId: { type: 'string', required: true, description: '起始端子引脚 id，如 1L' },
        toPortId: { type: 'string', required: true, description: '目标端子引脚 id，如 2L' },
        kind: { type: 'string', description: 'jumper 或 shorting_bar' },
        label: { type: 'string', description: '短接说明' },
        write: { type: 'boolean', description: '是否写回原文件' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const next =
          String(args.action) === 'remove'
            ? removeTerminalBridge(doc, String(args.strip), String(args.fromPortId), String(args.toPortId))
            : addTerminalBridge(
                doc,
                String(args.strip),
                String(args.fromPortId),
                String(args.toPortId),
                (args.kind === 'shorting_bar' ? 'shorting_bar' : 'jumper'),
                args.label ? String(args.label) : undefined,
              )
        if (args.write === true) {
          await writeFile(absPath, JSON.stringify(next, null, 2), 'utf8')
        }
        const view = inspectTerminalStrip(next, String(args.strip))
        return json({ bridgeCount: view?.bridgeCount ?? 0, written: args.write === true })
      },
    },
    {
      name: 'terminal_auto_renumber',
      description: '对指定端子排按顺序自动重新编端子号（1, 2, 3...）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        write: { type: 'boolean', description: '是否写回原文件' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const next = autoRenumberTerminals(doc, String(args.strip))
        if (args.write === true) {
          await writeFile(absPath, JSON.stringify(next, null, 2), 'utf8')
        }
        return json({ strip: inspectTerminalStrip(next, String(args.strip)), written: args.write === true })
      },
    },
    {
      name: 'terminal_export',
      description: '导出 EPLAN 风格 DIN 导轨端子排图 SVG / 打印级 HTML 接线卡 / CSV / Markdown。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        format: { type: 'string', required: true, description: 'svg | html | markdown | csv' },
        outPath: { type: 'string', description: '可选：写入相对工作区的输出文件' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            format: { type: 'string' },
            content: { type: 'string' },
            written: { type: 'boolean' },
          },
          required: ['format', 'content', 'written'],
        },
        render: (_args, v) => [{ type: 'text', text: String((v as { content: string }).content) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootDir, String(args.path))
        const view = inspectTerminalStrip(doc, String(args.strip))
        if (!view) throw new Error(`未找到端子排 ${String(args.strip)}`)
        const format = String(args.format).toLowerCase()
        const content =
          format === 'svg'
            ? renderTerminalStripSvg(view)
            : format === 'html'
              ? renderTerminalStripHtml(view)
              : format === 'csv'
                ? renderTerminalStripCsv(view)
                : renderTerminalStripMarkdown(view)
        if (args.outPath) {
          const absOut = resolveSafePath(rootDir, String(args.outPath))
          await writeFile(absOut, content, 'utf8')
        }
        return { format, content, written: Boolean(args.outPath) }
      },
    },
  ]

  return tools.map((tool) => ({
    ...tool,
    parameters: compileParameterSchema(tool.parameters),
  }))
}

export function apply(ctx: { tools: { register(tool: DshToolDescriptor): unknown } }, config: TerminalPluginConfig): void {
  for (const tool of createTerminalTools(config)) {
    ctx.tools.register(tool)
  }
}

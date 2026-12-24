/**
 * DeepSeek Harness (dsh) Cordis plugin for dedicated terminal strip engineering.
 *
 * Exposes 10 model-facing tools strictly compatible with `@deepseek-ai/dsh-tools`:
 *   - terminal_list         : list all terminal strips in a drawing
 *   - terminal_inspect      : detailed internal/external view + shorting groups
 *   - terminal_check        : terminal-specific ERC (single-sided, over-crimped, CT test type, mixed nets)
 *   - terminal_create       : create a new DIN-rail terminal strip
 *   - terminal_configure    : configure unitCount, multi-in/out, orientation, numbering, kind and shorting groups safely
 *   - terminal_append       : append terminals to an existing strip
 *   - terminal_bridge       : add/remove a single jumper or shorting bar bridge
 *   - terminal_shorting     : declaratively set/add/remove/clear parameterized shorting groups (e.g. 3-4-5, 20-21-22)
 *   - terminal_auto_renumber: renumber units neatly (1, 2, 3...)
 *   - terminal_export       : export SVG diagram / printable HTML / Markdown / CSV
 */

import {
  assertSafePath,
  compileParameterSchema,
  createRootDirConfig,
  loadDoc,
  writeDocumentAtomic,
  writeTextAtomic,
} from '@elecanvs/dsh-utils'
import type { WriteDocumentResult } from '@elecanvs/dsh-utils'
import type { TerminalKind } from '@elecanvs/ir'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  checkTerminalStrips,
  clearTerminalShortings,
  configureTerminalStrip,
  createTerminalStrip,
  getTerminalShortingGroups,
  inspectTerminalStrip,
  listTerminalStrips,
  parseTerminalShortingText,
  removeTerminalBridge,
  removeTerminalShorting,
  setTerminalShortings,
} from './engine.js'
import type {
  SimpleTerminalKind,
  TerminalBridgeKind,
  TerminalOrientation,
  TerminalShortingGroupInput,
  TerminalShortingSide,
  TerminalStripSpec,
} from './types.js'
import {
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripMarkdown,
  renderTerminalStripSvg,
} from './render.js'

export interface TerminalPluginConfig {
  rootDir: string
}

export const Config = createRootDirConfig('terminal-plugin')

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

async function writeDocIfRequested(
  absPath: string,
  doc: unknown,
  args: Record<string, unknown>,
): Promise<WriteDocumentResult | null> {
  if (args.write !== true) return null
  return writeDocumentAtomic(absPath, doc, {
    ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
    ...(args.expectedRevision !== undefined
      ? { expectedRevision: String(args.expectedRevision) }
      : {}),
  })
}

function buildWriteConflictPayload(writeRes: Extract<WriteDocumentResult, { ok: false }>) {
  return {
    ok: false,
    conflict: writeRes.code === 'HASH_CONFLICT' || writeRes.code === 'REVISION_CONFLICT',
    code: writeRes.code,
    message: writeRes.message,
    ...(writeRes.currentHash !== undefined ? { currentHash: writeRes.currentHash } : {}),
    ...(writeRes.currentRevision !== undefined
      ? { currentRevision: writeRes.currentRevision }
      : {}),
    written: false,
  }
}

const SHORTING_GROUPS_PARAM = {
  type: 'array',
  description:
    '短接组列表；每组 { units: ["3","4","5"], side?: "internal"|"external", kind?: "shorting_bar"|"jumper", label?: string }。units 为端子号，至少 2 个。',
  items: {
    type: 'object',
    properties: {
      units: {
        type: 'array',
        items: { type: 'string' },
        description: '同一短接片连接的端子号，例如 ["3","4","5"]',
      },
      side: {
        type: 'string',
        enum: ['internal', 'external'],
        description: '短接所在侧：internal 柜内侧（默认），external 柜外侧',
      },
      kind: {
        type: 'string',
        enum: ['jumper', 'shorting_bar'],
        description: 'shorting_bar 短接片（默认）或 jumper 跳线',
      },
      label: { type: 'string', description: '可选备注，如 "CT 短接"' },
    },
    required: ['units'],
  },
}

function coerceShortingGroups(
  raw: unknown,
  defaults?: { kind?: unknown; side?: unknown; label?: unknown },
): { groups: TerminalShortingGroupInput[]; errors: string[] } {
  const groups: TerminalShortingGroupInput[] = []
  const errors: string[] = []
  if (raw === undefined || raw === null) return { groups, errors }
  if (!Array.isArray(raw)) {
    errors.push('groups 必须是数组，例如 [{ units: ["3","4","5"] }, { units: ["20","21","22"] }]')
    return { groups, errors }
  }
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || !Array.isArray((item as { units?: unknown }).units)) {
      errors.push(`groups[${idx}] 格式无效，应为 { units: ["3","4","5"] }`)
      return
    }
    const g = item as Record<string, unknown>
    const pick = (key: 'kind' | 'side' | 'label') =>
      typeof g[key] === 'string'
        ? (g[key] as string)
        : typeof defaults?.[key] === 'string'
          ? (defaults[key] as string)
          : undefined
    const kind = pick('kind')
    const side = pick('side')
    const label = pick('label')
    groups.push({
      units: (g.units as unknown[]).map((u) => String(u)),
      ...(kind !== undefined ? { kind: kind as TerminalBridgeKind } : {}),
      ...(side !== undefined ? { side: side as TerminalShortingSide } : {}),
      ...(label !== undefined ? { label } : {}),
    })
  })
  return { groups, errors }
}

function shortingSnapshot(
  doc: import('@elecanvs/ir').ElecanvsDocument,
  strip: string,
  written: boolean,
) {
  const view = inspectTerminalStrip(doc, strip)
  return {
    ok: true as const,
    strip: view?.tag ?? strip,
    bridgeCount: view?.bridgeCount ?? 0,
    shortingGroupCount: view?.shortingGroupCount ?? 0,
    shortingGroups: view?.shortingGroups ?? [],
    written,
  }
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
      description:
        '对端子排执行专项工程校核（单侧悬空、同孔压接>2根、CT 回路未用试验端子、混接不同网络、无效短接片）。',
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
        kind: {
          type: 'string',
          description: '端子类型：feed_through/test/ground/fuse/disconnect/double_level',
        },
        spec: { type: 'string', description: '型号规格，如 UK-6N-TEST' },
        location: { type: 'string', description: '安装位置，如 =K01+TERM' },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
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
        const writeRes = await writeDocIfRequested(absPath, res.document, args)
        if (writeRes && !writeRes.ok) {
          return json(buildWriteConflictPayload(writeRes))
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
      description:
        '参数化配置端子排（位数、多进多出、横竖排方向、起始号/前缀/步长、类型）；若拟删端子孔仍有连线则阻断并返回 blockedPorts。',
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
        shorting: {
          ...SHORTING_GROUPS_PARAM,
          description:
            '可选：同时设定短接组（整体替换旧短接），如 [{ units: ["3","4","5"] }, { units: ["20","21","22"] }]；传 [] 清空全部短接。',
        },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const patch: Partial<TerminalStripSpec> = {}
        if (args.unitCount !== undefined) patch.unitCount = Number(args.unitCount)
        if (args.inCount !== undefined) patch.inCount = Number(args.inCount) as 1 | 2 | 3 | 4
        if (args.outCount !== undefined) patch.outCount = Number(args.outCount) as 1 | 2 | 3 | 4
        if (args.orientation !== undefined)
          patch.orientation = String(args.orientation) as TerminalOrientation
        if (args.kind !== undefined) patch.kind = String(args.kind) as SimpleTerminalKind
        if (
          args.numberStart !== undefined ||
          args.numberPrefix !== undefined ||
          args.numberStep !== undefined
        ) {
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
        let nextDoc = res.document
        if (args.shorting !== undefined) {
          const parsed = coerceShortingGroups(args.shorting)
          const shortRes =
            parsed.errors.length > 0
              ? {
                  ok: false as const,
                  document: nextDoc,
                  message: parsed.errors.join('；'),
                  errors: parsed.errors.map((message) => ({ message })),
                }
              : setTerminalShortings(
                  nextDoc,
                  res.stripDevice?.id ?? String(args.strip),
                  parsed.groups,
                )
          if (!shortRes.ok) {
            return json({
              ok: false,
              blocked: false,
              blockedPorts: [],
              code: 'SHORTING_INVALID',
              message: shortRes.message,
              errors: shortRes.errors,
              written: false,
            })
          }
          nextDoc = shortRes.document
        }
        const writeRes = await writeDocIfRequested(absPath, nextDoc, args)
        if (writeRes && !writeRes.ok) {
          return json({
            blocked: false,
            blockedPorts: [],
            ...buildWriteConflictPayload(writeRes),
          })
        }
        return json({
          ok: true,
          spec: res.spec,
          strip: inspectTerminalStrip(nextDoc, res.stripDevice?.id ?? String(args.strip)),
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
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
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
        const writeRes = await writeDocIfRequested(absPath, next, args)
        if (writeRes && !writeRes.ok) {
          return json(buildWriteConflictPayload(writeRes))
        }
        const view = inspectTerminalStrip(next, String(args.strip))
        return json({ totalUnits: view?.totalUnits ?? 0, written: args.write === true })
      },
    },
    {
      name: 'terminal_bridge',
      description:
        '为端子排添加或移除单对短接桥（jumper / shorting_bar）。多端子成组短接（如 3-4-5、20-21-22）请用 terminal_shorting。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        action: { type: 'string', required: true, description: 'add 或 remove' },
        fromPortId: { type: 'string', required: true, description: '起始端子引脚 id，如 1L' },
        toPortId: { type: 'string', required: true, description: '目标端子引脚 id，如 2L' },
        kind: { type: 'string', description: 'jumper 或 shorting_bar' },
        label: { type: 'string', description: '短接说明' },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const next =
          String(args.action) === 'remove'
            ? removeTerminalBridge(
                doc,
                String(args.strip),
                String(args.fromPortId),
                String(args.toPortId),
              )
            : addTerminalBridge(
                doc,
                String(args.strip),
                String(args.fromPortId),
                String(args.toPortId),
                args.kind === 'shorting_bar' ? 'shorting_bar' : 'jumper',
                args.label ? String(args.label) : undefined,
              )
        const writeRes = await writeDocIfRequested(absPath, next, args)
        if (writeRes && !writeRes.ok) {
          return json(buildWriteConflictPayload(writeRes))
        }
        const view = inspectTerminalStrip(next, String(args.strip))
        return json({ bridgeCount: view?.bridgeCount ?? 0, written: args.write === true })
      },
    },
    {
      name: 'terminal_shorting',
      description:
        '参数化设定/取消端子排内部短接组：如 3、4、5 短接为一组（3-4-5），20、21、22 短接为一组。action=set 整体替换（groups 或 text 二选一，空数组/空文本清空）；add 追加；remove 按 groupIds 或 units 取消指定组；clear 清空全部。短接组持久化在设备的 bridges（共享 groupId），自动参与网络合并、ERC 与 SVG/CSV 渲染。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        action: {
          type: 'string',
          description:
            'set（默认，整体替换）/ add（追加）/ remove（取消指定组）/ clear（清空全部）',
          enum: ['set', 'add', 'remove', 'clear'],
        },
        groups: SHORTING_GROUPS_PARAM,
        text: {
          type: 'string',
          description:
            '简写文本，分号/换行分组，组内空格或逗号分隔，支持范围：如 "3 4 5; 20 21 22" 或 "3-5, 20-22"',
        },
        groupIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'remove 用：要取消的短接组 groupId 列表（来自 terminal_inspect 的 shortingGroups[].groupId）',
        },
        units: {
          type: 'array',
          items: { type: 'string' },
          description: 'remove 用：按端子号取消一组短接，如 ["3","4","5"]',
        },
        side: {
          type: 'string',
          enum: ['internal', 'external'],
          description: '可选：text/units 的默认侧，internal 柜内侧（默认）或 external 柜外侧',
        },
        kind: {
          type: 'string',
          enum: ['jumper', 'shorting_bar'],
          description: '可选：text 解析出的组使用的类型，默认 shorting_bar',
        },
        label: { type: 'string', description: '可选：text 解析出的组使用的备注' },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const strip = String(args.strip)
        const action = args.action === undefined ? 'set' : String(args.action)
        const invalid = (code: string, message: string, extra?: Record<string, unknown>) =>
          json({
            ok: false,
            action,
            code,
            message,
            written: false,
            ...extra,
          })

        if (!['set', 'add', 'remove', 'clear'].includes(action)) {
          return invalid(
            'SHORTING_INVALID',
            `未知 action: ${action}（应为 set / add / remove / clear）`,
            { suggestion: 'set 整体替换，add 追加，remove 取消指定组，clear 清空全部。' },
          )
        }

        if (action === 'clear') {
          const viewBefore = inspectTerminalStrip(doc, strip)
          if (!viewBefore) {
            return invalid('STRIP_NOT_FOUND', `未找到端子排: ${strip}`, {
              suggestion: '请先调用 terminal_list 查看可用端子排位号。',
            })
          }
          const next = clearTerminalShortings(doc, strip)
          const writeRes = await writeDocIfRequested(absPath, next, args)
          if (writeRes && !writeRes.ok) return json(buildWriteConflictPayload(writeRes))
          return json(shortingSnapshot(next, strip, args.write === true))
        }

        if (action === 'remove') {
          const targets: Array<{
            groupId?: string
            units?: string[]
            side?: TerminalShortingSide
          }> = []
          if (Array.isArray(args.groupIds)) {
            for (const id of args.groupIds) targets.push({ groupId: String(id) })
          }
          if (Array.isArray(args.units) && args.units.length > 0) {
            targets.push({
              units: args.units.map((u) => String(u)),
              ...(typeof args.side === 'string' ? { side: args.side as TerminalShortingSide } : {}),
            })
          }
          if (typeof args.text === 'string' && args.text.trim()) {
            const parsed = parseTerminalShortingText(args.text)
            if (parsed.errors.length > 0) {
              return invalid('SHORTING_INVALID', parsed.errors.join('；'), {
                errors: parsed.errors,
              })
            }
            for (const g of parsed.groups) {
              targets.push({
                units: (g.units ?? []).map((u) => String(u)),
                ...(typeof args.side === 'string'
                  ? { side: args.side as TerminalShortingSide }
                  : {}),
              })
            }
          }
          if (targets.length === 0) {
            return invalid(
              'SHORTING_INVALID',
              'remove 需要提供 groupIds、units 或 text 之一以指定要取消的短接组',
              {
                suggestion:
                  '例如 { action: "remove", units: ["3","4","5"] } 或 { action: "remove", groupIds: ["sg:internal:3-4-5"] }。',
              },
            )
          }
          let nextDoc = doc
          let removed = 0
          for (const target of targets) {
            const r = removeTerminalShorting(nextDoc, strip, target)
            if (!r.ok) {
              return invalid(r.code ?? 'SHORTING_NOT_FOUND', r.message, {
                ...(r.suggestion ? { suggestion: r.suggestion } : {}),
              })
            }
            nextDoc = r.document
            removed += r.removedBridgeCount
          }
          const writeRes = await writeDocIfRequested(absPath, nextDoc, args)
          if (writeRes && !writeRes.ok) return json(buildWriteConflictPayload(writeRes))
          return json({
            ...shortingSnapshot(nextDoc, strip, args.write === true),
            removedBridgeCount: removed,
          })
        }

        // set / add
        const hasGroups = args.groups !== undefined
        const hasText = typeof args.text === 'string'
        if (!hasGroups && !hasText) {
          return invalid(
            'SHORTING_INVALID',
            `${action} 需要提供 groups 或 text（清空全部可用 action:"clear" 或传空数组/空文本）`,
            {
              suggestion:
                '例如 { action: "set", groups: [{ units: ["3","4","5"] }, { units: ["20","21","22"] }] }。',
            },
          )
        }
        const defaults = { kind: args.kind, side: args.side, label: args.label }
        const fromGroups = coerceShortingGroups(args.groups, defaults)
        const parseErrors = [...fromGroups.errors]
        let newGroups = [...fromGroups.groups]
        if (hasText) {
          const parsed = parseTerminalShortingText(String(args.text))
          parseErrors.push(...parsed.errors)
          newGroups = [
            ...newGroups,
            ...parsed.groups.map((g) => ({
              units: g.units ?? [],
              ...(typeof args.kind === 'string' ? { kind: args.kind as TerminalBridgeKind } : {}),
              ...(typeof args.side === 'string' ? { side: args.side as TerminalShortingSide } : {}),
              ...(typeof args.label === 'string' && args.label.trim() ? { label: args.label } : {}),
            })),
          ]
        }
        if (parseErrors.length > 0) {
          return invalid('SHORTING_INVALID', parseErrors.join('；'), { errors: parseErrors })
        }
        let effectiveGroups: TerminalShortingGroupInput[] = newGroups
        if (action === 'add') {
          const existing = getTerminalShortingGroups(doc, strip)
          if (existing.length === 0 && !inspectTerminalStrip(doc, strip)) {
            return invalid('STRIP_NOT_FOUND', `未找到端子排: ${strip}`, {
              suggestion: '请先调用 terminal_list 查看可用端子排位号。',
            })
          }
          effectiveGroups = [
            ...existing.map((g) => ({
              units: g.units,
              kind: g.kind,
              side: g.side,
              ...(g.label !== undefined ? { label: g.label } : {}),
            })),
            ...newGroups,
          ]
        }
        const res = setTerminalShortings(doc, strip, effectiveGroups)
        if (!res.ok) {
          const stripMissing = res.errors.some((e) => e.groupIndex === -1)
          return invalid(stripMissing ? 'STRIP_NOT_FOUND' : 'SHORTING_INVALID', res.message, {
            errors: res.errors,
            suggestion: res.errors.find((e) => e.suggestion)?.suggestion,
          })
        }
        const writeRes = await writeDocIfRequested(absPath, res.document, args)
        if (writeRes && !writeRes.ok) return json(buildWriteConflictPayload(writeRes))
        return json({
          ...shortingSnapshot(res.document, strip, args.write === true),
          removedBridgeCount: res.removedBridgeCount,
          addedBridgeCount: res.addedBridgeCount,
          message: res.message,
        })
      },
    },
    {
      name: 'terminal_auto_renumber',
      description: '对指定端子排按顺序自动重新编端子号（1, 2, 3...）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { absPath, doc } = await loadDoc(rootDir, String(args.path))
        const next = autoRenumberTerminals(doc, String(args.strip))
        const writeRes = await writeDocIfRequested(absPath, next, args)
        if (writeRes && !writeRes.ok) {
          return json(buildWriteConflictPayload(writeRes))
        }
        return json({
          strip: inspectTerminalStrip(next, String(args.strip)),
          written: args.write === true,
        })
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
          const absOut = assertSafePath(rootDir, String(args.outPath))
          await writeTextAtomic(absOut, content)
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

export function apply(
  ctx: { tools: { register(tool: DshToolDescriptor): unknown } },
  config: TerminalPluginConfig,
): void {
  for (const tool of createTerminalTools(config)) {
    ctx.tools.register(tool)
  }
}

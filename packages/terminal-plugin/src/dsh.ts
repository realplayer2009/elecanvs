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
  DshToolError,
  compileParameterSchema,
  createRootDirConfig,
  createWriteApprovalListener,
  loadDoc,
  normalizeToolError,
  resolveSessionRoot,
  ToolRootScope,
  WriteGateway,
} from '@elecanvs/dsh-utils'
import type {
  DshToolExecutionContextLike,
  DshWorkingDirectoryLike,
  PreToolDecisionLike,
  PreToolExecutionLike,
  WriteGatewayFailure,
  WriteGatewayResult,
} from '@elecanvs/dsh-utils'
import type { TerminalKind } from '@elecanvs/ir'
import { runErc } from '@elecanvs/ir'
import {
  TERMINAL_STRIP_MAX_FONT_SIZE,
  TERMINAL_STRIP_MAX_UNIT_PITCH,
  TERMINAL_STRIP_MIN_FONT_SIZE,
  TERMINAL_STRIP_MIN_UNIT_PITCH,
  TERMINAL_SHORTING_DELETION_SCOPE,
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  checkTerminalStrips,
  clearTerminalShortings,
  configureTerminalStrip,
  createTerminalStrip,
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
import { buildTerminalSchedule } from './exportSchedule.js'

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
  execute(args: Record<string, unknown>, exec?: DshToolExecutionContextLike): Promise<unknown>
}

type DshToolSpec = Omit<DshToolDescriptor, 'parameters'> & {
  parameters: Record<string, Record<string, unknown>>
}

export const name = 'dsh-elecanvs-terminal'
// DSH 0.3.0-rc.5 resolves workspaces from exec.agent.session.header.cwd; there
// is no `workingDirectory` service to inject.
export const inject = ['tools']

const OPEN_OBJECT_SCHEMA = { type: 'object', additionalProperties: true } as const
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const renderJson = (_args: Record<string, unknown>, v: unknown) => [
  { type: 'text' as const, text: JSON.stringify(v, null, 2) },
]

const TERMINAL_KINDS = [
  'feed_through',
  'test',
  'ground',
  'fuse',
  'disconnect',
  'double_level',
] as const
const SIMPLE_TERMINAL_KINDS = ['feed_through', 'test', 'ground'] as const
const TERMINAL_ORIENTATIONS = ['vertical', 'horizontal'] as const
const BRIDGE_ACTIONS = ['add', 'remove'] as const
const BRIDGE_KINDS = ['jumper', 'shorting_bar'] as const
const EXPORT_FORMATS = ['svg', 'html', 'markdown', 'csv'] as const

function argumentError(path: string, message: string, suggestion?: string): never {
  throw new DshToolError({
    code: 'INVALID_ARGUMENT',
    message,
    ...(path ? { path } : {}),
    ...(suggestion ? { suggestion } : {}),
  })
}

function integerArgument(
  value: unknown,
  name: string,
  min: number,
  max: number | undefined,
  path: string,
): number | undefined {
  if (value === undefined) return undefined
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    (max !== undefined && value > max)
  ) {
    argumentError(
      path,
      `参数 ${name} 必须是 ${min}${max !== undefined ? `-${max}` : ' 及以上'} 的整数，实际为 ${String(value)}`,
    )
  }
  return value
}

function numberArgument(
  value: unknown,
  name: string,
  min: number,
  max: number | undefined,
  path: string,
): number | undefined {
  if (value === undefined) return undefined
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    (max !== undefined && value > max)
  ) {
    argumentError(
      path,
      `参数 ${name} 必须是 ${min}${max !== undefined ? `-${max}` : ' 及以上'} 的有限数值，实际为 ${String(value)}`,
    )
  }
  return value
}

function requiredIntegerArgument(
  value: unknown,
  name: string,
  min: number,
  max: number | undefined,
  path: string,
): number {
  if (value === undefined) argumentError(path, `缺少必填整数参数 ${name}`)
  return integerArgument(value, name, min, max, path) as number
}

function enumArgument<T extends string>(
  value: unknown,
  name: string,
  allowed: readonly T[],
  path: string,
): T | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    argumentError(path, `参数 ${name} 必须是 ${allowed.join(' / ')} 之一，实际为 ${String(value)}`)
  }
  return value as T
}

function requiredEnumArgument<T extends string>(
  value: unknown,
  name: string,
  allowed: readonly T[],
  path: string,
): T {
  if (value === undefined) argumentError(path, `缺少必填参数 ${name}`)
  return enumArgument(value, name, allowed, path) as T
}

const writeMetaByArgs = new WeakMap<
  Record<string, unknown>,
  { baseHash: string; writeRes?: WriteGatewayResult }
>()

function ercErrorCount(doc: Parameters<typeof runErc>[0]): number {
  return runErc(doc).filter((issue) => issue.severity === 'error').length
}

const ALLOW_ERC_ERRORS_PARAM = {
  type: 'boolean',
  description: '显式允许 ERC error 落盘（默认 false；高风险，需要单独审批）。警告不会阻止写入。',
}

async function writeDocIfRequested(
  gateway: Pick<WriteGateway, 'writeDocument'>,
  absPath: string,
  tool: string,
  baseHash: string,
  doc: unknown,
  args: Record<string, unknown>,
): Promise<WriteGatewayResult | null> {
  if (args.write !== true) {
    writeMetaByArgs.set(args, { baseHash })
    return null
  }
  const writeRes = await gateway.writeDocument({
    tool,
    path: String(args.path),
    document: doc,
    mode: 'mutation',
    ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
    ...(args.expectedRevision !== undefined
      ? { expectedRevision: String(args.expectedRevision) }
      : {}),
    ercErrors: ercErrorCount(doc as Parameters<typeof runErc>[0]),
    allowErcErrors: args.allowErcErrors === true,
  })
  writeMetaByArgs.set(args, { baseHash, writeRes })
  return writeRes
}

function buildWriteConflictPayload(writeRes: WriteGatewayFailure) {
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

function writeFailureSuggestion(code: string): string {
  if (code === 'EXPECTED_HASH_REQUIRED') {
    return '写回必须提供 expectedHash：请先以 write=false 预览，从返回的 hash 取基线后重试'
  }
  if (code === 'ERC_BLOCKED') {
    return 'ERC 存在错误，默认禁止落盘：请先修复；如确认要带错误落盘，显式传 allowErcErrors: true 并等待单独审批'
  }
  if (code === 'WRITE_LOCKED') return '目标文件正被其他写入者占用：请稍后重试'
  if (code === 'PERMISSION_DENIED') {
    return '没有写入权限：请检查目录或文件权限，或改用工作区内可写路径'
  }
  if (code === 'DISK_FULL') return '磁盘空间不足：请清理磁盘空间后重试'
  if (code === 'FILE_TOO_LARGE') return '目标文件过大：请拆分文档或移除不必要的内嵌资源后重试'
  if (code === 'OUTPUT_TOO_LARGE') return '生成结果超过大小上限：请拆分文档或导出内容后重试'
  if (code === 'TARGET_ABSENT') return '目标文件不存在：请确认路径后重试'
  if (code === 'TARGET_EXISTS' || code === 'OVERWRITE_REQUIRED') {
    return '目标文件已存在：请显式传 overwrite: true 与 expectedHash 后重试'
  }
  if (code === 'SAME_TARGET') return '输出路径不能与输入文件相同：请换一个 outPath'
  if (code === 'INVALID_EXTENSION') return '输出文件扩展名与 format 不匹配'
  if (code === 'HASH_CONFLICT' || code === 'REVISION_CONFLICT') {
    return '文件已被其他操作修改：请重新读取并基于最新内容生成操作，或使用返回的 currentHash 重试'
  }
  return '写入失败，文档未被修改：请检查磁盘空间、目录写权限与路径后重试'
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

export interface CreateTerminalToolsOptions {
  /** Passed by apply() so each execution uses its session workspace. */
  workingDirectory?: DshWorkingDirectoryLike
  requireSession?: boolean
}

export function createTerminalTools(
  config: TerminalPluginConfig,
  options: CreateTerminalToolsOptions = {},
): DshToolDescriptor[] {
  const rootScope = new ToolRootScope(config.rootDir)
  const gateways = new Map<string, WriteGateway>()
  const gatewayFor = (rootDir: string): WriteGateway => {
    let gateway = gateways.get(rootDir)
    if (gateway === undefined) {
      gateway = new WriteGateway({ rootDir })
      gateways.set(rootDir, gateway)
    }
    return gateway
  }
  const gateway = {
    writeDocument: (request: Parameters<WriteGateway['writeDocument']>[0]) =>
      gatewayFor(rootScope.current()).writeDocument(request),
    writeText: (request: Parameters<WriteGateway['writeText']>[0]) =>
      gatewayFor(rootScope.current()).writeText(request),
  }
  const rootDirFor = (exec?: DshToolExecutionContextLike): string =>
    resolveSessionRoot({
      context: { workingDirectory: options.workingDirectory },
      session: exec?.agent?.session,
      fallbackRootDir: config.rootDir,
      requireSession: options.requireSession,
    })

  const tools: DshToolSpec[] = [
    {
      name: 'terminal_list',
      description: '列出电气图中所有端子排（含总位数、已用数、备用数与短接片数）。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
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
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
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
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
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
        unitCount: {
          type: 'integer',
          required: true,
          minimum: 1,
          maximum: 64,
          description: '端子位数（1-64）',
        },
        kind: {
          type: 'string',
          enum: [...TERMINAL_KINDS],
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
        allowErcErrors: ALLOW_ERC_ERRORS_PARAM,
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const path = String(args.path)
        const unitCount = requiredIntegerArgument(args.unitCount, 'unitCount', 1, 64, path)
        const kind = enumArgument(args.kind, 'kind', TERMINAL_KINDS, path) ?? 'feed_through'
        const { absPath, doc, hash: baseHash } = await loadDoc(rootScope.current(), path)
        const res = createTerminalStrip(doc, {
          tag: String(args.tag),
          unitCount,
          kind: kind as TerminalKind,
          spec: args.spec ? String(args.spec) : undefined,
          location: args.location ? String(args.location) : undefined,
        })
        const writeRes = await writeDocIfRequested(
          gateway,
          absPath,
          'terminal_create',
          baseHash,
          res.document,
          args,
        )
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
        '参数化配置端子排（位数、相邻节距、多进多出、横竖排方向、起始号/前缀/步长、类型）；若拟删端子孔仍有连线则阻断并返回 blockedPorts。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        unitCount: { type: 'integer', minimum: 1, maximum: 128, description: '端子位数（1-128）' },
        unitPitch: {
          type: 'integer',
          minimum: TERMINAL_STRIP_MIN_UNIT_PITCH,
          maximum: TERMINAL_STRIP_MAX_UNIT_PITCH,
          description: `相邻端子中心节距（${TERMINAL_STRIP_MIN_UNIT_PITCH}-${TERMINAL_STRIP_MAX_UNIT_PITCH}）`,
        },
        fontSize: {
          type: 'number',
          minimum: TERMINAL_STRIP_MIN_FONT_SIZE,
          maximum: TERMINAL_STRIP_MAX_FONT_SIZE,
          description: `端子号牌字号 px（${TERMINAL_STRIP_MIN_FONT_SIZE}-${TERMINAL_STRIP_MAX_FONT_SIZE}）；省略时随 unitPitch 自动缩放`,
        },
        inCount: {
          type: 'integer',
          minimum: 1,
          maximum: 4,
          description: '每单元柜内侧/进线孔数（1-4）',
        },
        outCount: {
          type: 'integer',
          minimum: 1,
          maximum: 4,
          description: '每单元柜外侧/出线孔数（1-4）',
        },
        orientation: {
          type: 'string',
          enum: [...TERMINAL_ORIENTATIONS],
          description: '排布方向：vertical 或 horizontal',
        },
        numberStart: { type: 'integer', minimum: 0, description: '起始编号（非负整数）' },
        numberPrefix: { type: 'string', description: '编号前缀（如 XT）' },
        numberStep: { type: 'integer', minimum: 1, description: '编号步长（正整数）' },
        kind: {
          type: 'string',
          enum: [...SIMPLE_TERMINAL_KINDS],
          description: '端子类型：feed_through / test / ground',
        },
        shorting: {
          ...SHORTING_GROUPS_PARAM,
          description:
            '可选：同时设定短接组（仅替换插件管理的内部短接片），如 [{ units: ["3","4","5"] }, { units: ["20","21","22"] }]；传 [] 清空插件管理的内部短接片，其他桥保留。',
        },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
        allowErcErrors: ALLOW_ERC_ERRORS_PARAM,
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const path = String(args.path)
        const unitCount = integerArgument(args.unitCount, 'unitCount', 1, 128, path)
        const unitPitch = integerArgument(
          args.unitPitch,
          'unitPitch',
          TERMINAL_STRIP_MIN_UNIT_PITCH,
          TERMINAL_STRIP_MAX_UNIT_PITCH,
          path,
        )
        const fontSize = numberArgument(
          args.fontSize,
          'fontSize',
          TERMINAL_STRIP_MIN_FONT_SIZE,
          TERMINAL_STRIP_MAX_FONT_SIZE,
          path,
        )
        const inCount = integerArgument(args.inCount, 'inCount', 1, 4, path)
        const outCount = integerArgument(args.outCount, 'outCount', 1, 4, path)
        const orientation = enumArgument(
          args.orientation,
          'orientation',
          TERMINAL_ORIENTATIONS,
          path,
        )
        const numberStart = integerArgument(args.numberStart, 'numberStart', 0, undefined, path)
        const numberStep = integerArgument(args.numberStep, 'numberStep', 1, undefined, path)
        const kind = enumArgument(args.kind, 'kind', SIMPLE_TERMINAL_KINDS, path)
        const { absPath, doc, hash: baseHash } = await loadDoc(rootScope.current(), path)
        const patch: Partial<TerminalStripSpec> = {}
        if (unitCount !== undefined) patch.unitCount = unitCount
        if (unitPitch !== undefined) patch.unitPitch = unitPitch
        if (fontSize !== undefined) patch.fontSize = fontSize
        if (inCount !== undefined) patch.inCount = inCount as 1 | 2 | 3 | 4
        if (outCount !== undefined) patch.outCount = outCount as 1 | 2 | 3 | 4
        if (orientation !== undefined) patch.orientation = orientation as TerminalOrientation
        if (kind !== undefined) patch.kind = kind as SimpleTerminalKind
        if (
          numberStart !== undefined ||
          args.numberPrefix !== undefined ||
          numberStep !== undefined
        ) {
          patch.numbering = {
            ...(numberStart !== undefined ? { start: numberStart } : {}),
            ...(args.numberPrefix !== undefined ? { prefix: String(args.numberPrefix) } : {}),
            ...(numberStep !== undefined ? { step: numberStep } : {}),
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
        const writeRes = await writeDocIfRequested(
          gateway,
          absPath,
          'terminal_configure',
          baseHash,
          nextDoc,
          args,
        )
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
        count: {
          type: 'integer',
          required: true,
          minimum: 1,
          maximum: 32,
          description: '追加端子位数（1-32）',
        },
        kind: { type: 'string', enum: [...TERMINAL_KINDS], description: '端子类型' },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
        allowErcErrors: ALLOW_ERC_ERRORS_PARAM,
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const path = String(args.path)
        const count = requiredIntegerArgument(args.count, 'count', 1, 32, path)
        const kind = enumArgument(args.kind, 'kind', TERMINAL_KINDS, path)
        const { absPath, doc, hash: baseHash } = await loadDoc(rootScope.current(), path)
        const next = appendTerminals(
          doc,
          String(args.strip),
          count,
          kind as TerminalKind | undefined,
        )
        const writeRes = await writeDocIfRequested(
          gateway,
          absPath,
          'terminal_append',
          baseHash,
          next,
          args,
        )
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
        action: {
          type: 'string',
          required: true,
          enum: [...BRIDGE_ACTIONS],
          description: 'add 或 remove',
        },
        fromPortId: { type: 'string', required: true, description: '起始端子引脚 id，如 1L' },
        toPortId: { type: 'string', required: true, description: '目标端子引脚 id，如 2L' },
        kind: { type: 'string', enum: [...BRIDGE_KINDS], description: 'jumper 或 shorting_bar' },
        label: { type: 'string', description: '短接说明' },
        write: { type: 'boolean', description: '是否写回原文件' },
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
        allowErcErrors: ALLOW_ERC_ERRORS_PARAM,
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const path = String(args.path)
        const action = requiredEnumArgument(args.action, 'action', BRIDGE_ACTIONS, path)
        const kind = enumArgument(args.kind, 'kind', BRIDGE_KINDS, path)
        const { absPath, doc, hash: baseHash } = await loadDoc(rootScope.current(), path)
        const next =
          action === 'remove'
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
                kind ?? 'jumper',
                args.label ? String(args.label) : undefined,
              )
        const writeRes = await writeDocIfRequested(
          gateway,
          absPath,
          'terminal_bridge',
          baseHash,
          next,
          args,
        )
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
        '参数化设定/取消端子排短接组：如 3、4、5 短接为一组（3-4-5），20、21、22 短接为一组。action=set 仅替换插件管理的内部 shorting_bar（groups 或 text 二选一，空数组/空文本清空该范围）；add 增量追加且不删除既有桥；remove 按 groupIds 或 units 取消指定组；clear 仅清空插件管理的内部 shorting_bar。legacy/未管理、external、jumper 与其他自定义组桥始终保留。短接组持久化在设备的 bridges（共享 groupId），自动参与网络合并、ERC 与 SVG/CSV 渲染。',
      parameters: {
        path: { type: 'string', required: true, description: '相对工作区的 .elecanvs.json 路径' },
        strip: { type: 'string', required: true, description: '端子排位号 tag 或设备 id' },
        action: {
          type: 'string',
          description:
            'set（默认，仅替换插件管理的内部短接片）/ add（增量追加）/ remove（取消指定组）/ clear（仅清空插件管理的内部短接片）',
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
        allowErcErrors: ALLOW_ERC_ERRORS_PARAM,
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const {
          absPath,
          doc,
          hash: baseHash,
        } = await loadDoc(rootScope.current(), String(args.path))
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
            {
              suggestion:
                'set 仅替换管理的内部短接片，add 增量追加，remove 取消指定组，clear 仅清空管理的内部短接片。',
            },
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
          const writeRes = await writeDocIfRequested(
            gateway,
            absPath,
            'terminal_shorting',
            baseHash,
            next,
            args,
          )
          if (writeRes && !writeRes.ok) return json(buildWriteConflictPayload(writeRes))
          const snapshot = shortingSnapshot(next, strip, args.write === true)
          const preservedBridgeCount = snapshot.bridgeCount
          return json({
            ...snapshot,
            removedBridgeCount: viewBefore.bridgeCount - preservedBridgeCount,
            preservedBridgeCount,
            deletionScope: TERMINAL_SHORTING_DELETION_SCOPE,
            message: `已清空端子排 ${viewBefore.tag} 的插件管理内部短接片（保留 ${preservedBridgeCount} 个其他桥）`,
          })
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
          const writeRes = await writeDocIfRequested(
            gateway,
            absPath,
            'terminal_shorting',
            baseHash,
            nextDoc,
            args,
          )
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
        if (action === 'add') {
          if (!inspectTerminalStrip(doc, strip)) {
            return invalid('STRIP_NOT_FOUND', `未找到端子排: ${strip}`, {
              suggestion: '请先调用 terminal_list 查看可用端子排位号。',
            })
          }
        }
        const res = setTerminalShortings(doc, strip, newGroups, {
          mode: action === 'add' ? 'merge' : 'replace',
        })
        if (!res.ok) {
          const stripMissing = res.errors.some((e) => e.groupIndex === -1)
          return invalid(stripMissing ? 'STRIP_NOT_FOUND' : 'SHORTING_INVALID', res.message, {
            errors: res.errors,
            suggestion: res.errors.find((e) => e.suggestion)?.suggestion,
          })
        }
        const writeRes = await writeDocIfRequested(
          gateway,
          absPath,
          'terminal_shorting',
          baseHash,
          res.document,
          args,
        )
        if (writeRes && !writeRes.ok) return json(buildWriteConflictPayload(writeRes))
        return json({
          ...shortingSnapshot(res.document, strip, args.write === true),
          removedBridgeCount: res.removedBridgeCount,
          addedBridgeCount: res.addedBridgeCount,
          preservedBridgeCount: res.preservedBridgeCount,
          deletionScope: res.deletionScope,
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
        allowErcErrors: ALLOW_ERC_ERRORS_PARAM,
      },
      output: { schema: OPEN_OBJECT_SCHEMA, render: renderJson },
      async execute(args) {
        const {
          absPath,
          doc,
          hash: baseHash,
        } = await loadDoc(rootScope.current(), String(args.path))
        const next = autoRenumberTerminals(doc, String(args.strip))
        const writeRes = await writeDocIfRequested(
          gateway,
          absPath,
          'terminal_auto_renumber',
          baseHash,
          next,
          args,
        )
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
        format: {
          type: 'string',
          required: true,
          enum: [...EXPORT_FORMATS],
          description: 'svg | html | markdown | csv',
        },
        outPath: { type: 'string', description: '可选：写入相对工作区的输出文件' },
        overwrite: {
          type: 'boolean',
          description: 'outPath 已存在时是否允许覆盖（默认 false；需同时提供 expectedHash）',
        },
        expectedHash: {
          type: 'string',
          description: '覆盖已有 outPath 时必填：目标文件当前 SHA-256 哈希',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          properties: {
            format: { type: 'string' },
            content: { type: 'string' },
            written: { type: 'boolean' },
            overwritten: { type: 'boolean' },
            path: { type: 'string' },
            hash: { type: 'string' },
            backupPath: { type: 'string' },
            auditId: { type: 'string' },
          },
          required: ['format', 'content', 'written'],
        },
        render: (_args, v) => [{ type: 'text', text: String((v as { content: string }).content) }],
      },
      async execute(args) {
        const path = String(args.path)
        const rawFormat = args.format
        if (
          typeof rawFormat !== 'string' ||
          !EXPORT_FORMATS.includes(rawFormat.toLowerCase() as (typeof EXPORT_FORMATS)[number])
        ) {
          argumentError(
            path,
            `未知导出格式: ${String(rawFormat)}（应为 svg / html / csv / markdown）`,
            '请将 format 设为 svg、html、csv 或 markdown 之一',
          )
        }
        const format = rawFormat.toLowerCase()
        const { absPath: absIn, doc } = await loadDoc(rootScope.current(), path, {
          allowIntegrityIssues: true,
        })
        const view = inspectTerminalStrip(doc, String(args.strip))
        if (!view) throw new Error(`未找到端子排 ${String(args.strip)}`)
        const scheduleStrip =
          format === 'csv'
            ? buildTerminalSchedule(doc).strips.find((strip) => strip.deviceId === view.deviceId)!
            : view
        const content =
          format === 'svg'
            ? renderTerminalStripSvg(view)
            : format === 'html'
              ? renderTerminalStripHtml(view)
              : format === 'csv'
                ? renderTerminalStripCsv(scheduleStrip)
                : renderTerminalStripMarkdown(view)
        let writeInfo: Record<string, unknown> = {}
        if (args.outPath) {
          const allowedExtensions =
            format === 'svg'
              ? ['.svg']
              : format === 'html'
                ? ['.html', '.htm']
                : format === 'csv'
                  ? ['.csv']
                  : ['.md']
          const writeRes = await gateway.writeText({
            tool: 'terminal_export',
            path: String(args.outPath),
            content,
            mode: 'create',
            overwrite: args.overwrite === true,
            ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
            allowedExtensions,
            forbidSameAs: [absIn],
          })
          if (!writeRes.ok) {
            throw new DshToolError({
              code: writeRes.code,
              message: writeRes.message,
              path: String(args.outPath),
              suggestion: writeFailureSuggestion(writeRes.code),
              ...(writeRes.currentHash !== undefined
                ? { actual: `currentHash=${writeRes.currentHash}` }
                : {}),
            })
          }
          writeInfo = {
            overwritten: writeRes.overwritten,
            path: writeRes.path,
            hash: writeRes.hash,
            ...(writeRes.backupPath !== undefined ? { backupPath: writeRes.backupPath } : {}),
            ...(writeRes.auditId !== undefined ? { auditId: writeRes.auditId } : {}),
          }
        }
        return { format, content, written: Boolean(args.outPath), ...writeInfo }
      },
    },
  ]

  return tools.map((tool) => {
    const run = tool.execute
    return {
      ...tool,
      parameters: compileParameterSchema(tool.parameters),
      async execute(
        args: Record<string, unknown>,
        exec?: DshToolExecutionContextLike,
      ): Promise<unknown> {
        try {
          const rootDir = rootDirFor(exec)
          return await rootScope.run(rootDir, async () => {
            const result = await run(args, exec)
            const meta = writeMetaByArgs.get(args)
            if (!meta || !result || typeof result !== 'object' || Array.isArray(result)) {
              return result
            }
            const payload = result as Record<string, unknown>
            if (payload.ok === false || payload.code !== undefined) return result
            if (meta.writeRes) {
              if (!meta.writeRes.ok) return result
              return {
                ...payload,
                written: true,
                overwritten: meta.writeRes.overwritten,
                hash: meta.writeRes.hash,
                ...(meta.writeRes.backupPath !== undefined
                  ? { backupPath: meta.writeRes.backupPath }
                  : {}),
                ...(meta.writeRes.auditId !== undefined ? { auditId: meta.writeRes.auditId } : {}),
              }
            }
            return { ...payload, hash: meta.baseHash }
          })
        } catch (err) {
          throw normalizeToolError(err, {
            ...(typeof args.path === 'string' ? { path: args.path } : {}),
            suggestion: `工具 ${tool.name} 执行失败：请检查参数与工作区状态后重试`,
          })
        }
      },
    }
  })
}

export function apply(
  ctx: {
    tools: { register(tool: DshToolDescriptor): unknown }
    on?(
      event: string,
      listener: (
        exec: PreToolExecutionLike,
        next: () => Promise<PreToolDecisionLike>,
      ) => Promise<PreToolDecisionLike>,
    ): unknown
  },
  config: TerminalPluginConfig,
): void {
  if (typeof ctx.on === 'function') {
    ctx.on('tools/pre-execute', createWriteApprovalListener())
  }
  for (const tool of createTerminalTools(config, {
    requireSession: true,
  })) {
    ctx.tools.register(tool)
  }
}

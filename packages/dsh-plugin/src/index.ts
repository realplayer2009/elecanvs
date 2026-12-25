/**
 * DeepSeek Harness (dsh) Cordis plugin for elecanvs.
 *
 * Exposes 14 model-facing tools over `.elecanvs.json`, WireViz YAML,
 * QElectroTech `.qet` XML, and KiCad `.kicad_sch`/`.net` files, strictly compatible with real `dsh`
 * (`@deepseek-ai/cordis` + `@deepseek-ai/dsh-tools` `ToolRuntime`):
 *   - Every tool includes `parameters`, `output.schema`, `output.render`, and `execute`.
 *   - `Config` implements Standard Schema v1 so Cordis validates `rootDir` on load.
 *   - All return values are normalized to lossless JSON so `dsh-tools` accepts them cleanly.
 */

import { readFile, stat } from 'node:fs/promises'
import {
  DEFAULT_MAX_READ_BYTES,
  DshToolError,
  assertSafePath,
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
  DshWorkingDirectoryContextLike,
  DshWorkingDirectoryLike,
  PreToolDecisionLike,
  PreToolExecutionLike,
} from '@elecanvs/dsh-utils'
import {
  applyPatchAtomic,
  detectSheetCycles,
  explainDevice,
  exportBomCsv,
  exportKicadNetlist,
  exportWireListCsv,
  exportWireVizYaml,
  filterDocumentBySheet,
  flattenSheetTree,
  getDocumentSheets,
  runErc,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
} from '@elecanvs/ir'
import type { PatchOperation } from '@elecanvs/ir'
import {
  exportDxf,
  importKicadSchematic,
  importQetXml,
  importWireVizYaml,
} from '@elecanvs/importers'
import { buildTerminalSchedule, renderTerminalScheduleCsv } from '@elecanvs/terminal-plugin'
import { ELECANVS_SYSTEM_PROMPT } from './prompts.js'
import { createWorkflowGuardListener } from './workflowGuard.js'
import { detectDshVersion, formatDshVersionWarning } from './dshVersion.js'

export interface ElecanvsPluginConfig {
  /** Workspace root every file argument is confined to. */
  rootDir: string
}

/** Standard Schema v1 validator accepted by Cordis plugin loader without coupling to workspace deps. */
export const Config = createRootDirConfig('elecanvs')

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
  execute(args: Record<string, unknown>, exec?: DshToolExecutionContextLike): Promise<unknown>
}

export interface DshToolRegistryLike {
  register(tool: DshToolDescriptor): unknown
}

export interface DshContextLike extends DshWorkingDirectoryContextLike {
  tools: DshToolRegistryLike
  /** Cordis 的 LoggerService：apply() 用它输出非阻断的版本兼容性 warning。 */
  logger?: { warn?: (message: string) => void }
  systemPrompt?: {
    section(section: {
      name: string
      order: number
      text: string | ((context: unknown) => string)
      interpolate?: boolean
    }): unknown
    getSectionOrder(name: string): number
  }
  on?(
    event: string,
    listener: (
      exec: PreToolExecutionLike,
      next: () => Promise<PreToolDecisionLike>,
    ) => Promise<PreToolDecisionLike>,
  ): unknown
}

type DshToolSpec = Omit<DshToolDescriptor, 'parameters'> & {
  parameters: Record<string, Record<string, unknown>>
}

export const name = 'dsh-elecanvs'
// DSH 0.3.0-rc.5 provides no `workingDirectory` service: its native tools read
// the per-session workspace from `exec.agent.session.header.cwd`. Requiring a
// non-existent service keeps this plugin pending forever at boot.
export const inject = ['tools', 'systemPrompt']

function toJsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function renderJsonText(
  _args: Record<string, unknown>,
  value: unknown,
): DshToolOutputRenderBlock[] {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function pathArgOf(args: Record<string, unknown>): string | undefined {
  for (const key of ['path', 'yamlPath', 'qetPath', 'kicadPath']) {
    const value = args[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  return undefined
}

function errnoOf(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined
}

/** Read a UTF-8 text file for the import tools, mapping fs errors to structured tool errors. */
async function readTextOrThrow(absPath: string, displayPath: string): Promise<string> {
  try {
    const info = await stat(absPath)
    if (info.isFile() && info.size > DEFAULT_MAX_READ_BYTES) {
      throw new DshToolError({
        code: 'FILE_TOO_LARGE',
        message: `导入源文件超过 ${DEFAULT_MAX_READ_BYTES} 字节上限: ${displayPath}`,
        path: displayPath,
        expected: `不超过 ${DEFAULT_MAX_READ_BYTES} 字节的导入源文件`,
        actual: `${info.size} bytes`,
        suggestion: '请拆分或精简导入源文件后重试',
      })
    }
    return await readFile(absPath, 'utf8')
  } catch (err) {
    if (err instanceof DshToolError) throw err
    const code = errnoOf(err)
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new DshToolError({
        code: 'FILE_NOT_FOUND',
        message: `文件不存在: ${displayPath}`,
        path: displayPath,
        expected: '工作区内存在的导入源文件',
        actual: code,
        suggestion: '请确认文件路径（相对 rootDir）与文件名拼写后重试',
        cause: err,
      })
    }
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
      throw new DshToolError({
        code: 'PERMISSION_DENIED',
        message: `没有读取权限: ${displayPath}`,
        path: displayPath,
        expected: '工作区内可读的 UTF-8 文件',
        actual: code,
        suggestion: '请检查文件权限后重试',
        cause: err,
      })
    }
    throw new DshToolError({
      code: 'FILE_READ_FAILED',
      message: `读取文件失败: ${displayPath}`,
      path: displayPath,
      expected: '工作区内可读的 UTF-8 文件',
      actual: code ?? 'unknown',
      suggestion: '请检查文件权限与编码后重试',
      cause: err,
    })
  }
}

function writeFailureSuggestion(code: string): string {
  if (code === 'HASH_CONFLICT' || code === 'REVISION_CONFLICT') {
    return '文件已被其他操作修改：请重新读取 elecanvs_summary 并基于最新内容重新生成 Patch，或传入返回的 currentHash / currentRevision 重试'
  }
  if (code === 'EXPECTED_HASH_REQUIRED') {
    return '写回必须提供 expectedHash：请先以 write=false 预览，从返回的 hash 取基线后重试'
  }
  if (code === 'ERC_BLOCKED') {
    return 'ERC 存在错误，默认禁止落盘：请先修复；如确认要带错误落盘，显式传 allowErcErrors: true 并等待单独审批'
  }
  if (code === 'OVERWRITE_REQUIRED' || code === 'TARGET_EXISTS') {
    return '目标文件已存在：请显式传 overwrite: true 与 expectedHash 后重试'
  }
  if (code === 'WRITE_LOCKED') {
    return '目标文件正被其他写入者占用：请稍后重试'
  }
  if (code === 'PERMISSION_DENIED') {
    return '没有写入权限：请检查目录或文件权限，或改用工作区内可写路径'
  }
  if (code === 'DISK_FULL') {
    return '磁盘空间不足：请清理磁盘空间后重试'
  }
  if (code === 'FILE_TOO_LARGE') {
    return '目标文件过大：请拆分文档或移除不必要的内嵌资源后重试'
  }
  if (code === 'OUTPUT_TOO_LARGE') {
    return '生成结果超过大小上限：请拆分文档或导出内容后重试'
  }
  if (code === 'TARGET_ABSENT') {
    return '目标文件不存在：请确认路径后重试'
  }
  if (code === 'SAME_TARGET') {
    return '输出路径不能与输入文件相同：请换一个 outPath'
  }
  if (code === 'INVALID_EXTENSION') {
    return '输出文件扩展名不符合格式要求：请使用 .json / .svg / .html / .csv / .md 等正确后缀'
  }
  return '写入失败，文档未被修改：请检查磁盘空间、目录写权限与路径后重试'
}

function ercErrorCount(doc: Parameters<typeof runErc>[0]): number {
  return runErc(doc).filter((issue) => issue.severity === 'error').length
}

const OPEN_OBJECT_SCHEMA = { type: 'object', additionalProperties: true } as const

interface SummarySheetTreeItem {
  id: string
  name: string
  folioNumber?: string
  parentId: string | null
  depth: number
  sheetKind?: string
  itemCount: number
  childSheetCount: number
  pathNames: string[]
}

const SUMMARY_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {
    sheetTree: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          folioNumber: { type: 'string' },
          // dsh's JSON Schema subset rejects type arrays; express nullable via oneOf.
          parentId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
          depth: { type: 'integer' },
          sheetKind: { type: 'string' },
          itemCount: { type: 'integer' },
          childSheetCount: { type: 'integer' },
          pathNames: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['id', 'name', 'parentId', 'depth', 'itemCount', 'childSheetCount', 'pathNames'],
      },
    },
    hierarchyCycles: { type: 'integer' },
  },
  required: ['sheetTree', 'hierarchyCycles'],
} as const

function renderSummaryOutput(
  args: Record<string, unknown>,
  value: unknown,
): DshToolOutputRenderBlock[] {
  const jsonBlocks = renderJsonText(args, value)
  if (typeof value !== 'object' || value === null) return jsonBlocks
  const record = value as {
    sheetTree?: SummarySheetTreeItem[]
    hierarchyCycles?: number
  }
  const tree = Array.isArray(record.sheetTree) ? record.sheetTree : []
  const hasHierarchy = tree.length > 1 || tree.some((node) => node.depth > 0)
  if (!hasHierarchy) return jsonBlocks

  const lines: string[] = [`图纸层级（${tree.length} 页）:`]
  for (const node of tree) {
    const indent = '  '.repeat(node.depth)
    const folio = node.folioNumber ? ` #${node.folioNumber}` : ''
    const kind = node.sheetKind ? ` [${node.sheetKind}]` : ''
    const childSuffix = node.childSheetCount > 0 ? `, 子页 ${node.childSheetCount}` : ''
    lines.push(
      `${indent}- ${node.id}${folio} ${node.name}${kind} (${node.itemCount} 项${childSuffix})`,
    )
  }
  if (typeof record.hierarchyCycles === 'number' && record.hierarchyCycles > 0) {
    lines.push(`警告：检测到 ${record.hierarchyCycles} 处图纸层级循环`)
  }
  return [{ type: 'text', text: lines.join('\n') }, ...jsonBlocks]
}

export interface CreateElecanvsToolsOptions {
  /**
   * `apply()` passes the host's workingDirectory service so each execution
   * resolves its own session root. Direct callers (tests/scripts) may omit it
   * and continue to use `config.rootDir`.
   */
  workingDirectory?: DshWorkingDirectoryLike
  requireSession?: boolean
}

export function createElecanvsTools(
  config: ElecanvsPluginConfig,
  options: CreateElecanvsToolsOptions = {},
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
  const rootDirFor = (exec?: DshToolExecutionContextLike): string =>
    resolveSessionRoot({
      context: { workingDirectory: options.workingDirectory },
      session: exec?.agent?.session,
      fallbackRootDir: config.rootDir,
      requireSession: options.requireSession,
    })

  const tools: DshToolSpec[] = [
    {
      name: 'elecanvs_summary',
      description:
        '读取 .elecanvs.json 电气接线图的结构化摘要（设备、网络、引脚连接统计、导线列表采样、图纸层级树 sheetTree 与循环检测计数 hierarchyCycles）。可选传入 sheetId 仅汇总指定图纸页。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
        sheetId: {
          type: 'string',
          description: '可选：仅汇总指定图纸页 id（sheetTree 与 hierarchyCycles 仍基于整份文档）',
        },
      },
      output: {
        schema: SUMMARY_OUTPUT_SCHEMA,
        render: renderSummaryOutput,
      },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        const requestedSheetId =
          typeof args.sheetId === 'string' && args.sheetId.trim().length > 0
            ? args.sheetId.trim()
            : undefined
        let targetDoc = doc
        if (requestedSheetId !== undefined) {
          const sheets = getDocumentSheets(doc)
          if (!sheets.some((s) => s.id === requestedSheetId)) {
            throw new DshToolError({
              code: 'INVALID_ARGUMENT',
              message: `未找到图纸页: ${requestedSheetId}`,
              path: `${String(args.path)}#sheetId`,
              expected: `已存在的图纸页 id（可选值: ${sheets.map((s) => s.id).join(', ')}）`,
              actual: requestedSheetId,
              suggestion:
                '请先不传 sheetId 调用 elecanvs_summary 查看 sheetTree 中的有效页 id 后重试',
            })
          }
          targetDoc = filterDocumentBySheet(doc, requestedSheetId)
        }
        const sheetTree: SummarySheetTreeItem[] = flattenSheetTree(doc).map((node) => ({
          id: node.sheet.id,
          name: node.sheet.name,
          ...(node.sheet.folioNumber !== undefined ? { folioNumber: node.sheet.folioNumber } : {}),
          parentId: node.parentId,
          depth: node.depth,
          ...(node.sheet.sheetKind !== undefined ? { sheetKind: node.sheet.sheetKind } : {}),
          itemCount: node.itemCount,
          childSheetCount: node.children.length,
          pathNames: node.pathNames,
        }))
        return toJsonValue({
          ...summarizeDocument(targetDoc),
          sheetTree,
          hierarchyCycles: detectSheetCycles(doc).length,
        })
      },
    },
    {
      name: 'elecanvs_explain_device',
      description: '解释指定设备位号（如 YC、TA1、DRV1）的所有引脚及其连接对端。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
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
        render: (_args, value) => [
          { type: 'text', text: String((value as { text: string }).text) },
        ],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        return { text: explainDevice(doc, String(args.device)) }
      },
    },
    {
      name: 'elecanvs_trace',
      description:
        '电气回路追踪：传入 from（可选 port）追踪整个连通回路；传入 from 和 to 计算最短路径。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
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
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        if (args.to) {
          const path = tracePath(doc, String(args.from), String(args.to))
          if (!path) {
            return {
              found: false,
              summary: `未找到从 ${String(args.from)} 到 ${String(args.to)} 的电气通路`,
            }
          }
          return toJsonValue({ found: true, ...path })
        }
        return toJsonValue({
          found: true,
          ...traceConnectedComponent(
            doc,
            String(args.from),
            args.port ? String(args.port) : undefined,
          ),
        })
      },
    },
    {
      name: 'elecanvs_erc',
      description:
        '对电气接线图执行确定性规则检查（DC 正负极直连短路、10kV CT 二次开路/未接地、悬空引脚、线号重复、CAN 缺终端电阻等）。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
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
      description:
        '对 .elecanvs.json 应用结构化 Patch（增删改设备/导线/网络/重命名线号），可选 write=true 落盘并返回 Diff 摘要与最新 ERC 结果。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
        ops: {
          type: 'array',
          required: true,
          items: { type: 'object', additionalProperties: true },
          description: 'PatchOperation 数组',
        },
        write: { type: 'boolean', description: '是否写回原文件（默认 false，仅预览 diff）' },
        expectedHash: {
          type: 'string',
          description:
            '乐观并发校验的目标文件 SHA-256 哈希；write=true 时必填，可取 write=false 预览返回的 hash',
        },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
        allowErcErrors: {
          type: 'boolean',
          description:
            '显式允许 ERC error 落盘（默认 false；高风险，需要单独审批）。警告不会阻止写入。',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const filePath = String(args.path)
        const { doc, hash: baseHash } = await loadDoc(rootScope.current(), filePath)
        const ops = (Array.isArray(args.ops) ? args.ops : []) as PatchOperation[]
        // Atomic: a failing operation leaves the returned document untouched and the diff empty.
        const result = applyPatchAtomic(doc, ops)
        if (result.errors.length > 0) {
          return toJsonValue({
            applied: 0,
            errors: result.errors,
            issues: result.issues,
            written: false,
            code: 'PATCH_FAILED',
            suggestion:
              '没有任何修改被应用（原子语义）：请按 issues 中的 suggestion 修复失败的操作后重新提交完整 ops；可先用 write=false 预览',
            diff: result.diff,
            ercCount: runErc(doc).length,
          })
        }
        let written = false
        let hash = baseHash
        let revision: string | undefined
        let overwritten = false
        let backupPath: string | undefined
        let auditId: string | undefined
        if (args.write === true) {
          const ercErrors = ercErrorCount(result.document)
          const writeRes = await gatewayFor(rootScope.current()).writeDocument({
            tool: 'elecanvs_apply_patch',
            path: filePath,
            document: result.document,
            mode: 'mutation',
            ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: String(args.expectedRevision) }
              : {}),
            ercErrors,
            allowErcErrors: args.allowErcErrors === true,
          })
          if (!writeRes.ok) {
            return toJsonValue({
              applied: result.applied,
              errors: [writeRes.message],
              issues: [],
              written: false,
              code: writeRes.code,
              suggestion: writeFailureSuggestion(writeRes.code),
              ...(writeRes.currentHash !== undefined ? { currentHash: writeRes.currentHash } : {}),
              ...(writeRes.currentRevision !== undefined
                ? { currentRevision: writeRes.currentRevision }
                : {}),
              ...(args.expectedHash !== undefined ? { hash: baseHash } : {}),
              diff: result.diff,
              ercCount: runErc(result.document).length,
            })
          }
          written = true
          hash = writeRes.hash
          revision = writeRes.revision
          overwritten = writeRes.overwritten
          backupPath = writeRes.backupPath
          auditId = writeRes.auditId
        }
        return toJsonValue({
          applied: result.applied,
          errors: result.errors,
          issues: result.issues,
          written,
          overwritten,
          ...(hash !== undefined ? { hash } : {}),
          ...(revision !== undefined ? { revision } : {}),
          ...(backupPath !== undefined ? { backupPath } : {}),
          ...(auditId !== undefined ? { auditId } : {}),
          diff: result.diff,
          ercCount: runErc(result.document).length,
        })
      },
    },
    {
      name: 'elecanvs_export_bom',
      description: '导出 BOM 清单 CSV。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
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
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        return { csv: exportBomCsv(doc) }
      },
    },
    {
      name: 'elecanvs_export_wirelist',
      description: '导出 Pin-to-Pin 接线表 CSV。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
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
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        return { csv: exportWireListCsv(doc) }
      },
    },
    {
      name: 'elecanvs_export_wireviz',
      description: '导出兼容 WireViz 的声明式线束 YAML。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { yaml: { type: 'string' } },
          required: ['yaml'],
        },
        render: (_args, value) => [
          { type: 'text', text: String((value as { yaml: string }).yaml) },
        ],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        return { yaml: exportWireVizYaml(doc) }
      },
    },
    {
      name: 'elecanvs_export_dxf',
      description: '导出 AutoCAD / LibreCAD / 中望CAD 可直接打开的 DXF R12 ASCII 图纸。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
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
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        return { dxf: exportDxf(doc) }
      },
    },
    {
      name: 'elecanvs_export_kicad_netlist',
      description:
        '导出 KiCad 6/7/8 eeschema 可直接读取的 version E S-expression 网表（.net）；传入固定 date 可逐字节复现。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
        source: { type: 'string', description: '可选：网表 design.source 字段（默认 elecanvs）' },
        date: {
          type: 'string',
          description: '可选：固定网表 design.date（默认当前时间；传入固定值可复现）',
        },
        tool: { type: 'string', description: '可选：网表 design.tool 字段' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { netlist: { type: 'string' } },
          required: ['netlist'],
        },
        render: (_args, value) => [
          { type: 'text', text: String((value as { netlist: string }).netlist) },
        ],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        return {
          netlist: exportKicadNetlist(doc, {
            ...(typeof args.source === 'string' ? { source: args.source } : {}),
            ...(typeof args.date === 'string' ? { date: args.date } : {}),
            ...(typeof args.tool === 'string' ? { tool: args.tool } : {}),
          }),
        }
      },
    },
    {
      name: 'elecanvs_terminal_strip',
      description:
        '按逻辑端子单元聚合生成端子排接线表（结构化 JSON + CSV），包含柜内侧/柜外侧接线、备用孔与短接组。',
      parameters: {
        path: {
          type: 'string',
          required: true,
          description: '相对工作区的 .elecanvs.json 文件路径',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: (_args, value) => [{ type: 'text', text: String((value as { csv: string }).csv) }],
      },
      async execute(args) {
        const { doc } = await loadDoc(rootScope.current(), String(args.path), {
          allowIntegrityIssues: true,
        })
        const schedule = buildTerminalSchedule(doc)
        return toJsonValue({
          strips: schedule.strips,
          csv: renderTerminalScheduleCsv(schedule),
        })
      },
    },
    {
      name: 'elecanvs_import_wireviz',
      description: '将 WireViz YAML 线束文件导入并转换为 .elecanvs.json。',
      parameters: {
        yamlPath: {
          type: 'string',
          required: true,
          description: '相对工作区的 WireViz YAML 文件路径',
        },
        outPath: { type: 'string', description: '可选：保存转换后的 .elecanvs.json 路径' },
        overwrite: {
          type: 'boolean',
          description: 'outPath 已存在时是否允许覆盖（默认 false；需同时提供 expectedHash）',
        },
        expectedHash: {
          type: 'string',
          description: '覆盖已有 outPath 时必填：目标文件当前 SHA-256 哈希',
        },
        allowErcErrors: {
          type: 'boolean',
          description: '显式允许导入结果带 ERC error 落盘（默认 false；需要单独审批）',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const absIn = assertSafePath(rootScope.current(), String(args.yamlPath))
        const raw = await readTextOrThrow(absIn, String(args.yamlPath))
        let doc
        try {
          doc = importWireVizYaml(raw)
        } catch (err) {
          throw new DshToolError({
            code: 'IMPORT_FAILED',
            message: `WireViz YAML 解析失败: ${err instanceof Error ? err.message : String(err)}`,
            path: String(args.yamlPath),
            expected: '符合 WireViz 语法的 YAML（connectors / cables / connections）',
            actual: 'YAML 解析或结构校验失败',
            suggestion:
              '请检查缩进、字段名与连接引用是否合法；可先导出 examples/robotics-harness.yml 作为参考',
            cause: err,
          })
        }
        let writeInfo: Record<string, unknown> = { written: false }
        if (args.outPath) {
          const absOut = assertSafePath(rootScope.current(), String(args.outPath))
          if (absOut === absIn) {
            throw new DshToolError({
              code: 'SAME_TARGET',
              message: 'outPath 不能与输入文件相同',
              path: String(args.outPath),
              suggestion: '请为导入结果指定另一个 .json 输出路径',
            })
          }
          const writeRes = await gatewayFor(rootScope.current()).writeDocument({
            tool: 'elecanvs_import_wireviz',
            path: String(args.outPath),
            document: doc,
            mode: 'create',
            overwrite: args.overwrite === true,
            ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
            allowedExtensions: ['.json'],
            ercErrors: ercErrorCount(doc),
            allowErcErrors: args.allowErcErrors === true,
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
            written: true,
            overwritten: writeRes.overwritten,
            path: writeRes.path,
            hash: writeRes.hash,
            ...(writeRes.backupPath !== undefined ? { backupPath: writeRes.backupPath } : {}),
            ...(writeRes.auditId !== undefined ? { auditId: writeRes.auditId } : {}),
          }
        }
        return toJsonValue({
          title: doc.title,
          deviceCount: doc.devices.length,
          wireCount: doc.wires.length,
          ...writeInfo,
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
        overwrite: {
          type: 'boolean',
          description: 'outPath 已存在时是否允许覆盖（默认 false；需同时提供 expectedHash）',
        },
        expectedHash: {
          type: 'string',
          description: '覆盖已有 outPath 时必填：目标文件当前 SHA-256 哈希',
        },
        allowErcErrors: {
          type: 'boolean',
          description: '显式允许导入结果带 ERC error 落盘（默认 false；需要单独审批）',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const absIn = assertSafePath(rootScope.current(), String(args.qetPath))
        const raw = await readTextOrThrow(absIn, String(args.qetPath))
        let doc
        try {
          doc = importQetXml(raw)
        } catch (err) {
          throw new DshToolError({
            code: 'IMPORT_FAILED',
            message: `QElectroTech 导入失败: ${err instanceof Error ? err.message : String(err)}`,
            path: String(args.qetPath),
            expected: 'QElectroTech .qet XML 原理图文件',
            actual: 'XML 解析或结构校验失败',
            suggestion: '请确认文件是 QElectroTech 导出的 .qet XML 且包含 diagram 元素',
            cause: err,
          })
        }
        let writeInfo: Record<string, unknown> = { written: false }
        if (args.outPath) {
          const absOut = assertSafePath(rootScope.current(), String(args.outPath))
          if (absOut === absIn) {
            throw new DshToolError({
              code: 'SAME_TARGET',
              message: 'outPath 不能与输入文件相同',
              path: String(args.outPath),
              suggestion: '请为导入结果指定另一个 .json 输出路径',
            })
          }
          const writeRes = await gatewayFor(rootScope.current()).writeDocument({
            tool: 'elecanvs_import_qet',
            path: String(args.outPath),
            document: doc,
            mode: 'create',
            overwrite: args.overwrite === true,
            ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
            allowedExtensions: ['.json'],
            ercErrors: ercErrorCount(doc),
            allowErcErrors: args.allowErcErrors === true,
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
            written: true,
            overwritten: writeRes.overwritten,
            path: writeRes.path,
            hash: writeRes.hash,
            ...(writeRes.backupPath !== undefined ? { backupPath: writeRes.backupPath } : {}),
            ...(writeRes.auditId !== undefined ? { auditId: writeRes.auditId } : {}),
          }
        }
        return toJsonValue({
          title: doc.title,
          deviceCount: doc.devices.length,
          wireCount: doc.wires.length,
          ...writeInfo,
          ercCount: runErc(doc).length,
        })
      },
    },
    {
      name: 'elecanvs_import_kicad',
      description:
        '将 KiCad 6–10 .kicad_sch 原理图导入并转换为 .elecanvs.json（内嵌 lib_symbols、多单元与电源网络）。',
      parameters: {
        kicadPath: {
          type: 'string',
          required: true,
          description: '相对工作区的 .kicad_sch 原理图文件路径',
        },
        outPath: { type: 'string', description: '可选：保存转换后的 .elecanvs.json 路径' },
        overwrite: {
          type: 'boolean',
          description: 'outPath 已存在时是否允许覆盖（默认 false；需同时提供 expectedHash）',
        },
        expectedHash: {
          type: 'string',
          description: '覆盖已有 outPath 时必填：目标文件当前 SHA-256 哈希',
        },
        allowErcErrors: {
          type: 'boolean',
          description: '显式允许导入结果带 ERC error 落盘（默认 false；需要单独审批）',
        },
        title: { type: 'string', description: '可选：覆盖导入文档标题（默认取 KiCad 标题栏）' },
        scale: { type: 'number', description: '可选：KiCad 坐标缩放系数（默认 5）' },
        sheetPaths: {
          type: 'array',
          items: { type: 'string' },
          description:
            '可选：层次化子图纸 .kicad_sch 的相对路径列表（最多 32 个，按 Sheetfile 属性或文件名匹配），用于递归导入 sheet 块与跨层接口',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const absIn = assertSafePath(rootScope.current(), String(args.kicadPath))
        const raw = await readTextOrThrow(absIn, String(args.kicadPath))
        const sheetFiles: Record<string, string> = {}
        if (args.sheetPaths !== undefined) {
          if (!Array.isArray(args.sheetPaths)) {
            throw new DshToolError({
              code: 'INVALID_ARGUMENT',
              message: 'sheetPaths 必须是字符串数组',
              path: String(args.kicadPath),
              expected: 'string[]',
            })
          }
          if (args.sheetPaths.length > 32) {
            throw new DshToolError({
              code: 'INVALID_ARGUMENT',
              message: `sheetPaths 最多 32 个，实际 ${args.sheetPaths.length} 个`,
              path: String(args.kicadPath),
              expected: '不超过 32 个子图纸路径',
            })
          }
          for (const entry of args.sheetPaths) {
            const rel = String(entry)
            const absSheet = assertSafePath(rootScope.current(), rel)
            sheetFiles[rel] = await readTextOrThrow(absSheet, rel)
          }
        }
        let result
        try {
          result = importKicadSchematic(raw, {
            ...(args.title ? { title: String(args.title) } : {}),
            ...(args.scale !== undefined ? { scale: args.scale as number } : {}),
            ...(Object.keys(sheetFiles).length > 0 ? { sheetFiles } : {}),
          })
        } catch (err) {
          throw new DshToolError({
            code: 'IMPORT_FAILED',
            message: `KiCad 原理图导入失败: ${err instanceof Error ? err.message : String(err)}`,
            path: String(args.kicadPath),
            expected: 'KiCad 6–10 .kicad_sch S-expression 原理图文件',
            actual: 'S-expression 解析或 IR 校验失败',
            suggestion:
              '请确认文件是 KiCad 6–10 保存的 .kicad_sch（顶层 kicad_sch）且包含 lib_symbols 与 symbol 定义；层次化子图纸需通过 sheetPaths 传入',
            cause: err,
          })
        }
        const doc = result.document
        let written = false
        let writeInfo: Record<string, unknown> = { written: false }
        if (args.outPath) {
          const absOut = assertSafePath(rootScope.current(), String(args.outPath))
          if (absOut === absIn) {
            throw new DshToolError({
              code: 'SAME_TARGET',
              message: 'outPath 不能与输入文件相同',
              path: String(args.outPath),
              suggestion: '请为导入结果指定另一个 .json 输出路径',
            })
          }
          const writeRes = await gatewayFor(rootScope.current()).writeDocument({
            tool: 'elecanvs_import_kicad',
            path: String(args.outPath),
            document: doc,
            mode: 'create',
            overwrite: args.overwrite === true,
            ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
            allowedExtensions: ['.json'],
            ercErrors: ercErrorCount(doc),
            allowErcErrors: args.allowErcErrors === true,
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
          written = true
          writeInfo = {
            written: true,
            overwritten: writeRes.overwritten,
            path: writeRes.path,
            hash: writeRes.hash,
            ...(writeRes.backupPath !== undefined ? { backupPath: writeRes.backupPath } : {}),
            ...(writeRes.auditId !== undefined ? { auditId: writeRes.auditId } : {}),
          }
        }
        return toJsonValue({
          title: doc.title,
          deviceCount: doc.devices.length,
          wireCount: doc.wires.length,
          ...writeInfo,
          warnings: result.warnings,
          stats: result.stats,
          summary: summarizeDocument(doc),
          ercCount: runErc(doc).length,
          ...(written ? {} : { document: doc }),
        })
      },
    },
  ]

  // Wrap every execute so any thrown value reaches the model as one actionable line:
  // `[CODE] message | path=... | expected=... | actual=... | suggestion=...`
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
          return await rootScope.run(rootDir, () => run(args, exec))
        } catch (err) {
          throw normalizeToolError(err, {
            ...(pathArgOf(args) !== undefined ? { path: pathArgOf(args) } : {}),
            suggestion: `工具 ${tool.name} 执行失败：请检查参数后重试；若为文档内容问题，可先调用 elecanvs_summary / elecanvs_erc 定位`,
          })
        }
      },
    }
  })
}

export {
  BRIDGE_EDITOR_SOURCE,
  BRIDGE_HOST_SOURCE,
  checkBridgeSessionAndRevision,
  createBridgeRequestId,
  isValidOrigin,
  resolveHostTargetOrigin,
  validateBridgeHostMessage,
} from './bridge.js'
export type {
  BridgeApplyPatchMessage,
  BridgeEditorMessage,
  BridgeErrorMessage,
  BridgeHelloMessage,
  BridgeHostMessage,
  BridgeHostMessageValidationResult,
  BridgeLoadDocumentMessage,
  BridgePreviewPatchMessage,
  BridgeReadyMessage,
  BridgeResultMessage,
  BridgeSessionGuardResult,
  BridgeTraceMessage,
} from './bridge.js'

export function apply(ctx: DshContextLike, config: ElecanvsPluginConfig): void {
  const dshVersion = detectDshVersion({
    argv1: process.argv[1],
    cwd: process.cwd(),
    env: process.env,
    resourcesPath: (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
  })
  const dshVersionWarning = formatDshVersionWarning(dshVersion)
  if (dshVersionWarning) {
    if (typeof ctx.logger?.warn === 'function') ctx.logger.warn(dshVersionWarning)
    else console.warn(dshVersionWarning)
  }
  if (typeof ctx.on === 'function') {
    const approval = createWriteApprovalListener()
    const workflowGuard = createWorkflowGuardListener()
    // One listener: the workflow gate runs first (deny short-circuits), then the
    // write approval gate upgrades allowed writes to `ask`.
    ctx.on('tools/pre-execute', (exec, next) => workflowGuard(exec, () => approval(exec, next)))
  }
  if (ctx.systemPrompt !== undefined) {
    ctx.systemPrompt.section({
      name: 'elecanvs:assistant-policy',
      order: ctx.systemPrompt.getSectionOrder('TOOLS_SDK'),
      text: `${ELECANVS_SYSTEM_PROMPT}\n\nElecanvs 文件工具按当前 DSH 会话的 workspace cwd（exec.agent.session.header.cwd）解析相对路径；未提供 cwd 的会话会拒绝执行，不会回退到插件配置的 rootDir。`,
      interpolate: false,
    })
  }
  for (const tool of createElecanvsTools(config, {
    requireSession: true,
  })) {
    ctx.tools.register(tool)
  }
}

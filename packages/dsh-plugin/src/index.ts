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

import { readFile } from 'node:fs/promises'
import {
  DshToolError,
  assertSafePath,
  compileParameterSchema,
  createRootDirConfig,
  loadDoc,
  normalizeToolError,
  writeDocumentAtomic,
} from '@elecanvs/dsh-utils'
import {
  applyPatchAtomic,
  detectSheetCycles,
  explainDevice,
  exportBomCsv,
  exportTerminalStripCsv,
  exportWireListCsv,
  exportWireVizYaml,
  filterDocumentBySheet,
  flattenSheetTree,
  generateTerminalStrips,
  getDocumentSheets,
  runErc,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
} from '@elecanvs/ir'
import type { PatchOperation } from '@elecanvs/ir'
import { exportDxf, importQetXml, importWireVizYaml } from '@elecanvs/importers'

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

function renderJsonText(
  _args: Record<string, unknown>,
  value: unknown,
): DshToolOutputRenderBlock[] {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function pathArgOf(args: Record<string, unknown>): string | undefined {
  for (const key of ['path', 'yamlPath', 'qetPath']) {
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
    return await readFile(absPath, 'utf8')
  } catch (err) {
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
    throw new DshToolError({
      code: 'FILE_READ_FAILED',
      message: `读取文件失败: ${displayPath} (${err instanceof Error ? err.message : String(err)})`,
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
  return '写入失败，文档未被修改：请检查磁盘空间、目录写权限与路径后重试'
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

export function createElecanvsTools(config: ElecanvsPluginConfig): DshToolDescriptor[] {
  const { rootDir } = config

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
        const { doc } = await loadDoc(rootDir, String(args.path))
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
        const { doc } = await loadDoc(rootDir, String(args.path))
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
        const { doc } = await loadDoc(rootDir, String(args.path))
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
        expectedHash: { type: 'string', description: '可选：乐观并发校验的目标文件 SHA-256 哈希' },
        expectedRevision: {
          type: 'string',
          description: '可选：乐观并发校验的文档 metadata.revision',
        },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const filePath = String(args.path)
        const { absPath, doc } = await loadDoc(rootDir, filePath)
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
        let hash: string | undefined
        let revision: string | undefined
        if (args.write === true) {
          const writeRes = await writeDocumentAtomic(absPath, result.document, {
            ...(args.expectedHash !== undefined ? { expectedHash: String(args.expectedHash) } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: String(args.expectedRevision) }
              : {}),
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
              diff: result.diff,
              ercCount: runErc(result.document).length,
            })
          }
          written = true
          hash = writeRes.hash
          revision = writeRes.revision
        }
        return toJsonValue({
          applied: result.applied,
          errors: result.errors,
          issues: result.issues,
          written,
          ...(hash !== undefined ? { hash } : {}),
          ...(revision !== undefined ? { revision } : {}),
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
        const { doc } = await loadDoc(rootDir, String(args.path))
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
        const { doc } = await loadDoc(rootDir, String(args.path))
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
        const { doc } = await loadDoc(rootDir, String(args.path))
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
        const { doc } = await loadDoc(rootDir, String(args.path))
        return { dxf: exportDxf(doc) }
      },
    },
    {
      name: 'elecanvs_terminal_strip',
      description:
        '生成 10kV 二次柜端子排接线表（结构化 JSON + CSV），列出每个端子的线号与对端设备/引脚。',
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
        yamlPath: {
          type: 'string',
          required: true,
          description: '相对工作区的 WireViz YAML 文件路径',
        },
        outPath: { type: 'string', description: '可选：保存转换后的 .elecanvs.json 路径' },
      },
      output: {
        schema: OPEN_OBJECT_SCHEMA,
        render: renderJsonText,
      },
      async execute(args) {
        const absIn = assertSafePath(rootDir, String(args.yamlPath))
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
        if (args.outPath) {
          const absOut = assertSafePath(rootDir, String(args.outPath))
          const writeRes = await writeDocumentAtomic(absOut, doc)
          if (!writeRes.ok) {
            throw new DshToolError({
              code: writeRes.code,
              message: writeRes.message,
              path: String(args.outPath),
            })
          }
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
        const absIn = assertSafePath(rootDir, String(args.qetPath))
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
        if (args.outPath) {
          const absOut = assertSafePath(rootDir, String(args.outPath))
          const writeRes = await writeDocumentAtomic(absOut, doc)
          if (!writeRes.ok) {
            throw new DshToolError({
              code: writeRes.code,
              message: writeRes.message,
              path: String(args.outPath),
            })
          }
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

  // Wrap every execute so any thrown value reaches the model as one actionable line:
  // `[CODE] message | path=... | expected=... | actual=... | suggestion=...`
  return tools.map((tool) => {
    const run = tool.execute
    return {
      ...tool,
      parameters: compileParameterSchema(tool.parameters),
      async execute(args: Record<string, unknown>): Promise<unknown> {
        try {
          return await run(args)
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
  for (const tool of createElecanvsTools(config)) {
    ctx.tools.register(tool)
  }
}

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { ErcIssue } from '@elecanvs/ir'
import {
  createEvidenceSet,
  extractEvidence,
  formatEvidenceViolation,
  validateToolEvidenceReferences,
  type EvidenceSet,
  type EvidenceSets,
} from '@elecanvs/dsh-utils'
import { errorPayload } from './errors.js'
import { createOperations } from './operations.js'
import { TOOL_POLICIES } from './policy.js'
import type { GuardOptions } from './guard.js'
import { registerElecanvsPrompts } from './prompts.js'
import { registerElecanvsResources, TOOL_REFERENCE } from './resources.js'
import type { Operations, ServerOptions, ToolPayload } from './types.js'

const pathSchema = z.string().min(1).describe('相对 root 的文件路径（也接受 root 内绝对路径）')
const templateSchema = z.enum([
  'blank',
  '10kv-feeder',
  'vfd-cabinet',
  'robot-cell',
  'protection-device',
  'inverter-drive',
  'servo-drive',
  'connector-harness',
  'sample-10kv',
  'sample-robotics',
  'sample-cabinet',
])
const concurrencyShape = {
  expectedHash: z.string().optional(),
  expectedRevision: z.string().optional(),
}
const shortingGroupSchema = z.object({
  units: z.array(z.union([z.string(), z.number()])).min(2),
  side: z.enum(['internal', 'external']).optional(),
  kind: z.enum(['jumper', 'shorting_bar']).optional(),
  label: z.string().optional(),
})
const terminalKindSchema = z.enum([
  'feed_through',
  'test',
  'ground',
  'fuse',
  'disconnect',
  'double_level',
])
const terminalWriteShape = {
  write: z.boolean().optional().describe('默认仅预览；true 才原子写回原文件'),
  ...concurrencyShape,
  allowErcErrors: z.boolean().optional(),
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- args are validated by the Zod inputSchema before reaching the handler
type Handler = (args: any) => Promise<ToolPayload>

function isFailure(result: ToolPayload): boolean {
  return result.code !== undefined || result.ok === false || result.valid === false
}

/** Write-flag tools whose real (write:true) call must cite evidence from earlier successful results. */
const EVIDENCE_GATED_TOOLS = new Set([
  'elecanvs_apply_patch',
  'terminal_shorting',
  'terminal_create',
  'terminal_configure',
  'terminal_append',
  'terminal_bridge',
  'terminal_auto_renumber',
])

function evidenceView(sets: EvidenceSets): EvidenceSet {
  return {
    ...sets,
    deviceIds: sets.deviceId,
    deviceTags: sets.deviceTag,
    portIds: sets.portId,
    portRefs: sets.portRef,
    wireIds: sets.wireId,
    wireLabels: sets.wireLabel,
    netIds: sets.netId,
    netNames: sets.netName,
    terminalStripIds: sets.terminalStripId,
    terminalTags: sets.terminalTag,
    shortingGroupIds: sets.shortingGroupId,
    sheetIds: sets.sheetId,
    harnessIds: sets.harnessId,
    powerBusIds: sets.powerBusId,
    groupIds: sets.groupId,
    referenceIds: sets.referenceId,
    symbolIds: sets.symbolId,
  }
}

export interface McpServerOptions extends ServerOptions, GuardOptions {
  operations?: Operations
  /** Shared evidence accumulator so stateless HTTP requests keep read→write continuity. */
  evidence?: EvidenceSets
}

/** Create an unconnected MCP server. Attach an SDK transport (stdio, InMemory, HTTP) to use it. */
export function createElecanvsMcpServer(options: McpServerOptions = {}): McpServer {
  const operations = options.operations ?? createOperations(options)
  const evidence = options.evidence ?? createEvidenceSet()
  const server = new McpServer({ name: 'elecanvs-mcp', version: '1.0.0' })
  registerElecanvsResources(server)
  registerElecanvsPrompts(server)

  const register = (
    name: string,
    description: string,
    inputSchema: Record<string, z.ZodTypeAny>,
    handler: Handler,
    readOnlyHint = true,
  ) => {
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint,
          destructiveHint: TOOL_POLICIES[name]?.destructive ?? !readOnlyHint,
          idempotentHint: readOnlyHint,
          openWorldHint: false,
        },
      },
      async (args) => {
        if (args && args.write === true && EVIDENCE_GATED_TOOLS.has(name)) {
          const check = validateToolEvidenceReferences(name, args, evidenceView(evidence))
          if (!check.valid) {
            const payload = {
              ok: false,
              code: 'EVIDENCE_REFERENCE_MISSING',
              message: formatEvidenceViolation(check),
              violations: check.violations,
            }
            return {
              content: [{ type: 'text', text: JSON.stringify(payload) }],
              structuredContent: payload,
              isError: true,
            } satisfies CallToolResult
          }
        }
        try {
          const result = await handler(args)
          if (!isFailure(result)) {
            const extracted = extractEvidence([result])
            for (const kind of Object.keys(evidence) as Array<keyof EvidenceSets>) {
              for (const value of extracted[kind]) evidence[kind].add(value)
            }
          }
          return {
            content: [{ type: 'text', text: JSON.stringify(result) }],
            structuredContent: result as Record<string, unknown>,
            ...(isFailure(result) ? { isError: true } : {}),
          } satisfies CallToolResult
        } catch (error) {
          const payload = errorPayload(error)
          return {
            content: [{ type: 'text', text: JSON.stringify(payload) }],
            structuredContent: payload,
            isError: true,
          } satisfies CallToolResult
        }
      },
    )
  }

  register(
    'elecanvs_summary',
    TOOL_REFERENCE.elecanvs_summary.description,
    { path: pathSchema },
    (args) => operations.summary(args),
  )
  register(
    'elecanvs_validate',
    TOOL_REFERENCE.elecanvs_validate.description,
    { path: pathSchema },
    (args) => operations.validate(args),
  )
  register('elecanvs_erc', TOOL_REFERENCE.elecanvs_erc.description, { path: pathSchema }, (args) =>
    operations.erc(args),
  )
  register(
    'elecanvs_trace',
    TOOL_REFERENCE.elecanvs_trace.description,
    {
      path: pathSchema,
      from: z.string().min(1),
      port: z.string().optional(),
      to: z.string().optional(),
    },
    (args) => operations.trace(args),
  )
  register(
    'elecanvs_explain_device',
    TOOL_REFERENCE.elecanvs_explain_device.description,
    { path: pathSchema, device: z.string().min(1) },
    (args) => operations.explainDevice(args),
  )
  register(
    'elecanvs_search_symbols',
    TOOL_REFERENCE.elecanvs_search_symbols.description,
    {
      query: z.string().optional(),
      category: z.string().optional(),
      domain: z.enum(['power-secondary', 'robotics-harness', 'hybrid', 'all']).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    (args) => operations.searchSymbols(args),
  )
  register('elecanvs_list_templates', TOOL_REFERENCE.elecanvs_list_templates.description, {}, () =>
    operations.listTemplates(),
  )
  register(
    'elecanvs_list_documents',
    TOOL_REFERENCE.elecanvs_list_documents.description,
    { dir: z.string().optional() },
    (args) => operations.listDocuments(args),
  )
  register(
    'elecanvs_create',
    TOOL_REFERENCE.elecanvs_create.description,
    {
      outPath: pathSchema,
      template: templateSchema.optional(),
      title: z.string().optional(),
    },
    (args) => operations.create(args),
    false,
  )
  register(
    'elecanvs_apply_patch',
    TOOL_REFERENCE.elecanvs_apply_patch.description,
    {
      path: pathSchema,
      ops: z.array(z.record(z.string(), z.unknown())),
      write: z.boolean().optional(),
      ...concurrencyShape,
      allowErcErrors: z.boolean().optional(),
    },
    (args) => operations.applyPatch(args),
    false,
  )
  register(
    'elecanvs_export',
    TOOL_REFERENCE.elecanvs_export.description,
    {
      path: pathSchema,
      format: z.enum(['bom', 'wirelist', 'wireviz', 'dxf', 'kicad-netlist']),
      outPath: pathSchema.optional(),
      overwrite: z.boolean().optional(),
      date: z.string().optional(),
      source: z.string().optional(),
      tool: z.string().optional(),
    },
    (args) => operations.export(args),
    false,
  )
  register(
    'elecanvs_import',
    TOOL_REFERENCE.elecanvs_import.description,
    {
      format: z.enum(['kicad', 'wireviz', 'qet']),
      inputPath: pathSchema,
      files: z.array(pathSchema).optional(),
      outPath: pathSchema.optional(),
      title: z.string().optional(),
      scale: z.number().positive().optional(),
      overwrite: z.boolean().optional(),
    },
    (args) => operations.import(args),
    false,
  )
  register(
    'terminal_list',
    TOOL_REFERENCE.terminal_list.description,
    { path: pathSchema },
    (args) => operations.terminalList(args),
  )
  register(
    'terminal_inspect',
    TOOL_REFERENCE.terminal_inspect.description,
    { path: pathSchema, strip: z.string().min(1) },
    (args) => operations.terminalInspect(args),
  )
  register(
    'terminal_check',
    TOOL_REFERENCE.terminal_check.description,
    { path: pathSchema, strip: z.string().optional() },
    (args) => operations.terminalCheck(args),
  )
  register(
    'terminal_shorting',
    TOOL_REFERENCE.terminal_shorting.description,
    {
      path: pathSchema,
      strip: z.string().min(1),
      action: z.enum(['set', 'add', 'remove', 'clear']).optional(),
      groups: z.array(shortingGroupSchema).optional(),
      text: z.string().optional(),
      groupIds: z.array(z.string()).optional(),
      units: z.array(z.string()).optional(),
      side: z.enum(['internal', 'external']).optional(),
      kind: z.enum(['jumper', 'shorting_bar']).optional(),
      label: z.string().optional(),
      write: z.boolean().optional(),
      ...concurrencyShape,
      allowErcErrors: z.boolean().optional(),
    },
    (args) => operations.terminalShorting(args),
    false,
  )
  register(
    'terminal_create',
    TOOL_REFERENCE.terminal_create.description,
    {
      path: pathSchema,
      tag: z.string().min(1).describe('端子排位号'),
      name: z.string().optional(),
      location: z.string().optional(),
      unitCount: z.number().int().min(1).max(64).optional(),
      spec: z.string().optional().describe('可选：自定义设备规格文本'),
      x: z.number().optional(),
      y: z.number().optional(),
      ...terminalWriteShape,
    },
    (args) => operations.terminalCreate(args),
    false,
  )
  register(
    'terminal_configure',
    TOOL_REFERENCE.terminal_configure.description,
    {
      path: pathSchema,
      strip: z.string().min(1),
      unitCount: z.number().int().min(1).max(128).optional(),
      unitPitch: z.number().int().min(20).max(500).optional(),
      fontSize: z.number().min(8).max(48).optional(),
      inCount: z.number().int().min(1).max(4).optional(),
      outCount: z.number().int().min(1).max(4).optional(),
      orientation: z.enum(['vertical', 'horizontal']).optional(),
      numberStart: z.number().int().min(0).optional(),
      numberPrefix: z.string().optional(),
      numberStep: z.number().int().min(1).optional(),
      kind: terminalKindSchema.optional(),
      shorting: z.array(shortingGroupSchema).optional(),
      ...terminalWriteShape,
    },
    (args) => operations.terminalConfigure(args),
    false,
  )
  register(
    'terminal_append',
    TOOL_REFERENCE.terminal_append.description,
    {
      path: pathSchema,
      strip: z.string().min(1),
      count: z.number().int().min(1).max(32).optional(),
      kind: terminalKindSchema.optional(),
      ...terminalWriteShape,
    },
    (args) => operations.terminalAppend(args),
    false,
  )
  register(
    'terminal_bridge',
    TOOL_REFERENCE.terminal_bridge.description,
    {
      path: pathSchema,
      strip: z.string().min(1),
      action: z.enum(['add', 'remove']).optional(),
      fromPortId: z.string().min(1),
      toPortId: z.string().min(1),
      kind: z.enum(['jumper', 'shorting_bar']).optional(),
      label: z.string().optional(),
      ...terminalWriteShape,
    },
    (args) => operations.terminalBridge(args),
    false,
  )
  register(
    'terminal_auto_renumber',
    TOOL_REFERENCE.terminal_auto_renumber.description,
    {
      path: pathSchema,
      strip: z.string().min(1),
      ...terminalWriteShape,
    },
    (args) => operations.terminalAutoRenumber(args),
    false,
  )
  register(
    'terminal_export',
    TOOL_REFERENCE.terminal_export.description,
    {
      path: pathSchema,
      strip: z.string().min(1),
      format: z.enum(['svg', 'html', 'csv', 'markdown']).optional(),
      outPath: pathSchema.optional(),
      overwrite: z.boolean().optional(),
      ...terminalWriteShape,
    },
    (args) => operations.terminalExport(args),
    false,
  )

  return server
}

export function operationFailureDetails(result: ToolPayload): Record<string, unknown> {
  return result
}

export type { ErcIssue }

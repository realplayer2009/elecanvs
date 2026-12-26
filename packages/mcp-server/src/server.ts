import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { ErcIssue } from '@elecanvs/ir'
import { errorPayload } from './errors.js'
import { createOperations } from './operations.js'
import type { Operations, ServerOptions, ToolPayload } from './types.js'

const pathSchema = z.string().min(1).describe('相对 root 的文件路径（也接受 root 内绝对路径）')
const templateSchema = z.enum([
  'blank',
  '10kv-feeder',
  'vfd-cabinet',
  'robot-cell',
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

export interface McpServerOptions extends ServerOptions {
  operations?: Operations
}

/** Create an unconnected MCP server. Attach an SDK transport (stdio, InMemory, HTTP) to use it. */
export function createElecanvsMcpServer(options: McpServerOptions = {}): McpServer {
  const operations = options.operations ?? createOperations(options)
  const server = new McpServer({ name: 'elecanvs-mcp', version: '0.8.0' })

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
          destructiveHint: !readOnlyHint,
          idempotentHint: readOnlyHint,
          openWorldHint: false,
        },
      },
      async (args) => {
        try {
          const result = await handler(args)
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
    '汇总 Elecanvs 文档结构、设备、导线、网络，并返回文件 SHA-256 与 revision。',
    { path: pathSchema },
    (args) => operations.summary(args),
  )
  register(
    'elecanvs_validate',
    '校验 JSON 是否符合 Elecanvs schema；schema 不合法时返回 issues，不中断服务器。',
    { path: pathSchema },
    (args) => operations.validate(args),
  )
  register(
    'elecanvs_erc',
    '运行 ERC，按 error/warning/info 分组返回完整问题清单与统计。',
    { path: pathSchema },
    (args) => operations.erc(args),
  )
  register(
    'elecanvs_trace',
    '追踪设备连通分量，或在 from 与 to 之间寻找电气通路。',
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
    '解释设备/母线的端口连接、短接、跨页与导线关系。',
    { path: pathSchema, device: z.string().min(1) },
    (args) => operations.explainDevice(args),
  )
  register(
    'elecanvs_search_symbols',
    '搜索内置及扩展电气符号，仅返回摘要与端口数。',
    {
      query: z.string().optional(),
      category: z.string().optional(),
      domain: z.enum(['power-secondary', 'robotics-harness', 'hybrid', 'all']).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    (args) => operations.searchSymbols(args),
  )
  register('elecanvs_list_templates', '列出空白、领域模板及内置示例。', {}, () =>
    operations.listTemplates(),
  )
  register(
    'elecanvs_list_documents',
    '递归列出 root 下 *.elecanvs.json，跳过 node_modules/.git/dist。',
    { dir: z.string().optional() },
    (args) => operations.listDocuments(args),
  )
  register(
    'elecanvs_create',
    '从模板创建新文档；目标必须不存在，不覆盖已有文件。',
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
    '原子应用 IR Patch。默认 dry-run；write=true 才落盘，ERC error 默认阻止写入。',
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
    '导出 BOM、接线表、WireViz、DXF 或 KiCad 网表；无 outPath 时返回文本。',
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
    '导入 KiCad/WireViz/QET；可选写盘。校验失败不写入。',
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
  register('terminal_list', '列出文档中的端子排。', { path: pathSchema }, (args) =>
    operations.terminalList(args),
  )
  register(
    'terminal_inspect',
    '检查端子排孔位、接线、短接组与桥。',
    { path: pathSchema, strip: z.string().min(1) },
    (args) => operations.terminalInspect(args),
  )
  register(
    'terminal_check',
    '校核端子排单侧接线、重压、CT、混合网络与桥问题。',
    { path: pathSchema, strip: z.string().optional() },
    (args) => operations.terminalCheck(args),
  )
  register(
    'terminal_shorting',
    '预览或写回端子短接：set 替换管理的内部短接片，add 增量，remove 取消指定组，clear 仅清管理的内部短接片。',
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
    '在已有文档中创建参数化端子排。默认 dry-run；write=true 才落盘，ERC error 默认阻止写入。',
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
    '配置端子排孔位、节距、编号、类型和管理的内部短接片；缩容会保护已接线端口。默认 dry-run。',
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
    '向端子排追加 1–32 个孔位，保留接线并重排几何。默认 dry-run；write=true 才落盘。',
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
    '添加或移除端子排柜外侧跳线桥；add 幂等。默认 dry-run；write=true 才落盘。',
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
    '按端子排配置重新生成端子编号并同步接线引用。默认 dry-run；write=true 才落盘。',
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
    '导出端子排 SVG / HTML / CSV / Markdown；无 outPath 返回文本，提供 outPath 时仍需 write=true 才写文件。',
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

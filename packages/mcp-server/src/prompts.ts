import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

const pathSchema = z.string().min(1).describe('相对 --root 的目标文档路径')

/** Prompts guide tool selection; they never read or write files themselves. */
export function registerElecanvsPrompts(server: McpServer): void {
  server.registerPrompt(
    'create-feeder-diagram',
    {
      title: '新建 10kV 馈线图',
      description: '从领域模板新建 10 kV 馈线保护图，先预览并经用户确认后写入。',
      argsSchema: {
        path: pathSchema.describe('新文档路径；目标必须不存在'),
        title: z.string().min(1).optional().describe('图纸标题'),
        notes: z.string().optional().describe('馈线、CT、保护或现场补充要求'),
      },
    },
    async ({ path, title, notes }) => ({
      description: '10 kV 馈线保护图的新建与校验工作流',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              '请新建一张 10 kV 馈线保护电气接线图。',
              `目标路径：${path}`,
              title ? `图纸标题：${title}` : '图纸标题：根据模板默认值确定',
              notes ? `补充要求：${notes}` : '补充要求：无',
              '',
              '先读取 elecanvs://templates/10kv-feeder 与 elecanvs://tools，复用模板 IR，不要从空白文档手搓设备或端口。',
              '调用 elecanvs_create 创建文档，然后依次执行 elecanvs_validate 与 elecanvs_erc；若有 error，先修复并复检。',
              '创建前确认目标不存在；不要覆盖已有文件。最后报告路径、设备统计、ERC 结果和文档 hash。',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'erc-review-and-fix',
    {
      title: 'ERC 审查并修复',
      description: '读取规则表，诊断并预览修复 Patch，用户确认后才写回。',
      argsSchema: {
        path: pathSchema,
        rulePack: z.enum(['10kv', 'robot', 'general-cabinet']).optional().describe('参考规则包'),
        goal: z.string().optional().describe('例如“清零所有 error”或“处理 CT 与线号告警”'),
      },
    },
    async ({ path, rulePack, goal }) => ({
      description: 'ERC 诊断、最小修复与写回前确认工作流',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `请审查并修复 Elecanvs 文档：${path}`,
              goal ? `目标：${goal}` : '目标：优先清零所有 ERC error，再说明剩余 warning/info',
              rulePack ? `参考规则包：${rulePack}` : '参考规则包：根据文档 domain 选择',
              '',
              '先读取 elecanvs://erc/rules、elecanvs://erc/rule-packs 和 elecanvs://tools。',
              '依次调用 elecanvs_summary、elecanvs_erc，按规则码区分必须修复与需用户决策的问题。',
              '构造最小 IR Patch，先调用 elecanvs_apply_patch(write=false) 展示 diff 与 ERC 结果。',
              '未经用户明确确认不要设置 write=true。确认后使用最新 expectedHash/expectedRevision 写回，再运行 elecanvs_erc 复核。',
              '不得用 allowErcErrors=true 绕过尚未说明的问题。',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  server.registerPrompt(
    'terminal-wiring',
    {
      title: '端子排接线',
      description: '检查端子排并规划接线、短接与桥接，所有结构变更先预览。',
      argsSchema: {
        path: pathSchema,
        strip: z.string().min(1).optional().describe('端子排位号或设备 id'),
        requirements: z.string().optional().describe('端子数量、进出线、短接组或桥接要求'),
      },
    },
    async ({ path, strip, requirements }) => ({
      description: '端子排查询、接线规划与预览工作流',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `请处理 Elecanvs 文档的端子排接线：${path}`,
              strip
                ? `目标端子排：${strip}`
                : '目标端子排：先用 terminal_list 识别；不明确时向用户询问',
              requirements ? `接线要求：${requirements}` : '接线要求：先检查现状，再列出建议',
              '',
              '先读取 elecanvs://tools，然后调用 terminal_list、terminal_inspect 与 terminal_check。',
              '孔位、短接和桥接必须使用工具返回的真实 id/位号，不要猜测端口。',
              '短接优先使用 terminal_shorting；单对柜外桥使用 terminal_bridge；结构与编号调整使用 terminal_configure/append/auto_renumber。',
              '所有变更先保持 write=false，展示预览与 ERC 结果，经用户确认后再带 expectedHash/expectedRevision 写回并复核。',
            ].join('\n'),
          },
        },
      ],
    }),
  )
}

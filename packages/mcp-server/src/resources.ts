import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { DOMAIN_TEMPLATES, ERC_RULE_CATALOG, RULE_PACKS } from '@elecanvs/ir'
import { buildTemplate, listTemplates } from './templates.js'
import type { TemplateKey } from './types.js'

/** Shared by tools/list and the tools quick-reference resource; never maintain two copies. */
export const TOOL_REFERENCE = {
  elecanvs_summary: {
    category: 'read',
    description: '汇总 Elecanvs 文档结构、设备、导线、网络，并返回文件 SHA-256 与 revision。',
  },
  elecanvs_validate: {
    category: 'read',
    description: '校验 JSON 是否符合 Elecanvs schema；schema 不合法时返回 issues，不中断服务器。',
  },
  elecanvs_erc: {
    category: 'read',
    description: '运行 ERC，按 error/warning/info 分组返回完整问题清单与统计。',
  },
  elecanvs_trace: {
    category: 'read',
    description: '追踪设备连通分量，或在 from 与 to 之间寻找电气通路。',
  },
  elecanvs_explain_device: {
    category: 'read',
    description: '解释设备/母线的端口连接、短接、跨页与导线关系。',
  },
  elecanvs_search_symbols: {
    category: 'read',
    description: '搜索内置及扩展电气符号，仅返回摘要与端口数。',
  },
  elecanvs_list_templates: {
    category: 'read',
    description: '列出空白、领域模板及内置示例。',
  },
  elecanvs_list_documents: {
    category: 'read',
    description: '递归列出 root 下 *.elecanvs.json，跳过 node_modules/.git/dist。',
  },
  elecanvs_create: {
    category: 'change',
    description: '从模板创建新文档；目标必须不存在，不覆盖已有文件。',
  },
  elecanvs_apply_patch: {
    category: 'change',
    description: '原子应用 IR Patch。默认 dry-run；write=true 才落盘，ERC error 默认阻止写入。',
  },
  elecanvs_export: {
    category: 'change',
    description: '导出 BOM、接线表、WireViz、DXF 或 KiCad 网表；无 outPath 时返回文本。',
  },
  elecanvs_import: {
    category: 'change',
    description: '导入 KiCad/WireViz/QET；可选写盘。校验失败不写入。',
  },
  terminal_list: {
    category: 'terminal',
    description: '列出文档中的端子排。',
  },
  terminal_inspect: {
    category: 'terminal',
    description: '检查端子排孔位、接线、短接组与桥。',
  },
  terminal_check: {
    category: 'terminal',
    description: '校核端子排单侧接线、重压、CT、混合网络与桥问题。',
  },
  terminal_shorting: {
    category: 'terminal',
    description:
      '预览或写回端子短接：set 替换管理的内部短接片，add 增量，remove 取消指定组，clear 仅清管理的内部短接片。',
  },
  terminal_create: {
    category: 'terminal',
    description:
      '在已有文档中创建参数化端子排。默认 dry-run；write=true 才落盘，ERC error 默认阻止写入。',
  },
  terminal_configure: {
    category: 'terminal',
    description:
      '配置端子排孔位、节距、编号、类型和管理的内部短接片；缩容会保护已接线端口。默认 dry-run。',
  },
  terminal_append: {
    category: 'terminal',
    description: '向端子排追加 1–32 个孔位，保留接线并重排几何。默认 dry-run；write=true 才落盘。',
  },
  terminal_bridge: {
    category: 'terminal',
    description: '添加或移除端子排柜外侧跳线桥；add 幂等。默认 dry-run；write=true 才落盘。',
  },
  terminal_auto_renumber: {
    category: 'terminal',
    description: '按端子排配置重新生成端子编号并同步接线引用。默认 dry-run；write=true 才落盘。',
  },
  terminal_export: {
    category: 'terminal',
    description:
      '导出端子排 SVG / HTML / CSV / Markdown；无 outPath 返回文本，提供 outPath 时仍需 write=true 才写文件。',
  },
} as const

const domainTemplateKeys = DOMAIN_TEMPLATES.map((template) => template.key)
const exampleKeys: Array<{ key: TemplateKey; file: string; title: string }> = [
  { key: 'sample-10kv', file: '10kv-secondary.elecanvs.json', title: '10 kV 二次系统示例' },
  { key: 'sample-robotics', file: 'robotics-harness.elecanvs.json', title: '机器人线束示例' },
  { key: 'sample-cabinet', file: 'cabinet-wiring.elecanvs.json', title: '控制柜接线示例' },
]

function repositoryRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
}

function toolQuickReference() {
  const terminalReadOnly = new Set(['terminal_list', 'terminal_inspect', 'terminal_check'])
  const tools = Object.entries(TOOL_REFERENCE).map(([name, metadata]) => ({
    name,
    ...metadata,
    readOnlyHint: metadata.category === 'read' || terminalReadOnly.has(name),
  }))
  const counts = tools.reduce(
    (totals, tool) => ({ ...totals, [tool.category]: totals[tool.category] + 1 }),
    { read: 0, change: 0, terminal: 0 },
  )
  return {
    total: tools.length,
    counts,
    note: 'resources/prompts 提供上下文与工作流；执行查询和变更仍使用 tools/call。写入默认预览，write=true 才落盘。',
    tools,
  }
}

/** Register fixed, repository-backed resources. No user-controlled URI is ever used as a file path. */
export function registerElecanvsResources(server: McpServer): void {
  const templates = listTemplates().templates
  server.registerResource(
    '领域模板与示例索引',
    'elecanvs://templates',
    {
      description: `空白图、${domainTemplateKeys.length} 个领域模板与 3 个内置示例的目录；领域模板详情 URI 可直接读取。`,
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify({ templates }, null, 2),
          mimeType: 'application/json',
        },
      ],
    }),
  )
  for (const key of domainTemplateKeys) {
    const template = templates.find((candidate) => candidate.key === key)!
    server.registerResource(
      template.title,
      `elecanvs://templates/${key}`,
      { description: template.description, mimeType: 'application/json' },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            text: JSON.stringify(buildTemplate(key), null, 2),
            mimeType: 'application/json',
          },
        ],
      }),
    )
  }

  server.registerResource(
    '示例文件索引',
    'elecanvs://examples',
    {
      description:
        'examples/ 下可读取的真实 Elecanvs JSON 示例；发布包缺文件时回退到同源 IR 样本常量。',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(
            {
              examples: exampleKeys.map(({ key, file, title }) => ({
                key,
                title,
                file: `examples/${file}`,
                uri: `elecanvs://examples/${key.replace('sample-', '')}`,
              })),
            },
            null,
            2,
          ),
          mimeType: 'application/json',
        },
      ],
    }),
  )
  for (const example of exampleKeys) {
    server.registerResource(
      example.title,
      `elecanvs://examples/${example.key.replace('sample-', '')}`,
      {
        description: `真实文件 examples/${example.file} 的完整 IR 内容（仅允许此固定路径）。`,
        mimeType: 'application/json',
      },
      async (uri) => {
        let content: string
        try {
          content = await readFile(path.join(repositoryRoot(), 'examples', example.file), 'utf8')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          content = JSON.stringify(buildTemplate(example.key), null, 2)
        }
        return {
          contents: [{ uri: uri.href, text: content, mimeType: 'application/json' }],
        }
      },
    )
  }

  server.registerResource(
    'ERC 规则表',
    'elecanvs://erc/rules',
    {
      description: '@elecanvs/ir 的 ERC_RULE_CATALOG：稳定规则 id、问题码、默认严重级别与说明。',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(
            { source: '@elecanvs/ir ERC_RULE_CATALOG', rules: ERC_RULE_CATALOG },
            null,
            2,
          ),
          mimeType: 'application/json',
        },
      ],
    }),
  )
  server.registerResource(
    'ERC 规则包速查',
    'elecanvs://erc/rule-packs',
    {
      description: '@elecanvs/ir 的内置规则包：10kv、robot、general-cabinet。',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify({ source: '@elecanvs/ir RULE_PACKS', packs: RULE_PACKS }, null, 2),
          mimeType: 'application/json',
        },
      ],
    }),
  )
  server.registerResource(
    '22 个 MCP 工具速查',
    'elecanvs://tools',
    {
      description: '与 tools/list 同源的 22 个工具名称、分类、只读标记与简述。',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(toolQuickReference(), null, 2),
          mimeType: 'application/json',
        },
      ],
    }),
  )
}

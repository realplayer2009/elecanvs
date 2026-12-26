/** Pure, side-effect-free intent planning for the elecanvs assistant. */

export type WorkflowId =
  | 'summarize'
  | 'explain'
  | 'trace'
  | 'erc'
  | 'patch'
  | 'export'
  | 'import'
  | 'terminal'
  | 'clarify'
  | 'unsupported'

const WORKFLOW_LABELS: Record<WorkflowId, string> = {
  summarize: '摘要统计',
  explain: '元件解释',
  trace: '回路追踪',
  erc: 'ERC 校验',
  patch: 'Patch 修改',
  export: '导出',
  import: '导入',
  terminal: '端子排',
  clarify: '澄清',
  unsupported: '不支持的操作',
}

export interface WorkflowStep {
  tool: string
  purpose: string
  write?: boolean
}

export interface WorkflowPlan {
  id: WorkflowId
  steps: WorkflowStep[]
  requiresConfirmation: boolean
  missing?: string[]
  question?: string
  /**
   * Distinct workflows found in a composite instruction. Present only on the
   * `clarify` plan that asks the caller to split the request; the runtime
   * guard uses it to tell "several clear steps" apart from "unclear intent".
   */
  composite?: WorkflowId[]
}

export interface WorkflowContext {
  hasFile?: boolean
  fileName?: string
}

const ELECANVS_TOOLS = [
  'elecanvs_summary',
  'elecanvs_explain_device',
  'elecanvs_trace',
  'elecanvs_erc',
  'elecanvs_apply_patch',
  'elecanvs_export_bom',
  'elecanvs_export_wirelist',
  'elecanvs_export_wireviz',
  'elecanvs_export_dxf',
  'elecanvs_export_kicad_netlist',
  'elecanvs_terminal_strip',
  'elecanvs_import_wireviz',
  'elecanvs_import_qet',
  'elecanvs_import_kicad',
] as const

const TERMINAL_TOOLS = [
  'terminal_list',
  'terminal_inspect',
  'terminal_check',
  'terminal_create',
  'terminal_configure',
  'terminal_append',
  'terminal_bridge',
  'terminal_shorting',
  'terminal_auto_renumber',
  'terminal_export',
] as const

const PATH_PATTERN =
  /(?:[A-Za-z]:\\|\.?\.?[\\/])?[\w@.+()\-\u4e00-\u9fff]+(?:[\\/][\w@.+()\-\u4e00-\u9fff]+)*\.(?:elecanvs\.)?(?:json|qet|ya?ml|kicad_sch|net)\b/i

function has(text: string, pattern: RegExp): boolean {
  pattern.lastIndex = 0
  return pattern.test(text)
}

function withPath(plan: WorkflowPlan, text: string, context?: WorkflowContext): WorkflowPlan {
  if (context?.hasFile === false || (!context?.fileName && !PATH_PATTERN.test(text))) {
    return {
      ...plan,
      missing: ['path'],
      question:
        '请提供工作区内的 elecanvs JSON 文件路径（导入时也可提供 .qet / .kicad_sch / WireViz YAML 路径）。/ Please provide a workspace-relative elecanvs JSON path (or a .qet / .kicad_sch / WireViz YAML path for imports).',
    }
  }
  return plan
}

function summaryPlan(text: string): WorkflowPlan {
  const fileName = text.match(PATH_PATTERN)?.[0]
  return {
    id: 'summarize',
    steps: [
      {
        tool: 'elecanvs_summary',
        purpose: `读取电气图结构与统计：设备、导线、网络、线束数量${fileName ? `（${fileName}）` : ''}`,
      },
    ],
    requiresConfirmation: false,
  }
}

function explainPlan(): WorkflowPlan {
  return {
    id: 'explain',
    steps: [
      {
        tool: 'elecanvs_summary',
        purpose: '先确认目标设备 id / 位号及其引脚，避免猜测设备标识',
      },
      {
        tool: 'elecanvs_explain_device',
        purpose: '解释目标设备的引脚功能、电气类型及连接对端',
      },
    ],
    requiresConfirmation: false,
  }
}

function tracePlan(): WorkflowPlan {
  return {
    id: 'trace',
    steps: [
      {
        tool: 'elecanvs_summary',
        purpose: '确认起点、终点（如有）和对应设备位号',
      },
      {
        tool: 'elecanvs_trace',
        purpose: '追踪连通回路；提供 to 时计算起点到终点的电气通路',
      },
    ],
    requiresConfirmation: false,
  }
}

function ercPlan(): WorkflowPlan {
  return {
    id: 'erc',
    steps: [{ tool: 'elecanvs_erc', purpose: '执行确定性 ERC 规则检查并解释问题' }],
    requiresConfirmation: false,
  }
}

function patchPlan(): WorkflowPlan {
  return {
    id: 'patch',
    steps: [
      {
        tool: 'elecanvs_summary',
        purpose: '读取上下文，核对设备、引脚、线号及文件修订信息',
      },
      {
        tool: 'elecanvs_erc',
        purpose: '修改前执行基线 ERC，区分既有问题与本次变更引入的问题',
      },
      {
        tool: 'elecanvs_apply_patch',
        purpose: '以 write=false 预览结构化 Patch；Schema 错误或 ERC 阻塞时停止',
        write: false,
      },
      {
        tool: 'elecanvs_apply_patch',
        purpose: '展示 Diff、ERC 结果并取得用户明确确认后，以 write=true 应用同一 Patch',
        write: true,
      },
    ],
    requiresConfirmation: true,
  }
}

function exportPlan(text: string): WorkflowPlan {
  const tools: Array<{ tool: string; keyword: RegExp; purpose: string }> = [
    {
      tool: 'elecanvs_export_bom',
      keyword: /BOM|bom|物料|清单|元件表/i,
      purpose: '导出 BOM 物料清单 CSV',
    },
    {
      tool: 'elecanvs_export_wirelist',
      keyword: /接线表|线缆表|wire[ -]?list|pin[ -]?to[ -]?pin|CSV|csv/i,
      purpose: '导出 Pin-to-Pin 接线表 CSV',
    },
    {
      tool: 'elecanvs_export_wireviz',
      keyword: /wireviz/i,
      purpose: '导出 WireViz 线束 YAML',
    },
    {
      tool: 'elecanvs_export_dxf',
      keyword: /dxf|\bcad\b|autocad|librecad|中望/i,
      purpose: '导出 DXF R12 ASCII 图纸',
    },
    {
      tool: 'elecanvs_export_kicad_netlist',
      keyword: /kicad|网表|netlist|\.net\b/i,
      purpose: '导出 KiCad version E 网表（.net）',
    },
  ]
  const selected = tools.filter((item) => has(text, item.keyword))
  const explicitWireList = /接线表|线缆表|wire[ -]?list|pin[ -]?to[ -]?pin/i.test(text)
  const formats = selected.filter(
    (item) =>
      item.tool !== 'elecanvs_export_wirelist' ||
      explicitWireList ||
      !selected.some((candidate) => candidate.tool === 'elecanvs_export_bom'),
  )
  const chosen = formats.length > 0 ? formats : [tools[1]]
  return {
    id: 'export',
    steps: chosen.map(({ tool, purpose }) => ({ tool, purpose })),
    requiresConfirmation: false,
  }
}

function importPlan(text: string): WorkflowPlan {
  const tool = /QET|qet|qelectrotech/i.test(text)
    ? 'elecanvs_import_qet'
    : /kicad_sch|kicad/i.test(text)
      ? 'elecanvs_import_kicad'
      : 'elecanvs_import_wireviz'
  const sourceArg =
    tool === 'elecanvs_import_qet'
      ? 'qetPath'
      : tool === 'elecanvs_import_kicad'
        ? 'kicadPath'
        : 'yamlPath'
  return {
    id: 'import',
    steps: [
      {
        tool,
        purpose: `导入源文件（${sourceArg}）；提供 outPath 时写入新文件，写入前须经用户确认`,
      },
      {
        tool: 'elecanvs_erc',
        purpose: '对转换后的 elecanvs 文档执行 ERC；如指定 outPath，则检查落盘结果',
      },
    ],
    requiresConfirmation: /保存|写|写入|outPath|save|write/i.test(text),
  }
}

function terminalPlan(text: string): WorkflowPlan {
  const mutation =
    /新增|创建|添加|追加|配置|设置|短接|桥接|重编号|重新编号|删除|移除|改为|改成|换成|改名|重命名|修改|更新|清空|取消|调整|create|add|append|configure|set\b|bridge|jumper|renumber|remove|delete|rename|update|modify|clear|reset|cancel/i
  const steps: WorkflowStep[] = [
    { tool: 'terminal_list', purpose: '列出端子排，确认目标 strip 的 id / 位号' },
    { tool: 'terminal_check', purpose: '执行端子排专项校核，记录基线问题' },
  ]
  let requiresConfirmation = false
  let matched = false
  if (/短接|桥接|bridge|jumper|shorting/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_shorting',
      purpose:
        '预览短接组设定（write=false）：用 groups 或 text（如 "3 4 5; 20 21 22"）声明成组短接；取消时 action=remove 指定 groupIds 或 units',
      write: false,
    })
    steps.push({
      tool: 'terminal_shorting',
      purpose: '用户确认后应用相同的短接组变更（write=true）',
      write: true,
    })
    requiresConfirmation = true
  } else if (/配置|设置|configure|set\b/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_configure',
      purpose: '预览位数、孔数、方向、编号或类型配置（write=false）；blockedPorts 存在时停止',
      write: false,
    })
    steps.push({
      tool: 'terminal_configure',
      purpose: '用户确认后应用端子排配置（write=true）',
      write: true,
    })
    requiresConfirmation = true
  } else if (/追加|append/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_append',
      purpose: '预览追加端子（write=false），确认后以 write=true 写入',
      write: false,
    })
    steps.push({
      tool: 'terminal_append',
      purpose: '用户确认后追加端子（write=true）',
      write: true,
    })
    requiresConfirmation = true
  } else if (/重编号|重新编号|renumber/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_auto_renumber',
      purpose: '预览顺序重编号（write=false），确认后以 write=true 写入',
      write: false,
    })
    steps.push({
      tool: 'terminal_auto_renumber',
      purpose: '用户确认后重编号（write=true）',
      write: true,
    })
    requiresConfirmation = true
  } else if (/新增|创建|create/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_create',
      purpose: '预览创建 DIN 导轨端子排（write=false）；缺少 tag / unitCount 时先追问',
      write: false,
    })
    steps.push({
      tool: 'terminal_create',
      purpose: '用户确认后创建端子排（write=true）',
      write: true,
    })
    requiresConfirmation = true
  } else if (/导出|export/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_export',
      purpose: '导出指定端子排的 SVG / HTML / Markdown / CSV；outPath 缺失时先追问',
    })
  } else if (/检查|校核|check/i.test(text)) {
    matched = true
    // The baseline check above is the requested operation.
  } else if (/查看|详情|inspect/i.test(text)) {
    matched = true
    steps.push({
      tool: 'terminal_inspect',
      purpose: '查看指定端子排的柜内/柜外接线视图与短接片',
    })
  }
  if (!matched && mutation.test(text)) {
    // Unknown mutations must not be silently treated as read-only, and must not
    // be turned into a fabricated configure preview. Report them as unsupported.
    return {
      id: 'unsupported',
      steps: [],
      requiresConfirmation: false,
      question:
        '当前工具不支持这项端子排变更，未规划任何步骤，也不会猜测参数。支持：配置 / 追加 / 短接或桥接 / 重编号 / 创建 / 导出；只读：列表 / 查看 / 校核。请改用受支持的操作，或把需求拆成上述操作。/ Unsupported terminal mutation: no steps were planned. Supported: configure, append, shorting/bridge, renumber, create, export; read-only: list, inspect, check.',
    }
  }
  return { id: 'terminal', steps, requiresConfirmation }
}

// Keyword tables for classifyWorkflow; order matters (first match wins).
const TERMINAL_HINT = /端子排|端子|短接|桥接|terminal|jumper|shorting/i
const IMPORT_HINT = /导入|import|qet|qelectrotech/i
const EXPORT_HINT =
  /导出|export|BOM|bom|接线表|线缆表|wire[ -]?list|DXF|dxf|CAD|cad|CSV|csv|kicad|netlist|网表|\.net\b/i
const PATCH_HINT =
  /添加|新增|删除|移除|改线|改接|重命名|改名|修改|变更|设为|改为|更新|add|delete|remove|rename|rewire|modify|update|patch/i
const TRACE_HINT = /追踪|跟踪|回路|通路|连接关系|trace|circuit|connected|path from/i
const EXPLAIN_HINT = /解释|说明|引脚|针脚|功能|explain|pin\b|pins|pinout/i
const ERC_HINT = /ERC|erc|校验|检查|审查|规则|validate|check|audit|lint/i
const SUMMARY_HINT =
  /摘要|统计|总结|汇总|多少个|多少|数量|设备|导线线|网络|summary|summarize|count|how many|statistics|overview/i

/** Classify one clause (or the whole instruction) into a workflow, without path checks. */
function classifyWorkflow(input: string): WorkflowId | null {
  if (has(input, TERMINAL_HINT)) return 'terminal'
  if (
    has(input, IMPORT_HINT) ||
    (has(input, /wireviz|kicad/i) && !has(input, /导出|export|网表|netlist/i))
  ) {
    return 'import'
  }
  if (has(input, EXPORT_HINT)) return 'export'
  if (has(input, PATCH_HINT)) return 'patch'
  if (has(input, TRACE_HINT)) return 'trace'
  if (has(input, EXPLAIN_HINT)) return 'explain'
  if (has(input, ERC_HINT)) return 'erc'
  if (has(input, SUMMARY_HINT)) return 'summarize'
  return null
}

const CLAUSE_SEPARATOR =
  /[，,；;]\s*|\s*(?:然后|接着|随后|之后|最后|同时|并且|并|以及|再|\bthen\b|\band then\b|\band\b)\s*/i

/**
 * Split a multi-operation instruction into clauses and collect the distinct
 * workflows it asks for. Returns null when the instruction has a single intent.
 */
function detectCompositeIntents(input: string): WorkflowId[] | null {
  const clauses = input
    .split(CLAUSE_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean)
  if (clauses.length < 2) return null
  const workflows = new Set<WorkflowId>()
  for (const clause of clauses) {
    const workflow = classifyWorkflow(clause)
    if (workflow !== null) workflows.add(workflow)
  }
  return workflows.size >= 2 ? [...workflows] : null
}

/**
 * Classify a Chinese or English instruction into a deterministic tool workflow.
 * This function never invokes tools, reads files, or mutates its arguments.
 */
export function planWorkflow(text: string, context?: WorkflowContext): WorkflowPlan {
  const input = text.trim()
  if (!input) {
    return {
      id: 'clarify',
      steps: [],
      requiresConfirmation: false,
      question:
        '请说明你想对电气图做什么操作。/ Please describe the electrical diagram operation you want.',
    }
  }

  const composite = detectCompositeIntents(input)
  if (composite) {
    return {
      id: 'clarify',
      steps: [],
      requiresConfirmation: false,
      composite: [...composite],
      question: `检测到多个操作意图（${composite
        .map((id) => WORKFLOW_LABELS[id])
        .join(
          '、',
        )}）。请拆成多条指令逐项执行，或只保留其中一个操作后再试。/ Multiple operations detected (${composite.join(', ')}); please split them into separate requests or keep a single operation.`,
    }
  }

  let plan: WorkflowPlan
  switch (classifyWorkflow(input)) {
    case 'terminal':
      plan = terminalPlan(input)
      break
    case 'import':
      plan = importPlan(input)
      break
    case 'export':
      plan = exportPlan(input)
      break
    case 'patch':
      plan = patchPlan()
      break
    case 'trace':
      plan = tracePlan()
      break
    case 'explain':
      plan = explainPlan()
      break
    case 'erc':
      plan = ercPlan()
      break
    case 'summarize':
      plan = summaryPlan(input)
      break
    default:
      return {
        id: 'clarify',
        steps: [],
        requiresConfirmation: false,
        question:
          '我不确定你要执行哪类电气图操作。请说明目标文件，以及摘要、解释、追踪、ERC、Patch、导入导出或端子排任务。/ Please specify the file and whether you want a summary, explanation, trace, ERC check, patch, import/export, or terminal-strip operation.',
      }
  }
  if (plan.id === 'unsupported') return plan
  return withPath(plan, input, context)
}

/** All 24 tool names exposed by the main and terminal plugins (14 elecanvs + 10 terminal). */
export function listToolNames(): string[] {
  return [...ELECANVS_TOOLS, ...TERMINAL_TOOLS]
}

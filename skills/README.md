# elecanvs Agent Skills

面向 AI 电气工程师的中文 Agent Skills 套件。安装后，支持 `SKILL.md` 的 Agent 可用 elecanvs 的 IR、MCP 工具、dsh 工具和 CLI 完成电气接线图、原理图、机器人线束和端子排的读取、修改、ERC 审查与导入导出。

- 适用版本：elecanvs v0.8.0，MCP v1。
- 许可：MIT。
- 核心原则：IR 单一事实源；先读后写；预览补丁；原子写入；ERC 门禁；不编造工程事实。

## 目录

```text
skills/
├── README.md
├── elecanvs/
│   ├── SKILL.md
│   └── references/
│       ├── tools.md
│       ├── ir-and-patches.md
│       └── workflows.md
├── elecanvs-erc/
│   └── SKILL.md
├── elecanvs-bom/
│   └── SKILL.md
├── elecanvs-review/
│   └── SKILL.md
├── elecanvs-terminals/
│   └── SKILL.md
└── elecanvs-interchange/
    └── SKILL.md
└── eval/
    └── cases.json
```

| 技能                                                  | 何时触发                                                                     | 核心内容                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------- |
| [elecanvs](elecanvs/SKILL.md)                         | 接线图、电气原理图、线束图、端子排、BOM、线号、ERC、KiCad、WireViz、elecanvs | 主工作流、铁律、工具选择、常见配方、错误处理   |
| [elecanvs-erc](elecanvs-erc/SKILL.md)                 | ERC、电气规则检查、短路、悬空、CT 开路/未接地、线号重复、CAN 终端电阻、复核  | 分类、定位、最小修复、预览、写入、重跑闭环     |
| [elecanvs-bom](elecanvs-bom/SKILL.md)                 | BOM CSV、物料清单、采购分组、型号/规格/制造商、额定参数、选型字段审计        | 分组解读、字段核对、最小补丁、BOM 与 IR 一致性 |
| [elecanvs-review](elecanvs-review/SKILL.md)           | 审图、整体检查、修改后复核、导入后检查、跨页/端子/BOM 一致性                 | 只读审查矩阵、关键路径举证、变更对比、分级报告 |
| [elecanvs-terminals](elecanvs-terminals/SKILL.md)     | 端子排、短接片/组、DIN 导轨、接线卡、柜内/柜外、jumper、shorting bar         | 端子检查、短接设计/预览/写入、能力边界、导出   |
| [elecanvs-interchange](elecanvs-interchange/SKILL.md) | KiCad、WireViz、QET、DXF、BOM、接线表、网表、导入导出、互通                  | 格式选择、新文件导入导出、保真边界、复核       |

辅助资料：

- [工具速查](elecanvs/references/tools.md)：22 个 MCP 工具、24 个 dsh 工具与 CLI 对照。
- [IR 与补丁](elecanvs/references/ir-and-patches.md)：文档结构、完整补丁联合类型、真实示例、原子语义、ERC code。
- [端到端工作流](elecanvs/references/workflows.md)：基于仓库真实示例的操作配方。

## 安装

把每个**技能目录**复制或软链到所用 Agent 的 skills 目录。每个目录保留自己的 `SKILL.md` 与相对 `references/`，不要只复制单个文件。

Claude Code 示例：

```bash
mkdir -p ~/.claude/skills
ln -s /abs/elecanvs/skills/elecanvs ~/.claude/skills/elecanvs
ln -s /abs/elecanvs/skills/elecanvs-erc ~/.claude/skills/elecanvs-erc
ln -s /abs/elecanvs/skills/elecanvs-bom ~/.claude/skills/elecanvs-bom
ln -s /abs/elecanvs/skills/elecanvs-review ~/.claude/skills/elecanvs-review
ln -s /abs/elecanvs/skills/elecanvs-terminals ~/.claude/skills/elecanvs-terminals
ln -s /abs/elecanvs/skills/elecanvs-interchange ~/.claude/skills/elecanvs-interchange
```

Codex 示例：

```bash
mkdir -p ~/.codex/skills
cp -R /abs/elecanvs/skills/elecanvs ~/.codex/skills/
cp -R /abs/elecanvs/skills/elecanvs-erc ~/.codex/skills/
cp -R /abs/elecanvs/skills/elecanvs-bom ~/.codex/skills/
cp -R /abs/elecanvs/skills/elecanvs-review ~/.codex/skills/
cp -R /abs/elecanvs/skills/elecanvs-terminals ~/.codex/skills/
cp -R /abs/elecanvs/skills/elecanvs-interchange ~/.codex/skills/
```

DeepSeek Harness：把这些技能目录放入其 skills 目录，或按所用 DSH 版本的技能安装约定安装；本套件不假定特定 DSH 路径。安装后重启/刷新技能列表，确认 frontmatter 的 `name` 被识别。

其他支持 `SKILL.md` 的客户端：使用该客户端约定的 skills 目录，保持目录名与 frontmatter `name` 一致。安装后用“列出可用技能”或让 Agent 复述 `elecanvs` 的触发词验证。

### 安装工具运行时

技能是操作说明，不包含 elecanvs 可执行程序。按项目实际发布方式安装 MCP CLI 或挂载 dsh 插件；MCP stdio 客户端配置示例：

```json
{
  "command": "elecanvs-mcp",
  "args": ["stdio", "--root", "/abs/project"]
}
```

若 Agent 使用 MCP 之外的工具，可把 `elecanvs-mcp cli` 作为命令行驱动；dsh 用户需已挂载 elecanvs 插件。不要为了运行技能在未授权项目中安装依赖或执行脚本。

## 三种驱动如何选

| 需求                                          | 优先驱动           | 理由                                       |
| --------------------------------------------- | ------------------ | ------------------------------------------ |
| 通用 MCP Agent、脚本化标准工具面              | MCP stdio/HTTP/CLI | 22 个工具契约统一，路径边界与只读模式清晰  |
| 完整端子排创建/配置/追加/桥接/重编号/渲染导出 | dsh 插件           | 10 个 `terminal_*` 工具；MCP v1 不具备这些 |
| 可视化编辑、扩展符号安装、层次化 KiCad 多选   | elecanvs 编辑器    | 适合人工复核符号、页层级、布局和端子参数   |
| CI/批处理                                     | CLI                | JSON 输出、退出码明确，可编排预览与写入    |

MCP 的 `apply_patch` 默认只预览；写操作显式 `write:true` 或给 `outPath`。有 ERC error 默认拒绝写入，除非明确 `allowErcErrors:true`。dsh 写回要求最新 `expectedHash`。两者都不能绕过路径/只读边界。

## 最小示例流程

目标：在 10kV 示例图中把 `w2` 的线号从 `101A` 改为 `101A-1`，仅用于演示；实际线号由工程师确认。

1. 发现与读图：

```bash
elecanvs-mcp cli list examples --root /abs/project
elecanvs-mcp cli summary examples/10kv-secondary.elecanvs.json --root /abs/project
elecanvs-mcp cli validate examples/10kv-secondary.elecanvs.json --root /abs/project
```

2. 确认 `w2`、`dev_s1`、`dev_yc` 及线号占用；示例已有预置 ERC 告警，先记录基线。
3. 将下面内容保存到项目外的临时 `ops.json`：

```json
[{ "op": "rename_wire_label", "id": "w2", "label": "101A-1" }]
```

4. 预览：

```bash
elecanvs-mcp cli patch examples/10kv-secondary.elecanvs.json --ops /abs/ops.json --root /abs/project
```

5. 向用户展示 diff 和 ERC 计数，确认后使用最新 hash/revision 加 `--write`；dsh 则调用 `elecanvs_apply_patch(write:true,expectedHash:...)`。
6. 重跑 `validate` + `erc`，必要时 trace `dev_s1.14 → dev_yc.A1`；汇报改动、路径、剩余告警。

## 使用约定

- 主技能负责通用闭环；专项技能负责更深入的审查/操作。Agent 可同时加载主技能与专项技能。
- 工具调用失败时先读结构化 `issues`/`suggestion`，不要盲目重试。
- 所有工程值（线号、位号、接地、电阻、线径、标准）来自用户/真实文档，不来自猜测。
- 导出优先写新文件；覆盖、删除、清空短接、放行 ERC error 都需要用户确认。
- 本套件不构成电气安全审查或施工许可。

## 触发与步骤评测

评测集位于 [eval/cases.json](eval/cases.json)，当前 48 条：36 条正例、12 条负例，6 个技能各有 6 条正例。每条包含用户提示、期望技能、期望步骤、期望工具序列、难度与类别。

```bash
pnpm run skills:eval
node --test scripts/eval-skills.test.mjs
node scripts/eval-skills.mjs --json
```

默认模式完全离线，校验数据契约、技能覆盖、工具名来源与步骤顺序。可选 `--live` 使用真实 dsh headless 模型做路由回归，但只读取模型自报计划，不执行工具。口径与限制见 [Skills 评测说明](../docs/SKILLS_EVAL.md)。

## 维护约定

工具面、IR 或规则变化时，至少同步：

| 变化                         | 必须更新                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------ |
| MCP 工具增删/参数变化        | `elecanvs/references/tools.md`、主技能工具地图/错误表、相关专项技能            |
| dsh 工具变化                 | 同上；特别核对 MCP/dsh 能力差异表                                              |
| CLI 命令/参数变化            | `elecanvs/references/tools.md`、主技能与 README 示例                           |
| `PatchOperation`/IR 字段变化 | `elecanvs/references/ir-and-patches.md`、相关配方                              |
| ERC code/severity/逻辑变化   | `elecanvs/references/ir-and-patches.md`、`elecanvs-erc/SKILL.md`、主技能错误表 |
| 短接/端子规则变化            | `elecanvs-terminals/SKILL.md`、`tools.md`、IR 参考                             |
| 导入导出保真边界变化         | `elecanvs-interchange/SKILL.md`、`tools.md`                                    |
| 示例 id/字段变化             | IR 参考、workflows、README 最小流程                                            |

维护时以源码与 `docs/` 为准：`packages/ir/src/types.ts`、`patch.ts`、`erc/registry.ts`，`packages/dsh-plugin/src/index.ts`，`packages/terminal-plugin/src/dsh.ts`，MCP 工具定义，以及 `docs/FIDELITY.md`、`docs/KICAD_INTEROP.md`、`docs/SYMBOL_IMPORT.md`、`docs/PROJECT_FORMAT.md`。

修改后检查：frontmatter 可解析、相对链接存在、工具名精确、示例 id 来自真实样例、CLI 命令可对照、每个技能有验证清单。不要引用尚未发布的文件或编造 DSH 安装路径。

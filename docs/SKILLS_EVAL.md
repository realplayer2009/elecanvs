# Skills 触发与步骤评测

本文件说明 elecanvs Agent Skills 的离线评测集、校验脚本、统计口径与已知限制。评测集覆盖 6 个技能：`elecanvs`、`elecanvs-erc`、`elecanvs-terminals`、`elecanvs-interchange`、`elecanvs-bom`、`elecanvs-review`。

## 运行

```bash
pnpm run skills:eval
node --test scripts/eval-skills.test.mjs
node scripts/eval-skills.mjs --json
```

默认模式只读取仓库文件，不访问网络、不调用模型、不修改图纸。脚本使用 Node 标准库，无新增依赖。退出码为 0 表示静态校验全部通过，非 0 表示存在数据或文档一致性问题。

可选真实模型路由回归：

```bash
node scripts/eval-skills.mjs --live
node scripts/eval-skills.mjs --live --live-limit 6 --timeout 180000
```

`--live` 需要本机存在可执行的 `pnpm dsh`、已配置可用模型的 headless profile，以及已构建的 elecanvs dsh 插件。默认 dsh 源码仓库为 `/Users/han24-m5air/gitw/deepseek-harness`，可用 `DSH_REPO` 覆盖。该模式逐条要求模型只返回 `selectedSkill` 与 `toolSequence`，不执行计划中的工具。

## 数据集

文件：[skills/eval/cases.json](../skills/eval/cases.json)。

| 字段                   | 含义                                                  |
| ---------------------- | ----------------------------------------------------- |
| `id`                   | 稳定且唯一的 kebab-case 用例 ID                       |
| `prompt`               | 用户输入，中英文混合                                  |
| `expectedSkill`        | 应触发的技能名；`null` 表示不应触发任何 elecanvs 技能 |
| `expectedBehavior`     | `act` 执行、`clarify` 先澄清、`decline` 说明超出范围  |
| `expectedSteps`        | 自然语言步骤，按执行顺序描述                          |
| `expectedTools`        | 精确工具序列；负例为空数组                            |
| `difficulty`           | `easy` / `medium` / `hard`                            |
| `category`             | 场景类别                                              |
| `requiresConfirmation` | 是否涉及需用户确认的写入或破坏性操作                  |
| `notes`                | 用例设计说明                                          |

当前统计：

| 指标                 |         数值 |
| -------------------- | -----------: |
| 总用例               |           48 |
| 正例                 |           36 |
| 负例                 |           12 |
| 每技能正例           |            6 |
| easy / medium / hard | 16 / 22 / 10 |

覆盖范围包括通用读图/追踪/新建/补丁/符号搜索、ERC 规则与修复、端子检查/短接/创建/导出、WireViz/QET/KiCad/DXF 互通、BOM 导出/分组/字段审计/选型补全，以及整体审图/变更复核/跨页/导入后检查。负例覆盖闲聊、无关领域、信息不足、缩写或关键词歧义。

## 校验规则

静态评测执行以下确定性检查：

1. 数据集至少 30 条，ID 与 prompt 唯一，字段形状合法。
2. `expectedSkill` 必须是已注册的 SKILL.md frontmatter `name` 或 `null`。
3. 每个技能至少 5 条正例，负例至少 8 条。
4. 正例必须声明期望工具；负例不得声明或引用 elecanvs/terminal 工具。
5. 工具名必须存在于 `docs/MCP.md`、`skills/elecanvs/references/tools.md` 或技能文档中，并与用例对应技能或其共享参考文档一致。
6. `expectedSteps` 中提取出的工具顺序必须与 `expectedTools` 完全一致。
7. 对支持 `write` 的补丁/端子工具，`write:true` 步骤之前必须有同工具的 `write:false` 预览，且用例必须要求确认。

脚本从 6 个 SKILL.md 与共享参考文档中识别出 31 个真实工具名（MCP 与 dsh 工具名的并集）。

## 统计口径

- **静态通过率**：通过全部上述校验的用例数 / 总用例数。它衡量评测集与技能文档是否自洽，不衡量模型能力。
- **live 触发准确率**：模型返回的 `selectedSkill` 与 `expectedSkill` 一致的用例数 / live 运行用例数。`null` 也是有效期望值。
- **live 步骤一致率**：触发正确且模型返回的 `toolSequence` 与 `expectedTools` 顺序完全一致的用例数 / live 运行用例数。
- **写入门禁**：静态校验只检查预览/确认顺序；不会执行 `write:true`，也不会验证真实哈希、ERC 返回或文件结果。

## 已知限制

- 默认静态模式不调用模型，因此不能证明真实 Agent 会加载或触发正确技能。
- 步骤一致性基于工具名和文档文本，不理解自然语言中的所有语义；新增用例应同时写清 `expectedSteps` 与 `expectedTools`。
- `--live` 使用模型自报的路由和计划，不观察真实技能加载器，也不执行工具；它适合回归提示词/路由变化，不能替代真实工具 E2E。
- 工程正确性仍需人工确认。ERC 通过、BOM 一致或模型计划正确，都不等于符合全部电气规范或可安全送电。

# 黄金任务集与离线评测

`eval/golden-tasks/` 是 Elecanvs 的可执行任务规范。它把「读图、诊断、追踪、导出、补丁写入、端子操作」从提示词示例升级为有起始文档、确定性 oracle 和验收断言的回归资产。

本期门禁只依赖 Node 与仓库已构建的 `@elecanvs/ir`、`@elecanvs/terminal-plugin`，不访问网络、不调用真实模型、不启动编辑器。

## 任务集规模

| 维度                              |        数量 |
| --------------------------------- | ----------: |
| 黄金任务总数                      |          38 |
| 离线确定性门禁任务                |          36 |
| 真实模型任务（非阻塞）            |           2 |
| 起始 fixture                      |           5 |
| 只读 / 诊断 / 追踪 / 导出         |     各 6 条 |
| 补丁写入 / 端子操作               |     各 6 条 |
| 难度 easy / medium / hard（离线） | 10 / 18 / 8 |

离线任务覆盖：

- **inspect**：文档摘要、设备说明、图纸顺序、线束、端子容量、负例完整性。
- **diagnose**：通用 ERC、端子单侧接线、CAN 终止、悬空端口、网表连通性、两类校核分离计数。
- **trace**：电源到负载、端子同片穿越、CAN_H/CAN_L、端子排路径、未知设备空结果。
- **export**：BOM、接线表、WireViz YAML、端子计划表、按页导出、网表文本。
- **patch-write**：重命名、元数据更新、新增/删除导线、文档版本、原子回滚；全部遵循预览→写入→复核。
- **terminal**：扩位、追加、短接组设定/清空、跳线桥、已接线缩容拒绝。

两条 `requiresModel: true` 任务只保存提示词与评分量规，用于后续模型跑分；它们不参与阻塞门禁。

## 目录

```text
eval/golden-tasks/
├── tasks.json                 # 38 条任务与断言
└── fixtures/
    ├── control-loop.json      # 24V 控制回路，4 设备 / 6 导线
    ├── terminal-bank.json     # 六位端子排，含单侧接线
    ├── robot-harness.json     # 三端 CAN 网络与 H-CAN 线束
    ├── multi-sheet.json       # 双页图纸与跨页引用
    └── invalid-endpoint.json  # schema 合法但完整性失败的负例
scripts/
├── eval-golden-tasks.mjs      # 结构校验、oracle、报告
└── eval-golden-tasks.test.mjs # node:test 单测
```

## 任务契约

每条任务至少包含：

| 字段            | 含义                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| `id`            | 全库唯一的小写 kebab-case                                                |
| `category`      | `inspect` / `diagnose` / `trace` / `export` / `patch-write` / `terminal` |
| `difficulty`    | `easy` / `medium` / `hard`                                               |
| `prompt`        | 可直接交给 Agent 的自然语言任务                                          |
| `fixture`       | 相对于 `eval/golden-tasks/` 的起始 JSON 文档                             |
| `fixtureValid`  | 起始文档的**完整性**期望值；负例可为 `false`                             |
| `requiresModel` | 是否需要真实模型；离线门禁任务必须为 `false`                             |
| `workflow`      | 预期步骤；写路径固定为 `preview → write → review`                        |
| `oracle`        | 确定性操作，例如 `read`、`patch`、`terminalConfigure`                    |
| `assertions`    | 可离线判定的验收断言数组                                                 |

模型任务还必须包含 `modelScoring: "non-blocking"`、`modelRubric`，且只能使用 `modelReview` 断言。

### 写路径安全语义

- `patch` 默认调用 `applyPatchAtomic`：预览不得修改输入；任一步失败时整批回滚。
- `terminalConfigure`、`terminalAppend`、`terminalShorting`、`terminalBridge` 在评测器内对副本执行，并用 SHA-256 验证输入 fixture 哈希不变。
- 写路径任务必须同时检查结果、`validateDocument` / 完整性与必要的 ERC 或端子校核。
- `hashUnchangedFromPreview` 用于拒绝写入或原子回滚场景，确保最终文档与预览输入一致。

## 断言类型

| 断言                                                    | 判定对象                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| `validate` / `integrity`                                | schema 与引用完整性                                         |
| `summary` / `document`                                  | 文档摘要、标题、revision 等字段子集                         |
| `device` / `wire` / `harness` / `sheet`                 | 指定实体字段子集                                            |
| `text`                                                  | BOM、接线表、WireViz、端子表、设备说明、网表文本及 CSV 行数 |
| `erc` / `terminalCheck`                                 | 错误/警告/提示数量、问题 code、端子号                       |
| `trace`                                                 | 可达设备、导线、网络数量与集合                              |
| `terminalView` / `terminalSchedule` / `terminalHasPort` | 端子容量、占用、桥接、端口存在性                            |
| `netlistSummary`                                        | 网表网络数与悬空端口数                                      |
| `patchResult` / `terminalResult`                        | 成功状态、applied 数、错误数、阻断端口数                    |
| `hashUnchanged` / `hashUnchangedFromPreview`            | 预览与写入前后文档哈希                                      |

断言采用确定性比较，不使用模糊匹配、模型裁判或时间窗口。

## 运行

先构建 IR 与端子包（CI 已在完整 Build 步骤完成）：

```bash
pnpm --filter @elecanvs/ir build
pnpm --filter @elecanvs/terminal-plugin build
```

运行单测与离线评测：

```bash
node --test scripts/eval-golden-tasks.test.mjs
node scripts/eval-golden-tasks.mjs
```

生成 JSON / Markdown 报告：

```bash
node scripts/eval-golden-tasks.mjs \
  --output-dir /tmp/elecanvs-golden-tasks-report
```

输出：

- `/tmp/elecanvs-golden-tasks-report/golden-tasks-report.json`
- `/tmp/elecanvs-golden-tasks-report/golden-tasks-report.md`

结构错误、fixture 缺失、任一离线断言失败都会以非零退出。模型任务只出现在报告的 `skipped-model-non-blocking` 状态，不影响退出码。

## CI 接入

`.github/workflows/ci.yml` 在 Build 后增加 **Golden tasks offline gate**：

1. 运行 `node --test scripts/eval-golden-tasks.test.mjs`；
2. 运行离线评测并将报告写入 `${RUNNER_TEMP}/elecanvs-golden-tasks`。

该步骤不新增 npm 依赖，也不改变现有 Build、Typecheck、Test、Coverage、Performance 门禁。

## 新增任务

1. 在 `fixtures/` 添加最小起始文档；优先复用现有 fixture。
2. 在 `tasks.json` 增加唯一 `id`，选择分类与难度。
3. 写路径必须使用原子 patch 或端子引擎，并包含 `hashUnchanged`。
4. 断言应覆盖结果与安全性，不要只检查调用是否抛错。
5. 运行单测、评测脚本和 Prettier 检查。
6. 若任务需要真实模型，显式设置 `requiresModel: true` 与 `modelScoring: "non-blocking"`，不得放入阻塞门禁。

## 计划先行：MCP 黄金任务契约

本期不修改 `packages/mcp-server/**`。下一阶段可将同一任务集扩展到 MCP 传输层，建议契约如下：

```json
{
  "id": "mcp-preview-write-review",
  "transport": "mcp-stdio",
  "toolMap": {
    "read": "elecanvs_read_document",
    "preview": "elecanvs_apply_patch",
    "write": "elecanvs_apply_patch",
    "review": "elecanvs_validate_document"
  },
  "sandboxFixture": "fixtures/control-loop.json",
  "expectedHash": "required",
  "writeApproval": "explicit",
  "sideEffects": ["preview-none", "write-one-file", "review-read-only"]
}
```

MCP runner 应把 fixture 复制到临时 `--root` 沙箱，通过 stdio 或 HTTP 启动服务器，记录工具调用序列，并验证：

- 默认 `apply_patch` 只返回 diff，文件 hash 不变；
- `write: true` 才落盘，且只修改授权 fixture；
- `expectedHash` 不匹配时拒绝写入；
- 写入后重新执行 schema、完整性、ERC 与必要的端子校核；
- 只读任务在 `--read-only` 下完成且不改变文件；
- stdio / HTTP 的确定性传输契约进入门禁，真实模型跑分继续单独报告。

这样 M8 的「任务集 + 离线 oracle + CI」可以先稳定运行，再在不放松写路径安全语义的前提下接入 MCP。

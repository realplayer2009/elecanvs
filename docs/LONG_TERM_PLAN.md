# elecanvs 长期执行计划（v0.9 → v1.x）

> 依据：[README](../README.md)「路线图：不止是优化」的 T1–T7 主题与 [ROADMAP.md](ROADMAP.md) 的里程碑；本文把它们落成**执行顺序、任务拆解、验收标准与工作节奏**。
> 基线：v0.8.0（2026-12-26） · 维护方式：每个 minor 版本发布时回顾一次
> 配套：[ROADMAP.md](ROADMAP.md)（做什么、为什么、怎么算完成） · [MCP.md](MCP.md) · [OPTIMIZATION_PLAN.md](OPTIMIZATION_PLAN.md)（性能优化）

---

## 1. 目标与判定

**北极星**：让 AI 电气工程师能独立交付一张接线图——读得懂、改得对、查得出、交得掉；人只负责给目标和拍板。

每个版本发布时回答三个问题：

1. 新用户从 clone 到「通过 ERC 的图 + 导出 BOM / 接线表」需要几次人工干预？（v0.9 先测基线，v1.0 目标 ≤ 1 次）
2. 只看文档与 Skills、不看源码，AI 能否完成一次正确改图？（黄金任务通过率，v1.0 ≥ 90%）
3. 外部贡献者能否 1 小时内跑通测试并提交 PR？

---

## 2. 起点（v0.8.0）与差距

| 维度     | 已有                                                                                                                          | 缺口（下一步）                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| IR 内核  | `ElecanvsDocument`、校验、ERC、追踪、原子 Patch、BOM / 接线表 / WireViz / KiCad 网表 / DXF、领域模板                          | 公开 JSON Schema、真实迁移样例、可配置规则包、电缆 / 屏蔽 / 双绞建模 |
| 编辑器   | 7 面板、105 符号 + 2 扩展包、11 模板、多页、端子排、继电器组、版本历史、桌面文档图纸库（0.8.0）                               | 审阅批注、变更集                                                     |
| dsh 插件 | 24 工具 + 右侧栏 + 写审批                                                                                                     | 与 MCP 能力对齐（MCP 追平）                                          |
| MCP      | 16 工具（8 读 + 4 变更 / 交付 + 4 端子）、stdio / HTTP / CLI、root 沙箱、只读、token                                          | 端子 6 工具、resources / prompts、写审批、审计日志、速率限制         |
| Skills   | 4 个                                                                                                                          | 评测集（触发 / 步骤）、更多技能                                      |
| 分发     | 源码构建、独立服务、macOS / Windows 桌面包                                                                                    | npm、Docker、一条命令安装、自动更新 / 签名                           |
| 治理     | CHANGELOG、release:check、发布流程、RFC 流程与模板、[兼容性政策](COMPATIBILITY.md)、[Good First Issues](GOOD_FIRST_ISSUES.md) | 治理机制常态运转、贡献者名单                                         |

---

## 3. 发布节奏（一版一主题）

| 版本   | 主主题                     | 核心交付                                                                                                      | 退出标准                                           |
| ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| v0.8.x | 基线收口                   | 把工作区里 MCP server / Skills / ROADMAP / README 的改动提交并跑绿全部门禁                                    | CI + E2E + Release 绿；`main` 干净                 |
| v0.9   | T1 驱动层                  | MCP 端子 6 工具（16→22）、resources / prompts、写审批分级、Skills 评测 ≥ 30、5 客户端认证                     | 任一 MCP 客户端按 README 配置后独立走完 7 步闭环   |
| v1.0   | T2 / T3 / T4 / T6 工程可用 | JSON Schema + 规则包；Change Set + 审阅 / 审批记录 + 交付包；黄金任务 ≥ 30 进 CI；npm / Docker / 一条命令安装 | 外部团队不看源码能接入、使用、升级；审阅回滚有记录 |
| v1.1+  | T5 / T7 生态               | KiCad 往返、PDF / Excel、插件 SDK、符号市场、桌面自动更新 / 签名、团队协作、RFC 治理                          | 生态机制常态运转                                   |

约束：**一个版本只开一个主主题 + 最多一个辅主题**；不为了凑版本号拆任务。

---

## 4. v0.9（下一阶段）任务拆解

| 编号  | 任务                                                                                                 | 依赖  | 规模 | 验收                                                                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------------- | ----- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| L0    | 基线收口：提交 MCP / Skills / ROADMAP / README 的未提交改动并全量验证                                | —     | S    | `pnpm run verify`、`docs:verify`、`release:check`、E2E 门禁通过；无未提交改动                                                                   |
| ✅ L1 | MCP 端子能力补齐：`terminal_create` / `configure` / `append` / `bridge` / `auto_renumber` / `export` | L0    | L    | 与 dsh `terminal_*` 语义对齐（同一套 fixture 对比）；16 → 22 工具；`tools/list` 快照锁定                                                        |
| ✅ L2 | MCP resources / prompts：模板、示例、ERC 规则表、工具速查                                            | L1    | M    | 客户端可列出并读取；不必把整份文档塞进上下文                                                                                                    |
| ✅ L3 | 写操作分级与审批：read-only → 预览 → 写入 → 破坏性；elicitation 或本地审批文件 / 钩子 + 审计日志     | L1    | M    | **已实现**：四级风险 + 本地审批文件 / hook + JSONL 审计；只读零写入、拒绝 hash 不变；[MCP_APPROVAL.md](MCP_APPROVAL.md)；未做 elicitation       |
| ✅ L4 | Skills 评测：≥ 30 条触发用例（该 / 不该触发）+ 步骤正确性检查                                        | L0    | M    | 核心技能触发准确率 ≥ 90%；评测报告入 docs                                                                                                       |
| ✅ L5 | 客户端认证矩阵：5 客户端 × 7 步剧本                                                                  | L1–L3 | M    | **已实现**：协议 stdio/HTTP 14/14；[CLIENT_MATRIX.md](CLIENT_MATRIX.md) + `.json`；5 客户端 GUI 未实测                                          |
| ✅ L6 | 一条命令接入：npm 预发布 + `elecanvs-mcp init` 生成客户端配置                                        | L0    | M    | **已实现**：5 客户端 stdio/HTTP 配置生成，默认只打印、显式 `--out` 防覆盖；npm `next` 预发布工作流与文档完成；未实际上传 npm，客户端 GUI 未实测 |
| L7    | v0.9 收口与发布                                                                                      | L1–L6 | S    | 版本 / 文档 / CHANGELOG 更新，门禁绿，tag + Release                                                                                             |
| ✅ L8 | 传输加固：HTTP 请求体上限、速率限制、Unix socket / stdio 代理、结构化审计日志                        | L1    | S    | **已实现**：1 MiB 上限 → 413、令牌桶限流 → 429 + Retry-After、审计可查每次写入；stdio 直接运行，未做 Unix socket 代理                           |

---

## 5. v1.0 任务拆解

| 编号   | 任务                                                                                            | 依赖  | 规模 | 验收                                                                                                                                                                                                             |
| ------ | ----------------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅ M1  | 公开 `ElecanvsDocument` JSON Schema，与 `validateDocument` 双向一致                             | —     | M    | schema 测试双向通过                                                                                                                                                                                              |
| ✅ M2  | 迁移框架真实样例 + 兼容声明                                                                     | M1    | S    | 迁移步骤 + 往返测试                                                                                                                                                                                              |
| ✅ M3  | 规则包：ERC 严重级别按项目配置 + 三套预设（10 kV / 机器人 / 通用柜）+ 正反例 fixture            | —     | L    | 已实现，见 [RULE_PACKS.md](RULE_PACKS.md)；规则可配置、可复现；每条有文档与 fixture                                                                                                                              |
| ✅ M4  | 线束 / 电缆建模：多芯、屏蔽 / 双绞、线色线径长度、接插件对应、线束分支标签，联动 BOM 与导入导出 | M3    | L    | 字段进入示例、导入导出、编辑器与 Skills；perf gate 通过                                                                                                                                                          |
| ✅ M5  | 变更集（Change Set）+ 审阅批注 + 审批记录                                                       | M1    | L    | **已实现**：见 [CHANGE_SETS.md](CHANGE_SETS.md)；状态机 / 批注 / 审批 / 合并回滚 hash 校验 / JSON+Markdown 稳定导出；347 条 IR 测试通过                                                                          |
| ✅ M6  | 交付包：图纸 PDF / SVG + BOM + 接线表 + 端子卡 + 网表 + manifest，固定 date 可复现              | M5    | M    | **已实现**：见 [DELIVERY.md](DELIVERY.md)；`deliveryPackage.ts` + `schematicSvg.ts` + `pnpm run delivery:export`，19 测试；同输入同 date 同字节                                                                  |
| ✅ M7  | npm 发布全部 `@elecanvs/*` + `create-elecanvs`；Docker 镜像；一条命令安装                       | —     | M    | **已实现**：npm 发布元数据 / `publish:check`、`create-elecanvs` 脚手架、`Dockerfile` 与发布工作流（[DISTRIBUTION.md](DISTRIBUTION.md)）；npm 实际发布待维护者确认，Docker 构建未在本机执行                       |
| ✅ M8  | 黄金任务集 ≥ 30 + CI `ai:eval`；计划先行扩展到 MCP；可解释修改                                  | M5    | L    | **已实现**：38 条黄金任务（36 离线门禁 + 2 模型）、`eval-golden-tasks.mjs`、CI 接入，见 [GOLDEN_TASKS.md](GOLDEN_TASKS.md)                                                                                       |
| ✅ M10 | 标准与代号：IEC 81346 / GB/T 5094 代号体系、IEC 61082 图纸规范、线圈-触点与跨页引用自动生成     | M1    | M    | **已实现**：见 [DESIGNATION.md](DESIGNATION.md)；`designation.ts` 16 测试 + IEC 跨页互引示例；IEC 61082 为轻量检查                                                                                               |
| ✅ M11 | 设备模板资产：微机保护 / 变频器 / 伺服 / 接插件模板；社区符号包索引（并入 E5）                  | M3    | M    | 模板进入编辑器模板库，逐个 `validateDocument` 通过；索引可校验                                                                                                                                                   |
| ✅ M12 | 防幻觉护栏 + 模型矩阵 E2E：id / 位号 / 线号必须来自工具返回并附 evidence；2–3 个模型写路径评测  | ✅ M8 | M    | **已实现**：evidenceGuard + workflowGuard 接入（151 绿）+ MCP 写工具接线（7 工具、HTTP 共享 evidence、2 测试）；真实模型写路径 E2E PASS（deepseek-flash，2026-12-26，headless 临时 auto-approval 应答）；v4-pro / glm-5.2 未配置未执行 |
| ✅ M13 | 分支、基线与合并：版本历史 → 基线 + 变更集 + 合并；Git 友好的语义 diff                          | M5    | M    | **已实现**：见 [BRANCHING.md](BRANCHING.md)；`branching.ts` 13 测试；无 UI / 远端同步                                                                                                                            |
| ✅ M9  | v1.0 收口发布                                                                                   | M1–M8 | S    | **已实现**：1.0.0 SemVer 承诺（[COMPATIBILITY.md](COMPATIBILITY.md)）、中英文文档同步、tag `v1.0.0` + Release                                                                                                    |

---

## 6. v1.1+ 任务拆解（生态）

| 编号   | 任务                                                                                  | 依赖  | 规模 | 验收                                                                                                                                                                                                       |
| ------ | ------------------------------------------------------------------------------------- | ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅ E1  | KiCad 往返：原理图导出、bus / 层次化边界补齐                                          | —     | L    | **已实现**：`exportKicadSchematic`（多页层次、确定性 UUID、bus/bus_entry/text/no_connect 几何往返、PowerBus），importers 63 测试，[KICAD_INTEROP.md](KICAD_INTEROP.md)                                     |
| ✅ E2  | PDF / Excel BOM 双向、SVG 导出、可配置接线卡模板                                      | —     | M    | **已实现**：零依赖 BOM XLSX 双向（`exportBomXlsx` / `parseBomXlsx` / `applyBomWorkbook`）、逐页 SVG、可配置 CSV/Markdown/SVG 接线卡模板，27 测试，[INTEROP_EXPORT.md](INTEROP_EXPORT.md)；PDF 仅导出不编辑 |
| ✅ E3  | EPLAN / AutoCAD Electrical 开放格式交换 + 厂商 CSV 导入                               | E1    | M    | **已实现**：EPLAN 开放子集 XML/CSV、AutoCAD Electrical 元件/线号 CSV、厂商 CSV 列映射与容错，35 测试 + fixture，[EPLAN_EXCHANGE.md](EPLAN_EXCHANGE.md)（非官方兼容）                                       |
| ✅ E4  | 插件 SDK + 外部示例                                                                   | —     | L    | **已实现**：`@elecanvs/plugin-sdk`（manifest 校验 / SemVer / definePlugin / loadPlugin / 三类扩展点）、`examples/plugins/` 外部示例，[PLUGIN_SDK.md](PLUGIN_SDK.md)                                        |
| ✅ E5  | 符号与模板市场：索引、校验、一键安装                                                  | E4    | M    | **已实现**：`@elecanvs/symbols/marketplace` 索引/包校验、SHA-256、纯函数安装，11 测试，[MARKETPLACE.md](MARKETPLACE.md)                                                                                    |
| ✅ E6  | 桌面自动更新 + macOS 公证 / Windows 签名 + 摆脱对系统 Node 的依赖                     | —     | L    | **基础能力完成**：`--bundle-node` 内置 Node、`update-manifest.json` + `check-update.mjs`、`sign-desktop.mjs`（默认 dry-run）；真实公证/签名待发布者凭据，见 [DESKTOP_UPDATE.md](DESKTOP_UPDATE.md)         |
| ✅ E7  | 常驻服务：systemd / launchd 模板、审计日志、token 轮换                                | —     | M    | **已实现**：systemd/launchd 模板 + `install-service.mjs`、`elecanvs-mcp audit`、`rotate-token` 原子轮换/宽限期，[SERVICE.md](SERVICE.md)                                                                   |
| ✅ E8  | 团队协作：共享服务、锁与冲突提示                                                      | E7    | M    | **已实现**：`collab.ts` 文档锁/租约、revision/hash 冲突检测（18 测试），[COLLABORATION.md](COLLABORATION.md)                                                                                               |
| ✅ E9  | 治理：RFC 模板 + 2 个示例 RFC、兼容性政策、good first issue、issue / PR 模板          | —     | S    | 已交付：[RFC 流程](rfc/README.md) 与 2 示例、[兼容性政策](COMPATIBILITY.md)、[Good First Issues](GOOD_FIRST_ISSUES.md)、贡献 / issue / PR 模板；`docs:verify` 通过                                         |
| ✅ E11 | 安全：SECURITY.md 流程、依赖审计、MCP 威胁模型文档                                    | —     | S    | 已交付：安全政策 + 审计脚本 / 测试 + 威胁模型                                                                                                                                                              |
| ✅ E12 | 文档与示例：脱敏真实工程示例库、教程视频、`docs:verify` 覆盖 ROADMAP / LONG_TERM_PLAN | E9    | S    | **已实现**：4 个脱敏示例经 `validateDocument` / Schema 校验；`docs:verify` 覆盖路线图与已存在的 RFC；教程视频待后续                                                                                        |
| ✅ E10 | v1.1 收口发布                                                                         | E1–E9 | S    | **已实现**：1.1.0 版本收口、tag `v1.1.0` + Release、11 个 workspace 包（含 plugin-sdk）、文档同步                                                                                                          |

---

## 7. 每个版本的工作循环（Definition of Done）

1. **领任务**：从本文件任务表取下一项，在 timeline 建 / 领任务；状态写进 [SPRINT_METRICS.md](SPRINT_METRICS.md)。
2. **写验收**：先写可测的验收标准（命令 / 指标 / fixture）；改 IR 或工具面的先写 RFC。
3. **实现**：小步提交，只 stage 本任务文件；提交信息写清范围。
4. **验证**：`pnpm run verify`（格式 + lint + 架构 + 构建 + 类型 + 测试 + 性能）；涉及编辑器跑 E2E；文档跑 `docs:verify`；发布前 `release:check`。
5. **文档**：README / USER_GUIDE / MCP.md / CHANGELOG / SPRINT_METRICS 同步（工具五件套：schema、错误码、测试、文档、Skill）。
6. **发布**：`node scripts/version.mjs x.y.z` → 更新 CHANGELOG → `release:check` → commit + tag → push → 观察 CI / E2E / Release。
7. **回顾**：更新本表状态；已完成项移入 CHANGELOG；新发现写回 ROADMAP。

---

## 8. 度量与回顾节奏

| 节奏            | 做什么                                               |
| --------------- | ---------------------------------------------------- |
| 每个 minor 版本 | 更新 SPRINT_METRICS；回顾 ROADMAP 与本文件，删过期项 |
| 每 2 周         | 看北极星指标、issue、失败样本                        |
| 每季度          | 调整 T1–T7 优先级与里程碑                            |

指标：北极星干预次数；黄金任务通过率；技能触发准确率；MCP 客户端认证数；性能门禁；覆盖率门禁；贡献者数。

---

## 9. 风险与对策

| 风险                   | 对策                                                        |
| ---------------------- | ----------------------------------------------------------- |
| 七个主题同时推进，摊薄 | 一版一主题，按 v0.9 → v1.0 → v1.1 顺序                      |
| AI 评测不稳定 / 成本高 | 固定模型版本 + 固定 fixture；先观察，不进阻塞门禁           |
| Schema 变更破坏兼容    | 先公开 JSON Schema + 迁移框架；每次变更带迁移步骤与往返测试 |
| 并行会话冲突           | 提交前 `git status`；只 stage 本任务文件                    |
| 依赖越线               | 只用 OSI 认证依赖；CI 检查                                  |
| 无人维护               | 小步发布、自动门禁、good first issue                        |

---

## 10. 非目标

- 不做通用绘图 / 流程图 / 思维导图；
- 不做 PCB 布局、SPICE 仿真、电磁 / 热计算；
- 不复制闭源商业格式或代码；
- 不做云端 SaaS 托管；
- 不追求无人审图的全自动。

---

## 11. 与 ROADMAP / 已完成阶段的结合点（v0.8.0 基线）

ROADMAP 回答「为什么 / 做什么 / 怎么算完成」，本文件回答「先做哪件、拆成什么、何时算完」。
下面把 T1–T7 的每一条落到**可直接复用的已有资产**上，避免重复造轮子。

| ROADMAP 主题 | 本计划任务      | 已有资产（可直接复用）                                                                                                                                                                                                                                                                                               | 还差什么                                                                               |
| ------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| T1 驱动层    | L1–L6、L8       | `packages/mcp-server`（16 工具 / 24 测试 / stdio + HTTP + CLI）、`terminal-plugin` 10 个 `terminal_*` 引擎、`writeApproval.ts`、`workflowGuard.ts`、`dshVersion.ts` 兼容矩阵、`eval/instructions.json` 14 条                                                                                                         | 6 个端子工具、resources / prompts、审批分级、Skills 评测、客户端矩阵、`init`、传输加固 |
| T2 电气语义  | M1–M4、M10、M11 | `packages/ir/schema/elecanvs-document.schema.json` + `schema.ts`（Ajv 2020-12）+ `schema.test.ts`、`src/migrations/`、`domainTemplates.ts`、105 内置符号 + 2 扩展包、`kicadNetlist.ts`                                                                                                                               | 对外发布 schema、真实迁移、规则包、电缆 / 线束建模、标准代号、模板资产                 |
| T3 AI 编排   | M8、M12         | `orchestrator.ts` 的 `planWorkflow`（9 种工作流）、`eval/instructions.json`、`verify-model-e2e*.mjs`、`workflowGuard.ts`（P4-2）、4 个 Skills                                                                                                                                                                        | 黄金任务 ≥ 30 进 CI、证据 / 护栏、模型矩阵、工作流守卫扩展到 MCP                       |
| T4 工程闭环  | M5、M6、M13     | `historyStore` 快照与回退、`editorCommands.ts`（P4-1）、apply-preview 事务、`expectedHash` / `expectedRevision` 乐观并发、BOM / 接线表 / 端子卡 / PDF 导出                                                                                                                                                           | 变更集 + 审阅批注 + 审批记录、分支 / 基线 / 合并、交付包 manifest                      |
| T5 互通生态  | E1–E5           | `kicad.ts` 层次化导入与 bus 成员（P3-1 / P4-4）、`kicadNetlist.ts` 多页网表、`kicadImportFiles.ts`、符号批量导入 CLI 与包格式、`SYMBOL_IMPORT.md`                                                                                                                                                                    | 原理图导出与往返、PDF / Excel 双向、EPLAN、插件 SDK、符号市场                          |
| T6 分发部署  | L6、M7、E6、E7  | `scripts/standalone-server.mjs` + 桌面图纸库（0.8.0）、`package-desktop.mjs`（zip / dmg / launcher）、`release.yml` + `release:check`、`desktop:package`                                                                                                                                                             | npm、Docker、常驻服务模板、自动更新 / 签名、去系统 Node 依赖                           |
| T7 治理      | E9、E11、E12    | `docs:verify`（README / MCP / ROADMAP / skills）、`RELEASE.md`、CHANGELOG、`arch:check`、`test:coverage`、`perf:gate`、[RFC 流程](rfc/README.md)、[兼容政策](COMPATIBILITY.md)、[Good First Issues](GOOD_FIRST_ISSUES.md)、[SECURITY](../SECURITY.md)、[MCP 威胁模型](MCP_THREAT_MODEL.md)、`scripts/audit-deps.mjs` | 脱敏示例库、教程视频、贡献者名单                                                       |

补充约定：

- **质量门禁继承**：P4-5 增量基准 + `perf:gate`、P4-6 覆盖率棘轮、`arch:check`、`test:e2e:gate` 是每个任务的 Definition of Done，不单列为任务；
- **一张表维护状态**：ROADMAP 只维护主题与验收，本文件只维护任务编号与依赖；新增缺口先补本表再进 timeline；
- **复用优先**：T1 的端子工具复用 `terminal-plugin` 引擎，T2 的 schema 复用已有 `schema.ts`，T4 的审阅复用 `editorCommands` 与 apply-preview，T5 的 KiCad 复用 `kicad.ts` / `kicadNetlist.ts`，不再写第二套。

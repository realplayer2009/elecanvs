# elecanvs 长效优化计划

> 依据：[CODE_REVIEW.md](CODE_REVIEW.md)、[REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)
> 基线：`d9ca46b`（2026-12-25）
> 目标：把审查结论转成可连续执行、可验证、可回滚的工程改进，而不是一次性大改。

## 1. 总目标

1. **数据不丢**：任何写盘、预览、项目包、本地文件夹保存都先经过统一校验与事务边界，失败不破坏上一版本。
2. **状态确定**：撤销/重做、AI 预览、活动图纸、异步布局、自动保存之间不再互相覆盖。
3. **领域一致**：端子排、连通性、ERC、网表、BOM、导入导出消费同一领域模型与同一校验结果。
4. **结构可维护**：editor 从 2,800+ 行单组件和 ref/state 双源，逐步收敛为明确的状态所有权与小模块。
5. **持续可验证**：每个批次都有自动化回归、质量门禁与文档记录；优先补关键负例测试，不追求测试数量。

## 2. 执行原则

- **先安全正确，再功能性能**：阶段 A 未收敛前，不优先做新交互与视觉功能。
- **小步交付**：一次只做一个可独立验收的任务；每批改动可单独回退。
- **不推倒重写**：保留已验证的 IR 类型与包结构，先加门禁与入口，再迁移调用方。
- **测试先行于迁移**：先补失败/回滚/并发/非法输入测试，再改实现；涉及公共格式时同步文档。
- **每个批次四门禁**：`format:check`、`lint`、`typecheck`、相关 `test`（涉及构建/文档时加 `build`、`docs:verify`、`release:check`）。
- **证据落账**：完成的条目在 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md) 勾选并写明验证命令；长期进度同步到本文件与 Timeline。

## 3. 阶段路线图

### Phase A：数据安全与正确性（P0，当前）

| 任务 | 内容                                                            | 完成标准                                                                                  | 状态                                                                           |
| ---- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| R-01 | IR 完整性门禁：统一校验 schema + 跨实体引用，接入所有公共写路径 | 缺字段、悬空 wire/bridge/harness/sheet 等非法文档被稳定拒绝；写盘/预览/项目包不变量有测试 | 完成                                                                           |
| R-02 | 本地文件夹身份绑定与事务保存                                    | 打开 A → 导入 B → 保存不覆盖 A；三文件中途失败可回滚/恢复                                 | 完成                                                                           |
| R-03 | 异步布局 revision guard                                         | 布局期间编辑、切页、拒绝 preview 后旧结果不落盘；busy 防重入；错误可读                    | 完成                                                                           |
| R-04 | 统一 WriteGateway、审批、覆盖策略与哈希/CAS                     | 未批准写入为零；并发 writer 只有一个成功；失败不泄露栈/路径                               | 完成（host/磁盘写路径统一经 WriteGateway；浏览器 UI 边界明确并闭环） |
| R-05 | 端子短接不变量集中化                                            | 清内部短接保留 external/jumper；add 保留 legacy；非法参数写前拒绝                         | 完成（短接作用域 + append/autoRenumber + schema/export 校验 + 混合桥 E2E）     |

### Phase B：领域一致性、导入保真与 DSH 集成（P1）

| 任务  | 内容                       | 完成标准                                                                     | 状态                                                                                                                             |
| ----- | -------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| R-06  | 端子排/连通性单实现        | 同一文档在 AI、CSV、Excel、SVG/HTML、面板的 unit、端子号、侧别、短接语义一致 | 完成（统一连通性内核 + 端子同片语义 + 端子导出 DTO）                                                                             |
| R-06A | KiCad/QET 导入保真与多单元 | 直接脚对脚导线不静默丢失；多单元聚合或显式建模；回归样例                     | 完成（多 unit 聚合 + 直接导线保留 + QET 多 folio/元素精确解析 + golden fixtures）                                                |
| R-06B | 历史精确回退与跨页过滤     | 快照深度相等；跨页 wire 与 harness 引用一致                                  | 完成（snapshot 直替 + Wire owner sheet + 边界节点 + net/harness 裁剪）                                                           |
| R-07  | DSH runtime 与 Web Client  | 真实装载、侧栏、审批、会话 workspace 隔离                                    | 进行中（manifest/bundle/Sidebar、system prompt、per-session workingDirectory、审批测试完成；真实 Web 验证与可移植 patch 待完成） |
| R-08  | 桥接协议共享包             | host/editor 共用 validator、错误码与契约向量                                 | 完成（零依赖 `@elecanvs/bridge-protocol`；host/editor 共用；10 项协议测试）                                                      |
| R-09  | 工具写路径安全加固         | 路径/覆盖/容量/失败恢复统一安全矩阵                                          | 完成（16 MiB 上限、锁内路径复核、权限/磁盘满结构化错误与导入读取上限）                                                           |

### Phase C：editor 状态与性能（P1）

| 任务 | 内容                   | 完成标准                                                                | 状态                                                                                         |
| ---- | ---------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| R-10 | 文档状态 reducer/store | `App.tsx` 降为组合根；state/ref 双源减少；preview/undo/sheet 迁移有回归 | 阶段完成（已拆 `useSheetNavigation.ts`/`useCanvasCommands.ts`/`useProjectIO.ts`，`App.tsx` 3283→2261 行，预算收紧至 2400） |
| R-11 | X6 图增量更新          | 编辑一个属性不重建整图；2000 图元基准显著改善                           | 进行中（cell diff + 原地更新；preview 不再销毁 Graph；剩余 overlay/事务层与基准门禁）        |
| R-12 | preview 事务语义统一   | 所有入口共用 preview guard；apply/reject 原子 command                   | 完成（App/bridge/canvas/面板 guard；apply/reject 清空 selection/trace/highlight；3 项 E2E）  |
| R-13 | undo/redo 状态归一     | activeSheet/selection/trace 不留幽灵引用                                | 完成（纯函数 reconcile + undo/redo 接入 + 4 单测 + 1 E2E；全量 E2E 55/55）                   |
| R-14 | 草稿/快照可靠性        | 自动保存失败可见；版本快照有上限与清理；大文档可恢复                    | 完成（草稿分槽+flush+失败横幅+IR 兜底；历史索引/全局预算 LRU；符号迁 IndexedDB）             |
| R-15 | 性能门禁               | 基准有预算与阈值，回归可发现                                            | 完成（R-15A 核心/X6 预算 + CI；R-15B 编辑/preview/undo/切页 E2E 预算，全量 E2E 58/58）       |

### Phase D：项目作用域与工程门禁（P1–P2）

| 任务 | 内容                   | 完成标准                                                   | 状态                                                             |
| ---- | ---------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------- |
| R-16 | project-scoped symbols | 打开 B 不继承 A 的自定义符号；保存不夹带                   | 完成（`builtinSymbols.ts` 冻结 + `createSymbolRegistry()` + `editor` 替换与回滚） |
| R-17 | Schema/版本/ID 治理    | canonical schema、版本常量、createId 单源                  | 完成（`ELECANVS_SCHEMA_VERSION` 单源 + `createId()` 1,000 次同毫秒零碰撞） |
| R-18 | 浏览器/Node 边界门禁   | CI 阻断循环依赖、未声明依赖与浏览器入口 Node 泄漏          | 完成（边界门禁+自测+CI 覆盖率门禁；terminal-plugin 双 tsconfig） |
| R-19 | editor 测试接入根链    | editor 单测进入根 test/coverage；高风险 E2E 进入发布前检查 | 进行中                                                           |
| R-20 | 架构与文档防回退       | 行数/复杂度门禁、lint 清零、PLAN/HANDOFF 同步              | 部分完成（文档同步 + 行数预算门禁；lint 清零待做）               |

### Phase E：文档与长期维护

- 同步 [README.md](../README.md)、[USER_GUIDE.md](USER_GUIDE.md)、[PLAN.md](PLAN.md)、[SESSION_HANDOFF.md](SESSION_HANDOFF.md) 中的行为变化。
- 每完成一个阶段：更新本文件的“当前进度”、勾选 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)、记录验证命令与残余风险。

## 4. 每轮迭代流程

1. 从 [REVIEW_BACKLOG.md](REVIEW_BACKLOG.md) 选一个最高优先级、最小可验收任务。
2. 写清失败场景与验收用例，先让回归测试失败（或确认现有测试覆盖缺口）。
3. 在单一职责模块实现，避免顺手做无关重构；并行任务按文件所有权隔离。
4. 跑四门禁与相关专项验证，检查 `git diff` 不引入新循环依赖/跨包相对导入/浏览器入口 Node 依赖。
5. 更新本文件、Backlog、必要用户文档；提交并记录下一项。

## 5. 进度记录

### 2026-12-25：阶段 A 首批交付

- 完成全仓只读审查与报告：[CODE_REVIEW.md](CODE_REVIEW.md)、[REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)。
- R-01 完成：`validateDocumentIntegrity` 覆盖跨实体/跨页引用与环；`applyPatchAtomic`、快照恢复、项目包、dsh/terminal/editor 写入与 preview 接入 schema + integrity；补机器人示例缺失 net 声明。
- R-02 完成：本地文件夹绑定 documentId/projectId；打开 A → 导入 B → 保存拒绝覆盖；三文件保存改为临时文件 + 备份 + pending/committed 标记 + 恢复；新增事务单测与 3 项本地文件夹 E2E。
- R-03 完成：ELK 布局增加 document/preview/sheet/epoch token、busy 防重入、preview 拦截、过期丢弃与错误提示；新增 5 项竞态单测。
- R-05 完成：短接 set/add/clear 只管理内部短接片并保留 legacy/external/jumper；`append` 继承 prefix/start/step/孔位规格并保证 port.id 唯一；`autoRenumber` 只改逻辑编号/pinNumber/标签，不碰 port.id 与 bridges/wires；工具参数 enum/min/max 与 export format 均在写前校验；编辑器只允许取消 managed internal 组，工具写入的桥只读；新增 `terminal-invariants.test.ts` 与混合桥 E2E。
- R-19 进行中：editor 增加 `test` 并接入根 `pnpm test` 与 `test:coverage`；已有 editorStore、graphCellDiff、draftStore、historyStore、canvasOps（新增 7 项纯几何/位置相等测试，editor 69 项）等模块单测；尚未覆盖 App 主体、useElecanvsGraph、x6Adapter DOM 集成，高风险 E2E 尚未接入发布前检查。
- R-18 完成：新增 `scripts/check-architecture.mjs`（禁止依赖、browser-safe 包 `node:` 泄漏、editor 反向依赖 DSH Node 包、workspace 循环、未声明依赖、生产源码跨包相对导入、terminal-plugin browser tsconfig 防回退）与 8 项自测；CI 在 Lint 后执行 `arch:test`、`arch:check`，并在 Test 后新增 `test:coverage`。`terminal-plugin` 新增 `tsconfig.browser.json`（`types: []`、显式浏览器入口、排除 `dsh.ts`），`typecheck` 同时校验浏览器与 Node 程序。
- 验证：根 `pnpm test`、`test:coverage`、`typecheck`、`build`、`docs:verify`、`format:check` 通过；`lint` 0 error（保留 29 条既有 hook/ref warning）；R-02 E2E 3/3 通过。

### 2026-12-25：R-04 DSH 工具层 WriteGateway 与审批

- 新增 `@elecanvs/dsh-utils` `WriteGateway`：统一路径校验、schema/integrity、ERC error 门禁、expectedHash/expectedRevision CAS、跨进程目标锁、覆盖前备份与 `.elecanvs/write-audit.jsonl` 审计；失败使用稳定错误码并返回 `currentHash`/`currentRevision`，不泄露原始异常/绝对路径。
- `dsh-plugin`：`elecanvs_apply_patch`、WireViz/QET 导入写盘全部接入 gateway；写回必须带预览返回的 `hash`；`outPath` 默认拒绝既有/同源文件，覆盖需 `overwrite:true` + `expectedHash`；ERC error 默认阻断，显式 `allowErcErrors:true` 才可落盘；成功返回 `written/overwritten/path/hash/backupPath/auditId`。
- `terminal-plugin`：6 个 mutation 工具（create/configure/append/bridge/shorting/autoRenumber）与 `terminal_export` 全部接入 gateway；预览返回基线 hash，写回绑定 expectedHash；export 按 format 强制扩展名。
- 运行时审批：`createWriteApprovalListener` 监听 `tools/pre-execute`，仅在底层已 `allow` 的写调用上升级为 `ask`；deny/cancel 保持原决定；ERC override 与 overwrite 使用不同高风险原因。
- 新增 15 项测试（dsh-utils 7、dsh-plugin 4、terminal-plugin 4），覆盖并发 CAS、外部修改冲突、锁等待、备份/审计、覆盖拒绝与确认覆盖、ERC override、审批 listener；全仓 `build`、`typecheck`、`test` 488/488、`format:check`、`lint` 0 error、`docs:verify` 通过。
- 残余：editor UI mutation 未纳入 WriteGateway；示例/模板替换前 dirty/flush 与替换前快照仍待做（R-04 未整体关闭）。

### 2026-12-25：R-04 editor UI 替换安全流程

- 新增 `savedDocSnapshotRef` 作为“上次保存/导入/模板”基线；示例、模板、导入图纸、打开项目与本地文件夹替换在 dirty 时弹出 `UnsavedChangesDialog`，提供「取消」「保存并继续」「放弃并继续」。
- 「保存并继续」按当前绑定走 `.elecanvs` 下载或本地文件夹写入；写入失败保持弹窗，不继续替换。「放弃并继续」仍会尽力写入草稿并保存 `before-replace` 版本快照（含新的快照原因与双语标签）。
- `handleSaveProject`/`handleSaveLocalFolder` 返回成功布尔；保存成功、示例/模板切换、导入完成后更新基线；恢复草稿强制视为未保存。取消保留当前图纸与 dirty 状态。
- 新增 `packages/editor/e2e/unsaved-changes.spec.ts` 2 项 E2E：dirty 示例切换的取消/保存/放弃路径与替换前快照、dirty 模板替换的取消/放弃路径；相关 `project-history`、`local-project-folder`、`nested-and-ux` E2E 12/12 回归通过。
- 验证：全仓 `build`、`typecheck`、`test` 488/488、`format:check`、`docs:verify` 通过；lint 0 error（保留既有 hook/ref warning）。
- 残余：editor UI mutation 仍未统一走 WriteGateway；本次完成的是替换入口的 dirty 确认、草稿 flush 与替换前快照，R-04 不整体关闭。

### 2026-12-25：R-05 端子不变量集中化收口

- `terminal-plugin` 引擎：`appendTerminals` 继承 prefix/start/step、孔位与方向配置并生成唯一 `port.id`；`autoRenumberTerminals` 只改逻辑编号、`pinNumber` 与自动标签，保留 `port.id`、自定义标签、bridges/wires；短接 set/clear 仅删除 `sg:internal:*` 管理桥，add 增量合并且不重写 legacy/external/jumper。
- 工具层：terminal 工具参数改为 literal enum + integer min/max，`terminal_append` 支持任意合法端子 kind；未知 export format 在写盘前返回 `INVALID_ARGUMENT`，不静默降级。
- 编辑器：只有 managed internal 短接组可取消；工具写入的 legacy/external/jumper/custom 组只读。新增 `packages/editor/e2e/terminal-mixed-bridges.spec.ts`，覆盖导入混合桥文档 → 追加 managed 组 → 取消后其他桥不变。
- 测试：`packages/terminal-plugin/src/terminal-invariants.test.ts` 5 项、`packages/terminal-plugin/src/shorting-invariants.test.ts` 4 项；全仓 `pnpm run build && pnpm run test` 493/493，`format:check`、`lint` 0 error、`typecheck`、`docs:verify` 通过；全量 E2E 49/49 通过。

### 2026-12-25：R-06 端子排导出单实现

- terminal-plugin 新增浏览器安全的 `buildTerminalSchedule` / `TerminalSchedule` 与统一 CSV 渲染，直接复用 `inspectTerminalStrip` 的 unit、内外侧导线、备用孔、bridge 和短接组语义。
- 删除 IR 旧端子 exporter/类型；dsh `elecanvs_terminal_strip` 保持 `{ strips, csv }` 契约并改消费统一 DTO；editor CSV、Excel 端子排 sheet 与端子排数统计同步统一。
- 新增共享 golden 文档和跨入口测试，覆盖双端子排、内外侧、备用孔、短接组、独立 bridge 及 power-bus tag 冲突；R-06 剩余唯一连通性内核与 `netId` 语义未关闭。

### 2026-12-25：R-06 统一连通性内核与端子同片语义

- `packages/ir/src/connectivity.ts` 成为唯一连通性内核：`buildConnectivityGraph` 统一合并 wire、bridge、跨页 hierarchy 与端子同片（`terminal_unit`）边；`buildNetlist`、ERC 插件、`traceConnectedComponent`/`explainDevice`、BOM/KiCad 导出与端子检查共同消费它。
- 端子排同一 unit 的内外侧（如 `1L`/`1R`）物理上为同一导电片，天然等电位；bridge/短接再连接不同 unit。`netId` 明确为逻辑显示元数据，等电位由连通图证明，`findNetIdConflicts` 报告声明冲突。
- 新增 `packages/ir/src/connectivity.test.ts` 并更新 KiCad/端子/短接回归用例；全仓单测 505/505、`typecheck`、`build`、`format:check`、`lint`（0 error/29 既有 warning）、`docs:verify` 通过。
- 下一步：R-06A 导入保真与多单元模型，R-06B History 精确回退与跨页过滤，R-07 DSH runtime/Web Client。

### 2026-12-25：R-06A 导入保真与多单元模型

- KiCad：同一位号、同一库符号的多个 unit 合并为一个 Device（端口按 pin number 合并，保留 `kicadUnits`/`kicadMergedUnits`）；同位号不同库符号保留独立设备并告警；直接脚对脚导线逐根保留，其余引脚用星形拓扑补齐逻辑连通。
- QET：全部 diagram 导入为全局唯一 Sheet；conductor 带 element 时按 folio 内 `(elementUuid, terminalId)` 精确解析；不带 element 的旧式 conductor 仅在 terminalId 全文唯一时解析，歧义、坏端点与不支持节点进入 `warnings` 和 `metadata.description`；新增 `importQetXmlDetailed`，原 `importQetXml` 签名兼容。
- 新增 `packages/importers/test-fixtures/fidelity/` 三组输入与 `.expected.json`，`golden-fidelity.test.ts` 锁定 KiCad 多 unit/直连/显式警告、QET 双 folio/同号端子/坏 conductor、WireViz import→export→import 语义；文档同步 `FIDELITY.md`、`KICAD_INTEROP.md`/`.en.md`。
- 门禁：全仓单测 515/515（`ir` 230、`importers` 43、`terminal-plugin` 37、`dsh-plugin` 73、`editor` 32、`symbols` 67、`dsh-utils` 33），`build`、`typecheck`、`lint`（0 error/29 既有 warning）、`format:check`、`docs:verify` 全部通过。
- 下一步：R-06B History 精确回退与跨页过滤，R-07 DSH runtime/Web Client。

### 2026-12-25：R-06B History 精确回退与跨页过滤

- `restoreVersionSnapshot` 不再回放有损 patch：校验 schema + integrity 后直接克隆替换已校验 snapshot；仅 nets/数组顺序/optional absent-empty 不同的快照也能精确恢复，无效 snapshot 保持当前文档不变并返回 `SCHEMA_INVALID`/`INTEGRITY_INVALID`。
- `Wire` 新增可选 `sheetId` 作为 owner sheet（缺省取 source 端点所属页）；`filterDocumentBySheet` 默认保留 owner 页的跨页 wire 并把远端端点作为 boundary node 加入，保证连通性与引用完整；画布与 booklet 渲染传 `includeCrossSheetBoundary:false` 仅画本页。
- 按页过滤同步裁剪 nets、按 `wireIds` 重映射 harnesses、清理悬空 harnessId 与失去配对的 linkId/interfacePortId；`validateDocumentIntegrity` 新增 wire.sheetId 校验。IR 232/232、全仓 517/517 通过。
- 下一步：R-07 DSH runtime/Web Client 真正接入与审批边界。

### 2026-12-25：R-07 DSH runtime 第一批（进行中）

- 补齐 `@elecanvs/dsh-plugin` 的 `dsh.client` manifest 与 `__ModuleLoader__.load` bundle，按真实 `sidebarRightTabs`/`slots`/`locale` 契约注册侧栏 iframe；host 的 system prompt 按会话动态注入 workspace 根目录。
- 新增 `@elecanvs/dsh-utils` 的 `resolveSessionRoot` 与 `ToolRootScope`：dsh 工具从 `exec.agent.session` → `workingDirectory.get(session)` 解析当前会话 workspace，并用 `AsyncLocalStorage` 隔离并发调用；缺失 session、缺失 workingDirectory、远程 host、非法路径均 fail closed。`dsh-plugin` 与 `terminal-plugin` 均已接入，`config.rootDir` 仅作无会话直接调用回退。
- 写入审批继续由 `createWriteApprovalListener` 覆盖 preview/write；`createElecanvsTools` 与 `createTerminalTools` 的错误统一经 `normalizeToolError`。新增会话根隔离、并发读写、跨插件审批与 runtime 单测。
- 验证：`pnpm run build`、`pnpm --filter @elecanvs/dsh-plugin verify:client`、`pnpm run test`（532/532）、`pnpm run docs:verify`、`pnpm run release:check`（仅工作区未提交警告）、`pnpm run format:check` 通过；`pnpm run lint` 0 error / 29 既有 React hook warnings。
- 发布预检已补 `DSH client artifacts` 检查，`npm pack --dry-run` 确认包含 `dist/client.bundle.js` 与 `dist/client.d.ts`。
- 未完成：`cordis.patch.yml` 仍含本机绝对路径（两个插件入口 + `rootDir` 回退值）；未声明/验证 DSH 兼容矩阵；未在真实 Web 会话完成一次“打开侧栏 → AI 预览 → 批准 → 写回”的端到端验证；orchestrator 计划仍主要由 prompt 约束，尚未强制接管复合意图与未知 mutation。

### R-08 共享桥接协议（已完成）

- 新增零运行时依赖 `@elecanvs/bridge-protocol`：消息类型、`isValidOrigin`/`resolveHostTargetOrigin`、host/editor 双向 validator、session/revision guard、显式 origin postMessage 工厂。
- `dsh-plugin/src/bridge.ts` 改为 re-export 单源协议；`editor/src/hooks/useDshBridge.ts` 改用公共校验器，删除重复的 origin/source/payload/握手/revision 安全判断。
- 协议包 10 项测试通过（含 host→editor→host round-trip 与恶意 origin/payload/伪造来源），dsh-plugin 82 项、editor 32 项回归通过；全仓构建与 lint（0 error / 29 既有 warning）通过。
- 下一步：可移植 patch/真实 Web 闭环验证 → R-09 写路径安全加固 → editor 状态内核（R-10～R-15）。

### R-09 工具写路径安全加固（已完成）

- `WriteGateway` 增加 `maxDocumentBytes`/`maxTextBytes`（默认 16 MiB），输出与既有目标超限分别返回 `OUTPUT_TOO_LARGE`/`FILE_TOO_LARGE`；`loadDoc` 与 WireViz/QET 导入源读取同步限制 16 MiB。
- 写锁内再次执行 `assertSafePath` 并校验 canonical 路径未变化；`atomic.ts` 保留 errno 供上层映射，新增 `PERMISSION_DENIED`、`DISK_FULL`、`FILE_TOO_LARGE`、`OUTPUT_TOO_LARGE` 错误码。
- `EACCES/EPERM/EROFS` 与 `ENOSPC/EDQUOT` 映射为稳定结构化错误；读取失败、JSON 解析失败、路径解析失败不再向模型暴露 raw fs/parser 文本或绝对路径。
- 新增 `gateway-hardening.test.ts`（大小/目标超限、权限、符号链接逃逸、errno 分类、loadDoc 大小与解析消息）及 dsh-plugin 导入源大小/权限测试；`dsh-utils` 43/43、`dsh-plugin` 83/83、`terminal-plugin` 39/39 通过。
- 下一步：R-10 建立 EditorStore/reducer，逐步收拢 App.tsx 状态所有权。

### R-10 文档状态 reducer/store（进行中）

- 新增 `packages/editor/src/editorStore.ts`：`editorDocumentReducer` 管理 `doc/past/future/previewDoc/previewDiff/hasUserEdited`，动作覆盖 `commit`、`replace`、`preview`、`clear-preview`、`undo`、`redo`；`useEditorDocumentStore` 通过 `apply` 同步 refs 并 dispatch，不再在 render 期写 ref。
- `App.tsx`、`useDshBridge.ts` 的 load/preview/apply/undo/redo、草稿恢复、模板与示例替换、历史快照回退统一走 store；新增 `editorStore.test.ts` 10 项。
- 验证：editor 42 项单测、typecheck、build、E2E 49 项通过；lint 0 errors / 26 warnings（较 R-09 的 29 项减少）。
- 剩余：selection、active sheet、add/update/delete command 与面板 view model 迁移；R-10 验收未完全满足。

### R-11 X6 图增量更新（进行中）

- 新增 `packages/editor/src/graphCellDiff.ts`：按 cell 签名生成 changed/removed/reused 计划，并沿 `source.cell`、`target.cell`、`parent` 传播端点变更；`graphCellDiff.test.ts` 6 项覆盖首次渲染、无变化、单节点编辑、父子传播、端点删除和新增 cell。
- `x6Adapter.ts` 的 `renderDocumentToGraph` 改为消费 diff：仅移除 stale cells，已有同 shape 节点用 `setSize`/`setPosition` 更新 X6 几何后逐属性更新，边原地 `setProp`，新 cell 才 `Model.fromJSON` 添加；沿用旧的全量渲染行为清理图选择，避免 selection box 拦截后续点击。
- `useElecanvsGraph` 初始化 effect 去掉 `previewDoc` 依赖并补齐稳定 ref 依赖，AI 预览/撤销不再销毁重建 Graph；`incremental-render.spec.ts` 2 项 E2E 验证编辑后 DOM 节点身份保持、preview 期间仍是同一个 `.x6-graph`。
- 验证：全仓 `typecheck`、`build`、`test` 565/565（editor 48）、`lint` 0 error/25 warnings、全量 E2E 54/54 通过。
- 剩余：preview overlay/独立事务层、监听器单次绑定审计与 500/1000/2000 图元基准阈值（转入 R-12/R-15 及性能门禁）。

### R-12 preview 事务语义统一（已完成）

- `App.tsx` 以 `blockPreviewMutation`、`commitDoc`、`updateBaseDoc` 统一拦截 preview 期间的文档写入；撤销/重做、添加/粘贴/复制/删除、文本、导入、模板、页面操作、端子编辑与自动布局复用同一 guard，并给出明确状态提示。
- 属性面板与端子面板在 preview 期间用 disabled fieldset 锁定；`AiPatchPanel` 显示只读提示与锁定原因；`useDshBridge` 对 `load_document`/`preview_patch`/`apply_patch` 返回 `PREVIEW_ACTIVE`；X6 画布拖拽、连线、顶点编辑由 `useElecanvsGraph` 的 preview ref guard 禁止。
- `handleApplyPreview` 直接提交 preview 并递增 bridge revision；`handleApplyPreview`/`handleRejectPreview` 统一清理 selection、trace、terminal highlight、context menu 与 pending focus，不污染撤销/重做栈。
- 新增 `preview-readonly.spec.ts` 2 项与 `dsh-bridge.spec.ts` 1 项 E2E，覆盖 preview 下属性/端子/添加/撤销/桥接写请求被拒绝，apply/reject 后恢复可编辑与历史行为；全仓 565/565 单测、54/54 E2E、typecheck/build 通过。
- 下一步：R-13 undo/redo 状态 reconcile（activeSheet/selection/trace 无幽灵引用）。

### R-13 undo/redo 状态归一（已完成）

- 新增纯函数 `reconcileEditorTransientUiState`：按当前文档校正 activeSheetId、selection、trace 端点，并清空过期的 traceResult 与 terminal highlight；`handleUndo`/`handleRedo` 通过 `reconcileUiAfterHistory` 统一回写 state/ref，失效选择同步调用 X6 `cleanSelection()`。
- 新增 4 项单测与 `undo-state.spec.ts` 1 项 E2E；全仓 565/565 单测、editor 52/52 单测、typecheck/build/format/lint 通过；`--workers=2` 时 E2E 55/55 通过。
- 残余风险：本机 swap 已用 10.3/11.2 GB 时，Playwright 曾出现 `page.goto`/`page.reload` 超时（与业务断言无关）；E2E 验证前需确认内存余量，CI 使用 1 worker。
- 下一步：R-14 持久化可靠性（草稿分槽、flush、配额失败可见、历史预算、符号迁移）。

### R-14 草稿/快照可靠性（已完成）

- `draftStore` 按 `draft:<documentId>` 分槽并兼容迁移旧 `active`；`listDrafts()` 选最新草稿，横幅显示标题与保存时间；`clearDraft(id)` 只清当前文档。
- 新增 `pagehide`/`visibilitychange` flush；自动保存或符号存储失败时显示可见警告与「下载 IR」按钮。
- `historyStore` DB v2 增加 `by-documentId` 索引；单文档 30 条、全局 120 条、8 MiB 字节预算，按最旧非新快照 LRU 清理。
- 新增 `customSymbolStore`（IndexedDB + localStorage 镜像 + 首次迁移）。
- 验证：editor 62/62、非 editor 517/517 单测通过；相关 E2E 18/18；typecheck/build/format/lint 通过（0 error / 41 warnings）。系统 swap 压力下全仓单次执行出现 Vitest worker 启动超时，属环境问题。
- 下一步：DSH 真实 Web 会话闭环与可移植 cordis.patch；R-19/R-20 收尾。

### R-15 性能门禁（R-15A + R-15B 已完成）

- 新增 `scripts/performance-gate.mjs` 和 `pnpm run perf:gate`：新跑 Node 核心基准（validate/summarize/ERC/ELK），校验 500/1000/2000 档预算，并校验 `docs/benchmark-x6.json` 首屏导入渲染中位与失败次数；输出 `docs/performance-gate-report.md`。
- 阈值：validate 150ms、summarize 100ms、ERC 250ms、ELK 1200ms；X6 首屏中位 500/1000/2000 = 8000/20000/60000ms。门禁只防明显退化，不作跨机器排名。
- `.github/workflows/ci.yml` 的 verify job 已加入 `pnpm run perf:gate`。已实测 PASS，并构造 99999ms 回归样本验证 FAIL 报告。
- R-15B：新增 `packages/editor/e2e/interaction-performance.spec.ts`，以 Playwright 墙钟往返（含 CDP/帧）设宽松回归预算：普通编辑 ≤1.5s、undo ≤1.5s、preview ≤2.5s、取消 preview ≤1.5s、切页 ≤1.5s；附指标到 testInfo 并输出 `INTERACTION_METRICS`。实测 edit 71ms / undo 58ms / preview 66ms / cancel 63ms / 切页 230ms，全量 E2E **58/58** 通过。
- 交互门禁跑在 Playwright E2E（非 `perf:gate` 独立 runner）；数字为机器相关，只做数量级回归检测，不做跨机器排名。专用稳定 runner 仍可后续独立化。

### R-20 架构与文档防回退（部分完成）

- 已同步 [SESSION_HANDOFF.md](SESSION_HANDOFF.md)（新增 2026-12-25 工程质量快照与验证基线）、[README.md](../README.md)（8 包 / 586 单测 / 58 E2E / 新门禁命令）、[AGENTS.md](../AGENTS.md)（命令与计数）。
- 已加入大文件行数预算（复杂度代理）：App.tsx 3400、i18n.tsx 1150、x6Adapter.ts 1150、terminal-plugin engine 1600/dsh 1300、ir hierarchy 1350/domainTemplates 1600；超预算即 arch:check 失败，自测 9 项。
- 已新增 [SPRINT_METRICS.md](SPRINT_METRICS.md)：每 Sprint 记录单测/E2E/覆盖率/性能/架构/Lint 与复采命令，并记录当前基线（586 单测、58 E2E、交互墙钟、0 error/0 warnings）。
- R-20C：清除 7 条 `react-hooks/set-state-in-effect`（CommandPalette 查询时在事件中重置 activeIndex；IoPanel 去掉冗余状态复位；TopBar/GenericComponentPanel/PortPositionInput 改为 null 覆盖 + 派生值；HistoryDrawer 初始 loading 不再 effect 内同步 setLoading(true)）。warning 41→34；editor 69/69、typecheck/build 通过。
- 随后对 HistoryDrawer（await 之后的 setState）与 NewCanvasDialog（事件处理器内 Date.now）各加一条带原因的 eslint-disable，warning 34→32，全部集中在 App.tsx。
- R-20D：将 App.tsx 渲染期直接写 latest-value ref（snapGrid/showGrid/selectedNodeIds/selectedId/activeSheetId/jumpToSheet/copy/paste/duplicate/onContextMenu/undo/redo/saveProject/handleAlign/nudgeSelected）迁入 useEffect 同步；warning 32→17（16 preserve-manual-memoization + 1 set-state-in-effect）。editor typecheck、69/69 单测、build 通过；全量 E2E 56/58（2 个持久化用例在负载下超时，单跑两 spec 8/8 通过）。
- R-20E：为 `showLeftSidebar/toggleLeftSidebar/toggleRightSidebar/openRightSidebar/toggleTreeSidebar/toggleFocusMode/clearPreviewUiState/handleCopySelection` 补齐编译器推断的 setter 依赖（setter 稳定，不增加执行频率）；App 高亮端子校验 effect 加一条带原因豁免（未变化返回 prev 不触发渲染）。`pnpm run lint` **0 error / 0 warnings**；editor typecheck、69/69、build、docs 通过；全量 E2E **58/58**。
- R-20E 附带修复：`persistCustomSymbols` 原先把 localStorage 镜像写在 `await saveCustomSymbolsToDB` 之后，IndexedDB 慢时 reload 可能读到空的自定义符号；现改为同步先写镜像，再异步持久化 IndexedDB，`generic-port-layout.spec.ts` 3/3 通过。
- R-20F：新增 `pnpm run dsh:patch`（`scripts/generate-dsh-patch.mjs`），从当前仓库路径生成可移植的 `cordis.patch.generated.yml` 并检查入口/rootDir；生成结果经 DSH 0.3.0-rc.5 `--dump-config` 验证。新增 [DSH_INTEGRATION.md](DSH_INTEGRATION.md) 记录兼容矩阵与未验证项。剩余 DSH 任务：真实 Web 会话闭环、orchestrator 运行时强制、其他 DSH 版本验证。
- R-21（真实 Web 侧栏验收）：修正三个真实运行契约——`dsh-plugin/package.json` 的 `dsh.client.inject`、`sidebarRightTabs.register` 的 `guide` 入口、host hello 重试（`retryIntervalMs` 默认 500ms，`ready`/错误/超时后停止）；新增重试单测。在 DSH 0.3.0-rc.5 Web（macOS 内置）中真实会话点击“电气接线图”后 iframe 加载成功并完成 hello/ready，文档 `cabinet-wiring-gbt4728` revision 0。剩余：真实模型 AI 预览→批准→写回、orchestrator 运行时强制、其他 DSH 版本验证。
- R-22（真实模型写闭环验收）：真实模型在 DSH 0.3.0-rc.5 Web `elecanvs` 会话调用 `elecanvs_summary`（1 次工具调用）；`elecanvs_apply_patch(write=false)` 预览返回 hash 与 1 处设备 diff；确认后 `write=true` 触发真实审批卡，点击“允许一次”落盘成功（`dev_X1.name` 更新、`metadata.revisionNumber=1`）；再次写入点击“拒绝”后文件 hash 与内容不变。测试副本、备份与审计文件已清理。剩余：orchestrator 运行时强制、DSH 其他版本验证。
- 尚未完成：真正的圈复杂度分析（可选）。

## 6. 长期节奏与停止条件

- 只要仍有 P0/P1 未完成项，就按阶段顺序持续执行；每轮至少交付一个可验证改进。
- 若某项需要产品决策（如是否删除旧导出 API、是否改变项目包格式），先列出方案与影响，等待用户确认后继续，不阻塞其他独立任务。
- 破坏性/不可逆操作（删除数据、批量迁移、发布）必须先确认；其余代码与测试改动按计划直接推进。
- 阶段完成不等于结束：阶段 A–D 完成后转入性能、可用性、文档与回归维护的持续改进循环。

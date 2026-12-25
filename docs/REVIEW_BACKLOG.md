# elecanvs Review 整改与长期工作清单

> 来源：[CODE_REVIEW.md](CODE_REVIEW.md)
> 执行计划与迭代节奏：[OPTIMIZATION_PLAN.md](OPTIMIZATION_PLAN.md)
> 基线：`d9ca46b`
> 使用方式：每个任务独立 PR、独立验收；未完成项不得以“文档已更新”替代代码与测试证据。

## 0. 通用完成定义（DoD）

- [ ] 行为变更有自动化测试，优先覆盖失败/回滚/并发路径。
- [ ] 不引入新的 workspace 循环、跨包相对导入或浏览器入口 Node 依赖。
- [ ] 相关 `format:check`、`lint`、`typecheck`、`build`、`test` 通过。
- [ ] 涉及公共格式/工具/命令时，`docs:verify` 与相关文档同步更新。
- [ ] 涉及数据写入时，验证失败不会盘、权限拒绝、磁盘满或中途异常不会破坏上一版本。
- [ ] 提交说明写明问题、根因、方案、验证命令与残余风险。

## 1. M0：数据安全与正确性（P0，先做）

### R-01 建立 IR invariant gateway

- [x] 定义统一 `applyPatchAtomic` / `writeValidatedDocumentAtomic` 领域入口（原计划的 `commitDocument` 名称由这两个入口承担）。
- [x] 定义 `validateDocumentIntegrity`，覆盖 wire/bridge/harness/sheet/interface 悬空引用。
- [x] dsh、terminal、editor commit、preview、project package 全部经过 schema + integrity validation；只读诊断通过 `loadDoc(..., { allowIntegrityIssues: true })` 保留报告循环引用的能力。
- [x] 低层原子写工具保持通用，不承担领域校验；领域写入新增 `writeValidatedDocumentAtomic`。
- [x] 增加非法 Patch 不得写盘、不得进 preview、不得生成项目包的契约测试（`integrity.test.ts`、`project.test.ts`、`localProject.test.ts`、`dsh-utils.test.ts`、`dsh-bridge.spec.ts`）。

**验收**：所有公共写路径共享同一校验器；至少 5 类非法文档（缺字段、悬空 wire、悬空 bridge、悬空 harness、非法 sheet 引用）被稳定拒绝且原文件逐字节不变。

### R-02 本地文件夹身份绑定与事务保存

- [x] 目录句柄绑定 `documentId`/project identity。
- [x] 打开、新建、导入、切模板时清理或拒绝不匹配的目录绑定（示例/模板/导入主动清理；保存前 `assertLocalProjectSaveAllowed` 兜底拒绝）。
- [x] 保存前校验目录内 manifest/documentId。
- [x] 三文件保存改为临时文件 + 同目录备份 + 提交标记；失败恢复上一版本。
- [x] 增加“打开 A → 导入 B → 保存”E2E；第二/第三文件写失败由 `localProjectTransaction.test.ts` 8 项事务单测覆盖回滚与恢复。

**验收**：上述两种故障均不会覆盖 A 或留下新 manifest + 旧正文的项目。

### R-03 异步布局 revision guard

- [x] 布局启动时记录文档/预览对象身份、活动图纸与单调 epoch（等价于 documentId + revision + previewRevision 的稳定令牌）。
- [x] 仅当令牌完全匹配才应用结果，否则丢弃并提示。
- [x] busy 期间禁止重复触发；preview 存在时先要求应用/拒绝。
- [x] 失败在 `finally` 复位状态并显示可读错误。
- [x] 增加布局期间编辑、切页、拒绝 preview 的竞态测试。

**验收**：旧布局结果永远不能覆盖新编辑或复活已拒绝 preview。

### R-04 建立统一 WriteGateway 与运行时审批

- [x] 示例/模板替换前 dirty 检查，提供保存/放弃确认；导入图纸、打开项目与本地文件夹替换同样走确认。
- [x] 替换前尽力 flush 草稿并保留替换前快照（`before-replace`）。
- [x] DSH 工具写路径统一经过 `WriteGateway`：路径校验、schema/integrity、ERC error 门禁、expectedHash/expectedRevision CAS、目标锁、覆盖前备份与 write-audit.jsonl；运行时通过 `tools/pre-execute` 对写调用 `ask`（deny/cancel 不被升级）。
- [x] 所有 UI mutation 边界明确并收口（决策：磁盘/host 工具写路径统一经 `WriteGateway` 强制 CAS、审批、锁、备份与审计；浏览器编辑器 UI 不直接接触 arbitrary fs，统一经 `validateDocumentIntegrity` + preview 只读锁 + `UnsavedChangesDialog` dirty 确认 + 草稿 flush + `before-replace` 快照 + Undo/Redo + 本地文件夹事务保存）。
- [x] `outPath` 默认拒绝同源/既有文件；显式 `overwrite: true` 才允许，并按格式强制扩展名（import `.json`；terminal export `.svg`/`.html`/`.csv`/`.md`）。
- [x] mutation 缺少 expectedHash 时拒绝；预览返回 hash 并绑定提交。
- [x] ERC error 默认禁止落盘，显式 `allowErcErrors: true` 需单独审批（warning 不阻止写入）。
- [x] 工具结果明确返回 `written`、`overwritten`、目标路径、新 hash 与 `backupPath`/`auditId`；失败走稳定错误码并返回 `currentHash`/`currentRevision`。
- [x] 增加并发 writer、预览后外部修改、工具覆盖拒绝与用户确认覆盖测试（`gateway.test.ts`、`dsh-plugin/src/write-gateway.test.ts`、`terminal-plugin/src/write-gateway.test.ts`）。

**进度（2026-12-25，已完成）**：DSH 工具层 WriteGateway 与审批已落地；editor 的示例/模板/导入/本地文件夹替换已接入 dirty 确认、保存/放弃选择、替换前草稿 flush 与快照。边界决策已明确：WriteGateway 负责 host/磁盘工具写入，编辑器浏览器端负责内存/IndexedDB 完整性、快照与撤销保护（若未来引入原生桌面壳再评估本地操作审计日志）。

**验收**：未批准的 write/outPath 为零；两个 writer 同基线只能一个成功；预览后外部修改必须冲突且不写；失败不泄露原始 parser 片段、stack 或绝对路径。

### R-05 端子不变量集中化

- [x] 拆 `clearInternalShortings` 与 `clearAllShortings`（新引擎以 managed internal scope 与 `clearTerminalShortings` 承担）。
- [x] 编辑器“取消全部短接”只清内部 `shorting_bar`，保留 external/jumper。
- [x] `add` 只增量合并，保留 legacy/未管理桥；set/clear 明确删除 scope。
- [x] append 保留 prefix/start/step 并保证 port.id 唯一。
- [x] autoRenumber 明确只改逻辑编号与 pinNumber/标签，port.id 与 bridges/wires 端点不变。
- [x] 工具 schema 使用 literal enum、integer min/max，非法参数写前拒绝。
- [x] 未知 export format 拒绝，不静默降级。
- [x] 混合桥接场景补单测与 E2E（含 UI 只读保护 legacy/external/jumper/custom 组）。

**验收**：内部短接被清除，外部桥接、网络与 ERC 结果保持不变；prefix/step/自定义 ID 属性测试通过；0、129、非法 enum、未知 format 均在写前失败。

## 2. M1：领域一致性与 DSH 集成（P1）

### R-06 端子排与连通性单实现

- [x] 确定唯一 terminal domain service 与 DTO（`buildTerminalSchedule` / `TerminalSchedule`）。
- [x] IR 旧 exporter 删除或委托 terminal-plugin（旧 API/类型已删除，统一 DTO 由 terminal-plugin 提供）。
- [x] dsh `elecanvs_terminal_strip`、editor CSV/Excel、terminal 工具统一消费同一 DTO。
- [x] 对同一文档建立跨入口 golden test，覆盖内外侧、备用孔、短接组与 bridge。
- [x] 建立唯一连通性内核，netlist/ERC/trace/BOM/导出共同消费。
- [x] 明确 `netId` 是等电位身份还是显示元数据，并校验冲突。

**验收**：AI、CSV、Excel、SVG/HTML、面板对同一文档的 unit 数、端子号、侧别与短接语义一致；桥接/跨层连接在 netlist 与 ERC 中不再得出相反结论。

**证据**：`buildConnectivityGraph` 为 wire、bridge、跨页 hierarchy 与端子同片（`terminal_unit`）提供唯一 valid edge/component 来源；`buildNetlist`、ERC 插件、`traceConnectedComponent`/`explainDevice`、BOM/KiCad 导出与端子检查共同消费该图。`netId` 已文档化为逻辑显示元数据，物理等电位只由图证明，`findNetIdConflicts` 报告冲突；连通性/端子/IR 单测与全仓 505 项通过。

### R-06A 导入保真与多单元模型

- [x] KiCad 直接脚对脚导线保留物理 wire 或显式 connection，不得静默丢弃。
- [x] KiCad 按 project/sheet/reference 聚合多单元 symbol，或显式建模 unit。
- [x] QET 端子解析改为 `(elementUuid, terminalId)`，优先使用 conductor 的 element 字段。
- [x] QET 多 folio 全部导入，或显式返回 unsupported/warnings。
- [x] 为 KiCad/QET/WireViz 建立 round-trip golden fixtures 与“无损或显式失败”契约。

**验收**：直连两脚属于同一网络；U1 多单元只有一个 U1；本地端子重号不误接；多页导入无静默截断；导入结果通过 integrity validation。

**证据**：KiCad 导入按 reference 合并同库多 unit（`kicadUnits`/`kicadMergedUnits`），直接脚对脚导线逐根保留并以星形补齐逻辑连通；QET 全部 diagram 导入为唯一 Sheet，conductor 优先按 `(elementUuid, terminalId)` 解析，歧义/坏端点/不支持节点进入 `warnings`；`golden-fidelity.test.ts` 对 KiCad/QET/WireViz 三组 fixture 与 `.expected.json` 做语义比对并全部通过 `validateDocument`。

### R-06B History 精确回退与跨页表示

- [x] 历史回退直接原子替换已校验 snapshot，或补齐 remove_net/reorder/optional shape。
- [x] 增加 restore 后与 snapshot 深度相等的性质测试。
- [x] 定义 wire 的 owner sheet 或跨页 continuation 模型。
- [x] 按页过滤同步裁剪/重映射 harness/net，并对结果执行完整性校验。

**验收**：仅 nets/数组顺序不同的快照也能精确恢复；跨页 wire 不会在过滤后凭空消失，harness 不再引用已移除 wire。

**证据**：`restoreVersionSnapshot` 先对 snapshot 执行 schema + integrity 校验，有效时直接克隆替换为目标文档（`ops` 仅保留为诊断，nets/数组顺序/optional shape 不再丢失），无效时返回 `SCHEMA_INVALID`/`INTEGRITY_INVALID` 且当前文档不变。`Wire.sheetId?` 定义 owner sheet（缺省取 source 端点页），`filterDocumentBySheet` 默认将跨页 wire 的远端端点作为 boundary node 保留，并同步裁剪 nets、重映射 harness.wireIds、清理悬空 harnessId/linkId/interfacePortId；画布与 booklet 传 `includeCrossSheetBoundary:false` 只绘制本页。新增 history 精确恢复与跨页过滤回归；IR 232/232、全仓 517/517 通过。

### R-07 DSH runtime、审批与 Web Client 真正接入

- [x] 按当前 DSH 契约补齐 `dsh.client` manifest。
- [x] client 构建产物使用 `__ModuleLoader__.load` 注册。
- [x] 按当前 Sidebar 契约注册 `kind/title` 与 body factory，并绑定 iframe window/origin。
- [x] host `apply()` 注入 elecanvs system prompt 与 orchestrator（system prompt 已按会话 workspace 动态注入；orchestrator 计划仍需接入运行时）。
- [x] 用 `tools/pre-execute`/guard 对 mutation 与 `outPath` 执行确定性审批。
- [x] `cordis.patch.yml` 移除本机绝对路径（相对 patch 的 `./packages/...` 入口 + `!!js process.env.ELECANVS_ROOT || process.cwd()` 回退），rootDir 在会话内始终按 `exec.agent.session` → `workingDirectory.get` 解析（P2-5，2026-12-25）。
- [x] 安装/发布预检与 npm 打包包含 client bundle（`release:check` 校验 manifest/dist，`npm pack --dry-run` 已确认包含 `dist/client.bundle.js` 与 `dist/client.d.ts`）。
- [x] 声明并验证 DSH 兼容矩阵（P4-3，2026-12-26：已验证 0.1.2-rc.1 / 0.1.5-rc.2 / 0.3.0-rc.5，见 [DSH_INTEGRATION.md](DSH_INTEGRATION.md)）。
- [x] 真实 Web 会话验证右侧栏、iframe、hello/session、preview/apply/undo（R-21/R-22 已在 DSH 0.3.0-rc.5 Web 验证侧栏握手与真实模型预览→允许一次写回→拒绝不变）。
- [x] host 不可用、origin 不匹配、session 失效时客户端有明确错误（2026-12-25：编辑器 iframe 启动即向父窗口发 `boot` 消息上报 `editorOrigin` / `allowedHostOrigin`，host 在 `hello` 前校验 origin，错误统一经 `postMessage` error 回传；`EDITOR_UNAVAILABLE` / `HANDSHAKE_TIMEOUT` / `ORIGIN_MISMATCH` / `INVALID_SESSION` 均带说明与修复提示，`hostBridge.test.ts` 3 项新增用例、`bridge-protocol` 12 项通过）。
- [x] 复合意图返回 `clarify` 追问拆分；未知 mutation 明确 `unsupported`（`orchestrator.ts` + 单测 + eval 18 条，P2-5，2026-12-25；P4-2，2026-12-26 起由 `workflowGuard.ts` 在 `tools/pre-execute` 运行时强制：`clarify` / `unsupported` 拒绝写类工具，补充指令后重规划放行；eval 20 条）。

**验收**：干净 clone + profile + patch 启动后无需手工注入脚本即可出现 elecanvs 侧栏并完成一次经批准的 AI Patch 闭环；两个 Session 使用不同 project root 时互不可见/不可写。

**进度（2026-12-25）**：`dsh.client` manifest、client bundle、真实 Sidebar 注册、host system prompt 与写审批已接入；`createElecanvsTools` / `createTerminalTools` 支持 `execute(args, exec)` 并通过 `workingDirectory.get(exec.agent.session)` 按会话解析 workspace，缺失 session、缺失 workingDirectory、远程 host 均 fail closed；并发两会话读写路由已有单测；`release:check` 已校验 client 产物，npm 打包确认包含 bundle/declarations。R-20F 已补齐 `pnpm run dsh:patch` 可移植 patch 生成器与 `DSH_INTEGRATION.md`（DSH 0.3.0-rc.5 兼容声明）；R-21/R-22 已完成真实 Web 侧栏握手与真实模型预览/批准/拒绝写闭环验收。P2-5 已把 `cordis.patch.yml` 改为相对入口 + `!!js` rootDir，并补齐 orchestrator 对未知 mutation / 复合意图的规划与测试（仍为建议性计划，未接入运行时强制）。P4-2（2026-12-26）已补齐 `workflowGuard.ts` 运行时强制（`apply()` 单一 pre-execute 监听：guard 先于写审批，`[WORKFLOW_BLOCKED]` 结构化拒绝；`elecanvs_import_kicad` 补进写审批分类）。P4-3（2026-12-26）已补齐 DSH 版本兼容矩阵与 `apply()` 运行时版本提示（`dshVersion.ts`）；R-07 完成。

### R-08 桥接协议共享包

- [x] 抽零依赖 `@elecanvs/bridge-protocol`。
- [x] 共享消息类型、origin/session/requestId validators、错误码。
- [x] host/editor 均改为消费公共协议。
- [x] 增加双向消息契约测试与恶意 origin/payload 测试。

**验收**：host 与 editor 不再各自维护安全校验逻辑；协议漂移在编译或测试阶段失败。

**进度（2026-12-25）**：新增 `packages/bridge-protocol`（零运行时依赖，`src/index.ts` 为唯一协议实现）；`dsh-plugin/src/bridge.ts` 保留为 re-export 别名，`dsh-plugin` 的 host/client 仍经别名消费；`editor/src/hooks/useDshBridge.ts` 删除本地 origin/source/payload/session/revision 重复校验，改用 `isValidOrigin`、`validateBridgeHostMessage`、`checkBridgeSessionAndRevision`，只保留 IR 业务处理。新增 `contract.test.ts` 4 项（host→editor→host 全消息 round-trip、伪造来源/非法 payload/未知类型、origin spoofing、握手/会话隔离/revision），连同既有 6 项共 10 项协议测试通过。

### R-09 工具写路径安全加固

- [x] 统一路径解析、rootDir 边界与符号链接策略。
- [x] 写入前检查文件大小、文档规模与输出配额。
- [x] 覆盖、同源、权限拒绝、磁盘满返回结构化错误。
- [x] 对 `apply_patch`、`terminal_*`、`elecanvs_import_*`、`terminal_export` 做统一安全测试矩阵。

**验收**：所有工具写路径都有越界/覆盖/容量/失败恢复测试，且不泄露敏感信息或绝对路径。

**进度（2026-12-25）**：`WriteGateway` 统一限制文档/文本输出与目标文件为 16 MiB（`maxDocumentBytes`/`maxTextBytes` 可配置），`loadDoc` 与导入源读取增加 16 MiB 上限；锁内再次校验路径与符号链接，拒绝目标在写入前变化。新增 `PERMISSION_DENIED`、`DISK_FULL`、`FILE_TOO_LARGE`、`OUTPUT_TOO_LARGE` 结构化错误码；`EACCES/EPERM/EROFS`、`ENOSPC/EDQUOT` 映射不再泄露 raw errno 文本或绝对路径，JSON 解析错误与文件读取错误也改为稳定消息。新增 gateway 大小/权限/符号链接/errno 映射测试与导入源大小/权限测试，既有 apply_patch、terminal_*、terminal_export 写入审批/覆盖/ERC 测试矩阵保持通过。

## 3. M2：editor 状态内核与渲染（P1，长期主工作）

### R-10 建立 EditorStore/reducer

- [x] 文档、history、preview、selection、active sheet 归一到一个状态所有者（`editorWorkspace.ts`：`EditorWorkspaceState { document, activeSheetId, selectedId, selectedNodeIds }` 单一 reducer，文档变化后自动 reconcile 失效选择/页）。
- [x] 用 command/reducer 表达 add/update/delete/undo/redo/apply preview（`editorCommands.ts` 纯函数 `add-device / add-group / add-reference / add-power-bus / update-device / delete-entity`；`apply-preview` 原子提交为一步可撤销历史）。
- [x] 消除 render 期 ref 同步；ref 仅保存稳定句柄或非渲染状态。
- [x] 所有面板通过明确 view model/action 写入，不再各自解析 base/effective doc（App 统一解析 `effectiveDoc`/view model 并传入面板；Phase 4 P4-1 起四个面板全部改为 `onCommand` → `editorCommands` 领域 command → workspace store 写入）。

**验收**：undo/redo、preview、selection、active sheet 可由纯函数状态机测试；App 不再承担全部状态协调。

**进度（2026-12-25，完成）**：`editorStore.ts`（`editorDocumentReducer`：`commit/replace/preview/clear-preview/apply-preview/undo/redo`）与 `editorWorkspace.ts`（`editorWorkspaceReducer`：`document/select/select-nodes/set-active-sheet`，文档变更后 reconcile 指针）成为唯一状态所有者；`useEditorWorkspaceStore` 取代三个独立 `useState` 与 render 期 ref 同步；`editorCommands.ts` 提供 add/update/delete 纯函数 command，`useCanvasCommands.ts` 全部改用。新增 `editorWorkspace.test.ts` 11 项、`editorCommands.test.ts` 5 项，editor 233 项单测、typecheck/build、E2E 门禁 33 项通过。P4-1 已补：`PropsPanel` / `TerminalPanel` / `RelayStripPanel` / `SheetPropsCard` 全部改为 `onCommand`，`editorCommands.test.ts` 12 项。

### R-11 稳定 Graph 与增量渲染

- [x] Graph 生命周期与文档/preview 解耦。
- [x] 文档变化改为 cell diff/局部更新，避免全量 `removeCells/addCell`。
- [x] preview 使用 overlay 或独立事务层，不触发 Graph dispose（`previewDoc/previewDiff` 与已提交 doc/history 隔离，`apply-preview` 原子提交为一步历史；渲染走 cell diff 增量更新，不 dispose Graph）。
- [x] 监听器只绑定一次，变化时更新引用。
- [x] 建立 500/1000/2000 图元基准与回归阈值（`benchmark-x6.mjs` + `perf:gate` 预算 6000/11000/10000 ms；P2-1/P2-3 已接入 CI）。

**验收**：普通编辑与 preview 不再全图重建；2000 图元首屏可交互，普通编辑 p95 有明确预算。

**进度（2026-12-25，完成）**：`graphCellDiff.ts` + `x6Adapter.ts` 增量渲染（原地更新/按 diff 增删）；`editorStore` 的 `previewDoc/previewDiff` 为独立事务层，`apply-preview` 原子提交、`clear-preview` 回滚且不触碰已提交 doc/history；`useElecanvsGraph` 不再因 preview dispose Graph（`incremental-render.spec.ts` 验证 DOM 身份复用）。性能基准 `benchmark-x6.mjs` + `perf:gate` 阈值（6000/11000/10000 ms）已在 P2-1/P2-3 接入；首屏 LOD 预判与滞后带让 2000 档从 37.4 s 降到 4.8 s。

### R-12 preview 事务语义统一

- [x] 明确 preview 期间只读或“应用后编辑”。
- [x] 属性、添加、删除、文本、端子、布局等入口共用同一 preview guard。
- [x] apply/reject 为原子 command，清理相关 selection/trace/highlight。
- [x] 增加 preview → 属性编辑/添加/布局/reject 的测试矩阵。

**验收**：不存在“某入口静默丢弃 preview，另一入口偷偷应用 preview”的不一致行为。

**进度（2026-12-25，完成）**：`App.tsx` 的 `commitDoc`/`updateBaseDoc` 统一拒绝 preview 期间的文档写入；`handleUndo`/`handleRedo`、添加/粘贴/复制/删除/文本/导入/模板/页面操作、端子编辑与 `handleAutoLayout` 均复用同一 guard。属性面板与端子面板在 preview 期间用 disabled fieldset 锁定，`AiPatchPanel` 显示只读提示；`useDshBridge` 对 `load_document`/`preview_patch`/`apply_patch` 返回 `PREVIEW_ACTIVE`，画布拖拽/连线通过 `useElecanvsGraph` 的 ref guard 禁止。apply/reject 清理 selection、trace、terminal highlight、context menu 与 pending focus，并保持撤销/重做栈一致。新增 `preview-readonly.spec.ts` 2 项与 `dsh-bridge.spec.ts` 1 项 E2E；全仓 565/565 单测、E2E 54/54、typecheck/build 通过，lint 0 error。

### R-13 undo/redo 状态 reconcile

- [x] undo/redo 后校验 activeSheetId 是否存在。
- [x] selection、trace、terminal highlight、属性面板目标统一清理或回退。
- [x] 提供纯函数 `reconcileEditorTransientUiState` 并单测。
- [x] 增加删除选中对象后 undo 的 E2E（并验证属性面板不再编辑幽灵对象）。

**进度（2026-12-25，完成）**：新增 `editorStateReconcile.ts`，以纯函数统一收敛 activeSheet、selectedId、selectedNodeIds、traceFrom/traceTo、traceResult 与 highlightedTerminalUnit；`handleUndo`/`handleRedo` 成功回退后调用 `reconcileUiAfterHistory`，切页时清理 context menu / pending focus，selection 失效时同步 `graph.cleanSelection()`。新增 4 项单测与 `undo-state.spec.ts` 1 项 E2E；全仓 565/565 单测、editor 52/52 单测通过；`--workers=2` 时 E2E 55/55 通过。另一次本机在 swap 已用 10.3/11.2 GB 的压力下出现与断言无关的 `page.goto`/`page.reload` 超时，属环境资源问题，验证 E2E 前需确认内存余量。

**验收**：任何 undo/redo 后都不会进入“文档存在但画布空白/属性面板指向幽灵对象”的状态。

### R-14 持久化可靠性

- [x] 草稿按 documentId 分槽，显示文档名与保存时间。
- [x] pagehide/visibilitychange 尽力 flush。
- [x] IndexedDB 写失败在 UI 可见，并提供立即下载 IR。
- [x] 历史按 documentId 建索引，增加全局条数/字节预算与 LRU 清理。
- [x] 自定义符号迁移 IndexedDB，失败不再吞掉。

**验收**：1.2 秒内关闭页面可恢复最近状态；多文档草稿互不覆盖；配额失败有提示与导出兜底。

**进度（2026-12-25，完成）**：

- `draftStore.ts` 按 `draft:<documentId>` 分槽，`listDrafts()` 返回每文档最新草稿（兼容旧 `active` 槽并迁移后删除）；`clearDraft(id)` 只清指定文档。草稿横幅显示文档名与 `savedAt` 本地时间。
- App 增加 `pagehide` / `visibilitychange(hidden)` 尽力 flush；自动保存失败显示 `pill.warning` 并给出「下载 IR」；`flushBeforeReplacement` 同样上报警告。
- `historyStore.ts` DB v2 建立 `by-documentId` 索引；`putSnapshot(snapshot,max,budget)` 在单文档 30 条上限外，增加全局 120 条与 8 MiB 预算，按最旧非新快照 LRU 清理。
- 新增 `customSymbolStore.ts`，自定义符号主存储迁至 IndexedDB（保留 localStorage 镜像与首次迁移），读写失败通过持久化警告暴露。
- 新增 `draftStore.test.ts` 4 项、`historyStore.test.ts` 4 项、`customSymbolStore.test.ts` 2 项、`e2e/persistence.spec.ts` 2 项。editor 单测 62/62，非 editor 517/517（两段分别执行；系统 swap 10.3/11.2 GB 时全仓单次执行出现 Vitest worker 启动超时），相关 E2E 18/18，typecheck/build/format/lint 通过（lint 0 error / 41 warnings）。

### R-15 性能门禁

- [x] 固定 500/1000/2000 图元 fixture 与硬件说明。
- [x] 指标包含首屏、普通编辑、preview、undo、切页、布局。（首屏/ELK 见 `perf:gate`；编辑/preview/undo/切页见 `e2e/interaction-performance.spec.ts`）
- [x] 先建立基线，再设 CI 阈值；超阈值给出回归报告而非只存 JSON。

**建议初始目标**：500 图元首屏 < 1.5 s；2000 图元首屏 < 5 s；preview/undo 不触发全图重建。最终目标按实测调整。

**进度（2026-12-25，R-15A 部分完成）**：

- 新增 `scripts/performance-gate.mjs` 与 `pnpm run perf:gate`：每次新跑 Node 核心基准（validate/summarize/ERC/ELK），并与 `docs/benchmark-x6.json` 的 500/1000/2000 首屏导入渲染基线比对；输出 `docs/performance-gate-report.md`，超预算退出码 1 并列出回归项。
- 预算：validate ≤150ms、summarize ≤100ms、ERC ≤250ms、ELK ≤1200ms；X6 首屏中位 500 ≤8s、1000 ≤20s、2000 ≤60s。当前基线全部通过；构造 2000 档 99999ms 回归样本时门禁正确 FAIL。
- CI `verify` job 已增加 `pnpm run perf:gate`；X6 基线超过 45 天会给出刷新提醒（需用 `benchmark-x6.mjs` 重新采集）。
- R-15B：新增 `packages/editor/e2e/interaction-performance.spec.ts`，对普通编辑（≤1.5s）、undo（≤1.5s）、preview（≤2.5s）、取消 preview（≤1.5s）、切页（≤1.5s）设宽松墙钟预算并输出 `INTERACTION_METRICS`。2026-12-25 实测 71/58/66/63/230ms，全量 E2E 58/58 通过。剩余：独立专用性能 runner（避免与 E2E 并行争用内存）；当前数字只做数量级回归，不做跨机器排名。

## 4. M3：项目作用域与长期治理（P2）

### R-16 project-scoped SymbolRegistry

- [x] 内置符号库冻结只读（`builtinSymbols.ts` 深度 `Object.freeze` `SYMBOL_LIBRARY`、每个符号、`ports`、`aliases`/`keywords`）。
- [x] editor 实例/项目持有独立 custom symbol registry（`createSymbolRegistry()`，移除 `App.tsx` 所有全局注册表导入；`x6Adapter.ts` 支持注入 `resolveSymbol`）。
- [x] 打开项目替换而不是追加全局符号；保存只打包当前项目资源（`applyImportProject` / `openLocalFolderNow` / `handleRestoreDraft` 均改用 `replace()`，并在 `applyImportDocument` 失败时回滚）。
- [x] 多实例与测试隔离（新增 `packages/symbols/src/registry.test.ts` 14 项与 `packages/editor/src/symbolIsolation.test.ts` 2 项）。

**验收**：打开 B 不继承 A 的符号；保存 B 不夹带 A；测试之间无全局污染。

### R-17 Schema/版本/ID 治理

- [x] canonical JSON Schema 与 TS 类型/运行时一致性检查（已有 `schema.test.ts` 镜像校验；`types.ts` 改为引用 `typeof ELECANVS_SCHEMA_VERSION`）。
- [x] `ELECANVS_SCHEMA_VERSION` 单一来源（清空 `ir/`、`importers/`、`editor/` 全部生产代码中的 `'0.1.0'` 硬编码）。
- [x] 统一 `createId(prefix)`，消除关键路径 `Date.now()` 碰撞（新增 `packages/ir/src/id.ts` 单调计数 + `crypto.randomUUID()`，替换全部 ID 生成处并保留前缀；`id.test.ts` 覆盖 1,000 次同毫秒同步调用零碰撞）。
- [x] `WireLabelPosition.options` 注释解耦渲染器（保持字段形状与既有文档向后兼容）。

**验收**：Schema 升级一次修改 canonical source；同毫秒批量创建无 ID 冲突；IR 类型不依赖渲染器概念。

### R-18 浏览器/Node 依赖边界门禁

- [x] 拆 terminal-core/terminal-dsh，或至少分离 browser/node tsconfig（新增 `tsconfig.browser.json`：`types: []`、显式列出浏览器入口、排除 `dsh.ts`；`typecheck` 先跑浏览器程序再跑 Node 程序）。
- [x] CI 检查 workspace 循环、未声明依赖、跨包相对导入（`scripts/check-architecture.mjs`；测试与 `examples/` 读取作为显式例外）。
- [x] CI 检查 browser entry closure 不出现 `node:`/dsh-utils（扫描 6 个 browser-safe 包，`terminal-plugin/src/dsh.ts` 为唯一 Node 入口例外）。
- [x] 对包入口变化做 architecture fitness test（`scripts/check-architecture.test.mjs` 8 项，含 browser tsconfig 防 Node 类型回退）。

**验收**：误把 Node 依赖重导进浏览器入口时，CI 在构建前失败并给出清晰路径。

**进度（2026-12-25，完成）**：

- 新增 `pnpm run arch:check` / `arch:test`：禁止依赖清单、browser-safe 包 Node 内置导入、editor 反向依赖 DSH Node 包、workspace 循环、未声明 workspace 依赖、生产源码跨包相对导入；7 项自测全部通过，当前仓库检查通过。
- `.github/workflows/ci.yml` 在 Lint 后执行 `arch:test`、`arch:check`，并在 Test 后新增 `pnpm run test:coverage` 覆盖率门禁。
- `terminal-plugin` 新增 `tsconfig.browser.json`，浏览器程序 `types: []` 且显式列出 `index/types/engine/exportSchedule/render`，排除 `dsh.ts`；`typecheck` 先校验浏览器程序再校验 Node 程序。架构门禁校验该配置必须存在、types 为空、include 不得含 `dsh.ts` 或通配。
- 未把测试与 examples 读取的跨包相对导入纳入强制（当前显式例外）。

### R-19 editor 测试接入根链

- [x] 为 editor 增加 `test` script 并接入根 `test`/`test:coverage`（根 `pnpm test` 当前 8 包全部执行，586 项）。
- [x] 覆盖 App/store、useElecanvsGraph、x6Adapter、canvasOps、historyStore、draftStore。
- [x] 将高风险 E2E 纳入发布前检查。

**验收**：默认 `pnpm run test` 能发现 editor 核心状态回归，而不是只测 IR/工具包。

**进度（2026-12-25，完成）**：新增 `canvasOps.test.ts` 7 项（align/distribute/positionsEqual），editor 69/69；已有 editorStore、graphCellDiff、draftStore、historyStore 等单测。**P2-6** 补齐 `harness.html` + `src/testHarness.tsx` 真实 X6 画布入口与 `e2e/graph-harness.spec.ts` 4 项（设备/端口/标签/导线 DOM 契约、原地重渲染、删除清理、LOD 切换、卸载重挂），并入 `test:e2e:gate`（32 项 / 10 文件）；App 主体仍由 `e2e/editor.spec.ts` 等 98 项 E2E 覆盖。

### R-20 架构与文档防回退

- [x] 对 App/大 hook 设行数与复杂度告警/门禁（`check-architecture.mjs` 行数预算：App.tsx 3400、i18n.tsx 1150、x6Adapter.ts 1150、terminal engine 1600/dsh 1300、hierarchy 1350、domainTemplates 1600；新增 1 项自测，arch:test 9 项）。
- [x] 对 react-hooks/ref/purity 警告分批清零（R-20C–R-20E 已清零，`pnpm run lint` 0 error / 0 warnings）。
- [x] 同步 PLAN/HANDOFF 的真实状态与已知风险（HANDOFF 新增 2026-12-25 快照；README/AGENTS/OPTIMIZATION_PLAN 同步计数与门禁命令）。
- [x] 每 Sprint 记录性能、覆盖率、P0 缺陷与未解决风险（`docs/SPRINT_METRICS.md` 基线 + 每 Sprint 记录行，0.6.0 已补记）。

**验收**：Phase 2“已完成”不会被 App 重新增长为 God component；文档完成度与工程成熟度一致。

**进度（2026-12-25，完成）**：HANDOFF/README/AGENTS/OPTIMIZATION_PLAN 已同步；大文件行数预算门禁已接入架构检查；hooks warning 清零（lint 0/0）；`docs/SPRINT_METRICS.md` 记录基线与各 Sprint 行。

## 5. 推荐执行顺序与里程碑

### 里程碑 A：数据不再丢（R-01～R-05）

出口条件：非法文档不可持久化；跨项目覆盖被阻止；保存失败可恢复；布局旧结果不可覆盖新工作；外部桥接不会被误删。

### 里程碑 B：领域与集成一致（R-06～R-09、R-06A、R-06B）

出口条件：端子排与连通性单实现；导入无静默丢线/误接；历史回退精确；DSH Web 侧栏真实可用；桥接协议共享；工具写路径安全矩阵通过。

### 里程碑 C：editor 内核可控（R-10～R-15）

出口条件：状态机可单测；preview/undo/layout 行为确定；Graph 不再全量重建；大图性能有预算。

### 里程碑 D：长期不退化（R-16～R-20）

出口条件：项目符号隔离；Schema/ID 单源；包边界与 editor 测试进入 CI；文档和架构门禁持续生效。

## 6. 每轮 Review 建议关注

- 新增公共写入口是否经过 R-01 gateway。
- 新增异步任务是否带 documentId/revision guard。
- 新增 state/ref 是否扩大 App 的所有权范围。
- 新增领域规则是否只有一份实现。
- 新增包依赖是否保持单向与浏览器安全。
- 新增测试是否进入默认 CI，而非只在临时脚本中运行。
- 新增“完成”声明是否有性能、数据安全与真实 E2E 证据。

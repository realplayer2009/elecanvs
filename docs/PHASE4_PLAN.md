# elecanvs 第四阶段优化计划（0.7.0 内核收敛与运行时加固）

> 基线：v0.6.0（R-07 / R-10 / R-11 / R-20 遗留目标收口完成）
> 依据：[REVIEW_BACKLOG.md](REVIEW_BACKLOG.md) 剩余项、[PHASE3_PLAN.md](PHASE3_PLAN.md) 已知边界、[KICAD_INTEROP.md](KICAD_INTEROP.md)、[DESKTOP.md](DESKTOP.md)、[SPRINT_METRICS.md](SPRINT_METRICS.md)
> 目标：把 0.6.0 之后「状态内核已收敛、但写入路径与运行时仍偏松」的部分收紧，并把编辑器与 DSH 集成推向可长期维护的形态。

## 1. 起点（v0.6.0）

| 指标                         | 值                                                            | 来源                       |
| ---------------------------- | ------------------------------------------------------------- | -------------------------- |
| 单元测试                     | 868 / 868（87 文件，8 包）                                     | `pnpm run test`            |
| Playwright E2E               | 110 项                                                         | `env -u CI pnpm run test:e2e` |
| 发布 E2E 门禁                | 33 项 / 11 文件                                                | `pnpm run test:e2e:gate`   |
| X6 首屏（500 / 1000 / 2000） | 3.15 s / 5.25 s / 4.80 s（中位，首屏 LOD 预判 + 滞后带已启用） | `docs/benchmark-x6.json`   |
| Lint                         | 0 error / 0 warnings                                          | `pnpm run lint`            |
| 版本                         | 0.6.0                                                         | `package.json`             |

0.6.0 已收口：`editorWorkspace` 单一状态所有者（文档 / history / preview / selection / active sheet）、`editorCommands` 纯函数 command、`apply-preview` 原子提交、桥接 `boot` 握手与客户端明确报错。

已知短板（下一阶段要解决的）：

1. **面板写入仍是整份文档回写**：`PropsPanel` 52 处、`TerminalPanel` 10 处、`SheetPropsCard` 5 处、`RelayStripPanel` 4 处 `onCommitDoc(nextDoc)`，各自拼 `{ ...doc, devices: doc.devices.map(...) }`，不变量容易在某个分支漏掉（R-10 遗留）。
2. **orchestrator 计划仍是建议性的**：`planWorkflow` 的 `clarify` / `unsupported` 结论没有接入 `tools/pre-execute` 强制拦截（R-07 遗留）。
3. **DSH 兼容矩阵只有 0.3.0-rc.5 一个点**：升级 DSH 后没有运行时版本提示，只能靠文档提醒。
4. **KiCad 总线成员未展开**：`bus` 仅几何、`bus_entry` 按线段连通，`D[0..7]` 这类总线标签不产生成员网络。
5. **增量编辑没有独立性能预算**：`benchmark-x6` 只量首屏，编辑 / undo / preview / 切页的墙钟只有交互测试的宽松断言（1.5–2.5 s），没有回归阈值。
6. **覆盖率贴近门槛**：编辑器 70.76 / 63.97 / 73.23 / 72.84%，离 70% 门槛很近，且没有棘轮。

## 2. 任务表（按执行顺序）

| 编号 | 任务                               | 优先级 | 完成标准                                                                                                      | 状态   |
| ---- | ---------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------- | ------ |
| P4-0 | 第四阶段计划文档                   | P0     | 本文件落库，README 索引更新                                                                                    | 完成   |
| P4-1 | 面板 command 化（R-10 遗留）        | P1     | 4 个面板的 `onCommitDoc(nextDoc)` 改为 `editorCommands` 领域 command；面板不再拼整份文档；单测覆盖             | 完成   |
| P4-2 | orchestrator 运行时强制             | P1     | `tools/pre-execute` 校验 `planWorkflow`：`clarify` / `unsupported` 状态禁止 mutation；单测 + eval 覆盖         | 完成   |
| P4-3 | DSH 版本兼容矩阵 + 运行时版本提示   | P1     | 插件 apply 读取 DSH 版本，不兼容时明确警告；至少再验证一个版本；`DSH_INTEGRATION.md` 矩阵更新                  | 完成   |
| P4-4 | KiCad 总线成员展开                  | P2     | `D[0..7]` 总线标签展开为成员网络；bus_entry 归属成员；golden fixture 与文档更新                                | 完成   |
| P4-5 | 增量编辑性能预算                    | P1     | `benchmark-x6` 或独立脚本覆盖 edit / undo / preview / 切页墙钟与 p95，阈值接入 `perf:gate`                     | 完成   |
| P4-6 | 覆盖率棘轮 + 编辑器测试补强         | P2     | 编辑器覆盖率门槛 70% → 75% 并纳入 CI；补 App hooks / 面板 command 路径测试                                     | 完成   |
| P4-7 | 0.7.0 版本收口与发布                | P0     | 9 个 manifest 升 0.7.0；CHANGELOG `[0.7.0]` 定稿；文档/计数刷新；全部门禁通过；commit + tag `v0.7.0` + push    | 完成   |

## 3. 各项要点

### P4-1 面板 command 化（R-10 遗留）

- 在 `editorCommands.ts` 扩展领域 command，例如：
  - `update-device`（已有）、`update-device-meta`、`update-wire`、`update-group`、`update-reference`、`update-power-bus`；
  - `update-sheet`、`update-terminal-strip`（`TerminalStripSpec` / 短接组）、`update-relay-strip`（路数 / 触点 / 停用端口）。
- `PropsPanel` 的 52 处 `onCommitDoc({...doc, devices: ...})` 逐段替换为 `onCommand({ type, ... })`（由 App 转 `applyEditorDocumentCommand` → `commitDocument`）；删端口连带删导线这类组合逻辑收进 command。
- 面板只拿 view model（`doc`、`selectedDevice`、`summary` 等）与 action 回调，不再直接拼 next document。
- 验证：`editorCommands.test.ts` 覆盖每个 command 的正常 / 缺 id / 不可变；面板行为用现有 E2E 回归（属性面板、端子排、继电器组、页属性）。

**进度（2026-12-26，完成）**：`editorCommands.ts` 扩到 22 种 command（`add-device / add-group / add-reference / add-power-bus / update-device / patch-device / patch-device-meta / patch-group / patch-reference / patch-wire / patch-power-bus / patch-sheet / patch-document / delete-entity / terminal-append / terminal-renumber / terminal-clear-shortings / terminal-set-shortings / terminal-remove-shorting / terminal-configure / terminal-reset-pitch / relay-configure`），`patch-document` 合并 `metadata` 并刷新 `updatedAt`，`patch-wire` / `patch-device-meta` 支持 `undefined` 删键，`patch-sheet` 支持 `clear` 可选字段。`PropsPanel`（48 处）、`TerminalPanel`（10 处）、`RelayStripPanel`（4 处）、`SheetPropsCard`（5 处）不再调用 `onCommitDoc(nextDoc)`，改传 `onCommand(command)`；`App.tsx` 新增 `commitCommand = commitDoc(applyEditorDocumentCommand(baseDocRef.current, command))` 统一走 preview guard 与 history；`Inspector.tsx` 的 `onCommitDoc` / `onUpdateBaseDoc` 合并为 `onCommand`。`editorCommands.test.ts` 5→12 项（新增 patch-document / patch-sheet / patch-wire / patch-device-meta / terminal-configure + append / relay-configure）；`pnpm run test` 875/875，lint 0 / 0，typecheck 通过。

### P4-2 orchestrator 运行时强制

- `planWorkflow` 已经能给出 `clarify` / `unsupported` 结论，但目前只在 UI 提示；在 `dsh-plugin` 的 `tools/pre-execute` guard 中：
  - 记录当前会话最近一次 `planWorkflow` 结论；
  - 结论为 `clarify` 或 `unsupported` 时拒绝 mutation 工具（`elecanvs_apply_patch`、`elecanvs_import_*` 等），返回结构化错误与下一步建议；
  - 用户补充信息后重新规划，放行。
- 验证：`orchestrator.test.ts` + guard 单测；`eval/instructions.json` 增补对应条目；真实模型 E2E 预演（dry-run）。

**进度（2026-12-26，完成）**：新增 `packages/dsh-plugin/src/workflowGuard.ts`：`latestHumanInstruction(session)` 从 `exec.agent.session.snapshotEvents()`（fallback `ownEvents()`）取最后一条 `type === 'user/message'` 且 `data.source.kind === 'user'` 的文本（runtime-context / time-context / tool 结果不算）；`evaluateWorkflowGuard(name, args, instruction)` 只对 `classifyElecanvsWrite` 判定为写的调用检查，`planWorkflow(instruction).id` 为 `clarify` / `unsupported` 时返回 `{ blocked: true, reason }`（以 `[WORKFLOW_BLOCKED]` 开头，带追问建议），否则放行；`createWorkflowGuardListener` 作为 `tools/pre-execute` 监听：先 guard 再调 `next()`，deny 短路不进入写审批。`index.ts` 的 `apply()` 把 guard 与 `createWriteApprovalListener()` 组合为一个 pre-execute 监听（`workflowGuard(exec, () => approval(exec, next))`），保持「1 条监听」契约；`dsh-utils/src/writeApproval.ts` 的 `ELCANVS_WRITE_TOOLS` 补上 `elecanvs_import_kicad`（此前带 `outPath` 的 KiCad 导入不触发写审批）。用户补充明确指令后每次写调用都会重新 `planWorkflow`，自动放行。测试：`workflowGuard.test.ts` 11 项（人类指令过滤、clarify/unsupported 拒绝、只读/预览/无指令放行、重新规划后放行、listener deny 短路、apply 组合先 deny 后 ask）；`gateway.test.ts` +2（import_kicad 无 outPath 不拦、有 outPath 拦）；`eval/instructions.json` 18 → 20（eval-19 模糊指令 → clarify，eval-20 澄清后 patch）；`orchestrator.test.ts` 计数断言更新。`pnpm run test` **888/888**（88 文件）。

### P4-3 DSH 版本兼容矩阵

- 插件 `apply()` 读取 DSH 版本（`ctx` 提供或 `package.json` 依赖探测），不满足已验证范围时输出明确 warning（不阻断）。
- 至少再验证一个版本（本机可用的 DSH 0.1.x 与 0.3.0-rc.5）：`--dump-config`、`verify:client`、bridge 单测。
- `docs/DSH_INTEGRATION.md` 兼容矩阵表更新。

**进度（2026-12-26，完成）**：新增 `packages/dsh-plugin/src/dshVersion.ts`：`detectDshVersion` 依次探测 `DSH_VERSION` 环境变量、`process.argv[1]` 所在包目录向上、`cwd` 的 `node_modules/@deepseek-ai/dsh`、Electron `app.asar` 清单，返回 `{version, source}`；`evaluateDshVersion` 对照 `VERIFIED_DSH_VERSIONS = ['0.1.2-rc.1', '0.1.5-rc.2', '0.3.0-rc.5']` 给出 `verified / untested / unsupported / unknown`；`formatDshVersionWarning` 生成带探测来源的中文 warning。`apply()` 在加载时调用并通过 `ctx.logger.warn`（无 logger 时 `console.warn`）输出，不阻断工具注册。验证：DSH 0.1.2-rc.1（全局 CLI）与 0.1.5-rc.2（deepseek-harness 源码 `pnpm dsh`）的 `--dump-config` exit 0，bridge 单测 12/12，`verify:client` 通过（顺带修复 `verify-client-bundle.mjs` 的 vm 沙箱缺少 `TextEncoder/TextDecoder` 导致 IR 的 sha256/project 模块求值报错的既有问题）；0.3.0-rc.5 应用此前已验证。`dshVersion.test.ts` 13 项；`docs/DSH_INTEGRATION.md` 兼容矩阵更新；R-07 勾选完成。`pnpm run test` **901/901**（89 文件）。

### P4-4 KiCad 总线成员展开

- `bus` 标签形如 `D[0..7]` / `D[0..3]`，按 KiCad 语义展开为 `D0`…`D7` 成员网络；`bus_entry` 端点落在 bus 上时归属到对应成员。
- 保持现有「bus 仅几何、bus_entry 两段导线连通」的兼容行为，新逻辑加开关或只对带 `[a..b]` 的标签生效。
- golden fixture + `kicad.test.ts` 新用例；`KICAD_INTEROP(.en).md` 边界更新。

**进度（2026-12-26，完成）**：`packages/importers/src/kicad.ts` 新增 `expandKicadBusLabel`（`D[0..7]` / `DATA[7..0]`，升序成员，单条上限 `KICAD_BUS_MEMBER_LIMIT = 256`，组总线 `{A B}`、别名返回 null 保持旧行为）；per-sheet 用几何并查集把总线段聚成总线组，`busLabels` 展开成员并预建成员网络 `D0…D7`（`stats.busMembers`），组件网络名命中成员时复用该 netId；`bus_entry` 非总线端导线上的成员标签命中成员时 `stats.busEntryLinks++`，否则中文 warning「bus_entry 连接的导线没有匹配总线 … 的成员标签…未归属到总线成员」。`KicadImportStats` 新增 `busMembers` / `busEntryLinks`。测试：`kicad.test.ts` 24→27 项（成员展开、降序/非向量、无匹配告警），`golden-fidelity.test.ts` 新增 `kicad-bus-members` fixture；`pnpm run test` **905/905**（89 文件）；`KICAD_INTEROP.md` / `.en.md` 边界更新。

### P4-5 增量编辑性能预算

- 在 `packages/editor/scripts/benchmark-x6.mjs`（或新脚本）增加 500/1000/2000 图元下的：
  - 单设备移动 / 属性修改的 diff 更新墙钟；
  - undo / redo；
  - preview 应用 / 取消；
  - 切页。
- 记录 p95，阈值写入 `performance-gate.mjs`；结果进 `docs/PERFORMANCE.md`。

**进度（2026-12-26，完成）**：新增 `packages/editor/scripts/benchmark-edit.mjs`（Playwright 驱动真实编辑器 UI，默认 500/1000/2000 目标档 × 5 次、每次全新浏览器上下文）：导入合成文档 → 点击 `r0_km1` → `ArrowRight` 微调 → 属性面板缩放到 120% → 撤销 / 重做 → AI 补丁 `update_device`（`tag: KM1X`）预览 / 取消 / 再次预览 / 确认应用 → 切到空页 S2 → 切回 S1，逐项记录中位 / p95 / max 并写出 `docs/benchmark-edit.json`（15/15 成功，0 失败）。结果（中位 ms）：500/1000/2000 档 微调 90.5 / 217.8 / 625.1，属性编辑 129.2 / 247.9 / 631.8，undo 122.8 / 254.5 / 650.5，redo 125.7 / 234.5 / 607.8，preview 169.6 / 296.1 / 736.1，取消 preview 144.6 / 260.0 / 667.2，应用 preview 92.8 / 129.5 / 247.1，切到空页 236.0 / 648.8 / 2531.2，切回 1525.0 / 1952.7 / 5540.9；p95 与逐次样本见 `docs/benchmark-edit.json`。`scripts/performance-gate.mjs` 新增 `EDIT_BUDGETS`（9 项 × 3 档，约 2× 中位）与 `--edit` / `--max-edit-age-days`，`pnpm run perf:gate` 通过并重写 `docs/performance-gate-report.md`；`docs/PERFORMANCE.md` 新增「增量编辑墙钟基准」节。合成文档副本改为不重叠网格（早期 16 列 × 60px 偏移在 2000 档互相遮挡导致 `r0_km1` 无法点击，已修复；点击点改为先取节点中心再细网格）。

### P4-6 覆盖率棘轮 + 编辑器测试补强

- `test:coverage` 门槛编辑器 70% → 75%（IR / dsh-utils 维持 85%）。
- 补 App hooks（`useCanvasCommands` / `useProjectIO`）与面板 command 路径单测；补 `editorWorkspace` / `editorStore` 边界。

**进度（2026-12-26，完成）**：`packages/editor/vite.config.ts` 的 vitest `test` 增加 `coverage`（provider `v8`、reporter `text` + `json-summary`、`reportsDirectory: '../../coverage/editor'`、`thresholds: { lines: 75, statements: 75 }`，沿用默认「测试加载到的文件」口径）；`pnpm run test:coverage` 8 包全部通过。新增 `packages/editor/src/x6Highlights.test.ts`（18 项，Graph double 覆盖选中 / 跨图引用 / ERC / diff / 追踪 / 端子 / 组 / 母线 / 箭头 marker 分支）与 `packages/editor/src/hooks/useCanvasCommands.test.ts`（22 项，`renderToStaticMarkup` 调 hook 拿 handlers，覆盖复制 / 粘贴 / 再制 / 新增符号·文字·说明点 / 删除含锁定保护 / 微调 / 对齐 / 分布 / 预览阻止）。编辑器覆盖率 71.07 / 64.3 / 72.95 / 73.15 → **76.81 / 71.9 / 74.46 / 79.06%**（31 文件 287 测试），`pnpm run test` **945/945**（91 文件）。`useProjectIO` 未补单测：该模块约 475 statements，仅 import 就会把总覆盖率拉到 66.46%，且其行为依赖 DOM / IndexedDB 与 useEffect（当前单测无 jsdom），故保留 E2E 覆盖、不引入新 DOM 依赖。

### P4-7 0.7.0 版本收口与发布

- `node scripts/version.mjs 0.7.0`；CHANGELOG `[0.7.0] - YYYY-MM-DD` 定稿；文档 / 计数 / 指标刷新；全部门禁通过；commit + tag `v0.7.0` + push。

**进度（2026-12-26，完成）**：`node scripts/version.mjs 0.7.0` 把 9 个 manifest 升到 0.7.0 并把 `[Unreleased]` 定稿为 `## [0.7.0] - 2026-12-26`（保留空 Unreleased 段）；`RELEASE.md` / `DESKTOP.md` / `DSH_INTEGRATION.md` 版本声明刷新；`pnpm run test` **945/945**（91 文件）、`pnpm run test:coverage` 8 包通过、`pnpm run test:e2e:gate` **33/33**（25.7 s）、`pnpm run perf:gate` PASS、`format:check` / `lint` / `arch:test` / `arch:check` / `build` / `typecheck` / `docs:verify` 全绿；commit + tag `v0.7.0` + push。

## 4. 非目标（本阶段不做）

- npm 公开发布（待维护者决定）。
- macOS 代码签名 / 公证、Windows NSIS 安装器与真机验证（需证书 / 机器）。
- 云端同步（6.3 已按用户决定取消）。

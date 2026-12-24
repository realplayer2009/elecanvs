# elecanvs 开发计划与阶段评估

> 更新日期：2026-12-24
> 基线：`main` @ `222b477`（0.2.0）

## 1. 已交付（Round 1–4 与后续迭代）

| 轮次 / 主题                                       | 交付内容                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **第 1 轮：线段独立移动与持久化**                 | `Wire` 增加 `manualRoute`、`vertices`、`labelPosition`；画布支持拖拽平行线段、增删/拖动折点、拖动线号标签并回写 IR；Undo/Redo、JSON、DXF R12 同步生效；无头 Chrome 拖拽验证                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **第 2 轮：参数化端子排**                         | `TerminalStripSpec`（`unitCount` 1–128、`inCount`/`outCount` 1–4、`orientation`、`numbering`、`kind`）；无损扩缩容，拟删孔位已接线时阻断并提示；新增 `terminal_configure`（`terminal_*` 9 个，总计 21 个 dsh 工具）；画布动态 SVG + 右侧精简表单                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **第 3 轮：交互联动与视觉收口**                   | 画布端子孔 ↔ 右侧端子排面板双向高亮并联动关联导线；机器人 CAN 总线、10kV、柜内样例标签避让（0 重叠）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **第 4 轮：DSH 实机联调与基线**                   | 真实 Cordis/ToolRuntime 挂载 21 工具并实测 `terminal_configure`/`elecanvs_erc`/`elecanvs_export_dxf`；`postMessage` 安全握手（origin/session/revision 校验）；Playwright E2E；git 基线                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **后续迭代**                                      | 多页图纸与跨图引用跳转；母线语义与 ELK 分组框修复；Phase 0 工程化（ESLint/Prettier/CI/`@elecanvs/dsh-utils` 原子写入/Playwright）；Phase 1 IR 强化（JSON Schema/迁移/Patch 扩展/Netlist/可插拔 ERC/修订元数据）；`App.tsx` 拆分（2986 → 891 行）；67 个符号校验与 provenance；SVG/PNG 紧凑导出（SVG 3.0 MB → 63.8 KB，2× HiDPI PNG）；新建空白画布与画布重命名；`pnpm start` 独立静态服务                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Sprint 4：AI 真实闭环与质量门禁（2026-12-24）** | **5.2 提示词与工具编排**：`packages/dsh-plugin/prompts/elecanvs-assistant.md`、`src/prompts.ts`（中英文系统提示词、5 条 few-shot）、`src/orchestrator.ts`（`planWorkflow` 9 种工作流：summary/explain/trace/erc/patch/export/import/terminal/clarify；21 个工具校验；缺失参数追问；patch 固定 summary→erc→预览→确认→写入）、`eval/instructions.json` 10 条双语评测指令（10/10 与计划一致）；**5.3 真实模型 E2E**：`scripts/verify-model-e2e.mjs`（`--dry-run`/`--instruction`/`--timeout`/`DSH_REPO`，临时图纸自动清理）+ `docs/MODEL_E2E.md`，真实 dsh headless 会话（deepseek-flash）4.51 s 调通 `elecanvs_summary` 返回 3 设备/2 导线/1 网络，会话日志确认 tool/call 与 tool/result；**5.4 错误可读性**：`DshToolError` 单行格式 `[CODE] message                                                                                                                                                                                                                                     | path | expected | actual | suggestion`，`loadDoc`/`assertSafePath`/import/apply_patch 统一结构化错误，`PatchIssue`（code/opIndex/op/path/expected/actual/suggestion）随 `PatchResult.issues`返回，Patch 失败保持原子性（applied 0、文件不变、不回传半截文档），写入冲突返回 currentHash/currentRevision 与恢复建议，工具层统一`normalizeToolError` 包装；**质量门禁**：`pnpm run test:coverage`（V8，IR/dsh-utils ≥85%，symbols/importers/terminal-plugin/dsh-plugin ≥70%） |
| **Phase 2 编辑器体验与性能（2026-12-24）**        | **中英文双语界面**（`i18n.tsx`：中文/英文消息表 + 211 条中文源短语英文映射，右上角 EN/中文 切换并持久化，全界面面板/状态栏/对话框/页签本地化）；**67 个符号双语元件说明**（`symbolDocs.ts`：`nameEn`/`descriptionZh`/`descriptionEn`/`usage`/`keywords`/`aliases`，符号卡信息按钮弹出中英双语详情、端口、默认代号）；符号库**搜索**（`searchSymbols` 中英文模糊/前缀/关键词加权评分）、分类/标准/领域过滤、**收藏**、**最近使用**、**自定义符号 JSON 导入/移除**（localStorage 持久化）；**多页 UX**：复制页、拖拽排序、页属性卡（名称/图号/说明）、级联删除非空页并确认、Undo 恢复；**画布操作与可访问性**：左/右/上/下对齐、水平/垂直分布、方向键微调、网格开关、`?` 快捷键面板、`Ctrl/⌘+S` 下载 IR JSON、`Ctrl/⌘+F` 聚焦搜索、ARIA 页签 `role=tab`/`aria-selected`、对话框 `role=dialog`；**ELK 布局移入 Web Worker**（`elkWorker.ts` 独立 1.48 MB 分包，失败回退主线程）；**性能基准**（`packages/editor/scripts/benchmark.mjs`，520/1014/2002 图元，结果见 `docs/PERFORMANCE.md`） |
| **端子排参数化短接组（2026-12-24）**              | `terminal_shorting`（第 10 个端子工具，共 22 个 dsh 工具）与 IR `TerminalShortingGroup`：以共享 `groupId` 的 `bridges` 持久化 `shortingGroups`；`parseTerminalShortingText` 支持 `3 4 5; 20 21 22` / `3-5, 20-22`；`set/add/remove/clear` 短接组与 `GROUP_TOO_SMALL/DUPLICATE_UNIT/UNKNOWN_UNIT/UNIT_CONFLICT` 等结构化错误；`terminal_create/configure` 的 `shorting` 参数原子生效；`terminal_inspect` 输出短接组；网络合并/ERC/SVG/CSV 自动参与；编辑器「短接设定」区：结构化多组行编辑器（每行一组柜内侧插片短接 `shorting_bar`，如 `1 2` → 内部 `1L↔2L` 等电位；支持多组并存、应用/单组取消/全部取消/中英文；面板不提供柜外侧/跳线选项，dsh 写入的此类桥原样保留）；提示词、编排、用户指南同步；E2E 14/14                                                                                                                                                                                                                                                                           |
| **Phase B 通用低门槛 & Phase C 多层嵌套（2026-12-24）** | **Phase A.2**：短接支持 `5-6-7`/`1-2-3` 连字符列表与实时预览；`IoPanel` 导出范围（全部图纸/指定页）、AI 预览提示与重复导入修复；ERC 页签徽标仅统计 `error+warning`（LD-B10 从 `157` 降至 `20`），新增 `提示` 过滤徽标。<br>**Phase B**：IndexedDB 草稿自动保存与恢复提示；`Ctrl+C/V/D` 复制/粘贴/再制与画布右键菜单；4 套通用入门模板弹窗（空白/控制柜/PLC-IO/2 层嵌套框图）；统一 Undo/Redo 引用同步。<br>**Phase C（多层嵌套）**：IR 增量字段（`parentSheetId`/`sheetKind`/`order`/`childSheetId`/`interfacePortId`/`linkId`）、Schema 同步、`hierarchy.ts` 图纸树/成环检测/子图端口绑定/`wrapDevicesAsSubdiagram`；`buildNetlist` 与 `tracePath`/`traceConnectedComponent` 穿透多层；新增 `ERR_SHEET_CYCLE`/`ERR_BROKEN_CHILD_SHEET`/`WARN_UNBOUND_SHEET_PORT`；`elecanvs_summary` 支持 `sheetId`/`sheetTree`；`SheetTree`/`SheetBreadcrumb`、双击下钻、属性面板子图绑定/封装、画布子图块青色虚线与 `↗` 角标、3 层示范样例 `examples/nested-control-cabinet.elecanvs.json`、含可点击目录页的整本多页矢量 PDF 导出 |

## 2. 路线图进度（Phase 0–6，共 36 项任务）

| 阶段                                | 状态                                          | 说明                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 0 工程化与可信基线            | ✅ 完成（6/6）                                | 0.1–0.6 已交付；CI 已修复并纳入 `format:check`（2026-12-24）；`pnpm run test:coverage` 已接入 V8 阈值门禁（2026-12-24）                                                                                                                                                                                                                                       |
| Phase 1 IR Schema/Patch/Netlist/ERC | ✅ 完成（6/6）                                | Draft 2020-12 Schema、迁移层、扩展 Patch、Netlist、ERC 插件化、revision 元数据                                                                                                                                                                                                                                                                                |
| Phase 2 编辑器拆分、体验与性能      | 完成（5/5）                                   | 2.1 组件/hooks 拆分；2.2 符号搜索/过滤/收藏/最近使用/自定义导入/双语详情；2.3 页属性、复制页、拖拽排序、级联删除+Undo、跨图引用；2.4 ELK Web Worker、按页渲染、500/1000/2000 图元基准；2.5 对齐/分布/微调/网格快捷键、Ctrl+S/Ctrl+F、ARIA 与键盘导航                                                                                                          |
| Phase 3 符号库工程化与模板          | 🟡 部分（3.1/3.2 完成；3.3–3.5 未开始）       | 68 个符号（含 `generic_component` 通用可配置元件）、Schema 校验测试、来源清单；**缺** QET/symblr 批量导入、领域模板包、后续扩充                                                                                                                                                                                                                               |
| Phase 4 导入导出与制造交付          | ✅ 本轮完成（4.1/4.3/4.4/4.5 完成；4.2 暂缓） | SVG/PNG/PDF 矢量导出、Excel 多 sheet 报表、QET 导入增强与 DXF/WireViz 保真度测试已完成；CSV 已有；KiCad 按用户要求暂缓                                                                                                                                                                                                                                        |
| Phase 5 DSH/AI 真实闭环             | ✅ 完成（5.1–5.4）                            | 安全握手；中英文系统提示词、few-shot 与 `planWorkflow` 编排（9 工作流/10 条评测指令）；真实模型 E2E（`scripts/verify-model-e2e.mjs`，deepseek-flash 4.51 s PASS）；结构化错误码 + PatchIssue + 原子回滚与冲突恢复。**边界**：真实模型只跑通了只读 `summary` 指令，写路径（apply_patch 预览/确认/撤销）仍由确定性工具测试与编辑器 E2E 覆盖，尚未由模型实际驱动 |
| Phase 6 项目、协作、发布与生态      | ⬜ 未开始（0/5）                              | 项目包/自动保存、版本历史、云同步、npm/Release、教程文档                                                                                                                                                                                                                                                                                                      |

**统计：** 27 项完成、0 项部分完成、9 项未开始（按任务数约完成 75%；Phase 0/1/2/5 已闭环，剩余集中在 Phase 3 部分、Phase 4 与 Phase 6）。

**阶段结论：**

- **已满足的需求**：第 1–4 轮的全部验收目标；"可编辑、可校验、可导出 SVG/PNG、可多页、可被 DSH 工具读写"的工程底座成立。
- **Sprint 4 已交付（2026-12-24）**：5.2 提示词/编排/10 条评测指令、5.3 真实模型 E2E、5.4 结构化错误与原子 Patch、Phase 0 覆盖率门禁全部完成；`pnpm run test` 213/213、`test:coverage` 六包全部达标、`verify-model-e2e.mjs` 真实会话 PASS。
- **尚未满足的关键需求**：真实模型仅跑通只读 summary 闭环；模型驱动的写路径（apply_patch 预览→确认→应用→撤销）与复杂多页图纸的自然语言端到端尚未由真实模型验证（Sprint 3 出口条件部分达成）；长期项目持久化（自动保存/项目包/历史）仍缺失。
- **进度判断**：Sprint 1、2、4（AI 基础闭环）、5、6 均已完成，路线图 27/36 项完成；KiCad 按用户要求暂缓。下一冲刺建议 Sprint 7 项目化/发布。
- **Phase 2 结论**：日常编辑体验（双语、符号发现、多页管理、快捷键与可访问性）已闭环；性能方面 ELK 已离开主线程，2000 图元合成图纸 ERC 约 53 ms、ELK 约 0.31 s（Node 侧），但 X6 整图 DOM 渲染在 2000 图元下仍未单独基准化，按页渲染可规避跨页膨胀。

## 3. 下一步计划

### Sprint 4（已完成，2026-12-24）：质量门禁收口 + AI 真实闭环

> 交付结果：5.2/5.3/5.4 全部完成，覆盖率门禁接入；`pnpm run test` 213/213、`test:coverage` 六包全部达标（IR 92.40%、dsh-utils 93.33%、symbols 97.02%、importers 89.93%、terminal-plugin 88.08%、dsh-plugin 81.63%）、真实模型 E2E PASS（见 [MODEL_E2E.md](MODEL_E2E.md)）。

1. **P0 工程门禁**：确认 CI（Node 22 + pnpm 11，`format:check → lint → build → typecheck → test`）全绿；接入 `test:coverage` 并设阈值（IR/`dsh-utils` ≥ 85%，核心包 ≥ 70%）；处理 Dependabot PR（`dev-tooling` 组升级后 E2E 失败需排查）。
2. **Task 5.2 提示词与工具编排**：新增 `packages/dsh-plugin/src/prompts/system.md`、`examples.md`、`orchestrator.ts`；工作流固定为"读上下文 → 选模板/符号 → 生成 Patch → Schema/ERC 校验 → 预览 → 用户确认 → 应用"；关键参数缺失先追问；建立 10 条真实指令评测集。
3. **Task 5.3 真实模型 E2E**：新增 `scripts/verify-model-e2e.mjs`，用独立测试 profile 跑真实 DSH 会话，验证 `elecanvs_summary/apply_patch/erc/export_*` 调用与侧栏预览/应用/撤销；记录工具轨迹与失败分类。
4. **Task 5.4 工具结果可读性与错误恢复**：统一错误码，错误包含 `path/expected/actual/suggestion`；Patch 失败给修复建议且不回传半截文档；错误快照测试。

**出口条件（达成情况）：** 10 条指令 10/10 与 `planWorkflow` 计划一致（确定性编排层）；真实模型会话跑通 `elecanvs_summary` 只读闭环，写路径预览/确认/应用/撤销由确定性工具测试与编辑器 E2E 覆盖，**尚未由真实模型驱动**；错误可定位到模型/工具/Schema/桥接层。

### Sprint 5（已完成，2026-12-24）：编辑器日常体验与大图性能

> 交付结果：Task 2.2/2.3/2.4/2.5 全部完成；`pnpm run test` 135/135、Playwright E2E 13/13（含英文界面/双语说明/最近使用/Ctrl+F/Ctrl+S/Worker 布局）、`verify-phase2-ui.mjs` 53/53；基准见 [PERFORMANCE.md](PERFORMANCE.md)。

- **Task 2.2**：符号收藏、最近使用、自定义符号（本地持久化），完善搜索面板。
- **Task 2.3 收口**：页属性编辑、复制页、页排序；跨页连线或明确不支持提示。
- **Task 2.4**：建立 500/1000/2000 图元基准脚本；ELK 布局移入 Web Worker 或批量更新；按页渲染；性能结果写入文档。
- **Task 2.5**：系统快捷键（Delete/Ctrl+Z/Ctrl+S/Ctrl+F）与可访问性（焦点管理、aria、键盘导航）。

**出口条件：** 基准数据可复现并达标；快捷键与键盘操作有 E2E 覆盖。

### Sprint 6（已完成，2026-12-24）：制造交付闭环

> 已交付 Task 4.1/4.3/4.4/4.5：PDF 矢量导出（嵌入 Noto Sans SC，画布文本与符号内中文均不乱码）、Excel 多 sheet 报表（文档信息/BOM/接线表/端子排）、QET 导入增强与 DXF/WireViz 保真度测试；Playwright 导出 E2E 已覆盖 PDF 头/字体与 XLSX 结构回读，保真度说明见 [FIDELITY.md](FIDELITY.md)。

- **Task 4.3（已完成）**：PDF 矢量导出（与 SVG 同源、字体/标签不乱码）。
- **Task 4.4（已完成）**：Excel 报表（BOM、接线表、端子排表多 sheet）。
- **Task 4.1（已完成）**：QET 导入增强（容错 XML、稳定 UUID/端口 ID、符号与信号类型映射、首 folio 导入）。
- **Task 4.5（已完成）**：DXF R12 几何保真度与 WireViz YAML 语义往返测试，输出 [FIDELITY.md](FIDELITY.md) 保真度等级说明。
- **Task 4.2（暂缓）**：KiCad 导入/导出按用户要求先不做。

**出口条件：** 导出文件可被 Excel/PDF 阅读器打开；字段与 IR 一致并有 golden 测试；往返差异有报告。

### Sprint 7（约 1–2 周）：项目化、文档与发布

- **Task 6.1**：`.elecanvs` 项目包 + 本地自动保存/崩溃恢复 + 资源清单与安全校验。
- **Task 6.2**：版本历史、差异视图、回退（以新 Patch 实现）。
- **Task 6.4**：先做 GitHub Release 与版本脚本，npm 公开发布待确认。
- **Task 6.5**：中文主文档 + 英文摘要、教程（首张图/多页/端子排/AI 工作流/导入导出），文档示例脚本校验。
- **Task 6.3**：云同步（Obsidian/Flowus/Google Drive/百度网盘）放在最后，要求幂等、可重试、可审计、不自动删除远端文件。

**出口条件：** 新用户按教程独立完成第一张图；项目跨机器可打开；Release 可追溯。

## 4. 风险与待确认

1. **发布方式**：是否发布 npm 公共包（`@elecanvs/*`）还是先只做 GitHub Release？
2. **格式优先级**：PDF、Excel、QET 增强已完成；KiCad 暂缓，后续需要时再排期。
3. **外部符号**：是否接受经 MIT/Apache 许可的外部符号（需记录 provenance）？
4. **协作范围**：是否需要多人实时协作？建议先做项目包 + 自动保存 + 备份，暂不做实时协作。
5. **云同步**：凭据由用户自有、最小权限；同步失败不得影响本地工程。

## 5. 验收命令

```bash
pnpm run format:check
pnpm run lint
pnpm run build
pnpm run typecheck
pnpm run test
pnpm run test:coverage   # V8 覆盖率门禁：IR/dsh-utils ≥85%，其余 ≥70%
node scripts/verify-model-e2e.mjs --dry-run
node scripts/verify-model-e2e.mjs   # 真实模型 E2E（需 dsh 凭据）
env -u CI pnpm run test:e2e   # 本地 shell 设置了 CI=1，需取消以使用系统 Chrome
```

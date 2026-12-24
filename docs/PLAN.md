# elecanvs 开发计划与阶段评估

> 更新日期：2026-12-24
> 基线：`main` @ `eb6e13f`（0.2.0）

## 1. 已交付（Round 1–4 与后续迭代）

| 轮次 / 主题 | 交付内容 |
| --- | --- |
| **第 1 轮：线段独立移动与持久化** | `Wire` 增加 `manualRoute`、`vertices`、`labelPosition`；画布支持拖拽平行线段、增删/拖动折点、拖动线号标签并回写 IR；Undo/Redo、JSON、DXF R12 同步生效；无头 Chrome 拖拽验证 |
| **第 2 轮：参数化端子排** | `TerminalStripSpec`（`unitCount` 1–128、`inCount`/`outCount` 1–4、`orientation`、`numbering`、`kind`）；无损扩缩容，拟删孔位已接线时阻断并提示；新增 `terminal_configure`（`terminal_*` 9 个，总计 21 个 dsh 工具）；画布动态 SVG + 右侧精简表单 |
| **第 3 轮：交互联动与视觉收口** | 画布端子孔 ↔ 右侧端子排面板双向高亮并联动关联导线；机器人 CAN 总线、10kV、柜内样例标签避让（0 重叠） |
| **第 4 轮：DSH 实机联调与基线** | 真实 Cordis/ToolRuntime 挂载 21 工具并实测 `terminal_configure`/`elecanvs_erc`/`elecanvs_export_dxf`；`postMessage` 安全握手（origin/session/revision 校验）；Playwright E2E；git 基线 |
| **后续迭代** | 多页图纸与跨图引用跳转；母线语义与 ELK 分组框修复；Phase 0 工程化（ESLint/Prettier/CI/`@elecanvs/dsh-utils` 原子写入/Playwright）；Phase 1 IR 强化（JSON Schema/迁移/Patch 扩展/Netlist/可插拔 ERC/修订元数据）；`App.tsx` 拆分（2986 → 891 行）；67 个符号校验与 provenance；SVG/PNG 紧凑导出（SVG 3.0 MB → 63.8 KB，2× HiDPI PNG）；新建空白画布与画布重命名；`pnpm start` 独立静态服务 |
| **Phase 2 编辑器体验与性能（2026-12-24）** | **中英文双语界面**（`i18n.tsx`：中文/英文消息表 + 211 条中文源短语英文映射，右上角 EN/中文 切换并持久化，全界面面板/状态栏/对话框/页签本地化）；**67 个符号双语元件说明**（`symbolDocs.ts`：`nameEn`/`descriptionZh`/`descriptionEn`/`usage`/`keywords`/`aliases`，符号卡信息按钮弹出中英双语详情、端口、默认代号）；符号库**搜索**（`searchSymbols` 中英文模糊/前缀/关键词加权评分）、分类/标准/领域过滤、**收藏**、**最近使用**、**自定义符号 JSON 导入/移除**（localStorage 持久化）；**多页 UX**：复制页、拖拽排序、页属性卡（名称/图号/说明）、级联删除非空页并确认、Undo 恢复；**画布操作与可访问性**：左/右/上/下对齐、水平/垂直分布、方向键微调、网格开关、`?` 快捷键面板、`Ctrl/⌘+S` 下载 IR JSON、`Ctrl/⌘+F` 聚焦搜索、ARIA 页签 `role=tab`/`aria-selected`、对话框 `role=dialog`；**ELK 布局移入 Web Worker**（`elkWorker.ts` 独立 1.48 MB 分包，失败回退主线程）；**性能基准**（`packages/editor/scripts/benchmark.mjs`，520/1014/2002 图元，结果见 `docs/PERFORMANCE.md`） |

## 2. 路线图进度（Phase 0–6，共 36 项任务）

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 0 工程化与可信基线 | ✅ 基本完成（6/6） | 0.1–0.6 已交付；CI 已修复并纳入 `format:check`（2026-12-24）；**覆盖率阈值尚未接入** |
| Phase 1 IR Schema/Patch/Netlist/ERC | ✅ 完成（6/6） | Draft 2020-12 Schema、迁移层、扩展 Patch、Netlist、ERC 插件化、revision 元数据 |
| Phase 2 编辑器拆分、体验与性能 | 完成（5/5） | 2.1 组件/hooks 拆分；2.2 符号搜索/过滤/收藏/最近使用/自定义导入/双语详情；2.3 页属性、复制页、拖拽排序、级联删除+Undo、跨图引用；2.4 ELK Web Worker、按页渲染、500/1000/2000 图元基准；2.5 对齐/分布/微调/网格快捷键、Ctrl+S/Ctrl+F、ARIA 与键盘导航 |
| Phase 3 符号库工程化与模板 | 🟡 部分（3.1/3.2 完成；3.3–3.5 未开始） | 67 个符号、Schema 校验测试、来源清单；**缺** QET/symblr 批量导入、领域模板包、后续扩充 |
| Phase 4 导入导出与制造交付 | 🟡 部分（4.3/4.4 部分；4.1/4.2/4.5 未开始） | SVG/PNG 已完成；CSV 已有；QET/WireViz 导入、DXF R12 导出为既有能力；**缺** PDF、Excel 报表、QET 增强、KiCad、往返保真度测试 |
| Phase 5 DSH/AI 真实闭环 | 🟡 部分（5.1 完成；5.2–5.4 未开始） | 安全握手与协议测试完成；**缺**提示词与工具编排、真实模型 E2E、统一错误码与恢复 |
| Phase 6 项目、协作、发布与生态 | ⬜ 未开始（0/5） | 项目包/自动保存、版本历史、云同步、npm/Release、教程文档 |

**统计：** 21 项完成、4 项部分完成、11 项未开始（按任务数约完成 58%；Phase 0 覆盖率门禁与 Phase 3–5 的部分项仍待收口）。

**阶段结论：**
- **已满足的需求**：第 1–4 轮的全部验收目标；"可编辑、可校验、可导出 SVG/PNG、可多页、可被 DSH 工具读写"的工程底座成立。
- **尚未满足的关键需求**：用户用自然语言完成真实多页图纸的端到端闭环（Sprint 3 出口条件）**尚未达成**——目前只有桥接协议与 Mock 测试，没有真实模型评测集与轨迹；制造交付（PDF/Excel）与长期项目持久化（自动保存/项目包/历史）也缺失。
- **进度判断**：相当于完成 Sprint 1、Sprint 2、Sprint 5（Phase 2 编辑器体验与性能），并部分进入 Sprint 3；距 Sprint 3 出口条件仍有明确差距。路线图未给日历截止日，无法判断"是否延期"，但若以"Sprint 3 完成 AI 真实闭环"为目标，当前**未达标**，下一冲刺应集中补齐 5.2–5.4。
- **Phase 2 结论**：日常编辑体验（双语、符号发现、多页管理、快捷键与可访问性）已闭环；性能方面 ELK 已离开主线程，2000 图元合成图纸 ERC 约 53 ms、ELK 约 0.31 s（Node 侧），但 X6 整图 DOM 渲染在 2000 图元下仍未单独基准化，按页渲染可规避跨页膨胀。

## 3. 下一步计划

### Sprint 4（约 1 周）：质量门禁收口 + AI 真实闭环

1. **P0 工程门禁**：确认 CI（Node 22 + pnpm 11，`format:check → lint → build → typecheck → test`）全绿；接入 `test:coverage` 并设阈值（IR/`dsh-utils` ≥ 85%，核心包 ≥ 70%）；处理 Dependabot PR（`dev-tooling` 组升级后 E2E 失败需排查）。
2. **Task 5.2 提示词与工具编排**：新增 `packages/dsh-plugin/src/prompts/system.md`、`examples.md`、`orchestrator.ts`；工作流固定为"读上下文 → 选模板/符号 → 生成 Patch → Schema/ERC 校验 → 预览 → 用户确认 → 应用"；关键参数缺失先追问；建立 10 条真实指令评测集。
3. **Task 5.3 真实模型 E2E**：新增 `scripts/verify-model-e2e.mjs`，用独立测试 profile 跑真实 DSH 会话，验证 `elecanvs_summary/apply_patch/erc/export_*` 调用与侧栏预览/应用/撤销；记录工具轨迹与失败分类。
4. **Task 5.4 工具结果可读性与错误恢复**：统一错误码，错误包含 `path/expected/actual/suggestion`；Patch 失败给修复建议且不回传半截文档；错误快照测试。

**出口条件：** 10 条指令 ≥ 8 条可直接生成合法 Patch；真实模型会话完整跑通预览/确认/应用/撤销；失败能定位到模型、工具、Schema 或桥接层。

### Sprint 5（已完成，2026-12-24）：编辑器日常体验与大图性能

> 交付结果：Task 2.2/2.3/2.4/2.5 全部完成；`pnpm run test` 135/135、Playwright E2E 13/13（含英文界面/双语说明/最近使用/Ctrl+F/Ctrl+S/Worker 布局）、`verify-phase2-ui.mjs` 53/53；基准见 [PERFORMANCE.md](PERFORMANCE.md)。

- **Task 2.2**：符号收藏、最近使用、自定义符号（本地持久化），完善搜索面板。
- **Task 2.3 收口**：页属性编辑、复制页、页排序；跨页连线或明确不支持提示。
- **Task 2.4**：建立 500/1000/2000 图元基准脚本；ELK 布局移入 Web Worker 或批量更新；按页渲染；性能结果写入文档。
- **Task 2.5**：系统快捷键（Delete/Ctrl+Z/Ctrl+S/Ctrl+F）与可访问性（焦点管理、aria、键盘导航）。

**出口条件：** 基准数据可复现并达标；快捷键与键盘操作有 E2E 覆盖。

### Sprint 6（约 1–2 周）：制造交付闭环

- **Task 4.3**：PDF 矢量导出（与 SVG 同源、字体/标签不乱码）。
- **Task 4.4**：Excel 报表（BOM、接线表、端子排表多 sheet）。
- **Task 4.1 / 4.5**：QET 导入增强（wire/terminal 映射）与 DXF/WireViz 往返保真度测试，输出保真度等级说明。
- **Task 4.2**：KiCad 导入/导出按用户优先级排期。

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
2. **格式优先级**：PDF、Excel、QET 增强、KiCad 哪个最急需？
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
env -u CI pnpm run test:e2e   # 本地 shell 设置了 CI=1，需取消以使用系统 Chrome
```

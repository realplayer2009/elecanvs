# Session Handoff — elecanvs

> 转移时间：2026-12-23 · 最近更新：2027-01-02（v1.7.0 发布：线号规则弹窗与 A4 现场端子接线卡）

## 2027-01-02：v1.7.0 发布（线号规则弹窗与 A4 现场端子接线卡）

- **线号规则配置与预览**：`autoNumber.ts` 新增 `DEFAULT_SIGNAL_PREFIXES`、`digits` 与 `prefixOverrides`；编辑器新增 `WireNumberDialog.tsx`（方案/范围/起始号/位数/保留已有/自定义前缀/实时预览表格，确认后走 `commitDoc` 支持 Undo）；命令面板入口改为「自动编线号规则…」。
- **A4 现场端子接线卡与 SOP 附录**：`terminalCardTemplate.ts` 补充 `internalWires` / `externalWires` / `internalTargets` / `externalTargets`（含 `/S1.B4` 分区）、`FIELD_TERMINAL_CARD_COLUMNS` 与 `renderTerminalCardPrintHtml()`（`stripDeviceId` 保留全图目标解析）；`deliveryPackage.ts` 自动打包 `sop/terminal-cards.html`；`sopExport.ts` 追加「附录：端子排接线核对表」；`IoPanel.tsx` 新增 `端子卡 HTML`，`TerminalPanel.tsx` 新增「接线卡（含去向）」。
- **验证**：`build` / `typecheck` / `arch:check` / `arch:test` (9/9) / `lint` (0 error / 0 warning) / `format:check` / `docs:verify` / 全仓单测 **1742/1742**（171 vitest 文件 1737 + `create-elecanvs` 5）；E2E `device-connections.spec.ts` + `editor.spec.ts` **16/16**（23.1s）；`App.tsx` 1970/2000 行。
- **发布**：12 个 manifest 升 **1.7.0**，CHANGELOG `[1.7.0] - 2027-01-02`，tag `v1.7.0` 推送并触发 Release。

## 2027-01-01：v1.6.0 发布（机器人/电场与现场 SOP 工作流）

- **定位调整**：PLC I/O 表格批生成按用户要求延后；优先补齐中小规模机器人、变电站/电场二次与现场施工 SOP 最需要的图面可读性、坐标定位、线号规范与打印核对清单。
- **`@elecanvs/ir`**：
  - `sheetFrame.ts`：IEC 61082 / GB/T 6988 `A–F / 1–8` 分区坐标与 `renderSvgZoneFrame()`；`schematicSvg.ts` 全部图纸页自动渲染分区图框。
  - `autoNumber.ts`：`planWireAutoNumbering()`（`signal-prefix` / `sheet-seq` / `potential`，默认保留已有非占位线号且同电位一致）与 `buildCrossReferenceIndex()`（`/S1.B4` 分区坐标 + 同位号/`crossRefGroup` 互引）。
  - `sopExport.ts`：`exportWiringSopMarkdown()` / `exportWiringSopCsv()`；`deliveryPackage.ts` 同步打包 `sop/wiring-sop.md` 与 `sop/wiring-sop.csv`。
- **`@elecanvs/editor`**：
  - `exportBookletPdf.ts`：多页 PDF 图册每页绘制分区图框（`drawSheetZoneFrame`）。
  - `DeviceConnectionsSection.tsx`：显示当前元件图区角标（`device-zone-badge`）与可点击的跨页/同页互引芯片（`crossref-partner-*`），补齐单测。
  - `IoPanel.tsx` / `constants.ts`：新增 `SOP 清单 MD`（`.sop.md`）与 `SOP 接线表 CSV`（`.sop.csv`）预览与下载。
  - `commandItems.tsx` / `App.tsx`：命令面板新增 `auto-number-wires`（「自动编线号（保留已有）」，走 `commitDoc` 支持 Undo）。
- **验证**：`build` / `typecheck` / `arch:check` / `arch:test` (9/9) / `lint` (0 error / 0 warning) / `format:check` / `docs:verify` / 全仓单测 **1738/1738**（170 vitest 文件 1733 + `create-elecanvs` 5）；E2E `device-connections.spec.ts` (2/2)、`editor.spec.ts` (14/14)、`sheet-graphics-export.spec.ts` (4/4)。
- **备注**：`App.tsx` 1967/2000 行、`PropsPanel.tsx` 985/1020 行，预算未上调。12 个 manifest 已升 **1.6.0**，CHANGELOG `[1.6.0] - 2027-01-01`，tag `v1.6.0` 已推送并触发 Release。

## v1.5.0 发布（2027-01-01）

- **Phase 1（基线与结构/体积）**：
  - `c44bfa2`：提交 ELK 布局设置、多轮搜索、位置固定、拥塞感知路由与整理导线基线。
  - `7de9ba6`：拆出 `x6AnnotationNodes.ts`（`x6Adapter.ts` 1209 → 1006，预算下调至 1050），清零 ESLint warning（**0 error / 0 warning**）。
  - `79c69f6`：PDF 字体加载缓存（失败自动剔除重试）+ `vite.config.ts` stub 未使用的 `html2canvas` / `dompurify`（`dist/assets/` 减少约 1.9 MB 含 sourcemap）。
- **Phase 2（交互与运行体验）**：
  - `db932c2`：命令面板新增 `jump` 跨页搜索（器件/导线/图纸直达）与「布局设置」「整理导线」命令。
  - `b5226f5`：拆出 `EntityPropsSections.tsx`（`PropsPanel.tsx` 2004 → ~1285，新增 1350 行预算）。
  - `156dc73`：`scripts/standalone-server.mjs` 新增 `GET /api/health` 与 `--auto-port`（占用自动递增最多 20 次），导出可测试 helper（12/12）。
- **Phase 3（V14-2 / V14-5 性能定位与修复）**：
  - `34cf7ae` + `selectedEdgeTools.ts`：定位 `c44bfa2` 引入的 `elecanvs-fast-orth` 在大图上逐边重复扫描 bbox 与每边分配 ~1 MB A* 数组；落地 `fastOrthScope.ts`（单次 `flushJobsSync` 复用 bbox 快照）、走廊障碍预光栅化 + generation-stamped 可复用缓冲区、导线切片 `400 → 140` 与选中导线工具 O(1) 同步。
  - 实测（本机同条件对比）：X6 500/1000/2000 首屏 **478.5/927.6/1997.4 → 456.5/778.6/1348.4 ms**，最长长任务 **151/201/399 → 68/73/74 ms**（全达标 ≤80/80/100 ms）；2000 档 move 191.9→140.9、edit 296.5→240.1、undo 241.7→185.5、redo 228.8→180.8、preview 286.2→196.4、cancel 273.5→160.8、切回 1213.3→901 ms。
  - 实验 `useDeferredValue` 延后 ERC 导致属性编辑/undo 变慢，已回退；障碍安全路由下 V14-2 ≤600 ms 与 V14-5 ≤100 ms 均如实记录为未达成。
- **验证**：`build` / `typecheck` / `arch:check` / `arch:test` (9/9) / `standalone-server.test.mjs` (12/12) / `desktop:test` (12/12) / `lint` (0/0) / `format:check` / `docs:verify` / `perf:gate` (PASS) / `layout:gate` (PASS, `visualCrossings=38`) / 全仓单测 **1725/1725** / 全量 Playwright E2E **163/163**。
- **发布状态**：12 个 manifest 已升 **1.5.0**，CHANGELOG `[1.5.0] - 2027-01-01`，tag `v1.5.0` 已推送并触发 Release。

- **后续追加（属性面板连接去向 + 第二轮模块瘦身，本地 `main` 已提交）**：
  - `b2e919d` + `728c17e`：`@elecanvs/ir` 新增 `getEntityPortConnections()` 与 `tracePortNextHops()`（`explainDevice()` 复用前者）；编辑器新增 `DeviceConnectionsSection`（器件与母线通用，可点导线/同页目标/跨页跳图/2 跳直通链预览）及 `e2e/device-connections.spec.ts`。
  - `bf4a825`：`PropsPanel.tsx` 1303 → **985 行**（拆出 `DeviceTypographySection` / `DeviceParamsSection`，预算 1350 → **1020**）。
  - `1e3679a`：`wireRouter.ts` 1227 → **1096 行**（拆出 `aStarScratch.ts`）。
  - `8b30106`：`useElecanvsGraph.ts` 1851 → **1715 行**（拆出 `edgeToolsBuilder.ts`）。
  - `5382cbf`：`App.tsx` 2344 → **1946 行**（拆出 `useEditorShortcuts.ts` / `commandItems.tsx`，预算 2350 → **2000**）。
  - `useProjectIO.ts` 986 → **891 行**（拆出 `useCustomSymbols.ts`）。
  - 最新验证：`build` / `arch:check` / `arch:test` (9/9) / `lint` (0/0) / `format:check` / `docs:verify` / 全仓单测 **1730/1730** / `test:e2e:gate` **35/35** 通过。

## 2027-01-01：ELK 布局设置、多轮搜索与位置固定（未发版）

- **用户目标**：为 ELK 自动布局提供可调参数，让日常布图更稳定；支持多轮尝试、重新优化与位置锁定。
- **设置合同**：`DocumentElkLayoutSettings` 持久化到 `metadata.elkLayout`，包含 4 个预设（balanced / compact / clear / power-vertical）、方向、节点/层/边节点/边边间距、aspectRatio、thoroughness、searchPasses（1–3）、autoPick、tidyWires；IR schema 与离线 CLI 共用同一套范围校验。
- **多轮搜索**：首轮固定 3 组策略，`searchPasses` 后续仅在未达硬上限时围绕当前最优做局部 spacing / aspect 细化，最多 18 次；autoPick 关闭时只执行当前设置对应的单组配置，便于精确复现。评分同时考虑 visualCrossings、overlapCrossings、crossings、labelHits、manhattanFinalFallbacks 与紧凑度。
- **位置固定**：顶栏新增图钉按钮；固定设备不进入 ELK，固定块按连通分量作为刚性整体，与自由分量一起避让；同网固定块合并包围盒，全固定时跳过 ELK。固定状态写 `Device.meta.layoutPinned`，支持持久化、撤销与属性面板切换。
- **整理导线**：`clear` 在 ELK 写 IR 后、提交历史前执行纯 TS `tidyLaidOutDocument`；「更多 → 整理导线」仍可按画布实际路径单独执行，避免与 ELK 路由重复计费。
- **设置 UI**：顶栏「更多 → 布局设置」打开受控弹层，预设卡 + 高级数值；取消不提交，应用先保存设置再异步重布局，布局失败/过期不丢设置。中英文完整。
- **回归修复**：设置重布局必须复用刚提交的文档对象，不能再次 `withElkLayoutSettings()` 创建新对象，否则 identity-based layout token 立即判定过期；全量并行 E2E 已验证。
- **验证**：全量单测 1717/1717、Playwright E2E 163/163；build / typecheck / arch / format / docs / release / perf / layout:gate 通过，lint 0 error / 2 既有 warning。未提交、未发版。

## 2026-12-31：导线布局优化三路线（未发版）

- **用户目标**：修复 RP2350 样例中器件穿体、底边端口标签重叠，并落地「调整布局参数 / 通道分轨 / 离线评分调参」三条路线。
- **路线 1**：离线新增 `edgeEdge` 与 `overlapWeight` 显式候选，当前稳定最优为 `elk-24`；在线 ELK 候选随后由 2027-01-01 的多轮搜索扩展为固定首轮 + 局部细化。
- **路线 2**：新增纯 TS `assignWireTracks()` 与 `tidyWireDocument()`，按画布实际路径聚类同向线段、分离异网共线重叠、设备矩形 keep-out；顶栏「更多 → 整理导线」接入 `useWireTidy`，支持撤销、异步布局守卫与忙碌状态。
- **路线 3**：新增 `scripts/eval-layout-candidates.mjs`、`scripts/layout-corpus-metrics.mjs` 及测试；17 份语料 × 13 固定候选，JSON/Markdown 可复现，评分器与 `layout:gate` 共用。根命令 `pnpm run eval:layout`。
- **障碍与标签修复**：旧 `routeMode: "orth"` 与 `forceOrth` 不再走忽略障碍的内置 orth，统一接入障碍感知 Manhattan；A* 新增拥塞成本与网格预算，`fast-orth` 用直线/L/Z/有限 detour/有界 A*，失败返回 null 而非穿体回退。底边端口标签总宽超出器件时交替第二行，端口锚点不动。
- **验证**：build / typecheck / arch / format / docs / release / perf / layout:gate 通过；全量单测 1626/1626、脚本测试 16/16、Playwright E2E 164/164。真实 RP2350 源文件 U1 穿体 0/46，CH5–CH8 标签重叠 0；离线 221 个候选最优 `cross=29 / overlap=0 / visual=17`。
- **注意**：当前离线 track 在语料上 `moved/separated=0`，属于可用的确定性整理入口，不代表所有图都能分离重叠；DOM 语料基线与离线坐标空间不同，不能直接相减。未提交、未发版。

## v1.4.2 补丁发布（2026-12-31）

- **发布内容**（v1.4.1..v1.4.2）：
  - `2b91d44`：旧构建标签页检测 + 导出 chunk 加载失败提示横幅（`staleBuild.ts`、`StaleBuildBanner.tsx`）。
  - `e41c6c7`：SVG → PDF 导出修复（`x6Adapter.ts` 改 SVG 1.1 `fill` + `fillOpacity`；`normalizeSvgForPdf` 转换 4/8 位 hex、移除 `paint-order="stroke"` 遮字白边、镜像 `dominant-baseline` 到 `alignment-baseline`）。
  - `8b1ec5c`：旋转符号与自定义元件的 `<image>` 变换提升（`svgImageTransform.ts`），修复 librsvg / `rsvg-convert` 压缩变形。
- **清理**：移除已被 `e41c6c7` 覆盖的旧工作树与分支 `dsh-c3490efb-27ce`。
- **验证**：build PASS、test **1626/1626**（156 vitest 文件 + `create-elecanvs` 5）、typecheck / arch:check / format:check / docs:verify / release:check PASS、lint 0 error / 2 既有 warning、E2E 门禁 + 新用例 **38/38**。

## 2026-12-29：旧构建标签页检测 + 导出失败可操作提示

- **用户反馈**（m07678）：「单独的pdf当页的导出没有，而且导出失败」。排查结论：用户 Safari 标签页停留在旧构建（顶栏显示 v1.3.0，为 v1.4.0 发布前的中间构建），13:30 重新构建 dist 后旧入口引用的懒加载 chunk（jsPDF/svg2pdf 等）已被替换 → 点击导出时 Safari 报 `Importing a module script failed.`（另一 DSH 会话日志中 AX 树可见「导出 PDF 图册失败：Importing a module script failed.」）；该旧页面没有 v1.4.x 的「导出当页 PDF」菜单项。新开标签页加载 v1.4.1 后功能正常（Chromium/WebKit/WKWebView 实测 165–224 KB jsPDF 输出）。
- **实现**：新增 `packages/editor/src/staleBuild.ts`（`extractModuleScriptSrcs`、`hasNewBuild`、`isStaleBuildError`、`describeExportFailure`、`startStaleBuildWatch`：比较运行中入口 `<script type="module" src>` 与重新拉取的页面 HTML，挂载时、focus/visibilitychange、每 60 s 检查一次）；新增 `components/StaleBuildBanner.tsx`（浮层提示「检测到应用已更新，请刷新页面以使用最新功能。」+「刷新页面」按钮，同时监听 Vite `vite:preloadError`）；`App.tsx` 挂载 `<StaleBuildBanner />`；`exportImage.ts` / `exportBooklet.ts` / `exportBookletPdf.ts` / `exportWorkbook.ts` / `exportSheetGraphics.ts` 的导出失败信息改用 `describeExportFailure`，chunk 加载失败显示「页面已更新，请刷新页面后重试。」；`i18nEnPhrases.ts` 加 3 条英文；`Shell.css` 加横幅样式（含暗色主题）。
- **测试**：`staleBuild.test.ts`（6 项）、`e2e/stale-build.spec.ts`（2 项：模拟部署新入口 → 提示条 → 点击刷新恢复；`vite:preloadError` → 提示条）；editor 单测 556 通过、build 通过、`arch:check` 通过（App.tsx 2327 行 ≤ 2350 预算，横幅逻辑拆成组件）；`sheet-graphics-export.spec.ts` 4 项 + stale-build 2 项 E2E 通过。
- **注意**：本次重新构建了 `packages/editor/dist`（入口 `main-kOL0kljY.js`），此前已打开的旧标签页（如 Safari 5190）需手动刷新一次才能加载新构建并启用提示条。

## 2026-12-29：文字注释外框自动贴合文字

- **用户需求**：「文字注释的外框太大」——原文字注释固定 240×60，短文本周围留出大片空白。
- **实现**：新增 `packages/editor/src/textAnnotation.ts`（`getTextAnnotationFontSize` / `getTextAnnotationStyle` / `getTextAnnotationLayout` / `getTextAnnotationLineBaseline` / `resizeTextAnnotationDevice` / `normalizeTextAnnotationDocument` / `isTextAnnotationDevice`）：宽度 = 最长折行 + 左右 8 px（文本区上限 320 px，超出用 `wrapNoteText` 折行）、高度 = 行数 × ceil(字号 × 1.35) + 上下 8 px、最小 40×20；字号仍为 `meta.fontSize` 8–72。
- **同步**：`x6Adapter.ts` `textAnnotationToX6Node` 用布局宽高、预折行文本与显式 `lineHeight`（去掉 `textWrap` 防二次折行截断）；`subsheetView.ts` 导出 `renderTextAnnotation` 复用同一布局与基线；`editorCommands.ts` 四条命令、`useCanvasCommands.ts` 新建、`editorStore.ts` `normalizeEditorDocument` 载入/导入统一收紧；`PropsPanel.tsx` 预设复用 `TEXT_ANNOTATION_FONT_SIZE_PRESETS`。
- **测试**：`textAnnotation.test.ts` 9 项；`text-annotation-routing.spec.ts` 夹具注释改为 3 行（65 px 高）继续跨过 y=290 导线；editor 单测 550 通过、typecheck/build 通过、相关 E2E 5 项通过。
- **文档**：`docs/USER_GUIDE.md` 4.2、`docs/USER_GUIDE.en.md` 5.7、`CHANGELOG.md` Unreleased Fixed、`AGENTS.md`。

## 2026-12-28：逐页导出 SVG / PDF（导入导出面板）

- **用户需求**：导出要能出 SVG，也能出 PDF；PDF 每张图纸单独一页（不合并整本）。
- **实现**：`packages/editor/src/exportSheetGraphics.ts` — `buildSheetGraphicsPlan({ doc, sheetId, format, title, renderSheetSvg })`（`sheetId === 'all'` 取 `getDocumentSheets(doc)` 全部；单页文件名 `${title}.svg|pdf`，多页 `${title}-${sheetId}.ext`，>1 文件时 `archive: true`、`archiveName = ${title}-${format}.zip`）、`downloadSheetGraphicsPlan(plan)`（单文件直接下载，多文件 `createZip` 后下载）、`exportSheetGraphics(options)`（离屏 `Graph`，`filterDocumentBySheet(doc, id, { includeCrossSheetBoundary: false })` 空页跳过，`renderDocumentToGraph` 后 `generateGraphSvg`；PDF 复用 `exportImage.ts` 新抽出的 `buildVectorPdfFromSvg`）。
- **UI**：导入导出面板（`IoPanel.tsx`）新增 `io-export-svg-btn` / `io-export-pdf-btn`（「逐页 SVG」「逐页 PDF」/ SVG (per sheet)、PDF (per sheet)），遵循面板「导出范围」；`Inspector.tsx` 透传 `onExportSheetGraphics`，`App.tsx` 接 `handleExportSheetGraphics`；`i18nEnPhrases.ts` 加英文短语。
- **测试**：`packages/editor/src/exportSheetGraphics.test.ts`（7）、`packages/editor/e2e/sheet-graphics-export.spec.ts`（3：全部图纸 SVG → zip、单张 PDF → 单页 `%PDF`、全部 PDF → zip）；全量单测 1570 通过、E2E 158 通过、e2e:gate 35/35。
- **文档**：`docs/USER_GUIDE.md` / `docs/USER_GUIDE.en.md` 第 7 步、`CHANGELOG.md` Unreleased Added。提交 `dbc5627`。

## 2026-12-28：元件文字字号可调 + 缩放百分比整数输入

- **元件文字大小**：属性面板新增「文字大小」区（`device-font-size-section`），可分别设位号（`device-tag-font-size`，默认 11.5）、名称（`device-name-font-size`，默认 10.5）、引脚（`device-port-font-size`，默认 8.5）、符号内文字（`device-symbol-font-size`，默认沿用符号原字号 / 通用元件「自动适配」），范围 6–48 px，预设 10/12/14/18/24，清空恢复默认；存 `Device.meta.tagFontSize/nameFontSize/portLabelFontSize/symbolFontSize`，锁定后仍可编辑。
- **实现位置**：`@elecanvs/ir` 新增 `deviceFontSize.ts`（常量、clamp、`getDeviceFontSize`/`setDeviceFontSize`/`getDeviceLabelLineHeight`）并在 `schematicSvg.ts` 应用；编辑器 `deviceLabelGeometry.ts`、`portLabelLayout.ts`、`x6Adapter.ts`（标签、端口、符号 image href、通用元件标题）、`genericComponent.ts`、`relayStrip.ts`、`subsheetView.ts` 全部按字号计算几何与渲染；`@elecanvs/symbols` 新增 `applySymbolFontSize` 并支持 `buildDeviceSvgDataUrl` 字号参数与 `powerFlags.ts` 覆盖字号。
- **缩放百分比整数输入**：`device-scale-input` 为可编辑数字框（25–400，回车/失焦生效，越界收拢，非数字/清空恢复，↑↓ 每次 1%，Esc 取消）；`deviceScale.ts` 新增 `setDeviceScale(device, scale)`。
- **验证**：IR 463、symbols 134、editor 517 单测通过；新 E2E `e2e/device-font-size.spec.ts` 3 项 + 相关既有 18 个 E2E 文件 42 项通过；`editor build` 成功。
- **文档**：`docs/USER_GUIDE.md` 4.4/4.10、`docs/USER_GUIDE.en.md` 5.4/缩放、`CHANGELOG.md` Unreleased 已更新。

> 原会话 ID：`532c41b8-8397-4376-a1a5-f8bb4f9176d4`
> 目标工作区：`/Users/han24-m5air/gitw/elecanvs`

本文件用于在切换到 `elecanvs` 作为独立工作区后，快速恢复完整上下文，无需回查旧会话或 `.gemini` 目录。

## 2026-12-28：C 线合入（电源输出电压 / 位号锁 / 通用元件名称折行 / 旋转同步）

- **来源**：C 线 worktree `dsh-c3490efb-27ce`（原 commit 89e6ef3 之上 18 个未提交文件），已提交为 `39693af` 并 rebase 到 `main@49d3156` 合入。
- **电源输出电压**：`packages/editor/src/powerSupplyVoltage.ts`（`parsePowerSupplyOutputVoltage` / `getPowerSupplyOutputVoltage` / `setPowerSupplyOutputVoltage`）；`power_supply` 的「额定电压」在属性面板显示为「输出电压」，带 `DC12V/DC24V/DC48V` datalist，输入 `12V` / `DC 24 V` / `AC/DC48V` 归一化后同步 `V+` 端口标签 `+12V`、`V+`/`V-` 的 `voltage: DC12V` 与 `spec`。
- **位号锁**：`packages/ir/src/deviceTagLock.ts`（`meta.tagLocked`，`isDeviceTagLocked` / `preserveDeviceTagLock`）；属性面板与内嵌图面板「锁定位号」按钮禁用位号输入；`applyPatch` 改位号报 `TAG_LOCKED`；`editorCommands` 的 `patch-device` / `update-device` 保留位号与锁；`meta` 整体替换时锁不丢。
- **通用元件名称折行**：`buildGenericComponentSvgBody` 用新的 `wrapComponentName` 按宽度折行（英文按词、中文按字，原来 `slice(0, 40)` 截断），多行 tspan 垂直居中；`e2e/component-library.spec.ts` 改为去标签后比较文本。
- **X6 角度同步**：`x6CellSync` 在批量更新时静默 `setProp('angle')` 并调用 `view.rotate?.()`，同时触发 `updated` 让 manhattan 障碍缓存失效（原角度变化在 batch 内不重绘）。
- **验证**：build 11 包、typecheck、lint（0 error 1 warning）、prettier（6 文件已格式化）、docs:verify、全量单测 1549 通过（editor 504、ir 460）；E2E 待跑。

## 2026-12-28：补齐 2P 空气开关等 11 个常用低压元件（156 → 167 符号）

- **背景**：用户反馈「像 2P 的空气开关，还有类似的元件还没有」。原库只有 10 kV `breaker_qf` 与 `rcd_breaker` 模块框，没有多极微型断路器（MCB）族。
- **新增**（`packages/symbols/src/extensionPacks.ts`，`general-electrical` 28 → 39，总数 156 → 167）：`mcb_1p` / `mcb_2p` / `mcb_3p` / `mcb_4p`（GB/T 4728 多极断路器：每极 × 保护标记 + 斜刀触点 + 虚线机械联动，端子 1/2、3/4 … 7/8，全 `ac_phase`，位号 `QF`）、`mccb_3p`（带外框的 3P 塑壳断路器）、`thermostat`（WH/TEMP）、`time_switch`（KG/TIME）、`foot_switch`（SF 踏板 + 触点）、`reversing_switch`（SA，COM/FWD/REV）、`wattmeter`（PW，U±/I± 四端圆表盘 W）、`frequency_meter`（PF，圆表盘 Hz）。多极 MCB 由 `miniatureCircuitBreaker(spec)` 生成，pitch 22px、宽 22×(极数+1)、高 64。
- **同步**：`extensionPacks.test.ts` 计数 [28,22] → [39,22]；E2E 计数 156 → 167（editor / power-flag / symbol-library-management / single-endpoint / all-port-labels）；`docs/symbol-catalog.md` 新增 11 行并改总览；USER_GUIDE 中英、SYMBOL_IMPORT 中英、README、AGENTS、ROADMAP、LONG_TERM_PLAN 的 156/50/28 计数；CHANGELOG Unreleased Added。
- **验证**：symbols 单测 130 通过；typecheck 通过；symbols + editor build 通过；`all-port-labels.spec.ts` 通过（167 符号端口标签可读、不压字）；已用 2× 预览截图核对 11 个新符号外观。

## 2026-12-28：竖直 L/N 母线元件（`bus_ln_vertical`）

- **背景**：用户发来「左右岸厂高变现场接线图」照片，要求把一根到底的 L/N 母线表达做成一个元件。
- **符号**（`packages/symbols/src/builtinSymbols.ts`）：新增内置 `bus_ln_vertical`（「L/N 竖直母线」，位号前缀 `BUS`，104×300，GB/T 4728，电源与配电）：N 轨道 x=24、L1 轨道 x=56 两条通高竖线，右侧 4 组抽头 `L1..L4` / `N1..N4`（y = 62/82/122/142/182/202/242/262，带 8 个节点圆点），上下贯通端口 `L_IN`/`L_OUT`（顶部/底部 offset 56/104）、`N_IN`/`N_OUT`（24/104），共 12 端口全部 optional；`VERTICAL_BUSBAR_SYMBOL_ID`、`VERTICAL_BUSBAR_RAIL_RATIOS` 从 `@elecanvs/symbols` 导出；`symbolDocs.ts` 补中英文说明与别名。
- **连通语义**（`packages/ir/src/railBusbar.ts`）：`railOfBusbarPort` 按 `electricalType` 分相（`ac_phase` → phase、`ac_neutral` → neutral），`railBusbarLinks` 将同轨端口按顺序用 `bridge` 边链式相连（`connectivity.ts`，边 id `rail-busbar:${device.id}:${rail}:${index}`，label「L 母线」/「N 母线」），其它类型端口（如新增 PE）保持隔离。ERC/追踪/网表（KiCad `BUS_DEVICE_SYMBOLS`）按同一网络合并；`isTraversalBoundary` 与 `power_bus` 一致，从负载追踪到母线停止、从母线出发可达全部抽头负载；BOM/工作簿导出排除（`exporters.ts`、`bomXlsx.ts`、`exportWorkbook.ts`）。
- **编辑器**：`packages/editor/src/railBusbar.ts`（`buildVerticalBusbarSvgBody` / `buildVerticalBusbarSvgDataUrl`，按端口位置推导轨道 x，数据 URL 缓存 64）；`x6Adapter.ts` 与 `subsheetView.ts` 渲染该符号为动态 SVG；`SymbolPalette.tsx` 卡片用紧凑裁剪预览（`VERTICAL_BUSBAR_CARD_SVG`，含 N / L1 与 4 根抽头线）。
- **文档/计数**：内置 107、扩展 61（通用电气 39 + 工业控制 22）、合计 168（`docs/symbol-catalog.md`、`README.md`、`docs/USER_GUIDE*.md`、`docs/SYMBOL_IMPORT*.md`、`AGENTS.md`、`docs/ROADMAP.md`、`docs/LONG_TERM_PLAN.md`）；E2E 计数断言 167→168（`editor.spec.ts`、`power-flag.spec.ts`、`single-endpoint.spec.ts`、`symbol-library-management.spec.ts`、`all-port-labels.spec.ts`）。
- **测试**：`packages/ir/src/railBusbar.test.ts`（4）、`packages/editor/src/railBusbar.test.ts`（6）、`packages/symbols` 130 项、IR 458 项、editor 494 项全过；新增 `packages/editor/e2e/rail-busbar.spec.ts`（2 项：卡片预览/画布渲染 12 端口与 8 节点；母线 + 2 台 `heater` 拖线到 `L1`/`L3` 后从 `BUS1` 追踪得到 3 设备 / 2 导线）；`pnpm --filter @elecanvs/editor build`、typecheck、arch:check、arch:test、docs:verify 通过；CHANGELOG Unreleased Added 已记。

---

## v1.4.1 补丁发布（2026-12-29）

- **版本规则**（用户 m19997）：加功能升 minor（x.X），纯 bug 修复 / 优化升 patch（最后一位）。本次为文字注释外框修复 + ELK 候选补完 → **1.4.1**。
- **发布内容**（v1.4.0..v1.4.1）：
  - 修复：文字注释外框自动贴合文字（2e7ce69 / faf6d7a，`packages/editor/src/textAnnotation.ts`，见上节）。
  - 优化：ELK 候选择优新增第 5 组 `elk.layered.layering.strategy: STRETCH_WIDTH`（ab79857，`packages/editor/src/elkLayout.ts`）→ 17 份语料 `visualCrossings` 42 → **40**、`crossings` 149 → **143**、`overlapCrossings` 96 → **94**（`delayed-sequence-start` 9 → 7）；`audit-layout-corpus.mjs` 门禁 42 → **40**（V14-4 完成，见 `docs/LAYOUT_CORPUS.md`「已修复 11」）。
- **收口**：`node scripts/version.mjs 1.4.1`（12 manifests）；CHANGELOG `[1.4.1] - 2026-12-29`；README badge / docker tag / 能力清单 → 1.4.1；SPRINT_METRICS 新增 1.4.1 行。
- **验证**：build PASS、test **1603/1603**（153 vitest 文件 + create-elecanvs 5）、coverage 门禁 PASS（编辑器 81.05 / 74.29 / 79.85 / 83.56%）、lint（0 error 2 warning）/ format:check / arch:check / arch:test / docs:verify / release:check PASS、test:e2e:gate **35/35**、perf:gate PASS、layout:gate PASS（40/143/94）；全量 E2E 未重采（沿用 1.4.0 的 160/160）。
- **CI**：CI / E2E / Release / pages 全绿；GitHub Release `v1.4.1` 9 个资产（desktop-manifest.json、macos-arm64 / windows-x64 zip + sha256、editor tar.gz + sha256、update-manifest.json + sha256）。

## v1.4.0 发布（2026-12-29）

- **版本规则**（用户 m19997）：加功能升 minor（x.X），纯 bug 修复升 patch（最后一位），框架级重构升 major（第一位）。v1.4 为性能优化 + 少量功能 → 1.4.0。
- **发布内容**（v1.3.0..v1.4.0，摘要）：
  - 功能：逐页 SVG / PDF 导出（多页 zip）`exportSheetGraphics.ts`（dbc5627）+ 顶栏「导出当页 PDF」（44cf05d）；`Wire.autoRouted` ELK 干线路由（c44a991 等）；通用元件端口均分居中（0c0f949）；RS485 继电器组控制类型（911b5a0）；11 个常用低压符号 → 168 总符号（672d013）；粘贴以鼠标为中心（bf8ec3e）；多选拖拽与方向键微调卡顿修复（13aec33）；电源输出电压 / 位号锁 / 通用元件名称折行（e4b3b63）；元件文字字号与缩放整数输入（d50b4b2）。
  - 性能：V14-1 切页（35b88d4）：切空 195/576/1979→60/71/94 ms、切回 643/1161/3194→208/277/485 ms；V14-2 分批首屏渲染 `chunkedRender.ts`（381a412）：首屏长任务 148/210/332→≤72 ms，中位 369.7/543.5/733.6 ms（≤600 目标未达，复评后回退 2b730e8）；V14-3 门禁收紧（c9584be）；V14-4 ELK 每文档候选择优（7410f67）：visualCrossings 56→42、crossings 209→149、overlapCrossings 120→96；V14-5 编辑延迟：2000 档属性编辑 252→152.9 ms（1157d16 + f795236），undo 114.6 / redo 129.9 / preview 197.4 未达 ≤100；V14-6 行预算治理（6507b42）：抽 shellLayout.tsx / shortingText.ts，App 2425→2325、engine 1599→1516，预算全部下调。
  - 修复：ELK 后单击悬停段手柄把 autoRouted 导线锁 manualRoute（8e5981b）；CI E2E timeout 25 分钟（2c9fd01）。
- **收口**：`node scripts/version.mjs 1.4.0`（12 manifests）；CHANGELOG `[1.4.0] - 2026-12-29`；README badge / docker tag / 能力清单 → 1.4.0；AGENTS E2E 155→160；SPRINT_METRICS 新增 1.4.0 行；V14_PLAN V14-7 标完成。
- **验证**：build PASS、test 1594/1594（152 文件）、coverage 门禁 PASS（编辑器 80.63 / 74.02 / 79.4 / 83.1%）、typecheck / lint（0 error 2 warning）/ format:check / arch:check / docs:verify PASS、test:e2e:gate 35/35、test:e2e 160/160、perf:gate PASS。

---

## v1.3.0 发布（2026-12-28）

- **版本规则**（用户 m19997）：加功能升 minor（x.X），纯 bug 修复升 patch（最后一位），框架级重构升 major（第一位）。
- **发布内容**（v1.2.0..v1.3.0 共 38 个提交，摘要）：
  - 功能：`Wire.autoRouted` ELK 干线路由（c44a991 / fe68db2 / fe74032）、导线沿端口出口法线走线 + 障碍感知 manhattan 回退（a07011b / f9baaa6）、全局走线设置（安全距离 / 导线间距 / 默认线宽）+ 通用端口布局 + 子图转元件（cf8aac5）、多行黑色分组标签与字号（fd41716）、数字输入框草稿化 `NumberField`（1767465）、旋转子器件内嵌图包络（7a67d0a，来自 B 线 89e6ef3）、符号全拼/拼音首字母搜索（8780a5b）、156 符号绘制审计修复（e6dcaeb / 024f008 / 1ec99ac / 689b43d / dafe9fc / 8b6802f）、中键平移（d005017）、继电器 IN 驱动端 / 多行名称 / 符号包管理 / fit 取消（2d38bc1）、PT100 三线制与温湿度四线制（d836d43）。
  - 性能：X6 首屏 3154/5253/4797 → **352/513/770 ms**（a47f0cf：`x6ViewOptions` 去 `defaultsDeep`、隐藏标签不建 DOM、集合比较器挂起）、增量编辑重复连通图重建消除（bf7069f）、ELK 选项降交叉 `visualCrossings` 70 → 56（afa7dee）、标签避让导线（a16a650）、manhattan 过渡态回退清零（02f35bd）、minimap 同步路由卡顿修复（b8e6355）、fit 定时器竞态修复（35383b8）。
- **收口**：CHANGELOG 新增 Pinyin symbol search 与 Rotated child devices 条目；`node scripts/version.mjs 1.3.0`（12 manifests）；README badge / docker tag / 能力清单 → 1.3.0；AGENTS.md E2E 133→146、门禁 33→35；SPRINT_METRICS 基线更新（1520/1520、146/146、X6 352/513/770）。
- **验证**：build PASS、test 1520/1520、typecheck / lint（0 error 1 warning）/ format:check / arch:check / docs:verify PASS、test:e2e:gate 35/35、test:e2e 146/146、perf:gate PASS。

---

## 2026-12-28：多选拖拽与方向键微调卡顿修复

- **背景**：用户反馈「多个目标组成集合移动时渲染假死，此时键盘移动停不下来」。500 图元复现（160 设备 / 360 导线，Ctrl+A 后）：方向键单步 205–246 ms，按住自动重复会在松键后继续排队执行；多选拖拽每步约 154 ms。
- **方向键**：`packages/editor/src/nudgeCoalescer.ts` 把按住方向键的重复事件合并为每动画帧一次（帧内累加位移，松键后至多一帧残留）；`App.tsx` 键盘处理改用它。实测单步 52–58 ms，松键 120 ms 内停止。
- **增量同步**：`packages/editor/src/x6CellSync.ts` 增加 `valuesMatch` / `deepEqual` 与 `CREATION_ONLY_PROPS`（`imageUrl` / `imageWidth` / `imageHeight` / `label`）：X6 创建时已消费的 prop 不再每次重写；与上次期望 JSON 相同且 store 规范化值覆盖期望值时跳过 `setProp`（避免每次克隆 store 并触发全图 `attrs` 变更）。`x6Adapter.ts` 记录上次期望 cell JSON（`renderedCellJson`）传入。
- **多选拖拽**：`packages/editor/src/selectionDragJumpovers.ts` 在 `move-selection` 批次期间、当 边数 × 受影响边数 > 20,000 时把 `jumpover` connector 临时换成 `normal`，批次结束恢复弧线与视图更新（小图保留弧线）。实测 500 图元多选拖拽帧间隔 max 147 → 104 ms、avg 50 → 23 ms。
- **测试**：`nudgeCoalescer.test.ts`（3）、`selectionDragJumpovers.test.ts`（4）、`x6CellSync.test.ts` 扩充；editor 单测 482 全过，`CI=1` 全量 E2E 145 passed + 1 flaky（`generic-port-layout` reload 时序，重试通过），`arch:check` 通过，CHANGELOG Unreleased Fixed 已记。

## 2026-12-28：粘贴以鼠标位置为中心

- **背景**：用户反馈复制粘贴总是偏移 +36/+36，反复粘贴会堆在图纸中心附近重叠。
- **实现**：`clipboardOps.ts` 新增 `getClipboardPayloadBounds`（合并旋转后设备、分组框、跨页引用、电源母线、导线折点）与 `getCenteredPasteOffset`（整数像素偏移）；`useCanvasCommands.ts` 在 window 上跟踪指针坐标，`handlePasteSelection(clientPoint?)` 用 `graph.clientToLocal` 把鼠标位置换算为图纸坐标并居中粘贴，指针在画布外时回退到可见画布中心；`App.tsx` 右键菜单「粘贴」传入右键点坐标。`Ctrl+D` 再制保持 +36/+36。
- **测试**：`clipboardOps.test.ts`（4）、`e2e/clipboard-paste.spec.ts`（2）；CHANGELOG Unreleased Fixed 已记。

---

## 2026-12-28：数字输入框草稿化（`NumberField`）

- **背景**：用户反馈数字框输入时「会意外窜到其他数字」。根因是受控 `type="number"` 输入每次 `onChange` 立即 clamp/round 写回（间距 min 4 输入 `24` 的 `2` 被 clamp 成 `4` → `44`；安全距离输入 `40` 先变 `4` 再被 clamp `32`；字号 min 8 输入 `2` 变 `8` → `84`）。
- **实现**：新增 `packages/editor/src/numberField.ts`（`finalizeNumberDraft` / `liveNumberDraft` / `stepNumberValue` / `formatNumberValue`）与 `packages/editor/src/components/NumberField.tsx`：输入期间保留原始草稿字符串（`type="text"` + `inputMode`），失焦/Enter 才 clamp/round 提交；Esc 丢弃草稿（live 字段恢复聚焦时的值）；↑/↓ 按 step 步进（浮点安全）。live 字段（走线安全距离/间距/默认线宽、端子排节距、线径粗细、分组字号）仍即时更新图纸，但提交值 clamp 到合法范围。
- **替换范围**：TopBar（3 个走线设置）、PropsPanel（X/Y 坐标、旋转、说明点字号、文字注释字号、分组宽/高、分组字号、线径粗细）、TerminalPanel（数量、节距、字体大小、起始号、步长）。`Shell.css` 选择器改为 `input[data-number-field]`。`RelayStripPanel` 与 `GenericComponentPanel` 原本已是字符串草稿，未改。
- **测试**：`numberField.test.ts`（6）、`e2e/number-input-draft.spec.ts`；editor 单测 474、全量 E2E 146 全过，覆盖率 79.37% statements / 81.83% lines。CHANGELOG Unreleased Fixed 已记。

---

---

## v1.2.0 之后（2026-12-28）：ELK 布局选项降交叉（`visualCrossings` 70 → 56）

- **实现**（`packages/editor/src/elkLayout.ts`）：`layoutOptions` 新增 `elk.layered.nodePlacement.strategy: 'NETWORK_SIMPLEX'`、`elk.layered.thoroughness: '20'`、`elk.layered.crossingMinimization.greedySwitch.type: 'ONE_SIDED'`。
- **结果**（`docs/layout-corpus-report.json`，17 份语料）：`visualCrossings` 70 → **56**、`crossings` 573 → **209**、`overlapCrossings` 402 → **120**；`overlaps / hits / endpointHits / labelHits / labelOverlaps / manhattanFinalFallbacks` 全为 0，`manhattanFallbacks` 20（均为导入阶段）。
- **门禁**：`audit-layout-corpus.mjs` 默认 `visualCrossings` 阈值 70 → **56**；扫描记录见 `docs/LAYOUT_CORPUS.md`「已修复 9」。

---

## v1.2.0 之后（2026-12-27）：ELK 干线路由正式落地（`autoRouted`，`visualCrossings = 70`）

- **IR**：`@elecanvs/ir` 新增可选布尔字段 `Wire.autoRouted`（`types.ts`、`schema.ts`、`elecanvs-document.schema.json`、`validate.ts`，`schemaVersion` 保持 `0.1.0`），与用户手动锁定 `manualRoute` 清晰分离。
- **布局与渲染**：`elkWorker.ts` 返回 `edges`；`elkLayout.ts` 子节点设置 `elk.portConstraints: 'FIXED_POS'` 并传精确端口偏移（移除触发 `elkjs@0.12.2` `reading 'Qg'` 的 `MULTI_EDGE`），保留 `0.1px` 折点精度写入 `vertices` + `autoRouted: true`；`x6Adapter.ts` 对 `autoRouted && vertices && !manualRoute` 使用 `router: { name: 'normal' }` 避免 `orth` 在 10px 短引线处绕行。
- **交互回退**：新增 `packages/editor/src/elkAutoRoute.ts`（`clearAutoRoutedWiresForDevices`），在 `useElecanvsGraph.ts`（单拖 / 多选 / 组合 / 旋转 / 缩放）和 `useCanvasCommands.ts`（对齐 / 分布 / 微调）自动清除受影响导线的 `autoRouted` 并回退 `manhattan`（多选/组合双端同移保留干线），手动拖线段/折点则切换为 `manualRoute: true`。`PropsPanel.tsx` 显示「自动正交（ELK 干线，N 个折点）」。
- **审计与结果**：`audit-layout-corpus.mjs` 新增 `visualCrossings`（去重跨网真交叉点）。17 份语料：`overlaps=0, hits=0, endpointHits=0, labelHits=0, labelOverlaps=0, manhattanFinalFallbacks=0, visualCrossings=70`（`plc-io` 6、`temperature-control` 6、`ats/bridge/lighting/relay` 均 0），`crossings=573`（`overlapCrossings=402`），`manhattanFallbacks=20`（ELK 阶段 0）。拖动 `ps1` 实测 `drag-after-ELK diagonal segments: []`。

---

## v1.2.0 之后（2026-12-27）：布局门禁收紧至全 0（labelHits 4 → 0）与 ELK sections 实测

- **实现**（`packages/editor/src/labelAvoidance.ts` + `audit-layout-corpus.mjs`）：增加二阶段回退搜索窗口 `±180 × ±160`（仅默认窗口无解且未显式传入边界时触发），清零 `temperature-control` 的 `ps1` 穿线（`labelHits` 4 → **0**）；`pnpm run layout:gate` 默认阈值同步收紧至 `labelHits <= 0`（已接入 `.github/workflows/e2e.yml`）。
- **ELK `sections → vertices` 实测结论**（未合入，已记录于 `docs/LAYOUT_CORPUS.md`）：`elk.portConstraints: 'FIXED_POS'` 仅在子节点生效；与 `MULTI_EDGE` 组合触发 `elkjs@0.12.2` 上游 Bug（抛 `reading 'Qg'`）；无折行 + `orth(16/0)` 产生 `hits: 55/63`；无折行 + `normal` 在 13/17 份语料显著降交叉（-69），但 `estop`/`dist` 同网共线干线升高重叠计数且拖动器件会出斜线，暂不合入。
- **门禁基线**（`docs/layout-corpus-report.json`）：`overlaps=0, hits=0, endpointHits=0, labelHits=0, labelOverlaps=0, manhattanFinalFallbacks=0, crossings=256, overlapCrossings=96, manhattanFallbacks=20`（ELK 阶段 0）。

---

## v1.2.0 之后（2026-12-27）：消除 ELK 布局期 manhattan 过渡态回退（104 → 0）

- **问题**：`renderDocumentToGraph` 逐节点 `setPosition` / `setSize` 会触发 X6 的 `JOB_PRIORITY.PRIOR` 同步任务，绕过 `withDeferredRender` 并在障碍图「半新半旧」时重路由相连边，产生 104 条过渡态 `manhattan → orth` 警告。
- **实现**（`packages/editor/src/x6CellSync.ts` + `x6Adapter.ts`）：抽出 `applyGraphCellUpdatePlan`，先静默写入全部节点 `position` / `size` 并批量 `view.translate()`，再调用一次 `model.trigger('updated', { added: [], removed: [] })` 标记 X6 共享 `ObstacleMap`（`WeakMap` 缓存）失效，最后在单次 `withDeferredRender` 批次内刷完非几何属性、对纯改尺寸节点补调 `view.resize()`、刷新边端 `updateTerminalProperties` 并执行一次 `refreshEdgesAfterNodeMove`。
- **结果**：17 份语料审计 `manhattanFallbacks` 104 → **20**（分阶段抓栈证实剩余 20 条全部发生在 ELK 之前导入原始坐标阶段：`distribution-board-bus` 10、`temperature-control` 10；**ELK 布局阶段 17/17 全部为 0**），`manhattanFinalFallbacks` = **0**、`crossings` 260 → **256**、`overlapCrossings` 100 → **96**、`overlaps/hits/endpointHits/labelOverlaps` = **0**、`labelHits` = **4**。
- **另修**：`useFitViewRequest.ts` 在空画布首次检测及用户 `pointerdown` / `wheel` 时取消延迟 `zoomToFit` 重试，修复新建空白画布后立即拖线时节点偏移 `(-12, -12)` 的问题（`e2e/single-endpoint.spec.ts`）。`note-point-and-relay-pitch.spec.ts` 纵向断言补齐 `scaleY`。
- **工作树收口（O1）**：此前累积的 45 个修改 + 8 个新增文件已按主题拆分为 `d836d43`（PT100/温湿度）、`2d38bc1`（继电器 IN 端/多行标签/扩展包管理/fitView 取消）、`460f2b4`（文档/指南/交接）并推送 `origin/main`。

---

## v1.2.0 之后（2026-12-27）：元件名称多行显示与 Ctrl+Enter 换行

- **需求**：元件名称支持多行（用户截图中名称分两行），画布标签随行数增高并保持居中，不压住元件本体。
- **编辑**：`packages/editor/src/components/panels/PropsPanel.tsx` 的「名称」由单行 input 改为自动增高 textarea（`data-testid="device-name-input"`，高 32–180px）；`Ctrl+Enter` / `Cmd+Enter` 在光标处插入换行并恢复 caret，普通 `Enter` 不换行，输入法组合期间不拦截；换行直接写入 `Device.name`。英文文案（`i18nEnPhrases.ts`）与 `Inspector.css` / `styles/inspector.css` 同步。
- **几何**：`packages/editor/src/deviceLabelGeometry.ts` 新增 `DEVICE_LABEL_LINE_HEIGHT = 14`、`normalizeDeviceLabelText`（CRLF/CR 归一化）；`getDeviceLabelSize` 单行 96×20，多行按最长行定宽、高 = 行数 × 14 + 6；`getDeviceLabelOffset` 对多行向外侧移动 `(height − 20)/2`（位号上移、名称下移）；`getDeviceLabelRect` 使用实际宽高。
- **X6 就地更新根因与修复**（`packages/editor/src/x6Adapter.ts`）：更新循环用 `existing.setProp('attrs', value)` 整对象替换 attrs，丢掉了 X6 rect 默认的 `body.refWidth/refHeight = '100%'` 与初始居中的 `label.refX/refY = '50%'`，所以即使 `setSize` 后 rect 仍停在旧 96×20、text transform 仍停在旧 `matrix(...,48,10)`。修复：`deviceLabelToX6Node` 显式写 `label.refX/refY:'50%'`、`body.refWidth/refHeight:'100%'`、`textWrap` 宽高、`lineHeight:14`；`textAnnotationToX6Node`、`groupLabelToX6Node`、`powerBusToX6Node` 的 body 同样显式补 `refWidth/refHeight`。`renderDocumentToGraph` 更新顺序为 position → attrs → setSize（X6 resize 是 PRIOR 同步任务，需在 attrs 后执行）。
- **验证**：`x6Adapter.test.ts` 新增 `multi-line device labels` 2 项（几何/CRLF/ref 属性/增量 sizeUpdates+1/未删除重建、textAnnotation 合约）；editor `tsc --noEmit` 通过；`vitest run` 42 文件 **437 项**全部通过；新增 `e2e/device-multiline-label.spec.ts` 通过（Ctrl+Enter 换行、普通 Enter 不换行、textarea 增高、rect 96×34、两个 tspan、text `matrix(1,0,0,1,48,17)`、名称向下扩展、Ctrl+S 导出 `sb1.name === '电机\n启动'`）；`subsheet-view.spec.ts` 的旧 `.inspector-body input` 选择器改为 `getByTestId('device-name-input')` 后通过；复跑 `subsheet-view`、`symbol-library-management`、`symbol-library-upgrade` 共 8 项通过。视觉截图 `/tmp/multiline-after.png` 显示两行名称居中、不压元件。
- **文档**：`docs/USER_GUIDE.md` 4.4、`docs/USER_GUIDE.en.md` 5.4、`CHANGELOG.md` Fixed、`AGENTS.md` 编辑器说明已更新。

---

## v1.2.0 之后（2026-12-27）：ELK 层间距降低导线交叉（lq-crossings）

- **需求**：用户恢复 `lq-crossings`——降低 17 份线路图语料在 ELK 自动布局后的导线交叉数（基线 crossings 272、labelHits 16、manhattanFallbacks 174、hits/endpointHits 0）。
- **实验**：对 `packages/editor/src/elkLayout.ts` 的 ELK `layoutOptions` 做 20+ 组单变量全量扫描（greedySwitch、favorStraightEdges、bk._、layering._、wrapping、aspectRatio、crossingMinimization、edgeNodeBetweenLayers、edgeEdgeBetweenLayers），结果见 `docs/LAYOUT_CORPUS.md`「已尝试未采用（2026-12-27，交叉优化扫描）」。
- **采用**（`7b593bd`）：`elk.layered.spacing.edgeEdgeBetweenLayers: '44'`（ELK 默认 10）并 `edgeNodeBetweenLayers` 44 → 60。
- **结果**：crossings 272 → **257**、labelHits 16 → **4**（只剩 temperature-control 的 ps1）、manhattanFallbacks 174 → **104**、hits/endpointHits/overlaps/labelOverlaps 保持 0；宽高比 0.62–2.61。审计新增 `overlapCrossings`（共线并行 / jumpover 弧采样相位差被误计的交叉：257 中 97）。
- **验证**：editor vitest 42 文件 435 项通过；typecheck、lint（0 error / 3 warning 既有）、prettier、docs:verify 通过；`docs/layout-corpus-report.json` 重生成。
- **遗留**：`docs/LAYOUT_CORPUS.md` 后续建议 1（ELK sections → vertices）、2（剩余 104 条 manhattan 回退）、4（审计接入 CI 门禁）。

---

## v1.2.0 之后（2026-12-27）：温湿度变送器四线制 RS485 端口

- **需求**：温湿度传感器接线改为一个 `VIN`、一个 `GND`、一个 `485A`、一个 `485B`。
- **实现**（`packages/symbols/src/builtinSymbols.ts`）：`temp_humidity_sensor` 去掉原 `+24V` / `0V` / `4-20mA` 三个端口，改为左侧 `VIN`（`power_pos`，DC24V）与 `GND`（`power_neg`，DC24V）、右侧 `485A` 与 `485B`（`rs485`），四端口均位于 y=26/62（偏移 26/88、62/88），与重绘的四端子 TH 本体引线对齐；`defaultSpec` 改为 `DC24V RS485 -40~80℃`，usage 与 `symbolDocs.ts` 中英文说明、别名（`VIN`、`GND`、`485A`、`485B`、`RS485`、`Modbus`）同步更新。
- **测试**：`packages/symbols/src/symbols.test.ts` 新增四端口/类型/偏移、默认规格与搜索断言；symbols 10 个文件 122 项通过；`packages/editor` 重新 `tsc --noEmit` + `vite build`；`all-port-labels.spec.ts` 通过（所有 156 个符号端口标签可读、不压字）。
- **文档**：`docs/symbol-catalog.md` 端口数改为 4、默认规格更新；`docs/screenshots/temp-humidity-sensor.png` 保存四端口预览；CHANGELOG Unreleased 已记录。

---

## v1.2.0 之后（2026-12-27）：PT100 三线制传感器与独立温度变送器

- **需求**：PT100 传感器是 3 个输出的三线制本体；PT100 对应的温度变送器是三个接头一组的独立元件，两者分开。
- **实现**：`packages/symbols/src/builtinSymbols.ts` 将 `pt100_sensor` 改为 3 端口三线制 RTD 本体（1 上单线端、2/3 下同侧双线端，96×86，标 `3W`，说明明确不含变送器）；新增独立内置符号 `pt100_transmitter`（`PT100 温度变送器 (TT)`，168×112）：左侧 `1/2/3` 成组三线制 RTD 输入，右侧 `OUT+`/`OUT-` 两线制 4–20mA 电流环输出。`symbolDocs.ts` 补充中英文描述与别名（PT100、三线制、RTD、4-20mA、TT）。
- **验证**：`packages/symbols` 10 个测试文件 / 121 项全部通过（新增 PT100 专项断言）；已 `tsc` 构建 dist 并用无头 Chrome 预览 `/tmp/pt100-symbols.png` 确认传感器 3 线、变送器输入成组与文字不重叠。
- **文档/计数**：内置 105→106（63 基础，合计 156）；同步 AGENTS.md、README.md、中英文用户指南、SYMBOL_IMPORT、ROADMAP、LONG_TERM_PLAN、`docs/symbol-catalog.md` 与 E2E 计数断言；CHANGELOG Unreleased 已记录。

---

## v1.2.0 之后（2026-12-27）：多路继电器组左侧每路线圈驱动端

- **需求**：多路继电器组左侧原来只有一个共享 `GND`，无法按路驱动线圈；改为每路一个驱动节点，有几路就有几个 `IN`，再加一个公共 `GND`。
- **实现**（`packages/editor/src/relayStrip.ts`）：`RelayStripLayout` 新增 `coilPorts`；每路生成 `U{路}_IN`（标签 `IN{n}`、引脚号 `{单元位号}-IN`、`electricalType: 'coil'`、`side: 'left'`、`optional: true`），位于触点端口之后、`GND` 之前。横向排列控制列自上而下为 `GND, IN1..INn`，路数多时自动加高（`height = max(99, 20 + n×18)`），单元卡片同步拉伸到底边、触点引线在卡片内延伸；竖向排列 `IN_i` 位于各单元线圈中心（y = i×pitch + 48×scale），并绘制 `relay-coil-lead` 接入线圈。新增 14px 左侧控制端口留白 `RELAY_STRIP_CONTROL_GUTTER`，避免接地符号/标签压住第一路卡片（横向 width = n×pitch+14，竖向 width = crossSpan+14）。`ensureRelayStripGroundPort` 扩展为同时补齐 `IN` 与 `GND`，载入旧数据自动修复并加高；改路数/节距/方向保留既有端口 ID 与已接导线，`U{路}_IN` 已接线同样阻止减少路数。
- **面板/文案**：`RelayStripPanel.tsx` 在端子列表上方展示左侧控制端口列：`GND` 芯片 + 每路 `IN{i}` 芯片（`data-testid=relay-coil-chip-K{i}`，已接线高亮）；i18n 中英文与样式已更新。
- **验证**：`relayStrip.test.ts` 18 项、`x6Adapter.test.ts` 54 项通过；editor `vite build` 成功；Playwright `relay-strip.spec.ts`（6 项）、`note-point-and-relay-pitch.spec.ts`（2 项）、`relay-strip-labels.spec.ts`（1 项）共 11 项通过。视觉核验：4 路横向 302×99（17 端口）、12 路横向自动加高至 236px 且卡片拉伸、3 路竖向 113×216，左侧 GND/IN 与卡片无重叠。
- **文档**：`docs/USER_GUIDE.md` 8.7 与 `docs/USER_GUIDE.en.md` 9.7 已更新；CHANGELOG Unreleased 已记录。

---

## v1.2.0 之后（2026-12-27）：布局后标签自动避让导线

- **问题**：ELK 布局后，元件位号 / 名称标签（默认在器件上下方居中）常被垂直或拐入的导线穿过：语料审计 `labelHits` 985（17 份全部命中，61 个标签、111 条导线）。
- **方案**（`a16a650`）：ELK 布局提交后、在 X6 完成路由的同一同步周期内读取各边折线（`packages/editor/src/graphRoutes.ts` 的 `collectGraphRoutes`：`[sourcePoint ?? sourceAnchor, ...view.routePoints, targetPoint ?? targetAnchor]`；X6 `EdgeView.routePoints` 只含内部折点），由 `packages/editor/src/labelAvoidance.ts` 的 `resolveLabelAvoidance` 为每个被穿过的标签搜索最近的无导线 / 无器件 / 无标签冲突位置（10px 步进），写回 `Device.meta.<tag|name>LabelAutoDx/Dy`（与手工拖动的 `tagLabelDx/Dy` 分开，手工偏移优先）；再次执行 ELK 布局时 `stripAutoLabelOffsets` 清除旧的自动偏移。
- **结果**：17 份语料 `labelHits` 985 → 16（仅 delayed-sequence-start 的 km2 名称 12、temperature-control 的 ps1 名称 4，周围无可行位置）、`labelOverlaps` 1 → 0、`hits` / `endpointHits` 0、`crossings` 272、`manhattanFallbacks` 174；状态栏提示「ELK 自动正交布局完成。已自动调整 {n} 个标签位置避开导线。」（含英文）。
- **测试**：新增 `packages/editor/src/labelAvoidance.test.ts`（8 项）、`graphRoutes.test.ts`（3 项）；editor 422/422、coverage 77.07% stmts / 79.23% lines、e2e:gate 35/35；CI 52051625861 与 E2E 52051625933 成功。
- **遗留**：`lq-crossings`（ELK 交叉优化）仍待办；`lq-label` 已完成。

---

## v1.2.0 之后（2026-12-27）：LD-B10 文档切换卡顿修复

- **根因**：X6 `MiniMap` 的 `targetGraph` 与主图共享 model 但以 `async: false` 创建，每次模型变更都同步重路由全部导线（LD-B10 单次加载约 11k 次 manhattan 路由，其中约 4.6k 来自小地图）；主图 `async: false` 下高亮 / 换页逐 prop 同步 flush，同样触发重路由。
- **修复**（`b8e6355`）：小地图 `graphOptions: { async: true }`；新增 `packages/editor/src/deferredRender.ts` 的 `withDeferredRender(graph, fn)`，`renderDocumentToGraph` 与 `applyHighlights` 包入；`renderDocumentToGraph` 在 `addCells` 前先 `flushJobsSync()` 清掉挂起的删除任务（X6 JobQueue 按 cell id 去重，删节点会连带删边，否则导入复用 id 的文档后 DOM 残留重复导线视图）。
- **结果**：`ld-b10-field` 切换 7223 ms → 557 ms（6× CPU 降速长任务 80.9 s → 3.4 s），manhattan 路由 6132 → 753，其他内置样例 12–55 ms；editor 单测 411/411、全量 E2E 133/133、CI 与 E2E 工作流绿。
- **新增测试**：`packages/editor/src/deviceCombo.test.ts`、`deferredRender.test.ts`（editor statements 覆盖率 76.42%）。
- **遗留**：ELK 交叉优化（`lq-crossings`）仍待办（`lq-label` 已在下一节完成；5 组未采用实验已记录在 `docs/LAYOUT_CORPUS.md`）。

---

## v1.2.0（2026-12-26）：内嵌内部图 / 元件组合 / 线路图语料 / 布局质量

- **范围**：`subsheet_view` 内嵌内部图（只读引用子图直接印在同一页、双击进入编辑、返回自动刷新）；元件组合 `deviceCombo.ts`（多选生成组合框，整组拖动/复制/删除/撤销，含锁定保护）；17 份公开线路图语料 `examples/circuit-corpus/` + `docs/LAYOUT_CORPUS.md` + `packages/editor/scripts/audit-layout-corpus.mjs`；X6 导线刷新修复（保留 `lines.connection` / `wrap` 默认 attrs，穿器件采样 413→0）；manhattan padding 12→4（端点穿入 14→0）；ELK `wrapping MULTI_EDGE + aspectRatio 1.6`（交叉 319→272，回退警告 432→376）；`docs/LAYOUT_CORPUS.md` 记录了 5 组未采用的 ELK 实验。
- **版本**：12 个 manifest 1.2.0；`CHANGELOG.md` `[1.2.0] - 2026-12-26`；tag `v1.2.0`。
- **验证**：`pnpm run test` 1411/1411（124 vitest 文件 + create-elecanvs 5，11 包）、`test:e2e` 133/133（53 文件）、E2E 门禁 35/35（12 文件）、typecheck、lint（0 error / 2 warning）、format、build、docs:verify、release:check、arch:check（hierarchy.ts 行预算 1350→1550）。
- **遗留**：ELK 交叉优化（`lq-crossings`、`lq-label`）仍待办，已记录 5 组未采用实验。

---

## v1.1.0（2026-12-26）：生态波 E2–E8 收口发布

- **范围**：E2 交付互操作（BOM XLSX 双向 / 逐页 SVG / 可配置接线卡）、E3 EPLAN 开放子集 + AutoCAD Electrical CSV + 厂商 CSV、E4 `@elecanvs/plugin-sdk`、E5 `@elecanvs/symbols/marketplace`、E6 桌面 `--bundle-node` + 更新清单 + 签名/公证脚本、E7 systemd/launchd 模板 + `audit` / `rotate-token`、E8 `collab.ts` 锁与冲突检测；实现提交 `bde95bb`。
- **新增文档**：`docs/INTEROP_EXPORT.md`、`docs/EPLAN_EXCHANGE.md`、`docs/PLUGIN_SDK.md`、`docs/MARKETPLACE.md`、`docs/DESKTOP_UPDATE.md`、`docs/SERVICE.md`、`docs/COLLABORATION.md`。
- **版本**：12 个 manifest 1.1.0（含新包 `@elecanvs/plugin-sdk`）；`CHANGELOG.md` `[1.1.0] - 2026-12-26`；tag `v1.1.0`。
- **验证**：`pnpm run test` 全绿（含 plugin-sdk 13 项）、typecheck 通过、`docs:verify` 通过、`pnpm run build` 通过、`release:check` 通过（仅脏工作区警告）。
- **限制**：E6 真实 Apple 公证 / Windows 签名需发布者凭据；E2 PDF 仅导出不编辑；E3 非官方兼容；E4 SDK 非沙箱；E5 无真实网络下载 / 签名；E7 未在主机实际启用服务；E8 纯函数锁状态机。
- **并行会话**：`packages/editor/**`、`packages/symbols/src/index.ts`、`docs/USER_GUIDE*.md` 的未提交改动（组合框等）未纳入本次提交。

---

## v1.0.0（2026-12-26）：v1.0「工程可用」收口发布

- **承诺**：自 1.0.0 起公共包遵循 SemVer 稳定承诺（`docs/COMPATIBILITY.md` / `docs/RELEASE.md` 已更新，`0.x` 阶段说明退场）。
- **路线图**：`docs/LONG_TERM_PLAN.md` 的 M7 / M8 / M9 标记完成；v1.0 里程碑 M1–M13 与 v0.9 驱动层 L1–L8 全部交付（v0.9.0 已包含实现），E1/E9/E11/E12 随 0.9.0 发布。
- **版本**：11 个 manifest 1.0.0；`CHANGELOG.md` `[1.0.0] - 2026-12-26`；tag `v1.0.0`；硬编码版本号（`elecanvs-mcp` VERSION / server info、KiCad `generator_version`、skills README）同步 1.0.0。
- **验证**：`pnpm run test` **1207/1207**（109 文件，10 包）；CI 绿（12e6a48）；E2E 绿；release:check / docs:verify / typecheck / lint / format / build / arch / perf gate 通过。
- **CI 修复**：dsh-utils statements 覆盖率 83.93% → 87.98%（新增 `evidenceGuard-extra.test.ts` 4 个测试，阈值 85%）。
- **遗留（v1.1+）**：E2–E8、E10；M12 仍为部分（仅 deepseek-flash 实测）；npm 实际发布与 Docker 构建需维护者确认 / 环境；5 客户端 GUI 未实测。

---

## v0.9.0（2026-12-26）：长期路线图第一波（v0.9 驱动层 + v1.0 工程可用 + v1.1 生态首批）

- **MCP（L1/L2/L3/L5/L6/L8）**：22 工具（+6 个 `terminal_*`）、15 resources + 3 prompts；写操作四级风险 + 本地审批文件/hook + JSONL 审计；HTTP 1 MiB 上限（413）与 120 次/60 秒限流（429 + Retry-After）；客户端认证矩阵 `scripts/verify-client-matrix.mjs`（stdio/HTTP 14/14，`docs/CLIENT_MATRIX.md` + `.json`）；`elecanvs-mcp init` 生成 5 客户端配置（stdio/HTTP，默认 stdout，`--out` 防覆盖）；npm `next` 预发布（`npm-publish.yml` `dist_tag`、版本脚本支持 `x.y.z-rc.N`、`publish-check` 预发布）。mcp-server 58 测试。
- **IR（M1/M2/M3/M4/M5/M6/M10/M13）**：`@elecanvs/ir/schema` JSON Schema 子路径、真实 schema 迁移链、ERC 规则包（3 预设）、线束/屏蔽/双绞/接插件模型、变更集（评论/审批/回滚）、交付包（SVG/PDF/BOM/线表/端子卡/manifest，`pnpm run delivery:export`）、IEC 81346 / GB/T 5094 代号与跨页互引、分支/基线/三路合并（`docs/BRANCHING.md`）。IR 395 测试。
- **模板（M11）**：新增 `protection-device` / `inverter-drive` / `servo-drive` / `connector-harness` → 11 模板。
- **导入导出（E1）**：`exportKicadSchematic`（多页 sheet / hierarchical_label / 确定性 UUID / bus、bus_entry、text、no_connect / PowerBus 往返），importers 63 测试。
- **护栏（M12）**：`evidenceGuard` + workflowGuard 组合指令放行 + 模型矩阵；真实模型写路径 E2E PASS（headless 临时 overlay `scripts/model-e2e-auto-approval.mjs`，仅 `elecanvs_apply_patch` 返回 `allowed-once`）。
- **治理/安全/示例（E9/E11/E12）**：RFC 流程、SECURITY、MCP 威胁模型、依赖审计脚本、去标识化真实示例与扩展文档校验。
- **分发（M7）**：npm 发布元数据、`create-elecanvs`、Dockerfile、`publish-check`。
- **架构**：`packages/ir/src/domainTemplates.ts` 2256 行（7 个领域模板数据），行数预算 1600 → 2300（显式评审）；mcp-server / kicadExport 硬编码版本号升到 0.9.0。
- **验证**：`pnpm run test` **1203/1203**（108 文件，10 包）；`test:e2e:gate` **35/35**（12 文件）；完整 E2E 116/117（47 文件；1 项 ERC 过滤在并行负载下 30s 超时，单跑 14.8s 通过）；`perf:gate` PASS；`lint` 0/0、`typecheck`、`format:check`、`arch:test`（9 项）/`arch:check`、`build`、`docs:verify`、`release:check` 11 pass / 0 fail。
- **版本**：11 个 manifest 0.9.0，`CHANGELOG.md` `[0.9.0] - 2026-12-26`，tag `v0.9.0`。
- **遗留**：npm 未实际发布（无凭据）；5 客户端 GUI 未实测；M12 仍为部分（另 2 个 profile 模型矩阵未跑）；E2–E8、E10 待做。

---

## v0.8.0（2026-12-26）：桌面文档图纸库（Documents/Elecanvs/<图纸名>/）

- **桌面版文档图纸库**：`scripts/standalone-server.mjs` 新增本地图纸库 API（`GET /api/projects` 列出 `Documents/Elecanvs/*/project.elecanvs`；`POST /api/projects/open` 读回项目文件；`POST /api/projects/save` 新建或原地覆盖；`ELECANVS_PROJECTS_DIR` 可覆盖根目录；文件夹/文件名越界校验、异源 403、`IDENTITY_CONFLICT` 409）。每张图纸独立文件夹，含 `project.elecanvs`、`document.json`、`symbols/custom-symbols.json`。
- **编辑器接入**：新增 `packages/editor/src/desktopLibrary.ts`（探测 / 刷新 / 打开 / 保存 API 客户端）与 `desktopLibrary.test.ts`（6 项）；`useProjectIO.ts` 增加桌面图纸库探测、保存到当前图纸文件夹（首次保存新建文件夹，再次保存原地覆盖）、打开图纸库里的图纸并绑定文件夹、刷新列表；「导入导出」面板新增「文档图纸库」区域（`desktop-library-box`）。
- **原地覆盖**：本地文件夹保存不再生成带时间戳副本，直接覆盖 `project.elecanvs` / `document.json` / `symbols/custom-symbols.json`；`LocalProjectBinding` 增加 `desktopFolder` 标识。
- **验证**：`pnpm run test` **952/952**（92 文件，8 包）；`standalone-server.test.mjs` 9/9；`desktop-library.spec.ts` 2/2，`local-project-folder.spec.ts` + `local-project-host.spec.ts` 适配后 6/6；`test:e2e:gate` 35 项 / 12 文件（新增 desktop-library）；`lint` 0/0、`typecheck`、`format:check`、`arch:check`、`build`、`docs:verify`、`perf:gate` 通过。
- **版本**：9 个 manifest 0.8.0，`CHANGELOG.md` `[0.8.0] - 2026-12-26`，tag `v0.8.0`。

---

## v0.7.0（2026-12-26）：第四阶段 P4-1–P4-7 完成并发布

- **P4-1 面板 command 化**：`editorCommands.ts` 扩到 22 种 command（新增 patch-device / patch-device-meta / patch-group / patch-reference / patch-wire / patch-power-bus / patch-sheet / patch-document 与 terminal-* / relay-configure），`applyEditorDocumentCommand` 纯函数；`PropsPanel` / `TerminalPanel` / `RelayStripPanel` / `SheetPropsCard` 去掉全部 `onCommitDoc(nextDoc)`（48 / 10 / 4 / 5 处）改发 `onCommand`；`App.tsx` 的 `commitCommand` 统一走 `commitDoc(applyEditorDocumentCommand(baseDocRef.current, command))`；`Inspector.tsx` 合并 `onCommand`。
- **P4-2 orchestrator 运行时强制**：新增 `dsh-plugin/src/workflowGuard.ts` —— `latestHumanInstruction(session)` 取会话最后一条 `source.kind === 'user'` 的 `user/message` 文本（`snapshotEvents()` → `ownEvents()`，runtime-context 不算）；`evaluateWorkflowGuard` 只对 `classifyElecanvsWrite` 的写调用检查，`planWorkflow` 结论为 `clarify` / `unsupported` 时返回 `[WORKFLOW_BLOCKED]` deny，其余放行；`apply()` 用一个 pre-execute 监听组合 guard → 写审批（deny 短路）。`dsh-utils/src/writeApproval.ts` 的 `ELCANVS_WRITE_TOOLS` 补上 `elecanvs_import_kicad`。`workflowGuard.test.ts` 11 项，`gateway.test.ts` +2，`eval/instructions.json` 18 → 20。
- **验证**：`editorCommands.test.ts` 5→12 项，`workflowGuard.test.ts` 11 项，`pnpm run test` **888/888**（88 文件），lint 0/0，typecheck 通过；E2E 门禁见下方补记。
- **P4-3 DSH 版本兼容矩阵 + 运行时提示**：新增 `dsh-plugin/src/dshVersion.ts` —— `detectDshVersion`（`DSH_VERSION` 环境变量 → `process.argv[1]` 包目录向上 → `cwd` 的 `node_modules/@deepseek-ai/dsh` → Electron `app.asar` 清单）、`evaluateDshVersion`（对照 `0.1.2-rc.1 / 0.1.5-rc.2 / 0.3.0-rc.5` 给出 verified / untested / unsupported / unknown）、`formatDshVersionWarning`；`apply()` 经 `ctx.logger.warn`（或 `console.warn`）输出非阻断 warning。顺带修复 `verify-client-bundle.mjs` 的 vm 沙箱缺少 `TextEncoder/TextDecoder`。验证：0.1.2-rc.1 与 0.1.5-rc.2 的 `--dump-config` exit 0、bridge 12/12、`verify:client` 通过；`dshVersion.test.ts` 13 项；`pnpm run test` **901/901**（89 文件）。
- **P4-4 KiCad 总线成员展开**：`importers/src/kicad.ts` 新增 `expandKicadBusLabel` 与 `stats.busMembers` / `stats.busEntryLinks`；向量总线标签 `D[0..7]` / `DATA[7..0]` 展开为成员网络（上限 256，组总线不展开），`bus_entry` 按导线成员标签归属成员、无匹配时中文告警；新增 golden `kicad-bus-members` fixture 与 3 个单测；`pnpm run test` **905/905**（89 文件）；`KICAD_INTEROP(.en).md` 更新。

- **P4-5 增量编辑性能预算**：新增 `packages/editor/scripts/benchmark-edit.mjs`（Playwright 驱动真实编辑器 UI；500/1000/2000 档 × 5 次，微调 / 属性编辑 / undo / redo / preview 取消与应用 / 切页），原始数据 `docs/benchmark-edit.json`（15/15 成功）；`scripts/performance-gate.mjs` 新增 `EDIT_BUDGETS`（约 2× 中位）与 `--edit`；`docs/PERFORMANCE.md` 新增「增量编辑墙钟基准」节；`pnpm run perf:gate` PASS。
- **P4-6 覆盖率棘轮 + 编辑器测试补强**：`packages/editor/vite.config.ts` 增加 V8 coverage 配置（thresholds lines/statements 75）；新增 `src/x6Highlights.test.ts`（18 项）与 `src/hooks/useCanvasCommands.test.ts`（22 项，renderToStaticMarkup 调 hook）；编辑器覆盖率 71.07 / 64.3 / 72.95 / 73.15 → **76.81 / 71.9 / 74.46 / 79.06%**（31 文件 287 测试）；`pnpm run test` **945/945**（91 文件）；`useProjectIO` 仍由 E2E 覆盖（无 jsdom）。
- **P4-7 0.7.0 收口发布**：9 个 manifest 0.7.0；CHANGELOG `[0.7.0] - 2026-12-26`；`RELEASE.md` / `DESKTOP.md` / `DSH_INTEGRATION.md` 版本声明刷新；`pnpm run test` 945/945（91 文件）、`test:coverage` 8 包通过、`test:e2e:gate` 33/33、`perf:gate` PASS、format / lint / arch / build / typecheck / docs:verify 全绿；tag `v0.7.0` 已推送。

---

## v0.6.0（2026-12-25）：遗留目标收口（R-07 / R-10 / R-11 / R-20）

- **R-10 状态内核**：新增 `packages/editor/src/editorWorkspace.ts`（`EditorWorkspaceState` / `editorWorkspaceReducer`：`document` / `select` / `select-nodes` / `set-active-sheet`，文档变更后 reconcile 失效选择与 active sheet）与 `useEditorWorkspaceStore`；`App.tsx` 删除 3 个独立 selection/sheet `useState`；新增 `editorCommands.ts`（`add-device` / `add-group` / `add-reference` / `add-power-bus` / `update-device` / `delete-entity`），`useCanvasCommands.ts` 改用 command。
- **R-11 preview 事务**：`editorDocumentReducer` 新增 `apply-preview`，`previewDoc` 原子提交为一步可撤销历史；`clear-preview` 回滚不触碰已提交 doc/history。
- **R-07 桥接错误**：编辑器 iframe 启动向父窗口发 `boot`（`editorOrigin` / `allowedHostOrigin`）；`bridge-protocol` 新增 `BridgeBootMessage` 校验；`hostBridge` 先校验 origin，错误回传 `ORIGIN_MISMATCH` / `EDITOR_UNAVAILABLE` / `HANDSHAKE_TIMEOUT` / `INVALID_SESSION`，iframe reload 后重新 hello。
- **R-20 文档指标**：`docs/REVIEW_BACKLOG.md` R-07/R-10/R-11/R-20 勾选 + 进度；`docs/SPRINT_METRICS.md` 基线 868/868；`docs/PHASE4_PLAN.md` 新计划（0.7.0：面板 command 化、orchestrator 运行时强制、DSH 版本矩阵、KiCad 总线、增量编辑性能、覆盖率棘轮）。
- **验证**：`pnpm run test` 868/868（87 文件，8 包）；`test:e2e:gate` 33/33；lint 0/0；`format:check` / `typecheck` / `build` / `docs:verify` / `arch:check` 通过。
- **版本**：9 个 manifest 0.6.0，`CHANGELOG.md` `[0.6.0] - 2026-12-25`，tag `v0.6.0`。

---

## v0.5.0 发布（2026-12-25）：第三阶段收口

- **KiCad 收尾**：P3-1 编辑器多文件导入（`kicadImportFiles.ts` + 多选 `.kicad_sch`）；P3-2 `bus` / `bus_entry` 解析（bus 仅几何、bus_entry 两段连通）；P3-3 多 sheet 网表导出（按 `doc.sheets` 层级输出 sheet 行与 `Sheetname` / `Sheetfile` / `sheetpath`）。
- **桌面分发**：P3-4 macOS dmg（`hdiutil`，UDZO，卷根 `Elecanvs.app` + Applications 快捷方式；非 macOS 跳过；`--no-dmg` 关闭；不签名/不公证；sha256 进 `desktop-manifest.json` 与 sidecar）。
- **版本**：9 个 manifest 0.5.0，`CHANGELOG.md` 的 `[0.5.0] - 2026-12-25` 已定稿，tag `v0.5.0`。
- **同期合入**：引脚名称显隐、通用「电源」符号（内置 103）、导线编号默认隐藏、`PropsPanel` 格式化等并行会话改动。
- **验证**：`pnpm run test` 844/844（85 文件，8 包）、`test:e2e` 106/106（41 文件）、`test:e2e:gate` 33/33、`perf:gate` PASS（X6 中位 3154 / 5253 / 4797 ms）、`format:check` / `lint` / `typecheck` / `build` / `docs:verify` / `arch:check` / `release:check`（提交前 1 脏工作区 warning）通过，`desktop:test` 9/9。

## 第二阶段 P2-8 桌面分发（2026-12-25）

- 新增 `scripts/package-desktop.mjs`（`pnpm run desktop:package` / `desktop:test`）：零新依赖，用 `deflateRaw` + CRC32 写确定性 zip；产出 `elecanvs-<version>-macos-arm64.zip`（`Elecanvs.app`）与 `elecanvs-<version>-windows-x64.zip`（`Elecanvs.cmd`），复用系统 Node `>=22.13`，包内带 `SHA256SUMS.txt` / `manifest.json` / `README.md` / `LICENSE`，外部带 `.sha256` 与 `desktop-manifest.json`。
- `scripts/standalone-server.mjs`：`resolveDistDir` 支持 `--dist` / `ELECANVS_DIST` / 仓库 `packages/editor/dist` / 桌面包 `app/dist`；主模块守卫改 `realpathSync` 比较（修 `/tmp` 符号链接下启动器静默退出）。
- CI 加 `desktop:test` + standalone-server 测试；Release 上传两个桌面 zip、`.sha256` 与 `desktop-manifest.json`。文档：`docs/DESKTOP.md`。未做：dmg/nsis、签名公证、Windows 真机验证。

---

## v0.4.2 发布（2026-12-25）：P1 收口

- **动态视口 LOD**：`viewportLod.ts` 新增 `resolveViewportLodLevel(scale, doc)`——设备 >120 且缩放 <45% 时切 overview、放大回全量端口标签；导线 >300 的线密图常驻 overview。`App.tsx` 改为监听 X6 的 `scale` 事件（原 `scale:change` 并不存在，顶栏缩放百分比因此一直停在 100%，已修复），缩放触发的 LOD 切换经 `lastSyncedDocRef` 判定文档未变而保留当前选中；新增 3 个 `resolveViewportLodLevel` 单测与 `e2e/dynamic-lod.spec.ts`。
- **发布 E2E 门禁**：新增 `pnpm run test:e2e:gate`（9 个高风险 spec、28 项、`--workers=2`，本地实测 21.5s 全过），`.github/workflows/release.yml` 在单元测试后安装 Playwright Chromium 并执行该门禁；`docs/RELEASE.md`、`AGENTS.md` 已记录。
- **同期合入的其他改动**：导线两端方向箭头（默认无箭头）与颜色选择（默认黑色，多色可选）、继电器组节距与 SPST-NO 绘制修复、说明点标注、元件标签显隐、本地项目文件夹版本化、导线重绘等。
- **验证**：`pnpm run test` 793/793（editor 200、ir 239、symbols 103、dsh-plugin 102、terminal-plugin 51、dsh-utils 44、importers 43、bridge-protocol 11），`typecheck`、`lint`、`format:check`、`arch:check`、`docs:verify`、`build`、`perf:gate`、`release:check` 通过；Playwright E2E 98 项，发布门禁 28/28。
- **版本**：根包与 8 个 workspace 包均为 0.4.2，`CHANGELOG.md` 的 `[0.4.2] - 2026-12-25` 段已定稿，tag `v0.4.2`。

---

## 本次会话补充（2026-12-25）：元件体验与继电器组

- **元件库整改**：103 个内置符号完成 13 分类 / 6 大组规范化（`taxonomy.ts`），新增 2 个一键安装扩展包共 50 个符号（`extensionPacks.ts`，合计可安装 153 个）；新增 9 个单端点电源符号（L / N / L1 / L2 / L3 / PE / 24V / 0V / 电源，单端口，属性面板可自定义「电源文字」并保存在 `Device.meta.powerText`；「电源」默认无图形文字）；指示灯等紧凑符号去掉装饰外框；元件库搜索/分组/角标与导入流程整理。
- **元件锁定与删除保护**：锁定元件在属性面板、右键菜单与 Delete/Backspace 删除路径上均受保护；画布不再绘制小锁图标、不产生额外走线障碍，锁定统一在属性面板「元件锁定」切换。锁定同时冻结几何：通用元件端口侧别/位置/增删/均分/间距控件与 Alt+拖动端口、继电器组路数/排列方向/触点形式/停用端口设置均被禁用或拦截；端口名称、电气类型、位号、名称与 BOM 元数据仍可编辑。
- **元件扩展参数**：属性面板新增 12 项「元件参数（选型 / BOM）」——制造商、关联位号组、额定电压/电流/功率、线圈电压、触点容量、极数、防护等级、工作温度、安装方式、备注（`deviceParams.ts`，前两项写 `Device.manufacturer` / `Device.crossRefGroup`，其余写 `Device.meta`）。
- **导线与端子体验**：拖动已接线元件时按对端端口磁吸对齐（横线保持 y、竖线保持 x）；双击导线新增折点并保持平直；参数化端子排点击画布端子排后才显示参数/短接/校核。
- **多路继电器组**：新增「继电器组」标签页与 `relay_strip` 设备（1–12 路，NO/COM/NC 端口，横向/竖向，自动落点避让，已接线通道删除保护）；每路可选 SPDT / SPST-NO / SPST-NC，未用或手动停用的端口在画布绘制为 X、不可接线（`DevicePort.disabled`），已接线端子/通道受保护；IR 文档校验同时拒绝引用停用端口的导线与短接桥；新增 `relayStrip.test.ts`、`portLabelLayout.test.ts` 中停用端口 X 单测，以及 `e2e/relay-strip.spec.ts`（7 项，含触点形式、停用端口、拒接、标签避让、锁定保护与草稿恢复持久化验证）与 `e2e/device-params.spec.ts`。
- **继电器组节距**：`relayStrip.ts` 支持 `unitPitch`（60–240 px，默认 72，较旧版 96 更紧凑；旧数据无元数据时按实际外形推断）；修改节距同步重算继电器组外形与端口偏移，端口 ID、已接导线和网络不变，属性面板提供节距输入与「恢复默认节距」，锁定后冻结；渲染改为局部坐标 + `scale(pitch/96)`。
- **说明点标注**：新增 `notePoint.ts` 与 `note_point` 设备——空心点 / 实心点 / 无圆点 + 多行自动折行说明文字（`Device.name`），字号 8–48、颜色可调（`meta.dotStyle/fontSize/color`），左侧符号库「标注工具」入口，双击画布说明点聚焦属性面板；不参与旋转、缩放、电气连通与 ERC。
- **标签与引脚名称显隐**：属性面板「位号 / 名称标签」提供显示位号 / 显示名称开关；带端口设备另设「引脚名称」→「显示引脚名称」开关（`Device.meta.portLabelsHidden`），隐藏端口外侧引脚名/编号但保留端口锚点、导线与未用端口 X，隐藏后位号/名称标签自动贴近（手动拖动偏移保留），锁定后仍可切换并随 IR/草稿持久化。单测 `deviceLabelVisibility.test.ts`、`x6Adapter.test.ts` 与 `e2e/device-label-visibility.spec.ts` 覆盖。
- **单端点元件（2026-12-25）**：新增内置符号 `single_endpoint`（单端点，位号前缀 `EP`），20 × 20 px、无内部图形、仅 1 个 `generic` 端口；`SymbolDefinition.hideLabelsByDefault` 让位号、名称、引脚编号默认隐藏（`Device.meta.tagLabelHidden` / `nameLabelHidden` / `portLabelsHidden`），属性面板可逐项打开；符号卡片与详情弹窗用 `.symbol-endpoint-preview` 圆点预览，可正常接线并参与追踪与 ERC。内置符号 104 个（61 基础），可安装 154 个；`e2e/single-endpoint.spec.ts` 2 项覆盖添加、显隐、导出/草稿恢复与接线。
- **验证（最新）**：8 包单测 780 项全过（editor 187，含 `notePoint.test.ts`、继电器节距单测），editor `tsc --noEmit` 通过，Vite 构建成功，Playwright E2E 93 项全过（新增 `e2e/note-point-and-relay-pitch.spec.ts` 2 项）；`node scripts/verify-docs.mjs` 通过。文档：`docs/USER_GUIDE.md` 4.2/8.7 与 `docs/USER_GUIDE.en.md` 5.7/9.7 已更新。
- **验证（2026-12-25 早前）**：8 包单测 754 项全过（editor 164、ir 236、symbols 103、terminal-plugin 51、dsh-plugin 102、importers 43、dsh-utils 44、bridge-protocol 11），8 包 `tsc --noEmit` 通过，Playwright E2E 84 项全过；`docs/symbol-catalog.md` 已更新为 103 内置符号 + 50 扩展包符号。
- 文档：`docs/USER_GUIDE.md` 8.7 与 `docs/USER_GUIDE.en.md` 9.7；CHANGELOG Unreleased 已记录。

---

## 最近更新（2026-12-25）：工程质量优化快照

- 审查结论与风险矩阵：[CODE_REVIEW.md](CODE_REVIEW.md)；分阶段路线与验收：[OPTIMIZATION_PLAN.md](OPTIMIZATION_PLAN.md)；可勾选整改项：[REVIEW_BACKLOG.md](REVIEW_BACKLOG.md)。
- 新增第 8 个 workspace 包 `@elecanvs/bridge-protocol`（零依赖 postMessage 协议）；新增 `scripts/check-architecture.mjs`、`scripts/performance-gate.mjs`，CI 接入 `arch:test`、`arch:check`、`test:coverage`、`perf:gate`。
- 核心变化：IR `validateDocumentIntegrity` + `applyPatchAtomic` 闭环；`WriteGateway` 统一 CAS/审批/锁/备份；唯一连通性内核与端子排导出统一；KiCad/QET 导入保真；历史精确回退与跨页过滤；`editorStore`/`graphCellDiff`/preview 只读 guard/undo 状态 reconcile；草稿与版本历史预算；真实 DSH Client 入口、动态提示词、per-session workspace、写审批与 bridge 协议共享；terminal-plugin 浏览器/Node 双 tsconfig。
- 当前验证基线（2026-12-25）：`pnpm run test` **588/588**（bridge-protocol 10、dsh-utils 44、symbols 67、ir 232、importers 43、terminal-plugin 39、dsh-plugin 84、editor 69）；`pnpm run build`、`typecheck`、`format:check`、`docs:verify`、`release:check` 通过；`arch:test` 9/9、`arch:check` 通过；`perf:gate` PASS；Playwright E2E 完整结果 **58/58**（含新增 `interaction-performance.spec.ts`：edit 71ms / undo 58ms / preview 66ms / cancel 63ms / 切页 230ms，预算 1.5s–2.5s）。
- 已知残余：本机 swap 压力下偶发 Vitest worker / Playwright `page.goto` 超时（非业务断言）；`lint` 为 0 error + 0 warnings（R-20C 清 9 条、R-20D 迁 ref 赋值到 useEffect 32→17、R-20E 补齐 8 个 useCallback 的 setter 依赖并保留 3 处带说明的豁免）；DSH 0.3.0-rc.5 真实 Web 侧栏握手与模型预览/批准/拒绝写闭环已由 R-21/R-22 完成，orchestrator 运行时强制、其他 DSH 版本矩阵、R-16/R-17、App.tsx 拆分与 R-19 覆盖率扩展仍在清单中。可移植 patch 与兼容矩阵已由 R-20F 补齐，见 [DSH_INTEGRATION.md](DSH_INTEGRATION.md)。以下历史章节保留 Sprint 9 当时的状态与数字。
- R-20F：新增 `scripts/generate-dsh-patch.mjs` + `pnpm run dsh:patch`，从当前仓库路径生成 gitignored 的 `cordis.patch.generated.yml`（校验两个插件入口与 `rootDir`，转义路径）；生成 patch 经 DSH 0.3.0-rc.5 `--dump-config` 验证通过。新增 [DSH_INTEGRATION.md](DSH_INTEGRATION.md)，记录当前兼容矩阵、安全边界与未验证项（真实 Web 侧栏闭环、其他 DSH 版本、orchestrator 强制）。

---

## 一、已确认的核心决策

1. **只采用真正开源（OSI）方案，排除闭源与伪开源**（已排除 `tldraw` 双授权水印、`JointJS+`、`GoJS`、`yFiles`、`EPLAN`、`AutoCAD Electrical`、`立创 EDA`）。详见 [open-source-analysis.md](open-source-analysis.md)。
2. **技术底座**：**AntV X6 v3.1.8 (MIT) + ELK (`elkjs` 0.12.2, EPL-2.0) + React 19 + TypeScript + 自研电气 IR (MIT)**。
3. **三大核心场景**：
   - **10kV 电力二次回路图**（GB/T 4728 / IEC 60617、CT 二次校验、分合闸回路、线圈-触点交叉引用、DIN 导轨端子排）
   - **机器人内部连线图**（24V/急停/DC-DC/工控机/伺服驱动器/电机、CAN 双绞屏蔽总线与 120Ω 终端电阻、WireViz YAML 双向互通、BOM）
   - **柜内端子接线图**（通用功能模块与可编辑引脚、DIN 端子排、分组框、跨图引用、交流母线、接触器/热继电器/按钮/指示灯/风机）
4. **端子排单独插件化**：抽离 `@elecanvs/terminal-plugin`，同时服务编辑器 UI 与 `dsh` Agent。

---

## 二、当前已完成内容

| 包 / 文件                               | 状态      | 关键能力                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/ir`                           | ✅ 已完成 | `ElecanvsDocument` IR、多页 `Sheet`/`sheetId`、`TerminalKind`/`TerminalBridge`、校验、引脚解读、回路追踪/最短路径、ERC、Patch/Diff、BOM/接线表/端子排 CSV/WireViz YAML 导出、10kV/机器人/柜内端子三示例；母线端点贯穿校验、追踪、汇总、导出与 Patch，五类图元共享全局 ID 空间；**Sprint 7**：`.elecanvs` 项目包（`project.ts`、`sha256.ts`：manifest/document/resources、SHA-256 校验、自定义符号资源）、版本快照/差异/回退（`history.ts`、`patchBuilder.ts`）、`ElecanvsDocument.metadata.revisionNumber/changeSummary/updatedAt` 由 `applyPatch` 自动维护；**Sprint 9**：领域模板包 `domainTemplates.ts`（`DOMAIN_TEMPLATES`：`10kv-feeder` / `vfd-cabinet` / `robot-cell`）与 KiCad version E 网表导出 `kicadNetlist.ts`（`exportKicadNetlist(doc, { source?, date?, tool? })`，复用 `buildNetlist`，固定 `date` 可复现）                                                                                                                                                                                                                                                                             |
| `packages/symbols`                      | ✅ 已完成 | **94 个** IEC 60617 / GB/T 4728 与机器人 SVG 符号（68 基础含 8 端子接线单色符号与通用可配置元件 + 26 扩展：电力一次设备 / 过程仪表与控制 / 电子元件 / 机器人安全与人机）及精确 Port 元数据；每个符号含中英文名称、双语说明（`descriptionZh`/`descriptionEn`）、`usage`、`keywords`、`aliases`（`symbolDocs.ts`）；`searchSymbols` 加权中英文搜索、`validateSymbols`、`customSymbols` 自定义校验/持久化；**Sprint 8/9**：`./bulk-import` 外部符号批量导入（`importSymbolFile(s)` / `importQetElement` / `importSvgSymbol` / `importSymblrPack` / `importKicadSymbolLib` / `buildSymbolPack` → `elecanvs-symbol-pack` v1 + 逐符号 provenance，CLI `pnpm run symbols:import`，示例 `examples/symbols/` 与 `examples/symbol-packs/`，见 [SYMBOL_IMPORT.md](SYMBOL_IMPORT.md)）；`expansionSymbols.ts` 新增 26 个手绘内联 SVG 符号（`symbolDocs.ts` 双语说明/别名）                                                                                                                                                                                                                                           |
| `packages/importers`                    | ✅ 已完成 | 零 GPL：WireViz YAML 导入、QElectroTech `.qet` XML 导入、**KiCad 6–10 `.kicad_sch` 原理图导入**（`kicad.ts` `importKicadSchematic(text, { id?, title?, scale? })` → `{ document, warnings, stats }`：内嵌 `lib_symbols`、多单元、同文件 `extends`、隐藏电源引脚参与连通、位号优先级 `instances → project/path/reference → property`、并查集合并、内置符号映射 + 通用矩形回退、`validateDocument`；`sheetFiles` 层次化：sheet 块设备 + 接口设备 + 跨层连通、循环/重复保护；bus entry 未支持）、AutoCAD DXF R12 ASCII 导出                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `packages/terminal-plugin`              | ✅ 已完成 | 同构核心 `.` + `dsh` 插件 `./dsh`（**10 个 `terminal_*` 工具**，含 `terminal_configure` 与参数化短接组 `terminal_shorting`）：DIN 导轨 SVG / 打印级 HTML / CSV / Markdown、参数化孔位配置、参数化短接组（`shortingGroups` 持久化在 `bridges`）、单对短接片、追加端子、自动重排号、端子排专项 ERC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `packages/dsh-plugin`                   | ✅ 已完成 | **12 个 `elecanvs_*` 工具**（已对齐真实 `dsh` `ToolDefinition` + Standard Schema v1 `Config`）+ `src/client.ts` 右侧栏 Tab 桥接；**Sprint 4**：`prompts/elecanvs-assistant.md`、`src/prompts.ts`（中英文系统提示词 + 5 条 few-shot）、`src/orchestrator.ts`（`planWorkflow` 9 种工作流 / `listToolNames` 22 工具）、`eval/instructions.json`（10 条双语评测指令）；结构化错误统一 `normalizeToolError`，`apply_patch` 原子失败返回 `issues[]` 与恢复建议；**Sprint 7**：`elecanvs_summary` 输出 Schema 的 `parentId` 改为 `oneOf:[string,null]` 以兼容 dsh JSON Schema 子集，真实模型写路径 `apply_patch(write=false/true)` 已跑通（见 [MODEL_E2E.md](MODEL_E2E.md)）                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `packages/editor`                       | ✅ 已完成 | 类 Visio 交互画布、拖拽符号库、**中英文双语界面**（右上角 EN/中文，`i18n.tsx` + 211 条短语映射）、**符号搜索/过滤/收藏/最近使用/自定义导入/双语说明卡**、独立文字注释、MiniMap、正交避障 + 跳弧、导线线段/折点/标签独立移动与持久化、参数化端子排与动态孔位 SVG、端子孔双向高亮、CAN 标签避让、**多页复制/拖拽排序/页属性/级联删除确认+Undo/跨图引用**、对齐/分布/微调/网格/`?` 快捷键、`Ctrl+S` 下载 IR JSON、`Ctrl+F` 聚焦搜索、**ELK 布局 Web Worker**、AI Patch/Diff 预览、6 标签页、`dsh` `postMessage` 桥接；**通用可配置元件**支持自定义名称/长宽、四边端口增删/命名/定位、Alt+拖动端口、连线与持久化；**Sprint 7**：顶栏「保存项目」`.elecanvs` + 导入导出面板「打开项目」`project-file-input`、草稿自动保存同时保存自定义符号（恢复时重新注册）、版本历史抽屉 `HistoryDrawer.tsx`（`historyStore.ts` IndexedDB `elecanvs-history`，手动/20 s 自动快照、对比当前、回退经 `onCommitDoc` 进入 Undo/Redo、删除/清空）；**Sprint 9**：新建对话框 7 个模板（4 入门 + 3 领域，`templates.ts` 展开 `DOMAIN_TEMPLATES`）、导入导出面板 KiCad `.kicad_sch` 导入与 `kicad-net` 网表预览/下载、符号库 94 个 |
| `cordis.patch.yml`                      | ✅ 已完成 | 一键挂载全部 **22 个 `dsh` 工具**（12 `elecanvs_*` + 10 `terminal_*`），不修改 `~/.dsh` 默认配置                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `examples/`                             | ✅ 已完成 | `10kv-secondary.elecanvs.json`、`robotics-harness.elecanvs.json`、`cabinet-wiring.elecanvs.json`、`ld-b10-field-wiring.json`（45 设备 / 137 导线）、`robotics-harness.yml`、`10kv-terminal-strip.csv`；柜内端子 TypeScript 示例位于 `packages/ir/src/cabinetSample.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `docs/`                                 | ✅ 已更新 | `USER_GUIDE.md`（中文使用说明书）、`USER_GUIDE.en.md`（English User Guide）、`SYMBOL_IMPORT.md`/`.en.md`（外部符号批量导入）、`KICAD_INTEROP.md`/`.en.md`（KiCad 导入/网表导出）、`PLAN.md`（Sprint 7 完成记录与统计：31/36，有效 31/35）、`MODEL_E2E.md`（只读 + 写路径真实模型 E2E 记录）、`PERFORMANCE.md`（Node 算法基准 + X6 整图 DOM 渲染基准）、`PROJECT_FORMAT.md`（`.elecanvs` 格式与版本历史）、`RELEASE.md`（发布流程）、`tutorials/` 中文 5 篇 + `tutorials/en/` 英文 5 篇 + 索引、`DEPENDENCIES.md`、`symbol-catalog.md`、`open-source-analysis.md`、`benchmark-x6.json`；本文件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `docs/screenshots/`                     | ✅ 已归档 | `elecanvs-10kv.png`、`elecanvs-10kv-diff.png`、`elecanvs-robotics.png`、`elecanvs-robotics-labels.png`、`elecanvs-terminal-tab.png`、`elecanvs-terminal-horizontal.png`、`elecanvs-terminal-vertical.png`、`elecanvs-terminal-blocked.png`、`elecanvs-terminal-linked.png`、`elecanvs-wire-drag.png`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `scripts/` / `packages/editor/scripts/` | ✅ 已归档 | 根：`smoke-test.mjs`、`verify-terminal.mjs`、`verify-wire-drag.mjs`、`verify-terminal-config.mjs`、`verify-round3.mjs`、`verify-sheets.mjs`、`verify-dsh-bridge.mjs`、`verify-model-e2e.mjs`（真实模型只读 E2E）、`verify-model-e2e-write.mjs`（真实模型写路径 E2E：`--mode write                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | preview`、`--dry-run`）、`verify-docs.mjs`（`docs:verify`）、`version.mjs`（`version:bump`）、`check-release.mjs`（`release:check`）、`standalone-server.mjs`；编辑器：`verify-phase2-ui.mjs`（53 项无头 Chrome 核验）、`benchmark.mjs`（Node 算法基准）、`benchmark-x6.mjs`（X6 整图 DOM 渲染基准，`--sizes`/`--runs`/`--json`） |

---

## 三、开发与联调中修复过的关键问题

1. `@antv/x6@3.1.8` 在严格 pnpm 隔离下缺少显式 `tslib` 依赖 → 已加入 `packages/editor/package.json`。
2. `pnpm` 11 默认拦截 `esbuild` build script → 已在 `pnpm-workspace.yaml` 配置 `onlyBuiltDependencies: [esbuild]`。
3. BOM 导出原按 `symbolId + name + spec` 分组导致同型号左右伺服驱动器未合并 → 改为 `symbolId + spec + manufacturer` 聚合（`DRV1 / DRV2` 数量 2）。
4. AntV X6 v3 `graph.fromJSON` 缺少 `shape: 'edge'` 会直接抛运行时异常 → 已在 `packages/editor/src/x6Adapter.ts` 补齐。
5. `packages/terminal-plugin` 原先从根入口重导 `dsh.ts` 导致 Vite 打包引入 `node:fs/promises` 与 `node:path` 报错 → 已拆分为 `.`（同构）与 `./dsh`（Node）双入口。
6. `dsh` `ToolRuntime` 要求 `output: { schema, render }`、数组 `items`、无损 JSON 返回及 Standard Schema v1 `Config` → 两个插件均已严格适配。
7. 视觉核验后已优化引脚标签位置、Diff/切换示例自动 `zoomToFit`、机器人 `M1/M2` `netId`，并微调了端子排 SVG 标题栏高度与列头间距。
8. 母线此前只画出来但未接入 IR 工具链 → 已统一 `resolveWireEndpoint`，追踪结果区分 `deviceIds`/`powerBusIds`/`endpointIds`，并补齐端子排对端显示与全局 ID 冲突校验。
9. X6 预览/撤销时旧 renderer 队列与 MiniMap 异步视图会残留 → graph 改为同步渲染，清理 scheduler queue，MiniMap 使用 `async:false`，容器重建前清空 DOM。

---

## 四、已验证结果

- `pnpm run build`：全部 7 个 workspace 包构建通过，0 TS 错误。
- `pnpm run test`：**328/328 通过**（27 files：`dsh-utils` 25、`symbols` 29、`ir` 176、`importers` 12、`terminal-plugin` 18、`dsh-plugin` 68）；`pnpm run format:check` 通过；`pnpm run lint` 0 error / 25 warning（均为 editor react-hooks 警告）；`pnpm run typecheck`、`pnpm run build`（7 包）通过。
- `pnpm run test:coverage`（V8，2026-12-24）：六包全部达标——语句覆盖率 `dsh-utils` 95.55%（阈值85）、`ir` 92.00%（85）、`symbols` 86.00%（70）、`importers` 81.37%（70）、`terminal-plugin` 88.28%（70）、`dsh-plugin` 76.50%（70）；报告输出到 `coverage/<pkg>/`（已 gitignore）。
- **Sprint 4 真实模型 E2E**：`node scripts/verify-model-e2e.mjs` → PASS，4.51 s，dsh 0.1.5-rc.2 headless / deepseek-official deepseek-flash，真实调用 `elecanvs_summary` 返回 `{deviceCount:3, wireCount:2, netCount:1}`（会话日志 seq=18 tool/call、seq=19 tool/result）；只读闭环，写路径尚未由真实模型驱动。详见 [MODEL_E2E.md](MODEL_E2E.md)。
- `env -u CI pnpm run test:e2e`：**35/35 通过**（在仅含本次提交改动的干净 worktree 中实测；本次新增 `project-history.spec.ts` 3 项：`.elecanvs` 项目包保存/重新打开含自定义符号、版本历史保存/对比/回退/撤销、草稿恢复含自定义符号；其余为既有 32 项）。注意：另一并行会话留下的未跟踪 `packages/editor/e2e/generic-port-layout.spec.ts` 当前 1 项失败（端口标签越出元件外框），不属于本次 Sprint 7 范围，未纳入提交。
- **Sprint 9（2026-12-24，KiCad 互通 + 3.4/3.5 收尾）**：`pnpm run test` **418/418**（`dsh-utils` 25、`symbols` 67、`ir` 207、`importers` 33、`terminal-plugin` 18、`dsh-plugin` 68）；`pnpm run build` 7 包通过；`pnpm run typecheck` 通过；`pnpm run lint` 0 error；Playwright **43/43**；`node packages/editor/scripts/verify-kicad.mjs` 无头 Chrome **23/23**（94 符号卡、新符号、安全继电器搜索、7 模板、10 kV 模板 17 设备/18 导线、vfd-cabinet 19/23、robot-cell 18/38、KiCad 网表预览/下载、`.kicad_sch` 导入 3 符号/2 导线/1 网络 → 设备 2/导线 1、英文界面）；真实 KiCad 10 demo：`pic_programmer` 59 设备/32 网络/58 导线、`ecc83-pp` 17/9/19、`complex_hierarchy` 10/6/17，全部 `validateDocument` valid；`docs/symbol-catalog.md` 重建为 94 符号 25 分类；`pnpm run docs:verify` 通过。
- **Sprint 8 / KiCad 符号库导入（2026-12-24）**：`pnpm --filter @elecanvs/symbols test` 58/58；真实 KiCad 官方 `Device.kicad_sym`（531 顶层 → 721 单元符号）0 拒绝 0 警告；无头 Chrome 在编辑器 UI 导入 `kicad-demo-pack.json`（7 个）与真实 Device 包（合计 724 个自定义符号，4 个重复 id 跳过）并验证搜索/双语详情/放置画布通过；详见 [SYMBOL_IMPORT.md](SYMBOL_IMPORT.md)。
- **Sprint 7 新增校验（2026-12-24）**：`node scripts/verify-docs.mjs` 通过（12 教程 / 13 文档 / 137 链接 / 69 命令 / 4 示例 / 11 工具名）；`node scripts/check-release.mjs` 10 通过 1 警告（工作树未提交）；`node scripts/verify-model-e2e-write.mjs --mode write` PASS 21.58 s、`--mode preview` PASS 7.27 s（见 MODEL_E2E.md）；`benchmark-x6.mjs` 9/9 运行成功（520/1014/2002 图元中位 3.47/10.63/37.42 s，见 PERFORMANCE.md）。
- `node packages/editor/scripts/verify-phase2-ui.mjs`：**53/53 通过**（英文界面、符号详情/收藏/自定义导入、多页复制/属性/拖拽重排/级联删除/Undo、对齐/分布/微调/网格/快捷键面板、ARIA 等）。
- **Phase 2 性能基准**：`node packages/editor/scripts/benchmark.mjs`（详见 `docs/PERFORMANCE.md`）：520 / 1014 / 2002 图元合成图纸，ERC 12.47 / 23.52 / 52.61 ms，ELK 207.58 / 192.60 / 312.37 ms，validate 预热后 1.95–3.85 ms，全部 valid。无头 Chrome 实测点击 ELK 自动布局创建 `elkWorker-*.js`（约 1.48 MB 独立分包），约 449 ms 完成并写回 IR、0 错误。
- **第 1~3 轮交互与渲染增强已完成**：
  - 第 1 轮：导线线段 / 折点 / 标签独立拖拽移动与 IR 持久化（`scripts/verify-wire-drag.mjs`）。
  - 第 2 轮：简单参数化端子排与动态孔位 SVG，并新增 `terminal_configure` 工具（`scripts/verify-terminal-config.mjs`）。
  - 第 3 轮：画布端子孔 ↔ 右侧端子排面板双向高亮、机器人 CAN 总线标签避让（`scripts/verify-round3.mjs`）。
- **端子排参数化短接组（2026-12-24）**：
  - IR：`TerminalShortingGroup { groupId, units, portIds, side: internal|external, kind: shorting_bar|jumper, label?, bridges }`；短接组以共享 `groupId` 的 `bridges` 持久化在设备上，`getTerminalShortingGroups` 从 bridges 重建分组（兼容旧的无 groupId 单桥），网络合并/ERC/端子排视图/渲染均自动感知。`setTerminalShortings / addTerminalShortings / removeTerminalShorting / clearTerminalShortings / parseTerminalShortingText` 支持 `3 4 5; 20 21 22` 与 `3-5, 20-22` 简写；错误码 `GROUP_TOO_SMALL / DUPLICATE_UNIT / UNKNOWN_UNIT / UNIT_CONFLICT / BAD_KIND / BAD_SIDE / BAD_UNITS`，同侧同一端子只能属于一个短接组；失败不写入文档。
  - dsh：新增第 10 个端子工具 `terminal_shorting(path, strip, action: set|add|remove|clear, groups?, text?, groupIds?, units?, side?, kind?, label?, write?)`；`terminal_create` / `terminal_configure` 新增 `shorting` 参数与配置原子生效；`terminal_inspect` 返回 `shortingGroupCount / shortingGroups`；`terminal_bridge` 保留单对桥并提示多端子用 `terminal_shorting`。提示词（中英文 Markdown + `prompts.ts`）、`orchestrator.ts`（`TERMINAL_TOOLS` 10 个、短接意图优先 `terminal_shorting` 预览→确认写入）与测试同步；共 22 个 dsh 工具。
  - 编辑器：端子排面板新增独立「短接设定」区（`.term-shorting-box`）：结构化多组行编辑器（`.term-shorting-row`，每行 = 一组**内部插片短接**：端子号输入 `.term-shorting-input` + 移除 `.term-shorting-row-remove`；`+ 新增一组` `.term-shorting-add`；无侧/类型下拉，恒为柜内侧 `shorting_bar`）；「应用短接设定」按所有行整体替换内部短接组（`setTerminalShortings`，可并存多组；dsh 写入的柜外侧/跳线桥原样保留）；已生效组以芯片显示（`1-2-3`、`内部插片短接`），点 `×` 立即取消单个组；「取消全部短接」清空；错误信息本地化、成功提示；中英文词条齐全；Undo/Redo 与 Diff 走 `onCommitDoc`。E2E `terminal shorting groups can be parameterized, rejected, and cancelled` 覆盖：新增行、单行多组拒绝、越界拒绝、单组取消、两个内部插片短接组（1-2 与 4-5-6）并存、同侧冲突、英文界面、全部清空。
  - 画布短接显示（2026-12-24）：`render.ts` 的 `renderCanvasShortingOverlay(groups, unitCenters, orientation)` 在画布端子排节点上按短接组画**加粗黑色**连线（`SHORTING_LINK_COLOR = '#0f172a'`）沿中线串起号牌（`1 2 3` → 一条线从号牌 1 中心经 2 到 3，号牌重绘在线之上，数字清晰），互不重叠的多组都居中（如 1-2 与 3-4 各自 x=64），只有号牌范围重叠的组才按车道向右/向下偏移 4.5px；面板 `renderTerminalStripSvg` 同步改为中线（x=380，仅重叠组 +5px/车道）粗黑线 + 白描边重绘号牌数字；不再画到内部/外部螺孔。单测覆盖竖向/横向画布与面板短接渲染；无头 Chrome 在 LD-B10 现场接线样例 JP3 上验证 `1 2 3`、`5 6 7` 两组：画布节点 `<image>` 解码后的 SVG 含两组 `term-short-group`，粗黑线穿过 1–3 与 5–7 号牌；右侧面板 `.terminal-svg-box` 同步显示。
  - 文档：新增 [中文用户指南](USER_GUIDE.md) / [English User Guide](USER_GUIDE.en.md)（安装、界面、端子排与短接组、dsh 工具、FAQ）。
- **真实 `deepseek-harness` 联调**：
  - `pnpm dsh --profile headless --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml --dump-config` 正常合成。
  - 当前工具面已扩展至 **22 个工具**（12 `elecanvs_*` + 10 `terminal_*`，含 `terminal_configure` 与 `terminal_shorting`）；历史 Cordis `Loader` 挂载核验为 20/21 工具基线，`terminal_shorting` 的 dsh 实机挂载需在真实 dsh 会话中复验。
- **无头 Chrome CDP 核验**：10kV、10kV Diff 预览（ERC 1→0）、机器人示例、ELK 自动布局、端子排 Tab（添加短接片 1↔2）均 `0 console error / 0 page error`。
- **柜内端子示例核验**：59 个符号卡、默认柜内示例、功能模块引脚增删改、分组框/跨图引用/母线添加与属性面板、10kV/机器人示例切换均通过，`0 page error`；截图见 `test-results/editor-cabinet.png`。
- **母线修复浏览器回归**：10kV/机器人/柜内示例切换、AI Patch Diff 预览、确认应用、撤销均通过；主图与 MiniMap 单元格同步，无残留 `QTEST`，`0 console error / 0 page error`。
- **多页图纸浏览器回归**：S1/S2 切换、跨图引用属性跳转与画布双击跳转、S2 添加图元/重命名、非空图纸删除保护、空 S3 添加与删除均通过；MiniMap 与图纸页栏无重叠，`0 console error / 0 page error`（`scripts/verify-sheets.mjs`）。

---

## 五、下一步（Sprint 7 完成后）

Phase 0/1/2/5/6 已交付，Sprint 7（6.1/6.2/6.4/6.5）已完成，6.3 云同步按用户决定取消。后续候选见 `docs/PLAN.md`「后续候选」：

1. **大图渲染性能（P0 建议）**：X6 整图 DOM 渲染 2000 图元约 37.4 s（500 档 3.47 s），建议视口虚拟化/按页增量渲染；这是当前最大体验瓶颈。
2. **Phase 3 剩余**：3.4 领域模板包、3.5 符号扩充（3.3 外部符号批量导入已完成：QET `.elmt` / SVG / symblr v1 / KiCad `.kicad_sym`，见 [SYMBOL_IMPORT.md](SYMBOL_IMPORT.md)；4.2 KiCad 原理图导入仍暂缓）。
3. **AI 评测扩展**：真实模型写路径已跑通单条 `rename_wire_label`（write 21.58 s PASS / preview 7.27 s PASS），可扩展多步、多页、端子排自然语言指令评测。
4. **发布与依赖**：npm 公开发布待维护者确认；GitHub Release 由 `v*` tag 触发（版本已升至 0.3.0）；Dependabot PR（`dev-tooling` 组升级后 E2E 失败）待排查。
5. **已知边界**：`lint` 25 条 react-hooks 警告；并行会话未跟踪的 `generic-port-layout.spec.ts`（失败）与 `wire-routing.spec.ts`（通过）不在 Sprint 7 提交范围；工作区中 6.1/6.2/6.4/6.5 改动待提交推送。

---

## 六、Sprint 10：元件库与元件体验整改（2026-12-25）

- **符号分类体系**：新增 `packages/symbols/src/taxonomy.ts`（13 个规范分类 + 6 大组 + 旧分类别名归并）；`builtinSymbols.ts` / `expansionSymbols.ts` 分类已统一到规范分类；`symbolDocs.ts` 的 `SYMBOL_CATEGORY_LABELS` 由 taxonomy 生成；`search.ts` 分类列表按 taxonomy 排序；编辑器符号库按 6 个可折叠大组渲染。
- **扩展符号包**：新增 `packages/symbols/src/extensionPacks.ts`（`EXTENSION_SYMBOL_PACKS` / `EXTENSION_SYMBOL_IDS`）与 `extensionPacks.test.ts`：`general-electrical` 28 个（RCD/OVP、熔断器式隔离开关、刀开关、负荷开关、带灯/复位按钮、旋钮、报警器、整流桥、稳压管、PNP/PMOS/IGBT/SCR/光耦/双向晶闸管、单相/直流/步进/永磁同步电机、发电机、蓄电池、UPS、插座、插头等）与 `industrial-control` 22 个（PLC CPU/DI/DO/AI/AO/通信、HMI、工业交换机、安全光幕、安全门锁、三色灯、流量计、液位/压力变送器、称重传感器、伺服电机、制动单元、EMI 滤波器、视觉相机、IO-Link 主站、电机保护器、相序继电器）。编辑器符号库顶部「扩展符号包」一键安装缺失符号，安装后作为自定义符号持久化到 IndexedDB 并随 `.elecanvs` 项目包保存/恢复。
- **直接文件导入**：符号库导入按钮除 JSON 外直接接受 `.kicad_sym`、`.elmt`、`.svg`（浏览器内通过 `@elecanvs/symbols/bulk-import` 转换）。
- **锁定防误删**：`useCanvasCommands.ts` 的 `handleDeleteSelected` 拦截锁定设备；`useElecanvsGraph.ts` 的 `Delete`/`Backspace` 键处理跳过锁定设备及其导线并提示；`PropsPanel.tsx` 设备删除按钮禁用并显示「已锁定」；`CanvasContextMenu.tsx` / `App.tsx` 右键菜单对锁定设备显示「删除（已锁定）」并禁用。
- **紧凑指示灯与去外框**：`indicator_lamp` / `indicator_lamp_hl` 由 84×68 缩为 40×48 并删除外围装饰框，同步更新 `ir/src/samples.ts`、`ir/src/domainTemplates.ts`、`editor/src/templates.ts` 与 3 个示例 JSON 中的坐标；31 个简单基础符号（触点、线圈、熔断器、电阻、电容、按钮、开关、电机等）移除整幅圆角装饰外框（保留模块机身与全部端口）。符号目录已重新生成，含 2 个扩展包明细。
- **验证（2026-12-25）**：`symbols` 8 文件 94 测试通过；`ir` 15 文件 235 测试通过；`editor` 16 文件 91 测试通过；`editor` `tsc --noEmit` 与 `vite build` 通过；Playwright 全量 **62/62** 通过（`device-lock.spec.ts` 2 项 + `symbol-library-upgrade.spec.ts` 3 项 + 既有 57 项；`undo-state.spec.ts` 由点第一张卡改为按 id 选 `fuse_fu`，因为新分类顺序下第一张卡是电源母线 `power_bus`，无位号字段）；`verify-kicad.mjs` 无头 Chrome **23/23** 通过；`verify-docs.mjs` 通过。`verify-phase2-ui.mjs` 为旧脚本，因既有 UI 变化（x6-node 计数含标签/锁节点、英文属性面板样本数据中文、1024px 顶栏、图纸属性输入框已迁出）未通过，与本轮改动无关。环境注意：并行会话更新依赖后根 `pnpm` 可能报 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`，可直接使用 `packages/<pkg>/node_modules/.bin/{tsc,vitest,vite,playwright}` 或 `pnpm --config.verify-deps-before-run=false`。

---

## 七、导线完美直线修复（2026-12-25）

- **根因**：端口在元件内部按「尺寸 × 比例」取整定位（如 92 px 高的 M1 端口偏移 23 px），而拖动按 10 px 网格取整，端口坐标往往落在网格外，导线末端必然出现 2–8 px 折弯；样本数据自身也有未对齐（`m1` y=300 应为 305，10 kV 的 `dev_yc`/`dev_hg`/`dev_lp1`/`dev_k1`/`dev_yt` 有 2–4 px 偏差）。
- **新增 `packages/editor/src/snapping.ts`**：`toAbsolutePort` / `collectPortAnchors` / `snapPortsToAlignment`（阈值 8 px、最小间距 12 px，横线对齐 y、竖线对齐 x，两轴独立取最小调整）/ `projectPointOnSegment` / `snapVertexToRoute`（双击折点投影到现有走线，沿轴按网格取整且垂直坐标保持在线上）。`snapping.test.ts` 16 项单测。
- **`useElecanvsGraph.ts`**：`node:moved` 在网格取整后做端口磁吸，且**只使用当前元件实际连线的对端端口**（无连线的元件才退化为对附近任意端口磁吸，避免被无关端口拉走破坏已直的导线）；单选拖动才触发，多选保持网格移动；命中时状态栏提示「已吸附对齐端口，连线保持平直」（中英文）。`edge:dblclick` 用 `snapVertexToRoute`；manhattan 走线没有 `routePoints` 时从渲染路径采样（`sampleRenderedRoute`）。
- **导线可点击修复**：`styles/inspector.css` 中 `.x6-edge path[stroke='transparent']` 由 `pointer-events: none` 改为 `stroke`，恢复 X6 10 px 透明命中带（此前导线本体无法选中/双击，只有标签可点）。
- **样本数据**：`packages/ir/src/cabinetSample.ts` m1 y=305；`packages/ir/src/samples.ts` dev_yc x=168、dev_hg x=196、dev_lp1 x=360、dev_k1 x=360、dev_yt x=358。10 kV 的 w12/w13（TA1↔X1）端口间距 30 vs 36 无法同时平移对齐，保留 3 px 折弯，拖动 X1 可对齐其中一根。
- **验证**：`editor` 单测 18 文件 **120/120**；Playwright 全量 **68/68**（新增 `e2e/port-snapping.spec.ts` 3 项：水平磁吸、竖直磁吸、双击加折点不弯）；`ir` **235/235**；`editor` `vite build` 通过。`editor` `tsc --noEmit` 中仅剩并行会话正在改的 `useDshBridge.ts` / `useProjectIO.ts` / `localProject.ts` 类型错误（bridge-protocol 新增 `local-project` 导出后需先构建），本轮文件无类型错误。

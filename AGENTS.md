# AGENTS.md — elecanvs

面向 **DeepSeek Harness (`dsh`)** 的开源 AI 电气接线图与端子排插件 monorepo（MIT）。

## 核心原则

- **纯开源**：仅使用 OSI 认证、无水印/无 License 锁的依赖（`AntV X6` MIT、`elkjs` EPL-2.0、`yaml` ISC、`React` MIT）。禁止引入 `tldraw`、闭源商业 SDK 或直接复制 GPL 代码。
- **IR 为单一事实源**：画布与 AI 工具统一读写 `@elecanvs/ir` 的 `ElecanvsDocument` JSON；不要让 AI 直接操作像素坐标或原始 SVG。
- **浏览器/Node 严格分离**：会被 `@elecanvs/editor`（Vite）引用的包不得从根入口导出 `node:fs` / `node:path`（例如 `@elecanvs/terminal-plugin` 拆分为 `.` 同构核心与 `./dsh` Node 插件入口）。
- **兼容真实 `dsh` 契约**：所有 `dsh` 工具必须提供 `parameters`（数组带 `items`）、`output: { schema, render }`、无损 JSON 返回值，以及 Standard Schema v1 `Config`（强校验 `rootDir` 并防路径越界）。

## 包结构

- `packages/ir`：电气图 IR 类型、校验、回路追踪、ERC、Patch/Diff、BOM/接线表/端子排/WireViz YAML 导出、10kV & 机器人示例；**Sprint 9** 新增领域模板包（`domainTemplates.ts`：`10kv-feeder` 10 kV 馈线保护、`vfd-cabinet` 变频伺服柜、`robot-cell` 机器人工作站）与 **KiCad version E 网表导出**（`kicadNetlist.ts` `exportKicadNetlist`，复用 `buildNetlist`，固定 `options.date` 输出可复现；多页按 `doc.sheets` 层级输出 `(sheet …)` 与元件 `Sheetname` / `Sheetfile` / `sheetpath`，`Sheetfile` 优先取父块 `meta.kicadSheetFile`，单页保持旧输出）；**Sprint 7** 新增 `.elecanvs` 项目包（`project.ts`、`sha256.ts`：manifest + document + resources、SHA-256 完整性校验、自定义符号资源）与版本快照/差异/回退（`history.ts`、`patchBuilder.ts`）；**M4** 新增线束 IR（`harnessValidation.ts`、`HARNESS.md`）：多芯 / 屏蔽 / 双绞 / 接插件 / 分支元数据，联动 BOM / 线表 / WireViz 导出。 **M6** 交付包（`deliveryPackage.ts`、`schematicSvg.ts`、`pnpm run delivery:export`，SVG/PDF/BOM/接线表/端子卡/网表/manifest）；**M10** 标准代号（`designation.ts`：IEC 81346 / GB/T 5094 解析校验、IEC 61082 轻量检查、跨页互引）；**M13** 分支/基线/三路合并（`branching.ts`）；**E2** 交付互操作（`bomXlsx.ts` + `zipStore.ts` 零依赖 BOM XLSX 双向、`terminalCardTemplate.ts` 可配置接线卡、逐页 SVG）；**E8** 协作锁与冲突检测（`collab.ts`）。
- `packages/bridge-protocol`：零依赖、浏览器/Node 同构的 postMessage 桥接协议（消息类型、origin/session/revision 校验、编辑器与 host 双向验证器），由 `dsh-plugin` 与 `editor` 共用。
- `packages/symbols`：**107 个内置** IEC 60617 / GB/T 4728 及机器人 SVG 符号库（64 基础含独立的三线制 PT100 传感器与 PT100 温度变送器、通用可配置元件与无图形、仅单端口的「单端点」`single_endpoint`（`SymbolDefinition.hideLabelsByDefault` 让位号/名称/引脚编号默认隐藏，外形 20×20，卡片与详情用圆点预览）+ 竖直 L/N 母线 `bus_ln_vertical`（104×300，L1/N 两根通高轨道 + 4 组右侧抽头 `L1..L4`/`N1..N4` + 上下贯通端口 `L_IN`/`L_OUT`、`N_IN`/`N_OUT`，同轨端口以 `bridge` 边链式连通、不参与 BOM）+ 8 个端子接线单色符号 + 26 个扩展 + 9 个单端点电源符号 `powerFlags.ts`：L / N / L1 / L2 / L3 / PE / 24V / 0V / 电源（`power_flag_generic` 默认无图形文字、卡片名「电源」），单端口且「电源文字」可自定义，保存在 `Device.meta.powerText`，最长 16 字符），另有 **2 个默认安装扩展包 61 个**（`extensionPacks.ts`：`general-electrical` 通用电气补充 39（含 1P–4P 空气开关 `mcb_1p..mcb_4p`、`mccb_3p`、`thermostat`、`time_switch`、`foot_switch`、`reversing_switch`、`wattmeter`、`frequency_meter`）、`industrial-control` 工业控制与仪表 22，合计 168 个；默认安装并持久化）；`taxonomy.ts` 将符号归为 **13 个规范分类 / 7 大组（含已删除）**（旧 10kV、机器人细分、过程仪表等分类名自动归并）；每个符号带中英文名称、双语说明（`descriptionZh`/`descriptionEn`）、用途、关键词与别名（`symbolDocs.ts`），提供加权中英文搜索 `searchSymbols` 与自定义符号校验 `customSymbols`；**外部符号批量导入**（`./bulk-import`：`importSymbolFile(s)`、`importQetElement`、`importSvgSymbol`、`importSymblrPack`、`importKicadSymbolLib`、`buildSymbolPack` → `elecanvs-symbol-pack` v1 + 逐符号 provenance；CLI `pnpm run symbols:import`，示例包 `examples/symbol-packs/`，见 `docs/SYMBOL_IMPORT.md`）；**E5** 市场（`./marketplace`：索引/包校验、SHA-256、纯函数安装，`docs/MARKETPLACE.md`）。
- `packages/importers`：WireViz YAML 导入、QElectroTech `.qet` XML 导入、**KiCad 6–10 `.kicad_sch` 原理图导入**（`importKicadSchematic`：内嵌 `lib_symbols`、多单元、同文件 `extends`、隐藏电源引脚参与连通、并查集合并导线/标签/电源网络、内置符号映射与通用矩形回退；**层次化导入** `sheetFiles`：sheet 块设备 + 同名 hierarchical_label 接口设备 + 跨层连通，循环/重复引用保护，不同页同名标签不合并；`bus` 仅记录几何不参与连通、`bus_entry` 按两点线段参与连通（`stats.buses` / `stats.busEntries`）；向量总线标签 `D[0..7]` 展开成员网络 `D0…D7`（`stats.busMembers`，上限 256，组总线不展开），`bus_entry` 按导线成员标签归属（`stats.busEntryLinks`）；编辑器导入导出面板可一次多选根图与子图 `.kicad_sch`，`kicadImportFiles.ts` 的 `planKicadImport` 自动识别根图；**E1** 新增 `kicadExport.ts` 的 `exportKicadSchematic(doc, options?)`：多页 sheet / hierarchical_label、确定性 UUID、bus / bus_entry / text / no_connect 几何往返、PowerBus）、AutoCAD DXF R12 ASCII 导出；**E3** EPLAN 开放子集 XML/CSV、AutoCAD Electrical CSV、厂商 CSV 导入（`eplanExchange.ts` / `autocadElectrical.ts` / `vendorCsv.ts`，见 `docs/EPLAN_EXCHANGE.md`）。
- `packages/terminal-plugin`：独立端子排插件（`.` 同构引擎 + 参数化孔位/DIN 导轨 SVG/HTML/CSV/MD 渲染；`./dsh` 提供 **10 个** `terminal_*` 工具，含第 2 轮 `terminal_configure` 与参数化短接组 `terminal_shorting`：`shortingGroups` 持久化在设备 `bridges`（共享 `groupId`），支持如 `3-4-5`、`20-21-22` 的成组设定/追加/取消/清空，自动参与网络合并、ERC 与 SVG/CSV 渲染）。
- `packages/dsh-plugin`：主 `dsh` 插件（14 个 `elecanvs_*` 工具 + `src/client.ts` 右侧栏 Tab 桥接）；AI 提示词与编排（`src/prompts.ts`、`src/orchestrator.ts`、`prompts/elecanvs-assistant.md`、`eval/instructions.json`）；所有工具错误经 `normalizeToolError` 统一为 `[CODE] message | path | expected | actual | suggestion` 单行，`apply_patch` 原子失败返回 `issues[]`；工作流守卫（`workflowGuard.ts`）与 MCP 写路径复用 `@elecanvs/dsh-utils` 的 `evidenceGuard.ts`（证据提取与引用校验，见 `docs/GUARDRAILS.md`）。
- `packages/editor`：React 19 + AntV X6 v3 + `elkjs` 交互式画布编辑器（7 个右侧面板：属性 / 追踪 / ERC / 端子排 / 继电器组 / AI 补丁 / 导入导出，带数量的标签显示为右上角小角标；支持导线线段/折点/标签独立移动与持久化、参数化端子排动态孔位 SVG、画布端子孔 ↔ 右侧端子排面板双向高亮（点击画布端子排才显示其参数/短接/校核，直接打开标签显示占位提示）、**多路继电器组**（`relayStrip.ts` + `RelayStripPanel.tsx`：`relay_strip` 设备，1–12 路、稳定 `U{n}_NO/COM/NC` 端口、每路独立线圈驱动端 `U{n}_IN`（标签 `IN{n}`、引脚号 `{单元位号}-IN`、`electricalType: coil`）加左侧共享 `GND`（N 路 = N 个 IN + 1 个 GND）、横向/竖向排列（横向控制列自上而下 `GND, IN1..INn`，路数多时自动加高且单元卡片拉伸；竖向 IN 与各路线圈中心同高并画引线）、左侧 14px 控制端口留白（横向宽 n×pitch+14、竖向宽 crossSpan+14）、每路 SPDT / SPST-NO / SPST-NC 触点形式、节距 60–240 px（默认 72、旧版 96 自动推断；改节距同步重算外形与端口偏移并保持导线）、点击停用端口（画布绘制为 X、不可接线、已接线保护）、自动落点避让、已接线通道/线圈驱动端删除保护、旧数据自动补齐 IN/GND、画布点击自动切到「继电器组」标签）、机器人 CAN 标签避让、母线端点编辑与 Diff/撤销同步、多页图纸切换/复制/拖拽排序/页属性/级联删除确认+Undo/跨图引用跳转、**中英文双语界面**（`i18n.tsx`，右上角 EN/中文 切换并持久化，`localize()` 用于非组件代码）、**符号搜索/分类·标准·领域过滤/收藏/最近使用/自定义 JSON 与 KiCad·QET·SVG 文件导入/扩展符号包默认安装与删除恢复/双语元件说明卡**、**说明点标注**（`note_point`，`notePoint.ts`：空心点 / 实心点 / 无圆点 + 多行自动折行说明文字，字号 8–48 与颜色可调，`meta.dotStyle/fontSize/color`，双击聚焦属性面板，不参与旋转/缩放/电气连通）、**锁定元件保护**（属性面板按钮禁用、右键菜单置灰、Delete/Backspace 跳过并提示；画布不绘制小锁图标、不参与走线避让，锁定通过属性面板「元件锁定」切换；锁定后通用元件端口几何控件与 Alt+拖动、继电器组路数/方向/节距/触点/停用端口设置均禁用，端口名称/电气类型与位号/名称/BOM 元数据仍可编辑）、**元件组合**（`deviceCombo.ts`：多选 2 个及以上元件/导线后工具栏「创建组合」生成自适应紫色组合框并写入 `GroupBox.memberIds`；点击任一成员选中整组，拖动/微调/对齐/复制粘贴/Ctrl+D/删除按整体处理，组合框自动跟随；「取消组合」仅移除框保留成员；组合含锁定成员时整组禁止移动与删除并回弹提示；支持撤销重做与 IR/项目包/草稿持久化；工具栏/属性按钮聚焦时 Delete/Backspace 仍由 window 级快捷键删除选中项）、**内嵌内部图**（`subsheetView.ts` + `SubsheetViewPanel.tsx`：`subsheet_view` 只读引用设备把带 `childSheetId` 的设备下钻子图直接嵌在同一页打印；实时渲染子图内部元件/导线/母线/嵌套内嵌图，端口文字与接口节点清晰显示；双击或「进入子图」跳转编辑、返回自动刷新；可切换目标子图、定位源模块、补齐接口节点、**转为子图元件**（`convertSubsheetViewToComponent` 在原位生成 `generic_component`+`childSheetId`，继承端口或从接口节点推导，`meta.subsheetSourceDeviceId` 共享子图接口绑定，可接线/编辑/复制/BOM 且仍可下钻）、删除内嵌图；支持拖动/缩放/复制/撤销、锁定与标签显隐；不参与连通/ERC/BOM/网表），**元件参数（选型 / BOM）**（属性面板 12 项：制造商、关联位号组、额定电压/电流/功率、线圈电压、触点容量、极数、防护等级、工作温度、安装方式、备注；写入 `Device.manufacturer`、`Device.crossRefGroup` 与 `Device.meta`）、**导线端口磁吸对齐**（拖动已接线元件时按已连线的对端端口对齐，横线保持 y、竖线保持 x；双击导线新增折点保持直线）、紧凑无外框的指示灯与 31 个去装饰外框的基础符号、对齐/分布/方向键微调/网格/`?` 快捷键面板、`Ctrl+S` 下载 IR JSON、`Ctrl+F` 聚焦搜索、**ELK 布局 Web Worker**（`elkWorker.ts`，失败回退主线程）；端子排面板「短接设定」用结构化行编辑器添加多组**内部插片短接**（每行一组，柜内侧 `shorting_bar` 把该组端子的内部孔位连成同一网络，如 `1 2` 使内部 `1L` 与 `2L` 短接；支持 `3 4 5`/`3-5` 写法，可新增/移除行、应用/单组取消/全部取消，中英文界面均支持；**画布端子排与面板同步用加粗黑色连线沿中线串起被短接端子的号牌**（`1 2 3` → 一条粗黑线从号牌 1 经 2 到 3，线在号牌之下、数字清晰；`render.ts` `renderCanvasShortingOverlay`，互不重叠的多组都居中，仅号牌范围重叠的组才错开车道）；`dsh` 工具的柜外侧/跳线桥在面板编辑时原样保留）；**Sprint 7 项目化**：顶栏「保存项目」导出 `.elecanvs`、导入导出面板「打开项目」`project-file-input`（保留并恢复项目内自定义符号）、IndexedDB 草稿自动保存同时保存自定义符号、顶栏版本历史抽屉 `HistoryDrawer.tsx`（`historyStore.ts`：手动/20 s 自动快照、对比当前、回退进入 Undo/Redo、删除/清空，最多 30 条）；支持**设备旋转**（`Device.rotation`，属性面板 0–359°/±90° 按钮 + 画布 15° 旋转手柄）、**位号/名称标签独立拖动**（`Device.meta.tagLabelDx/Dy`、`nameLabelDx/Dy`，不参与框选与对齐）、**位号/名称标签独立显隐**（属性面板「显示位号 / 显示名称」开关，隐藏后不渲染且不作走线障碍，锁定后仍可切换，标记存 `Device.meta.tagLabelHidden` / `nameLabelHidden`）、**名称多行显示**（属性面板「名称」为自动增高多行文本框，Ctrl/Cmd+Enter 在光标处换行、普通 Enter 不换行，换行存入 `Device.name`；画布名称标签按最长行定宽、每行 14px 自动增高并向外侧扩展，显式 `label.refX/refY` 与 `body.refWidth/refHeight` 保证就地更新后仍居中）、**通用元件端口体验**（按上/右/下/左边标签筛选与计数、添加端口时自动排队均分、端口名称字号 6–20 px 存 `meta.genericPortLabelFontSize` 并随保存符号持久化、电气类型图标选择器）、**全局走线设置**（顶栏滑杆弹层：安全距离默认 2 px、导线间距默认 16 px、默认线宽 0.5–12 px，存 `metadata.wireClearance/wireSpacing/wireStrokeWidth`；`Wire.strokeWidth` 单线覆盖）、**引脚名称独立显隐**（属性面板「引脚名称」→「显示引脚名称」开关，隐藏端口外侧/内侧引脚名/编号但保留端口锚点、导线与未用端口 X，标签自动贴近，锁定后仍可切换，标记存 `Device.meta.portLabelsHidden`）、**元件文字大小**（属性面板「文字大小」区分别设置位号 11.5 / 名称 10.5 / 引脚 8.5 / 符号内文字默认原字号，6–48 px、预设 10/12/14/18/24，存 `Device.meta.tagFontSize/nameFontSize/portLabelFontSize/symbolFontSize`，标签几何与端口背景随字号调整，`@elecanvs/ir` 提供 `getDeviceFontSize`/`setDeviceFontSize`，SVG 导出同步）、**缩放百分比整数输入**（`device-scale-input` 25–400，`setDeviceScale`）、**文字注释/说明点不参与走线避让**（X6 manhattan 路由与拖线预览直接穿过其文本框，移动/缩放标注不触发导线重排；文字注释外框按内容自动贴合：宽 = 最长折行 + 16 px、文本区上限 320 px 自动折行，高 = 行数 × ceil(字号 × 1.35) + 8 px，最小 40×20，`textAnnotation.ts` 统一布局，画布/内嵌图/导出/载入归一化共用）、**元件等比例缩放/尺寸复原**（`Device.meta.originalWidth/originalHeight`，属性面板放大/缩小/复原 + 画布等比例缩放手柄，25%–400%）与**通用可配置元件**（`generic_component`：自定义名称/长宽、四边端口增删/命名/定位、Alt+拖动端口、连线与持久化、保存到左侧元件库）；性能基准见 `docs/PERFORMANCE.md`；**11 个新建模板**（空白 / 控制柜 / PLC-IO / 设备块 + 10 kV 馈线保护 / 变频伺服柜 / 机器人工作站 / 微机保护 / 变频器 / 伺服驱动 / 接插件线束，`templates.ts` 展开 `DOMAIN_TEMPLATES`）；导入导出面板新增 **KiCad 原理图导入**（`.kicad_sch`）与 **KiCad 网表 (.net) 导出**）。说明书见 `docs/USER_GUIDE.md`（中文）与 `docs/USER_GUIDE.en.md`（English）；KiCad 互通见 `docs/KICAD_INTEROP.md` / `.en.md`。
- `packages/plugin-sdk`：零依赖插件 SDK（`@elecanvs/plugin-sdk`）：manifest 校验、SemVer 兼容检查、`definePlugin` / `loadPlugin` 与 symbolPack / templatePack / exporter 扩展点；外部示例见 `examples/plugins/` 与 `docs/PLUGIN_SDK.md`。
- `packages/create-elecanvs`：一条命令脚手架（`npx create-elecanvs <dir>`），解包预构建编辑器 + 启动脚本，复用系统 Node ≥22.13；另见 `Dockerfile`、`docs/DISTRIBUTION.md`、`scripts/publish-check.mjs`。
- `packages/mcp-server`：本地自建 MCP 服务器（`@elecanvs/mcp-server`，bin `elecanvs-mcp`）：22 个工具（8 只读 + 4 通用变更交付 + 10 端子，含创建 / 配置 / 追加 / 桥接 / 自动重编号 / 导出），15 个 resources（模板 / 示例 / ERC / 工具速查）与 3 个参数化 prompts（stdio 与 Streamable HTTP 同测），stdio / Streamable HTTP（默认 `127.0.0.1:7331`，`/mcp`、`/healthz`，可选 Bearer token）/ JSON CLI 三入口；`--root` 沙箱 + symlink 逃逸检查、`--read-only`、Patch/短接/端子变更默认预览（`write:true` 落盘）、ERC 门禁、`expectedHash`/`expectedRevision` 乐观并发、原子写；端子引擎复用 `@elecanvs/terminal-plugin`；环境变量 `ELECANVS_MCP_ROOT/HOST/PORT/TOKEN/READ_ONLY`；测试 `packages/mcp-server/test`（70 条）+ `test:stdio`/`test:http` 传输校验；写操作四级风险 + 本地审批文件 / hook + JSONL 审计（`docs/MCP_APPROVAL.md`）；`write:true` 写工具 evidence 门禁（`docs/GUARDRAILS.md`，HTTP 跨请求共享 evidence）；HTTP 请求体上限 1 MiB（413）与 120 次/60 秒限流（429）；V8 覆盖率门禁 lines/statements ≥75%；**E7** 常驻服务模板 + 安装器、`elecanvs-mcp audit` 审计查询、`rotate-token` 原子轮换与宽限期（`docs/SERVICE.md`）。详见 `docs/MCP.md`。
- `skills/`：4 个 Agent Skills（`elecanvs`、`elecanvs-erc`、`elecanvs-terminals`、`elecanvs-interchange`）+ `skills/README.md` + `elecanvs/references/{tools,ir-and-patches,workflows}.md`；只读/写工具边界与 MCP v1 端子能力限制如实标注。
- `examples/`：可直接用于联调与测试的 10kV / 机器人示例文件；`examples/circuit-corpus/` 为 17 份公开线路图布局测试语料（见 `docs/LAYOUT_CORPUS.md`）。
- `cordis.patch.yml`：挂载全部 24 个 `dsh` 工具（14 `elecanvs_*` + 10 `terminal_*`）的 overlay patch。

## 常用命令

```bash
pnpm install        # 安装依赖
pnpm run build      # 构建全部 11 个 workspace 包（含 Vite 前端）
pnpm run test       # 运行 11 个包单元测试（含 mcp-server、create-elecanvs、plugin-sdk）
pnpm run test:coverage  # V8 覆盖率门禁（IR/dsh-utils ≥85%，编辑器 ≥75%，mcp-server ≥75%，其余 ≥70%）
pnpm run arch:test  # 架构门禁自测（9 项，含 God component 行数预算）
pnpm run arch:check # 包边界、循环依赖、浏览器入口 Node 泄漏检查
pnpm run perf:gate  # 核心基准与 X6 首屏预算门禁
pnpm run layout:gate # 17 份线路图语料的交叉/重叠/标签布局门禁
pnpm run eval:layout # 导线布局候选的离线确定性评测（见 docs/WIRE_OPTIMIZATION.md）
node scripts/check-update.mjs --manifest <file>  # 只读检查更新清单（见 docs/DESKTOP_UPDATE.md）
node scripts/sign-desktop.mjs --platform mac  # 签名/公证命令构造，默认 dry-run
node scripts/verify-model-e2e.mjs  # 真实 dsh headless 模型只读 E2E（--dry-run 仅预演，见 docs/MODEL_E2E.md）
node scripts/verify-model-e2e-write.mjs --mode write   # 真实模型写路径 E2E（apply_patch 预览→写入→复核）
node scripts/eval-golden-tasks.mjs  # 黄金任务集离线评测（36 条门禁 + 2 条模型非阻塞）
pnpm run docs:verify   # 教程/文档链接、命令、示例与工具名校验
pnpm run dsh:patch     # 按当前仓库路径生成 cordis.patch.generated.yml（换机器/换目录后先 build 再运行）
pnpm run dsh:patch:test # 可移植 patch 生成器测试（CI 执行）
pnpm run desktop:package # 打桌面分发包 zip（macOS arm64 + Windows x64，复用系统 Node ≥22.13）+ macOS 主机额外产 dmg 到 release-artifacts/
pnpm run desktop:test  # 桌面打包脚本测试（CRC32 / zip / bundle 布局 / CLI 端到端）
pnpm run service:test  # 常驻服务安装器测试（systemd / launchd 模板渲染与 dry-run）
pnpm run release:check   # 版本一致性、CHANGELOG、依赖范围、必备文档、dist 产物预检
env -u CI pnpm run test:e2e   # Playwright E2E（162 项，含项目包/版本历史/草稿含自定义符号/KiCad 导入与网表/11 模板/107 内置符号与单端点元件/内嵌内部图/继电器组触点形式、停用端口与节距/说明点标注/元件参数/标签与引脚名称显隐/元件文字大小与缩放整数输入/旧构建刷新提示/动态视口 LOD/交互性能预算；本地 shell 设置了 CI=1 需取消以使用系统 Chrome）
pnpm run test:e2e:gate  # 发布前高风险 E2E 门禁（35 项，Release 工作流自动执行）
node packages/editor/scripts/benchmark.mjs  # Node 侧算法基准（500/1000/2000 图元）
node packages/editor/scripts/benchmark-x6.mjs  # X6 整图 DOM 渲染基准（无头 Chrome）
node packages/editor/scripts/benchmark-edit.mjs  # 增量编辑墙钟基准（真实 UI：微调/属性编辑/undo/redo/preview/切页）
node packages/editor/scripts/verify-phase2-ui.mjs  # 无头 Chrome 53 项交互核验（需 preview 在 4173 运行）
node packages/editor/scripts/verify-kicad.mjs     # 无头 Chrome 23 项 KiCad 互通 / 11 模板 / 符号库核验（需 preview 在 4173 运行）
pnpm run dev        # 启动编辑器 (http://127.0.0.1:5178)
```

挂载到 `deepseek-harness`：

```bash
cd /Users/han24-m5air/gitw/deepseek-harness
pnpm dsh --profile headless --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml --dump-config
pnpm dsh --profile web --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml
```

版本与发布流程见 [docs/RELEASE.md](docs/RELEASE.md)，`.elecanvs` 项目包格式见 [docs/PROJECT_FORMAT.md](docs/PROJECT_FORMAT.md)，中英文分步教程见 [docs/tutorials/README.md](docs/tutorials/README.md)。

详细上下文交接见 [docs/SESSION_HANDOFF.md](docs/SESSION_HANDOFF.md)。

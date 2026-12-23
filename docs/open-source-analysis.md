# elecanvs 开源基础调研与二次开发选型分析

> 调研日期：2026-12-23
> 目标：为 `dsh`（DeepSeek Harness）构建开源 AI 电气接线图插件，兼顾 **类 Visio 交互编辑**、**易于调整维护** 与 **AI 深度理解电气图纸**，覆盖 **10kV 二次回路图** 与 **机器人内部连线图** 两大场景。

---

## 一、宿主环境约束（`dsh` 插件体系）

结合本地 `deepseek-harness` 仓库结构：

- **插件内核**：基于 **Cordis** 的“一切皆插件”架构，服务端工具通过 `@deepseek-ai/dsh-tools` 注册（或通过 `packages/mcp` 接入 MCP）。
- **Web GUI 技术栈**：浏览器侧基于 **React**（`packages/client/ui-renderer` + `ui-slots` + `ui-layout` / `ui-sidebar-files`），支持通过 `dsh.client` 清单、`tsdown` 打包以及 `ctx.connection` 与宿主做 RPC/事件通信。
- **核心结论**：
  - `elecanvs` 最适合做成 **Web 前端（React/TypeScript）画布组件 + 宿主端电气 IR/工具服务** 的 `dsh` 插件。
  - 桌面端 C++/Qt 软件（如 QElectroTech、KiCad）**不适合直接作为嵌入画布内核二次开发**，但非常适合作为**数据格式参考、符号资产来源与导入/导出互通对象**。

---

## 二、业务场景核心需求拆解

| 能力维度 | 10kV 电路二次图 | 机器人内部连线图 | 对应底座技术要求 |
| --- | --- | --- | --- |
| **符号标准** | GB/T 4728 / IEC 60617（断路器、隔离开关、CT/VT、继电器线圈/触点、压板、端子排、指示灯） | 控制器、伺服驱动器、电机、编码器、BMS/电源、急停、多芯接插件（XT60/JST/航空插头） | 支持 SVG 自定义符号 + 精确锚点（Port）坐标 |
| **连线与走线** | 强正交折线、跨线跳弧/节点圆点、多相并行（A/B/C/N）、等电位母线 | 线束分组、多芯电缆扇出、屏蔽层接地、总线颜色区分（CAN/EtherCAT/24V/GND） | 正交路由 + 避障 + 跳弧（jumpover）+ 线型/标签绑定 |
| **电气语义** | 线号/回路标号、线圈与常开/常闭触点交叉引用、分合闸逻辑、端子排内外侧 | Pin-to-Pin 映射、线径（mm²/AWG）、线色（IEC）、连接器型号、压接/端接方式 | 必须有**结构化网表 IR**，不能只存线条像素 |
| **调整效率** | 移动元器件时连线自动重算、批量改线号、增删回路不乱版 | 增减一个传感器/节点后自动重排并更新接线表与 BOM | 自动布局（ELK）+ 局部约束布线 + Undo/Redo |
| **AI 理解与校验** | 回路追踪（“从合闸线圈追到直流电源”）、ERC 校核（CT 开路、悬空端子、正负极短路、同名网络冲突） | 信号完整性/电源树追踪、检查缺终端电阻、引脚冲突、线径与负载不匹配、自然语言改线 | LLM 读写结构化 IR + 工具调用 + 增量 Diff 高亮 |
| **输出物** | SVG / PNG / PDF / DXF、端子排表 | 线束图、Pin-to-Pin 接线表、BOM（TSV/CSV/Excel） | 同一份 IR 驱动多视图渲染 |

---

## 三、市面上开源软件与框架全景对比

### A. 专用开源电气 CAD / 线束工具（重专业语义）

| 项目 | 语言/形态 | 开源协议 | 优点 | 局限性（对 dsh 插件而言） | 推荐角色 |
| --- | --- | --- | --- | --- | --- |
| **QElectroTech** | C++/Qt 桌面 | **GPL-3.0**（图库为 **CC-BY 3.0**） | 电气控制/二次图老牌标杆；IEC 60617 元素库庞大；支持交叉引用、端子、BOM、`.qet`/`.elmt` XML | C++ Qt 桌面架构无法直接嵌入 Web；GPL-3.0 强传染性；对机器人线束/连接器表达偏弱 | **参考模型 + 符号库来源 + 互通格式（`.qet`）** |
| **KiCad** | C++/wxWidgets 桌面 | **GPL-3.0** | 电子原理图与 PCB 生态极强；支持层次化图纸、网表、ERC；适合机器人内部板级电路 | 重电子 PCB、轻电力 10kV 二次盘柜与端子排；C++ 难嵌入 `dsh` Web；学习曲线重 | **机器人板级电路导入互通（`.kicad_sch` / KiCanvas 预览）** |
| **WireViz** | Python CLI（YAML → Graphviz） | **GPL-3.0** | **机器人/设备线束神工具**：纯文本 YAML 描述连接器、电缆、Pin-to-Pin、线色线径、屏蔽层，自动生成图与 BOM；**天生适合 AI 生成与 Git diff** | 不能交互式拖拽调整，不适合 10kV 二次展开图与复杂控制逻辑 | **重点借鉴其声明式线束 YAML 模型 + 兼容导入/导出** |
| **OpenECraft** (`nilres/OpenECraft`) | Rust（`egui`/`eframe`，可编译 WASM 上 Web） | **MIT / Apache-2.0** | 新兴开源电气 CAE，覆盖原理图、报表与 3D 盘柜，**已原生提供 CLI 与 MCP server 给 AI Agent** | 生态较新；egui Canvas 非 React/DOM，与 `dsh` 样式/主题融合成本较高；偏桌面/WASM 独立运行时 | **重点追踪与借鉴其电气数据模型 + MCP 工具设计** |
| **Condui Community** | 自托管 Web（Docker） | 开源社区版 | 面向电气单线图、布局与盘柜文档，浏览器即用、生成 PDF | 偏向民用/配电单线图，对 10kV 复杂二次展开图与机器人线束定制性有限 | 参考交互与配电盘文档输出 |
| **LibreCAD** | C++/Qt 桌面 | **GPL-2.0** | 成熟 2D DXF 绘图工具 | 无电气语义（没有引脚、网表、连接关系），AI 难以理解 | 不推荐做底座，仅作为 DXF 外部打开验证 |
| **KiCanvas** (`theacodes/kicanvas`) | TS + Canvas/WebGL | **MIT** | 高性能浏览器端 KiCad 原理图只读查看器，支持嵌入 API | 主要是 Viewer 而非编辑器，仅限 KiCad 格式 | 若需在 `dsh` 中直接预览 KiCad 工程可作为附属组件 |

### B. 开源 Web 图形/画布编辑引擎（重交互与可嵌入性）

| 项目 | 协议 | React/TS 适配 | 类 Visio 交互 | 电气走线/引脚能力 | AI 协同友好度 | 综合评估 |
| --- | --- | --- | --- | --- | --- | --- |
| **AntV X6** (`antvis/X6`) | **MIT** | 极好（框架无关，自带 React 节点渲染） | **极强**（对齐线、框选、缩放、小地图、Undo/Redo、导出 SVG/PNG、快捷键全内置） | **极强**（原生 Port 引脚分组/连接校验、`orth` 正交、`manhattan` 避障、`jumpover` 跳弧） | 极好（纯 JSON 图模型，易做 Patch/Diff/高亮） | **首选底座** |
| **React Flow / XYFlow** (`xyflow/xyflow`) | **MIT** | 极好（纯 React 生态之王） | 良好（基础齐全，部分高级模板在 Pro 示例中） | 中等（无内置避障正交布线与跨线跳弧，需结合 `elkjs` 或自研 A* 路由） | 极好（状态即 React/JSON） | **强力备选**（若重度追求 React 自定义节点体验） |
| **jgraph/drawio**（自托管） | **Apache-2.0** | 一般（以 `iframe + postMessage` 接入为主） | **最强**（开箱就是完整 Visio 体验，含标尺、图层、页面、现成电气符号库） | 强（自带正交连线与多锚点，但缺少电气网表约束） | 中等（XML 较繁琐，难在 iframe 外实时做深层回路高亮与精细 ERC） | **快速原型备选**（不推荐作为长期深度二开主核） |
| **maxGraph** (`maxGraph/maxGraph`) | **Apache-2.0** | 良好（mxGraph 的现代 TS 重写版） | 中等（提供内核，需自建大量 UI 面板/工具栏） | 强（继承 mxGraph 路由基因） | 良好 | 备选（文档和现成编辑器生态弱于 X6） |
| **LogicFlow** (`didi/LogicFlow`) | **Apache-2.0** | 良好（框架无关） | 良好（偏流程图/BPMN） | 中等（多引脚电气符号、复杂跨线跳弧不如 X6 成熟） | 良好 | 备选（偏向审批流/业务编排） |
| **ng-diagram-single-line-diagram** (`synergycodes`) | **MIT**（符号 **CC-BY 3.0**） | 弱（Angular 栈） | 强（IEC 60617、属性面板、拖线落在线上自动分割节点、DXF 导出） | **强**（专做变电站单线图） | 良好 | **交互范式极佳参考**（不直接迁入 React 宿主） |
| **ELK (`elkjs`)** | **EPL-2.0**（可选 GPL-3.0） | 通用 TS/JS 库 | 无 UI（纯布局引擎） | **极强**（业界顶级正交自动布线，支持固定 Port 方向/位置） | 极好 | **必选配套组件**（与 X6 或 React Flow 搭配） |
| **Excalidraw** | **MIT** | 极好 | 偏白板手绘 | 弱（缺乏严格正交工程布线与多引脚电气语义） | 良好 | 不适合电气接线图 |

### C. 必须避开的“伪开源 / 闭源 / 商业限制”清单

根据“**不考虑闭源，走开源路线**”的原则，以下方案**排除**：

- **`tldraw`**：已改为 Source-Available 双授权，生产环境需要 License Key，免费非商用强制保留水印，不符合完全自由开源目标。
- **JointJS+ (Rappid)**：核心 `JointJS` 虽为 MPL-2.0，但关键的工业级 UI/排布/属性面板组件集中在闭源商业版 JointJS+ 中。
- **GoJS / yFiles / mxGraph 商业衍生产品**：闭源商业授权。
- **AutoCAD Electrical / EPLAN / Visio / 立创 EDA (EasyEDA) / SkyCAD / Siemens Capital**：闭源软件（部分仅提供免费版或桌面插件 API）。

---

## 四、开源符号库与配套工具资产

| 资产 | 协议 | 用途与注意事项 |
| --- | --- | --- |
| **`qelectrotech/qelectrotech-elements`** | 图纸使用无限制；库再分发需遵守 **CC-BY 3.0** | 最全的开源 IEC 60617 / 工业控制元件库，可筛选转换为 SVG + 锚点 JSON，**注意保留署名信息** |
| **`ml-rust/symblr`** | **CC0-1.0 / Apache-2.0** | 纯静态 SVG + 锚点端口元数据，涵盖 IEC 60617 与 P&ID，**接入最干净** |
| **`chille/electricalsymbols`** / **`basverdoes/ElectricalSymbolLibrary`** / **`Zwl20085/electro-svg-library`** | 开源 / 公共领域（接入前逐个核对 LICENSE） | 补充常见模拟/数字/电力电子与电机绕组符号 |
| **自建 GB/T 4728 + 机器人符号包** | MIT / Apache-2.0 | 补齐国内 10kV 二次图高频图元（手车、压板、微机保护装置、端子排）及常用机器人连接器模板 |
| **`ezdxf` (Python) / `maker.js` (JS)** | MIT / Apache-2.0 | 二期用于生成 AutoCAD 兼容的 DXF 导出或读取已有 DXF 底图 |

---

## 五、推荐二次开发架构（分层设计）

**核心设计原则：不要让 AI 直接操作像素坐标或原始 SVG，也不要把电气数据绑死在某一个画布库上。**

```mermaid
flowchart TD
    AI["dsh Agent / LLM"] <-->|"Tools / MCP (query, trace, erc, patch)"| IR["电气语义中间层 (Elecanvs IR: JSON/YAML)"]
    UI["dsh Web UI 插件 (React)"] <-->|"ctx.connection RPC"| IR
    IR <-->|"同步 / 增量 Diff"| Canvas["类 Visio 画布引擎 (AntV X6, MIT)"]
    IR -->|"自动布局与初布线"| ELK["elkjs 正交布局引擎 (EPL-2.0)"]
    Symbols["符号库 (IEC 60617 / GB/T 4728 / 机器人接插件)"] --> Canvas
    IR -->|"视图导出"| Out["SVG / PNG / PDF / DXF / BOM / 接线表"]
    In["外部图纸 (WireViz YAML / QET XML / KiCad)"] -->|"Importer"| IR
```

### 为什么选「AntV X6 + elkjs + 自研电气 IR」？

1. **协议最干净**：核心全为 **MIT / Apache-2.0 / EPL-2.0**，可自由开源、商用、二次分发，无传染风险（仅 QET 图元若打包分发需按 CC-BY 3.0 署名）。
2. **最贴合 Visio 电气体验**：AntV X6 原生带 `ports`、`orth`/`manhattan` 避障路由、`jumpover` 跳弧、对齐参考线、Undo/Redo、框选与导出，省掉数月底层造轮子成本。
3. **双场景统一建模**：
   - 在 **10kV 二次图** 中，`node` = 线圈/触点/CT/VT/端子排，`edge` = 回路导线（带线号/电位/电压等级），支持跨页交叉引用；
   - 在 **机器人连线图** 中，`node` = 控制器/驱动器/电机/连接器，`edge` = 单芯线或电缆芯线（带线色/线径/屏蔽层/所属线束），可自动导出 WireViz 兼容 YAML 与 BOM。
4. **AI 原生能力最强**：
   - **理解图**：AI 直接查 IR 的邻接图、按网络名/端子追踪完整回路、自动解释工作逻辑；
   - **检查图**：确定性 ERC 引擎检查悬空引脚、CT 二次开路、直流短路、重复线号、CAN 缺终端电阻等，再由 AI 用自然语言给出整改建议；
   - **改图**：AI 只提交结构化 Patch（如“新增急停串入安全继电器回路”），画布先以 **Diff 高亮预览**，用户一键接受或撤销；复杂重排交给 `elkjs` 完成。
5. **无缝嵌入 `dsh`**：直接遵循 `dsh` 现有的 React `ui-slots` + Cordis Tool/RPC 模式，无需维护独立进程或 iframe 通信黑盒。

---

## 六、三个关键决策点（下一步启动前需拍板）

1. **画布引擎确认**：
   - **方案 1（推荐）**：`AntV X6` + `elkjs` — 长期最稳，电气布线和引脚能力最强。
   - **方案 2**：`React Flow` + `elkjs` — 纯 React 节点定制更灵活，但需自研避障路由/跳弧。
   - **方案 3**：自托管 `draw.io` iframe — 初期 Visio 质感最快，但深度电气语义与 AI 交互受限。
2. **首期切入场景优先级**：
   - 先打磨 **10kV 二次图**（原理图 + 端子排 + 回路追踪 + CT/直流校核），还是先打磨 **机器人内部连线图**（Pin-to-Pin + WireViz YAML 双向互通 + BOM），还是同时建两套最小示例验证 IR 通用性？
3. **项目开源协议**：
   - 推荐 **MIT** 或 **Apache-2.0**（与 `dsh` 和 `AntV X6` 生态完全兼容）。

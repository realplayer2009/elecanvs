<div align="center">

# elecanvs

**完全免费 · 开源 MIT · 工程师帮工程师**

给受够了 Visio、加密狗、年费订阅和「导出高清图请升级专业版」的 AI 电气工程师准备的开源接线图工作台。

Visio 画的是「看起来像接上了」的线；elecanvs 存的是「断了电也真能查出 CT 开路」的电气。

[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)
[![Free](https://img.shields.io/badge/price-%C2%A50%20forever-brightgreen.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.13-339933.svg)](package.json)
[![Version](https://img.shields.io/badge/version-1.6.0-blue.svg)](CHANGELOG.md)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%7C%20HTTP-6f42c1.svg)](docs/MCP.md)
[![Skills](https://img.shields.io/badge/skills-4%20for%20AI%20engineers-orange.svg)](skills/README.md)

[中文](#中文) · [English](#english) · [文档](#文档导航) · [路线图](docs/ROADMAP.md)

</div>

![elecanvs 编辑器：10 kV 二次回路、机器人线束、柜内端子接线共用一份 IR](docs/screenshots/ui-shell.png)

> 10 kV 二次回路、机器人内部线束、柜内端子接线图——**一份结构化 IR 管到底**。
> 人在画布上拖，AI 拿工具改，CI 跑 ERC，Git 审 diff。大家改的是同一份 JSON，不再靠「发施工方_最终版_最终改_真最终版_别动了.vsdx」互相折磨。

---

## 中文

### 为什么不是 Visio（以及每一条血泪史对应哪一层代码）

每个写代码又碰电气图的人，迟早都要经历一遍经典五连击。这不是矫情，是我们真被折磨过，于是干脆把每个 PTSD 拆成一个工程模块给治了：

| 工程师真实 PTSD                                                                                                           | 老软件在干嘛                                                | elecanvs 用哪层硬工程把它按死                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 挪一下继电器，连接线当场表演跑酷**<br>飞过三个柜面顺便把线号拐到隔壁图上，上周对齐的强迫症瞬间痊愈                   | 只存几何矩形、折线和 `x1=432.7`，根本不知道谁连谁           | `ElecanvsDocument` JSON IR 存的是设备/端口/网络/导线语义；坐标只是渲染视图，拓扑靠 `UnionFind` 算，不靠两条线「差 0.5px 看着挨着」                                          |
| **2. Excel 手数 BOM，第三排手机响了**<br>重头再数；施工那天少了个短接片，只能微笑着说是「打印缩放问题」                   | 图形对象和表格各活各的，全靠人肉同步                        | 接线表、BOM、WireViz、KiCad 网表、端子卡全部从同一份 `ElecanvsDocument` 和连通图实时派生——改图即改表，没有「忘了改 Excel」这回事                                            |
| **3. 截图喂给 AI，它给你做美术鉴赏**<br>盯着马赛克沉思三秒，自信宣布「`+KM` 和 `-KM` 已优雅连接」——然后把 220V 干进保护地 | 没有机器可读的拓扑契约，AI 只能猜像素、模拟点鼠标           | `buildConnectivityGraph` 显式区分 `wire` / `bridge` / `terminal_unit` / `hierarchy` 4 类边，非法边永不合并网络；AI 调 MCP/dsh 工具读结构、走确定性 ERC 校核，不靠概率猜短路 |
| **4. 二进制 `.vsdx` 进 Git 只剩一句 `Binary files differ`**<br>想问「这版到底改了哪几根线」？软件回复：祝你好运           | 闭源黑盒格式，`发施工方_最终版_最终改_真最终版_别动了.vsdx` | 纯文本 JSON + SHA-256 校验的 `.elecanvs` 项目包；AI 改图走 `applyPatchAtomic`，先出结构化 `diff` 预览（默认 `write:false`），乐观并发防覆盖，改错整批回滚                   |
| **5. 现场改线不改图，软件还弹出加密狗/续费窗**<br>图纸锁在某台插着 USB 加密狗的 Windows XP 机房里，年费比端子排还贵       | 闭源订阅、按座位收费、水印、云端锁死                        | **MIT 开源、永久免费、纯本地运行**，macOS / Windows / Linux 都能开，无水印、无账号、无加密狗——你的图纸永远属于你自己                                                        |

说白了：**我们不想再雇一个大模型去扮演「眼神不太好的鼠标点击器」，也不想让工程师为了画几根导线再交一笔「老掉牙软件税」**。它应该像工程师改代码一样改电路——读结构、追回路、提补丁、跑检查、出交付物。

---

### 三个高频场景

- **10 kV 电力二次回路**：保护 / 控制 / 信号 / 测量回路、CT / VT 二次回路、微机保护装置、设备代号与线圈-触点交叉引用、线号校核（GB/T 4728 / IEC 60617）。CT 二次开路这种能把人吓醒的错，ERC 直接替你揪出来。
- **机器人内部线束**：模块与接插件 Pin-to-Pin、线束 / 多芯电缆、24V / 48V 电源与 CAN / EtherCAT / RS485 / PWM 总线、线色线径与屏蔽、BOM 与 WireViz YAML 互通。不用再拿 Visio 硬拼线束色条了。
- **柜内端子接线图**：DIN 导轨端子排内外侧、多端子短接组（如 `3-4-5`、`20-21-22`）、单对短接桥、自动重排号、端子接线卡打印。连「这根短接片到底插在柜内还是柜外」都写得清清楚楚。

---

### 深入一点：elecanvs 凭什么能让 AI 真的干活？

「接个大模型」和「AI 真能改一张敢拿去接线的图」，中间隔着至少五层硬工程。elecanvs 的做法是把这五层全拆成**不靠大模型猜**的确定性模块：

```mermaid
flowchart LR
  H["人：编辑器画布 (React 19 + X6 v3)"] --> IR
  D["DeepSeek Harness：dsh 插件 (24 工具)"] --> IR
  M["MCP 客户端：stdio / Streamable HTTP"] --> S["elecanvs-mcp (16 工具)"] --> IR
  C["CLI / TypeScript API / CI"] --> IR
  IR["ElecanvsDocument JSON IR — 唯一事实源"] --> K["确定性内核：Schema · UnionFind 连通图 · ERC Profile · Trace"]
  IR --> P["安全写路径：原子 Patch · issues[] · Diff 预览 · 乐观并发"]
  IR --> X["交付渲染：BOM · 接线表 · WireViz · KiCad · DXF · 端子卡"]
```

#### 1. 单一事实源 + 浏览器/Node 严格同构

画布（AntV X6 v3）、导入导出、dsh 插件、本地 MCP、CLI 全部读写 `@elecanvs/ir` 的 `ElecanvsDocument`（JSON Schema draft 2020-12，当前 `schemaVersion: "0.1.0"`）。为了保证前端打包绝不炸，`ELECANVS_DOCUMENT_SCHEMA` 以纯 TS 镜像参与 AJV 校验并由单测锁死与 `.schema.json` 一致；会被浏览器引用的包严禁泄漏 `node:fs` / `node:path`，由 `arch:check` 门禁每次拦截。

#### 2. 真·电气拓扑（不是「看起来挨着」）

`buildConnectivityGraph` 用 `UnionFind` 构造全图等电位连通分量，而且严格区分 4 类显式边：

- `wire`：导线连接；
- `bridge`：端子短接桥 / 多端子插片短接组（如 `3-4-5` 会存为共享 `groupId` 的相邻配对桥 `3L↔4L`、`4L↔5L`，显式标注 `terminalSide: 'internal' | 'external'`）；
- `terminal_unit`：同一片端子内外侧的导通；
- `hierarchy`：多页图纸层次化子图与父块端口绑定。

**关键细节**：端点不存在的非法边（`valid: false`）永远不会偷偷合并两个网络——宁可报错，绝不帮你脑补出一根「幻影导线」。回路追踪（`trace`）、设备解释（`explain`）、网表构建（`buildNetlist`）和 KiCad 导出全部复用同一套连通图内核，避免各写一套算出两种答案。

#### 3. 确定性 ERC 引擎 + 领域 Profile

大模型最不适合干的事，就是用概率去检查「220V 有没有短路」。elecanvs 的 ERC 是纯确定性规则集（`runErcWithProfile`），内置规则覆盖 `invalid-endpoint`、`dc-short`、`ct-open-circuit`、`ct-ungrounded`、`dangling-pin`、`duplicate-wire-label`、`missing-gauge`、`unassigned-net`、`can-termination`、`sheet-hierarchy`、`cross-sheet-reference`。

并且支持按领域切换 Profile：

- `power-secondary`：盯紧 CT/直流回路，关掉无关的 CAN 终端规则；
- `robotics-harness`：盯紧 CAN 拓扑，关掉 CT 二次规则；
- 也支持自定义规则与 `severityOverrides`——不会拿 10 kV 的规矩去骂一台四足机器人。

#### 4. 原子 Patch、结构化报错与防手滑写路径

AI 改图不是覆盖整个 JSON，而是提交 `PatchOperation[]` 走 `applyPatchAtomic`：

1. **先在副本上跑完所有 op**——任何一步错（`ID_CONFLICT` / `NOT_FOUND` / `MISSING_FIELD` / `SHEET_DELETE_BLOCKED` / `SCHEMA_INVALID` / `INTEGRITY_INVALID`），整批回滚，`applied: 0`，返回原文档不动。
2. **结构化 `issues[]` 与归一化错误**——带 `opIndex`、`code`、`path`、`expected`、`actual`、`suggestion`，AI 看一眼就知道怎么修，不用猜「哪里不对」。
3. **默认预览，不主动落盘**——MCP 与 CLI 的 `apply_patch` / `terminal_shorting` 默认 `write: false`，只返回 `diff` 和 ERC 计数；只有显式 `write: true` 才触发写入。
4. **并发与门禁**——`expectedHash` / `expectedRevision` 做乐观并发，防止你刚在画布上拖完线、AI 转手就把你的改动覆盖成昨天；遇到 ERC error 默认拒写（除非人明确传 `allowErcErrors: true`）；落盘走同目录临时文件 + `rename` 原子写。
5. **路径沙箱**——MCP 强制把所有路径锁死在 `--root` 内，并做 `realpath` 校验防符号链接逃逸；`--read-only` 一键切成纯审计模式。

#### 5. 确定性内核 + 纯开源依赖

校验、ERC、回路追踪、Patch、导出全部不依赖任何大模型——同一份输入，今天跑和明年跑结果一字节不差；模型只负责「理解人的意图、查图、提出方案、解释理由」。全仓仅使用 OSI 认证依赖（`AntV X6` MIT、`elkjs` EPL-2.0、`yaml` ISC、`React` MIT、`@modelcontextprotocol/sdk` MIT 等），没有闭源内核、水印或 License 锁。

---

### 快速开始

要求 **Node.js ≥ 22.13** 与 pnpm。

```bash
pnpm install
pnpm run build

pnpm run start          # 独立编辑器 → http://127.0.0.1:5190（--port / --host / --no-open）
pnpm run dev            # Vite 开发服务器 → http://127.0.0.1:5178

pnpm run test           # 11 个包的单元测试
pnpm run verify         # 格式 + lint + 架构门禁 + 构建 + 类型 + 测试 + 性能门禁
```

给不想装 Node/pnpm 工具链的同事：`pnpm run build && pnpm run desktop:package` 产出 macOS（zip / dmg）与 Windows（zip）桌面分发包，复用系统 Node ≥ 22.13，见 [桌面版说明](docs/DESKTOP.md)。

无需源码：Node.js 22.13+ 后运行 `npx create-elecanvs my-diagrams`；也可 `docker build -t elecanvs:1.6.0 .`。详见 [分发说明](docs/DISTRIBUTION.md)。

---

### 让 AI 接上 elecanvs：四种驱动方式，总有一款适合你的工位

| 驱动             | 适合谁                                            | 核心优势                                                            | 入口                                               |
| ---------------- | ------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------- |
| **MCP 服务器**   | Claude Code、Codex、Cursor、DSH 等任意 MCP 客户端 | 零厂商绑定，本地 `stdio` 或 `Streamable HTTP`，16 个工具 + 严格沙箱 | [docs/MCP.md](docs/MCP.md)                         |
| **dsh 插件**     | DeepSeek Harness 用户                             | **24 个工具**（端子能力最全）+ 编辑器右侧栏双向桥接 + 宿主审批流    | [docs/DSH_INTEGRATION.md](docs/DSH_INTEGRATION.md) |
| **Agent Skills** | 想直接「把活交给 AI，别让它瞎发挥」的人           | 4 个可安装技能包，把 IR 铁律、ERC 闭环、短接边界教给模型            | [skills/README.md](skills/README.md)               |
| **CLI / TS API** | CI 门禁、批量脚本、自研 Agent 流水线              | 纯 JSON 输入输出 + 确定性退出码（0 / 1 / 2），不耗一个 token        | `elecanvs-mcp cli …` / `@elecanvs/ir`              |

#### 1）MCP：本地自建，stdio 或 Streamable HTTP

一条命令生成客户端配置（默认只打印，不修改任何客户端文件）：

```bash
# npm `next` 预发布可用后，新机器可直接运行（需 Node.js ≥ 22.13）
npx -y @elecanvs/mcp-server@next init --client claude-code --root /abs/path/to/drawings --print

# 源码方式：先 pnpm install && pnpm run build
node packages/mcp-server/dist/cli.js init --client claude-code --root ./examples --print
```

支持 `claude-code`、`codex-cli`、`cursor`、`deepseek-harness`、`gemini-cli` 与 `all`；加 `--http --token "$ELECANVS_MCP_TOKEN"` 可生成 HTTP 配置，加 `--out <file>` 显式写文件（默认拒绝覆盖，`--force` 才覆盖）。DeepSeek Harness 输出的是 YAML 片段，需合并到目标 profile 的 `cordis.yml`；`--client all` 输出以客户端名为键的 JSON 映射。详见 [docs/MCP.md](docs/MCP.md#21-一条命令生成客户端配置)。

启动服务器：

```bash
# stdio：由 MCP 客户端按需拉起子进程（推荐，零端口暴露）
node packages/mcp-server/dist/cli.js stdio --root ./examples

# Streamable HTTP：本机常驻服务，多个客户端共用（默认只绑 127.0.0.1）
node packages/mcp-server/dist/cli.js http --host 127.0.0.1 --port 7331 --root ./examples
curl http://127.0.0.1:7331/healthz
```

任意 MCP 客户端配置（stdio 示例）：

```json
{
  "mcpServers": {
    "elecanvs": {
      "command": "node",
      "args": [
        "/abs/path/to/elecanvs/packages/mcp-server/dist/cli.js",
        "stdio",
        "--root",
        "/abs/path/to/your/drawings"
      ]
    }
  }
}
```

**16 个 MCP 工具**：

| 分组            | 工具                                                                                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 读图与诊断（8） | `elecanvs_summary` · `elecanvs_validate` · `elecanvs_erc` · `elecanvs_trace` · `elecanvs_explain_device` · `elecanvs_search_symbols` · `elecanvs_list_templates` · `elecanvs_list_documents` |
| 变更与交付（4） | `elecanvs_create` · `elecanvs_apply_patch` · `elecanvs_export` · `elecanvs_import`                                                                                                           |
| 端子排（4）     | `terminal_list` · `terminal_inspect` · `terminal_check` · `terminal_shorting`                                                                                                                |

安全默认值：路径锁死在 `--root`（防 `..` 与 symlink 逃逸）；`--read-only` 一键禁写；`apply_patch` 默认预览（`write:true` 才写）；有 ERC error 默认拒写；`expectedHash` / `expectedRevision` 乐观并发；HTTP 可加 `--token` 走 Bearer 鉴权（仅保护 `/mcp`，`/healthz` 保持可探活）。完整参数与错误码见 [docs/MCP.md](docs/MCP.md)。

> **如实说明**：MCP v1 的端子工具只覆盖「查 + 短接」；`terminal_create` / `configure` / `append` / `bridge` / `auto_renumber` / `export` 目前仍在 dsh 插件和编辑器里（Skills 中已显式标注边界，不骗模型瞎调用）。

#### 2）DeepSeek Harness：dsh 插件

```bash
pnpm run build
cd ../deepseek-harness
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.yml
```

`cordis.patch.yml` 不含本机绝对路径，换目录也能挂载 **24 个工具**（14 个 `elecanvs_*` + 10 个 `terminal_*`）与编辑器右侧栏（画布 ↔ 会话双向桥接）。需要固定绝对路径回退目录时，运行 `pnpm run dsh:patch`。细节与兼容矩阵见 [docs/DSH_INTEGRATION.md](docs/DSH_INTEGRATION.md)。

#### 3）Skills：把「怎么干电气活」写进 AI 的脑子里

只给工具不给章法，AI 照样能把好好的端子排改得像抽象画。[`skills/`](skills/README.md) 是 4 个可直接安装的 Agent Skills（`SKILL.md` + 参考文档），专门教 AI 按工程师的规矩干活：

| 技能                                                           | 何时触发                                             | 管什么                                              |
| -------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------- |
| [`elecanvs`](skills/elecanvs/SKILL.md)                         | 接线图、原理图、线束、线号、BOM、ERC、KiCad、WireViz | 主工作流、IR 铁律、工具选型、错误处理、验证清单     |
| [`elecanvs-erc`](skills/elecanvs-erc/SKILL.md)                 | 短路、悬空、CT 开路、线号重复、CAN 终端电阻          | 规则分类、`trace` 定位、最小修复闭环与复核          |
| [`elecanvs-terminals`](skills/elecanvs-terminals/SKILL.md)     | 端子排、短接片、短接组、DIN 导轨、柜内/柜外          | 短接语法、同侧约束、既有桥保护边界、MCP vs dsh 差异 |
| [`elecanvs-interchange`](skills/elecanvs-interchange/SKILL.md) | KiCad / WireViz / QET / DXF / BOM / 网表             | 导入导出配方与保真边界（什么能无损转，什么会丢）    |

安装方式与完整说明见 [skills/README.md](skills/README.md)。

#### 4）CLI：给脚本、CI 和「不想花 token 的你」

```bash
node packages/mcp-server/dist/cli.js cli summary examples/10kv-secondary.elecanvs.json
node packages/mcp-server/dist/cli.js cli erc examples/10kv-secondary.elecanvs.json
node packages/mcp-server/dist/cli.js cli trace examples/robotics-harness.elecanvs.json --from K1 --to M1
node packages/mcp-server/dist/cli.js cli patch examples/10kv-secondary.elecanvs.json --ops ops.json   # 预览
node packages/mcp-server/dist/cli.js cli patch examples/10kv-secondary.elecanvs.json --ops ops.json --write
```

输出纯 JSON，成功退出码 `0`、操作失败 `1`、用法错误 `2`。`elecanvs-mcp` 是同一个入口的 bin 名：在 `packages/mcp-server` 下 `pnpm exec elecanvs-mcp …`，或 `pnpm --filter @elecanvs/mcp-server link --global` 后直接调用。

---

### 一轮真实 AI 工作流长什么样

```text
你：  帮我瞅瞅 10kV 那张图有没有坑，顺手把线号规范一下，再吐一份接线表。
AI：  ① elecanvs_erc          → 抓出 error / warning，带精确设备位号与规则码
      ② elecanvs_trace        → 顺着端口追等电位回路，确认不是「误报」而是真坑
      ③ elecanvs_apply_patch  → write:false，只出 diff 预览（不动你的文件）
      ④ 你点头确认            → write:true + expectedHash → 原子写入，并发冲突会拒写
      ⑤ elecanvs_erc          → 复核一遍，告警清零或明确留档原因
      ⑥ elecanvs_export       → 导出接线表 / BOM / WireViz / KiCad 网表
```

没有截图识别，没有鼠标飘移，没有「不好意思我改完顺手把你 `YC` 线圈删了但没告诉你」。

---

### 工具与能力清单（v1.6.0）

**MCP 16 工具**（见上）。**dsh 插件 24 工具**：

- `elecanvs_*`（14）：`summary` · `explain_device` · `trace` · `erc` · `apply_patch` · `export_bom` · `export_wirelist` · `export_wireviz` · `export_dxf` · `export_kicad_netlist` · `terminal_strip` · `import_wireviz` · `import_qet` · `import_kicad`
- `terminal_*`（10）：`list` · `inspect` · `check` · `create` · `configure` · `append` · `bridge` · `shorting` · `auto_renumber` · `export`

**编辑器（React 19 + AntV X6 v3 + elkjs）**：

- 7 个右侧面板：属性 / 追踪 / ERC / 端子排 / 继电器组 / AI 补丁 / 导入导出；中英文双语界面。
- 符号库：**107 个内置** IEC 60617 / GB/T 4728 与机器人符号，另有 2 个默认安装扩展包（通用电气 39 + 工业控制 22），共 **168 个**；支持删除到独立「已删除」分类并恢复，以及自定义符号与 KiCad / QET / SVG 导入。
- 11 个新建模板：空白 / 控制柜 / PLC-IO / 设备块 + 10 kV 馈线保护 / 变频伺服柜 / 机器人工作站 / 微机保护 / 变频器 / 伺服驱动 / 接插件线束。
- 多页图纸、跨图引用、继电器组（1–12 路、SPDT / SPST-NO / SPST-NC、停用端口）、说明点、元件参数（选型 / BOM）、通用可配置元件、设备旋转、标签与引脚名独立显隐、等比例缩放、导线磁吸对齐。
- 版本历史（自动快照、对比、回退进 Undo/Redo）、IndexedDB 草稿、`.elecanvs` 项目包（保留自定义符号，SHA-256 完整性校验）。
- 端子排面板：孔位 / DIN 导轨参数化、画布 ↔ 面板双向高亮、多组内部插片短接加粗黑线串联、单对短接桥。

**导入导出**：WireViz YAML、QElectroTech `.qet`、KiCad 6–10 `.kicad_sch`（含层次化子图与向量总线展开）、BOM、接线表、KiCad 网表（version E）、DXF R12 ASCII、端子接线卡 SVG / HTML / CSV / Markdown。保真边界见 [KiCad 互通](docs/KICAD_INTEROP.md) 与 [符号导入](docs/SYMBOL_IMPORT.md)。

**工程质量门禁**：各包单元测试 + V8 覆盖率门禁、架构门禁（包边界、循环依赖、浏览器入口 Node 泄漏、组件行数预算）、性能门禁（核心基准 + X6 首屏预算）、Playwright E2E、文档校验（`pnpm run docs:verify`）、发布预检（`pnpm run release:check`）。

---

### 包结构（11 个 workspace 包）

| 包                                                      | 职责                                                                                                                                      |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| [`@elecanvs/ir`](packages/ir)                           | 电气 IR 类型、AJV 校验、`UnionFind` 连通图、回路追踪、ERC Profile、原子 Patch / Diff、BOM / 接线表 / WireViz / KiCad 网表导出、模板与示例 |
| [`@elecanvs/symbols`](packages/symbols)                 | 107 个内置符号 + 2 个扩展包（61 个）、分类、双语说明、加权搜索、自定义符号与批量导入                                                      |
| [`@elecanvs/importers`](packages/importers)             | WireViz / QET / KiCad 原理图导入，DXF R12 ASCII 导出                                                                                      |
| [`@elecanvs/terminal-plugin`](packages/terminal-plugin) | 端子排同构引擎 + 参数化渲染 + 10 个 dsh `terminal_*` 工具                                                                                 |
| [`@elecanvs/dsh-plugin`](packages/dsh-plugin)           | 主 dsh 插件：14 个 `elecanvs_*` 工具、提示词与编排、右侧栏桥接                                                                            |
| [`@elecanvs/mcp-server`](packages/mcp-server)           | **本地 MCP 服务器**：16 个工具、stdio / Streamable HTTP / CLI 三种入口、沙箱与 token 保护                                                 |
| [`@elecanvs/editor`](packages/editor)                   | React 19 + AntV X6 交互式编辑器（Vite）                                                                                                   |
| [`@elecanvs/dsh-utils`](packages/dsh-utils)             | dsh 共享工具：`rootDir` 越界防护、原子写网关、错误归一化                                                                                  |
| [`@elecanvs/plugin-sdk`](packages/plugin-sdk)           | 插件 SDK：清单校验、SemVer 兼容、扩展点与加载生命周期                                                                                     |
| [`@elecanvs/bridge-protocol`](packages/bridge-protocol) | 零依赖、浏览器 / Node 同构的 postMessage 桥接协议                                                                                         |

---

### 路线图：不只是「再快一点」

让一个软件「少卡 50ms」只是体检；我们要的是让 AI **真正能独立接下一张接线图，而且改错能抓、改完能交**：

- **T1 驱动层**：补齐 MCP 端子能力（`create` / `configure` / `append` / `bridge` / `auto_renumber` / `export`）、多客户端认证、Skills 触发评测、一条命令安装。
- **T2 电气语义**：Schema 版本迁移链、电缆 / 屏蔽 / 双绞 / 多芯建模、可配置规则包、更多标准与交叉引用。
- **T3 AI 编排**：自然语言 → 计划 → Patch 的黄金用例集与回归评测、可解释改图理由、更强的工作流守卫。
- **T4 工程闭环**：审阅与批注、审批流接入 MCP、变更集（Change Set）、分支合并与多人协作。
- **T5 互通与生态**：KiCad 往返保真增强、PDF / Excel BOM、EPLAN 互通、插件 SDK 与符号市场。
- **T6 分发与部署**：npm 发布、Docker、本地服务常驻化、桌面版自动更新。
- **T7 社区与治理**：RFC 流程、兼容性承诺、发布节奏、`good first issue`。

完整里程碑、验收标准与「明确不做的事」见 **[docs/ROADMAP.md](docs/ROADMAP.md)**。

---

### 文档导航

| 文档                                                                        | 内容                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) / [English](docs/USER_GUIDE.en.md) | 编辑器使用说明                                             |
| [docs/tutorials/README.md](docs/tutorials/README.md)                        | 中英文分步教程                                             |
| [docs/MCP.md](docs/MCP.md)                                                  | 本地 MCP 服务器：启动、客户端配置、16 个工具参考、安全模型 |
| [skills/README.md](skills/README.md)                                        | Skills 套件安装与各技能说明                                |
| [docs/ROADMAP.md](docs/ROADMAP.md)                                          | 持续工程路线图与里程碑                                     |
| [docs/KICAD_INTEROP.md](docs/KICAD_INTEROP.md)                              | KiCad 原理图 / 网表互通与边界                              |
| [docs/SYMBOL_IMPORT.md](docs/SYMBOL_IMPORT.md)                              | 外部符号批量导入                                           |
| [docs/PROJECT_FORMAT.md](docs/PROJECT_FORMAT.md)                            | `.elecanvs` 项目包格式                                     |
| [docs/DSH_INTEGRATION.md](docs/DSH_INTEGRATION.md)                          | DeepSeek Harness 挂载与兼容矩阵                            |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md)                                  | 性能基准与预算                                             |
| [docs/RELEASE.md](docs/RELEASE.md) / [CHANGELOG.md](CHANGELOG.md)           | 版本与发布流程、变更记录                                   |

### 免费，没有套路：工程师帮工程师

先说死，省得你翻到页脚还在找定价页：

- **没有订阅、没有专业版、没有按席位收费、没有 USB 加密狗、没有「导出高清 PDF 请扫码开通会员」、没有水印。**
- 整个项目是 **MIT 开源**，全本地运行，数据不上传云端；所有依赖严格锁死在 OSI 认证开源栈（详见 [AGENTS.md](AGENTS.md)）。
- 为什么免费？因为写电气图本身已经够累了，画完还要跟老掉牙的闭源软件、模糊截图和 Excel 手工表斗智斗勇，纯属浪费工程师生命。**能把前人踩过的坑开源出来，让下一个工程师下班早一点，这就是 Engineers helping engineers。**

如果你觉得顺手，顺手点个 Star、提个 Issue、补一个你常用的符号，或者来分享一段你被 Visio / CAD 折磨过的真实事故——比什么付费墙都有用。

### 贡献与许可

欢迎 issue、RFC 和 PR。开始前请读 [CONTRIBUTING.md](CONTRIBUTING.md)；依赖红线（只用 OSI 认证开源、浏览器入口不泄漏 Node 模块、IR 单一事实源、工具必须带 schema 与测试）见 [AGENTS.md](AGENTS.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

**License: [MIT](LICENSE)** — Forever free, built by engineers, for engineers.

---

<a id="english"></a>

## English

**100% Free · MIT Open Source · Engineers helping engineers.**

**elecanvs** is an open-source, local-first, AI-native electrical wiring-diagram workbench for 10 kV secondary circuits, robot harnesses, and cabinet terminal strips. No subscription, no dongle, no watermark, no "upgrade to Pro to export PDF" — just engineers tired of fighting Visio connectors that parkour across three pages, counting BOM rows by hand in Excel, dealing with `Binary files differ` on `.vsdx`, and watching LLMs squint at screenshots before hallucinating 220V straight into ground.

**Real engineer PTSD → deterministic engineering cure:**

- **One IR to rule them all**: every surface reads and writes `ElecanvsDocument` JSON (JSON Schema draft 2020-12, validated with a browser-safe AJV mirror kept in parity with `.schema.json`). Canvas rendering, exporters, and AI tools never disagree on what exists.
- **Real electrical topology**: `buildConnectivityGraph` uses `UnionFind` with four explicit edge kinds (`wire`, `bridge`, `terminal_unit`, `hierarchy`). Invalid edges never silently merge nets. Terminal shorting groups (e.g. `3-4-5`) persist as pairwise bridges sharing a `groupId` with explicit `internal`/`external` sides.
- **Deterministic ERC, not vibes**: `runErcWithProfile` runs domain-aware checks (`power-secondary`, `robotics-harness`, or custom overrides) for DC shorts, CT open/ungrounded circuits, dangling pins, duplicate wire labels, CAN termination, and hierarchy/reference errors — zero LLM hallucination required.
- **Atomic, reversible writes**: `applyPatchAtomic` executes every op on a copy, rolls back completely on any error with structured `issues[]`, previews diffs by default (`write: false`), enforces `expectedHash`/`expectedRevision` optimistic concurrency, gates writes on ERC errors, and persists via temp-file + `rename` inside a `realpath`-checked `--root` sandbox.

**Four ways to drive it:**

- **MCP server** (`@elecanvs/mcp-server`): 16 tools over `stdio`, Streamable HTTP (`127.0.0.1:7331/mcp`, optional Bearer token), or JSON CLI (`--read-only` supported).
- **DeepSeek Harness plugin**: 24 tools (14 `elecanvs_*` + 10 `terminal_*`) plus an editor sidebar bridge and host approvals.
- **Agent Skills**: four installable skills (`elecanvs`, `elecanvs-erc`, `elecanvs-terminals`, `elecanvs-interchange`) under [`skills/`](skills/README.md).
- **Editor / CLI / TypeScript API**: React 19 + AntV X6 v3 canvas with 107 built-in symbols (+61 default-installed extension symbols), 11 templates, multi-sheet hierarchy, relay strips, terminal strips, version history, and SHA-256-verified `.elecanvs` packages.

```bash
pnpm install && pnpm run build
pnpm run start                     # editor → http://127.0.0.1:5190
node packages/mcp-server/dist/cli.js http --port 7331 --root ./examples
pnpm run test                      # unit tests for all 11 packages
```

- [MCP guide](docs/MCP.md) · [Skills](skills/README.md) · [Roadmap](docs/ROADMAP.md) · [User guide](docs/USER_GUIDE.en.md) · [KiCad interop](docs/KICAD_INTEROP.en.md) · [Symbol import](docs/SYMBOL_IMPORT.en.md)
- **License: MIT.** Forever free, open-source dependencies only, no cloud lock-in. Contributions and Visio horror stories welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

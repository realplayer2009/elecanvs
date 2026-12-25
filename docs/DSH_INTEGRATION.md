# DSH 集成、可移植挂载与兼容性

本文说明 elecanvs 如何挂载到 DeepSeek Harness（`dsh`），以及当前已验证的范围和限制。安装与功能说明见 [USER_GUIDE.md](USER_GUIDE.md)。

## 1. 可移植挂载（推荐）

仓库里的 `cordis.patch.yml` **不含本机绝对路径**，克隆或移动目录后直接可用：

- 插件入口写成相对该文件的 `name`：`./packages/dsh-plugin/dist/index.js`、`./packages/terminal-plugin/dist/dsh.js`。DSH 的 `anchorInsertedPluginNames` 会把 `./`、`../` 或绝对路径的 `name` 转成相对 patch 文件目录的 `file://` URL（已在 0.3.0-rc.5 应用内置版、0.1.5-rc.2 源码仓库与 0.1.2-rc.1 全局 CLI 用 `--dump-config` 核对）。
- `rootDir` 用 `!!js process.env.ELECANVS_ROOT || process.cwd()` 表达式，避免写死路径。它只是**没有 DSH 会话**时的回退目录：DSH 会话内工具始终按 `exec.agent.session.header.cwd`（旧 host 的 `workingDirectory.get`）解析 workspace。需要固定回退目录时设置 `ELECANVS_ROOT=/abs/path`（例如 `examples`）。

```bash
pnpm run build
cd ../deepseek-harness
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.yml --dump-config
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.yml
```

若所用 DSH 版本不支持相对入口（`anchorInsertedPluginNames` 之前的版本），用生成器写出当前机器可用的绝对路径 patch：

```bash
pnpm run dsh:patch
# 默认生成 cordis.patch.generated.yml（已 gitignore）
node scripts/generate-dsh-patch.mjs --root ./examples --out ./cordis.patch.generated.yml
```

生成器做三件事：

- 把 `packages/dsh-plugin/dist/index.js` 和 `packages/terminal-plugin/dist/dsh.js` 解析为当前仓库的绝对路径，并检查文件存在；
- 把 `rootDir` 回退值解析为 `--root` 指定目录的绝对路径（默认 `examples/`）；
- 使用 YAML 合法的双引号标量转义路径，兼容带空格和 Windows 路径。

随后在 `deepseek-harness` 仓库中验证并启动：

```bash
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.generated.yml --dump-config
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.generated.yml
```

> 会话内的文件 `path` 仍解析为**当前会话 workspace**；`rootDir` 只是没有会话上下文的直接调用回退值。生成器不会修改 `~/.dsh` 默认配置。

## 2. 当前验证状态

| 项目                                                                | 状态                     | 证据                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm run build` 产出 host 与 client bundle                         | 已验证                   | `packages/dsh-plugin/dist/index.js`、`dist/client.bundle.js`                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--dump-config` 合成 overlay patch                                  | 已验证                   | DSH 0.3.0-rc.5（macOS 应用内置，Node 24.22.3），生成器输出的 patch 合成成功                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| host 工具注册、写审批、per-session workspace                        | 已验证（单元/集成测试）  | `packages/dsh-plugin/src/*.test.ts`，R-07 记录见 [OPTIMIZATION_PLAN.md](OPTIMIZATION_PLAN.md)                                                                                                                                                                                                                                                                                                                                                                                                                |
| 编辑器侧栏 + postMessage 桥接                                       | 已验证（构建与契约测试） | `@elecanvs/bridge-protocol` 测试、`verify:client`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 真实 DSH Web 会话：侧栏入口可见 → iframe 加载 → hello/ready 握手    | 已验证                   | 2026-12-25 在 macOS 内置 DSH 0.3.0-rc.5 手工用 Playwright 驱动：工作区 `elecanvs` 新建会话并发送消息后打开右栏 → 点击“电气接线图” → iframe 加载 `http://127.0.0.1:5178/?hostOrigin=http%3A%2F%2F127.0.0.1%3A59911` → 加载提示消失，编辑器文档 `cabinet-wiring-gbt4728` revision 0 返回 `ready`                                                                                                                                                                                                               |
| 真实 DSH Web 会话“AI 预览 → 批准 → 写回 / 拒绝”                     | 已验证                   | 2026-12-25 真实模型（DeepSeek-V41-Flash）在 `elecanvs` 工作区会话：先调用 `elecanvs_summary`（1 次工具调用）；`elecanvs_apply_patch(write=false)` 返回 `hash=8b6dc048…`、`applied=1`、`written=false`；确认后 `write=true` 触发 DSH 审批卡“elecanvs_apply_patch 将写入 examples/.ai-loop-test.elecanvs.json”，点击“允许一次”后返回 `written=true`，磁盘 `dev_X1.name` 变为“24V 电源端子（AI测试）”、`metadata.revisionNumber=1`；再次发起写入并点击“拒绝”，文件 SHA-256 与名称保持不变（临时测试文件已清理） |
| orchestrator 规划器：未知 mutation → `unsupported`，复合意图 → 追问 | 已验证（规划器 + 单测）  | `planWorkflow` 新增 `unsupported` 工作流；复合意图（如 ERC + 导出）返回 `clarify` 追问；`orchestrator.test.ts` 与 `eval/instructions.json` 20 条覆盖；**P4-2 起由 `workflowGuard.ts` 在 `tools/pre-execute` 运行时强制：最新人类指令规划为 `clarify` / `unsupported` 时写类工具被 `[WORKFLOW_BLOCKED]` 拒绝（只读调用不拦截），用户补充明确指令后自动重新规划放行**                                                                                                                                                                                                                                                                                                 |
| DSH 0.1.2-rc.1（全局 CLI） | 已验证（部分） | `--dump-config` exit 0；bridge 单测 12/12；`verify:client` 通过；未重做真实 Web 会话 |
| DSH 0.1.5-rc.2（源码仓库 `pnpm dsh`） | 已验证（部分） | `--dump-config` exit 0；bridge 单测 12/12；`verify:client` 通过；未重做真实 Web 会话 |
| DSH 0.3.0-rc.5（macOS 应用内置） | 已验证 | 上述全部 + 真实 Web 会话与真实模型写路径（2026-12-25） |

### DSH 版本兼容矩阵（P4-3，2026-12-26）

| DSH 版本 | 安装形态 | `--dump-config` | `verify:client` | bridge 单测 | 真实 Web/模型会话 |
| --- | --- | --- | --- | --- | --- |
| 0.1.2-rc.1 | 全局 CLI（`~/.local/lib/node_modules/@deepseek-ai/dsh`） | 通过 | 通过 | 12/12 | 未重测 |
| 0.1.5-rc.2 | 源码仓库（`pnpm dsh`） | 通过 | 通过 | 12/12 | 未重测 |
| 0.3.0-rc.5 | macOS 应用内置（`app.asar`） | 通过 | 通过 | 12/12 | 2026-12-25 已验证 |

兼容性声明：elecanvs 0.6.0 的 DSH 兼容矩阵为 **0.1.2-rc.1 / 0.1.5-rc.2 / 0.3.0-rc.5**：三个版本都通过 `--dump-config`、`verify:client` 与 `@elecanvs/bridge-protocol` 单测（12/12）；真实 Web 会话与真实模型写路径只在 0.3.0-rc.5 上验证过。插件 `apply()` 加载时会探测宿主 DSH 版本（`dshVersion.ts`：`DSH_VERSION` 环境变量 → `process.argv[1]` 包目录 → `cwd` 的 `node_modules/@deepseek-ai/dsh` → Electron `app.asar` 清单），不在已验证列表时通过 `ctx.logger.warn` 输出非阻断 warning。升级 DSH 后先跑 `pnpm run dsh:patch`、`--dump-config`、`pnpm --filter @elecanvs/dsh-plugin test` 和 `pnpm --filter @elecanvs/dsh-plugin verify:client`，再重新走 Web 会话验收。

真实 Web 启动依赖三个容易遗漏的契约（已由测试固定）：

1. `packages/dsh-plugin/package.json` 的 `dsh.client.inject` 必须声明 `@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-sidebar-right`；只导出 `inject` 不会进入 DSH 的 boot manifest 依赖图。
2. `sidebarRightTabs.register` 的定义必须带 `guide` 入口，否则右栏 guide 起始页不会显示 Elecanvs。
3. host 的 `hello` 必须重试（默认 500ms，直到 `ready`/错误/12s 超时）；iframe `load` 可能早于编辑器 React 订阅 message 事件，单次 hello 会丢失。

## 3. 安全边界（不要误解）

- host 工具写入经 `WriteGateway` 校验文档 schema/integrity、revision CAS 与写前审批；审批事件由真实 DSH runtime 提供时生效，未接入审批运行时则写入失败关闭（fail-closed）。
- 编辑器 UI 的本地文件操作与 `.elecanvs` 导入有单独的校验、确认与撤销路径，但不等同于 host 审批。
- orchestrator 的“先预览再应用”是流程约束，不是安全边界；真正的边界是 host 侧工具与网关校验。`planWorkflow` 是纯函数规划器，DSH 运行时不会因它返回 `unsupported`/`clarify` 而自动阻断工具调用。
- “侧栏打开 + 握手”和真实模型驱动的“预览 → 批准 → 写回 / 拒绝”均已验证；真实 Web 会话与模型写路径只在 DSH 0.3.0-rc.5 上验证过；0.1.2-rc.1 / 0.1.5-rc.2 只验证了 `--dump-config`、`verify:client` 与 bridge 单测。

## 4. 待办（发布前）

1. ~~在 DSH Web 会话中用真实模型验证 AI 预览、批准写回与取消~~（R-21/R-22 已完成；临时文件与 `.elecanvs` 审计/备份已清理）。
2. ~~为 DSH 0.3.0-rc.5 之外的候选版本建立兼容性矩阵（至少前一个稳定版）~~（P4-3 完成：0.1.2-rc.1 / 0.1.5-rc.2 / 0.3.0-rc.5）。
3. 决定 orchestrator 是否需要在 host 侧强制接管复合意图与未知 mutation；若需要，补工具级测试。

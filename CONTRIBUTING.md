# 参与 elecanvs 贡献

感谢参与 **elecanvs**！所有贡献按 [MIT License](LICENSE) 授权。

## 核心原则

1. **纯开源**：只引入 OSI 认证、许可兼容、无水印 / 商业锁的依赖（如 MIT、ISC、Apache-2.0、0BSD、EPL-2.0）；禁止 `tldraw`、闭源 SDK 与复制 GPL 代码。
2. **IR 是单一事实源**：画布功能与 AI 工具统一读写 `@elecanvs/ir` 的 `ElecanvsDocument` JSON；不得把原始 SVG 字符串或像素坐标作为主要数据模型。
3. **浏览器 / Node 严格分离**：被 `@elecanvs/editor` 引用的包不得从根入口导出 `node:*`；Node 专用集成放在独立子路径，如 `@elecanvs/terminal-plugin/dsh`。
4. **保持真实 `dsh` 契约**：每个 `dsh` 工具必须提供 `parameters`（数组含 `items`）、`output: { schema, render }`、无损 JSON 返回值，以及 Standard Schema v1 `Config` 强校验（含 `rootDir` 路径越界保护）。

## 开发环境

要求 **Node.js >= 22.13** 与 **pnpm 11**。仓库当前包含 9 个 workspace 包；不要混用 npm / Yarn 锁文件。

```bash
pnpm install
pnpm run dev        # 启动 @elecanvs/editor：http://127.0.0.1:5178
```

## 修改前

1. 阅读 [AGENTS.md](AGENTS.md) 和待改目录中的局部说明。
2. 用 issue 说明问题、复现方式或预期行为；首次贡献可从 [Good First Issues](docs/GOOD_FIRST_ISSUES.md) 选择范围明确的任务。
3. 涉及 IR / 项目包格式、公共 API、MCP / dsh 工具、CLI 契约、安全边界或跨包架构时，先按 [RFC 流程](docs/rfc/README.md) 讨论。
4. 保持改动聚焦：一个 PR 只解决一个主要问题，不混入无关格式化或依赖升级。

## 本地开发与检查

```bash
pnpm run dev                     # 启动编辑器
pnpm run build                   # 构建全部 workspace 包
pnpm run typecheck               # TypeScript 类型检查
pnpm run arch:check              # 包边界、循环依赖、浏览器入口 Node 泄漏
pnpm run test                    # 9 个包单元测试
pnpm run test:coverage           # V8 覆盖率门禁
pnpm run docs:verify             # 文档链接、命令、示例与工具名
pnpm run verify                  # 格式、lint、架构、构建、类型、测试、性能门禁
```

其他常用命令：

```bash
pnpm run lint                    # ESLint
pnpm run format                  # 格式化 packages/*/src
pnpm run format:check            # 只检查格式
pnpm run dsh:patch:test          # 可移植 dsh patch 生成器
env -u CI pnpm run test:e2e      # Playwright 编辑器 E2E（本机需 Chrome）
```

修改编辑器交互时，应运行相关 Playwright 测试；修改 CLI / MCP 传输时运行对应包测试；修改 dsh 插件时运行 `pnpm run dsh:patch:test`。完整命令见根 [README.md](README.md)，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。

## 测试与文档要求

- 新行为补充正例，错误路径、兼容性与安全边界补充负例。
- 新增或修改符号时，保持 IEC 60617 / GB/T 4728 端口锚点准确，并记录第三方来源与许可（如 CC-BY 3.0）。
- 运行依赖或重要构建依赖变化时，更新 `docs/DEPENDENCIES.md`。
- 行为、参数、格式或兼容性变化必须同步相关指南、示例、CHANGELOG 与 Skill；按 [COMPATIBILITY.md](docs/COMPATIBILITY.md) 判断版本与弃用。

## 提交与 PR

- 提交信息使用 Conventional Commits：`feat(scope): ...`、`fix(scope): ...`、`docs(scope): ...`、`test(scope): ...`、`refactor(scope): ...`、`chore(scope): ...`。scope 可为包名或主题，例如 `feat(ir): ...`。
- PR 标题使用相同风格，并在 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md) 中说明动机、方案、测试结果、兼容性与文档。
- 实现 RFC 时链接对应 RFC；修复 issue 时使用 `Closes #<编号>`。
- 小步提交、保持历史可读；提交前确认没有密钥、token、私人绝对路径或生成产物混入。
- CI 必须通过；评审可能要求补充负例、迁移说明或缩小范围。评审目标是在提交后 7 天内有首次回应，但不构成强制时限。
- 维护者负责最终合并与版本发布；贡献者不应替他人重写历史或直接推送受保护分支。

## DCO / CLA

仓库当前**没有 CLA（Contributor License Agreement），也没有强制 DCO sign-off 流程**；提交时无需伪造 `Signed-off-by`。提交即表示你按 [MIT License](LICENSE) 授权贡献，并确认有权提交该代码与素材。

如未来引入 CLA 或 DCO 要求，会先更新本文与 PR 检查，不在现有流程上静默增加门槛。

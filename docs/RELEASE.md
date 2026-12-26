# 发布流程（Release Runbook）

本文面向 elecanvs 维护者，说明版本升级、发布预检、GitHub Release 产物与撤回流程。

## 发布策略

- 当前版本以根 `package.json` 为准；根包与全部 `packages/*/package.json` 必须保持一致。
- 遵循 [SemVer 2.0.0](https://semver.org/)：不兼容变更升 `major`，向后兼容的新功能升 `minor`，向后兼容的修复升 `patch`。
- 自 `1.0.0` 起公共 API 遵循 SemVer 稳定承诺（见 [COMPATIBILITY.md](COMPATIBILITY.md)）；升级前仍应阅读 `CHANGELOG.md` 的迁移与弃用说明。
- 版本脚本与发布预检接受稳定版 `x.y.z` 或预发布版 `x.y.z-rc.1`，不接受 `v` 前缀或构建元数据；npm `latest` 只发稳定版，`next` 只发预发布版。正式 Release tag 使用 `vX.Y.Z`。
- 工具链与 CI 一致：**Node.js ≥ 22.13**（GitHub Actions 使用 Node 22）与 **pnpm 11**。

## 1. 版本升级与 CHANGELOG

在仓库根目录执行：

```bash
# 预览：不写任何文件
node scripts/version.mjs 0.4.1 --dry-run

# 指定稳定版本；同步根包和所有 packages/*/package.json
node scripts/version.mjs 0.4.1

# 基于根包版本自动升级
node scripts/version.mjs patch
node scripts/version.mjs minor
node scripts/version.mjs major

# 只改版本号，不自动整理 CHANGELOG
node scripts/version.mjs 0.4.1 --no-changelog

# 等价的 pnpm 入口
pnpm run version:bump 0.4.1 --dry-run
```

脚本保留 package manifest 的现有排版，仅替换顶层 `version` 字段。若发现子包版本与根包不一致，会先警告，再统一到目标版本。

默认情况下，脚本把已有的 `## [Unreleased]` 标题改成 `## [<version>] - <YYYY-MM-DD>`，并在其上方插入新的空 `## [Unreleased]`，因此应将已完成的变更先写入 Unreleased 段。目标版本段已经存在时不会重复创建；没有 Unreleased 段时只警告并跳过 CHANGELOG。

预发布示例：`node scripts/version.mjs 1.0.0-rc.1 --dry-run`，确认后去掉 `--dry-run`。基于当前版本的 `patch` / `minor` / `major` 始终生成稳定版；预发布必须显式指定版本号。

发布说明应覆盖：新增功能、行为变更、修复、已知问题，以及需要用户操作的迁移事项。不要把未决定或未交付的云同步等功能写入发布说明。

## 2. 本地预检

```bash
# 完整预检：版本、CHANGELOG、依赖范围、必需文件、dist 与 git 状态
pnpm run release:check

# 尚未构建时先做元数据预检
pnpm run release:check -- --skip-dist

# 明确允许并行开发造成的未提交改动（默认只警告，不失败）
pnpm run release:check -- --allow-dirty

# 机器可读输出
node scripts/check-release.mjs --skip-dist --json
```

检查项包括：

1. 根包和全部 workspace 包版本一致；
2. `CHANGELOG.md` 包含当前版本段（只有非空 Unreleased 段时给警告）；
3. `LICENSE`、`README.md`、`docs/RELEASE.md`、`cordis.patch.yml` 存在；
4. workspace 包 `dependencies` / `peerDependencies` 中的 `@elecanvs/*` 仅使用 `workspace:*` 或可发布的 SemVer 范围；
5. `packages/editor/dist/index.html` 与 `packages/editor/dist/assets` 存在；缺失时提示先运行 `pnpm run build`；
6. git 工作区默认检查并警告未提交改动，CI 使用干净检出。

有任何失败项时退出码为 1。发布前还应运行：

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run release:check
pnpm run test
pnpm run test:e2e:gate
```

`pnpm run test:e2e:gate` 是发布前的高风险 E2E 门禁（核心编辑 / 持久化 / 撤销状态 / DSH 桥接 / 项目历史 / 未保存保护 / 导线样式 / 动态 LOD / 元件锁定 / 画布 DOM 集成 / KiCad 多文件导入 / 桌面文档图纸库，共 35 项 / 12 文件），比完整 `test:e2e` 更快；Release 工作流会在单元测试之后自动执行它，失败则不会创建 Release。

## 3. 打 tag 并触发 Release

以下命令**会修改远端**，只能在维护者确认版本、CHANGELOG、预检和测试结果后执行：

```bash
VERSION=0.4.1
TAG="v${VERSION}"

# 确认 tag 指向已审查且已推送的提交
git rev-parse HEAD
git tag -a "$TAG" -m "elecanvs ${VERSION}"
git push origin "$TAG"
```

推送 `v*` tag 会触发 `.github/workflows/release.yml`。工作流使用 `contents: write` 权限，依次执行元数据预检、完整构建、产物预检、单元测试和发布 E2E 门禁，然后创建 GitHub Release。Release 已存在时会更新附件，避免重跑时重复创建。

也可在 GitHub Actions 页面手动运行 **Release** workflow，并填写一个已存在的 `vX.Y.Z` tag；留空时使用根 `package.json` 版本生成 tag。工作流会校验 tag 格式、tag 存在性以及 tag 与 `package.json` 版本一致。

## 4. 发布产物

每个 Release 上传：

- `elecanvs-editor-vX.Y.Z.tar.gz`：包含 `packages/editor/dist`、`examples`、双语 `USER_GUIDE`、`README.md` 和 `LICENSE`；
- 同名 `.sha256`：归档的 SHA-256 校验文件；
- `elecanvs-X.Y.Z-macos-arm64.zip` / `elecanvs-X.Y.Z-windows-x64.zip` 及同名 `.sha256`：桌面分发包（`Elecanvs.app` / `Elecanvs.cmd`，复用系统 Node ≥22.13，见 [DESKTOP.md](DESKTOP.md)）；
- `desktop-manifest.json`：桌面产物的版本、commit、文件名、大小与 SHA-256 清单。

该归档用于直接分发静态编辑器与示例，不包含 `node_modules`。使用方式：

```bash
sha256sum -c elecanvs-editor-vX.Y.Z.tar.gz.sha256
tar -xzf elecanvs-editor-vX.Y.Z.tar.gz
```

## 5. npm 发布（需维护者明确确认）

**CI 不自动执行 `npm publish`，公开发布必须由维护者单独明确确认。** 确认包名、npm 账号权限、公开范围和版本后，再在干净工作区手动执行：

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run release:check
pnpm run publish:check
pnpm run test

# 仅在获得明确发布确认后执行；--access public 适用于公开 scope 包
pnpm -r publish --access public --no-git-checks
```

预发布上传使用独立 dist-tag：

```bash
node scripts/version.mjs 1.0.0-rc.1
pnpm install --frozen-lockfile
pnpm run build
pnpm run release:check
pnpm run publish:check
pnpm run test
# 仅在维护者明确确认后执行
pnpm -r publish --access public --no-git-checks --tag next
```

预发布完成后可用 `npx -y @elecanvs/mcp-server@next init --client claude-code --print` 验证新机器接入。GitHub Actions **npm publish** 的 `dist_tag` 输入同样支持 `next`，并与 `confirm` 的版本号交叉校验。`next` 不创建 Git tag / GitHub Release；稳定版发布仍走第 3 节。

`pnpm run publish:check` 对每个公开包做 `npm pack --dry-run` 并校验入口、LICENSE/README、私有包排除；发布方式、Docker 与 `create-elecanvs` 见 [DISTRIBUTION.md](DISTRIBUTION.md)。

发布前检查 `packages/*/package.json` 的 `private`、`files`、`exports` 与 `publishConfig`。`@elecanvs/editor` 当前为私有包，不发布到 npm；编辑器通过 Release 归档分发。pnpm 发布时会按 workspace 协议转换内部依赖，但不要依赖该行为替代版本一致性检查。

## 6. 回滚与撤回

- **应用/源码回滚**：优先回退到上一个已知良好提交并重新发布补丁版本，不要改写已公开的稳定 tag。
- **撤回错误 Release**：维护者确认后执行 `gh release delete <tag> --cleanup-tag --yes`，或先将 Release 标记为 draft；该操作会移除公开发布物，必要时同步 npm 版本。
- **npm 撤回**：优先发布新的修复版本；`npm unpublish` 与 `npm deprecate` 会影响下游，必须单独确认。
- **修复流程**：新增修复提交 → 升级 patch → 更新 CHANGELOG → 重新预检/测试 → 推送新 tag。不要复用或移动旧 tag。

## 7. Release checklist

- [ ] 版本号在根包和全部 7 个 workspace 包中一致；
- [ ] CHANGELOG 已整理为当前版本段，并保留空 Unreleased 段；
- [ ] 双语文档、LICENSE 与 cordis overlay 已更新；
- [ ] `pnpm run build`、`pnpm run test` 与 `pnpm run release:check` 全部通过；
- [ ] `pnpm run test:e2e:gate` 发布 E2E 门禁通过（或确认 CI 的 Release 工作流已通过该步骤）；
- [ ] 没有误纳入凭据、临时文件、`node_modules` 或本机绝对路径产物；
- [ ] tag 指向已审查提交，且 `vX.Y.Z` 与 package 版本一致；
- [ ] GitHub Actions Release 成功，归档、两个桌面 zip、`desktop-manifest.json` 与各自的 SHA-256 附件可下载；
- [ ] npm 未自动发布；如需发布，已取得维护者单独明确确认。

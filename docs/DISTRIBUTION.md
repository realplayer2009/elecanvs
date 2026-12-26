# npm、Docker 与一条命令安装

本文面向 Elecanvs 用户与维护者，说明 npm 包、容器镜像和本地编辑器的分发方式。应用源码与版本策略见 [RELEASE.md](RELEASE.md)。

## 1. 一条命令安装（用户）

需要 **Node.js 22.13+**。首次运行会从 npm 下载 `create-elecanvs`：

```bash
npx create-elecanvs my-diagrams
```

命令会创建 `my-diagrams/`，复制内置编辑器与独立服务器，写入一张示例图，然后启动并打开浏览器。生成的工作区**不需要 `npm install`**，没有运行时 npm 依赖；图纸只保存在本机。

可选参数：

```bash
# 10 kV / 机器人模板；可用值：starter（默认）、10kv、robot
npx create-elecanvs my-diagrams --template 10kv

# 无桌面环境：打印地址但不自动打开浏览器
npx create-elecanvs my-diagrams --no-open

# 只生成文件，不启动服务
npx create-elecanvs my-diagrams --no-start

# 指定端口与监听地址
npx create-elecanvs my-diagrams --host 127.0.0.1 --port 5200
```

目标目录必须不存在或为空；已有非空目录会被拒绝，不会覆盖文件。之后随时可重启：

```bash
cd my-diagrams
npm start
```

默认地址为 <http://127.0.0.1:5190>。图纸位于 `projects/`，运行时位于 `.elecanvs/`（已加入 `.gitignore`）。按 `Ctrl+C` 停止服务。生产或共享机器请使用防火墙并保持默认回环地址；不要将无认证编辑器直接暴露到公网。

固定版本可避免自动采用未来的新版本：

```bash
npx create-elecanvs@0.9.0 my-diagrams
```

## 2. Docker 镜像

镜像包含多阶段构建的静态编辑器与独立服务器，以非 root 用户 `elecanvs`（UID/GID 10001）运行，并内置 HTTP 健康检查。

```bash
docker build -t elecanvs:0.9.0
docker run --rm --name elecanvs \
  -p 127.0.0.1:5190:5190 \
  -v elecanvs-projects:/app/projects \
  elecanvs:0.9.0
```

打开 <http://127.0.0.1:5190>。命名卷 `elecanvs-projects` 持久保存通过图纸库 API 保存的项目；浏览器 IndexedDB 草稿仍在浏览器内。需要导出 `.elecanvs` 文件时使用编辑器的保存/导出功能。

```bash
# 查看健康状态与日志
docker inspect --format '{{.State.Health.Status}}' elecanvs
docker logs -f elecanvs

# 停止服务（保留数据卷）
docker stop elecanvs
```

容器默认监听 `0.0.0.0:5190`，但宿主端口示例只绑定 `127.0.0.1`。远程部署必须在外层配置 TLS 与访问控制；当前独立服务器不提供用户认证，也不应直接作为公网服务。

## 3. npm 发布（维护者）

### 3.1 包与版本约定

- 根 `package.json` 为私有 monorepo 包，不发布。
- 发布包：`@elecanvs/ir`、`@elecanvs/bridge-protocol`、`@elecanvs/symbols`、`@elecanvs/importers`、`@elecanvs/dsh-utils`、`@elecanvs/terminal-plugin`、`@elecanvs/dsh-plugin`、`@elecanvs/mcp-server`、`create-elecanvs`。
- `@elecanvs/editor` 保持 `private: true`：它是 Vite 应用而非库，通过 `create-elecanvs` 的内置构建、Docker 和 Release 归档分发。
- 所有包与根版本一致；Git tag 为 `vX.Y.Z`，npm 版本为 `X.Y.Z`，Docker 示例 tag 为 `X.Y.Z`。
- 稳定版使用 npm `latest`；SemVer 预发布版（如 `0.9.0-rc.1`）使用 `next`。工作流强制稳定版与 `latest`、预发布版与 `next` 配对，不允许预发布版覆盖 `latest`。
- 内部依赖在源码中使用 `workspace:*`，由 pnpm 发布时转换为同版本 SemVer。必须先发布被依赖的包。

### 3.2 凭据检查

```bash
npm whoami
```

需要已登录且对 `@elecanvs` scope 和 `create-elecanvs` 名称有发布权限的账号。不要把 token 写进仓库；CI 使用 `NPM_TOKEN` secret，并通过 `NODE_AUTH_TOKEN` 提供给 npm。

本次离线准备环境检查结果：`npm whoami` 返回 `ENEEDAUTH`（未登录），因此未执行发布；`create-elecanvs` 与 `@elecanvs/ir` 在 npm registry 查询均返回 404（名称当前未被占用）。首次发布前仍须在维护者账号下复核名称与权限。

### 3.3 本地预检与发布

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run release:check
pnpm run publish:check
pnpm run test
```

`publish:check` 对每个公开包执行 `npm pack --dry-run --json`，校验版本、MIT license、repository、public 访问配置以及 tarball 中的 `dist`、入口/类型、README、LICENSE、IR schema、create-elecanvs 编辑器与模板。它不会上传任何文件。

仅在维护者明确确认后发布：

```bash
npm whoami
pnpm -r publish --access public --no-git-checks
```

### 3.5 npm `next` 预发布

用于发布前的客户端接入验证，不需要移动稳定版或 Git tag。预发布版本必须带 SemVer 后缀，并统一到所有 workspace 包：

```bash
node scripts/version.mjs 0.9.0-rc.1 --dry-run
node scripts/version.mjs 0.9.0-rc.1
pnpm install --frozen-lockfile
pnpm run build
pnpm run release:check
pnpm run publish:check
pnpm run test

# 仅在维护者明确确认后上传；凭据不可用时不要执行
pnpm -r publish --access public --no-git-checks --tag next
```

发布后新机器可按 README 运行 `npx -y @elecanvs/mcp-server@next init --client claude-code --print`。重复发布同一版本会被 npm 拒绝，必须使用新的预发布版本号。GitHub Actions 的 **npm publish** 流程可选择 `dist_tag=next` 并填写完全一致的预发布版本确认值；选择 `latest` 时只能发布稳定版本。预发布不会触发 Git tag / GitHub Release（由 L7 收口处理）。

不要移动或复用已发布版本的 npm 内容。错误版本优先发布修复版本；`npm unpublish` / `npm deprecate` 会影响下游，必须单独确认。

### 3.4 GitHub Actions

`.github/workflows/npm-publish.yml` **只能手动触发**，不会随 Git tag 自动发布。运行前请在仓库环境 `npm-release` 中配置 secret `NPM_TOKEN`（如启用 Environment protection rules，审批还会提供第二道确认）。

Actions 页面选择 **npm publish** → Run workflow，在 `confirm` 输入框中逐字输入当前 `package.json` 版本号。工作流会再次校验版本、执行 `npm whoami`、构建、release/publish 预检和单元测试，全部通过后才执行 `pnpm -r publish`。

## 4. 发布验收清单

- [ ] 根包与全部公开包版本一致，Git tag 为对应 `vX.Y.Z`；
- [ ] `npm whoami` 成功，scope / 包名权限已确认；
- [ ] `pnpm run release:check` 与 `pnpm run publish:check` 通过；
- [ ] 单元测试、文档校验与发布 E2E 门禁通过；
- [ ] 在全新临时目录验证 `npx create-elecanvs@X.Y.Z <dir> --no-start`，再运行生成的 `npm start -- --no-open`；
- [ ] Docker build 成功，容器非 root，`/` 返回 200，健康检查为 `healthy`；
- [ ] npm 包可由全新项目安装，内部依赖解析到已发布的同版本包；
- [ ] 未把凭据、本机绝对路径、`node_modules` 或临时产物打入包/镜像。

相关文档：[RELEASE.md](RELEASE.md)、[DESKTOP.md](DESKTOP.md)、[MCP.md](MCP.md)。

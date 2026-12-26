# 桌面分发包（macOS / Windows）

> 面向不装 Node 工具链也能用的最终用户：把已构建的编辑器 + 独立服务器打成可双击启动的 zip。
> 不引入 Electron / Tauri 等新依赖；桌面包复用本机已安装的 Node.js（`>=22.13`）。

## 产物

| 平台           | 文件                                  | 启动方式                                                     |
| -------------- | ------------------------------------- | ------------------------------------------------------------ |
| macOS（arm64） | `elecanvs-<version>-macos-arm64.zip`  | 解压后双击 `Elecanvs.app`                                    |
| macOS（arm64） | `elecanvs-<version>-macos-arm64.dmg`  | macOS 主机额外生成；打开后把 `Elecanvs.app` 拖入「应用程序」 |
| Windows（x64） | `elecanvs-<version>-windows-x64.zip`  | 解压后双击 `Elecanvs.cmd`                                    |
| 校验           | 同名 `.sha256`、包内 `SHA256SUMS.txt` | 见下方「校验」                                               |
| 机器可读清单   | `desktop-manifest.json`               | 版本、commit、各产物文件名 / 大小 / SHA-256                  |

每个 zip 的顶层目录为 `elecanvs-<version>-<os>-<arch>/`，包含：

- `Elecanvs.app/`（macOS）：`Contents/Info.plist`、`Contents/MacOS/Elecanvs`（bash 启动器，`pwd -P` 取真实路径）、
  `Contents/Resources/app/{server.mjs, dist/, package.json}`；
- `Elecanvs.cmd`（Windows）：检查 `where node` 后执行 `node "%~dp0app\server.mjs" %*`；
- `app/server.mjs`：即 `scripts/standalone-server.mjs`；`app/dist/` 为 Vite 构建产物；
- `manifest.json`、`README.md`、`LICENSE`、`SHA256SUMS.txt`。

## 使用

1. 安装 [Node.js](https://nodejs.org) 22.13 或更高版本（桌面包不内置运行时，体积约 19 MB 而不是 100+ MB）。
2. macOS：解压后双击 `Elecanvs.app`（或打开 `elecanvs-<version>-macos-arm64.dmg`，把 `Elecanvs.app` 拖入「应用程序」）。首次打开若被 Gatekeeper 拦住，右键 → 打开，或在
   「系统设置 → 隐私与安全性」中允许。
3. Windows：解压后双击 `Elecanvs.cmd`（SmartScreen 可能提示，选择「更多信息 → 仍要运行」）。
4. 启动器运行 `node server.mjs`，监听 `127.0.0.1:5190` 并在默认浏览器打开编辑器。
   端口被占用时：`--port 5200`；不想自动开浏览器：`--no-open`。
   macOS 手动运行：`Elecanvs.app/Contents/Resources/app/server.mjs` 所在目录执行
   `node app/server.mjs --port 5200 --no-open`。
5. 关闭：macOS 在活动监视器结束 Elecanvs 进程（或终端里 Ctrl+C）；Windows 关闭命令行窗口。

数据只存在本机浏览器（IndexedDB 草稿）和用户导出的 `.elecanvs` 项目文件，不上传。

## 文档图纸库

桌面版的 `app/server.mjs`（即 `scripts/standalone-server.mjs`）会在系统 **文档** 目录下维护图纸库，每张图纸一个独立文件夹：

| 平台 | 默认位置 |
| --- | --- |
| macOS | `~/Documents/Elecanvs/<图纸名>/` |
| Windows | `%USERPROFILE%\Documents\Elecanvs\<图纸名>\` |

可用环境变量 `ELECANVS_PROJECTS_DIR` 改到其他目录。文件夹内保存 `project.elecanvs`（含图纸与自定义符号）和 `document.json`；图纸名会按 Windows/macOS 的非法字符规则清洗，重名时追加 `-2`、`-3`…。

在编辑器 **导入导出 → 文档图纸库** 里能看到所有已保存图纸并一键打开；打开后点顶部 **保存**（或「保存到本地文件夹」）直接覆盖当前图纸所在文件夹，不再生成带时间戳的新副本。首次保存新图纸时自动创建文件夹。切换示例 / 模板 / 导入其他图纸会解除绑定，避免误覆盖别的图纸。

本地 HTTP API（仅接受同源请求；Host 必须为本机监听地址，其他 `Origin` 返回 403）：

- `GET /api/projects` — 列出图纸库（根目录 + 图纸摘要）
- `POST /api/projects/open` — `{ folder }` 打开指定图纸
- `POST /api/projects/save` — `{ folder?, identity, files }` 保存；不带 `folder` 时新建文件夹，带 `folder` 时原地覆盖；`identity` 与目标文件夹内图纸不一致时返回 `IDENTITY_CONFLICT`（409）

## 本地打包

```bash
pnpm run build                 # 先产出 packages/editor/dist
pnpm run desktop:package       # → release-artifacts/ 两个 zip + .sha256 + desktop-manifest.json
pnpm run desktop:test          # node --test：CRC32、zip 结构/权限、bundle 布局、CLI 端到端
```

可选参数：`--platform all|mac|win|mac,win`、`--out DIR`、`--dist DIR`、`--version X.Y.Z`、`--commit SHA`、`--no-dmg`。
`desktop:package` 默认读根 `package.json` 版本与当前 git 短 commit。

### macOS dmg（可选）

在 macOS 主机（有 `hdiutil`）上打包 mac 目标时，会额外生成 `elecanvs-<version>-macos-arm64.dmg`（UDZO 压缩）：
卷名 `Elecanvs`，根目录直接是 `Elecanvs.app`、`README.md`、`LICENSE`、`manifest.json`、`SHA256SUMS.txt`，
并带一个指向 `/Applications` 的快捷方式（拖拽安装）。SHA-256 写入 `desktop-manifest.json`（`format: "dmg"`）
与同名 `.sha256` sidecar。

- 非 macOS 主机或没有 `hdiutil`：打印 `skipping dmg…` 提示，只产出 zip，不会失败（ubuntu Release runner 即如此）。
- `--no-dmg`：任意平台关闭 dmg 生成。
- dmg 与 zip 一样**不签名、不公证**；首次打开需右键 → 打开，或在「系统设置 → 隐私与安全性」中允许。
- 生成的 dmg 不进 GitHub Release（Release 在 ubuntu 上跑，只有 zip）；需要在 macOS 上本地打包并手动附加。

打包脚本：`scripts/package-desktop.mjs`。它自带确定性 zip 写入器（`deflateRaw` + CRC32，固定
1980-01-01 时间戳，UTF-8 文件名，UNIX 权限位），同样的输入得到逐字节一致的 zip 与 SHA-256。

## 校验

```bash
# macOS / Linux
sha256sum -c elecanvs-0.7.0-macos-arm64.zip.sha256
unzip -q elecanvs-0.7.0-macos-arm64.zip -d elecanvs-desktop
cd elecanvs-desktop/elecanvs-0.7.0-macos-arm64
shasum -a 256 -c SHA256SUMS.txt

# Windows PowerShell
Get-FileHash .\elecanvs-0.7.0-windows-x64.zip -Algorithm SHA256
```

## CI 与 Release

- `.github/workflows/ci.yml`：新增 `Desktop packaging and standalone server tests` 步骤，运行
  `pnpm run desktop:test` 与 `node --test scripts/standalone-server.test.mjs`。
- `.github/workflows/release.yml`：构建后执行 `pnpm run desktop:package -- --out release-artifacts ...`，
  并把两个 zip、两个 `.sha256` 与 `desktop-manifest.json` 一并上传到 GitHub Release（与
  `elecanvs-editor-vX.Y.Z.tar.gz` 同批附件）。
- Release 工作流在 ubuntu-latest 上打包 macOS / Windows 两个 zip：脚本是纯 Node 的，不需要对应平台
  的签名工具链（也因此不包含签名/公证）。

## 设计取舍与已知限制

- **不内置 Node.js**：复用系统 Node（`>=22.13`），体积小、无新依赖；代价是用户需先装 Node。
- **dmg 仅在 macOS 主机本地生成**：用系统 `hdiutil` 打包，不签名/不公证；ubuntu CI 自动跳过（只产 zip）。
  `nsis` 安装器仍未做；zip 与 dmg 都未签名，Gatekeeper / SmartScreen 需要用户确认。
- **无自动更新 / 卸载器**：升级即下载新 zip；删除解压目录即可卸载。
- **Windows 启动器未在真实 Windows 机器上跑过**：`desktop:test` 验证了 `.cmd` 内容、CRLF 与 zip 内
  目录结构；本机（macOS）只对 macOS 包做了真实启动 + `curl` 200 的冒烟验证。
- 本地服务器只监听 `127.0.0.1`（`--host` 可改，默认安全），无认证；与 `pnpm start` 行为一致。

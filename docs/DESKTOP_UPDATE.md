# 桌面版更新、回滚与平台签名

本文说明 elecanvs 桌面分发包的运行时、更新清单、手动升级/回滚，以及 macOS 公证和 Windows 签名工具。基础打包与启动说明见 [DESKTOP.md](DESKTOP.md)，发布流程见 [RELEASE.md](RELEASE.md)。

> **边界**：当前提供的是“检查更新 + 手动安装”，不会后台下载、静默替换程序或自动重启。macOS 公证和 Windows 代码签名需要发布者自己的 Apple / Windows 凭据；仓库测试只验证命令构造，不代表产物已经签名或公证。

## 1. 免系统 Node 的桌面包

默认桌面包仍复用系统 Node.js ≥22.13，以保持现有发布方式不变。发布 macOS arm64 包时，可在 macOS arm64 主机上增加 `--bundle-node`：

```bash
node scripts/package-desktop.mjs \
  --platform mac \
  --out release-artifacts \
  --version 1.2.3 \
  --commit "$(git rev-parse --short HEAD)" \
  --bundle-node \
  --base-url "https://github.com/OWNER/REPO/releases/download/v1.2.3"
```

Windows x64 包需在 Windows x64 主机上打包，或显式提供该平台 Node：

```powershell
node scripts/package-desktop.mjs --platform win --out release-artifacts --version 1.2.3 --bundle-node
# 跨平台构建时显式指定可执行文件（仍由发布者验证版本、架构和来源）
node scripts/package-desktop.mjs --platform win --node-win C:\tools\node-v22.13.0-win-x64\node.exe
```

实现要点：

- macOS 内置文件为 `Elecanvs.app/Contents/Resources/app/runtime/node`；Windows 为 `app/runtime/node.exe`。
- 启动器优先使用内置 Node；文件不存在或不可执行时回退系统 Node。无 `--bundle-node` 的旧包行为不变。
- `manifest.json` 的 `runtime.type` 为 `bundled` 或 `system`，`runtime.path` 记录内置文件位置。
- 隐式 `--bundle-node` 会拒绝主机平台/架构与目标不匹配的构建，避免把 macOS Node 打进 Windows 包。显式 `--node-mac` / `--node-win` 可用于跨平台打包，但发布者必须自行保证 Node ≥22.13、目标架构一致及分发许可。
- 内置 Node 会显著增大 zip；本仓库不会自动下载 Node。发布者应从 nodejs.org 或受信任的镜像取得对应平台二进制。

## 2. 更新清单与检查命令

每次 `scripts/package-desktop.mjs` 成功打包都会生成：

- `update-manifest.json`：版本、提交、各产物 `target/platform/arch/format/url/sha256/size`；
- `update-manifest.json.sha256`：清单自身的 SHA-256；
- 现有 `desktop-manifest.json` 与每个 zip 的 `.sha256` 保持不变。

不传 `--base-url` 时，清单中的 URL 是相对文件名；检查时可用 `--base-url` 或从 HTTP 清单地址解析。Release 工作流已使用本次 Release 的绝对 URL，并上传清单及校验文件。

```bash
# 默认当前版本读取仓库根 package.json
node scripts/check-update.mjs --manifest release-artifacts/update-manifest.json

# 模拟已安装旧版本，并指定目标平台
node scripts/check-update.mjs \
  --manifest release-artifacts/update-manifest.json \
  --current-version 1.1.9 \
  --platform darwin --arch arm64 \
  --base-url "https://github.com/OWNER/REPO/releases/download/v1.2.3" \
  --json

# 直接读取远端清单（不下载产物）
node scripts/check-update.mjs --manifest "https://github.com/OWNER/REPO/releases/download/v1.2.3/update-manifest.json" --json
```

退出码：检查成功（无论是否有更新）为 `0`；参数、清单、网络或校验失败为 `1`。JSON 输出包含 `updateAvailable/currentVersion/latestVersion/platform/arch/artifact`。该命令只读取最多 1 MiB 的清单，不执行任何安装逻辑。

## 3. 手动升级（数据不丢）

1. 运行检查命令，确认目标 `platform/arch` 与 `url/sha256/size`。
2. 下载对应 zip，并按更新清单或 `.sha256` 文件核对 SHA-256。
3. 退出正在运行的 elecanvs 桌面服务。macOS 将新版 `Elecanvs.app` 放到新的 Applications 目录或替换旧 app；Windows 将新版 zip 解压到新目录后再替换旧目录。不要在服务运行时覆盖文件。
4. 启动新版并打开已有图纸。图纸保存在用户 Documents，不在程序目录，升级程序不需要迁移图纸库。

默认图纸库位置：

- macOS：`~/Documents/Elecanvs`
- Windows：`%USERPROFILE%\Documents\Elecanvs`
- 如设置 `ELECANVS_PROJECTS_DIR`，以该目录为准。

服务端的 `/api/projects` 与保存接口继续使用该路径。不要为了升级删除、清空或迁移 Documents 目录；自定义符号随 `.elecanvs` 项目保存。

## 4. 手动回滚

1. 保留升级前版本的 zip 和 SHA-256；回滚前退出当前服务。
2. 将旧版 app / 解压目录还原到程序位置。建议使用“旧版 + 新版”并列目录，避免覆盖唯一副本。
3. 启动旧版并检查 `/api/projects` 列表及图纸可打开。
4. **不要回滚或删除用户 Documents 目录。** 程序回滚不等于数据回滚；若旧版曾写入新的项目格式，先用项目包或备份保留数据，再决定是否需要恢复旧数据快照。

## 5. macOS 签名与公证

`scripts/sign-desktop.mjs` 默认只打印命令（dry-run），必须显式传 `--execute` 才会调用本机工具。它支持 `.app`、`.dmg` 和 `.zip`；zip 会先解压到临时目录，签名 `.app`，提交公证，stapler 打票后重新打包并保留 zip 根目录的清单和校验文件。执行前请先备份原始产物；`.app` / `.dmg` 会原地签名，失败时可能保留部分已完成的步骤。

```bash
# 查看命令；不会签名或联网
node scripts/sign-desktop.mjs \
  --artifact release-artifacts/Elecanvs.app \
  --platform mac \
  --mac-identity "Developer ID Application: YOUR NAME (TEAMID)" \
  --keychain-profile elecanvs-notary \
  --bundle-node

# 实际执行（需要 Xcode command line tools、网络和有效凭据）
node scripts/sign-desktop.mjs \
  --artifact release-artifacts/Elecanvs.app \
  --platform mac \
  --mac-identity "Developer ID Application: YOUR NAME (TEAMID)" \
  --keychain-profile elecanvs-notary \
  --bundle-node \
  --execute
```

也可使用 Apple ID 凭据：

```bash
export APPLE_ID="you@example.com"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export APPLE_TEAM_ID="TEAMID"
node scripts/sign-desktop.mjs --artifact release-artifacts/Elecanvs.app --platform mac --bundle-node --execute
```

凭据缺失时会明确报错并停止，不会生成空签名。命令包含 `codesign --options runtime`、`notarytool submit --wait`、`stapler staple/validate`；Apple ID 模式会在终端命令计划中遮蔽 app-specific password。签名会改变产物字节，**签名/公证后必须重新计算 zip/dmg 的 SHA-256 并重新生成/上传更新清单**。分发 Node 二进制时也应保留其许可证信息。

## 6. Windows 签名

`sign-desktop.mjs` 支持对 Windows `.exe` 构造 `signtool sign` 命令（SHA-256 + 时间戳）：

```powershell
# 使用证书存储中的证书指纹
node scripts/sign-desktop.mjs --artifact dist\Elecanvs.exe --platform win --win-thumbprint YOUR_SHA1_THUMBPRINT

# 或使用 PFX；密码从环境变量读取，命令计划会遮蔽
$env:WIN_CERT_FILE="C:\certs\elecanvs.pfx"
$env:WIN_CERT_PASSWORD="your-pfx-password"
node scripts/sign-desktop.mjs --artifact dist\Elecanvs.exe --platform win --execute
```

**当前限制**：`package-desktop.mjs` 的 Windows 产物是 zip + `.cmd` 启动器，不是 `.exe` 安装包，因此本脚本不会伪称已对该 zip 签名。正式 Windows 发布需要额外的安装器/可执行文件打包步骤（例如 InstallForge、Inno Setup 或 MSIX 工具链），再对生成的 `.exe` 签名。PFX 模式会把密码放入 `signtool` 进程参数，其他本机进程可能看到；高安全环境应优先使用证书存储 + 指纹。仓库本机未持有 Windows 证书，未执行真实签名。

## 7. CI 与验收状态

Release 工作流继续在 Ubuntu 上生成 macOS arm64 / Windows x64 zip，并上传 `update-manifest.json` 及 sidecar；因 Ubuntu 主机不匹配两个桌面目标，CI 默认不启用 `--bundle-node`。要发布免 Node 包，需在对应平台主机运行上述命令，完成签名/公证后更新校验和与清单。

本仓库自动化覆盖：内置 Node 布局与启动器回退、平台匹配检查、清单生成/校验、SemVer 比较、HTTP/本地清单读取、签名/公证命令构造和凭据缺失提示。**未覆盖**：真实 Apple 公证、真实 Windows 签名、目标机器启动和手工升级/回滚；这些必须由发布者在对应平台验证。

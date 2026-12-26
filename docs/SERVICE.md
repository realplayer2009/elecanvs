# E7：常驻服务、审计与 Token 轮换

`@elecanvs/mcp-server` 可作为前台进程运行，也可交给 **systemd（Linux）** 或 **launchd（macOS）** 常驻。本文只涉及 MCP HTTP 服务；`scripts/standalone-server.mjs` 是独立的编辑器静态服务器，不会由本安装器管理。

## 前置条件

- Node.js **≥22.13**，使用绝对路径（建议 `command -v node` 的结果）。
- 已执行 `pnpm install` 与 `pnpm --filter @elecanvs/mcp-server build`。
- 一个已存在、服务账户可读写的项目根目录。
- HTTP Bearer token 文件（下文生成）。不要把 token 写进 unit、plist 或仓库。

安装器 [scripts/install-service.mjs](../scripts/install-service.mjs) 与模板位于 [scripts/service-templates](../scripts/service-templates)。默认只预演；**只有显式 `--apply` 才写文件**，`--print` 只输出渲染后的配置。安装器不会自动启动、停止或启用服务，也不会调用 sudo。

## 1. 准备 Token 文件

首次执行会创建文件（目录不存在时创建，权限 `0700`；文件权限 `0600`）：

```bash
node packages/mcp-server/dist/cli.js rotate-token \
  --token-file "$HOME/.config/elecanvs-mcp/token.json"
```

输出含 `currentToken`、可选的 `previousToken` 与 `previousTokenValidUntil`。命令输出就是新凭据，应按密码处理，不要重定向到日志或提交到版本库。文件格式：

```json
{
  "version": 1,
  "currentToken": "<new-token>",
  "previousToken": "<old-token>",
  "previousTokenValidUntil": "2026-01-01T00:01:00.000Z"
}
```

省略旧 token 字段时仅接受当前 token。为兼容已有部署，**只有一行纯 token 的旧文件仍可读取**；第一次轮换后自动写成上述 JSON 格式。MCP 服务端每个 `/mcp` 请求重新读取文件，无需重启。

## 2. 安装与启动

### systemd --user（推荐给单用户 Linux）

```bash
node scripts/install-service.mjs \
  --manager systemd-user \
  --root "$HOME/project" \
  --node "$(command -v node)" \
  --cli "$PWD/packages/mcp-server/dist/cli.js" \
  --token-file "$HOME/.config/elecanvs-mcp/token.json" \
  --print

# 确认内容后写入 ~/.config/systemd/user/elecanvs-mcp.service
node scripts/install-service.mjs \
  --manager systemd-user \
  --root "$HOME/project" \
  --node "$(command -v node)" \
  --cli "$PWD/packages/mcp-server/dist/cli.js" \
  --token-file "$HOME/.config/elecanvs-mcp/token.json" \
  --apply

systemctl --user daemon-reload
systemctl --user enable --now elecanvs-mcp.service
curl http://127.0.0.1:7331/healthz
journalctl --user -u elecanvs-mcp.service -f
```

`--dry-run` 输出完整 JSON 计划但不落盘。目标默认 `~/.config/systemd/user`；已存在的服务文件默认拒绝覆盖，确认后使用 `--apply --force`。安装器只允许该目录（或其子目录）作为用户服务目标，并拒绝符号链接目标。

用户服务仅在用户登录会话中运行。若要求注销后继续运行，可由管理员执行 `loginctl enable-linger "$USER"`；未启用 linger 时不要把它当作开机即启的系统服务。

### systemd 系统服务

```bash
sudo node scripts/install-service.mjs \
  --manager systemd-system \
  --root /srv/elecanvs/project \
  --node /usr/bin/node \
  --cli /srv/elecanvs/packages/mcp-server/dist/cli.js \
  --token-file /etc/elecanvs-mcp/token.json \
  --apply
sudo systemctl daemon-reload
sudo systemctl enable --now elecanvs-mcp.service
sudo journalctl -u elecanvs-mcp.service -f
```

系统模板默认使用 `User=elecanvs` / `Group=elecanvs`。先创建该账户，或手工编辑 `/etc/systemd/system/elecanvs-mcp.service` 为已有低权限账户。项目根目录必须属于该账户，token 文件也必须可读（建议 `root:elecanvs` + `0600` 或 `elecanvs:elecanvs` + `0600`）。**不要用 root 运行 MCP 服务。** 系统服务目标仅允许 `/etc/systemd/system`（或其子目录）。

### launchd（macOS 用户代理）

```bash
node scripts/install-service.mjs \
  --manager launchd \
  --root "$HOME/project" \
  --node "$(command -v node)" \
  --cli "$PWD/packages/mcp-server/dist/cli.js" \
  --token-file "$HOME/.config/elecanvs-mcp/token.json" \
  --apply

launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/elecanvs-mcp.plist"
launchctl print "gui/$(id -u)/elecanvs-mcp"
curl http://127.0.0.1:7331/healthz
tail -f "$HOME/Library/Logs/Elecanvs/elecanvs-mcp.out.log"
tail -f "$HOME/Library/Logs/Elecanvs/elecanvs-mcp.err.log"
```

plist 默认写入 `~/Library/LaunchAgents`，仅允许该目录（或其子目录）作为目标。它在**用户登录后**运行，不是系统守护进程；退出登录后由 launchd 停止，重新登录后 `RunAtLoad` 启动。日志位置为 `~/Library/Logs/Elecanvs/elecanvs-mcp.{out,err}.log`，安装器只创建目录，不创建空日志文件。

## 3. 日志与健康检查

- 健康检查：`GET /healthz` 不需要 Bearer token；只返回名称、版本、传输与只读状态。
- MCP 端点：`POST http://127.0.0.1:7331/mcp`，需要 `Authorization: Bearer <currentToken>`。
- systemd：`journalctl --user -u elecanvs-mcp.service -f`（系统服务去掉 `--user`）；进程 stderr/stdout 都进入 journal。
- launchd：标准输出与标准错误分别写入上述 `.out.log` / `.err.log`。
- 安装器**不配置日志轮转**。systemd journal 通常由发行版统一轮转；launchd 文件需部署方配置轮转（例如定期压缩归档）。审计日志也不自动轮转。

服务默认绑定 `127.0.0.1:7331`。安装器只接受 `127.0.0.1`、`localhost`、`::1`，避免误暴露到公网。若需远程访问，请放在受认证的反向代理或 SSH 隧道之后。

## 4. 审计查询

所有非只读 MCP/CLI 操作沿用现有审批与 JSONL 审计（包括预览、拒绝和失败），只读工具不写审计。HTTP 的 401、429、413 与 token 文件不可用也会写入结构化 HTTP 审计记录。审计字段与审批语义见 [MCP_APPROVAL.md](MCP_APPROVAL.md)。

默认审计路径为：

```text
$XDG_STATE_HOME/elecanvs-mcp/audit-<root-sha256前12位>.jsonl
```

未设置 `XDG_STATE_HOME` 时为 `$HOME/.local/state/elecanvs-mcp/...`；服务账户的 HOME 必须与运行查询的账户一致，或显式传 `--file`。根目录按 realpath 哈希，路径拼写不同但指向同一目录时仍使用同一文件。可用 `ELECANVS_MCP_AUDIT_LOG` 固定路径。

```bash
# 最近 20 条
node packages/mcp-server/dist/cli.js audit --root "$HOME/project" --last 20

# 工具 + 结果过滤（decision: approved/denied/not-required/read-only/failed）
node packages/mcp-server/dist/cli.js audit --root "$HOME/project" \
  --tool elecanvs_apply_patch --outcome error --last 50

# requestId / 全文片段 / 时间范围
node packages/mcp-server/dist/cli.js audit --root "$HOME/project" \
  --request-id req-123 --contains HASH_MISMATCH
node packages/mcp-server/dist/cli.js audit --root "$HOME/project" \
  --since 2026-01-01T00:00:00Z --until 2026-01-02T00:00:00Z

# 汇总匹配记录
node packages/mcp-server/dist/cli.js audit --root "$HOME/project" --summary

# 非默认路径
node packages/mcp-server/dist/cli.js audit --root "$HOME/project" \
  --file /var/log/elecanvs-mcp/audit.jsonl --summary
```

输出为 JSON；过滤条件按 AND 组合，`--last` 在过滤后取末尾 N 条。流式扫描文件，但未限制 `--last` 时结果数组会随匹配记录增长；大日志建议加 `--last` 或使用 `--summary`。空行跳过，**损坏行会报出文件名与行号并退出 1**，不会静默丢弃审计证据。文件不存在或用法错误也退出 1。

## 5. Token 轮换

```bash
# 立即失效旧 token（默认宽限期 0 秒）
node packages/mcp-server/dist/cli.js rotate-token \
  --token-file "$HOME/.config/elecanvs-mcp/token.json"

# 旧 token 额外有效 5 分钟，供客户端切换
node packages/mcp-server/dist/cli.js rotate-token \
  --token-file "$HOME/.config/elecanvs-mcp/token.json" --grace-seconds 300
```

轮换使用 256 位随机 token，经同目录临时文件、`0600` 权限、fsync、原子 rename 完成；写入失败不会先截断旧文件。旧 token 只在 `previousTokenValidUntil` 前有效，过期后自动忽略；下一次轮换只保留**最近一代**旧 token，不会无限累积。并发轮换没有跨进程锁，应由单一管理员串行执行。损坏、缺失或被替换为符号链接的 token 文件会使 `/mcp` 请求 fail closed 返回 503，而不会降级为无认证；`/healthz` 仍可用。

也可用环境变量 `ELECANVS_MCP_TOKEN_FILE` 启动服务；`--token` 与 `--token-file`（含对应环境变量）互斥。静态 `ELECANVS_MCP_TOKEN` 保持向后兼容，但无法热轮换。

## 6. 停止与卸载

先停止服务，再使用安装器卸载（`--uninstall` 必须与 `--apply` 同用）：

```bash
# systemd --user
systemctl --user stop elecanvs-mcp.service
systemctl --user disable elecanvs-mcp.service
node scripts/install-service.mjs --manager systemd-user --uninstall --apply
systemctl --user daemon-reload

# launchd
launchctl bootout "gui/$(id -u)/elecanvs-mcp"
node scripts/install-service.mjs --manager launchd --uninstall --apply
```

系统服务对应 `sudo systemctl disable --now elecanvs-mcp.service`、`sudo node scripts/install-service.mjs --manager systemd-system --uninstall --apply` 与 `sudo systemctl daemon-reload`。

卸载只删除目标 unit/plist，**保留 token、项目、审计与日志**。它们含敏感信息，请按本地留存策略单独处理；安装器不删除 `~/Library/Logs/Elecanvs` 或 journal。

## 7. 限制与验证

- 模板不提供 TLS、公网监听、多租户、token 吊销列表或分布式配置；仅面向本机/受信网络。
- launchd 无内置日志大小限制；systemd 的 journal 保留策略由主机决定。
- 审计没有自动轮转/签名/防篡改；文件权限为 `0600`，但同一账户的管理员仍可修改。需要合规留存时请交给外部日志系统。
- 安装器验证目标目录后缀与符号链接，但不代替 systemd/launchd 的账户、权限和策略审查。
- 回归命令：

```bash
pnpm --filter @elecanvs/mcp-server test
pnpm --filter @elecanvs/mcp-server run test:stdio
pnpm --filter @elecanvs/mcp-server run test:http
pnpm --filter @elecanvs/mcp-server run typecheck
node --test scripts/install-service.test.mjs
node scripts/verify-docs.mjs
```

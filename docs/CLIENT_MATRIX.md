# 客户端认证矩阵：5 客户端 × 7 步剧本

本页回答两个不同问题，避免把「服务器协议可用」误报成「客户端 GUI 已集成」：

1. **协议层已自动验证**：`scripts/verify-client-matrix.mjs` 使用官方 `@modelcontextprotocol/sdk`，分别通过 stdio 与 Streamable HTTP 执行读图 → 诊断（ERC）→ 追踪 → 预览 → 写入 → 复核 → 导出，并逐步断言。
2. **客户端 GUI 未在本机实测**：本机未安装 Claude Code、Codex CLI、Cursor、Gemini CLI，也没有为 DeepSeek Harness 配置 Elecanvs MCP 连接。下面的配置片段是接入示例，不是客户端实测证书。

> 范围：本页不修改编辑器或 MCP 服务器实现；每次运行只把 `examples/10kv-secondary.elecanvs.json` 复制到独立临时目录，不修改仓库示例。

## 运行与证据

```bash
pnpm run build
node scripts/verify-client-matrix.mjs
# 等价的根脚本：
pnpm run verify:clients
# 自定义报告位置：
node scripts/verify-client-matrix.mjs --json /tmp/client-matrix.json --markdown /tmp/client-matrix.md
node --test scripts/verify-client-matrix.test.mjs
```

- 默认生成 [CLIENT_MATRIX.json](CLIENT_MATRIX.json)（完整机器可读证据），并更新本页「自动验证结果」区。
- 任一断言失败时退出码非 0，失败步骤与错误写入 JSON；不会把失败报告标成 PASS。
- HTTP 使用随机端口与随机 Bearer token，报告中不保存 token；KiCad 网表固定 `date=2026-01-01`，避免时间戳造成无关注释差异。
- 写入步骤只改临时副本的标题，携带 `expectedHash` / `expectedRevision`；预览步骤额外断言源文件哈希不变。

## 共同前提与鉴权

以下路径和命令均为示例，请替换：

- `/abs/path/to/elecanvs`：本仓库根目录。
- `/abs/path/to/drawings`：允许 MCP 服务器读写的图纸目录。建议使用专用目录，不要直接指向整个仓库。
- `ELECANVS_MCP_TOKEN`：至少 32 字节的高熵随机值。不要把真实 token 提交到 Git。

stdio 不经过网络，由客户端直接启动本地进程，无需 Bearer token。它仍受 `--root` 沙箱、符号链接逃逸检查、只读模式与写入审批策略约束。

Streamable HTTP 默认只绑定回环地址。先在一个终端启动：

```bash
export ELECANVS_MCP_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
node /abs/path/to/elecanvs/packages/mcp-server/dist/cli.js http \
  --host 127.0.0.1 --port 7331 \
  --root /abs/path/to/drawings \
  --token "$ELECANVS_MCP_TOKEN"
```

同一 token 必须出现在客户端启动环境中。`GET /healthz` 用于健康检查；MCP 业务端点为 `http://127.0.0.1:7331/mcp`，请求需带 `Authorization: Bearer <token>`。不要把 `/healthz` 当成 MCP 端点。

自动验证额外断言：无 token 与错误 token 的 MCP POST 均返回 **401**，健康检查返回 **200**。这只是 HTTP 入口认证，不等于客户端 UI 的认证交互已测试。

不要把 `127.0.0.1` 改成 `0.0.0.0` 来图方便；如需跨主机使用，应放在受 TLS 与访问控制保护的可信网关之后。本仓库的静态 Bearer token 也不是多用户授权系统。

## 1. Claude Code

配置位置：项目级 `.mcp.json`，或用户级 `~/.claude.json`。以下 STDIO 配置使用内置命令，无需全局安装：

```json
{
  "mcpServers": {
    "elecanvs": {
      "command": "node",
      "args": [
        "/abs/path/to/elecanvs/packages/mcp-server/dist/cli.js",
        "stdio",
        "--root",
        "/abs/path/to/drawings"
      ],
      "env": {
        "ELECANVS_MCP_APPROVAL_MODE": "off"
      }
    }
  }
}
```

HTTP 配置（`ELECANVS_MCP_TOKEN` 由启动 Claude Code 的 shell 提供）：

```json
{
  "mcpServers": {
    "elecanvs": {
      "type": "http",
      "url": "http://127.0.0.1:7331/mcp",
      "headers": {
        "Authorization": "Bearer ${ELECANVS_MCP_TOKEN}"
      }
    }
  }
}
```

说明：Claude Code 支持 `${VAR}` 环境变量展开。`ELECANVS_MCP_APPROVAL_MODE=off` 仅用于可丢弃的临时测试目录；真实图纸应使用 `destructive` 或 `required` 审批模式并配置审批文件/hook。

## 2. Codex CLI

配置位置：`~/.codex/config.toml`，或可信项目中的 `.codex/config.toml`。Codex 使用 **TOML**，不是 JSON。

STDIO：

```toml
[mcp_servers.elecanvs]
command = "node"
args = [
  "/abs/path/to/elecanvs/packages/mcp-server/dist/cli.js",
  "stdio",
  "--root",
  "/abs/path/to/drawings",
]
cwd = "/abs/path/to/elecanvs"

[mcp_servers.elecanvs.env]
ELECANVS_MCP_APPROVAL_MODE = "off"
```

HTTP（token 从环境变量读取，不把密钥写进配置文件）：

```toml
[mcp_servers.elecanvs]
url = "http://127.0.0.1:7331/mcp"
bearer_token_env_var = "ELECANVS_MCP_TOKEN"
startup_timeout_sec = 20
tool_timeout_sec = 60
```

也可用 CLI 添加：`codex mcp add elecanvs --env ELECANVS_MCP_APPROVAL_MODE=off -- node /abs/path/to/elecanvs/packages/mcp-server/dist/cli.js stdio --root /abs/path/to/drawings`。添加后用 `codex mcp list` 检查，在 TUI 中用 `/mcp` 查看连接。

## 3. Cursor

配置位置：全局 `~/.cursor/mcp.json` 或项目 `.cursor/mcp.json`。

STDIO：

```json
{
  "mcpServers": {
    "elecanvs": {
      "command": "node",
      "args": [
        "/abs/path/to/elecanvs/packages/mcp-server/dist/cli.js",
        "stdio",
        "--root",
        "/abs/path/to/drawings"
      ],
      "env": {
        "ELECANVS_MCP_APPROVAL_MODE": "off"
      }
    }
  }
}
```

HTTP：

```json
{
  "mcpServers": {
    "elecanvs": {
      "type": "streamable-http",
      "url": "http://127.0.0.1:7331/mcp",
      "headers": {
        "Authorization": "Bearer ${ELECANVS_MCP_TOKEN}"
      }
    }
  }
}
```

不同 Cursor 版本对 MCP 配置 schema 的校验可能不同；若 GUI 拒绝配置，应以其官方文档和本机版本提示为准。本仓库未执行该 GUI 验证。

## 4. DeepSeek Harness

DeepSeek Harness 通过 Cordis 插件配置 MCP 客户端，而不是使用 Claude Code 的 `.mcp.json`。把下列条目放入当前 profile 的 `cordis.yml`（典型位置 `~/.dsh/profiles/<profile>/cordis.yml`；以 `dsh --dump-config` 的实际合并结果为准）：

```yaml
- name: '@deepseek-ai/dsh-mcp-client'
  config:
    mcpServers:
      elecanvs-stdio:
        serverName: elecanvs-stdio
        transport: stdio
        command: node
        args:
          - /abs/path/to/elecanvs/packages/mcp-server/dist/cli.js
          - stdio
          - --root
          - /abs/path/to/drawings
        cwd: /abs/path/to/elecanvs
        env:
          ELECANVS_MCP_APPROVAL_MODE: 'off'
        failOnStartupError: false
```

HTTP：

```yaml
- name: '@deepseek-ai/dsh-mcp-client'
  config:
    mcpServers:
      elecanvs-http:
        serverName: elecanvs-http
        transport: streamable-http
        url: http://127.0.0.1:7331/mcp
        headers:
          Authorization: 'Bearer ${ELECANVS_MCP_TOKEN}'
        failOnStartupError: false
```

DSH 的工具名会变为 `mcp__<serverName>__<rawName>`，例如 `mcp__elecanvs-http__elecanvs_summary`。其环境变量过滤可能移除名称含 `TOKEN` 的变量；显式 `env` 可覆盖要转发的变量。修改 profile 后按 DSH 的配置加载流程重载，并确认插件已注册、服务器已连接。

> 本机虽然运行着 DeepSeek Harness，但 Elecanvs MCP 连接未配置、上述 YAML 未在客户端内加载；本页仍标为「未实测」。

## 5. Gemini CLI（通用 JSON 配置客户端）

配置位置：用户级 `~/.gemini/settings.json` 或项目级 `.gemini/settings.json`。

STDIO：

```json
{
  "mcpServers": {
    "elecanvs": {
      "command": "node",
      "args": [
        "/abs/path/to/elecanvs/packages/mcp-server/dist/cli.js",
        "stdio",
        "--root",
        "/abs/path/to/drawings"
      ],
      "env": {
        "ELECANVS_MCP_APPROVAL_MODE": "off"
      }
    }
  }
}
```

HTTP：

```json
{
  "mcpServers": {
    "elecanvs": {
      "httpUrl": "http://127.0.0.1:7331/mcp",
      "headers": {
        "Authorization": "Bearer $ELECANVS_MCP_TOKEN"
      }
    }
  }
}
```

Gemini CLI 的 HTTP MCP 字段是 `httpUrl`，不是 Claude Code / Cursor 的 `url`；环境变量使用 `$VAR`。它作为「通用 JSON 客户端」代表使用 JSON 配置的 MCP 主机，并不代表所有 JSON 客户端字段都相同。切换客户端时必须按各自 schema 改写。

## 七步剧本的断言内容

| 步骤 | MCP 调用                                       | 关键断言                                                     |
| ---- | ---------------------------------------------- | ------------------------------------------------------------ |
| 读图 | `elecanvs_summary` + `elecanvs_validate`       | schema 有效；设备/导线/网络非空；MCP 哈希与落盘 SHA-256 一致 |
| 诊断 | `elecanvs_erc`                                 | 0 error；保留示例预置 CT 接地 warning，防止空跑              |
| 追踪 | `elecanvs_trace +KM → S1`                      | 找到通路，且包含导线                                         |
| 预览 | `elecanvs_apply_patch(write:false)`            | 仅预览；1 项变更；源文件哈希不变                             |
| 写入 | `elecanvs_apply_patch(write:true)`             | 原子写入；新哈希与落盘一致；携带并发令牌                     |
| 复核 | `elecanvs_summary` + `elecanvs_erc` + 本地读回 | 标题已更新；哈希一致；ERC 计数不变                           |
| 导出 | `elecanvs_export` × 3                          | BOM、接线表、KiCad 网表文件存在；字节数/哈希/关键内容正确    |

## 自动验证结果

<!-- CLIENT_MATRIX_RESULTS_START -->

> 最近一次自动验证：2026-12-26T06:08:53.188Z；PASS（14/14 步通过）。
> 证据由 `node scripts/verify-client-matrix.mjs` 通过官方 MCP SDK 实际调用生成；不是五个客户端 GUI 的实测结果。

### 协议层：2 种传输 × 7 步

| 传输            | 读图 | 诊断 | 追踪 | 预览 | 写入 | 复核 | 导出 |
| --------------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| stdio           | ✅   | ✅   | ✅   | ✅   | ✅   | ✅   | ✅   |
| Streamable HTTP | ✅   | ✅   | ✅   | ✅   | ✅   | ✅   | ✅   |

### 客户端层：5 客户端 × 7 步

「协议 ✓」表示该客户端配置所依赖的 stdio / HTTP 协议路径已自动验证；「GUI —」表示该客户端未在本机安装并启动，不能宣称客户端集成已通过。

| 客户端                         | 读图           | 诊断           | 追踪           | 预览           | 写入           | 复核           | 导出           |
| ------------------------------ | -------------- | -------------- | -------------- | -------------- | -------------- | -------------- | -------------- |
| Claude Code                    | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — |
| Codex CLI                      | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — |
| Cursor                         | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — |
| DeepSeek Harness               | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — |
| Gemini CLI（通用 JSON 客户端） | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — | 协议 ✓ / GUI — |

### 每次运行的断言证据

#### stdio

- ✅ **读图**（49.3ms）：schema 有效；13 设备 / 15 导线 / 7 网络；SHA-256 c5bceed7d820…
- ✅ **诊断（ERC）**（3.5ms）：0 error / 1 warning / 0 info
- ✅ **追踪**（1.6ms）：+KM → S1 通路成立；1 根导线；端点 dev_pkm, dev_s1
- ✅ **预览（write:false）**（5.2ms）：应用 1 项变更；源文件哈希保持不变
- ✅ **写入（write:true）**（8.4ms）：原子写入成功；新 SHA-256 cd338e8bfc40…
- ✅ **复核（重读/哈希/ERC）**（2.6ms）：MCP 重读与落盘 SHA-256 一致；标题已更新；ERC 计数未变化
- ✅ **导出（BOM/接线表/KiCad 网表）**（20ms）：bom (655 B)；wirelist (1508 B)；kicad-netlist (8944 B)

#### Streamable HTTP

- 鉴权：healthz 200；缺失/错误 Bearer token 均 401
- ✅ **读图**（69.5ms）：schema 有效；13 设备 / 15 导线 / 7 网络；SHA-256 c5bceed7d820…
- ✅ **诊断（ERC）**（7.1ms）：0 error / 1 warning / 0 info
- ✅ **追踪**（5.7ms）：+KM → S1 通路成立；1 根导线；端点 dev_pkm, dev_s1
- ✅ **预览（write:false）**（9.3ms）：应用 1 项变更；源文件哈希保持不变
- ✅ **写入（write:true）**（11ms）：原子写入成功；新 SHA-256 cd338e8bfc40…
- ✅ **复核（重读/哈希/ERC）**（8.4ms）：MCP 重读与落盘 SHA-256 一致；标题已更新；ERC 计数未变化
- ✅ **导出（BOM/接线表/KiCad 网表）**（28.8ms）：bom (655 B)；wirelist (1508 B)；kicad-netlist (8944 B)

完整机器可读证据（含逐步状态、耗时、错误）见 [CLIENT_MATRIX.json](CLIENT_MATRIX.json)。

<!-- CLIENT_MATRIX_RESULTS_END -->

## 参考

- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Codex MCP](https://developers.openai.com/codex/mcp)
- [Cursor MCP](https://cursor.com/docs/context/mcp)
- [Gemini CLI MCP](https://geminicli.com/docs/tools/mcp-server/)
- [DeepSeek Harness MCP 客户端配置](https://github.com/deepseek-ai/dsh-mcp-client)
- 本仓库协议与工具契约见 [MCP.md](MCP.md)。

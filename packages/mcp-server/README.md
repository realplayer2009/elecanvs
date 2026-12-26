# @elecanvs/mcp-server

本地 MCP 服务器与 CLI，把 Elecanvs IR 的查询、校验、追踪、补丁、导入导出和端子排操作暴露为 22 个工具（11 只读 + 11 变更），另提供 15 个只读 resources 与 3 个参数化 prompts。所有路径均受 `root` 边界与 symlink 逃逸检查约束。

## 安装与构建

需要 Node.js ≥22.13、pnpm。在仓库根目录：

```sh
pnpm install
pnpm --filter @elecanvs/ir build
pnpm --filter @elecanvs/mcp-server build
pnpm --filter @elecanvs/mcp-server test
node packages/mcp-server/scripts/verify-stdio.mjs
```

## 三种入口

```sh
# stdio（默认；stdout 仅传输 MCP，日志写 stderr）
elecanvs-mcp --root /path/to/project
elecanvs-mcp stdio --read-only

# Streamable HTTP（默认仅绑定回环地址）
elecanvs-mcp http --port 7331 --token replace-me

# CLI（JSON 输出；操作失败 exit 1，用法错误 exit 2）
elecanvs-mcp cli summary examples/10kv-secondary.elecanvs.json
elecanvs-mcp cli create draft.elecanvs.json --template robot-cell
elecanvs-mcp cli patch draft.elecanvs.json --ops ops.json --write
```

## 一条命令生成客户端配置

```sh
# npm next 预发布可用后（需 Node.js ≥22.13）
npx -y @elecanvs/mcp-server@next init --client claude-code --root /path/to/project --print

# 本地源码构建后
node packages/mcp-server/dist/cli.js init --client claude-code --root ./examples --print
```

支持 `claude-code`、`codex-cli`、`cursor`、`deepseek-harness`、`gemini-cli` 和 `all`。默认只打印，不写文件；`--out <file>` 才写入，默认拒绝覆盖（`--force` 覆盖），`--out -` 打印。`--root` 会校验为已存在目录并转为绝对路径。加 `--http` 生成 Streamable HTTP 配置；`--token` 仅用于 HTTP，会把 token 明文嵌入输出。Codex 输出 TOML 片段，DeepSeek Harness 输出合并到 profile `cordis.yml` 的 YAML 片段，其余为 JSON。详见 [docs/MCP.md](../../docs/MCP.md#21-一条命令生成客户端配置)。

环境变量：`ELECANVS_MCP_ROOT`、`ELECANVS_MCP_READ_ONLY=1`、`ELECANVS_MCP_HOST`、`ELECANVS_MCP_PORT`、`ELECANVS_MCP_TOKEN`、`ELECANVS_MCP_MAX_BODY_BYTES`、`ELECANVS_MCP_RATE_LIMIT_REQUESTS`、`ELECANVS_MCP_RATE_LIMIT_WINDOW_MS`，以及下节的审批/审计变量。HTTP 健康检查为 `GET /healthz`，MCP 端点为 `POST /mcp`；默认请求体上限 1 MiB（超限 413），默认每 TCP 对端 120 次/60 秒（超限 429 + `Retry-After`）。

## 客户端配置

以下为手动配置示例；推荐先用 `init` 生成与当前安装路径匹配的配置。

stdio：

```json
{
  "mcpServers": {
    "elecanvs": {
      "command": "elecanvs-mcp",
      "args": ["stdio", "--root", "/path/to/project"]
    }
  }
}
```

HTTP：

```json
{
  "mcpServers": {
    "elecanvs": {
      "type": "http",
      "url": "http://127.0.0.1:7331/mcp",
      "headers": { "Authorization": "Bearer replace-me" }
    }
  }
}
```

## Resources / Prompts

stdio 与 Streamable HTTP 都支持 `resources/list`、`resources/read`、`prompts/list`、`prompts/get`。Resources 是固定 URI 的只读上下文，`--read-only` 不影响读取：

| URI                                      | 内容                                          |
| ---------------------------------------- | --------------------------------------------- |
| `elecanvs://templates`                   | 空白图、7 个领域模板与 3 个示例目录。         |
| `elecanvs://templates/10kv-feeder`       | 10 kV 馈线保护完整 IR。                       |
| `elecanvs://templates/vfd-cabinet`       | 变频伺服柜完整 IR。                           |
| `elecanvs://templates/robot-cell`        | 机器人工作站完整 IR。                         |
| `elecanvs://templates/protection-device` | 保护装置完整 IR。                             |
| `elecanvs://templates/inverter-drive`    | 变频器完整 IR。                               |
| `elecanvs://templates/servo-drive`       | 伺服驱动器完整 IR。                           |
| `elecanvs://templates/connector-harness` | 连接器线束完整 IR。                           |
| `elecanvs://examples`                    | `examples/` 真实文件索引。                    |
| `elecanvs://examples/10kv`               | `examples/10kv-secondary.elecanvs.json`。     |
| `elecanvs://examples/robotics`           | `examples/robotics-harness.elecanvs.json`。   |
| `elecanvs://examples/cabinet`            | `examples/cabinet-wiring.elecanvs.json`。     |
| `elecanvs://erc/rules`                   | `ERC_RULE_CATALOG` 规则表。                   |
| `elecanvs://erc/rule-packs`              | `10kv` / `robot` / `general-cabinet` 规则包。 |
| `elecanvs://tools`                       | 与 `tools/list` 同源的 22 工具速查。          |

所有 resource 均带 `name` / `description` / `mimeType`，正文为 JSON。模板、示例与 ERC 规则来自仓库现有事实源；示例发布包缺文件时回退到内置 IR 样本，不维护第二份数据。

| Prompt                  | 必填参数 | 可选参数                | 用途                                         |
| ----------------------- | -------- | ----------------------- | -------------------------------------------- |
| `create-feeder-diagram` | `path`   | `title`、`notes`        | 新建 10 kV 馈线图，校验并跑 ERC。            |
| `erc-review-and-fix`    | `path`   | `rulePack`、`goal`      | ERC 诊断、最小修复、预览后再确认写回。       |
| `terminal-wiring`       | `path`   | `strip`、`requirements` | 检查端子排并规划短接、桥接、孔位和编号变更。 |

```json
{ "jsonrpc": "2.0", "id": 1, "method": "resources/read", "params": { "uri": "elecanvs://tools" } }
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "prompts/get",
  "params": {
    "name": "erc-review-and-fix",
    "arguments": { "path": "a.elecanvs.json", "rulePack": "10kv", "goal": "清零 error" }
  }
}
```

未知 URI / prompt 返回 MCP `InvalidParams`（`-32602`）。Resources 只提供上下文，Prompts 只返回标准 `messages`，真正查询和变更仍调用 22 个 tools；资源可读不代表可以跳过 `write`、ERC 门禁或乐观并发检查。

### 工具与 CLI 命令

| 工具                                                             | CLI                                                              |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| `elecanvs_summary` / `validate` / `erc`                          | `summary` / `validate` / `erc`                                   |
| `elecanvs_trace` / `elecanvs_explain_device`                     | `trace` / `explain`                                              |
| `elecanvs_search_symbols` / `list_templates` / `list_documents`  | `symbols` / `templates` / `list`                                 |
| `elecanvs_create` / `elecanvs_apply_patch`                       | `create` / `patch`                                               |
| `elecanvs_export` / `elecanvs_import`                            | `export` / `import`                                              |
| `terminal_list` / `terminal_inspect` / `terminal_check`          | `terminal list` / `terminal inspect` / `terminal check`          |
| `terminal_shorting`                                              | `terminal shorting`                                              |
| `terminal_create` / `terminal_configure` / `terminal_append`     | `terminal create` / `terminal configure` / `terminal append`     |
| `terminal_bridge` / `terminal_auto_renumber` / `terminal_export` | `terminal bridge` / `terminal auto-renumber` / `terminal export` |

支持 `elecanvs-mcp cli --help` 查看完整参数。补丁、短接和端子变更默认 dry-run；`write=true` 才写入。端子导出不传 `outPath` 只返回内容，传入时也须 `write=true` 才落盘。

## 写操作审批与审计

非只读调用返回 `risk`：`preview`（不落盘）、`write`（创建/更新/导出）、`destructive`（覆盖、删除、清空）。MCP 静态 `destructiveHint` 表示工具可能达到的最高风险。

| 环境变量                      | 默认                | 说明                                                                           |
| ----------------------------- | ------------------- | ------------------------------------------------------------------------------ |
| `ELECANVS_MCP_APPROVAL`       | `off`               | `required` 审批所有写入；`destructive` 只审批破坏性写入                        |
| `ELECANVS_MCP_APPROVALS_FILE` | 未设置              | `version:1` + `grants[]` 本地授权文件，授权绑定 `requestId` 与写前 hash        |
| `ELECANVS_MCP_APPROVAL_HOOK`  | 未设置              | 可执行 hook：stdin 收审批请求，stdout 返回 `{approved,approvedBy}`；优先于文件 |
| `ELECANVS_MCP_AUDIT_LOG`      | root 外用户状态目录 | JSON Lines 审计（工具、路径、写前后 hash、风险、审批人、结果）                 |

开启审批但未配置文件或 hook 时启动失败；拒绝返回 `APPROVAL_REQUIRED` / `APPROVAL_DENIED`，文件 hash 不变。预览也会审计，只读模式不写 root。HTTP 413/429 在指定审计路径时同样记日志。

审批文件格式、hook 合同、审计字段与查询示例见 [docs/MCP_APPROVAL.md](../../docs/MCP_APPROVAL.md)。

## 安全说明

- 默认非只读，但补丁、短接和端子变更默认只预览；创建、写回和导出均需显式写参数。
- `--read-only` 拒绝全部 11 个变更入口；写入前可用 `expectedHash` / `expectedRevision` 做乐观并发检查。
- Patch 与端子变更写回前运行 ERC，存在 error 时默认拒绝；确认后可显式 `allowErcErrors=true`。
- JSON 文档使用同目录临时文件 + rename 原子写入，2 空格缩进并保留末尾换行。
- `--token` 仅保护 `/mcp`，`/healthz` 不鉴权；不要将 HTTP 服务暴露到不受信任网络。
- 模板、样本和符号库来自仓库内 `@elecanvs/ir` / `@elecanvs/symbols`，不会下载远程内容。

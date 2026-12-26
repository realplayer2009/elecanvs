# @elecanvs/mcp-server

本地 MCP 服务器与 CLI，把 Elecanvs IR 的查询、校验、追踪、补丁、导入导出和端子排校核暴露为 16 个工具。所有路径均受 `root` 边界与 symlink 逃逸检查约束。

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

环境变量：`ELECANVS_MCP_ROOT`、`ELECANVS_MCP_READ_ONLY=1`、`ELECANVS_MCP_HOST`、`ELECANVS_MCP_PORT`、`ELECANVS_MCP_TOKEN`。HTTP 健康检查为 `GET /healthz`，MCP 端点为 `POST /mcp`；请求体上限 5 MiB。

## 客户端配置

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

## 工具与 CLI 命令

| 工具 | CLI |
|---|---|
| `elecanvs_summary` / `validate` / `erc` | `summary` / `validate` / `erc` |
| `elecanvs_trace` / `elecanvs_explain_device` | `trace` / `explain` |
| `elecanvs_search_symbols` / `list_templates` / `list_documents` | `symbols` / `templates` / `list` |
| `elecanvs_create` / `elecanvs_apply_patch` | `create` / `patch` |
| `elecanvs_export` / `elecanvs_import` | `export` / `import` |
| `terminal_list` / `terminal_inspect` / `terminal_check` | `terminal list` / `terminal inspect` / `terminal check` |
| `terminal_shorting` | `terminal shorting` |

支持 `elecanvs-mcp cli --help` 查看完整参数。补丁默认 dry-run；`write=true` 才写入。导出、导入和短接写入必须显式提供 `outPath` 或 `write=true`。

## 安全说明

- 默认非只读，但补丁和短接操作默认只预览；创建、写回和导出均需显式写参数。
- `--read-only` 拒绝所有写入；写入前可用 `expectedHash` / `expectedRevision` 做乐观并发检查。
- Patch 写回前运行 ERC，存在 error 时默认拒绝；确认后可显式 `allowErcErrors=true`。
- JSON 文档使用同目录临时文件 + rename 原子写入，2 空格缩进并保留末尾换行。
- `--token` 仅保护 `/mcp`，`/healthz` 不鉴权；不要将 HTTP 服务暴露到不受信任网络。
- 模板、样本和符号库来自仓库内 `@elecanvs/ir` / `@elecanvs/symbols`，不会下载远程内容。

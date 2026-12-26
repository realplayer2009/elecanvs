# elecanvs 本地 MCP 服务器

`@elecanvs/mcp-server` 把 elecanvs 的电气 IR 能力暴露成 **Model Context Protocol** 工具，让任何支持 MCP 的 Agent（Claude Code、Codex、Cursor、DeepSeek Harness 等）都能读图、查线、跑 ERC、预览并写入 Patch、导出 BOM / 接线表。另提供 **resources**（模板、示例、ERC 规则与工具速查）和 **prompts**（新建、ERC 修复、端子接线工作流）。

- **本地自建**：默认只绑 `127.0.0.1`，数据不出本机。
- **三种驱动**：`stdio`（客户端拉起子进程）、`Streamable HTTP`（本机常驻服务）、`CLI`（脚本 / CI，JSON 输出）。
- **一套实现**：三种入口共用同一份 operations 与同一套安全规则。
- **只读优先**：Patch、端子短接与端子变更默认只预览；`write:true` 才落盘。

> 相关：[README](../README.md) · [Skills 套件](../skills/README.md) · [路线图](ROADMAP.md) · 包源码 [`packages/mcp-server`](../packages/mcp-server)

---

## 1. 安装与构建

要求 **Node.js ≥ 22.13**（pnpm 工作区）。

```bash
pnpm install
pnpm run build                       # 构建全部包（含 @elecanvs/mcp-server）
node packages/mcp-server/dist/cli.js --help
```

构建后也可以直接调用 bin 名 `elecanvs-mcp`（在 `packages/mcp-server` 内 `pnpm exec elecanvs-mcp`，或 `pnpm --filter @elecanvs/mcp-server link --global` 后全局可用）。下面为清晰起见都用 `node packages/mcp-server/dist/cli.js`。

所有 `path` 参数都是 **相对 `--root` 的路径**（也接受 root 内的绝对路径）。`--root` 省略时取环境变量 `ELECANVS_MCP_ROOT`，再缺省为进程当前目录。

---

## 2. 启动方式与一条命令接入

### 2.1 一条命令生成客户端配置

安装 npm `next` 预发布后（预发布尚未上传时请使用下方源码命令）：

```bash
npx -y @elecanvs/mcp-server@next init --client claude-code --root /abs/path/to/drawings --print

# 源码方式
pnpm install && pnpm run build
node packages/mcp-server/dist/cli.js init --client claude-code --root ./examples --print
```

`init` 默认输出五种客户端配置的 JSON 映射（`--client all` 可显式指定），**只写 stdout，不改用户 home 或客户端文件**。`--client` 可选 `claude-code`、`codex-cli`、`cursor`、`deepseek-harness`、`gemini-cli`、`all`。`--root` 必须是已存在的目录，会归一化为绝对路径；省略时为当前目录。stdio 配置使用当前安装的绝对 `dist/cli.js` 路径。

```bash
# 显式写单个客户端配置；已存在时拒绝覆盖，--force 才覆盖
node packages/mcp-server/dist/cli.js init --client cursor --print

# HTTP：默认 127.0.0.1:7331/mcp；token 可省略，由客户端环境变量提供
node packages/mcp-server/dist/cli.js init --client claude-code --http --out .mcp.json
```

`--out -` 等价于默认打印。`--token` 仅与 `--http` 一起使用，会把明文 token 嵌入输出，建议优先使用客户端环境变量。Codex 输出 TOML 片段（`~/.codex/config.toml`）；DeepSeek Harness 输出 YAML 插件片段（目标 profile 的 `cordis.yml`）；其余客户端输出对应 JSON。HTTP 配置仍要求先启动 `elecanvs-mcp http`。生成配置不等于客户端 GUI 已实测；协议矩阵见 [CLIENT_MATRIX.md](CLIENT_MATRIX.md)。

### 2.2 stdio（推荐，零端口）

### 2.1 stdio（推荐，零端口）

由 MCP 客户端把服务器作为子进程拉起，通过 stdin/stdout 交换协议消息（stdout 只走协议，日志走 stderr）。

```bash
node packages/mcp-server/dist/cli.js stdio --root /abs/path/to/drawings
node packages/mcp-server/dist/cli.js --root ./examples        # 等价：stdio 是默认模式
```

客户端配置（通用 `mcpServers` 结构）：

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
      ]
    }
  }
}
```

### 2.3 Streamable HTTP（本机常驻服务）

```bash
node packages/mcp-server/dist/cli.js http --host 127.0.0.1 --port 7331 --root ./examples
```

- MCP 端点：`POST http://127.0.0.1:7331/mcp`（无状态 Streamable HTTP，每个请求独立创建 server/transport）。
- 健康检查：`GET http://127.0.0.1:7331/healthz` → `{ ok, name, version, transport: "http", readOnly }`。
- 其他路径 404；`/mcp` 的非 POST 方法 405；请求体默认上限 1 MiB（`ELECANVS_MCP_MAX_BODY_BYTES` 可配置，超限 413 且服务继续运行）。
- 默认按 TCP 对端地址令牌桶限流 120 次/60 秒（反向代理后会看到代理地址）；`ELECANVS_MCP_RATE_LIMIT_REQUESTS` / `ELECANVS_MCP_RATE_LIMIT_WINDOW_MS` 可配置，超限 429 + `Retry-After`。`/healthz` 不计入限流。
- 鉴权：`--token <token>` 或环境变量 `ELECANVS_MCP_TOKEN` 设置后，`/mcp` 必须带 `Authorization: Bearer <token>`，否则 401。`/healthz` 不需要鉴权。
- 优雅关闭：`SIGINT` / `SIGTERM`。

客户端配置（Streamable HTTP）：

```json
{
  "mcpServers": {
    "elecanvs": {
      "type": "streamable-http",
      "url": "http://127.0.0.1:7331/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

> 字段名随客户端而异（有的用 `transport: "http"`）。以你所用客户端的 MCP 配置文档为准；URL 与 Bearer 头是通用的。

**DeepSeek Harness 的 MCP 客户端**（`@deepseek-ai/dsh-mcp-client`）示例 overlay：

```yaml
- insert:
    - id: elecanvs-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: elecanvs
        transport: streamable-http
        url: http://127.0.0.1:7331/mcp
        failOnStartupError: true
```

### 2.4 CLI（脚本 / CI）

```bash
node packages/mcp-server/dist/cli.js cli <command> [arguments] [--root <dir>] [--read-only]
```

stdout 输出格式化 JSON；成功退出码 `0`，操作失败（`valid:false`、`code` 存在、`ok:false`）为 `1`，用法错误为 `2`。完整命令见[第 5 节](#5-cli-命令)。

### 2.4 环境变量

| 变量                                | 作用                                | 默认                |
| ----------------------------------- | ----------------------------------- | ------------------- |
| `ELECANVS_MCP_ROOT`                 | 工作根目录（`--root` 优先）         | 进程当前目录        |
| `ELECANVS_MCP_HOST`                 | HTTP 监听地址（`--host` 优先）      | `127.0.0.1`         |
| `ELECANVS_MCP_PORT`                 | HTTP 端口（`--port` 优先）          | `7331`              |
| `ELECANVS_MCP_TOKEN`                | HTTP Bearer token（`--token` 优先） | 未设置（不鉴权）    |
| `ELECANVS_MCP_READ_ONLY`            | 设为 `1` 等同 `--read-only`         | 未设置              |
| `ELECANVS_MCP_MAX_BODY_BYTES`       | HTTP 请求体上限（正整数字节）       | `1048576`（1 MiB）  |
| `ELECANVS_MCP_RATE_LIMIT_REQUESTS`  | 每 TCP 对端令牌桶容量（正整数）     | `120`               |
| `ELECANVS_MCP_RATE_LIMIT_WINDOW_MS` | 令牌桶 refill 窗口（正整数毫秒）    | `60000`             |
| `ELECANVS_MCP_APPROVAL`             | `off` / `required` / `destructive`  | `off`               |
| `ELECANVS_MCP_APPROVALS_FILE`       | 本地审批记录 JSON 文件              | 未设置              |
| `ELECANVS_MCP_APPROVAL_HOOK`        | 可执行审批 hook（优先于审批文件）   | 未设置              |
| `ELECANVS_MCP_AUDIT_LOG`            | JSON Lines 审计日志路径             | root 外用户状态目录 |

---

## 3. 安全模型

| 机制           | 行为                                                                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **root 沙箱**  | 路径解析后必须仍在 `--root` 内；拒绝 `..` 越界，并沿最近的已存在祖先做 `realpath` 检查，防符号链接逃逸。越界返回 `PATH_OUTSIDE_ROOT`，不读不写。                                                                                       |
| **只读模式**   | `--read-only`（或 `ELECANVS_MCP_READ_ONLY=1`）：`elecanvs_create`、`elecanvs_apply_patch`、`elecanvs_export`（带 `outPath`）、`elecanvs_import`（带 `outPath`）及所有 `terminal_*` 写入一律拒绝，返回 `READ_ONLY`。                    |
| **默认不写**   | `elecanvs_apply_patch`、`terminal_shorting`、`terminal_create`、`terminal_configure`、`terminal_append`、`terminal_bridge`、`terminal_auto_renumber`、`terminal_export`（带 `outPath`）的 `write` 默认 `false`：只返回预览，磁盘不变。 |
| **证据门禁** | `write:true` 的 7 个写工具（`elecanvs_apply_patch` 与 6 个端子变更工具）校验参数里的设备 / 端子 / 导线 / 网络引用必须来自本连接此前成功返回的 evidence，否则返回 `isError:true` + `EVIDENCE_REFERENCE_MISSING`，不落盘；预览与只读不受影响。详见 [GUARDRAILS.md](GUARDRAILS.md)。 |
| **不覆盖**     | `elecanvs_create` 目标必须不存在；`elecanvs_export` / `elecanvs_import` 带 `outPath` 时默认不覆盖已存在文件，需 `overwrite:true`。                                                                                                     |
| **ERC 门禁**   | 写入前运行 ERC；存在 `error` 时默认拒绝写入（`ERC_ERRORS`），除非显式 `allowErcErrors:true`。                                                                                                                                          |
| **乐观并发**   | 可传 `expectedHash`（文件 SHA-256）与 `expectedRevision`（`metadata.revision`）；写入前重新读取并校验，不匹配返回 `HASH_CONFLICT` / `REVISION_CONFLICT`，不写。                                                                        |
| **原子写**     | 同目录临时文件 + rename；保留 2 空格缩进与末尾换行。                                                                                                                                                                                   |
| **写入审批**   | 可选 `required` / `destructive` 模式；审批绑定工具、完整参数、路径、风险与写前 hash。本地审批文件或可执行 hook 批准后写入；缺失/过期/执行失败均拒绝。详见 [MCP_APPROVAL.md](MCP_APPROVAL.md)。                                         |
| **审计日志**   | 所有非只读调用（含预览/拒绝/失败）追加 JSON Lines：工具、路径、写前后 hash、`write`、`risk`、审批决定/人、结果。默认位于 root 外用户状态目录；只读模式零 root 写入。                                                                   |
| **HTTP 收敛**  | 默认只绑回环地址；可加 Bearer token；请求体默认 1 MiB（413）；默认 120 次/60 秒令牌桶（429 + `Retry-After`）；`/healthz` 不泄露文档内容。                                                                                              |
| **错误不崩溃** | 工具执行失败返回 `isError:true` + 结构化 JSON（`code` / `message` / `suggestion` 等），服务器继续运行。                                                                                                                                |

> 这不是一套多租户鉴权系统：token 是单个共享密钥。不要把端口直接暴露到公网；远程访问请放在带 TLS 与访问控制的反向代理之后。审批记录与审计日志见 [MCP_APPROVAL.md](MCP_APPROVAL.md)；当前不实现 MCP elicitation，hook 可连接宿主审批 UI。

---

### 3.1 Resources / Prompts（stdio 与 HTTP 均可用）

Resources 是按需读取的上下文，不执行写操作，也不受 `--read-only` 限制。所有 URI 都是固定的 `elecanvs://` 命名空间，不把用户输入拼成文件路径；示例只读仓库 `examples/` 下的三个固定文件，发布包缺文件时回退到同源的内置 IR 样本。`elecanvs://tools` 与 `tools/list` 共用 `TOOL_REFERENCE`，模板与 ERC 资源分别复用 `@elecanvs/ir` 的模板、`ERC_RULE_CATALOG`、`RULE_PACKS`。

| URI                                      | 内容                                                          |
| ---------------------------------------- | ------------------------------------------------------------- |
| `elecanvs://templates`                   | 空白图、7 个领域模板与 3 个内置示例的目录和统计。             |
| `elecanvs://templates/10kv-feeder`       | 10 kV 馈线保护完整 IR。                                       |
| `elecanvs://templates/vfd-cabinet`       | 变频伺服柜完整 IR。                                           |
| `elecanvs://templates/robot-cell`        | 机器人工作站完整 IR。                                         |
| `elecanvs://templates/protection-device` | 保护装置完整 IR（`DOMAIN_TEMPLATES` 同源）。                  |
| `elecanvs://templates/inverter-drive`    | 变频器完整 IR（`DOMAIN_TEMPLATES` 同源）。                    |
| `elecanvs://templates/servo-drive`       | 伺服驱动器完整 IR（`DOMAIN_TEMPLATES` 同源）。                |
| `elecanvs://templates/connector-harness` | 连接器线束完整 IR（`DOMAIN_TEMPLATES` 同源）。                |
| `elecanvs://examples`                    | `examples/` 真实示例文件索引与对应 resource URI。             |
| `elecanvs://examples/10kv`               | `examples/10kv-secondary.elecanvs.json` 完整 IR。             |
| `elecanvs://examples/robotics`           | `examples/robotics-harness.elecanvs.json` 完整 IR。           |
| `elecanvs://examples/cabinet`            | `examples/cabinet-wiring.elecanvs.json` 完整 IR。             |
| `elecanvs://erc/rules`                   | ERC 稳定规则 id、问题码、默认严重级别和说明。                 |
| `elecanvs://erc/rule-packs`              | `10kv` / `robot` / `general-cabinet` 规则包配置。             |
| `elecanvs://tools`                       | 22 个工具的名称、分类、只读标记与简述，与 `tools/list` 同源。 |

每条 resource 都有 `name` / `description` / `mimeType`；正文为 `application/json`。协议调用示例：

```json
{ "jsonrpc": "2.0", "id": 1, "method": "resources/list", "params": {} }
{ "jsonrpc": "2.0", "id": 2, "method": "resources/read", "params": { "uri": "elecanvs://erc/rules" } }
```

Prompts 返回标准 `messages`，只指导后续工具调用，不自行读写文件；三个 prompt 都接受参数：

| Prompt                  | 必填参数 | 可选参数                | 用途                                                               |
| ----------------------- | -------- | ----------------------- | ------------------------------------------------------------------ |
| `create-feeder-diagram` | `path`   | `title`、`notes`        | 复用 10 kV 模板创建，运行 validate / ERC，报告路径、统计和 hash。  |
| `erc-review-and-fix`    | `path`   | `rulePack`、`goal`      | 读取规则表，最小修复，`write=false` 预览，确认后用最新 hash 写入。 |
| `terminal-wiring`       | `path`   | `strip`、`requirements` | 检查端子排，规划短接/桥接/孔位变更，全部先预览再确认写回。         |

```json
{ "jsonrpc": "2.0", "id": 3, "method": "prompts/list", "params": {} }
{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "prompts/get",
  "params": {
    "name": "create-feeder-diagram",
    "arguments": { "path": "drawings/new.elecanvs.json", "title": "101 馈线", "notes": "CT 600/5" }
  }
}
```

未知 resource URI 或 prompt 名返回 MCP `InvalidParams`（`-32602`），例如 `Resource elecanvs://missing not found`、`Prompt missing not found`；缺少必填 prompt 参数也会返回参数错误。资源与工具的关系是：**resources 提供事实上下文，prompts 提供流程，tools 执行实际查询和变更**。不要用资源正文代替 `elecanvs_apply_patch` 或端子写工具，也不要因资源可读就跳过 `write`、ERC 与并发守卫。

---

## 4. 工具参考（22 个）

所有工具返回 JSON（`content[0].text` 为 JSON 字符串，同时提供 `structuredContent`）。失败时 `isError:true`。只读工具标注 `readOnlyHint:true`。

### 4.1 读图与诊断（8）

| 工具                      | 输入                                     | 返回 / 说明                                                                                                                                                                                                                                                  |
| ------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `elecanvs_summary`        | `{ path }`                               | `summarizeDocument` 摘要 + `hash` + `revision`：标题、domain、standard、设备/导线/网络/线束计数、设备列表（id、位号、名称、symbolId、端口数、已连端口数）等。                                                                                                |
| `elecanvs_validate`       | `{ path }`                               | `{ valid, issues }`。schema 不合法时同样正常返回（不抛错）；文件不是 JSON 时 `valid:false` 且 issue 为 `INVALID_JSON`。                                                                                                                                      |
| `elecanvs_erc`            | `{ path }`                               | `{ errors, warnings, infos, total, issues }`（前三个是分组数组，`total` 是总数）。                                                                                                                                                                           |
| `elecanvs_trace`          | `{ path, from, port?, to? }`             | 无 `to`：`{ found:true, ...traceConnectedComponent(doc, from, port?) }`；有 `to`：`{ found:true, ...tracePath(doc, from, to) }`，无通路时 `{ found:false, summary }`。`from` / `to` 可传设备 id 或位号。                                                     |
| `elecanvs_explain_device` | `{ path, device }`                       | `{ text }`：该设备 / 母线的端口连接、短接、跨页与导线关系的文字解释。                                                                                                                                                                                        |
| `elecanvs_search_symbols` | `{ query?, category?, domain?, limit? }` | `{ total, hits }`。`domain` 可 `power-secondary` / `robotics-harness` / `hybrid` / `all`；`limit` 1–50，默认 20。每条命中只返回摘要（id、name、nameEn、category、standard、description、score、matchedFields、portCount）。搜索范围 = 内置 105 + 扩展包 50。 |
| `elecanvs_list_templates` | `{}`                                     | `{ templates:[{ key, title, description, stats }] }`。`key`：`blank`、`10kv-feeder`、`vfd-cabinet`、`robot-cell`、`sample-10kv`、`sample-robotics`、`sample-cabinet`。                                                                                       |
| `elecanvs_list_documents` | `{ dir? }`                               | 递归列出 `*.elecanvs.json`（跳过 `node_modules` / `.git` / `dist`，跳过符号链接，最多 500 条并置 `truncated:true`）；每项 `{ path, title?, deviceCount?, modifiedAt, error? }`。                                                                             |

### 4.2 变更与交付（4）

| 工具                   | 输入                                                                       | 返回 / 说明                                                                                                                                                                                                                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `elecanvs_create`      | `{ outPath, template?, title? }`                                           | 从模板或内置样本创建新文档（`template` 默认 `blank`），`outPath` 必须不存在。返回 `{ outPath, title, ...统计, valid:true, hash, written:true }`。                                                                                                                                                              |
| `elecanvs_apply_patch` | `{ path, ops, write?, expectedHash?, expectedRevision?, allowErcErrors? }` | 见下方「Patch 语义」。                                                                                                                                                                                                                                                                                         |
| `elecanvs_export`      | `{ path, format, outPath?, overwrite?, date?, source?, tool? }`            | `format`：`bom` / `wirelist` / `wireviz` / `dxf` / `kicad-netlist`。无 `outPath` → `{ format, content }`；有 `outPath` → 写文件并返回 `{ format, outPath, bytes, hash }`。`date` / `source` / `tool` 可选，用于让 KiCad 网表可复现。                                                                           |
| `elecanvs_import`      | `{ format, inputPath, files?, outPath?, title?, scale?, overwrite? }`      | `format`：`kicad` / `wireviz` / `qet`。KiCad 多文件可传 `files`（多个 `.kicad_sch`）。无 `outPath` → `{ format, document, valid, summary, erc, warnings }`；有 `outPath` → 校验通过才写，返回 `{ format, outPath, summary, valid, erc, written:true, hash, warnings }`；校验失败返回 `IMPORT_INVALID` 且不写。 |

**Patch 语义**（`elecanvs_apply_patch`）

1. 读取并校验文档 → `applyPatchAtomic(doc, ops)`。ops 不是数组 → `INVALID_ARGUMENT`。
2. 有错误时返回 `{ applied:0, written:false, code:"PATCH_FAILED", errors, issues, diff }`，磁盘不变。
3. `write` 不为 `true`：返回 `{ applied, written:false, diff, erc:{ errors, warnings, total } }`——**纯预览**。
4. `write:true`：新文档有 ERC error 且未 `allowErcErrors:true` → `{ code:"ERC_ERRORS", written:false, applied:0, erc, errors }`。
5. 重新读取文件校验 `expectedHash` / `expectedRevision`，原子写入，返回 `{ applied, written:true, hash, revision, diff, erc }`。

`diff` 是 `diffDocuments(before, after)` 的结果。写入成功后文件 hash 变化；后续调用应使用新的 hash。

### 4.3 端子排（10）

| 工具                     | 输入                                                                                                                                                                                                           | 返回 / 说明                                                                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `terminal_list`          | `{ path }`                                                                                                                                                                                                     | `{ strips:[{ deviceId, tag, name, spec?, location?, totalUnits, usedUnits, spareUnits, bridgeCount, shortingGroupCount }] }`。                                                                                      |
| `terminal_inspect`       | `{ path, strip }`                                                                                                                                                                                              | 端子排详情（孔位、接线、短接组与桥）。`strip` 可传设备 id 或位号；未找到 → `STRIP_NOT_FOUND`。                                                                                                                      |
| `terminal_check`         | `{ path, strip? }`                                                                                                                                                                                             | 端子专项校核，返回 `{ errors, warnings, infos, total, issues }`（省略 `strip` 则检查全部端子排）。                                                                                                                  |
| `terminal_shorting`      | `{ path, strip, action?, groups?, text?, groupIds?, units?, side?, kind?, label?, write?, expectedHash?, expectedRevision?, allowErcErrors? }`                                                                 | 见下方「短接语义」。                                                                                                                                                                                                |
| `terminal_create`        | `{ path, tag, name?, location?, unitCount?, spec?, x?, y?, write?, expectedHash?, expectedRevision?, allowErcErrors? }`                                                                                        | 新建独立端子排；`unitCount` 1–64（默认 4）；`spec` 为型号文本。默认预览，`write:true` 才追加设备。                                                                                                                  |
| `terminal_configure`     | `{ path, strip, unitCount?, unitPitch?, fontSize?, inCount?, outCount?, orientation?, numberStart?, numberPrefix?, numberStep?, kind?, shorting?, write?, expectedHash?, expectedRevision?, allowErcErrors? }` | 配置数量、节距、字体、双侧孔位、方向、编号和可选短接组。`unitCount` 1–128、`unitPitch` 20–500、`fontSize` 8–48、`inCount/outCount` 1–4；`kind` 仅 `feed_through/test/ground`。返回 `spec`、端子排详情与 `written`。 |
| `terminal_append`        | `{ path, strip, count?, kind?, write?, expectedHash?, expectedRevision?, allowErcErrors? }`                                                                                                                    | 向既有端子排追加 1–32 个端子；`kind` 使用完整 `TerminalKind`。默认预览，返回 `totalUnits`。                                                                                                                         |
| `terminal_bridge`        | `{ path, strip, fromPortId, toPortId, action?, kind?, label?, write?, expectedHash?, expectedRevision?, allowErcErrors? }`                                                                                     | 单对柜外桥接；`action` 为 `add`（默认）或 `remove`；端口 id 必须来自 `terminal_inspect` 的真实结果。默认预览。                                                                                                      |
| `terminal_auto_renumber` | `{ path, strip, write?, expectedHash?, expectedRevision?, allowErcErrors? }`                                                                                                                                   | 按当前编号规格顺序重编号，同步维护桥与引用；默认预览，返回更新后的端子排与 `spec`。                                                                                                                                 |
| `terminal_export`        | `{ path, strip, format?, outPath?, overwrite?, write?, expectedHash?, expectedRevision?, allowErcErrors? }`                                                                                                    | 端子排 SVG / HTML / CSV / Markdown；`format` 默认 `svg`。不传 `outPath` 直接返回 `content`；传 `outPath` 仍需 `write:true` 才落盘，覆盖需 `overwrite:true`。                                                        |

**端子变更语义**：上述 6 个新工具复用 `@elecanvs/terminal-plugin` 的创建、配置、追加、桥接、重编号和渲染引擎，与 dsh 的 `terminal_*` 共用同一份 IR 转换逻辑。所有写工具标注 `readOnlyHint:false`，但默认只返回预览；`write:true` 前同样执行 ERC 门禁与 `expectedHash` / `expectedRevision` 乐观并发校验，并原子写入。`terminal_configure` 的可选 `shorting` 使用与 `terminal_shorting.groups` 相同的结构，例如 `[{"units":["1","2"],"side":"internal"}]`；编号调整后，短接位号必须引用重编号后的值。

MCP 端子调用示例（先预览，确认后写入）：

```json
{
  "path": "drawings/panel.elecanvs.json",
  "tag": "X9",
  "unitCount": 6,
  "write": false
}
```

```json
{
  "path": "drawings/panel.elecanvs.json",
  "strip": "X9",
  "unitPitch": 80,
  "numberStart": 10,
  "write": true,
  "expectedRevision": "v0.1"
}
```

**短接语义**（`terminal_shorting`）

- `action`：`set`（默认，替换插件管理的内部短接片）、`add`（增量合并）、`remove`（按 `groupIds` / `units` / `text` 取消）、`clear`（只清空插件管理的内部短接片，保留其他桥）。
- 新短接组三种写法：`groups: [{ units: ["3","4","5"], side?, kind?, label? }]`；`text: "3 4 5; 20 21 22"` 或 `"3-5, 20-22"`；或 `groups` + `text` 混用。
- `side`：`internal`（默认，柜内侧 `shorting_bar`）/ `external`；`kind`：`jumper` / `shorting_bar`。同一侧同一端子只能属于一个短接组。
- `write` 默认 `false`：只返回预览（`ok:true, action, changed, written:false, shortingGroups, bridgeCount, shortingGroupCount, addedBridgeCount, removedBridgeCount, preservedBridgeCount, deletionScope, message`）；`write:true` 时先过 ERC 门禁与并发校验，再原子写入，并返回 `hash` / `revision`。
- 非法参数 / 未知端子 / 组冲突 → `{ ok:false, code:"SHORTING_INVALID", message, errors?, suggestion? }`；端子排不存在 → `STRIP_NOT_FOUND`；ERC error → `ERC_ERRORS`。

> **MCP 端子能力边界**：MCP 已提供查询、校核、短接以及创建 / 配置 / 追加 / 桥接 / 重编号 / 导出共 10 个端子工具。涉及端子结构时优先使用这些专用工具，不要手拼 IR bridges；复杂多页或编辑器交互仍可使用 dsh / 编辑器。

---

## 5. CLI 命令

前缀：`node packages/mcp-server/dist/cli.js cli`，全部命令都接受 `--root <dir>`、`--read-only`。

| 命令                                                                                                                                                                                                                                                 | 示例                                                                                    | 说明                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------- |
| `init [--client <client>\|all] [--root <dir>] [--http] [--token <token>] [--out <file>\|-] [--force]`                                                                                                                                                | `cli init --client claude-code --print`                                                 | 生成客户端配置；默认只打印 |
| `summary <path>`                                                                                                                                                                                                                                     | `cli summary examples/10kv-secondary.elecanvs.json`                                     | 摘要 + hash                |
| `validate <path>`                                                                                                                                                                                                                                    | `cli validate examples/cabinet-wiring.elecanvs.json`                                    | 校验                       |
| `erc <path>`                                                                                                                                                                                                                                         | `cli erc examples/10kv-secondary.elecanvs.json`                                         | ERC                        |
| `explain <path> <device>`                                                                                                                                                                                                                            | `cli explain examples/cabinet-wiring.elecanvs.json X1`                                  | 设备解释                   |
| `trace <path> --from <ref> [--port <id>] [--to <ref>]`                                                                                                                                                                                               | `cli trace examples/robotics-harness.elecanvs.json --from K1 --to M1`                   | 追踪 / 找通路              |
| `symbols [query] [--limit n]`                                                                                                                                                                                                                        | `cli symbols 断路器 --limit 5`                                                          | 符号搜索                   |
| `templates`                                                                                                                                                                                                                                          | `cli templates`                                                                         | 模板列表                   |
| `list [dir]`                                                                                                                                                                                                                                         | `cli list examples`                                                                     | 列出 `*.elecanvs.json`     |
| `create <outPath> [--template <key>] [--title <text>]`                                                                                                                                                                                               | `cli create out/my.elecanvs.json --template robot-cell`                                 | 新建（不覆盖）             |
| `patch <path> --ops <ops.json> [--write] [--expected-hash <h>] [--expected-revision <r>] [--allow-erc-errors]`                                                                                                                                       | `cli patch examples/x.elecanvs.json --ops ops.json`                                     | 预览；加 `--write` 落盘    |
| `export <path> <format> [--out <file>] [--overwrite]`                                                                                                                                                                                                | `cli export examples/x.elecanvs.json bom --out out/bom.csv`                             | 导出 5 种格式              |
| `import <format> <inputPath> [--out <file>] [--title <t>] [--scale <n>] [--overwrite]`                                                                                                                                                               | `cli import kicad board.kicad_sch --out out/board.elecanvs.json`                        | 导入 kicad / wireviz / qet |
| `terminal list <path>`                                                                                                                                                                                                                               | `cli terminal list examples/cabinet-wiring.elecanvs.json`                               | 端子排列表                 |
| `terminal inspect <path> <strip>`                                                                                                                                                                                                                    | `cli terminal inspect examples/cabinet-wiring.elecanvs.json X1`                         | 端子排详情                 |
| `terminal check <path> [strip]`                                                                                                                                                                                                                      | `cli terminal check examples/cabinet-wiring.elecanvs.json`                              | 端子校核                   |
| `terminal shorting <path> <strip> [--action set\|add\|remove\|clear] [--text "..."] [--units 1,2,3] [--group-ids id1,id2] [--write] [--allow-erc-errors]`                                                                                            | `cli terminal shorting examples/cabinet-wiring.elecanvs.json X1 --text "1-2" --write`   | 短接预览 / 写入            |
| `terminal create <path> --tag <tag> [--name t] [--location t] [--count n] [--spec <text>] [--write]`                                                                                                                                                 | `cli terminal create examples/cabinet-wiring.elecanvs.json --tag X9 --count 6`          | 新建端子排预览             |
| `terminal configure <path> <strip> [--count n] [--pitch n] [--font-size n] [--in-count n] [--out-count n] [--orientation vertical\|horizontal] [--number-start n] [--number-prefix t] [--number-step n] [--kind kind] [--shorting <json>] [--write]` | `cli terminal configure examples/cabinet-wiring.elecanvs.json X9 --pitch 80`            | 端子排配置预览             |
| `terminal append <path> <strip> [--count n] [--kind kind] [--write]`                                                                                                                                                                                 | `cli terminal append examples/cabinet-wiring.elecanvs.json X9 --count 2 --write`        | 追加端子                   |
| `terminal bridge <path> <strip> <fromPortId> <toPortId> [--action add\|remove] [--kind jumper\|shorting_bar] [--label t] [--write]`                                                                                                                  | `cli terminal bridge examples/cabinet-wiring.elecanvs.json X9 5R 6R --write`            | 单对桥接                   |
| `terminal auto-renumber <path> <strip> [--write]`                                                                                                                                                                                                    | `cli terminal auto-renumber examples/cabinet-wiring.elecanvs.json X9`                   | 自动重编号预览             |
| `terminal export <path> <strip> [svg\|html\|csv\|markdown] [--out file] [--overwrite] [--write]`                                                                                                                                                     | `cli terminal export examples/cabinet-wiring.elecanvs.json X9 svg --out X9.svg --write` | 端子排渲染 / 导出          |

`patch` 的 `--ops` 指向一个 JSON 数组文件（`PatchOperation[]`）。CLI 下 `--ops` 文件路径相对当前进程 cwd，不是 `--root`；文档 `path` 仍相对 `--root`。

---

## 6. 错误码

| code                                                                                                              | 含义                                                  | 下一步                                                                |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------- |
| `PATH_OUTSIDE_ROOT`                                                                                               | 路径越出 `--root`（含符号链接逃逸）                   | 改用 root 内相对路径                                                  |
| `INVALID_PATH` / `NOT_A_FILE` / `DIRECTORY_NOT_FOUND`                                                             | 路径为空 / 不是普通文件 / 目录不存在                  | 检查参数                                                              |
| `FILE_NOT_FOUND`                                                                                                  | 文档不存在                                            | 用 `elecanvs_list_documents` 找文件                                   |
| `FILE_EXISTS`                                                                                                     | 目标已存在（create / export / import 未 `overwrite`） | 换路径或 `overwrite:true`                                             |
| `READ_ONLY`                                                                                                       | 只读模式拒绝写入                                      | 去掉 `--read-only` / 设置写入权限                                     |
| `INVALID_JSON` / `INVALID_DOCUMENT`                                                                               | 文件不是 JSON / 不是合法 IR                           | 用 `elecanvs_validate` 看 issues                                      |
| `PATCH_FAILED`                                                                                                    | 原子 Patch 失败，已回滚                               | 读 `issues[]` 的 `opIndex` / `code` / `message` / `suggestion` 修 ops |
| `ERC_ERRORS`                                                                                                      | 写入会产生 ERC error                                  | 修 ops；确需保留时 `allowErcErrors:true`                              |
| `HASH_CONFLICT` / `REVISION_CONFLICT`                                                                             | 文件在你读取后被改动                                  | 重新 `summary` 取新 hash / revision 再重试                            |
| `IMPORT_INVALID`                                                                                                  | 导入结果未通过校验，未写入                            | 看 `issues`；调整 `scale` 或源文件                                    |
| `STRIP_NOT_FOUND` / `SHORTING_INVALID`                                                                            | 端子排不存在 / 短接参数不合法                         | 先 `terminal_inspect`；看 `errors`                                    |
| `TERMINAL_INVALID` / `BRIDGE_INVALID`                                                                             | 端子数量、位号或类型无效 / 桥接端口无效               | 检查数量范围；用 `terminal_inspect` 的真实端口 id                     |
| `SAME_TARGET`                                                                                                     | 端子导出试图覆盖源 IR                                 | 换一个输出路径                                                        |
| `INVALID_ARGUMENT` / `OPERATION_FAILED`                                                                           | 参数错误 / 未预期失败                                 | 看 `message`                                                          |
| HTTP：`UNAUTHORIZED` / `PAYLOAD_TOO_LARGE` / `INVALID_JSON` / `NOT_FOUND` / `METHOD_NOT_ALLOWED` / `RATE_LIMITED` | 401 / 413 / 400 / 404 / 405 / 429                     | 检查 token、请求体、端点与 `Retry-After`                              |

---

## 7. 一次完整的 AI 工作流

```text
0. resources/read elecanvs://examples/10kv             → 获取同源示例上下文（需要时）
1. elecanvs_list_documents { dir: "." }                → 找到 examples/10kv-secondary.elecanvs.json
2. elecanvs_summary { path }                            → 13 设备 / 15 导线 / 7 网络，hash=…
3. elecanvs_erc { path }                                → 告警清单与规则码
4. elecanvs_trace { path, from: "CT1", to: "…" }        → 定位通路 / 无通路
5. elecanvs_apply_patch { path, ops: [...], write:false } → applied=N, written=false, diff
6. elecanvs_apply_patch { path, ops: [...], write:true, expectedHash: "…" }
                                                        → written=true, 新 hash
7. elecanvs_erc { path }                                → 复核
8. elecanvs_export { path, format: "wirelist", outPath: "out/wirelist.csv" } → 交付
```

对应的 CLI 演练（在仓库根）：

```bash
node packages/mcp-server/dist/cli.js cli summary examples/10kv-secondary.elecanvs.json
node packages/mcp-server/dist/cli.js cli erc examples/10kv-secondary.elecanvs.json
node packages/mcp-server/dist/cli.js cli terminal list examples/cabinet-wiring.elecanvs.json
node packages/mcp-server/dist/cli.js cli terminal inspect examples/cabinet-wiring.elecanvs.json X1
node packages/mcp-server/dist/cli.js cli export examples/cabinet-wiring.elecanvs.json bom
```

AI 应该怎么选工具、怎么构造 ops、出错怎么办：见 [`skills/elecanvs/SKILL.md`](../skills/elecanvs/SKILL.md) 与 [`skills/elecanvs/references/tools.md`](../skills/elecanvs/references/tools.md)。

---

## 8. 与 dsh 插件的差异

| 能力                     | MCP v1                                                                                    | dsh 插件                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 读图 / ERC / 追踪 / 解释 | ✅ 8 个只读工具                                                                           | ✅ `elecanvs_summary` / `erc` / `trace` / `explain_device` 等 |
| Patch 预览 + 写入        | ✅ `write` 默认 false；ERC 门禁；hash / revision 乐观并发                                 | ✅ 同样语义 + 宿主写审批（`WriteGateway`）                    |
| 导出                     | ✅ 5 种格式（文本或文件）                                                                 | ✅ 5 个独立 `export_*` 工具                                   |
| 导入                     | ✅ kicad / wireviz / qet（单工具）                                                        | ✅ 3 个独立 `import_*` 工具                                   |
| 端子排                   | ✅ 10 个 `terminal_*`（查询 / 校核 / 短接 / 创建 / 配置 / 追加 / 桥 / 自动重排号 / 导出） | ✅ 同名 10 个 `terminal_*`                                    |
| 编辑器侧栏桥接           | ❌                                                                                        | ✅                                                            |
| 写入审批                 | ✅ 可选本地审批文件 / hook + 审计日志                                                     | ✅ DSH 宿主审批卡 / 工作流守卫                                |
| 工作流编排提示词         | ✅ 3 个参数化 prompts + 客户端 / Skills                                                   | ✅ 内置提示词、`planWorkflow`、运行时守卫                     |

两者可以同时挂载：dsh 用插件获得审批与侧栏，其他客户端用 MCP 获得同样的 IR 能力。

---

## 9. 已知限制

- `elecanvs_export` 不生成端子接线卡；MCP 端子排渲染使用 `terminal_export`。
- HTTP 无状态、单 token，无用户体系；审批记录与速率限制已支持，但不替代 TLS 反向代理和部署方日志轮转。
- 尚未实现 MCP elicitation、Unix socket 与 stdio 代理；本机优先使用现有 stdio 传输即可避免开放 TCP 端口。
- 文件监听 / 热重载：无。并发冲突靠 `expectedHash` / `expectedRevision`。
- `elecanvs_list_documents` 只列 `*.elecanvs.json`，不列 `.elecanvs` 项目包。
- `elecanvs_import` 的 `kicad` 单文件或多文件（`files`）以 `@elecanvs/importers` 的能力为准；已知边界见 [KICAD_INTEROP.md](KICAD_INTEROP.md)。

---

## 10. 测试

```bash
pnpm --filter @elecanvs/mcp-server build
pnpm --filter @elecanvs/mcp-server typecheck
pnpm --filter @elecanvs/mcp-server test
```

测试覆盖 operations（路径越界、只读、Patch 预览 / 写入 / 冲突、ERC 门禁、模板、导出、端子短接及 6 个端子变更工具的预览 / 写入 / 失败 / 并发路径）、MCP 协议（InMemoryTransport 的 `listTools` 22 个工具、固定名称集合与 `callTool`；resources 列表 / 读取、prompts 列表 / 获取、未知 URI / prompt 错误）、HTTP（真实端口 + SDK Streamable HTTP 客户端、`/healthz`、401、413、429、`Retry-After`，以及同样的 resources / prompts 调用）、审批文件/hook、风险分级、审计字段、拒绝后 hash 不变与只读零写入等；以包内测试文件为准。

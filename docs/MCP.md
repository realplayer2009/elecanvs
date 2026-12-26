# elecanvs 本地 MCP 服务器

`@elecanvs/mcp-server` 把 elecanvs 的电气 IR 能力暴露成 **Model Context Protocol** 工具，让任何支持 MCP 的 Agent（Claude Code、Codex、Cursor、DeepSeek Harness 等）都能读图、查线、跑 ERC、预览并写入 Patch、导出 BOM / 接线表。

- **本地自建**：默认只绑 `127.0.0.1`，数据不出本机。
- **三种驱动**：`stdio`（客户端拉起子进程）、`Streamable HTTP`（本机常驻服务）、`CLI`（脚本 / CI，JSON 输出）。
- **一套实现**：三种入口共用同一份 operations 与同一套安全规则。
- **只读优先**：`apply_patch` / `terminal_shorting` 默认只预览；`write:true` 才落盘。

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

## 2. 三种启动方式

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

### 2.2 Streamable HTTP（本机常驻服务）

```bash
node packages/mcp-server/dist/cli.js http --host 127.0.0.1 --port 7331 --root ./examples
```

- MCP 端点：`POST http://127.0.0.1:7331/mcp`（无状态 Streamable HTTP，每个请求独立创建 server/transport）。
- 健康检查：`GET http://127.0.0.1:7331/healthz` → `{ ok, name, version, transport: "http", readOnly }`。
- 其他路径 404；`/mcp` 的非 POST 方法 405；请求体上限 5 MiB（超限 413）。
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

### 2.3 CLI（脚本 / CI）

```bash
node packages/mcp-server/dist/cli.js cli <command> [arguments] [--root <dir>] [--read-only]
```

stdout 输出格式化 JSON；成功退出码 `0`，操作失败（`valid:false`、`code` 存在、`ok:false`）为 `1`，用法错误为 `2`。完整命令见[第 5 节](#5-cli-命令)。

### 2.4 环境变量

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `ELECANVS_MCP_ROOT` | 工作根目录（`--root` 优先） | 进程当前目录 |
| `ELECANVS_MCP_HOST` | HTTP 监听地址（`--host` 优先） | `127.0.0.1` |
| `ELECANVS_MCP_PORT` | HTTP 端口（`--port` 优先） | `7331` |
| `ELECANVS_MCP_TOKEN` | HTTP Bearer token（`--token` 优先） | 未设置（不鉴权） |
| `ELECANVS_MCP_READ_ONLY` | 设为 `1` 等同 `--read-only` | 未设置 |

---

## 3. 安全模型

| 机制 | 行为 |
| --- | --- |
| **root 沙箱** | 路径解析后必须仍在 `--root` 内；拒绝 `..` 越界，并沿最近的已存在祖先做 `realpath` 检查，防符号链接逃逸。越界返回 `PATH_OUTSIDE_ROOT`，不读不写。 |
| **只读模式** | `--read-only`（或 `ELECANVS_MCP_READ_ONLY=1`）：`elecanvs_create`、`elecanvs_apply_patch`、`elecanvs_export`（带 `outPath`）、`elecanvs_import`（带 `outPath`）、`terminal_shorting` 的写入一律拒绝，返回 `READ_ONLY`。 |
| **默认不写** | `elecanvs_apply_patch`、`terminal_shorting` 的 `write` 默认 `false`：只计算并返回 diff / 短接预览，磁盘不变。 |
| **不覆盖** | `elecanvs_create` 目标必须不存在；`elecanvs_export` / `elecanvs_import` 带 `outPath` 时默认不覆盖已存在文件，需 `overwrite:true`。 |
| **ERC 门禁** | 写入前运行 ERC；存在 `error` 时默认拒绝写入（`ERC_ERRORS`），除非显式 `allowErcErrors:true`。 |
| **乐观并发** | 可传 `expectedHash`（文件 SHA-256）与 `expectedRevision`（`metadata.revision`）；写入前重新读取并校验，不匹配返回 `HASH_CONFLICT` / `REVISION_CONFLICT`，不写。 |
| **原子写** | 同目录临时文件 + rename；保留 2 空格缩进与末尾换行。 |
| **HTTP 收敛** | 默认只绑回环地址；可加 Bearer token；请求体上限 5 MiB；`/healthz` 不泄露文档内容。 |
| **错误不崩溃** | 工具执行失败返回 `isError:true` + 结构化 JSON（`code` / `message` / `suggestion` 等），服务器继续运行。 |

> 这不是一套多租户鉴权系统：token 是单个共享密钥。不要把端口直接暴露到公网；远程访问请放在带 TLS 与访问控制的反向代理之后。审批流（谁批准了哪次写入）尚未进入 MCP v1，见 [ROADMAP](ROADMAP.md) T1 / T4。

---

## 4. 工具参考（16 个）

所有工具返回 JSON（`content[0].text` 为 JSON 字符串，同时提供 `structuredContent`）。失败时 `isError:true`。只读工具标注 `readOnlyHint:true`。

### 4.1 读图与诊断（8）

| 工具 | 输入 | 返回 / 说明 |
| --- | --- | --- |
| `elecanvs_summary` | `{ path }` | `summarizeDocument` 摘要 + `hash` + `revision`：标题、domain、standard、设备/导线/网络/线束计数、设备列表（id、位号、名称、symbolId、端口数、已连端口数）等。 |
| `elecanvs_validate` | `{ path }` | `{ valid, issues }`。schema 不合法时同样正常返回（不抛错）；文件不是 JSON 时 `valid:false` 且 issue 为 `INVALID_JSON`。 |
| `elecanvs_erc` | `{ path }` | `{ errors, warnings, infos, total, issues }`（前三个是分组数组，`total` 是总数）。 |
| `elecanvs_trace` | `{ path, from, port?, to? }` | 无 `to`：`{ found:true, ...traceConnectedComponent(doc, from, port?) }`；有 `to`：`{ found:true, ...tracePath(doc, from, to) }`，无通路时 `{ found:false, summary }`。`from` / `to` 可传设备 id 或位号。 |
| `elecanvs_explain_device` | `{ path, device }` | `{ text }`：该设备 / 母线的端口连接、短接、跨页与导线关系的文字解释。 |
| `elecanvs_search_symbols` | `{ query?, category?, domain?, limit? }` | `{ total, hits }`。`domain` 可 `power-secondary` / `robotics-harness` / `hybrid` / `all`；`limit` 1–50，默认 20。每条命中只返回摘要（id、name、nameEn、category、standard、description、score、matchedFields、portCount）。搜索范围 = 内置 105 + 扩展包 50。 |
| `elecanvs_list_templates` | `{}` | `{ templates:[{ key, title, description, stats }] }`。`key`：`blank`、`10kv-feeder`、`vfd-cabinet`、`robot-cell`、`sample-10kv`、`sample-robotics`、`sample-cabinet`。 |
| `elecanvs_list_documents` | `{ dir? }` | 递归列出 `*.elecanvs.json`（跳过 `node_modules` / `.git` / `dist`，跳过符号链接，最多 500 条并置 `truncated:true`）；每项 `{ path, title?, deviceCount?, modifiedAt, error? }`。 |

### 4.2 变更与交付（4）

| 工具 | 输入 | 返回 / 说明 |
| --- | --- | --- |
| `elecanvs_create` | `{ outPath, template?, title? }` | 从模板或内置样本创建新文档（`template` 默认 `blank`），`outPath` 必须不存在。返回 `{ outPath, title, ...统计, valid:true, hash, written:true }`。 |
| `elecanvs_apply_patch` | `{ path, ops, write?, expectedHash?, expectedRevision?, allowErcErrors? }` | 见下方「Patch 语义」。 |
| `elecanvs_export` | `{ path, format, outPath?, overwrite?, date?, source?, tool? }` | `format`：`bom` / `wirelist` / `wireviz` / `dxf` / `kicad-netlist`。无 `outPath` → `{ format, content }`；有 `outPath` → 写文件并返回 `{ format, outPath, bytes, hash }`。`date` / `source` / `tool` 可选，用于让 KiCad 网表可复现。 |
| `elecanvs_import` | `{ format, inputPath, files?, outPath?, title?, scale?, overwrite? }` | `format`：`kicad` / `wireviz` / `qet`。KiCad 多文件可传 `files`（多个 `.kicad_sch`）。无 `outPath` → `{ format, document, valid, summary, erc, warnings }`；有 `outPath` → 校验通过才写，返回 `{ format, outPath, summary, valid, erc, written:true, hash, warnings }`；校验失败返回 `IMPORT_INVALID` 且不写。 |

**Patch 语义**（`elecanvs_apply_patch`）

1. 读取并校验文档 → `applyPatchAtomic(doc, ops)`。ops 不是数组 → `INVALID_ARGUMENT`。
2. 有错误时返回 `{ applied:0, written:false, code:"PATCH_FAILED", errors, issues, diff }`，磁盘不变。
3. `write` 不为 `true`：返回 `{ applied, written:false, diff, erc:{ errors, warnings, total } }`——**纯预览**。
4. `write:true`：新文档有 ERC error 且未 `allowErcErrors:true` → `{ code:"ERC_ERRORS", written:false, applied:0, erc, errors }`。
5. 重新读取文件校验 `expectedHash` / `expectedRevision`，原子写入，返回 `{ applied, written:true, hash, revision, diff, erc }`。

`diff` 是 `diffDocuments(before, after)` 的结果。写入成功后文件 hash 变化；后续调用应使用新的 hash。

### 4.3 端子排（4）

| 工具 | 输入 | 返回 / 说明 |
| --- | --- | --- |
| `terminal_list` | `{ path }` | `{ strips:[{ deviceId, tag, name, spec?, location?, totalUnits, usedUnits, spareUnits, bridgeCount, shortingGroupCount }] }`。 |
| `terminal_inspect` | `{ path, strip }` | 端子排详情（孔位、接线、短接组与桥）。`strip` 可传设备 id 或位号；未找到 → `STRIP_NOT_FOUND`。 |
| `terminal_check` | `{ path, strip? }` | 端子专项校核，返回 `{ errors, warnings, infos, total, issues }`（省略 `strip` 则检查全部端子排）。 |
| `terminal_shorting` | `{ path, strip, action?, groups?, text?, groupIds?, units?, side?, kind?, label?, write?, expectedHash?, expectedRevision?, allowErcErrors? }` | 见下方「短接语义」。 |

**短接语义**（`terminal_shorting`）

- `action`：`set`（默认，替换插件管理的内部短接片）、`add`（增量合并）、`remove`（按 `groupIds` / `units` / `text` 取消）、`clear`（只清空插件管理的内部短接片，保留其他桥）。
- 新短接组三种写法：`groups: [{ units: ["3","4","5"], side?, kind?, label? }]`；`text: "3 4 5; 20 21 22"` 或 `"3-5, 20-22"`；或 `groups` + `text` 混用。
- `side`：`internal`（默认，柜内侧 `shorting_bar`）/ `external`；`kind`：`jumper` / `shorting_bar`。同一侧同一端子只能属于一个短接组。
- `write` 默认 `false`：只返回预览（`ok:true, action, changed, written:false, shortingGroups, bridgeCount, shortingGroupCount, addedBridgeCount, removedBridgeCount, preservedBridgeCount, deletionScope, message`）；`write:true` 时先过 ERC 门禁与并发校验，再原子写入，并返回 `hash` / `revision`。
- 非法参数 / 未知端子 / 组冲突 → `{ ok:false, code:"SHORTING_INVALID", message, errors?, suggestion? }`；端子排不存在 → `STRIP_NOT_FOUND`；ERC error → `ERC_ERRORS`。

> **MCP v1 端子能力边界**：只有「查 + 短接」。`terminal_create`、`terminal_configure`、`terminal_append`、`terminal_bridge`、`terminal_auto_renumber`、`terminal_export` 目前只在 dsh 插件与编辑器里；MCP 里可先用模板 / `elecanvs_apply_patch` 完成，或用 dsh。这是 [ROADMAP](ROADMAP.md) T1 的补齐项。

---

## 5. CLI 命令

前缀：`node packages/mcp-server/dist/cli.js cli`，全部命令都接受 `--root <dir>`、`--read-only`。

| 命令 | 示例 | 说明 |
| --- | --- | --- |
| `summary <path>` | `cli summary examples/10kv-secondary.elecanvs.json` | 摘要 + hash |
| `validate <path>` | `cli validate examples/cabinet-wiring.elecanvs.json` | 校验 |
| `erc <path>` | `cli erc examples/10kv-secondary.elecanvs.json` | ERC |
| `explain <path> <device>` | `cli explain examples/cabinet-wiring.elecanvs.json X1` | 设备解释 |
| `trace <path> --from <ref> [--port <id>] [--to <ref>]` | `cli trace examples/robotics-harness.elecanvs.json --from K1 --to M1` | 追踪 / 找通路 |
| `symbols [query] [--limit n]` | `cli symbols 断路器 --limit 5` | 符号搜索 |
| `templates` | `cli templates` | 模板列表 |
| `list [dir]` | `cli list examples` | 列出 `*.elecanvs.json` |
| `create <outPath> [--template <key>] [--title <text>]` | `cli create out/my.elecanvs.json --template robot-cell` | 新建（不覆盖） |
| `patch <path> --ops <ops.json> [--write] [--expected-hash <h>] [--expected-revision <r>] [--allow-erc-errors]` | `cli patch examples/x.elecanvs.json --ops ops.json` | 预览；加 `--write` 落盘 |
| `export <path> <format> [--out <file>] [--overwrite]` | `cli export examples/x.elecanvs.json bom --out out/bom.csv` | 导出 5 种格式 |
| `import <format> <inputPath> [--out <file>] [--title <t>] [--scale <n>] [--overwrite]` | `cli import kicad board.kicad_sch --out out/board.elecanvs.json` | 导入 kicad / wireviz / qet |
| `terminal list <path>` | `cli terminal list examples/cabinet-wiring.elecanvs.json` | 端子排列表 |
| `terminal inspect <path> <strip>` | `cli terminal inspect examples/cabinet-wiring.elecanvs.json X1` | 端子排详情 |
| `terminal check <path> [strip]` | `cli terminal check examples/cabinet-wiring.elecanvs.json` | 端子校核 |
| `terminal shorting <path> <strip> [--action set\|add\|remove\|clear] [--text "..."] [--units 1,2,3] [--group-ids id1,id2] [--write] [--allow-erc-errors]` | `cli terminal shorting examples/cabinet-wiring.elecanvs.json X1 --text "1-2" --write` | 短接预览 / 写入 |

`patch` 的 `--ops` 指向一个 JSON 数组文件（`PatchOperation[]`）。CLI 下 `--ops` 文件路径相对当前进程 cwd，不是 `--root`；文档 `path` 仍相对 `--root`。

---

## 6. 错误码

| code | 含义 | 下一步 |
| --- | --- | --- |
| `PATH_OUTSIDE_ROOT` | 路径越出 `--root`（含符号链接逃逸） | 改用 root 内相对路径 |
| `INVALID_PATH` / `NOT_A_FILE` / `DIRECTORY_NOT_FOUND` | 路径为空 / 不是普通文件 / 目录不存在 | 检查参数 |
| `FILE_NOT_FOUND` | 文档不存在 | 用 `elecanvs_list_documents` 找文件 |
| `FILE_EXISTS` | 目标已存在（create / export / import 未 `overwrite`） | 换路径或 `overwrite:true` |
| `READ_ONLY` | 只读模式拒绝写入 | 去掉 `--read-only` / 设置写入权限 |
| `INVALID_JSON` / `INVALID_DOCUMENT` | 文件不是 JSON / 不是合法 IR | 用 `elecanvs_validate` 看 issues |
| `PATCH_FAILED` | 原子 Patch 失败，已回滚 | 读 `issues[]` 的 `opIndex` / `code` / `message` / `suggestion` 修 ops |
| `ERC_ERRORS` | 写入会产生 ERC error | 修 ops；确需保留时 `allowErcErrors:true` |
| `HASH_CONFLICT` / `REVISION_CONFLICT` | 文件在你读取后被改动 | 重新 `summary` 取新 hash / revision 再重试 |
| `IMPORT_INVALID` | 导入结果未通过校验，未写入 | 看 `issues`；调整 `scale` 或源文件 |
| `STRIP_NOT_FOUND` / `SHORTING_INVALID` | 端子排不存在 / 短接参数不合法 | 先 `terminal_inspect`；看 `errors` |
| `INVALID_ARGUMENT` / `OPERATION_FAILED` | 参数错误 / 未预期失败 | 看 `message` |
| HTTP：`UNAUTHORIZED` / `PAYLOAD_TOO_LARGE` / `INVALID_JSON` / `NOT_FOUND` / `METHOD_NOT_ALLOWED` | 401 / 413 / 400 / 404 / 405 | 检查 token、请求体与端点 |

---

## 7. 一次完整的 AI 工作流

```text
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

| 能力 | MCP v1 | dsh 插件 |
| --- | --- | --- |
| 读图 / ERC / 追踪 / 解释 | ✅ 8 个只读工具 | ✅ `elecanvs_summary` / `erc` / `trace` / `explain_device` 等 |
| Patch 预览 + 写入 | ✅ `write` 默认 false；ERC 门禁；hash / revision 乐观并发 | ✅ 同样语义 + 宿主写审批（`WriteGateway`） |
| 导出 | ✅ 5 种格式（文本或文件） | ✅ 5 个独立 `export_*` 工具 |
| 导入 | ✅ kicad / wireviz / qet（单工具） | ✅ 3 个独立 `import_*` 工具 |
| 端子排 | 查询 / 校核 / 短接（4 个） | ✅ 10 个 `terminal_*`（含创建、配置、追加、桥、自动重排号、导出） |
| 编辑器侧栏桥接 | ❌ | ✅ |
| 写入审批 | 仅 `write:true` + 守卫（审批流见 Roadmap T4） | ✅ DSH 宿主审批卡 / 工作流守卫 |
| 工作流编排提示词 | 依赖客户端 + Skills | ✅ 内置提示词、`planWorkflow`、运行时守卫 |

两者可以同时挂载：dsh 用插件获得审批与侧栏，其他客户端用 MCP 获得同样的 IR 能力。

---

## 9. 已知限制

- 端子 MCP 面只有查 + 短接（见上）；`elecanvs_export` 不生成端子接线卡（用 dsh `terminal_export` 或编辑器）。
- HTTP 无状态、单 token，无用户体系、无审批记录、无速率限制。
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

测试覆盖 operations（路径越界、只读、Patch 预览 / 写入 / 冲突、ERC 门禁、模板、导出、端子短接）、MCP 协议（InMemoryTransport 的 `listTools` 16 个工具与 `callTool`）、HTTP（真实端口 + SDK Streamable HTTP 客户端、`/healthz`、401）等；以包内测试文件为准。

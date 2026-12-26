# elecanvs 工具速查

本文件区分 **MCP（22 工具：8 只读 + 4 通用变更 + 10 端子）**、**dsh 插件（14 elecanvs + 10 terminal）** 与 **CLI**。MCP 与 dsh 的端子工具共用 `@elecanvs/terminal-plugin` 引擎。

## 1. 驱动与路径

| 驱动      | 启动/调用                                                                                                  | 路径语义                                       | 写入默认                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------- |
| MCP stdio | `elecanvs-mcp stdio --root /abs/project`                                                                   | `path` 相对 root，或 root 内绝对路径；越界拒绝 | apply_patch/端子变更预览；create 直接创建新文件；export/import 不传 outPath 不落盘 |
| MCP HTTP  | `elecanvs-mcp http --host 127.0.0.1 --port 7331 --root /abs/project`；端点 `/mcp`；健康检查 `GET /healthz` | 同上                                           | 同上                                                                               |
| MCP CLI   | `elecanvs-mcp cli <command> ... --root /abs/project`                                                       | 同上                                           | patch 需 `--write` 才写；create 写新文件                                           |
| dsh       | 已挂载 `@elecanvs/dsh-plugin` 与 `@elecanvs/terminal-plugin`                                               | 相对当前会话 workspace；不回退插件 rootDir     | apply_patch/端子变更加 `write:true`；导出工具返回内容                              |
| 只读      | MCP `--read-only` 或 `ELECANVS_MCP_READ_ONLY=1`                                                            | 拒绝一切写入                                   | 不适用                                                                             |

MCP 写入门禁：端子变更显式 `write:true`；`apply_patch` 默认 `write=false`。导入/导出给出 `outPath` 才写；`terminal_export` 即使给出 `outPath` 也需 `write:true`。有 ERC error 默认拒绝，显式 `allowErcErrors:true` 才放行。`expectedHash/expectedRevision` 用于乐观并发。创建不覆盖已有文件；导入/导出覆盖需 `overwrite:true`。

dsh 写入门禁：`elecanvs_apply_patch` 写回必须带 `expectedHash`，可选 `expectedRevision`；端子写回同样经 WriteGateway。错误码使用 `HASH_CONFLICT`、`REVISION_CONFLICT`、`ERC_BLOCKED` 等。

## 2. MCP 只读工具（8）

| 工具                      | 参数                                 | 主要返回                                                                           |
| ------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| `elecanvs_summary`        | `path`                               | `DocumentSummary`：数量、设备/端口连通计数、网络、导线样例；可含图纸树信息         |
| `elecanvs_validate`       | `path`                               | `{valid, issues:[{path,message}], document?}`                                      |
| `elecanvs_erc`            | `path`                               | ERC issues；每项 `{id,code,severity,message,suggestion,deviceIds,wireIds}`         |
| `elecanvs_trace`          | `path, from, port?, to?`             | 起点/终点信息、deviceIds、powerBusIds、endpointIds、wireIds、netIds、hops、summary |
| `elecanvs_explain_device` | `path, device`                       | 设备结构/引脚解读；`device` 为 id 或位号                                           |
| `elecanvs_search_symbols` | `query?, category?, domain?, limit?` | 匹配符号及 id、名称、分类、端口等搜索信息                                          |
| `elecanvs_list_templates` | 无                                   | 可用模板 key 与说明                                                                |
| `elecanvs_list_documents` | `dir?`                               | 目录内可读取的 elecanvs 文档列表                                                   |

注意：`elecanvs_erc` 以 issue 的 `severity` 为准分类 error/warning/info；dsh 的汇总对象只有 `total/errors/warnings/issues`，info 仍在 `issues` 中。

## 3. MCP 变更工具（4）

| 工具                   | 参数                                                                           | 默认/成功返回要点                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `elecanvs_create`      | `outPath` 必填；`template?`、`title?`                                          | 新文档摘要/路径/哈希等；不覆盖已存在文件。template：`blank/10kv-feeder/vfd-cabinet/robot-cell/sample-10kv/sample-robotics/sample-cabinet` |
| `elecanvs_apply_patch` | `path, ops`；`write?`、`expectedHash?`、`expectedRevision?`、`allowErcErrors?` | `applied/written/hash/revision/diff/ercCount`；失败 `{applied:0,written:false,code:"PATCH_FAILED",issues}`                                |
| `elecanvs_export`      | `path, format`；`outPath?`、`overwrite?`                                       | 不传 outPath 返回导出内容；传 outPath 写文件。format：`bom/wirelist/wireviz/dxf/kicad-netlist`                                            |
| `elecanvs_import`      | `format, inputPath`；`outPath?`、`title?`、`scale?`、`overwrite?`              | 不传 outPath 返回内存导入结果；传 outPath 写新 IR。format：`kicad/wireviz/qet`                                                            |

`apply_patch.ops` 的完整联合类型见 [IR 与补丁](ir-and-patches.md)。MCP v1 导入不支持层次化 KiCad 的 `sheetPaths`；需要该能力时使用 dsh `elecanvs_import_kicad` 或编辑器。

## 4. MCP 端子工具（10）

| 工具                     | 参数                                                                                                                                                                                                                                      | 说明                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `terminal_list`          | `path`                                                                                                                                                                                                                                    | 端子排摘要列表                                           |
| `terminal_inspect`       | `path, strip`                                                                                                                                                                                                                             | 单排孔位、导线、bridges、shortingGroups                  |
| `terminal_check`         | `path, strip?`                                                                                                                                                                                                                            | 端子专项问题；按 severity 与 code 分类                   |
| `terminal_shorting`      | `path, strip`；`action?`、`groups?`、`text?`、`groupIds?`、`units?`、`side?`、`kind?`、`label?`、`write?`、`expectedHash?`、`expectedRevision?`、`allowErcErrors?`                                                                        | 默认预览；action=`set/add/remove/clear`                  |
| `terminal_create`        | `path, tag, name?, location?, unitCount? 1..64, spec?, x?, y?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                 | 新建独立端子排；默认预览                                 |
| `terminal_configure`     | `path, strip, unitCount? 1..128, unitPitch? 20..500, fontSize? 8..48, inCount? 1..4, outCount? 1..4, orientation?, numberStart?, numberPrefix?, numberStep?, kind?, shorting?, write?, expectedHash?, expectedRevision?, allowErcErrors?` | 配置孔位/编号/节距与可选短接；默认预览                   |
| `terminal_append`        | `path, strip, count? 1..32, kind?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                                             | 追加端子；默认预览                                       |
| `terminal_bridge`        | `path, strip, fromPortId, toPortId, action?, kind?, label?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                    | 单对桥接 add/remove；默认预览                            |
| `terminal_auto_renumber` | `path, strip, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                                                                  | 顺序重编号；默认预览；同步桥与引用                       |
| `terminal_export`        | `path, strip, format? svg/html/markdown/csv, outPath?, overwrite?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                             | 不传 outPath 返回 content；传 outPath 且 write=true 才写 |

短接输入示例：

```json
{
  "path": "drawings/panel.elecanvs.json",
  "strip": "X1",
  "action": "set",
  "text": "3-4-5; 20-22",
  "write": false
}
```

`groups` 形式为 `[{ "units": ["3","4","5"] }, { "units": ["20","21","22"], "side": "external" }]`。`text` 与 `groups` 可同时提供，内容会合并；`set` 默认仅替换插件管理的 internal `shorting_bar`，`add` 不删除既有桥。`remove` 需 `groupIds`、`units` 或 `text`；`clear` 只清插件管理的内部短接片。

## 5. dsh：14 个 elecanvs 工具

### 5.1 读取与审查

| 工具                      | 参数                                                                   | 返回/用途                             |
| ------------------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| `elecanvs_summary`        | `path, sheetId?`                                                       | summary + sheetTree + hierarchyCycles |
| `elecanvs_explain_device` | `path, device`                                                         | `{text}`：设备与引脚说明              |
| `elecanvs_trace`          | `path, from, port?, to?`                                               | component 或 path 追踪结果            |
| `elecanvs_erc`            | `path`                                                                 | `{total,errors,warnings,issues}`      |
| `elecanvs_apply_patch`    | `path, ops, write?, expectedHash?, expectedRevision?, allowErcErrors?` | 原子预览/写入；默认不写               |

### 5.2 导出（只读源文件，返回文本）

| 工具                            | 参数                          | 返回字段      |
| ------------------------------- | ----------------------------- | ------------- |
| `elecanvs_export_bom`           | `path`                        | `csv`         |
| `elecanvs_export_wirelist`      | `path`                        | `csv`         |
| `elecanvs_export_wireviz`       | `path`                        | `yaml`        |
| `elecanvs_export_dxf`           | `path`                        | `dxf`         |
| `elecanvs_export_kicad_netlist` | `path, source?, date?, tool?` | `netlist`     |
| `elecanvs_terminal_strip`       | `path`                        | `strips, csv` |

dsh 导出工具不负责把返回内容保存到磁盘；需要落盘时由 Agent 使用文件写入，并保持源 IR 不变。`source/date/tool` 是 KiCad 网表元数据；固定 `date` 有助可复现输出。

### 5.3 导入（默认内存返回，传 outPath 才写）

| 工具                      | 参数                                                                                           | 用途                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `elecanvs_import_wireviz` | `yamlPath, outPath?, overwrite?, expectedHash?, allowErcErrors?`                               | WireViz YAML → IR                                             |
| `elecanvs_import_qet`     | `qetPath, outPath?, overwrite?, expectedHash?, allowErcErrors?`                                | QET XML → IR                                                  |
| `elecanvs_import_kicad`   | `kicadPath, outPath?, overwrite?, expectedHash?, allowErcErrors?, title?, scale?, sheetPaths?` | KiCad 6–10 `.kicad_sch` → IR；`sheetPaths` 最多 32 个子图文件 |

不传 `outPath` 时不会替换当前编辑器或源文件。写新文件不得静默覆盖；覆盖需 `overwrite:true` 和最新 `expectedHash`。

## 6. dsh：10 个 terminal 工具

下列工具中 `path` 均为 IR 路径，`strip` 为端子排 id 或 tag。

| 工具                     | 关键参数                                                                                                                                                                                                                                  | 返回/默认行为                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `terminal_list`          | `path`                                                                                                                                                                                                                                    | `{strips}`，只读                                  |
| `terminal_inspect`       | `path, strip`                                                                                                                                                                                                                             | `{found,strip,markdown}`，只读                    |
| `terminal_check`         | `path, strip?`                                                                                                                                                                                                                            | `{total,errors,warnings,issues}`，只读            |
| `terminal_create`        | `path, tag, unitCount 1..64, kind?, spec?, location?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                          | 新建端子排；默认预览                              |
| `terminal_configure`     | `path, strip, unitCount? 1..128, unitPitch? 20..500, fontSize? 8..48, inCount? 1..4, outCount? 1..4, orientation?, numberStart?, numberPrefix?, numberStep?, kind?, shorting?, write?, expectedHash?, expectedRevision?, allowErcErrors?` | 配置孔位/编号/节距；默认预览；接线端口受保护      |
| `terminal_append`        | `path, strip, count 1..32, kind?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                                              | 追加端子；默认预览                                |
| `terminal_bridge`        | `path, strip, action:"add/remove", fromPortId, toPortId, kind?"jumper/shorting_bar", label?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                   | 单对桥接；默认预览                                |
| `terminal_shorting`      | `path, strip, action?, groups?, text?, groupIds?, units?, side?, kind?, label?, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                | 多端子短接组；默认预览                            |
| `terminal_auto_renumber` | `path, strip, write?, expectedHash?, expectedRevision?, allowErcErrors?`                                                                                                                                                                  | 顺序重编号；默认预览；会影响 bridges/引用，先检查 |
| `terminal_export`        | `path, strip, format:"svg/html/markdown/csv", outPath?, overwrite?, expectedHash?`                                                                                                                                                        | 不传 outPath 返回 content；传 outPath 才写文件    |

`terminal_configure.kind` 仅支持 `feed_through/test/ground`；`terminal_create.kind` 支持完整 `TerminalKind`（另含 fuse/disconnect/double_level）。`terminal_shorting.kind` 的 `shorting_bar` 与 `jumper` 是桥接类型，不是端子类型。

## 7. CLI 对照

全局参数：`--root <dir>`、`--read-only`。输出为 JSON。

| CLI 命令                                                                                                     | MCP 对应                                            |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `summary <path>`                                                                                             | `elecanvs_summary`                                  |
| `validate <path>`                                                                                            | `elecanvs_validate`                                 |
| `erc <path>`                                                                                                 | `elecanvs_erc`                                      |
| `explain <path> <device>`                                                                                    | `elecanvs_explain_device`                           |
| `trace <path> --from <ref> [--port <id>] [--to <ref>]`                                                       | `elecanvs_trace`                                    |
| `symbols [query] [--limit n]`                                                                                | `elecanvs_search_symbols`（CLI 只提供 query/limit） |
| `templates`                                                                                                  | `elecanvs_list_templates`                           |
| `list [dir]`                                                                                                 | `elecanvs_list_documents`                           |
| `create <out> [--template <key>] [--title <t>]`                                                              | `elecanvs_create`                                   |
| `patch <path> --ops <ops.json> [--write] [--expected-hash h] [--expected-revision r] [--allow-erc-errors]`   | `elecanvs_apply_patch`                              |
| `export <path> <format> [--out <file>] [--overwrite]`                                                        | `elecanvs_export`                                   |
| `import <format> <input> [--out <file>] [--title t] [--overwrite]`                                           | `elecanvs_import`                                   |
| `terminal list <path>` / `terminal inspect <path> <strip>` / `terminal check <path> [strip]`                 | 三个 MCP 端子只读工具                               |
| `terminal shorting <path> <strip> [--action ...] [--text "..."] [--units 1,2,3] [--group-ids ...] [--write]` | `terminal_shorting`                                 |
| `terminal create <path> --tag <tag> [--count n] [--spec <text>] [--write]`                                   | `terminal_create`                                   |
| `terminal configure <path> <strip> [--count n] [--pitch n] [--number-start n] [--shorting <json>] [--write]` | `terminal_configure`                                |
| `terminal append <path> <strip> [--count n] [--kind <kind>] [--write]`                                       | `terminal_append`                                   |
| `terminal bridge <path> <strip> <fromPortId> <toPortId> [--action add                                        | remove] [--write]`                                  | `terminal_bridge` |
| `terminal auto-renumber <path> <strip> [--write]`                                                            | `terminal_auto_renumber`                            |
| `terminal export <path> <strip> [svg                                                                         | html                                                | csv               | markdown] [--out <file>] [--overwrite] [--write]` | `terminal_export` |

示例：

```bash
elecanvs-mcp cli summary examples/10kv-secondary.elecanvs.json --root /abs/project
elecanvs-mcp cli patch examples/10kv-secondary.elecanvs.json --ops /abs/ops.json --root /abs/project
elecanvs-mcp cli export examples/10kv-secondary.elecanvs.json bom --out reports/bom.csv --root /abs/project
```

第一条仍会显示示例图中的预置 ERC 问题；预览 patch 不等于写入，加 `--write` 前必须审查 diff 与 ERC。

## 8. 常见错误与处置

| 错误                                                                | drivers  | 处置                                                |
| ------------------------------------------------------------------- | -------- | --------------------------------------------------- |
| `PATCH_FAILED`                                                      | 全部     | 读 `issues`，按 opIndex 修；整批未应用              |
| `HASH_CONFLICT` / `REVISION_CONFLICT`                               | 全部     | 重读当前文件，合并变化后生成新补丁                  |
| `ERC_ERRORS`                                                        | MCP      | 修复 error；不得默认放行                            |
| `ERC_BLOCKED`                                                       | dsh      | 同上；warning 不阻断写入                            |
| `PATH_OUTSIDE_ROOT`                                                 | MCP      | 回到 root 内；不得绕过                              |
| `READ_ONLY`                                                         | MCP      | 只读模式拒绝写入；按用户决定移除配置                |
| `FILE_EXISTS`                                                       | MCP      | 换路径或显式确认覆盖                                |
| `EXPECTED_HASH_REQUIRED`                                            | dsh      | 从最新读取结果取 hash                               |
| `OVERWRITE_REQUIRED` / `TARGET_EXISTS`                              | dsh      | 用新 outPath，或确认后 overwrite + expectedHash     |
| `STRIP_NOT_FOUND` / `SHORTING_NOT_FOUND`                            | 端子工具 | list/inspect 后使用真实 strip/groupId               |
| `SHORTING_INVALID`                                                  | 短接工具 | 检查 group 大小、重复/未知端子、同侧冲突、side/kind |
| `TERM_SINGLE_SIDED` / `TERM_OVER_CRIMPED`                           | 端子校核 | 核对两侧接线和每孔压接数量，不靠删除真实导线消警    |
| `TERM_CT_NOT_TEST_TYPE` / `TERM_MIXED_NETS` / `TERM_INVALID_BRIDGE` | 端子校核 | 检查 CT 端子类型、跨网络桥接和桥接端点              |
| `TERM_SPARE_NO_FLAG`                                                | 端子校核 | 确认真实备用后按设计处理，不伪造标记                |

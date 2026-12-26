---
name: elecanvs-terminals
description: 使用 elecanvs 设计、检查和修改端子排、短接片、短接组、DIN 导轨孔位、接线卡、柜内/柜外 jumper 与线号。适用于 terminal_list/inspect/check/shorting、端子排创建配置追加、重编号和端子排渲染导出。
license: MIT
---

# elecanvs-terminals：端子排与短接组

## 何时使用

- 用户要查端子排、孔位、接线卡、DIN 导轨、线号、柜内/柜外连接。
- 要设置/取消/清空短接片、内部短接排、外部 jumper 或成组短接。
- 要创建端子排、配置孔位/编号/节距、追加端子、自动重编号或导出 SVG/HTML/CSV/Markdown。

## 铁律

- 先 `terminal_list` → `terminal_inspect`，使用真实 strip id/tag；不要凭端子牌文字猜 id。
- 先预览 `write:false`，展示短接组、影响端口、网络和桥接数量，确认后才 `write:true`。
- 同侧同一端子只能属于一个短接组；另一侧可独立成组。冲突时先问人，不覆盖现有短接。
- `internal` 默认表示柜内侧，`kind:"shorting_bar"` 表示内部插片；`external` 常配 `kind:"jumper"` 表示柜外侧跨接，但它们是两个独立参数。
- 取消/清空只针对所选短接组或插件管理的内部短接片，不删除真实导线、legacy 桥、外部桥或自定义桥。
- 短接会改变真实网络，必须 `terminal_check` + `erc` 复核；不得用短接掩盖端子类型/网络错误。

## MCP v1 与 dsh 能力边界

| 能力                       | MCP `elecanvs-mcp`                                                                                      | dsh 插件                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 列表/检查/短接             | `terminal_list`、`terminal_inspect`、`terminal_check`、`terminal_shorting`                              | 同名工具，参数基本一致                |
| 创建/配置/追加/桥接/重编号 | `terminal_create`、`terminal_configure`、`terminal_append`、`terminal_bridge`、`terminal_auto_renumber` | 同名工具，语义一致                    |
| 端子排导出                 | `terminal_export`（svg/html/markdown/csv）                                                              | 同名工具                              |
| 图纸创建                   | `elecanvs_create` 可用端子类模板/后续补丁                                                               | 用 MCP/CLI 模板或编辑器创建，再补端子 |
| 通用端子变更               | 可用 `elecanvs_apply_patch`，但不要手拼 bridges                                                         | 优先端子专用工具                      |

MCP 与 dsh 的端子工具共用 `@elecanvs/terminal-plugin` 引擎；涉及端子结构时优先使用专用工具，不要手拼 IR bridges。复杂多页或编辑器交互可使用 dsh / 编辑器。

## 标准流程

1. **读图**：`summary`/`validate`，再 `terminal_list`。
2. **检查端子排**：`terminal_inspect(path,strip)`，读孔位、数量、两侧端口、导线、bridges、shortingGroups。
3. **先校核现状**：`terminal_check(path,strip)`。区分预置问题与本次改动。
4. **设计短接**：确定组内端子、side、kind、label；确认真实网络和端子类型允许短接。
5. **预览**：`terminal_shorting(write:false)`，读 `shortingGroups`、`bridgeCount`、`removed/added`、`preservedBridgeCount`、`deletionScope`。
6. **确认后写入**：使用最新 `expectedHash/expectedRevision`；dsh 写前必须取最新 hash。
7. **复核**：`terminal_check` + `erc`；必要时 trace 两侧端口确认网络合并。
8. **导出/汇报**：MCP / dsh `terminal_export` 或编辑器；报告短接组、保留的旧桥、剩余问题和文件路径。

## 短接语法与语义

`text` 支持空格/逗号/连字符写法；`;` 分隔多组：

```text
3 4 5; 20 21 22
3-5, 20-22
3-4-5; 20-22
```

结构化形式：

```json
{
  "groups": [
    { "units": ["3", "4", "5"] },
    { "units": ["20", "21", "22"], "side": "external", "kind": "jumper" }
  ]
}
```

| action        | 作用                                                                             | 所需参数                               |
| ------------- | -------------------------------------------------------------------------------- | -------------------------------------- |
| `set`（默认） | 替换插件管理的 internal shorting_bar 组；可同时提供 `groups` 和 `text`，内容合并 | `groups` 或 `text`                     |
| `add`         | 追加新组，不删除既有桥                                                           | `groups` 或 `text`                     |
| `remove`      | 删除指定组                                                                       | `groupIds`、`units` 或 `text` 至少一种 |
| `clear`       | 清空插件管理的内部短接片                                                         | 无组参数                               |

保护边界：

- `set/clear` 默认只替换/清理插件管理的 internal `shorting_bar`。
- legacy 未分组桥、external 桥、jumper、自定义组桥默认保留；返回 `preservedBridgeCount`/`deletionScope`。
- 每组至少 2 个端子；组内不得重复；未知端子报错。
- 同一组端子自动用共享 `groupId` 的成对桥表示；N 个端子产生 N−1 个 bridge。
- `kind` 可为 `shorting_bar/jumper`；`side` 可为 `internal/external`。
- 短接持久化在设备 `bridges`，自动参与网络合并、ERC 和渲染。

## 例子 1：内部短接 3-4-5

1. `terminal_list` 找到 `X1`；`terminal_inspect` 确认 3/4/5 都是允许内部短接的端子。
2. 预览：

```json
{
  "path": "drawings/panel.elecanvs.json",
  "strip": "X1",
  "action": "set",
  "text": "3-4-5",
  "side": "internal",
  "kind": "shorting_bar",
  "write": false
}
```

3. 检查结果：3、4、5 为一组，预期 2 个共享 groupId 的桥；确认旧的外部跳线与自定义桥是否按 `preservedBridgeCount` 保留。
4. 用户确认后带最新并发值 `write:true`。
5. `terminal_check` + `erc` + trace，确认柜内侧网络合并、柜外侧没有被误短接。

## 例子 2：取消一组与清空

取消单个组（优先真实 groupId）：

```json
{
  "path": "drawings/panel.elecanvs.json",
  "strip": "X1",
  "action": "remove",
  "groupIds": ["sg:internal:3-4-5"],
  "write": false
}
```

清空插件管理的内部短接片：

```json
{
  "path": "drawings/panel.elecanvs.json",
  "strip": "X1",
  "action": "clear",
  "write": false
}
```

`groupId` 只是常见命名示例；执行前以 inspect 返回值为准。`clear` 是破坏性操作，必须向用户说明影响；它不会清理 external/jumper/legacy 桥。需要删除那些桥时，逐条确认后用 `terminal_bridge(action:"remove")` 或补丁处理。

## 常见错误

| 错误/校核 code          | 含义                                       | 下一步                                 |
| ----------------------- | ------------------------------------------ | -------------------------------------- |
| `STRIP_NOT_FOUND`       | 端子排不存在                               | list 后用真实 id/tag                   |
| `SHORTING_INVALID`      | 组太小、重复、未知端子、side/kind/输入非法 | 按 suggestion 修正参数                 |
| `SHORTING_NOT_FOUND`    | remove 没找到指定组                        | inspect 读最新 groupIds，不盲重试      |
| `UNIT_CONFLICT`         | 同侧端子已属于另一组                       | 确认是否取消旧组或重新设计；不静默替换 |
| `TERM_SINGLE_SIDED`     | 端子只有一侧接线                           | 核对真实柜内/柜外接线                  |
| `TERM_OVER_CRIMPED`     | 单孔压接超过 2 根                          | 检查实际线号/导线，不能靠隐藏导线消警  |
| `TERM_CT_NOT_TEST_TYPE` | CT 回路端子不是 test 类型                  | 核对设计，必要时在用户确认后改端子类型 |
| `TERM_MIXED_NETS`       | 桥两端网络不同                             | 确认真实短接设计；错误桥接应移除       |
| `TERM_INVALID_BRIDGE`   | 桥接端点无效                               | inspect 后修正端口 id                  |
| `TERM_SPARE_NO_FLAG`    | 备用端子未标记                             | 确认确实备用后再处理标记               |

## 导出

- MCP / dsh：`terminal_export({path,strip,format:"svg|html|markdown|csv",outPath?,overwrite?,expectedHash?})`；MCP 写文件还需 `write:true`，并可传 `expectedRevision?` / `allowErcErrors?`。
- 不传 `outPath` 返回 `content`；MCP 传 `outPath` 且 `write:true` 才写文件，覆盖需 `overwrite:true`。
- 导出前再次 check/erc；导出物是报告/渲染结果，不是新的 IR 源文件。
- 参数化孔位、DIN 导轨、编号、短接下划线/连接展示由端子渲染器生成；不要手工改 SVG 作为工程数据。

## 验证清单

- [ ] 已确认真实 strip、端子号、side、kind 和现有 bridges。
- [ ] 预览组数、bridgeCount、removed/added 与设计一致。
- [ ] 同侧无冲突；被保留的旧桥已向用户解释。
- [ ] 写入使用最新 hash/revision，未误删导线或其他侧桥。
- [ ] terminal_check + erc 已重跑，关键端口已 trace。
- [ ] 导出格式/路径正确，覆盖已获确认。

更多参数见 [工具速查](../elecanvs/references/tools.md)，补丁与桥接数据见 [IR 与补丁](../elecanvs/references/ir-and-patches.md)。

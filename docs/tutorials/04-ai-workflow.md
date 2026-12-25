# 04 · 用 dsh 与 22 个工具协作改图

## 目标

把 elecanvs 插件挂载到 dsh，验证真实模型能调用工具，练习「读取 → 预览 Patch → 用户确认 → 原子应用 → ERC 复核 → 撤销」，并了解端子排写路径工具与错误排错。

## 前置条件

- Node.js ≥ 22.13、pnpm，以及可构建的 elecanvs 仓库。
- 本机已安装 `deepseek-harness`（dsh），并配置了可用的模型提供方凭据。
- 了解 IR JSON、设备 ID、端口 ID 与线号的区别。

## 编号步骤

### 1. 构建并检查挂载配置

在 elecanvs 仓库运行：

```bash
pnpm run build
```

`cordis.patch.yml` 里的插件入口是相对该文件的路径（`./packages/dsh-plugin/dist/index.js`、`./packages/terminal-plugin/dist/dsh.js`），DSH 会锚定到 patch 所在目录，换机器或换目录无需修改。`rootDir` 只是没有 DSH 会话时的回退目录（默认 dsh 启动目录，可用 `ELECANVS_ROOT=/abs/path` 指定，如 `examples`）；DSH 会话内工具路径始终以会话 workspace 为准。若 DSH 版本不支持相对入口，用 `pnpm run dsh:patch` 生成绝对路径的 `cordis.patch.generated.yml`。

在 dsh 源码仓库运行以下命令验证组合配置，把路径替换为你的实际路径：

```bash
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.yml --dump-config
```

### 2. 挂载全部 22 个工具

```bash
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.yml
```

工具分两组：

- 12 个 `elecanvs_*`：摘要、设备解释、追踪、ERC、Patch、BOM/接线表/WireViz/DXF 导出、端子排视图、WireViz/QET 导入。
- 10 个 `terminal_*`：列表、检查、专项校核、创建、配置、追加、桥接、短接组、重编号、导出。

挂载的是 Cordis overlay patch，不会改写 `~/.dsh` 的默认配置。若页面未显示 Tab 或工具不可见，先用 `--dump-config` 检查加载错误。

### 3. 验证真实模型 E2E

先看只读脚本会做什么，不调用模型：

```bash
node scripts/verify-model-e2e.mjs --dry-run
```

然后运行真实模型检查：

```bash
node scripts/verify-model-e2e.mjs
```

脚本在 `rootDir` 下创建一次性合法图纸，要求模型实际调用 `elecanvs_summary`，并返回 3 个设备、2 条导线、1 个网络；结束后清理临时目录。当前仓库的已记录只读 E2E 为 PASS，详见 `docs/MODEL_E2E.md`。

该脚本不替代写路径验收。`elecanvs_apply_patch` 与 `terminal_*` 的模型写路径，应在确认预览后另行验证，不要把「模型会总结」当作「模型能安全写入」。

### 4. 给模型一个受控任务

推荐提示词：

> 请先调用 elecanvs_summary 读取 examples/cabinet-wiring.elecanvs.json，确认设备、导线和图纸 ID。然后把标题改为「风机控制柜 - AI 复核」，把 w1 的线号改为 L101-AI，并新增一个接地设备。只生成 Patch，不要写文件；先展示受影响 ID 和 ERC 结果，等我确认后再应用。

对端子排任务，补充：

> 使用 terminal_inspect 查看 X1 的孔位与短接组。规划把 1、2 设为内部插片短接，3、4、5 设为另一组；先用 terminal_shorting 的 write=false 预览，未经我确认不要写入。

提示词与 few-shots 导出为 `ELECANVS_SYSTEM_PROMPT`、`ELECANVS_SYSTEM_PROMPT_EN`、`ELECANVS_FEW_SHOTS`，`planWorkflow` 与 `listToolNames` 可辅助编排。

### 5. 预览真实可用的 Patch

以下 Patch 以仓库内置 `SAMPLE_CABINET_WIRING` 为基准；实际工具路径应指向同一份示例文件 `examples/cabinet-wiring.elecanvs.json`。

```json elecanvs-patch
[
  {
    "op": "update_document",
    "changes": {
      "title": "风机控制柜 - AI 复核",
      "metadata": { "changeSummary": "教程 Patch：更新标题、线号、设备规格并新增接地" }
    }
  },
  {
    "op": "rename_wire_label",
    "id": "w1",
    "label": "L101-AI"
  },
  {
    "op": "update_device",
    "id": "km1",
    "changes": { "spec": "AC220V（教程示例）" }
  },
  {
    "op": "add_device",
    "device": {
      "id": "tutorial_pe1",
      "tag": "PE1",
      "symbolId": "ground_symbol",
      "name": "控制柜保护接地",
      "category": "端子与接地",
      "width": 64,
      "height": 54,
      "x": 160,
      "y": 360,
      "sheetId": "S1",
      "ports": [
        {
          "id": "PE",
          "label": "PE",
          "side": "top",
          "offset": 0.5,
          "electricalType": "ground"
        }
      ]
    }
  }
]
```

调用 `elecanvs_apply_patch` 时保持 `write=false`，返回应包含 `written:false`、`errors`、`issues`、`diff` 和 `ercCount`。绿色表示新增，琥珀色表示修改；任何非空错误都不能进入写入。

### 6. 确认后原子应用

核对预览中的标题、`w1`、`km1` 与新设备 `tutorial_pe1` 后，对**完全相同的 Patch** 调用 `write=true`。尽量携带之前读取的 `expectedHash` 或 `expectedRevision`，避免覆盖并发修改。

成功时应看到 `written:true`，并返回新的 `hash`、`revision`、`diff` 与 `ercCount`。如果任何一步失败，整个 Patch 原子回滚，不会留下改了一半的文档。

### 7. 复核与撤销

1. 再调用 `elecanvs_summary`，核对设备与导线统计。
2. 调用 `elecanvs_erc`，处理错误与告警。
3. 需要回退本次教程修改时，按反方向生成 Patch：删除 `tutorial_pe1`、恢复 `km1` 规格、把 `w1` 改回 `L101`、恢复原标题与 `changeSummary`。
4. 先预览回退 Patch，再确认写入；不要直接手改 JSON。

编辑器内也有「AI 补丁」面板：点击预设或粘贴 `PatchOperation[]` JSON，先「预览 Diff」，再「确认应用」或「放弃」。它不是版本历史系统；版本快照与回退界面属于 Sprint 7 规划功能。

### 8. 使用端子排写路径工具

- `terminal_create`、`terminal_configure`、`terminal_append`：创建、参数化、追加端子。
- `terminal_shorting`：`set` / `add` / `remove` / `clear`，支持 `groups` 或 `text`，例如 `3 4 5; 20 21 22`。
- `terminal_configure` 可把配置与短接组放在同一次原子操作中。
- `terminal_bridge` 用于单对桥接；多端子成组优先 `terminal_shorting`。
- 所有写工具都应先 `write=false`，用户明确确认后再 `write=true`。

## 预期结果

dsh 加载 22 个工具，真实模型完成只读 E2E；你审阅了标题、线号、规格与新设备四类修改的 Diff，确认后原子写入，并通过 ERC 复核，且知道如何用反向 Patch 撤销。

## 常见问题与错误码

| 现象 / 错误码 | 含义 | 处理 |
| --- | --- | --- |
| `PATCH_FAILED` | Patch 原子失败 | 读取 `issues[]` 的 opIndex、path 与 suggestion，修正后重新预览 |
| `NOT_FOUND` | 设备、导线或页 ID 不存在 | 先调用 summary，不要用位号猜设备 ID |
| `ID_CONFLICT` | 新增对象 ID 已存在 | 更换全局唯一 ID，或改用 update |
| `MISSING_FIELD` | 必填字段或类型错误 | 检查 `op`、设备字段和端点格式 |
| `HASH_CONFLICT` | 文件已被其他操作修改 | 重新读取当前文档，基于新版本重做 Patch |
| `REVISION_CONFLICT` | 版本号与预期不一致 | 重新读取 revision，确认没有覆盖他人修改 |
| `blockedPorts` | 端子配置会破坏已有接线 | 先移除/迁移占用端口的导线 |
| 模型说成功但 `written:false` | 工具返回失败 | 以工具返回值为准，不采纳口头成功描述 |

标准错误格式为 `[CODE] message | path | expected | actual | suggestion`。导入写出和导出到 `outPath` 也会修改文件，同样需要事先确认目标路径。

## 相关文档

- [中文使用说明书](../USER_GUIDE.md) · [English User Guide](../USER_GUIDE.en.md)
- [真实模型 E2E 记录](../MODEL_E2E.md)
- [助手提示词](../../packages/dsh-plugin/prompts/elecanvs-assistant.md)
- [挂载配置](../../cordis.patch.yml)
- [03 端子排与短接组](03-terminal-strip.md)

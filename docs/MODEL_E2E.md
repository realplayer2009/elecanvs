# 真实模型 E2E（Task 5.3）

## 结论

**PASS。** 2026-12-24 在本机真实调用 dsh headless 模型会话，模型实际执行了 `elecanvs_summary`，读取隔离测试图纸并返回正确统计：3 个设备、2 条导线、1 个网络。脚本退出码为 0，未请求额外审批，未使用 mock 或 stub。

## 环境

| 项目 | 值 |
| --- | --- |
| 日期 | 2026-12-24（Asia/Shanghai） |
| 操作系统 | macOS 26.6.2（25G83），Apple Silicon |
| Node.js | v22.23.1 |
| pnpm | 11.21.0 |
| dsh 源码 | `/Users/han24-m5air/gitw/deepseek-harness` |
| dsh CLI 版本 | 0.1.5-rc.2 |
| elecanvs 仓库 | `/Users/han24-m5air/gitw/elecanvs` |
| Profile | `headless`（`@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-headless`） |
| 模型路由 | `deepseek-official` / `deepseek-flash`（由会话日志确认） |
| 插件构建 | 已先执行 `pnpm run build`，全部 7 个 workspace 项目构建成功 |

凭据由 dsh 的正常凭据来源提供；本记录不包含、也未打印任何密钥。

## 脚本与用法

脚本：[`scripts/verify-model-e2e.mjs`](../scripts/verify-model-e2e.mjs)。仅使用 Node.js 内置模块，无新增依赖。

```bash
# 构建插件 dist（脚本依赖此产物）
pnpm run build

# 只查看命令、指令与测试文件，不调用模型、不落盘
node scripts/verify-model-e2e.mjs --dry-run

# 真实模型 E2E（默认 180 秒超时）
node scripts/verify-model-e2e.mjs

# 自定义超时（毫秒）
node scripts/verify-model-e2e.mjs --timeout 240000

# 自定义指令（仍须返回脚本规定的 JSON，否则结果证据检查会失败）
node scripts/verify-model-e2e.mjs --instruction "<text>"

# 覆盖 dsh 源码仓库
DSH_REPO=/path/to/deepseek-harness node scripts/verify-model-e2e.mjs
```

脚本在 `examples/.model-e2e-<pid>/model-e2e.elecanvs.json` 创建一次性合法图纸，成功或失败都会在 `finally` 中清理该目录，不修改现有示例。默认指令要求模型只调用一次 `elecanvs_summary`，不调用其他 elecanvs 工具、不修改文件，并输出单行 JSON。

headless 的输出契约只把推理写到 stderr、最终回答写到 stdout，**不直接打印中间工具轨迹**。因此自动判定使用退出码、最终 JSON 中的工具名和统计字段；持久化会话日志仅作为附加证据。本次运行后另行读取压缩会话日志，确认了真实工具调用与工具返回值。

## 本次真实运行

### 命令

```bash
node scripts/verify-model-e2e.mjs
```

脚本实际启动的子进程命令：

```bash
pnpm dsh --profile headless \
  --patch /Users/han24-m5air/gitw/elecanvs/cordis.patch.yml \
  '请只调用 elecanvs_summary 一次，path 使用 ".model-e2e-6033/model-e2e.elecanvs.json"。
不要修改文件，也不要调用其他 elecanvs 工具。
读取工具真实返回值后，最终回答必须严格只输出一行 JSON，不要代码围栏或额外文字：
{"tool":"elecanvs_summary","deviceCount":3,"wireCount":2,"netCount":1}
JSON 中的数值必须来自工具返回值，不要自行猜测。'
```

### 指令与测试数据

- 图纸 ID：`model-e2e-minimal`。
- 设备：`PS1`（测试电源）、`K1`（测试继电器）、`H1`（测试指示灯）。
- 导线：`E2E-001`（PS1.OUT+ → K1.A1）、`E2E-002`（K1.A2 → H1.X1）。
- 网络：`E2E_24V`。
- 预期工具统计：`deviceCount=3`、`wireCount=2`、`netCount=1`。

### 结果

| 项目 | 结果 |
| --- | --- |
| 开始时间 | 2026-12-24 18:29:42 左右 |
| 脚本内计时 | **4.51 秒** |
| 子进程退出码 | **0** |
| 终止信号 | 无 |
| 超时 | 无 |
| 失败分类 | `success` |
| 临时目录清理 | 已确认不存在 `examples/.model-e2e-6033/` |

最终 stdout：

```json
{"tool":"elecanvs_summary","deviceCount":3,"wireCount":2,"netCount":1}
```

自动验证摘要：

```text
PASS exitZero: expected=exit 0，无超时; actual=exit 0
PASS resultJson: expected=最终 stdout 含单行 JSON 对象; actual=found
PASS toolName: expected=工具名 elecanvs_summary; actual=elecanvs_summary
PASS counts: expected={"deviceCount":3,"wireCount":2,"netCount":1}; actual={"deviceCount":3,"wireCount":2,"netCount":1}
PASS 真实模型 E2E（success）
```

### 真实工具轨迹证据

本次会话持久化日志：

```text
~/.dsh/sessions/--Users-han24-m5air-gitw-deepseek-harness--/
  session-b1f3ab2d-d564-4d9e-97ed-2c83609bff1f/session.v3.jsonl.zstd
```

日志中的关键事件（已用本机 `zstd -dc` 解压检查）：

```text
seq=18  tool/call
  name: elecanvs_summary
  arguments: {"path": ".model-e2e-6033/model-e2e.elecanvs.json"}

seq=19  tool/result
  isError: false
  id: model-e2e-minimal
  deviceCount: 3
  wireCount: 2
  netCount: 1
  devices: PS1, K1, H1
  nets: E2E_24V
  wireSample: E2E-001 (PS1.OUT+ -> K1.A1), E2E-002 (K1.A2 -> H1.X1)

seq=22  assistant/message
  {"tool":"elecanvs_summary","deviceCount":3,"wireCount":2,"netCount":1}
```

这证明统计值来自真实插件工具执行，而不是模型仅复述指令中的预期值。

## 其他验证

- `pnpm exec prettier --write scripts/verify-model-e2e.mjs`：通过。
- `node --check scripts/verify-model-e2e.mjs`：通过。
- `--dry-run`：通过；只打印命令与图纸内容，未调用模型、未创建临时目录。
- 启动失败分支：使用不存在的 `DSH_REPO` 运行，脚本输出 `FAIL 真实模型 E2E: spawn pnpm ENOENT` 并以 1 退出；随后确认临时目录已清理。
- 未改动现有 `src`、`package.json`、README、CHANGELOG、`docs/PLAN.md` 或 `docs/SESSION_HANDOFF.md`，未新增依赖，未执行 git 命令。

## 失败分类与后续建议

脚本当前可区分：

| 分类 | 含义 |
| --- | --- |
| `success` | 退出码 0，最终 JSON、工具名和统计值全部匹配 |
| `timeout` | 超过 `--timeout`，终止子进程组 |
| `credentials_or_auth` | stderr/stdout 含 401、403、无效或缺失凭据等特征 |
| `dsh_process_error` | dsh 非零退出，且不属于上述凭据或信号问题 |
| `terminated_by_signal` | 子进程被信号终止 |
| `missing_tool_evidence` | 输出中无法确认 `elecanvs_summary` |
| `invalid_result_json` | 退出码为 0，但最终 stdout 没有可解析 JSON |
| `incorrect_summary_counts` | JSON 中统计值与测试图纸不符 |

建议：

1. 将本脚本作为发布前真实模型 smoke test；需确保执行环境已配置有效 dsh 模型凭据。
2. 如需更严格的工具轨迹门禁，可在 CI 中保留并解析 dsh 会话日志；当前无新增依赖的实现刻意只把日志作为辅助证据。
3. 后续若增加写任务，应继续使用独立临时图纸和 `preview_patch`，并明确断言原文件未变化。

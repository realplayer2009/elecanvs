# ERC 规则包（Rule Packs）

规则包让同一个确定性 ERC 引擎按项目选择规则级别与启用范围。内置三套预设：

- `10kv`：10 kV 开关柜二次回路；
- `robot`：机器人控制柜与线束；
- `general-cabinet`：通用控制柜。

规则包只改变检查策略，不修改图纸。相同图纸、相同规则包与相同引擎版本始终得到相同结果。
不传规则包的 `runErc(doc)` 行为保持不变。

## 规则码与级别

下表“规则 id”是规则包配置使用的稳定标识；“问题码”是 `ErcIssue.code`。
问题码中的 `ERR` / `WARN` / `INFO` 前缀表示内置语义，**覆盖级别后前缀不会改名**；执行门禁应读取 `issue.severity`，不要解析前缀。

| 规则 id                 | 问题码                                                                                    | 含义                                       | 默认级别                                   | `10kv`    | `robot`   | `general-cabinet` |
| ----------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------ | --------- | --------- | ----------------- |
| `invalid-endpoint`      | `ERR_INVALID_ENDPOINT`                                                                    | 导线指向不存在的设备、母线或引脚           | error                                      | error     | error     | error             |
| `dc-short`              | `ERR_DC_SHORT`                                                                            | 电源正负极直连短路风险                     | error                                      | error     | error     | error             |
| `missing-gauge`         | `WARN_MISSING_GAUGE`                                                                      | 导线缺少线径 / 截面积                      | warning                                    | **error** | warning   | warning           |
| `unassigned-net`        | `INFO_UNASSIGNED_NET`                                                                     | 导线未绑定逻辑 `netId`                     | info                                       | info      | info      | info              |
| `duplicate-wire-label`  | `WARN_DUPLICATE_WIRE_LABEL`                                                               | 同一线号出现在不同网络                     | warning                                    | **error** | warning   | warning           |
| `ct-open-circuit`       | `WARN_CT_OPEN_CIRCUIT`                                                                    | CT 二次侧开路风险                          | warning                                    | **error** | 关闭      | 关闭              |
| `dangling-pin`          | `WARN_DANGLING_PIN`                                                                       | 设备或母线非可选引脚悬空                   | warning                                    | warning   | warning   | **info**          |
| `ct-ungrounded`         | `WARN_CT_UNGROUNDED`                                                                      | CT 二次侧 S2 无可靠一点接地路径            | warning                                    | **error** | 关闭      | 关闭              |
| `can-termination`       | `WARN_CAN_NO_TERMINATION` / `INFO_CAN_SINGLE_TERMINATION` / `WARN_CAN_EXCESS_TERMINATION` | CAN 终端电阻数量为 0 / 1 / 超过 2          | warning（单终端问题为 info）               | 关闭      | **error** | warning           |
| `sheet-hierarchy`       | `ERR_SHEET_CYCLE` / `ERR_BROKEN_CHILD_SHEET` / `WARN_UNBOUND_SHEET_PORT`                  | 图纸层级循环、子图链接失效、跨层接口未绑定 | error（未绑定端口问题可为 warning / info） | error     | error     | error             |
| `cross-sheet-reference` | `ERR_INVALID_ENDPOINT` / `WARN_REFERENCE_TARGET_SHEET`                                    | 跨图引用缺少信号或指向不存在的图纸         | warning（缺少信号问题为 error）            | warning   | warning   | warning           |

`sheet-hierarchy` 与 `cross-sheet-reference` 都可产生问题码，但它们是不同规则；规则包始终按**规则 id**覆盖，不会把同名问题码混为一项。
例如 `10kv` 将 `cross-sheet-reference` 覆盖为 warning 时，该规则产生的“缺少信号”问题也会成为 warning，但不会影响 `invalid-endpoint` 规则。

## API

### 使用内置预设

```ts
import { getRulePack, runErcWithRulePack } from '@elecanvs/ir'

const pack = getRulePack('10kv')
const issues = runErcWithRulePack(document, pack.id)

// 字符串与规则包对象等价
const sameIssues = runErcWithRulePack(document, pack)
```

未知预设 id 抛出 `RangeError`，不会静默回退到默认规则。

### 项目自定义规则包

项目可把选择保存在项目配置中，每次执行 ERC 时显式传入。规则包是可序列化 JSON，不依赖时间、环境或模型。

```json
{
  "id": "project-a",
  "name": "A 项目审图策略",
  "description": "线径与 CAN 拓扑作为阻塞项",
  "rules": {
    "missing-gauge": { "severity": "error" },
    "can-termination": { "severity": "error" },
    "ct-open-circuit": { "enabled": false }
  }
}
```

```ts
import { parseRulePack, runErcWithRulePack } from '@elecanvs/ir'

const pack = parseRulePack(projectConfig.rulePack)
const issues = runErcWithRulePack(document, pack)
```

- 未列出的规则沿用内置默认级别与启用状态；
- `enabled: true` 表示启用（默认即启用），`enabled: false` 表示关闭；
- `severity` 只能是 `error`、`warning`、`info`；
- 未知规则 id、未知字段、错误类型或空名称 / id / 描述抛出 `TypeError`；
- `parseRulePack` 不修改输入，返回冻结的规范化副本；
- `rulePackToProfile(pack)` 可把规则包转换为现有 `ErcProfile`，与旧 profile 机制复用同一执行入口。

规则包只配置内置 ERC 规则。需要新增检查逻辑时，继续使用现有 `runErcWithProfile(doc, profile, extraRules)` 扩展机制。

## 正反例 fixture

每条内置规则都有一份会触发的问题文档片段和一份不会触发的对照片段，定义在
[rulePacks.test.ts](../packages/ir/src/erc/rulePacks.test.ts) 的 `RULE_FIXTURES` 中。
测试会逐条运行正反例，并对三套预设逐项验证覆盖级别与关闭状态。

| 规则 id                 | 正例（应触发）                  | 反例（不应触发）                 |
| ----------------------- | ------------------------------- | -------------------------------- |
| `invalid-endpoint`      | 导线指向不存在的引脚            | 两端引脚均存在                   |
| `dc-short`              | `power_pos` 与 `power_neg` 直连 | 正极接普通负载端口               |
| `missing-gauge`         | 导线无 `gauge`                  | 导线填写 `1mm²`                  |
| `unassigned-net`        | 导线无 `netId`                  | 导线绑定 `N1`                    |
| `duplicate-wire-label`  | 线号 `101` 用于两个不同网络     | 两个网络使用 `101` / `102`       |
| `ct-open-circuit`       | CT 的 S2 未连接                 | CT 的 S1 / S2 均连接             |
| `dangling-pin`          | 普通引脚未连接                  | 未连接引脚标记 `optional: true`  |
| `ct-ungrounded`         | CT S2 接测量设备但无接地路径    | CT S2 网络连接到 `ground_symbol` |
| `can-termination`       | CAN 网络无终端电阻              | CAN 网络接入两个终端电阻         |
| `sheet-hierarchy`       | S1 / S2 互相作为父图形成循环    | S2 → S1 的无环层级               |
| `cross-sheet-reference` | 引用无信号且目标图纸不存在      | 引用有信号 `101` 且目标图纸存在  |

## 验证

```bash
pnpm --filter @elecanvs/ir test
pnpm --filter @elecanvs/ir typecheck
```

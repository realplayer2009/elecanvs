# RFC 0002：可序列化 ERC 规则包与领域预设

- 状态：`accepted`
- 作者：elecanvs 维护者
- 创建：2026-12-26（回填示例）
- 最近更新：2026-12-26
- 关联文档：[RULE_PACKS.md](../RULE_PACKS.md)
- 替代：无

> **示例说明**：本文是 RFC 流程的已完成示例，回填仓库中已经实现的 ERC 规则包设计；不代表实现与 RFC 曾同时提交。

## 摘要

在现有确定性 ERC 引擎上增加可序列化规则包，使项目可以为每条规则设置启用状态与严重级别，并提供 10 kV、机器人线束、通用控制柜三套预设。规则包只改变检查策略，不修改图纸，也不依赖模型或环境。

## 动机

不同工程对同一问题的阻塞级别不同：10 kV 二次回路通常把 CT 开路、线号重复和缺少线径视为错误，机器人线束更关心 CAN 拓扑，而通用控制柜可能只把悬空引脚视为提示。只靠调用方临时修改 profile，难以复现、分享和审计。

## 目标

- 规则包可用纯 JSON 保存、审查和版本控制。
- 相同图纸、规则包与引擎版本得到相同结果。
- 未传规则包的 `runErc(doc)` 行为保持不变。
- 规则级覆盖不与问题码前缀或不同规则的同名问题码混淆。

## 非目标

- 不在规则包中定义任意代码、正则执行或远程插件。
- 不让规则包修改图纸、自动修复连线或替代 ERC 执行引擎。
- 不承诺不同引擎版本对新增规则产生完全相同的问题集合。

## 设计

### 数据模型

规则包包含 `id`、`name`、`description` 与 `rules`。`rules` 的键是稳定规则 id，值支持：

```json
{
  "enabled": true,
  "severity": "error"
}
```

`severity` 只接受 `error`、`warning`、`info`。未列出的规则沿用内置默认级别与启用状态。`parseRulePack` 严格拒绝未知规则 id、未知字段、错误类型和空名称，并返回冻结的规范化副本。

### 领域预设

- `10kv`：强化线径、线号与 CT 相关规则，关闭 CAN 终端规则。
- `robot`：强化 CAN 终端规则，关闭 CT 二次规则。
- `general-cabinet`：采用通用控制柜级别，将悬空引脚降为 info。

### API 与执行

```ts
import { getRulePack, parseRulePack, runErcWithRulePack } from '@elecanvs/ir'

const pack = getRulePack('10kv')
const issues = runErcWithRulePack(document, pack.id)
const custom = parseRulePack(projectConfig.rulePack)
```

`rulePackToProfile(pack)` 将规则包适配为既有 `ErcProfile`，复用同一执行入口。门禁读取 `issue.severity`，不得解析问题码中的 `ERR` / `WARN` / `INFO` 前缀，因为覆盖级别不会改变历史问题码。

### 兼容性

规则 id 在已发布 minor 内保持稳定。新增规则或预设是兼容扩展；重命名 / 删除规则 id、改变 `parseRulePack` 对既有合法输入的接受行为属于破坏性变更。规则包版本与 IR `schemaVersion` 独立，文档必须记录引擎版本与预设快照以便复现。

## 替代方案

### 只使用调用方自定义 profile

复用成本低，但配置无法严格验证，也难以在项目间共享；会继续产生重复且不可复现的级别覆盖。

### 在 JSON 中允许规则函数或脚本

更灵活，但会引入代码执行、沙箱、跨浏览器 / Node 差异和安全审计成本，超出确定性检查策略的需要。

### 按问题码配置严重级别

配置直观，但一个规则可能产生多个问题码，不同规则也可能共享问题码；无法精确关闭或调整“规则”，因此选择稳定规则 id。

## 影响

- 在 `packages/ir/src/erc` 增加规则包解析、预设与 profile 适配，不改变默认 `runErc`。
- 每条内置规则需要正反例 fixture，三套预设需要逐项断言覆盖级别。
- 调用方在保存 ERC 结果时应保留规则包与引擎版本，否则未来难以解释级别变化。

## 验收标准

- [x] 三套预设与自定义 JSON 解析 API 有单元测试。
- [x] 每条规则都有正反例 fixture，并验证预设中的启用状态与严重级别。
- [x] 未知规则、未知字段、非法级别与非法类型被拒绝。
- [x] 默认 `runErc(doc)` 行为不变，规则包不会修改输入文档。
- [x] [RULE_PACKS.md](../RULE_PACKS.md) 记录规则 id、问题码、API 与复现方式。

## 决策记录

- 2026-12-26：接受。设计已实现于 `@elecanvs/ir`，本文作为治理流程示例回填。

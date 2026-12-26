# 脱敏工程示例库

本目录收录 4 个可导入 elecanvs 编辑器的工程示例，用于读图、改图、ERC 诊断、BOM / 接线表导出与 AI 工具联调。

> **来源与边界**：这些不是客户原图，而是依据常见电气工程拓扑重构的脱敏虚构样例。客户名、地址、联系人、账号与具体厂商型号均已移除或替换为通用值；每个设备带 `meta.sourceType = "deidentified-fictional"`，文档描述标注「脱敏示例」。它们只用于软件演示和技术教学，不构成施工图，不可直接用于现场接线。

## 示例清单

| 文件                                                                           | 规模                     | 用途                                            | 推荐练习                                               |
| ------------------------------------------------------------------------------ | ------------------------ | ----------------------------------------------- | ------------------------------------------------------ |
| [水泵机组控制柜](../examples/real-world/pump-skid-control.elecanvs.json)       | 1 页 / 6 设备 / 11 导线  | 小型 24V 控制柜：电源、液位采集、启停与故障指示 | 从 PS1 追踪到 KM1；核对线号 101/102；导出 BOM 与接线表 |
| [10kV 馈线保护改造](../examples/real-world/10kv-feeder-retrofit.elecanvs.json) | 2 页 / 17 设备 / 18 导线 | 10kV 馈线保护二次回路，含互感器与测控装置       | 多页导航；检查 CT 回路与保护出口；导出整本 PDF         |
| [变频水泵机组柜](../examples/real-world/vfd-pump-skid.elecanvs.json)           | 2 页 / 19 设备 / 23 导线 | 变频动力、控制使能与保护接地                    | 追踪电机 U/V/W；区分动力与控制网络；检查接地           |
| [机器人装配工作站](../examples/real-world/robot-assembly-cell.elecanvs.json)   | 2 页 / 18 设备 / 38 导线 | 伺服驱动、编码器、CAN 与安全急停                | 追踪 CAN_H/CAN_L；查看跨图引用与安全链；运行 ERC       |

## 如何导入编辑器

1. 在仓库根目录运行 `pnpm run dev`，打开终端给出的编辑器地址。
2. 右侧切换到「导入导出」，点击「导入 JSON / YAML / QET」。
3. 选择上表中的 `.elecanvs.json`。编辑器会解析 JSON 并运行 `validateDocument`；若存在问题，会在状态栏显示 issues。
4. 导入成功后检查页数、设备与跨图引用，按 `Ctrl+S` 下载当前图纸的 IR JSON 副本。
5. 建议在副本上练习 Patch、端子排编辑或 AI 改图，避免把练习结果写回示例 fixture。

详细按钮与格式边界见 [导入导出教程](tutorials/05-import-export.md)，项目包格式见 [PROJECT_FORMAT.md](PROJECT_FORMAT.md)。

## 校验与 CI 接入

```bash
pnpm --filter @elecanvs/ir build
node scripts/verify-examples.mjs
pnpm run docs:verify
```

[`scripts/verify-examples.mjs`](../scripts/verify-examples.mjs) 只扫描 `examples/real-world/*.elecanvs.json`，不会扫描或改写既有 fixture。它检查：

- 文件数量为 3–5 个，且每个文件包含设备和导线；
- `validateDocument` 与 `validateDocumentSchema` 均通过；
- 每个设备有脱敏来源标记，文档描述有脱敏说明；
- JSON 中不出现邮箱或可能的中国大陆手机号（避免把端口坐标小数误判为号码）。

该脚本已被 [`docs:verify`](../scripts/verify-docs.mjs) 调用，因此现有文档门禁会同时校验示例库，无需新增依赖或修改测试 fixture。

## 尚未交付

- **教程视频**：尚未录制与发布；当前只提供图文教程与可导入示例。后续需单独制作脚本、字幕与演示素材，不能将本文视为视频交付。
- **外部真实项目贡献流程**：脱敏审查 checklist 与贡献者入口仍待补齐；当前示例由维护者按通用拓扑重构。

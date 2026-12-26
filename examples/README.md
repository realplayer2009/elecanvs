# elecanvs 示例库

本目录包含可用于编辑器导入、AI 工具联调与自动化测试的 `.elecanvs.json` 图纸。既有文件是测试与编辑器的固定 fixture，请勿覆盖。

- [`real-world/`](real-world/)：4 个去标识化工程示例（60 个设备、90 条导线），覆盖小型控制柜、10kV 馈线改造、变频水泵柜与机器人工作站。
- `10kv-secondary.elecanvs.json`、`robotics-harness.elecanvs.json`、`cabinet-wiring.elecanvs.json`：既有 10kV、机器人及通用控制柜样例。
- `nested-control-cabinet.elecanvs.json`：三层嵌套、跨图引用与多页图册示例。
- `iec-designation-cross-references.elecanvs.json`：IEC 81346 / GB/T 5094 结构代号与线圈—触点跨页互引示例，见[代号与图纸约定](../docs/DESIGNATION.md)。
- `ld-b10-field-wiring.json`、`ld-b10-terminal-wiring.json`：编辑器现场接线与端子布局测试数据。
- `robotics-harness.yml`：WireViz 导入示例。
- `symbols/`、`symbol-packs/`：QET / KiCad / SVG / Symblr 符号与符号包导入示例。

完整用途、来源与[导入步骤](../docs/EXAMPLES.md#如何导入编辑器)见 [工程示例说明](../docs/EXAMPLES.md)。

## 校验

先构建 IR，再校验脱敏示例库：

```bash
pnpm --filter @elecanvs/ir build
node scripts/verify-examples.mjs
pnpm run docs:verify
```

`docs:verify` 已包含 `verify-examples.mjs`，不会修改任何示例文件。校验要求每个文件通过 `validateDocument` 与 `validateDocumentSchema`，并带脱敏来源标记与无联系方式检查。

## 导入编辑器

启动 `pnpm run dev`，在右侧打开「导入导出」→「导入 JSON / YAML / QET」，选择 `.elecanvs.json`；校验成功后检查图纸，再按 `Ctrl+S` 另存。教学与导入边界见 [导入导出教程](../docs/tutorials/05-import-export.md)。

> 所有 `real-world/` 示例均为按常见工程拓扑重构的脱敏虚构样例，不含真实客户、地址、联系人或厂商型号；不构成施工图，不可直接用于现场接线。

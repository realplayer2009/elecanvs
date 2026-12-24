# elecanvs 分步教程

本系列用 5 个短任务带你从第一张电气接线图走到多页图纸、端子排、AI 协作和格式交换。所有按钮、工具名与示例均按当前仓库实现编写；代码块中的 IR/Patch 示例由 [`scripts/verify-docs.mjs`](../../scripts/verify-docs.mjs) 实际校验。

> 版本说明：`.elecanvs` 单文件项目包与版本历史属于 Sprint 7 的规划功能，尚未作为稳定功能写进本教程。当前请先用 `Ctrl+S` 下载的 IR JSON 文件保存工作成果。

## 前置条件

- Node.js ≥ 22.13 与仓库 `packageManager` 指定的 pnpm 版本。
- 已在本仓库执行 `pnpm install`。
- 涉及插件时，先执行 `pnpm run build`，并准备一个可用的 `deepseek-harness`（dsh）安装与模型凭据。

## 教程索引

| 教程 | 你将完成什么 | 预计耗时 | 前置条件 | English |
| --- | --- | --- | --- | --- |
| [01 首张电气接线图](01-first-diagram.md) | 新建、放符号、改属性、接线、整理、校核、保存与导出 | 20–30 分钟 | Node.js、pnpm、已安装依赖 | [English](en/01-first-diagram.md) |
| [02 多页与多层嵌套](02-multi-sheet.md) | 页签、图纸树、子页、复制排序、级联删除、跨图引用与整本 PDF | 25–35 分钟 | 已完成教程 01 或了解画布基本操作 | [English](en/02-multi-sheet.md) |
| [03 端子排与短接组](03-terminal-strip.md) | 参数化孔位、双向高亮、1-2 / 3-4-5 短接、专项校核与导出 | 25–35 分钟 | 已完成教程 01 | [English](en/03-terminal-strip.md) |
| [04 AI 工作流](04-ai-workflow.md) | 挂载 22 个工具、真实模型 E2E、Patch 预览/应用/撤销与排错 | 30–45 分钟 | Node.js、pnpm、dsh 与模型凭据 | [English](en/04-ai-workflow.md) |
| [05 导入导出与保真度](05-import-export.md) | IR / WireViz / QET 导入，SVG/PNG/PDF/XLSX/DXF/CSV 导出与限制 | 20–30 分钟 | 已完成教程 01，有测试文件更佳 | [English](en/05-import-export.md) |

## 如何开始

```bash
pnpm install
pnpm run build
pnpm run dev
```

打开终端输出的地址（默认 `http://127.0.0.1:5178`）。只想检查打包后的独立服务器时，使用：

```bash
pnpm run start
```

独立服务器默认端口为 `5190`，可用 `--port`、`--host`、`--no-open` 调整。

## 教程规范与校验

每篇均包含目标、前置条件、编号步骤、预期结果、常见问题与相关文档。编辑教程后可运行：

```bash
node scripts/verify-docs.mjs
```

脚本检查教程完整性、相对链接、命令与脚本引用、dsh 工具名，并用真实 `@elecanvs/ir` 执行 `json elecanvs-patch` 示例和校验 `json elecanvs-doc` 示例。若 IR 尚未构建，请先执行 `pnpm --filter @elecanvs/ir build`。

## 相关文档

- [中文使用说明书](../USER_GUIDE.md) · [English User Guide](../USER_GUIDE.en.md)
- [仓库首页](../../README.md)
- [真实模型 E2E 记录](../MODEL_E2E.md)
- [导出保真度与已知限制](../FIDELITY.md)
- [快捷键面板](../USER_GUIDE.md#14-快捷键)（在编辑器中按 `?` 可直接打开）

# elecanvs step-by-step tutorials

These five short projects take you from your first wiring diagram to multi-sheet drawings, terminal strips, AI-assisted editing, and format exchange. Button names, tool names, and examples follow the current repository implementation. The IR/Patch examples in fenced code blocks are executed or validated by [`scripts/verify-docs.mjs`](../../../scripts/verify-docs.mjs).

> Version note: the single-file `.elecanvs` project package and version history are planned Sprint 7 features and are not documented here as stable functionality. For now, preserve your work by downloading the IR JSON file with `Ctrl+S`.

## Prerequisites

- Node.js ≥ 22.13 and the pnpm version declared in the repository's `packageManager` field.
- `pnpm install` has been run in this repository.
- For plugin workflows, run `pnpm run build` and prepare a working `deepseek-harness` (dsh) installation with model credentials.

## Tutorial index

| Tutorial | What you will complete | Time | Prerequisites | 中文 |
| --- | --- | --- | --- | --- |
| [01 First wiring diagram](01-first-diagram.md) | Create a sheet, place symbols, edit properties, wire, route, check, save, and export | 20–30 min | Node.js, pnpm, installed dependencies | [中文](../01-first-diagram.md) |
| [02 Multi-sheet drawings and nested hierarchies](02-multi-sheet.md) | Tabs, sheet tree, child sheets, copy/order, cascade deletion, references, and booklet PDF | 25–35 min | Tutorial 01 or basic canvas experience | [中文](../02-multi-sheet.md) |
| [03 Terminal strips and shorting groups](03-terminal-strip.md) | Parametric holes, bidirectional highlighting, `1-2` / `3-4-5` shorting, checks, and exports | 25–35 min | Tutorial 01 | [中文](../03-terminal-strip.md) |
| [04 AI workflow](04-ai-workflow.md) | Mount 22 tools, run a real-model E2E, preview/apply/undo patches, and troubleshoot | 30–45 min | Node.js, pnpm, dsh, and model credentials | [中文](../04-ai-workflow.md) |
| [05 Import, export, and fidelity](05-import-export.md) | IR / WireViz / QET import; SVG/PNG/PDF/booklet/XLSX/DXF/CSV export and limitations | 20–30 min | Tutorial 01; test files are helpful | [中文](../05-import-export.md) |

## Start here

```bash
pnpm install
pnpm run build
pnpm run dev
```

Open the address printed by Vite (by default, `http://127.0.0.1:5178`). To use the built standalone server instead:

```bash
pnpm run start
```

The standalone server uses port `5190` by default. Use `--port`, `--host`, and `--no-open` to adjust it.

## Validate the tutorials

Every tutorial contains a goal, prerequisites, numbered steps, expected result, troubleshooting, and related documentation. After editing, run:

```bash
node scripts/verify-docs.mjs
```

The script checks tutorial completeness, relative links, command and script references, and dsh tool names. It also executes `json elecanvs-patch` examples and validates `json elecanvs-doc` examples with the real `@elecanvs/ir` package. Build IR first if necessary:

```bash
pnpm --filter @elecanvs/ir build
```

## Related documentation

- [English User Guide](../../USER_GUIDE.en.md) · [中文使用说明书](../../USER_GUIDE.md)
- [Repository home](../../../README.md)
- [Real-model E2E record](../../MODEL_E2E.md)
- [Export fidelity and known limitations](../../FIDELITY.md)
- Press `?` in the editor to open the shortcuts panel.

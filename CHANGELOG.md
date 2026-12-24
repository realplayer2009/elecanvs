# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - 0.2.0

### Added

- **Round 1 — Wire editing & persistence**: Independent dragging of wire segments, bend vertices, and labels in `@elecanvs/editor` with full IR persistence (`scripts/verify-wire-drag.mjs`).
- **Round 2 — Parametric terminal blocks**: Configurable terminal hole counts/orientations and dynamic DIN-rail SVG rendering in `@elecanvs/terminal-plugin` and `@elecanvs/editor`, plus new `terminal_configure` tool (9 `terminal_*` tools total; `scripts/verify-terminal-config.mjs`).
- **Round 3 — Bidirectional highlight & label avoidance**: Bidirectional highlighting between canvas terminal holes and the right-side Terminal Strip panel, plus robotics CAN bus label collision avoidance (`scripts/verify-round3.mjs`).
- **Round 4 — `dsh` 21-tool integration**: Full overlay integration via `cordis.patch.yml` (12 `elecanvs_*` + 9 `terminal_*` tools), Cordis/ToolRuntime validation, and `postMessage` bridge verification.
- **Multi-sheet drawings**: Sheet/Folio support (`@elecanvs/ir` `sheets.ts`), sheet switching bar in `@elecanvs/editor`, cross-sheet reference navigation (property jump & canvas double-click), rename, empty sheet creation, and non-empty sheet delete protection (`scripts/verify-sheets.mjs`).
- **Cabinet wiring & symbols**: Expanded `@elecanvs/symbols` to **59** IEC 60617 / GB/T 4728 and robotics SVG symbols, added cabinet wiring sample (`cabinet-wiring.elecanvs.json`), editable function-module pins, grouping boxes, cross-sheet references, and AC power buses.
- **Canvas text annotations**: Added a text tool outside the symbol palette with multiline content, font size, color, drag/resize, undo/redo, and IR persistence.
- **LD-B10 field wiring sample**: Added a 45-device / 137-wire built-in sample reproducing the JP3/I1/JP4/JP7/JP8 terminal wiring layout and field devices.
- **Phase 2 — Bilingual editor & symbol documentation**: Complete zh/en interface (`i18n.tsx`, toolbar EN/中文 switch persisted in localStorage, all panels/status messages/dialogs localized); every one of the 67 symbols now carries `nameEn`, `descriptionZh`, `descriptionEn`, `usage`, `keywords` and `aliases` (`symbolDocs.ts`), with a bilingual component-detail card (description in both languages, ports, default tag, domain, aliases).
- **Phase 2 — Symbol discovery**: Weighted bilingual symbol search (`searchSymbols`: name/nameEn/id/aliases/keywords/descriptions, prefix/exact bonuses, AND semantics), category/standard/domain filters, favourites, **recently used** (recency-ordered, max 8), and custom-symbol JSON import/removal persisted in localStorage.
- **Phase 2 — Multi-sheet UX**: Sheet properties card (name/folio/description), duplicate sheet, drag-to-reorder sheets (pins legacy item ownership before reordering), cascade deletion of non-empty sheets with confirmation and Undo restore (`removeSheetCascade` in `@elecanvs/ir`).
- **Phase 2 — Canvas operations & accessibility**: Align left/center/right/top/middle/bottom, distribute horizontally/vertically, arrow-key nudge, grid toggle, shortcut help dialog (`?`), `Ctrl/⌘+S` download IR JSON, `Ctrl/⌘+F` focus symbol search, ARIA tab/dialog roles and keyboard navigation.
- **Phase 2 — Performance**: ELK auto-layout moved into a dedicated Web Worker (`elkWorker.ts`, ~1.48 MB async chunk, automatic main-thread fallback); reproducible 500/1000/2000-item benchmark (`packages/editor/scripts/benchmark.mjs`) and results documented in `docs/PERFORMANCE.md`.
- **Phase 0 engineering & governance**:
  - ESLint 10 flat config (`eslint.config.js`), Prettier (`.prettierrc.json` / `.prettierignore`), and root scripts (`lint`, `format`, `format:check`, `verify`).
  - GitHub Actions CI (`.github/workflows/ci.yml`) with Node 20/22 matrix, license/browser-boundary policy checks, Dependabot, PR template, and issue templates.
  - Open-source governance docs: `CHANGELOG.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, and `docs/DEPENDENCIES.md`.

### Fixed

- **Power bus semantics & exports**: Unified `resolveWireEndpoint` across validation, tracing (`deviceIds` / `powerBusIds` / `endpointIds`), terminal strip peer labels, exporters, Patch/Diff, and global ID uniqueness across all five entity types.
- **Editor synchronization & MiniMap**: Synchronous X6 rendering with scheduler queue cleanup, `async: false` MiniMap updates, and DOM cleanup before rebuild to eliminate stale cells after Diff preview or Undo.
- **Routing, ELK groups & UX polish**: Eliminated Manhattan router fallback warnings, refitted ELK layout group bounds, and refined cabinet/10kV sample layouts and editor styles.
- **Browser/Node separation**: Split `@elecanvs/terminal-plugin` into isomorphic `.` and Node `./dsh` entries to prevent `node:fs`/`node:path` leaks into Vite builds.

## [0.1.0] - 2026-12-23

### Added

- Initial MIT-licensed monorepo with 6 workspace packages:
  - `@elecanvs/ir`: Electrical diagram JSON IR, validator, circuit tracer, ERC engine, Patch/Diff, BOM/wire list/terminal CSV/WireViz YAML exporters, and 10kV secondary & robotics harness samples.
  - `@elecanvs/symbols`: IEC 60617 / GB/T 4728 and robotics harness SVG symbol library with port anchor metadata.
  - `@elecanvs/importers`: Zero-GPL WireViz YAML importer, QElectroTech `.qet` XML importer, and AutoCAD DXF R12 ASCII exporter.
  - `@elecanvs/terminal-plugin`: Standalone DIN-rail terminal strip engine with SVG, printable HTML, CSV, Markdown outputs, jumpers, auto-renumbering, terminal ERC, and `dsh` tools.
  - `@elecanvs/dsh-plugin`: Server-side `dsh` Cordis plugin (`elecanvs_*` tools) and browser sidebar tab bridge (`./client`).
  - `@elecanvs/editor`: React 19 + AntV X6 v3 + `elkjs` interactive electrical wiring diagram editor with 6 right-hand panels (Properties, Trace, ERC, Terminal Strip, AI Patch, Import/Export).
- `cordis.patch.yml` overlay patch for mounting into `deepseek-harness` (`dsh`).
- Headless Chrome CDP verification scripts under `scripts/`.

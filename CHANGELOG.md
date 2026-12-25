# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **Wire number / circuit labels hidden by default (2026-12-25)**: `Wire.labelVisible` now defaults to hidden when absent and the Properties panel checkbox becomes opt-in to show the label. Label data, connectivity and exports are unchanged; `wireToX6Edge` renders the label text and background only when `labelVisible === true`. Docs, unit tests and E2E updated.

### Added

- **Hierarchical sheet paths in KiCad netlist export (2026-12-25)**: `exportKicadNetlist` now emits one `(sheet (number …) (name …) (tstamps …))` row per sheet following the `doc.sheets` hierarchy (first root `/`, children `/Parent/Child/`, tstamps derived from SHA-256 of the sheet ids, `folioNumber` used as the number when set) and writes each component's `Sheetname` / `Sheetfile` / `sheetpath` from its `sheetId`. `Sheetfile` prefers the parent block device's `meta.kicadSheetFile`, else `<sheet.id>.kicad_sch`; single-sheet documents keep the legacy `/` output byte for byte. Three new unit tests.
- **KiCad `bus` / `bus_entry` support (2026-12-25)**: `importKicadSchematic` now reads `(bus …)` as geometry only (`stats.buses`, included in bounds; not electrically connected because a KiCad bus is a bundle of nets) and `(bus_entry (at …) (size …))` as a two-point conductor segment (`stats.busEntries`) that joins the wires at both ends. Labels sitting on a bus (e.g. `D[0..7]`) no longer produce an orphan-label warning or a bogus net, and `bus` / `bus_entry` are no longer counted as unsupported. Bus member expansion is still out of scope; same-named net labels keep merging by name. Two unit tests and the golden fixture were updated.
- **Multi-file hierarchical KiCad import in the editor (2026-12-25)**: the Import / Export picker now accepts several `.kicad_sch` files at once. `kicadImportFiles.ts` (`planKicadImport`) picks the root (a file no other selected file references, preferring the one that references the most selected files; cycles fall back to the first candidate), keys the child texts by basename for `importKicadSchematic(text, { sheetFiles })`, reports duplicate basenames and unused files, and the status bar now shows the sheet count (`N 张图纸 / ...`). Covered by `kicadImportFiles.test.ts` (11) and `e2e/kicad-multi-import.spec.ts` (1, added to the release E2E gate: 33 tests / 11 files).
- **Desktop bundles for macOS (arm64) and Windows (x64) (2026-12-25)**: `pnpm run desktop:package` (script `scripts/package-desktop.mjs`, zero new dependencies) packages the Vite build and `scripts/standalone-server.mjs` into `elecanvs-<version>-macos-arm64.zip` (`Elecanvs.app`) and `elecanvs-<version>-windows-x64.zip` (`Elecanvs.cmd`), reusing the installed Node.js `>=22.13`. Each bundle carries `SHA256SUMS.txt`, a `manifest.json` and a README; the CLI also writes `.sha256` sidecars and `desktop-manifest.json`, using a deterministic zip writer (fixed timestamps, CRC32). `scripts/standalone-server.mjs` learns `--dist`/`ELECANVS_DIST`, resolves `dist/` next to itself inside a bundle, and its main-module guard now compares real paths so a symlinked launcher path (macOS `/tmp`) starts the server. CI runs `pnpm run desktop:test` + the standalone-server tests; the Release workflow uploads both desktop zips, sidecars and the manifest. See `docs/DESKTOP.md`.
- **Hierarchical KiCad schematic import (2026-12-25)**: `importKicadSchematic(text, { sheetFiles })` now imports `(sheet …)` symbols as sub-sheet block devices (`generic_component`, `meta.kicadSheetFile`), turns their `pin`s into block ports and creates interface devices (`terminal_block`, `meta.sheetInterface` / `interfacePortId` / `parentDeviceId`) from same-named `hierarchical_label`s, wiring parent and child across levels. Multi-level recursion, cycle / duplicate-file detection, missing-file and missing-label warnings, per-sheet nets (same-named labels are not merged across pages). The `elecanvs_import_kicad` dsh tool gains `sheetPaths` (up to 32 relative paths). Golden fixture and 6 new unit tests added; `pnpm run test` 822/822.

## [0.4.2] - 2026-12-25

### Fixed

- **Zoom percentage stayed at 100% (2026-12-25)**: the top-bar zoom readout subscribed to a non-existent X6 `scale:change` event. It now listens to `scale`, so the percentage follows zoom in/out, fit-to-canvas and wheel zoom.
- **Relay bank pitch field was unusable in the panel (2026-12-25)**: the pitch input shared a half-width grid cell with the 「恢复默认节距」 button, squeezing the number field into a sliver. The pitch row and the bulk contact-form row now span the full panel width, the input has a fixed 96 px width, and an E2E regression check asserts the input stays readable and never overlaps the reset button.
- **SPST-NO relay contact drawn open at rest (2026-12-25)**: the moving blade of a normally-open single-contact channel (both horizontal and vertical banks) now stops short of the NO fixed contact with a visible gap, instead of touching it and looking closed like an SPDT/NC contact. SPST-NC and SPDT channels still rest against NC as before. Covered by unit tests.

### Added

- **Dynamic viewport LOD for large diagrams (2026-12-25)**: large drawings (more than 120 devices) now render the cheap overview LOD while zoomed far out (below 45%) and restore full port labels once the user zooms in, wiring `viewportLod.ts` into the X6 `scale` event. Wire-dense diagrams (more than 300 wires) stay in overview at every zoom level. A zoom-driven LOD swap re-renders cells in place and keeps the current selection. Covered by `viewportLod.test.ts` and `e2e/dynamic-lod.spec.ts`.
- **Per-device tag / name label visibility (2026-12-25)**: the Properties panel's 「位号 / 名称标签」 group now has **显示位号** and **显示名称** switches. Hiding a label removes it from the canvas and from wire-routing obstacles while keeping its dragged position; the switches stay enabled while the device is locked and only affect display. Flags are stored in `Device.meta.tagLabelHidden` / `nameLabelHidden` and persist in IR export and draft restore. Symbols that draw their own text (annotations, note points, group boxes, cross-sheet references, power flags) have no switches. Covered by `deviceLabelVisibility.test.ts`, adapter unit tests and Playwright E2E.
- **Relay bank pitch (2026-12-25)**: relay banks gain a configurable pitch (`unitPitch`, 60–240 px, default 72 px instead of the legacy 96 px), so a 4-channel horizontal bank is now about 288 × 99 px. Applying a pitch rescales the bank footprint and port offsets while keeping port IDs, wires and nets intact; legacy banks without pitch metadata infer it from their stored size. The Relay banks panel adds a pitch input with a **Reset to default pitch** button; pitch is frozen while the device is locked. Unit tests and a Playwright E2E cover validation, horizontal/vertical layouts, SVG scaling, port alignment and legacy inference.
- **Note point annotations (2026-12-25)**: a new `note_point` annotation (palette **Annotation tools**) places a dot with multi-line, pixel-width word-wrapped explanation text. Dot style can be hollow, solid or hidden; font size (8–48) and colour are editable in Properties, and double-clicking a note point focuses its text field. Style is stored in `Device.meta` and the text in `Device.name`; note points do not rotate, scale, connect electrically or participate in ERC. Covered by `notePoint.test.ts` and Playwright E2E.

## [0.4.1] - 2026-12-25

### Fixed

- **Invisible device lock**: the canvas lock icon is removed entirely (no lock node, no lock-shaped routing obstacle). Locking still prevents moving, nudging, aligning, rotating, scaling and deleting a device, and is toggled from the **Component lock** area in Properties; the locked state persists in `Device.meta.locked`.
- **Relay banks: per-channel contact form and disabled ports**: each channel can be SPDT (NO/COM/NC), SPST-NO or SPST-NC; unused or manually disabled terminals render as an **X** instead of a circle, cannot be wired and are rejected if already wired. Settings persist in the IR and across draft restore.
- **Device labels clear outside port labels**: default tag / name label offsets now account for top and bottom port labels, so the name label of relay strips (and components with bottom ports) no longer prints on top of the port labels; manually dragged label offsets are preserved.
- **Complete lock protection for geometry**: while a device is locked, generic-component port side/position controls, add/remove/distribute/spacing buttons and Alt+dragging a port are disabled or rejected, and the relay-bank channel count, orientation, contact form and disabled-port controls are frozen (port names, electrical types, tag, name and BOM fields stay editable). IR document validation now also rejects wires and shorting bridges that reference a disabled (X) port.
- **Shorting bars stay visible on the canvas**: terminal-strip shorting overlays are now rendered for every strip that has shorting groups, independent of selection. Clicking another component, switching sheets or clearing the selection no longer makes the shorting bars disappear; they are removed only when the shorting group is cancelled or the strip is deleted.

### Added

- **Top-bar quick save & refresh drawing (2026-12-25)**: a primary 保存 button saves straight to the open local project folder (falling back to exporting a `.elecanvs` package), and a 刷新图纸 button re-renders the canvas from the current drawing data, clears transient selection state and fits the view.
- **1 px fine grid & exact arrow-key nudging (2026-12-25)**: the snap grid is now 1 px (`CANVAS_SNAP_GRID_SIZE`, shared by dragging, alignment, distribution and ELK layout); arrow keys move selected nodes exactly 1 px per press while keeping the selection, and shortcut copy moved to `i18nShortcuts.ts` to keep the i18n module under its line budget.
- **Extended component parameters (2026-12-25)**: the Properties panel now exposes 12 selection / BOM fields — manufacturer, cross-reference group, rated voltage, rated current, rated power, coil voltage, contact rating, poles, protection rating, operating temperature, mounting and notes. Manufacturer and cross-reference use existing IR device fields; the other ten are stored in `Device.meta` and persist in IR JSON, `.elecanvs` packages and the IndexedDB draft.
- **Relay banks: contact forms and disabled ports (2026-12-25)**: per-channel SPDT / SPST-NO / SPST-NC selection, click-to-disable terminals, X-shaped canvas glyph for disabled ports, wired-terminal protection and full persistence. Unit tests cover layout, SVG, port labels and validation; Playwright E2E covers modes, X rendering, refused wiring and draft restore (84 E2E total).

## [0.4.0] - 2026-12-25

### Fixed

- **Port label readability across all symbols**: every port label now stays inside its component with a white background, and same-side or corner-adjacent labels automatically step aside instead of overlapping. Generic component titles no longer collide with top-port labels. Added full-library Playwright regressions and a repeatable port-label audit script.

### Added

- **Precision CAD UI redesign (2026-12-25)**: new Precision CAD Light/Dark design tokens, redesigned top bar, floating canvas view controls, symbol-library filter layout, inspector cards and sheet tabs, plus a visual acceptance suite and refreshed screenshots (see `docs/UI_REDESIGN_NOTES.md`).
- **Local project folders (2026-12-25)**: open and save a project folder directly on disk (File System Access API in the browser, host local-project bridge in DSH) so `.elecanvs` projects can live in any cloud-synced folder.
- **IR & symbol platform (2026-12-25)**: unified `schemaVersion` / `createId`, isolated `SymbolRegistry`; symbol taxonomy with 13 canonical categories / 6 groups; 2 one-click installable extension packs (`general-electrical` 28 + `industrial-control` 22 = 50 custom symbols); new DSH tools `elecanvs_import_kicad` and `elecanvs_export_kicad_netlist`.
- **Editor performance & architecture (2026-12-25)**: X6 viewport LOD and overview LOD rendering, incremental diff rendering, `App.tsx` split into hooks (now 2,316 lines, under its 2,400-line budget), ELK layout loaded lazily; refreshed performance gate report and X6 benchmark baseline.
- **Terminal strips, power flags & text annotations (2026-12-25)**: configurable terminal-strip font size (`TerminalStripSpec.fontSize`, 8–48 px, auto-scaled from unit pitch, `terminal_configure` `fontSize`); 8 single-terminal power flag symbols (L / N / L1 / L2 / L3 / PE / 24V / 0V — 102 built-in symbols); top-bar Text tool for free text annotations; port labels moved outside the symbol outline.
- **Cross-platform tooling (2026-12-25)**: `scripts/standalone-server.mjs` opens the browser on macOS / Windows / Linux; portable `pnpm run dsh:patch` generator for the DSH overlay patch.
- **Wire flow arrows & colour swatches (2026-12-25)**: each wire now has independent `arrowStart` / `arrowEnd` flags (both off by default) rendered as directional arrowheads at the source / target end, and `Wire.color` defaults to black with click-to-pick swatches (black / red / blue / green / orange / purple / yellow / grey) plus custom IEC code / hex input. Selection keeps the wire’s own colour (thicker stroke + blue glow) instead of repainting it red, and stale X6 markers are cleared by explicitly nulling `marker-start` / `marker-end`. New `wireStyle.ts` helpers, IR schema/validation, properties-panel controls and a Playwright E2E.
- **Multi-channel relay banks & focused terminal panel (2026-12-25)**: new **Relay banks** tab and parameterized `relay_strip` device (1–12 channels, stable `U{n}_NO/COM/NC` ports, horizontal/vertical layouts, automatic collision-free placement, wired-channel removal protection, green wired-terminal status, canvas click-to-select). Clicking a terminal strip on the canvas now opens its settings; the inspector shows counts as compact corner badges. Includes focused-overlay unit/E2E coverage and a draft-restore persistence E2E for configured relay banks and their wiring. Docs updated (Chinese and English guides, section 8.7 / 9.7).
- **Quality hardening & long-term safeguards (2026-12-25)**: full-code review and 22-round remediation — unified `WriteGateway` (schema/integrity, revision CAS, approval, backup), single connectivity kernel and terminal export, KiCad/QET import fidelity, exact history restore and per-sheet filtering, `editorStore`, incremental X6 diff rendering, preview/undo state guards, persistence reliability, real DSH Client entry with shared `@elecanvs/bridge-protocol`, architecture/performance/CI gates, portable `pnpm run dsh:patch`, and `docs/DSH_INTEGRATION.md`. Baseline: 588 unit tests across 8 packages, 58 Playwright E2E, lint 0 errors/0 warnings; long-term plan in [docs/OPTIMIZATION_PLAN.md](docs/OPTIMIZATION_PLAN.md) and [docs/SPRINT_METRICS.md](docs/SPRINT_METRICS.md).
- **Bulk external symbol import (3.3)**: `@elecanvs/symbols/bulk-import` converts QElectroTech `.elmt` (0.80/0.100), standalone SVG, symblr v1 packs and KiCad 6–10 `.kicad_sym` / `.kicad_symdir` libraries into validated custom symbols and bundles them into a versioned `elecanvs-symbol-pack` v1 with per-symbol provenance (source, SHA-256, license, source URL). New `pnpm run symbols:import` CLI (`scripts/import-symbols.mjs`), example sources and packs under `examples/symbols/` and `examples/symbol-packs/`, and bilingual guide [docs/SYMBOL_IMPORT.md](docs/SYMBOL_IMPORT.md) / [docs/SYMBOL_IMPORT.en.md](docs/SYMBOL_IMPORT.en.md). Real-world smoke: 70/70 QET elements, 531 KiCad library symbols → 721 units.
- **KiCad interop (4.2)**: new `importKicadSchematic` (`@elecanvs/importers`) reads KiCad 6–10 `.kicad_sch` top-level schematics (embedded `lib_symbols`, multi-unit, same-file `extends`, hidden power pins, union-find connectivity, built-in symbol mapping with generic fallback) and new `exportKicadNetlist` (`@elecanvs/ir`) writes deterministic KiCad version E `.net` netlists reusing `buildNetlist`. Editor Import/Export panel accepts `.kicad_sch` and offers a "KiCad netlist (.net)" format with preview and download. Guide: [docs/KICAD_INTEROP.md](docs/KICAD_INTEROP.md) / [docs/KICAD_INTEROP.en.md](docs/KICAD_INTEROP.en.md).
- **Domain template packs (3.4)**: `DOMAIN_TEMPLATES` in `@elecanvs/ir` (`domainTemplates.ts`) adds `10kv-feeder` (10 kV feeder protection, 2 sheets / 17 devices), `vfd-cabinet` (VFD servo cabinet, 19 devices) and `robot-cell` (robot work cell, 18 devices); the New Canvas dialog now lists 7 templates (4 starter + 3 domain) with bilingual descriptions.
- **Symbol expansion (3.5)**: 26 new hand-drawn inline-SVG symbols (power transformers, surge arresters, capacitor banks, reactors, ATS, contactors, soft starters, brake resistors, signal isolators, safety relays, proximity/photoelectric sensors, float/pressure switches, diode, LED, NPN, MOSFET, op-amp, LDO, crystal, CAN/RS-485 transceivers, MCU module, teach pendant, safety scanner) with bilingual docs and aliases; the built-in library now has **102** symbols (94 + 8 single-terminal power flags).
- **Docs & verification**: regenerated `docs/symbol-catalog.md`; headless Chrome checks (`verify-kicad.mjs`, `verify-phase2-ui.mjs`, `benchmark-x6.mjs`); Playwright E2E suite at 80 tests and 762 unit tests across 8 packages; performance gate and X6 baseline refreshed in `docs/performance-gate-report.md` / `docs/benchmark-x6.json`.

## [0.3.0] - 2026-12-24

### Added

- **Symbol library & bilingual documentation**: Expanded to **68** IEC 60617 / GB/T 4728 and robotics symbols, each with Chinese/English names and descriptions, usage, keywords, aliases and port metadata.
- **Phase 2 editor experience**: Complete Chinese/English interface, weighted bilingual symbol search, category/standard/domain filters, favourites and recently-used symbols, multi-sheet properties/duplication/reordering, and ELK auto-layout in a Web Worker with main-thread fallback.
- **Sprint 4 AI & engineering**: Bilingual prompts and few-shot examples, `planWorkflow` orchestration, real-model read-only E2E validation, structured single-line tool errors with actionable suggestions, and package coverage gates.
- **Terminal strips**: Parameterized hole layouts and shorting groups such as `3-4-5` / `20-21-22`, with network merging, ERC and SVG/CSV rendering; canvas shorting bars use bold centre lines through the terminal number labels for legibility.
- **Component editing**: Device rotation, independent tag/name labels, proportional scaling and restore, plus generic configurable components with ports on all four sides and save-to-library support.
- **Manufacturing exports**: PDF and multi-sheet XLSX export, stronger QElectroTech XML import, and improved WireViz / AutoCAD DXF fidelity.
- **Phase B productivity**: Starter templates, draft auto-save, copy/paste, context menus, ERC information-noise filtering, and selectable export scope.
- **Phase C project navigation**: Multi-level nested sheets, cross-level Netlist and tracing, cross-level ERC, a sheet summary tree, drill-down navigation, and whole-project PDF export.
- **Sprint 7 release & tutorials**: `.elecanvs` project packages and local auto-save, document version history with Diff and rollback, version/release scripts and GitHub Release workflow, plus Chinese and English tutorials.

### Changed

- Version scripts keep the root manifest and all seven workspace packages on the same stable SemVer version.
- Release preflight validates package versions, changelog coverage, internal dependency ranges, required documentation, build artifacts and git state.
- GitHub Releases distribute a static editor archive with examples, bilingual guides and a SHA-256 checksum; npm publication remains a separate maintainer-approved action.

## [0.2.0] - 2026-12-24

### Added

- **Shorting groups, device rotation & movable labels**:
  - New `terminal_shorting` `dsh` tool (set / add / remove / clear) for parameterized multi-terminal shorting groups such as `3-4-5` and `20-21-22`; groups persist as adjacent bridges sharing a `groupId` (`sg:<side>:3-4-5`) and take part in net merging, ERC and SVG/CSV rendering. `terminal_configure` accepts `shorting` and applies it atomically; `terminal_create` accepts `groups`; `terminal_inspect` returns `shortingGroups` / `shortingGroupCount` (**10 `terminal_*` tools, 22 `dsh` tools in total**).
  - Editor Terminal Strip panel gains a **Shorting** section with a structured multi-group editor: click **+ Add group** for each group, enter terminal numbers (`1 2`, `3 4 5` or `3-5`). Each row is one internal shorting bar (cabinet-side `shorting_bar`) that joins the internal ports of its terminals — e.g. `1 2` makes internal `1L` and `2L` equipotential like a wire. Several groups (e.g. `1-2` and `4-5-6`) coexist; Apply replaces all groups atomically, `×` on a chip cancels one group, **Clear all shorting** empties the strip. The editor always writes internal shorting bars; external/jumper bridges created via `terminal_shorting` are preserved untouched.
  - Shorting rendering: each shorting group is drawn as a thick black line along the middle of the strip that strings the group's number labels together (e.g. `1 2 3` → one bold line through labels 1–3; labels stay readable on top of the line). Both the canvas strip and the panel use this style; every group is centred on the midline and only groups with overlapping label ranges step into a parallel lane; no links are drawn to the screw holes.
  - Devices can be rotated: `Device.rotation` in the IR, 0–359° in Properties with CCW/CW 90° buttons, plus a 15° rotation handle on the canvas; text annotations, group boxes and cross-sheet references stay non-rotatable.
  - Devices can be scaled proportionally (25%–400%): `Device.meta.originalWidth/originalHeight` keeps the pre-scale size, Properties offers − / + (×1.2) and **Restore**, and the canvas resize handle preserves the aspect ratio. Text annotations, group boxes and cross-sheet references stay non-scalable. New E2E `device-scale.spec.ts` (15 E2E total).
  - Tag and name labels are independent movable nodes (`Device.meta.tagLabelDx/Dy`, `nameLabelDx/Dy`), excluded from box selection / `Ctrl+A` / alignment; they follow move and resize but not rotation.
  - New `generic_component` symbol and properties editor for custom names, width/height, and ports on all four sides. Ports can be added, removed, renamed, moved with a slider or **Alt+drag**, distributed evenly, connected to wires, and persisted in IR JSON. A configured component can be saved to the left library as a reusable **Custom Symbol**; identical configurations update the existing entry instead of creating duplicates. The library now has 68 symbols and the E2E suite has 17 tests.
  - New bilingual user guides: [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) (中文) and [`docs/USER_GUIDE.en.md`](docs/USER_GUIDE.en.md) (English); `README.md` is now bilingual (中文 + English).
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

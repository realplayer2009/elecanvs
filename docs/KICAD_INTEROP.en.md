# KiCad Interop Guide (schematic import/export · netlist)

elecanvs offers three practical bridges to KiCad: read a KiCad 6–10 `.kicad_sch` schematic into elecanvs IR for further editing, round-trip IR back to `.kicad_sch`, or export an elecanvs drawing as a version E netlist (`.net`) that KiCad `eeschema` / PCB tools can consume. All three only read/write the `@elecanvs/ir` `ElecanvsDocument`; no KiCad code or GPL dependency is included.

| Direction        | Format                                     | Editor entry                                                                            | API                                                            |
| ---------------- | ------------------------------------------ | --------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| KiCad → elecanvs | `.kicad_sch` (KiCad 6–10 S-expression)     | Right panel “Import / Export” → “Import JSON / YAML / QET / KiCad”                      | `importKicadSchematic(text, options?)` (`@elecanvs/importers`) |
| elecanvs → KiCad | `.kicad_sch` (schematic export/round-trip) | Programming API; no editor button in this release                                       | `exportKicadSchematic(doc, options?)` (`@elecanvs/importers`)  |
| elecanvs → KiCad | `.net` (version E netlist)                 | Right panel “Import / Export” → format “KiCad netlist (.net)” → “Download current file” | `exportKicadNetlist(doc, options?)` (`@elecanvs/ir`)           |

> The symbol-library direction (`.kicad_sym` / `.kicad_symdir` → custom symbol packs) is covered in [SYMBOL_IMPORT.en.md](SYMBOL_IMPORT.en.md) and driven by the `symbols:import` CLI.

## 1. Importing a KiCad schematic (`.kicad_sch`)

### 1.1 In the editor

1. Start elecanvs (`pnpm run dev` or `pnpm run start`).
2. Open “Import / Export” on the right, click “Import JSON / YAML / QET / KiCad” and pick a `.kicad_sch` file. **For a hierarchical design select the root and all sub-sheet files together**: the editor finds the unreferenced root through `Sheetfile` references and passes the rest as `sheetFiles` keyed by file name (the first duplicate wins; unused files are only reported; a single file behaves as before).
3. The status bar reports `Imported KiCad schematic: <title> (S sheets / N symbols / M wires / K nets, W notices)` in English (or the Chinese equivalent). The drawing loads as a new document, fits to view, and can be edited, ERC-checked, exported and saved as an `.elecanvs` project.
4. An “import” version snapshot is recorded (restorable from the version-history drawer).

### 1.2 What is supported

- **KiCad 6–10** top-level `.kicad_sch` (verified against KiCad 10 demos `pic_programmer`, `ecc83-pp`, `complex_hierarchy`).
- **Multi-file import in the editor**: `planKicadImport` in `packages/editor/src/kicadImportFiles.ts` picks the root among the selected files and builds `sheetFiles`. Candidates are files that no selected file references; ties go to the file referencing the most selected files (when every file is referenced the first candidate is used).
- **Hierarchical sheets** (`sheetFiles`): a `(sheet …)` symbol becomes a sub-sheet block device (`generic_component`, `meta.kicadSheetFile`) whose `pin`s become block ports; a matching `hierarchical_label` in the child becomes an interface device (`terminal_block`, `meta.sheetInterface` / `interfacePortId` / `parentDeviceId`) and is wired across levels. Each sheet builds its own nets (same-named labels are not merged across pages); recursion is supported with cycle / duplicate detection; missing `sheetFiles`, parse failures or missing labels produce notices.
- Embedded `lib_symbols`: `rectangle` / `polyline` / `circle` / `arc` / `bezier` / `text` primitives are used for bounding-box estimation; multi-unit symbols (`unit`), same-file `(extends …)` inheritance and `(power)` symbols are supported. Units of the same reference and library symbol are merged into one device, with ports merged by pin number and `kicadUnits` metadata preserved; the same reference with a different library symbol stays separate and emits a warning.
- Pin electrical types map to IR `ElectricalType`. Hidden pins are skipped with a notice, while **hidden power pins still take part in connectivity** (so real KiCad 10 power nets are not lost). `#FLG` / `PWR_FLAG` are not globally shorted by name.
- **Reference priority**: `instances → project → path → reference` (unit matched) first, then `property "Reference"`. `#PWR…` power symbols do not become devices.
- **Transforms** follow KiCad's real semantics (rotate first, `mirror x` flips library Y, `mirror y` flips library X, then convert to Y-down canvas coordinates). Coordinates are scaled from mm to canvas px by `scale` (default 5).
- **Connectivity**: multi-segment wires, `junction`s, T-branches, mid-segment taps, same-named labels (local/global/hierarchical) and power nets are merged with a union-find. Direct pin-to-pin wires are all preserved; remaining pins are completed into a star topology for logical connectivity. When two pins of the same device end up shorted, a valid `Wire` is generated with a warning.
- `validateDocument` runs before returning; invalid documents throw a descriptive error instead of being loaded.

### 1.3 Built-in symbol mapping

A KiCad library symbol maps to a built-in symbol when its type matches **and** its pin count equals the built-in port count; otherwise it falls back to the generic rectangle `functional_module` (ports always come from the real KiCad pins).

| KiCad type       | Built-in symbol    | Default size (px) | Ports |
| ---------------- | ------------------ | ----------------: | ----: |
| `Device:R`       | `resistor`         |             84×56 |     2 |
| `Device:C*`      | `capacitor`        |             84×56 |     2 |
| Switch/Button NO | `pushbutton_no`    |             88×76 |     2 |
| Switch/Button NC | `pushbutton_nc`    |             88×76 |     2 |
| Connector        | `connector_6pin`   |           108×112 |     6 |
| Motor            | `motor`            |            112×92 |     4 |
| Relay coil       | `relay_coil`       |             84×68 |     2 |
| Relay module     | `relay_module`     |           180×168 |     8 |
| Relay module 1CO | `relay_module_1co` |           180×120 |     5 |
| Indicator/LED    | `indicator_lamp`   |             84×68 |     2 |
| Fuse             | `fuse_fu`          |             84×60 |     2 |
| Terminal block   | `terminal_block`   |             88×92 |     5 |

### 1.4 Result and API

```ts
import { readFileSync } from 'node:fs'
import { importKicadSchematic } from '@elecanvs/importers'

const result = importKicadSchematic(readFileSync('pic_programmer.kicad_sch', 'utf8'), {
  title: 'PIC programmer', // optional; falls back to title_block.title, then "KiCad 导入图纸"
  id: 'kicad-pic-programmer', // optional; default kicad_<timestamp>
  scale: 5, // optional; mm → canvas px, default 5
  sheetFiles: {
    // optional: hierarchical sub-sheet sources keyed by Sheetfile value (or file name)
    'sub/power.kicad_sch': readFileSync('sub/power.kicad_sch', 'utf8'),
  },
})
// result.document: ElecanvsDocument (validated)
// result.stats: { symbols, wires, labels, nets, powerSymbols, skipped, buses, busEntries, busMembers, busEntryLinks }
// result.warnings: string[] (Chinese notices, including aggregated ignored items)
// result.extensions?: { annotations, buses, busEntries } (pass back to preserve non-IR geometry)
```

- `stats.symbols` counts placed symbols **including power symbols**; `stats.wires` counts raw wire segments. The IR excludes power symbols from devices and merges/normalises wires, so the canvas device/wire counters can be smaller (e.g. 3 symbols incl. GND / 2 wire segments → 2 devices / 1 wire).
- Unsupported items are aggregated into one notice, e.g. `已忽略不支持的图纸图元：no_connect×1、text×1、polyline×1`.

### 1.5 Known limits

- Hierarchical sheets need `sheetFiles` from the caller (the editor lets you pick the root and sub-sheets at once; the `dsh` tool `elecanvs_import_kicad` accepts up to 32 sub-sheet paths via `sheetPaths`). Sheet pins only bind to same-named `hierarchical_label`s (bus members are not expanded), same-named local/global labels are not merged across pages, and sub-sheet blocks use simplified functional symbols.
- When a `hierarchical_label` coincides with a device pin, import adds an explicit interface-to-pin wire so physical connectivity is not lost while only name connectivity would remain. Interface devices use top-left bounding-box coordinates, with the left port anchored on the label.
- `bus` is kept as geometry only and affects the bounds (`stats.buses`); it is **not part of electrical connectivity** because a KiCad bus is a bundle of nets. A `bus_entry` becomes a two-point conductor segment from `(at)` + `(size)` (`stats.busEntries`) that joins the wires at both ends. A **vector bus label** on a bus (`D[0..7]`, `DATA[7..0]`) expands to member nets `D0…D7` following KiCad semantics (`stats.busMembers`, at most 256 members per bus; group buses `{A B}` and bus aliases are not expanded); member nets connect to wires through same-named labels. A `bus_entry` whose one end sits on the bus and whose other end's wire carries a member label is attributed to that member (`stats.busEntryLinks`); when no member matches, a Chinese warning is emitted and nothing is attributed. The bus label itself creates no net and is not reported as an orphan label; same-named net labels keep merging by name.
- `no_connect` and `text` are retained in `result.extensions.annotations` and written back as native items on export; other top-level graphics are counted and reported, and `extends` is supported within the same file only.
- Graphics are only used for sizing: imported symbols appear as built-in functional symbols or generic rectangles, not as a pixel-faithful copy of KiCad drawing primitives.
- With multi-project `instances`, the first unit-matching path is used; the project name is not matched exactly.

## 2. Exporting and round-tripping KiCad schematics (`.kicad_sch`)

### 2.1 API and multi-sheet files

`exportKicadSchematic(doc, options?)` returns `{ text, files, warnings, stats }`: `text` is the first selected sheet, while `files` contains every sheet of a hierarchical design keyed by safe relative filename. For a single sheet the default file is `Root.kicad_sch`; multi-sheet exports follow `doc.sheets` pre-order, prefer the parent block's `meta.kicadSheetFile` for the child's `Sheetfile`, and suffix duplicate names. Callers must preserve the relative directories when writing the files.

```ts
import { exportKicadSchematic, importKicadSchematic } from '@elecanvs/importers'

const exported = exportKicadSchematic(doc, {
  sheetId: 'S1', // optional; defaults to all sheets
  scale: 5, // canvas px/mm, default 5; match the importer
  unit: 'mm', // mm (default) or mil; KiCad itself always interprets mm
  seed: 'project-a', // optional deterministic UUID namespace salt
  date: '2026-12-26', // byte-stable when fixed
  revision: 'A', // optional title_block revision
  includeBuses: true, // default true; false skips both bus and bus_entry
})

for (const [filename, text] of Object.entries(exported.files)) {
  console.log(filename, text) // browser/Node callers save these, preserving paths
}

const imported = importKicadSchematic(exported.text, { sheetFiles: exported.files, scale: 5 })
const roundTripDoc = {
  ...imported.document,
  kicadAnnotations: imported.extensions?.annotations,
  kicadBuses: imported.extensions?.buses,
  kicadBusEntries: imported.extensions?.busEntries,
}
exportKicadSchematic(roundTripDoc, { date: '2026-12-26', seed: 'project-a' })
```

Alternatively pass `imported.extensions` directly to `exportKicadSchematic(imported.document, imported.extensions)`; its `annotations` / `buses` / `busEntries` override matching document extension fields. Round trips preserve devices, references, pin numbers, direct wires and net connectivity. Text, no-connect, bus and bus-entry geometry, which IR does not model, travel through `KicadSchematicDocument` extension fields.

### 2.2 Support matrix

| Item              | Export                                                                                                                | Round-trip result                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Symbol instances  | Deterministic `Elecanvs:<tag>_<uuid>` namespace; embedded rectangle/polygon outline, pin numbers and electrical types | Device count, references, values, ports, positions, rotations, direct wires and net connectivity match       |
| Pins              | `at` / `length` / `name` / `number`; rotate with the device; number is `pinNumber ?? port.id ?? index`                | Non-zero rotations preserve pin numbers and positions without mirroring them                                 |
| Wires             | Native `wire (pts …)` with polylines; cross-sheet or missing endpoints are skipped and counted in `stats.skipped`     | Vertices and pin-to-pin connectivity match; star-completed logical wires need not have the original topology |
| Junctions         | Native `junction` at shared vertices / T-branches; wire labels become local `label`s                                  | Same-named local labels and hierarchical interfaces connect by name                                          |
| Hierarchy         | Native `sheet` / `Sheetname` / `Sheetfile` / `pin`; children expose matching `hierarchical_label` interfaces          | Root/child files, interface devices and cross-level nets match                                               |
| Text / no-connect | Native `text` / `no_connect`, plus JSON extension metadata                                                            | Text, newlines, positions and angles match                                                                   |
| Bus               | Native `bus`; polylines split into consecutive segments; vector bus name retained as `label`                          | Native bus geometry + JSON extension round-trip; the bus itself does not join nets                           |
| Bus entry         | Native `bus_entry (at …) (size …)`                                                                                    | Endpoint geometry and wire-member attribution rules match                                                    |
| PowerBus          | Generic KiCad symbol when ports exist; port numbers retained                                                          | Device and nets round-trip; not presented as a native KiCad power symbol                                     |
| UUID / date       | Pure deterministic UUID; configurable `seed`; fixed `date` / `revision`                                               | Byte-identical output for identical input, seed and date                                                     |

### 2.3 Known limits

- This release exposes a **programming API only, with no editor button**, to avoid conflicting with parallel editor changes.
- Export creates elecanvs functional symbols rather than copying original KiCad library IDs, drawing styles, hidden power pins, multi-unit `unit`, `extends` or mirror metadata. Drawing details already lost during import cannot be reconstructed. Hierarchical sheet blocks are exported as axis-aligned rectangles; block rotation is not retained.
- Every wire label becomes a local `label`; IR does not distinguish local/global/hierarchical labels, so global labels that originally merged across pages are not guaranteed to keep that behaviour. Use sheet-block ports / hierarchical interfaces for cross-level connectivity.
- Bus is not a standalone IR entity: pass back `extensions.buses` / `extensions.busEntries` (or the document extension fields). `includeBuses:false` skips both geometry types.
- `unit:'mil'` is only for unit-conversion checks; the `.kicad_sch` format is specified in mm, so use `unit:'mm'` for real interchange.
- UUIDs are deterministic UUID-shaped identifiers, not guaranteed RFC 4122 version bits or identical to original KiCad UUIDs. Custom `Elecanvs …` properties are optional round-trip metadata and need not be understood by KiCad.
- Automated checks cover S-expression syntax, round-trip fidelity and existing import goldens. A real KiCad 6–10 GUI open/save-as test was not run in this environment.

## 3. Exporting a KiCad netlist (`.net`)

### 3.1 In the editor

“Import / Export” → “KiCad netlist (.net)” → the preview pane shows the S-expression immediately → “Download current file” yields `<doc.id>.net` (for multi-sheet documents pick an export scope first: all sheets or one sheet).

### 3.2 Output semantics

- Produces a **version E** netlist readable by KiCad 6/7/8 `eeschema` (`(export (version "E") …)`).
- Nets reuse `buildNetlist` directly: wires, terminal-strip `bridges` (including shorting groups) and cross-level `subdiagram` port bindings match every other exporter.
- Nets are sorted naturally by name with `code` starting at 1; nodes are sorted by ref and pin; duplicate references get `_2`, `_3` by device id order.
- `PowerBus`es with electrical ports are exported as components so net node references resolve; portless buses, annotations and portless devices are skipped; nets left with only skipped ports are omitted.
- Pin type mapping: `power_pos`/`ac_phase` → `power_out`; `power_neg`/`ac_neutral`/`ground` → `power_in`; `signal_io`/`can_h`/`can_l`/`ethercat`/`rs485` → `bidirectional`; everything else → `passive`. `pin` uses `pinNumber ?? port.id`; an empty or `~` pinfunction falls back to `pin`.
- Footprints come from `device.meta.footprint` (empty string when unset); `tstamps` derive from SHA-256 of the device id, so output is byte-stable when `options.date` is fixed.
- Multi-sheet documents emit one `(sheet (number …) (name …) (tstamps …))` row per sheet following the `doc.sheets` hierarchy (the first root is `/` with `/`; children are `/Parent/Child/` with `parent tstamps + <sheet uuid>/`; further roots are `/<name>/` with `/<uuid>/`; `number` uses `folioNumber`, else pre-order sequence). Each component's `Sheetname` / `Sheetfile` / `sheetpath` follows its `sheetId`; `Sheetfile` prefers the parent block device's `meta.kicadSheetFile`, else `<sheet.id>.kicad_sch`. Single-sheet documents keep the legacy `/` output byte for byte.

```ts
import { exportKicadNetlist } from '@elecanvs/ir'

const text = exportKicadNetlist(doc, {
  source: 'elecanvs', // default elecanvs
  date: '2026-12-24', // default today; fix it for reproducible output
  tool: 'elecanvs 0.3.0', // default elecanvs 0.3.0
})
```

### 3.3 Known limits

- No outer `.kicad_sch` sheet files are generated; multi-sheet hierarchy is expressed only through the `sheet` table and `sheetpath` (bus members are not expanded).
- Graphics, layout and harness physical properties are not exported; footprints are empty unless `meta.footprint` is configured.
- As with `buildNetlist`, isolated ports still form single-node nets.

## 4. Verification

| Check                                                                                                  | Command                                                                          | Result                               |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------ |
| Importer/exporter unit tests (56 existing + 7 export/round-trip)                                       | `pnpm --filter @elecanvs/importers test`                                         | 63/63 passed (incl. golden fixtures) |
| Netlist exporter unit tests (15)                                                                       | `pnpm --filter @elecanvs/ir test`                                                | 242/242 passed                       |
| Headless Chrome interaction checks (94 symbols / 7 templates / import / netlist download / English UI) | `cd packages/editor && node scripts/verify-kicad.mjs` (preview on 4173 required) | 23/23 passed                         |
| Playwright E2E                                                                                         | `env -u CI pnpm run test:e2e`                                                    | 98/98 passed                         |

**Real KiCad 10 demo smoke** (files from the official KiCad repository `demos/`, tested locally only and not committed):

| File                          | Devices | Nets | Wires | Notices | `validateDocument` |
| ----------------------------- | ------: | ---: | ----: | ------: | ------------------ |
| `pic_programmer.kicad_sch`    |      59 |   32 |    58 |       4 | valid              |
| `ecc83-pp.kicad_sch`          |      17 |    9 |    19 |       2 | valid              |
| `complex_hierarchy.kicad_sch` |      10 |    6 |    17 |       2 | valid              |

Reference examples: `J1, U2, R1, R2, D2, D3, U2, R3` (pic_programmer); `R1, R2, R4, R3, C2, P1, P2, P3` (ecc83-pp). Notices cover unsupported items (`no_connect`/`text`/`polyline`), net-name tie-breaking and units without visible pins (e.g. 6 power/flag units in `pic_programmer`).

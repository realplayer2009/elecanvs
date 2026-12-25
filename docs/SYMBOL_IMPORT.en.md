# Bulk symbol import

elecanvs ships 105 built-in IEC 60617 / GB/T 4728 and robotics harness symbols (including 9 single-terminal power symbols with editable text, among them a textless generic Power / 电源 flag, and a bare Single Endpoint with one port and no body graphic) plus 2 one-click extension packs (General Electrical 28 + Industrial Control & Instrumentation 22 = 50 more, installable from the top of the left symbol palette), but real projects often need company-owned symbols or symbols from other open libraries. This feature converts **QElectroTech `.elmt` elements, standalone SVG files, symblr v1 JSON packs and KiCad `.kicad_sym` / `.kicad_symdir` symbol libraries** into elecanvs custom symbols and bundles them into an `elecanvs-symbol-pack` JSON file; besides loading the generated JSON via **Symbols → Import symbol file**, the editor now also **accepts `.kicad_sym`, `.elmt` and `.svg` files directly** (converted in the browser, no CLI required).

- Fully offline: the CLI only reads local files and never touches the network.
- Open source only: it depends on the Node standard library and `@elecanvs/symbols`' own validation.
- Traceable: every symbol in the output pack carries its source file, original id/name, SHA-256, licence and source URL.

## Quick start

```bash
pnpm install
pnpm --filter @elecanvs/symbols build

# Shipped examples (QET 0.100, legacy QET 0.80, SVG, symblr v1 — six symbols in total)
pnpm run symbols:import -- examples/symbols --out examples/symbol-packs/demo-symbol-pack.json \
  --category "示例导入" --license "MIT (examples) / CC0-1.0 (symblr demo)"

# A directory, several directories or a single file
node scripts/import-symbols.mjs ~/qelectrotech-elements/10_electric/91_en_60617 \
  --out qet-iec60617.elecanvs-symbols.json --license CC-BY-3.0 --category "QET IEC 60617"

# KiCad libraries (the shipped MIT examples: two .kicad_sym files, seven symbols)
pnpm run symbols:import -- examples/symbols/kicad --out examples/symbol-packs/kicad-demo-pack.json \
  --license "MIT (examples)" --category "KiCad 示例" --prefix kicad

# The whole official KiCad Device library (531 top-level symbols → 721 unit symbols, op-amps, 74LS00 …)
node scripts/import-symbols.mjs ~/kicad-symbols/Device.kicad_sym \
  --out kicad-device.elecanvs-symbols.json --license CC-BY-SA-4.0 \
  --source-url https://gitlab.com/kicad/libraries/kicad-symbols --category "KiCad Device"

# Append to an existing pack (symbols whose id already exists are skipped)
node scripts/import-symbols.mjs ./my-svg-dir --out qet-iec60617.elecanvs-symbols.json --merge qet-iec60617.elecanvs-symbols.json
```

Then open the editor, click **Import symbol file** at the bottom of the left symbol palette and choose the generated JSON — or pick a KiCad `.kicad_sym`, QElectroTech `.elmt` or standalone `.svg` file directly. Imported symbols are collected under the **Custom & extensions** group (split into sections by canonical category), can be searched, dragged onto the canvas and wired; custom symbols are persisted in browser IndexedDB and saved together with the `.elecanvs` project file. A custom symbol still used by a device cannot be removed.

### CLI options

| Option                       | Meaning                                                                                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<file-or-directory...>`     | `.elmt`, `.svg`, symblr v1 `.json`, `.kicad_sym` and `.kicad_symdir` folders; directories are scanned recursively, hidden folders, `node_modules` and unrelated JSON files are skipped |
| `-o, --out <file>`           | Output `elecanvs-symbol-pack` JSON (required unless `--list`)                                                                                                                          |
| `--license <spdx>`           | Licence written into provenance (e.g. `CC-BY-3.0`, `CC0-1.0`, `MIT`)                                                                                                                   |
| `--source-url <url>`         | Source URL written into provenance                                                                                                                                                     |
| `--category <name>`          | Palette category label, defaults to 「导入符号」                                                                                                                                       |
| `--prefix <prefix>`          | Custom symbol id prefix, defaults to `qet` / `svg` / `symblr` / `kicad` per format                                                                                                     |
| `--max-size <n>`             | Longest side after import (default 160, minimum 16; only shrinks)                                                                                                                      |
| `--discipline <a,b>`         | symblr only: import just the listed disciplines (e.g. `electrical`)                                                                                                                    |
| `--kicad-units <all\|first>` | KiCad only: multi-unit symbols (op-amp A/B, 74LS00 A–E …) default to `all`, one symbol per unit; `first` keeps only the first unit                                                     |
| `--lang <zh\|en>`            | Preferred display name language for QET elements (default `zh`, falls back to `en`)                                                                                                    |
| `--limit <n>`                | Read at most n files (debugging)                                                                                                                                                       |
| `--merge <pack.json>`        | Merge into an existing pack; symbols with an existing id are skipped                                                                                                                   |
| `--strict`                   | Exit with code 1 if any file is rejected (useful for CI checks of third-party libraries)                                                                                               |
| `--json`                     | Print a machine-readable summary (including the first 50 rejections)                                                                                                                   |
| `--list`                     | Only list the files that would be read                                                                                                                                                 |

Exit codes: `0` success; `1` nothing imported, or rejections under `--strict`; `2` usage error.

## Output format: `elecanvs-symbol-pack`

```jsonc
{
  "format": "elecanvs-symbol-pack",
  "formatVersion": 1,
  "generator": "elecanvs-symbol-import/0.3.0",
  "generatedAt": "2026-12-24T15:00:00.000Z",
  "license": "CC-BY-3.0",
  "sourceUrl": "https://github.com/qelectrotech/qelectrotech-elements",
  "symbols": [
    /* Exactly the CustomSymbol shape from packages/symbols/src/customSymbols.ts:
       id, name, nameEn, category, domain, standard, width, height, accent,
       svgBody, ports[{ id, label, side, offset, electricalType }],
       descriptionZh?, descriptionEn?, keywords?, aliases?, defaultTagPrefix? … */
  ],
  "provenance": [
    {
      "symbolId": "qet_coil_b59ed3eb",
      "format": "qet-elmt",
      "file": "examples/symbols/qet/coil.elmt",
      "originalId": "coil",
      "originalName": "Relay coil",
      "sha256": "83da8476…",
      "license": "CC-BY-3.0",
      "sourceUrl": "https://…",
    },
  ],
  "rejected": [{ "file": "…", "originalId": "…", "code": "QET_NO_GRAPHICS", "message": "…" }],
  "warnings": ["…"],
}
```

- `symbols` and `provenance` correspond by index; a rejection never fails the whole batch.
- Every symbol passes `normalizeCustomSymbol` before it is written (id pattern `^[a-z][a-z0-9_]{1,63}$`, svgBody size and safety allow-list, port count/offset, …).
- The editor importer reads the `symbols` array (it also accepts a single symbol object or a bare array), so this file can be fed directly to **Import custom symbols**.

## Conversion rules

### 1. QElectroTech `.elmt` (legacy 0.80 and 0.100)

| QET                                                                                      | elecanvs                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<names><name lang="zh">` / `en`                                                         | `name` (selected by `--lang`, Chinese by default) and `nameEn`                                                                                                                                  |
| `width` `height` `hotspot_x/y`                                                           | Symbol size (shrunk proportionally beyond `--max-size`), graphics wrapped in `translate(hotspot_x hotspot_y)`                                                                                   |
| `line` `rect` `ellipse` `polygon` `polyline` `path`                                      | Same-named SVG primitives; a `polygon` with `closed="false"` becomes a `polyline`                                                                                                               |
| `arc` (`start` / `angle`, Qt angles: 0° points to 3 o'clock, counter-clockwise positive) | SVG `<path>` arc; `\|angle\| ≥ 359.5` becomes an `<ellipse>`                                                                                                                                    |
| `text`                                                                                   | `<text>` (font size is the second field of `font`; colour from `color`)                                                                                                                         |
| `dynamic_text`                                                                           | **Ignored** (runtime variables have no static value; avoids drawing `%1` placeholders)                                                                                                          |
| `style="line-style:…;line-weight:…;filling:…;color:…"`                                   | `stroke`, `stroke-width`, `stroke-dasharray`, `fill`; palette: black→`#0f172a`, red→`#dc2626`, green→`#16a34a`, orange→`#d97706`, gray/lightgray/brun …                                         |
| `<terminal name x y orientation>`                                                        | Port id `T` + normalised name (`a1` → `Ta1`); `orientation` accepts `n/s/e/w` and legacy digits `0/1/2/3` (0=top, 1=right, 2=bottom, 3=left); `offset` is the coordinate normalised on its edge |
| No `<terminal>`                                                                          | Falls back to two default side ports `P1`/`P2` plus a warning                                                                                                                                   |
| No drawable primitives                                                                   | Rejected as `QET_NO_GRAPHICS`                                                                                                                                                                   |

**Symbol id**: `qet_<file slug>`; when the input path contains a directory (the usual case for a whole library) an 8-hex djb2 path hash is appended, e.g. `qet_coil_99c9f4ec`, because about 11% of upstream `.elmt` basenames repeat across sub-directories.

**Domain / standard inference**: paths containing `10_electric` → `domain: "power-secondary"`, otherwise `hybrid`; paths containing `en_60617` → `standard: "IEC 60617"`, otherwise `CUSTOM`.

**Rejection codes**: `QET_INVALID_XML` (root is not `<definition>`), `QET_MISSING_DIMENSIONS`, `QET_NO_GRAPHICS`.

### 2. Standalone SVG files

- The root needs a `viewBox` (or numeric `width`/`height`); `<title>` becomes the symbol name; `<desc>`/`<metadata>`/`<style>`/`<script>`/comments are stripped, `on*` event attributes and external references are removed, `javascript:` URLs are replaced.
- Root presentation attributes (`fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, `opacity`, `fill-rule`, `clip-rule`) are inherited by the wrapping `<g>`; attributes on children win.
- A non-zero `viewBox` origin is compensated with `translate(-minX -minY)`; oversized artwork is scaled down to `--max-size`.
- **SVG carries no port metadata**: two fallback ports `P1`/`P2` at the left/right midpoints plus a warning. For exact ports call `importSvgSymbol(content, { svgPorts: [{ id, label?, side, offset }] })` in code (`offset` 0–1); the CLI does not expose this option yet.
- Symbol id: `svg_<file slug>`.
- Rejection codes: `SVG_INVALID` (no `<svg>` root or unclosed root), `SVG_MISSING_VIEWBOX`, `SVG_EMPTY` (nothing drawable after sanitising).

### 3. symblr v1 JSON packs

[symblr](https://github.com/ml-rust/symblr) v1 packs are plain JSON: `manifest` + `symbols[]`, each symbol carrying `geometry.markup` (an SVG fragment string) and `ports[{ id, x, y, nx, ny }]`.

- Requires a `manifest` object and a `symbols` array; `manifest.schema_version.major` must be `1` (otherwise `SYMBLR_UNSUPPORTED_VERSION`).
- `--discipline electrical,hydraulic` filters by discipline; `electrical` → `domain: "power-secondary"`, anything else → `hybrid`.
- `geometry.view_box` origin is translated; scale is `min(maxSize / longest side, 4)`; `geometry.default_stroke_width` (0.25–16, default 1.5), `stroke="#0f172a"`, `fill="none"` and round caps/joins are applied on the wrapping `<g>`.
- Ports: the normal `(nx, ny)` picks the edge (left/right/top/bottom); a zero normal picks the nearest edge. `offset` is the tangent coordinate (`y` for left/right, `x` for top/bottom). Port ids are `T` + normalised original id, duplicates get a suffix; no ports → fallback `P1`/`P2` with a warning.
- Metadata: `standards` → `standardReference`, `IEC 60617` sets `standard: "IEC 60617"`; `category` becomes "label · original category"; `tags` → `keywords`; `description` → `descriptionEn`.
- Symbol id: `symblr_<slug of original id>` with dots flattened (`demo.electrical.fuse` → `symblr_demo_electrical_fuse`).
- Provenance: `packId`, `packVersion`, `publisher`, `license` (`manifest.data_license`, else `--license`), `standards`; `sha256` is the hash of the whole pack.
- Rejection codes: `SYMBLR_INVALID_JSON`, `SYMBLR_INVALID_PACK`, `SYMBLR_UNSUPPORTED_VERSION`, `SYMBLR_INVALID_SYMBOL` (one bad entry does not block the others).

### 4. KiCad `.kicad_sym` / `.kicad_symdir` (KiCad 6–10 S-expression format)

KiCad symbol libraries are S-expression text (not XML). The importer ships a small S-expression reader (comments `;`, quoted escapes, both `hide` and `(hide yes)` forms) and does not need KiCad itself.

| KiCad                                                                                                                          | elecanvs                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| top-level `(symbol "NAME" …)`                                                                                                  | One symbol; multi-unit symbols are split by their `NAME_<unit>_<style>` sub-symbols into separate symbols (`kicad_<slug>`, `kicad_<slug>_u2` …) with `(unit 2/3)` appended to the name                                                                                                                                                   |
| `(extends "BASE")`                                                                                                             | Inherits `property`s, graphics and pins from BASE (same-numbered sub-symbols in the child override, extra sub-symbols merge); BASE may come from another `.kicad_sym` imported in the same batch from the same folder / `.kicad_symdir`, or from another symbol in the same `.kicad_sym`                                                 |
| `property "Reference"/"Value"/"Description"/"ki_keywords"/"ki_fp_filters"`                                                     | `defaultTagPrefix`, `name`/`nameEn`, `descriptionEn` (KiCad's `Description` is English), `keywords` (plus `kicad`, `imported`); `descriptionZh` is 「从 KiCad 符号库导入：NAME」                                                                                                                                                         |
| `(symbol "NAME_0_1")` common graphics + `(symbol "NAME_1_1")` unit graphics                                                    | A unit symbol = common graphics + that unit's graphics; `*_0_1` never becomes a symbol of its own                                                                                                                                                                                                                                        |
| `polyline` / `rectangle` / `circle` / `arc` / `bezier` / `text`                                                                | Same-named SVG primitives (`arc` → SVG arc through the circle of its three points; `bezier` → cubic Bézier `path`; `text` keeps its rotation, `~` becomes a space)                                                                                                                                                                       |
| `(fill (type none                                                                                                              | outline                                                                                                                                                                                                                                                                                                                                  | background))` | `fill="none"` / `#0f172a` (outline) / `#fef3c7` (background, matching the built-in symbols) |
| `(stroke (width …) (type solid                                                                                                 | dash                                                                                                                                                                                                                                                                                                                                     | dot           | dash_dot                                                                                    | dash_dot_dot))` | `stroke-width` and `stroke-dasharray`; `width 0` uses KiCad's default 0.254 mm |
| `(pin <type> <style> (at x y angle) (length L) (name …) (number …) (hide yes))`                                                | Port `T<number>`; label is the pin name (`~` or empty → the number); `pinNumber` keeps the original number; `side`/`offset` derive from the pin's outer end `(x,y)` relative to the symbol's outer box (the pin line runs from the outer end towards `(x,y)` inside the body). Hidden pins (e.g. LM2904's V+) are skipped with a warning |
| mm coordinates, Y axis up                                                                                                      | Bounding box of all graphics (including pin outer ends), scaled proportionally to `--max-size` (default 160 px, short side at least 8 px); wrapper `<g transform="scale(s) translate(-minX maxY) scale(1 -1)">` flips Y                                                                                                                  |
| mm stroke widths → px                                                                                                          | Graphic strokes are clamped to 1.2–2.2 px and pin strokes to 1.0–1.8 px (otherwise tiny symbols such as GND would turn into a black blob)                                                                                                                                                                                                |
| electrical types `input/output/bidirectional/tri_state/passive/power_in/power_out/open_collector/open_emitter/no_connect/free` | `electricalType` is always `generic` (same as QET/symblr) while `pinNumber` keeps the number; `pinType` is not mapped to ERC rules yet                                                                                                                                                                                                   |

**Symbol id**: `kicad_<slug of NAME>`; if two distinct names in one library collide after slugging (e.g. `D_Bridge_+AA-` and `D_Bridge_-AA+`), the later one gets an 8-hex suffix `kicad_<slug>_<hash>`.

**Rejection codes**: `KICAD_LEGACY_FORMAT` (old `EESchema-LIBRARY` text format), `KICAD_INVALID_SEXPR` (unbalanced parentheses/quotes), `KICAD_INVALID_LIBRARY` (not a `(kicad_symbol_lib …)`), `KICAD_NO_SYMBOLS`, `KICAD_EMPTY_SYMBOL` (neither drawable graphics nor pins), `KICAD_EXTENDS_CYCLE`, `KICAD_UNRESOLVED_EXTENDS` (base symbol not in the same folder/library batch; import the base's `.kicad_sym` or the whole `.kicad_symdir`).

**Provenance**: `format: "kicad-sym"`, `originalId` is the top-level symbol name, `originalName` is the display name including `(unit x/y)`, `sha256` hashes the `.kicad_sym` file, `license`/`sourceUrl` come from `--license` / `--source-url`. The official KiCad libraries are CC-BY-SA-4.0 (with the KiCad exception); attribute them properly when redistributing.

### 5. Batch de-duplication and unsupported formats

- When several files derive the same symbol id, later ones are rejected with `DUPLICATE_ID` (the message names the first file).
- Unknown extensions → `UNSUPPORTED_FORMAT`; files larger than 4 MB (32 MB for `.kicad_sym`) are skipped with a warning.
- A failed `(extends …)` resolution in a KiCad library never fails the whole batch: the other symbols are still emitted, only the child is rejected with `KICAD_UNRESOLVED_EXTENDS`.

## Examples

`examples/symbols/` contains small readable sources covering the main branches of all four formats:

| File                                          | Coverage                                                                                                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `examples/symbols/qet/ground.elmt`            | modern 0.100, single `n` terminal, zh/en/fr names, plain path graphics                                                                                                             |
| `examples/symbols/qet/coil.elmt`              | `rect` + diagonal + dashed lead, `dynamic_text` ignored, two `n`/`s` terminals                                                                                                     |
| `examples/symbols/qet/lamp-0.80.elmt`         | legacy 0.80, numeric terminals `0`/`2`, `arc`, `polygon` with `closed="false"`, static `text`                                                                                      |
| `examples/symbols/svg/changeover-switch.svg`  | `viewBox`, `<title>`, `<style>` stripping, inherited root attributes, fallback ports                                                                                               |
| `examples/symbols/symblr/demo-pack.json`      | symblr v1 two-symbol pack (electrical / hydraulic, exercises `--discipline`)                                                                                                       |
| `examples/symbols/kicad/passives.kicad_sym`   | KiCad 9/10 format: Resistor (a `fill background` rectangle + two pins), Capacitor_Polarized, Thermistor_NTC (`text "t°"`)                                                          |
| `examples/symbols/kicad/opamp-dual.kicad_sym` | Multi-unit: OpAmp_Dual (op-amp units A/B plus a power-pins-only unit 3; `polyline` triangle, `fill background`, `+`/`-` texts) and OpAmp_Single (5 pins: inputs, output, supplies) |

Two packs are generated from the examples: `examples/symbol-packs/demo-symbol-pack.json` (QET + SVG + symblr, 6 symbols, 9.4 KB, 0 rejected, 1 warning: the SVG uses fallback ports) — import it in the editor to get 「继电器线圈」, 「保护接地」, 「指示灯」, "Changeover switch (SPDT)", "Fuse" and "Hydraulic pump"; and `examples/symbol-packs/kicad-demo-pack.json` (KiCad, 7 symbols, 12.7 KB, 0 rejected, 0 warnings) — import it to get Resistor, Capacitor_Polarized, Thermistor_NTC, OpAmp_Single and the three units of OpAmp_Dual (two amplifiers plus a power unit).

## Licensing and provenance

- **QElectroTech's element library** is CC-BY-3.0 (its terms forbid using the library content as machine-learning training data). When importing it, record `--license CC-BY-3.0 --source-url <repository>`; `provenance[]` keeps each symbol's source file and original name so derivative works can attribute properly. Whether and how to redistribute is up to you.
- **symblr packs** carry their own `manifest.data_license` (e.g. CC0-1.0), written per symbol into `provenance[].license`.
- For standalone SVGs fill in `--license` yourself.
- The tool never fetches or downloads anything; you are responsible for where the input files come from.

## Known limitations

- QET `dynamic_text`, external images and simulation behaviour are not imported; only static geometry and static text are converted.
- SVG conversion is static: animations, scripts, external fonts/images and filters are not preserved (scripts and external references are removed for safety).
- Port `electricalType` is always `generic` (the QET/symblr/KiCad pin electrical types are not mapped to ERC rules yet); edit the symbol JSON afterwards if you need precise pin types.
- KiCad: De Morgan alternate body styles (a second style besides `_1_1`) are not imported and produce a warning; `(embedded_fonts)`, `(image …)` bitmaps and KiCad-specific properties are skipped; legacy `.lib` text libraries are rejected with a hint; `extends` bases must be imported together from the same folder or `.kicad_symdir`; hidden pins produce no port (warning); every unit of a multi-unit symbol is an independent symbol and is not tied together as U1A/U1B on the canvas (name them `U1A`, `U1B` yourself).
- SVG has no port metadata, so fallback ports are only a starting point; use `importSvgSymbol`'s `svgPorts` option or the editor's generic configurable component for exact ports.
- Imported symbols still obey the editor's custom-symbol limits (single `svgBody` ≤ 24000 characters); oversized QET or KiCad elements are rejected by `normalizeCustomSymbol` and reported in `rejected[]` (all 721 unit symbols of the official KiCad Device library pass; the largest `svgBody` is about 9.4 KB with at most 22 pins).
- Imported symbols live in the browser's localStorage "custom symbols" and are saved with the `.elecanvs` project; save your project before clearing site data.

## Related documentation

- [User guide · Symbols](./USER_GUIDE.en.md)
- [`.elecanvs` project format](./PROJECT_FORMAT.md)
- [Release process](./RELEASE.md)
- [Performance](./PERFORMANCE.md)
- [API: `packages/symbols/src/bulkImport.ts`](../packages/symbols/src/bulkImport.ts)

中文版：[SYMBOL_IMPORT.md](./SYMBOL_IMPORT.md)

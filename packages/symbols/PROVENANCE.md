# Symbol Library Provenance & Licensing (`@elecanvs/symbols`)

All SVG symbol definitions in `@elecanvs/symbols` are **authored originally for the `elecanvs` project** and released under the **MIT License** (see repository root `LICENSE`).

## Compliance Statement

- **Zero copied third-party vector assets**: No SVG paths, XML definitions, or graphic blocks were copied from GPL/LGPL/AGPL projects (such as QElectroTech `.elmt` libraries or KiCad symbol libraries), nor from proprietary commercial CAD libraries (EPLAN, AutoCAD Electrical, SolidWorks Electrical, etc.).
- **Clean-room conceptual alignment**: Visual shapes are simplified, original geometric drawings created with basic SVG primitives (`<rect>`, `<line>`, `<circle>`, `<path>`, `<text>`) to convey standard electrical engineering meaning familiar to Chinese and international engineers.
- **No watermark or license lock**: All symbols are free to use, modify, redistribute, and export (including to DXF R12 and WireViz YAML) under MIT terms.

## Library Composition (67 Symbols)

| Source file | Count | Style & purpose |
| --- | ---: | --- |
| `src/index.ts` | 59 | Base color-accented symbols covering 10kV secondary circuits, cabinet general primitives, power distribution, control/protection, actuators, sensors, and robotics harness |
| `src/terminalWiringSymbols.ts` | 8 | Monochrome (`#111827`) symbols tailored for conventional cabinet terminal-wiring diagrams (`TERMINAL_WIRING_SYMBOLS`, e.g., LD-B10 controller wiring) |
| **Total** | **67** | Complete `@elecanvs/symbols` export (`SYMBOL_LIBRARY`) |

## Standard Reference Breakdown

| `standard` label | Count | Reference scope |
| --- | ---: | --- |
| `GB/T 4728` | 45 | Conceptual alignment with China National Standard GB/T 4728 (Electrical Symbols for Diagrams / 电气简图用图形符号): coils, contacts, breakers, disconnectors, CT/VT, fuses, pushbuttons, motors, meters, and monochrome terminal-wiring primitives |
| `IEC 60617` | 12 | Conceptual alignment with IEC 60617 (Graphical Symbols for Diagrams): indicator lamps, ammeters, terminal blocks, protective earth, battery/E-stop/DC-DC, BLDC motor, CAN terminator, PT100/TH sensors, solid-state relay |
| `CUSTOM` | 10 | Project-specific functional block & annotation symbols with no single standardized pictogram: robotics IPC, servo driver, 6-pin connector, encoder, LiDAR/camera, CAN hub, PDU box, protection IED, group box, cross-sheet reference arrow |

> **Note**: Marking a symbol with `standard: "GB/T 4728"` or `standard: "IEC 60617"` denotes **conceptual convention compatibility** for schematic communication; it does **not** reproduce copyrighted ISO/IEC/GB official document plates or claim formal certification by standards bodies.

## Metadata & Integrity Verification

- JSON Schema (Draft 2020-12): [`schema/symbol-definition.schema.json`](./schema/symbol-definition.schema.json)
- Runtime isomorphic validator: [`src/validateSymbols.ts`](./src/validateSymbols.ts)
- Automated Vitest verification: [`src/symbols.test.ts`](./src/symbols.test.ts)
- Generated human-readable catalog: [`../../docs/symbol-catalog.md`](../../docs/symbol-catalog.md)

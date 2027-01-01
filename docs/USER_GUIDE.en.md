# elecanvs User Guide (English)

> **English** · [中文](USER_GUIDE.md) · [README](../README.md)
>
> Target audience: electrical engineers, control-panel designers and developers who want to draw, check and export wiring diagrams with elecanvs. No programming experience is required for the editor workflow.

## Table of contents

1. [What is elecanvs](#1-what-is-elecanvs)
2. [Install and start](#2-install-and-start)
3. [Interface overview](#3-interface-overview)
4. [Draw your first diagram in five minutes](#4-draw-your-first-diagram-in-five-minutes)
5. [Canvas and entities](#5-canvas-and-entities)
6. [Symbol library](#6-symbol-library)
7. [Wires](#7-wires)
8. [Multi-sheet drawings](#8-multi-sheet-drawings)
9. [Terminal strips](#9-terminal-strips)
10. [Tracing and ERC](#10-tracing-and-erc)
11. [AI with DeepSeek Harness (dsh)](#11-ai-with-deepseek-harness-dsh)
12. [Import, export and data safety](#12-import-export-and-data-safety)
13. [Keyboard shortcuts](#13-keyboard-shortcuts)
14. [FAQ and known limitations](#14-faq-and-known-limitations)

---

## 1. What is elecanvs

**elecanvs** is an open-source (MIT) AI-assisted electrical wiring diagram and terminal-strip plugin suite for **DeepSeek Harness (dsh)**. It includes a browser-based editor, a typed Intermediate Representation (IR), a 107-symbol built-in library with two default-installed symbol packs, an ERC/tracing engine and 22 `dsh` tools (12 `elecanvs_*` + 10 `terminal_*`).

Core ideas:

- **The IR is the single source of truth.** The canvas, imports/exports and AI tools all read and write the same `ElecanvsDocument` JSON. The editor never hands raw SVG or pixel coordinates to the AI.
- **Editable locally, extendable by AI.** You can draw by hand and let the assistant produce patch previews that you apply with one click.
- **Real electrical rules.** Traces, ERC, terminal-strip checks and network merging all work on the same model.

### Monorepo layout

| Package                    | Purpose                                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `packages/ir`              | Types, validation, wire tracing, ERC, Patch/Diff, BOM / wire list / terminal CSV / WireViz YAML export, samples |
| `packages/symbols`         | 67 IEC 60617 / GB/T 4728 and robotics SVG symbols with port anchors, bilingual docs and search                  |
| `packages/importers`       | WireViz YAML import, QElectroTech `.qet` import, AutoCAD DXF R12 export                                         |
| `packages/terminal-plugin` | Standalone terminal-strip engine (isomorphic core + `./dsh` tools)                                              |
| `packages/dsh-plugin`      | Main `dsh` plugin: 12 `elecanvs_*` tools, prompts, client tab bridge                                            |
| `packages/editor`          | React 19 + AntV X6 + ELK interactive editor with Chinese/English UI                                             |
| `packages/dsh-utils`       | Shared `dsh` helpers (root-dir guard, error normalization, schema helpers)                                      |

### Documentation map

| Document                              | Contents                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------ |
| [README](../README.md)                | Project overview and quick start                                                           |
| [Symbol catalogue](symbol-catalog.md) | All 107 built-in symbols and 61 default-installed pack symbols with ports and descriptions |
| [Performance report](PERFORMANCE.md)  | Benchmark method and results                                                               |
| [Model E2E](MODEL_E2E.md)             | Real `dsh` headless model test                                                             |
| [Plan](PLAN.md)                       | Roadmap and design notes                                                                   |
| [Session handoff](SESSION_HANDOFF.md) | Engineering handoff notes                                                                  |

---

## 2. Install and start

### Requirements

- Node.js **≥ 22.13** (22 LTS recommended) and pnpm (the version is pinned in `packageManager`);
- A modern browser (Chrome / Edge / Safari / Firefox).

### Install and run

```bash
git clone https://github.com/your-org/elecanvs.git
cd elecanvs
pnpm install
pnpm run build          # build all 7 workspace packages and the frontend
pnpm run start          # start the standalone server and open the browser
pnpm run dev            # http://127.0.0.1:5178 (Vite dev server with HMR)
```

`pnpm run start` is equivalent to `node scripts/standalone-server.mjs` and accepts:

```bash
node scripts/standalone-server.mjs --port 5200 --host 0.0.0.0 --no-open
# or via environment variables
ELECANVS_PORT=5200 ELECANVS_HOST=0.0.0.0 pnpm run start
```

- `--port` – port (default 5190; also `ELECANVS_PORT`);
- `--host` – bind address (default `127.0.0.1`; use `0.0.0.0` for LAN access);
- `--no-open` – do not open the browser automatically;
- if an elecanvs instance is already listening on the port, the script opens it instead of starting another one.

**macOS desktop app**: if the desktop shell has been built on this machine, double-click `Elecanvs.app` to open the same editor without a terminal. It reads and writes the same IR format as the web editor.

Other common commands:

```bash
pnpm run test           # unit tests (218 tests across 6 packages)
pnpm run test:coverage  # coverage gates (IR / dsh-utils ≥ 85 %, editor ≥ 75 %, others ≥ 70 %)
env -u CI pnpm run test:e2e   # Playwright end-to-end tests
node scripts/verify-model-e2e.mjs --dry-run   # real dsh model E2E dry run
```

### Load the plugin into DeepSeek Harness

```bash
cd /path/to/elecanvs
pnpm run build
pnpm run dsh:patch
cd /path/to/deepseek-harness
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.generated.yml --dump-config
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.generated.yml
```

`cordis.patch.yml` is an example from the author's machine and contains absolute paths. Run `pnpm run dsh:patch` after cloning, moving, or rebuilding to write the gitignored `cordis.patch.generated.yml` for your machine. The generated patch mounts all 22 tools. In a real DSH session, tool `path` arguments resolve against the **current session workspace**; `rootDir` remains a fallback for direct calls without a session context. Only DSH 0.3.0-rc.5 has been verified; see [DSH_INTEGRATION.md](DSH_INTEGRATION.md) for the compatibility matrix and unverified Web-session items.

### First look

- The editor opens with a sample drawing. Use the sample selector in the toolbar to switch between the 10 kV secondary, cabinet wiring, robotics harness and LD-B10 field wiring samples.
- Use the **中文 / EN** button at the top right to switch the UI language; the choice is persisted.

---

## 3. Interface overview

| Region            | What it does                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top toolbar       | New drawing, sample selector, undo/redo, layout and layout settings, command palette, focus mode, zoom, grid, language switch, save, refresh drawing, SVG/PNG/PDF export (plus **Export page PDF**) |
| Left sidebar      | Symbol library (search, grouped categories, advanced standard/domain filters, favourites, recents, custom JSON import)                                     |
| Center canvas     | Draw, select, move, rotate, wire; multi-sheet tabs on top                                                                                                  |
| Right inspector   | Seven tabs: **Properties**, **Trace**, **ERC**, **Terminal strip**, **Relay banks**, **AI patch**, **Import/Export** (counts show as a small corner badge) |
| Bottom status bar | Hints, status messages and the active sheet                                                                                                                |

![Editor overview](screenshots/elecanvs-10kv.png)

### The six right-hand tabs

1. **Properties** – the selected device, group, bus, reference or the current sheet/document properties.
2. **Trace** – follow the net of a selected device or wire, with the full wire chain and cross-sheet hops.
3. **ERC** – run electrical rule checks; click a finding to jump to the offending entity.
4. **Terminal strip** – build, configure, inspect and export DIN-rail terminal strips.
5. **AI patch** – paste or receive a patch JSON, preview the diff, then apply it.
6. **Import / Export** – export to WireViz YAML, BOM CSV, wire list CSV, terminal CSV, DXF R12 or IR JSON; import JSON / YAML / QET / KiCad (hierarchical schematics: select the root and sub-sheets together).

---

## 4. Draw your first diagram in five minutes

1. **Pick a symbol.** Search in the left sidebar (e.g. `断路器` / `breaker`) and click it, or drag it onto the canvas.
2. **Place and arrange.** Drag the device to position it; hold `Shift` to snap; use the alignment tools for neat rows.
3. **Wire it.** Hover over a port anchor until it highlights, then drag to another port. A wire is created with an automatic label (`L1`, `L2`, …).
4. **Set properties.** With the device selected, edit tag, name, model, location and rotation in the **Properties** tab.
5. **Check.** Open the **ERC** tab and run the check. Fix any errors (dangling wires, duplicate tags, missing power, etc.).
6. **Save.** Press `Ctrl/⌘+S` to download the IR JSON, or use **Import / Export → IR JSON**.
7. **Export deliverables.** Still in **Import / Export**, choose WireViz YAML, BOM CSV, wire list CSV, terminal CSV, DXF R12 or the multi-sheet XLSX workbook and download. The toolbar also exports the current view as SVG, PNG or vector PDF with embedded CJK text; **Export page PDF** in the same menu exports only the active sheet as one single-page vector PDF named with its sheet id (for example `…-S2.pdf`). Exported SVGs apply rotations directly to rotated image elements, so external converters such as `rsvg-convert` render rotated symbols and their text at full size instead of shrinking or squashing them. Use **SVG (per sheet)** / **PDF (per sheet)** to export every sheet in the chosen **Export scope** as its own single-page file — each PDF sheet is a separate page with embedded CJK text, and several files are packed into one zip. Press `Ctrl/⌘+Shift+S` for an `.elecanvs` project package that includes custom symbols.

   If a banner says a new version of the app is available, or an export fails with "The app has been updated. Please refresh the page and try again.", this tab is still running an older build whose lazy-loaded modules were replaced by a rebuild — click **Refresh page** on the banner to load the latest build (save unsaved changes first).
8. **Local folder staging / Documents library.** In **Import / Export → Local folder staging**, open a local project folder or save the current project back to it; saving overwrites `project.elecanvs` / `document.json` in place. In the desktop app the **Documents drawing library** keeps every drawing in its own folder under `Documents/Elecanvs/<drawing name>/`: open one from the list and press **Save** to overwrite that drawing in place. Nothing is uploaded.

### Try the sample files

| Sample                                    | Contents                                              |
| ----------------------------------------- | ----------------------------------------------------- |
| `examples/10kv-secondary.elecanvs.json`   | 10 kV secondary circuit, 13 devices, 15 wires         |
| `examples/cabinet-wiring.elecanvs.json`   | Control cabinet with terminal strips, 2 sheets        |
| `examples/robotics-harness.elecanvs.json` | Robotics harness with CAN labels, 8 devices, 19 wires |
| `examples/dsh-drawing-test.elecanvs.json` | Small test drawing for AI patches                     |

You can open a sample from the toolbar, or import it from a file.

---

## 5. Canvas and entities

### 5.1 Devices

- A device is an instance of a symbol placed on a sheet. It has `id`, `symbolId`, `tag`, `name`, `x`, `y`, `width`, `height`, `rotation`, ports, and free-form `meta`.
- Double-click or use **Properties** to edit text fields. Changes commit to the document immediately and can be undone.
- **Delete**: select and press `Delete` / `Backspace`, or use the button in Properties. Wires connected to a deleted device are removed together with it (undo restores both).
- **Multi-select**: drag a rubber band on empty canvas, or hold `Shift`/`⌘` and click.
- **Single-terminal power symbols**: the built-in L, N, L1, L2, L3, PE, 24V and 0V symbols have one port and a **Power text** field in Properties for custom display text (up to 16 characters, stored in `Device.meta.powerText`).

### 5.2 Moving and snapping

- Drag a device to move it. With grid snap on (toggle with `G` or the grid button), coordinates snap to a 10 px grid; otherwise 1 px.
- Arrow keys nudge the selection by 10 px per press; hold `Shift` for continuous movement.
- Align / distribute tools in the toolbar work on two or more selected devices. `Alt+A` left-aligns.

### 5.3 Rotating devices

Select a device and rotate it in one of three ways:

1. Type an angle `0–359` in the **Rotation** field in Properties (step 15°);
2. Click the **↺ CCW 90°** / **↻ CW 90°** buttons in Properties;
3. Drag the rotation handle on the canvas (15° steps).

Rules:

- Rotation is stored as integer degrees in `Device.rotation` and survives save/import.
- Devices rotate around their **center**; ports rotate with the body and wires follow their bound ports.
- Only regular devices rotate. Text annotations, group boxes and cross-sheet references have no rotation.
- Rotation is undoable.

### 5.4 Tag and name labels

- Every regular device renders a **tag** label and a **name** label. They are independent, movable nodes.
- Drag a label to reposition it. The offset from the device center is saved in `Device.meta.tagLabelDx/Dy` or `nameLabelDx/Dy`.
- Labels follow the device when it is moved or resized. When a device rotates around its center, labels **do not rotate with it** — they keep their offset from the center. Drag them again if they overlap the rotated body.
- Labels are excluded from box selection, `Ctrl/⌘+A`, alignment and multi-select; they cannot be deleted by `Delete` (select the device instead).
- Text annotations, group boxes and cross-sheet references do not have labels.
- **Multi-line names**: the **Name** field in Properties is an auto-growing textarea. Press **Ctrl+Enter** (or **Cmd+Enter** on macOS) to insert a line break at the caret; a plain `Enter` does not add one, and pasted text containing line breaks works too. The canvas name label is as wide as its longest line and grows by 14 px per line, staying horizontally centred and expanding outward from the device; the tag label remains single-line. Line breaks are stored in `Device.name` and persist through undo/redo, IR export, project packages and draft autosave.
- **Show / hide**: with a regular device selected, the **Tag / name labels** group in Properties offers **Show tag** and **Show name** switches to hide or restore each label independently. A hidden label is not drawn on the canvas and no longer acts as a wire-routing obstacle; re-check it to bring it back (the dragged position is kept). This only affects display and **still works while the device is locked**. Text annotations, note points, group boxes, cross-sheet references and single-ended power flags draw their own text and have no such switches. The flags are stored in `Device.meta.tagLabelHidden` / `nameLabelHidden` and persist with IR export and draft autosave.
- **Pin names show / hide**: for devices with ports (regular symbols, generic components, relay banks, terminal strips and so on), the **Pin names** area in Properties offers a **Show pin names** switch that hides the pin names / port numbers (for example `13`, `14` or `U1_NO`). Block/module symbols such as PLCs, IO-Link masters, relay modules, generic components and terminal strips place their text inside the body by default so external wires cannot cover it; ordinary contacts remain outside. Hiding them leaves port anchors, connection points, existing wires and nets completely unchanged, and does not affect the tag / name labels; unused ports still render as X. When pin names are hidden, the tag and name labels automatically move closer to the device (manually dragged offsets are kept). This only affects display and **still works while the device is locked**. Devices without ports, text annotations, note points, group boxes, cross-sheet references and power flags (which draw their own text) have no such switch. The flag is stored in `Device.meta.portLabelsHidden` and persists with IR export and draft autosave.
- **Text size**: the **Text size** area in Properties sets the font size of the **tag** (default 11.5 px), **name** (default 10.5 px), **pins** (default 8.5 px) and **symbol text** (default: the symbol's own size) independently, from 6 to 48 px, with 10 / 12 / 14 / 18 / 24 presets; clear a field to restore its default. Tag / name label boxes and default offsets follow the chosen size (the tag grows upward and the name downward, never covering the body), and pin labels resize together with their background boxes. Generic component titles can be sized separately (empty means auto-fit to the body); relay banks, power flags, embedded sub-sheet views and exported SVG all follow. Sizes are stored in `Device.meta.tagFontSize` / `nameFontSize` / `portLabelFontSize` / `symbolFontSize`, **remain editable while the device is locked**, and persist through undo/redo, IR export, project packages and draft autosave. Text annotations, note points, group boxes and terminal strips keep their own dedicated font-size inputs.

### 5.5 Wires and junctions

- A wire connects two ports (`fromPortId` → `toPortId`) and stores its `label`, `signalType`, `gauge`, `color`, `routeMode` and optional polyline points.
- See [7. Wires](#7-wires) for editing details.

### 5.6 Power buses

- A bus is a horizontal line representing a shared power rail (e.g. L1/N/PE). Devices attach to it through bus ports.
- Drag the bus to move it; drag its endpoints to resize. Its pins take part in ERC.
- Edit the bus label / voltage / frequency / wire gauge in Properties.

### 5.7 Functional groups and text annotations

- **Group box**: a labelled rectangle used to visually group devices. Edit its title (multi-line; long text wraps automatically), font size (8–48, default 12, presets 10 / 12 / 14 / 18 / 24), description, width and height in Properties, or drag the canvas resize handles repeatedly after selecting it. The minimum size is 80×60 and the size is saved in the IR document. The title is an independent label that always renders in bold black, wraps to the frame width and grows downwards as lines are added so it never spills outside the frame. It can be dragged anywhere inside or outside the frame and may overlap wires; its offset and font size are saved in the IR document (`labelDx` / `labelDy` / `labelFontSize`).
- **Text annotation**: free text on the canvas; not a device, no ports, not rotatable. Its box auto-fits the text — width follows the longest line (text area capped at 320 px, longer lines wrap automatically) and height follows the line count and font size (8–72 px), so there is no fixed 240×60 empty frame; older documents tighten on load. Its text box is purely visual: **wires (including the interactive connection preview) run straight through it and never detour around it**, and moving or editing the annotation does not re-route wires.
- **Note point** (`note_point`): a “dot + explanation” annotation tool in the **Annotation tools** group at the top of the left palette. Click **Note point** to drop a hollow dot on the canvas; Properties opens automatically so you can type the explanation text (multi-line, word-wrapped to the pixel width, with the node height following the line count).
  - **Dot style**: hollow dot (optional point), solid dot, or no dot (text only). Font size (8–48, presets 11 / 13 / 16 / 20 / 28) and text colour are adjustable.
  - Dragging, deleting, copy/paste, undo/redo and double-click-to-focus work like other annotations. A note point does **not** rotate, scale, connect electrically, participate in ERC or block wire routing (wires may run straight through its area), and it is not counted as a built-in symbol. Its style lives in device `meta` (`dotStyle` / `fontSize` / `color`), its text in the device `name`, and everything persists through IR export, project packages and draft autosave.

### 5.8 Cross-sheet references

- A cross-sheet reference points to a device on another sheet. Add one from the symbol palette (the **Cross-sheet reference** symbol); its properties let you edit the signal, target sheet and target device.
- Its **target sheet** selector lists all sheets. Click **Jump** to switch to the target sheet with the referenced device highlighted.
- When a sheet is deleted, references pointing to it are reported and the delete dialog shows how many inbound references exist.

### 5.9 Scaling devices

Select a regular device and use the **Device scale** area in Properties to resize it proportionally:

- **− / +** buttons step the scale down / up by a factor of 1.2 and show the current percentage;
- the percentage between them is an editable integer field (25–400): press Enter or blur to apply, out-of-range values clamp to the limits, non-numeric or empty input reverts to the current value, Esc cancels and ↑/↓ nudge by 1%;
- **Restore** returns the device to its original size;
- You can also drag the **resize handle** at a corner of the selected device on the canvas — the aspect ratio is preserved;
- The scale range is **25%–400%**; the − / + buttons scale around the device center, the canvas handle anchors the opposite corner, and ports and attached wires follow;
- The original size is stored in `Device.meta.originalWidth / originalHeight` in the IR; scaling is undoable / redoable;
- Text annotations and cross-sheet references cannot be scaled; group boxes can be resized as described in 5.7.

### 5.10 Locking devices

Locking protects a device from accidental movement after layout. No lock icon is drawn on the canvas, and routing is not affected by the lock:

- Select the device and click **未锁定 · 点击锁定** in the **Component lock** area of Properties; the button becomes **已锁定 · 点击解锁**. Click again to unlock;
- A locked device cannot be dragged, nudged with arrow keys, moved by align/distribute, rotated or scaled. ELK auto-layout also preserves its position;
- **Pin layout position** is a lighter alternative in the same Properties area: it keeps the device at its current coordinates during ELK auto-layout but still allows manual movement, resizing, port editing and deletion. The flag is stored in `Device.meta.layoutPinned` and supports undo / redo;
- Use **More → ELK Layout** to re-run automatic layout at any time. **More → Layout settings** offers balanced, compact, clear and power-vertical presets plus direction, spacing, aspect ratio, search rounds and automatic candidate selection; the settings persist in `metadata.elkLayout`. **More → Tidy wires** separates overlapping routes without moving devices, preserves port anchors and manual bends, reports remaining overlaps, and is undoable;
- Canvas drag events immediately restore a locked device to its saved coordinates, preventing visible drift or snap-back;
- Rotation and scaling controls in Properties are disabled while the device is locked;
- The state is stored in `Device.meta.locked` in the IR, so it survives save/import and supports undo / redo;
- A locked device is also **protected from deletion**: the Properties delete button is disabled and shows "Locked", the context-menu entry reads "Delete (locked)" and is disabled, and `Delete` / `Backspace` skips locked devices (and their wires) with a status-bar notice. Unlock the device first to delete it;
- **Combos are atomic under lock**: if any member of a combo is locked, the whole combo cannot be dragged, nudged, aligned or deleted, and dragging snaps it back with a notice. Copying a combo duplicates the frame, members and internal wires; any locked flags on members are preserved, so unlock the copy before moving or deleting it;
- Locking restricts position, size and deletion. Tag, name, specification and BOM parameters remain editable; for generic components the port name and electrical type also stay editable. Port side, position, add/remove, distribute and spacing controls, Alt+dragging a port on the canvas, and the relay bank's channel count, orientation, pitch, contact form and disabled-port settings are disabled or rejected until the device is unlocked;
- Document integrity validation rejects wires and shorting bridges that reference a disabled port (drawn as **X**);
- The lock has no canvas icon and adds no routing obstacle: wires are routed around the device's actual footprint and ports only.
- The **Coordinates** field in Properties provides numeric X / Y inputs for precise placement; both are disabled while the device is locked.
- When a device rotates, its tag, name and pin/port text stay upright instead of rotating with the symbol graphic.

### 5.11 Component parameters (selection / BOM)

The **Component parameters (selection / BOM)** section in Properties provides 12 selection and procurement fields:

| Field                 | Stored as                   | Example                                  |
| --------------------- | --------------------------- | ---------------------------------------- |
| Manufacturer          | `Device.manufacturer`       | Schneider / Siemens                      |
| Cross-reference group | `Device.crossRefGroup`      | `KM1`, `KA2`                             |
| Rated voltage         | `Device.meta.ratedVoltage`  | `AC 400V`                                |
| Rated current         | `Device.meta.ratedCurrent`  | `16A`                                    |
| Rated power           | `Device.meta.ratedPower`    | `2.2kW`                                  |
| Coil voltage          | `Device.meta.coilVoltage`   | `DC 24V`                                 |
| Contact rating        | `Device.meta.contactRating` | `AC 250V / 5A`                           |
| Poles                 | `Device.meta.poles`         | `3P` / `4P`                              |
| Protection rating     | `Device.meta.ipRating`      | `IP54`                                   |
| Operating temperature | `Device.meta.operatingTemp` | `-20~60°C`                               |
| Mounting              | `Device.meta.mounting`      | `DIN rail` / `Panel`                     |
| Notes                 | `Device.meta.notes`         | Selection, replacement or mounting notes |

- All values are stored as strings on the device; leave a field empty to omit it. Changes persist in IR JSON, `.elecanvs` project packages and the IndexedDB draft autosave.
- Manufacturer and cross-reference group use existing IR device fields; the other ten fields live in `Device.meta`, so older documents still import and export cleanly.

### 5.12 Device combos

Bundle devices (and the wires between them) into one unit so they always move together:

- **Create a combo**: multi-select two or more devices or wires (`Shift` / `⌘` click or rubber-band selection); the toolbar above the canvas then offers **Create combo** (创建组合). Clicking it adds a purple frame auto-fitted around the members, named `组合 1`, `组合 2` and so on. Objects that already belong to a combo cannot be grouped again — detach first;
- **Select and move as one**: clicking any member or the combo frame selects the whole combo. Dragging any member moves every member and its internal wires together, with the frame following automatically; arrow-key nudging and align / distribute also act on the whole combo;
- **Copy / paste / duplicate**: `⌘/Ctrl+C`, `⌘/Ctrl+V` and `⌘/Ctrl+D` copy the whole combo as a new combo (member devices and wires get fresh IDs, and the combo number increments);
- **Detach**: with a combo selected, click **Detach combo** (取消组合) on the toolbar. Only the frame is removed; all member devices, wires and connections stay intact;
- **Delete**: pressing `Delete` / `Backspace` with a combo selected removes the frame and all members (attached wires are cascaded as usual) and can be undone. As long as focus is not inside a text input, `Delete` / `Backspace` also works when keyboard focus sits on a toolbar or Properties button;
- **Lock protection**: if any member of a combo is locked, the whole combo is frozen — dragging, nudging or aligning snaps it back with a status-bar notice, and deleting is blocked for every member, not just the locked one. Unlock the member first;
- **Persistence**: a combo is a group box in `doc.groups` carrying `memberIds` (ordinary group boxes have no `memberIds` and are unaffected). Combos persist in IR JSON, `.elecanvs` project packages, draft autosave and undo / redo.

---

## 6. Symbol library

- **107 built-in symbols**: 64 base symbols (breakers, contactors, relays, fuses, transformers, motors, switches, lamps, grounds, terminal blocks, etc., including the generic configurable component, the bare **Single Endpoint** and the **Vertical L/N Busbar** `bus_ln_vertical` — two full-height L1/N rails with four paired right-side taps and top/bottom feed-through ports) plus 8 monochrome terminal-wiring symbols, 26 expansion symbols and 9 single-terminal power symbols (L, N, L1, L2, L3, PE, 24V, 0V and a textless generic **Power / 电源**) with editable **Power text**.
- **PT100 sensor and transmitter (two separate components)**: search "PT100" to find both. **PT100 Temperature Sensor** is the **3-wire RTD body only** with three terminals — terminal 1 on top (single lead) and terminals 2/3 paired on the bottom — and contains no transmitter. **PT100 Temperature Transmitter (TT)** is a separate component whose left **terminals 1/2/3 form one grouped 3-wire RTD input** (for the three sensor leads), with `OUT+` / `OUT-` on the right as a 2-wire 4–20 mA current-loop output. Wire 1↔1, 2↔2, 3↔3.

  ![PT100 3-wire sensor and separate temperature transmitter](screenshots/pt100-symbols.png)

- **Single Endpoint (one port only)**: under **Cabinet & wiring → Terminals & grounding**, or search "single endpoint / endpoint / test point". It draws nothing but a single terminal ring: no body graphic, no tag, no name and no pin number by default (each can be switched on in the Properties panel). Its footprint is 20 × 20 px, and the ring is a normal wireable port that takes part in net tracing and ERC.
- **2 extension packs installed by default (61 more symbols)**: General Electrical (39: RCD/OVP protectors, fuse-switches, 1P-4P miniature circuit breakers, MCCB, thermostat, time switch, foot switch, reversing switch, wattmeter, frequency meter, pushbuttons with lamp, alarm devices, rectifier bridge, Zener/PNP/PMOS/IGBT/SCR/optocoupler/triac, motors, generator, battery, UPS, socket, plug …) and Industrial Control & Instrumentation (22: PLC CPU/DI/DO/AI/AO/comm, HMI, industrial switch, safety light curtain, guard locking switch, stack light, flow/level/pressure transmitters, load cell, servo motor, braking unit, EMI filter, vision camera, IO-Link master, motor protector, phase-sequence relay). They are registered automatically on first open, persisted in IndexedDB and grouped under their normal categories — **168 symbols in total**. No install panel is shown.
- Each symbol carries Chinese and English names, a bilingual description (`descriptionZh` / `descriptionEn`), usage notes, keywords and aliases, and port anchor metadata.
- Symbols are organised into **13 canonical categories** folded into 4 built-in groups (**Power & distribution**, **Control & protection**, **Electronics & robotics**, **Cabinet & wiring**), plus **Custom**, **Deleted** and **Recently used**. Legacy 10 kV, robotics sub-category and process-instrumentation names are folded automatically; extension-pack symbols stay in their normal categories, while imported or user-saved symbols live under Custom.
- **Search** supports weighted Chinese/English matching. Chinese names, aliases and keywords are also searchable by full pinyin or pinyin initials out of the box (`duanluqi` / `dlq` for 断路器, `bpq` for 变频器, `wdcgq` for the PT100 temperature sensor). Use the category / standard / domain filters to narrow results.
- **Favourites and recents** are stored locally in the browser. Favourite symbols are placed first within their category.
- **Custom symbols**: the import button accepts custom JSON files and also KiCad `.kicad_sym`, QElectroTech `.elmt` and standalone `.svg` files directly (converted automatically). A custom symbol must pass validation (ports, bounds, metadata) and persists in IndexedDB; symbols still used by a device cannot be removed.
- **Delete and restore**: every symbol card has a remove action. Built-in and extension-pack symbols move to the **Deleted** group and can be restored; true custom symbols are permanently removed, and custom symbols still used by a device remain protected.
- Selecting a symbol shows a **bilingual info card** with its description, usage and port list.

### 6.1 Configurable custom component

Search for **Configurable Custom Component** or `generic_component`, add it to the canvas, then configure it in Properties:

- Set the tag, name and model/spec; the body and labels update immediately.
- Enter width and height directly; the component keeps its centre while ports and wires follow.
- Filter ports with the **Top / Right / Bottom / Left** tabs (each shows its port count). **Add port · current side** appends a port on that side and automatically re-flows all same-side ports so they stay evenly spaced; edit labels, sides or delete ports as needed. Even distribution splits the usable span into n equal parts and centres each port in its part (two ports land at 1/4 and 3/4, no longer flush against the edges); side capacity is the usable length divided by the minimum spacing, rounded down.
- Set a component-wide port-label font size (6–20 px, default 8.5 px); it is stored on the device and in the saved custom symbol.
- Click a port's electrical-type button to pick its type from the icon picker (power positive/negative, ground, signal, communication, coil and more).
- Set each port position with a slider or a 0–100% value; hold **Alt** and drag a canvas port to reposition it.
- Use **Distribute ports evenly by side** to split the usable span into n equal parts and centre each port in its part.
- Click **Save to library** to store the current name, model/spec, size and ports as a **Custom Symbol** in the left library. Add it repeatedly from the palette; saving the same configuration again updates the existing entry instead of creating a duplicate, while the original generic component remains editable.
- Connect wires from the ports as usual. All settings persist in IR JSON and support undo/redo.

For the full catalogue, see [docs/symbol-catalog.md](symbol-catalog.md).

---

## 7. Wires

Use the **Routing settings** (slider icon) button in the top bar to adjust global **Safety clearance** (0–32 px, default 2), **Wire spacing** (4–48 px, default 16) and **Default wire width** (0.5–12 px; leave blank for the adaptive 1.8 / 2.4 default). They are stored in document `metadata.wireClearance / wireSpacing / wireStrokeWidth` and persist with drafts, IR JSON and project packages; a wire's `strokeWidth` property overrides the global default.

### 7.1 Creating wires

- Drag from one port anchor to another. Compatible ports connect; a new wire is created with a label like `L3`.
- Several wires may connect to the same port (that is how junctions work).
- Defaults: `signalType` is `dc_control` for most domains and `io_signal` for the robotics harness; gauge defaults to `1.5 mm²` (or `0.5 mm²` for robotics).

### 7.2 Selecting and editing

- Click a wire to select it. In **Properties** you can edit its label, signal type, gauge, colour and routing mode.
- **Route modes**: automatic (orthogonal routing with obstacle avoidance), manual polyline, and straight. The mode is stored on the wire.
- **Drag a segment** to move it: the wire switches to manual routing and stores its polyline points.
- **Drag a bend point** to reshape the polyline.
- **Drag a label** to move the wire label; the offset is persisted.
- **Magnetic port snap**: with grid snap on, dragging a single wired device within 8 px of alignment nudges it (at most 8 px) so its port lines up exactly with the port it is wired to. The wire stays a single straight segment and the status bar reports the snap. Only ports actually wired to the moving device participate; multi-selection drags and grid-off mode keep plain movement.
- **Double-click a wire body** (not its label or a vertex handle) to insert a vertex. The vertex is projected onto the existing route instead of being rounded to the 10 px grid, so a straight wire stays straight.
- Moving a device or a port recomputes automatic routes; manual points are kept.
- The router is a lightweight built-in orthogonal router, not a full electrical auto-router. Use manual bends for critical routes.

### 7.3 Wire properties

| Field          | Meaning                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flow direction | Toggle **arrow at start end** / **arrow at end end** independently; **both are off by default**. Arrows point from the start end to the end end                                                   |
| Label          | Wire number (e.g. `L1`, `24V+`, `A601`)                                                                                                                                                           |
| Show label     | Hidden by default; check to show the label on the canvas while keeping the wire number data and electrical connectivity                                                                           |
| Signal type    | `dc_control`, `ac_power`, `ct_current`, `vt_voltage`, `power_24v`, `power_gnd`, `can_bus`, `ethercat`, `rs485`, `pwm`, `io_signal`, `safety`                                                      |
| Gauge          | Cross-section, e.g. `1.5mm²`, `20AWG`; missing triggers an ERC warning                                                                                                                            |
| Wire colour    | Black by default. Click a swatch (black / red / blue / green / orange / purple / yellow / grey) or enter an IEC code (`RD`, `BU`, `GNYE`, `BK`) or `#RRGGBB`; the label border follows the colour |
| Shielded       | Renders the wire dashed                                                                                                                                                                           |
| Route mode     | `auto` / `manual`                                                                                                                                                                                 |
| Label position | Numeric; use **Reset label position** to restore the default                                                                                                                                      |

The Properties panel also offers **Reset auto-route** (clears manual bend points and returns to automatic orthogonal routing).

---

## 8. Multi-sheet drawings

### 8.1 Sheet tabs

- Tabs at the top of the canvas list all sheets. Click to switch; drag to reorder.
- **+** adds a sheet. The sheet ID is generated; the name defaults to `Sheet N`.
- Double-click a tab (or use the context menu) to rename it.

### 8.2 Sheet properties

With nothing selected, the **Properties** tab shows the current sheet's properties:

| Field        | Notes                                                |
| ------------ | ---------------------------------------------------- |
| Sheet name   | Non-empty                                            |
| Folio number | Free text, e.g. `1` or `A-01`                        |
| Description  | Free text                                            |
| Scale        | Must look like `1:1`, `1:50`, `2.5:1`                |
| Paper size   | One of the standard sizes (`SHEET_PAPER_SIZES`)      |
| Standard     | Drawing standard (`SHEET_STANDARDS`, e.g. GB/T, IEC) |
| Revision     | Free text                                            |

When the sheet is part of a project, document-level fields (drawing title, project name, revision) are shown as well.

### 8.3 Duplicate, reorder, delete

- **Duplicate sheet** copies the sheet's contents with fresh IDs; cross-sheet references inside the copy are remapped.
- **Move left / Move right** (or drag the tab) reorders sheets.
- **Delete sheet** asks for confirmation in a dialog showing how many entities will be deleted and how many inbound references exist. The last remaining sheet cannot be deleted. Deleting is undoable.

### 8.4 Cross-sheet references

- References are devices of symbol `cross_sheet_reference`. They point to a target sheet and optionally a target device.
- Use the **Jump** button in Properties to go to the target sheet; the target device is selected and highlighted.
- References appear in tracing results as cross-sheet hops.

### 8.5 Embedded internal diagram (sub-sheet shown on the same page)

Drawings are usually printed, so a device's internals should be readable without flipping pages. When a device has a **Drill-down sub-sheet** (`childSheetId`, e.g. on a generic configurable component, function module or custom device), you can place an **Embedded internal diagram** on the current sheet:

- Select a device that has a drill-down sub-sheet and press **Embed internal diagram** in the **Nested subdiagram** section of Properties; or right-click the device and choose **Embed internal diagram**. An embedded view (`subsheet_view`) is created on the current sheet and bound to the device's sub-sheet; its **Target sub-sheet** can then be changed in the view's Properties;
- The view shows the target sub-sheet's devices, wires, power buses and nested embedded views read-only and live, scaled to fit its frame. **Double-click** the view or press **Open sub-sheet** in Properties to edit the target sheet; the view refreshes when you return;
- Press **Convert to sub-sheet component** in the view's Properties to turn the read-only view into a real hierarchical component (`generic_component` with `childSheetId`). It keeps the view's position, size and child sheet, inherits the source module's ports (or derives them from the child interface nodes when the source module is gone), and becomes wireable, editable, copyable and part of the BOM — while still drilling down into the detailed internal schematic;
- In Properties you can edit the **Title** (default `<tag> · 内部图`), switch the **Target sub-sheet**, **Locate source module** (select and centre the parent device), **Create missing interface nodes** (add interface/port nodes defined on the parent device but missing from the sub-sheet), and **Delete embedded view** (removes only the view, never the target sub-sheet);
- The view can be moved, resized, copied and deleted, supports undo/redo, locking and tag/name label visibility. It is a read-only reference: it does not participate in connectivity, ERC, BOM or netlist exports;
- If the target sheet is missing, a placeholder is shown. After edits to the sub-sheet or the parent's interfaces, reopen the drawing or re-enter/return from the sub-sheet to see the latest content.

---

## 9. Terminal strips

The terminal strip is a standalone plugin capability. You can use it in the editor or via the `terminal_*` tools in `dsh`.

![Terminal strip panel](screenshots/elecanvs-terminal-horizontal.png)

### 9.1 Creating and selecting

- In the **Terminal strip** tab, click **New terminal strip**: creates a 4-unit strip with tag `XT{n}`. In the 10 kV secondary domain the default kind is **test**; in other domains **feed-through**.
- You can also drag the **Terminal strip (X/1D)** symbol from the library.
- The **Current strip** dropdown lists `XT1 — name (used/total in use)` and switches the panel to that strip.
- **Click a terminal strip on the canvas** to make it the current strip; the panel then shows its parameters, shorting settings and checks. Opening the **Terminal strip** tab alone does not select a strip (a placeholder is shown). Clicking another device or empty canvas clears the panel selection (and switches to that device's tab), but shorting groups already applied stay drawn on the canvas.

### 9.2 Parameter configuration

Set the following in **Terminal strip parameters** and click **Apply parameters**:

| Parameter      | Range                        | Meaning                                                                                                               |
| -------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Units          | 1–128                        | Number of terminal units (`unitCount`)                                                                                |
| Unit pitch     | 20–500                       | Center-to-center pitch between adjacent units; default 70, automatically enlarged when multiple holes need more space |
| Inbound holes  | 1–4                          | Cabinet-side ports per unit                                                                                           |
| Outbound holes | 1–4                          | Field-side ports per unit                                                                                             |
| Orientation    | Vertical / Horizontal        | Canvas and SVG layout                                                                                                 |
| Kind           | Feed-through / Test / Ground | `feed_through` / `test` / `ground`                                                                                    |
| Number prefix  | Text, e.g. `U`               | Terminal number prefix                                                                                                |
| Start number   | ≥ 0                          | First number                                                                                                          |
| Step           | ≥ 1                          | Number increment                                                                                                      |

**Protection rule**: shrinking the strip, changing hole counts or renumbering is **rejected** if it would break an already-wired port. The response lists the blocked ports and their wire numbers (`blockedPorts`) and the document is left unchanged. Disconnect or migrate those wires first.

> `terminal_configure` in `dsh` also accepts a `shorting` array (same shape as `groups` in 9.4). Shorting groups and the configuration are applied **atomically** — if any group is invalid, nothing is written.

Quick buttons:

- **+1 unit**: append one unit at the end (same kind as unit 1).
- **Renumber**: renumber all units according to the current rule and update port references.
- **Reset standard unit pitch (70)**: restore the center-to-center pitch between adjacent terminal units. For vertical strips this is the vertical distance between neighboring rows; for horizontal strips it is the horizontal distance between neighboring columns. It matches the common relay contact 13/14 height while leaving the same unit's left/right `L/R` distance unchanged and preserving port IDs, wires and shorting groups.

New parameterized strips use the standard 70-unit pitch by default. Existing drawings are not silently resized on open; select a strip and click **Reset standard unit pitch (70)** when alignment is needed. Single terminals and diagram interfaces are not affected.

Shorting is configured in the separate **Shorting** section below — see [9.4](#94-shorting-multi-terminal-groups).

### 9.3 Strip view and two-way highlight

- The panel renders the DIN-rail strip as SVG: each unit shows cabinet side (left), terminal number, field side (right), wired conductors and shorting bridges.
- **Black shorting links**: shorted terminals are joined by a thick black line along the middle of the strip that strings their number labels together — `1 2 3` is one bold line from label 1 through 2 to 3 (the line passes behind the labels so the digits stay readable), like a wire linking them. The canvas terminal strip and the right panel render the same way; no links are drawn to the screw holes and nothing appears on the field side.
- **Click a terminal row** in the panel → the strip and its ports are highlighted on the canvas and scrolled into view.
- **Click a port on the canvas strip** → the panel scrolls to and highlights the matching row.
- Click again to clear the highlight.

### 9.4 Shorting (multi-terminal groups)

A "short" on a terminal strip means linking several terminals on their **cabinet (internal) side with a shorting bar** — the same electrical effect as a wire between internal 1 and internal 2. Entering `1 2` makes internal ports `1L` and `2L` one equipotential net; entering `3 4 5` links internal 3, 4 and 5 together.

Use the **Shorting** section of the terminal strip panel to define these groups; several groups can coexist (e.g. 3-4-5 and 20-21-22).

1. Click **+ Add group** to add a row. Each row is one **internal shorting bar**, and you can add as many rows as you like (e.g. row 1 `3 4 5`, row 2 `20 21 22`).
   - Inside a row, separate terminal numbers with spaces, commas, the Chinese enumeration comma `、` or `+`; ranges like `3-5` are supported. One row holds exactly one group (do not separate groups with semicolons inside a row).
   - The side is always cabinet side and the kind is always shorting bar; the panel offers no field-side or jumper choice.
   - Click `×` at the end of a row to drop that draft row (takes effect when you click **Apply shorting**).
2. Click **Apply shorting** (or press Enter) — all rows **replace** the strip's internal shorting groups atomically.
3. **Current shorting groups** lists each applied group: `3-4-5 · Internal shorting bar`. Click `×` on a chip to remove that group immediately (other groups stay).
4. **Clear all shorting** removes every shorting group on the strip.

Rules and validation:

- Each group needs at least 2 **distinct** and **existing** terminal numbers. A terminal can belong to at most one shorting group. Any invalid group makes the whole apply fail atomically and the document is unchanged.
- A group of n terminals creates n−1 adjacent bridges (`1 2` → `1L↔2L`; `3 4 5` → `3L↔4L`, `4L↔5L`) with `kind: "shorting_bar"` sharing one `groupId` (e.g. `sg:internal:3-4-5`). It participates in net merging, ERC and SVG/CSV rendering: internal `1L` and `2L` end up in the same net, while field-side `1R` and `2R` stay separate.
- Both the canvas terminal strip and the panel drawing show a thick black link along the middle of the strip (the number-label column for vertical strips, the label row for horizontal ones), running from the first label centre of the group to the last; labels are re-drawn on top of the line so they remain legible. `1 2 3` → one bold line through labels 1, 2 and 3. Every group is centred on the strip's midline, so independent groups such as 1-2 and 3-4 are each drawn straight down the centre; only groups whose label ranges overlap step into a parallel lane to the right (vertical) or down (horizontal); unshorted terminals are unchanged.
- Shorting bars are drawing data, not a selection highlight: every terminal strip with shorting groups always shows them on the canvas, and clicking another device, clearing the selection or switching to another sheet and back never hides them. A bar disappears only when its shorting group is removed (or the strip is deleted).
- Use the `dsh` tools for labelled groups (`label`). `terminal_shorting` keeps optional `side`/`kind` (`external`/`jumper`) as an advanced option; editing internal shorting bars in the panel preserves such non-internal bridges untouched.

**Configuring via dsh tools** (cross-side, batch):

```jsonc
// One call: set XT1 terminals 3,4,5 and 20,21,22 as cabinet-side shorting groups and write the file
{
  "path": "examples/cabinet-wiring.elecanvs.json",
  "strip": "XT1",
  "action": "set",
  "text": "3 4 5; 20 21 22",
  "write": true,
}
```

- `terminal_shorting` actions: `set` (default, replace all) / `add` (append) / `remove` (by `groupIds`, `units` or `text`) / `clear` (remove all).
- `groups`: structured form, e.g. `[{ "units": ["3","4","5"], "side": "internal", "kind": "shorting_bar", "label": "CT shorting" }]`; mutually exclusive with `text`.
- `side`: `internal` (cabinet side, default) / `external` (field side); `kind`: `shorting_bar` (default) / `jumper`.
- `terminal_inspect` returns `shortingGroups` (`groupId`, `units`, `portIds`, `side`, `kind`, `bridges`) and `shortingGroupCount`.
- `terminal_create` accepts `shorting` (same shape as `groups`) to set shorting groups at creation time; `terminal_configure` also accepts `shorting`, applied atomically with the configuration.
- For single-pair bridges use `terminal_bridge` (add / remove).

### 9.5 Terminal checks

The **Terminal checks** button runs the terminal-specific ERC. Codes:

| Code                    | Meaning                                                             |
| ----------------------- | ------------------------------------------------------------------- |
| `TERM_INVALID_BRIDGE`   | A bridge points at a missing port or a port of another strip        |
| `TERM_SINGLE_SIDED`     | One side of a unit is wired while the other side is not             |
| `TERM_OVER_CRIMPED`     | More than two conductors crimped into one hole                      |
| `TERM_CT_NOT_TEST_TYPE` | Current-transformer circuit on a non-test terminal                  |
| `TERM_MIXED_NETS`       | Both sides of one unit carry different nets (through-feed violated) |

### 9.6 Exporting

- **SVG drawing** – DIN-rail layout with wiring.
- **Print card HTML** – printable terminal card.
- **CSV table** – terminal table.
- Also available from `terminal_export` (`svg` / `html` / `md` / `csv`).

### 9.7 Multi-channel relay banks (`relay_strip`)

Use the **Relay banks** tab on the right to create and configure multi-channel relay banks:

- Click **New relay bank**: creates a default **4-channel horizontal** bank in free canvas space (tag `KA1`, name `多路继电器组`) and scrolls it into view. The spawn point automatically avoids existing devices, groups and reference boxes. The bank can then be moved, rotated, scaled and locked like any device, and its tag/name labels can be dragged independently.
- Each channel is an independent contact unit with a coil box and NO / COM / NC contacts. Port IDs are `U{channel}_NO`, `U{channel}_COM`, `U{channel}_NC` (for example `U1_COM`).
  - **Horizontal**: channels are numbered left to right; ports of each channel are NO / COM / NC from left to right, with COM centred;
  - **Vertical**: channels are stacked top to bottom; ports sit on the right side of each unit, NO / COM / NC from top to bottom.
- **Left control column (one coil drive input per channel + one shared GND)**: the top-left `GND` port (electrical type `ground`) provides the common ground, and below it every channel gets its own coil drive terminal `U{channel}_IN` (label `IN1`, `IN2`, …, pin number `{unit tag}-IN`, electrical type `coil`). A bank with N channels therefore has N drive nodes plus one GND; for example a 4-channel horizontal bank exposes 17 ports (12 contacts + `U1_IN`–`U4_IN` + `GND`). In horizontal orientation the control ports stack down the left edge; with many channels the bank grows taller, its unit cards stretch to the new bottom edge, and `IN` spacing never drops below 18 px. In vertical orientation each `IN` sits at the coil centre of its own unit and a lead connects it straight into the coil. A 14 px left gutter keeps the ground symbol and `IN` labels clear of the first card.
- **Legacy relay banks**: when an older bank only has contact ports, opening/loading it automatically adds the missing `U{channel}_IN` and `GND` ports and adjusts the footprint height, while existing contact port IDs and wires stay intact. `U{channel}_IN` terminals take part in wired-channel protection too (for example, a wired `IN3` blocks reducing the bank from 3 to 2 channels).
- **Parameters** (shown when a bank is selected; click **Apply parameters** to commit):

| Parameter    | Range / default       | Meaning                                                                                                                           |
| ------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Channels     | 1–12, default 4       | Number of contact units                                                                                                           |
| Tag prefix   | text, default `K`     | Tag prefix of each channel unit (the bank tag stays `KA…`)                                                                        |
| Start number | ≥ 0, default 1        | First channel number                                                                                                              |
| Orientation  | horizontal / vertical | Changes the footprint and port positions                                                                                          |
| Pitch (px)   | 60–240, default 72    | Centre-to-centre distance between adjacent relays; smaller is more compact, and the bank footprint and port offsets scale with it |

- **Pitch**: the default pitch is now **72 px** (down from the legacy 96 px), so a 4-channel horizontal bank measures about 302 × 99 px (vertical: 113 × 288 px), both including the 14 px left control-port gutter; the canvas and the panel preview share the same scale. Applying a new pitch recomputes the device width (horizontal) or height (vertical) and all port positions while keeping port IDs, wires and nets unchanged. **Reset to default pitch** fills in 72 px. Non-integer values or values outside 60–240 are rejected with an error message.
- **Legacy compatibility**: relay banks saved without pitch metadata infer it from their actual width/channel count (old default 96 px), so existing wire endpoints do not move.

- **Stable port IDs**: changing channel count, prefix, start number or orientation keeps port IDs of retained channels unchanged (`U1_COM`, …), so existing wires and net tracing stay connected. Tags and the name update automatically (for example `KA5`, `KA6`, …).
- **Wired-channel protection**: if reducing the channel count would remove a channel that has wires, the change is rejected; the panel shows an error mentioning `已接线` and `第 N 路`, and the bank and wires remain untouched. Disconnect or migrate that channel first. Invalid input such as 0 channels is also rejected.
- **Contact form per channel**: each channel can independently be **two-way (SPDT, NO / COM / NC)**, **normally open single contact (SPST-NO, NO / COM only)** or **normally closed single contact (SPST-NC, COM / NC only)**. Terminals no longer used by a single-contact channel are disabled on the canvas and in the panel. On the canvas, an SPST-NO channel draws its moving blade leaning toward NO but with a visible gap before the fixed contact (open at rest), while SPST-NC and SPDT channels rest against NC.
- **Disabled ports**: click a terminal in the panel's terminal list to disable or re-enable it (manual disabling is available for terminals kept by a two-way channel). A disabled terminal is drawn as an **X** instead of a circle on the canvas, cannot be wired and does not act as a wiring snap target.
- **Wired-terminal protection**: a terminal that already has a wire cannot be disabled; switching a wired channel to a contact form without that terminal is rejected as well, with the channel number and terminal named in the panel error while the configuration and wires stay unchanged.
- **Terminal status**: the panel lists NO / COM / NC for every channel; terminals with wires are highlighted in green.
- **Canvas linkage**: clicking a relay bank on the canvas switches the inspector to the **Relay banks** tab and selects that bank; clicking another device switches back to **Properties**. Relay ports accept wires like any other device port.
- **Persistence**: relay banks are stored in the IR document as ordinary devices and ports. Channel count, tag prefix/start number, orientation, pitch, per-channel contact form, disabled ports, per-channel coil drive terminals `U{channel}_IN`, the shared left `GND` port and wires persist through the IndexedDB draft autosave, `.elecanvs` project packages and IR export; after a refresh, restore the draft to continue editing.
- **Scope**: relay banks are created and configured in the editor only. They are not part of the built-in IR symbol table and have no `dsh` tool; they are stored as ordinary devices and ports, so ERC, tracing, BOM and import/export treat them by their actual ports and wires.

---

## 10. Tracing and ERC

### 10.1 Net tracing

The **Trace** tab on the right:

1. Enter or pick a **start** device tag (e.g. `-QF1`);
2. Optionally enter a **target** device;
3. Click trace: with a target, the shortest path is highlighted; without one, the whole connected component is highlighted;
4. Traced wires and devices are highlighted on the canvas and the status bar reports the result. Clear with one click.

Tracing runs on the IR's nets/connectivity and crosses terminal shorting, bus pins and device pins.

### 10.2 ERC rule set

The **ERC** tab shows live counts (red errors, yellow warnings) and a list. Each finding has a code, a message and a suggestion; clicking one locates the entity.

| Code                          | Severity | Rule                                                                                                                        |
| ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ERR_INVALID_ENDPOINT`        | error    | A wire endpoint or cross-sheet reference points to a missing device / pin / sheet, or a reference lacks a signal identifier |
| `ERR_DC_SHORT`                | error    | Risk of a direct positive-to-negative supply short                                                                          |
| `WARN_MISSING_GAUGE`          | warning  | Wire has no gauge / cross-section                                                                                           |
| `INFO_UNASSIGNED_NET`         | info     | Wire is not bound to a logical net (`netId`)                                                                                |
| `WARN_DUPLICATE_WIRE_LABEL`   | warning  | The same wire label appears in more than one distinct net                                                                   |
| `WARN_CT_OPEN_CIRCUIT`        | warning  | Open-circuit risk on a 10 kV CT secondary                                                                                   |
| `WARN_DANGLING_PIN`           | warning  | A pin (including bus pins) is not connected to any wire                                                                     |
| `WARN_CT_UNGROUNDED`          | warning  | No reliable single-point ground path found for the CT secondary                                                             |
| `WARN_CAN_NO_TERMINATION`     | warning  | CAN net has no 120 Ω termination                                                                                            |
| `INFO_CAN_SINGLE_TERMINATION` | info     | CAN net has only one 120 Ω termination; the second is recommended                                                           |
| `WARN_CAN_EXCESS_TERMINATION` | warning  | More than two 120 Ω terminations on a CAN net; equivalent impedance too low                                                 |
| `WARN_REFERENCE_TARGET_SHEET` | warning  | Cross-sheet reference points to a non-existent target sheet                                                                 |

ERC only **reports and locates** — it never edits the drawing. Rules are pluggable and can be enabled/disabled per rule set (`default`, `power-secondary`, `robotics-harness` in `@elecanvs/ir`'s registry).

The full list is defined in `packages/ir/src/erc/`. Run ERC after structural edits and before exporting.

---

## 11. AI with DeepSeek Harness (dsh)

### 11.1 What the AI can do

The `dsh-plugin` registers 12 `elecanvs_*` tools; the `terminal-plugin` registers 10 `terminal_*` tools. The AI works **only** through these tools — it reads and patches the IR, never pixels.

**Drawing (`elecanvs_*`, 12 tools)**

| Tool                       | Purpose                                              |
| -------------------------- | ---------------------------------------------------- |
| `elecanvs_summary`         | Document summary (devices, wires, sheets, ERC stats) |
| `elecanvs_explain_device`  | Explain a device's pin connections and meaning       |
| `elecanvs_trace`           | Trace a net (connected component / shortest path)    |
| `elecanvs_erc`             | Run ERC and return findings                          |
| `elecanvs_apply_patch`     | Atomically patch the IR (diff + validation)          |
| `elecanvs_export_bom`      | Export BOM CSV                                       |
| `elecanvs_export_wirelist` | Export wire-list CSV                                 |
| `elecanvs_export_wireviz`  | Export WireViz YAML                                  |
| `elecanvs_export_dxf`      | Export DXF R12                                       |
| `elecanvs_import_wireviz`  | Import WireViz YAML                                  |
| `elecanvs_import_qet`      | Import QElectroTech `.qet` XML                       |
| `elecanvs_terminal_strip`  | Terminal-strip query / export                        |

**Terminal strips (`terminal_*`, 10 tools)**

| Tool                     | Purpose                                                                     |
| ------------------------ | --------------------------------------------------------------------------- |
| `terminal_list`          | List strips and summaries                                                   |
| `terminal_inspect`       | Inspect a strip's cabinet/field view and shorting groups                    |
| `terminal_check`         | Terminal-specific checks                                                    |
| `terminal_create`        | Create a parameterized strip (optionally with `shorting`)                   |
| `terminal_configure`     | Change unit count / holes / orientation / kind / numbering (and `shorting`) |
| `terminal_append`        | Append units                                                                |
| `terminal_bridge`        | Add / remove a single `jumper` / `shorting_bar` bridge                      |
| `terminal_shorting`      | Multi-terminal shorting groups: set / add / remove / clear                  |
| `terminal_auto_renumber` | Renumber terminals sequentially                                             |
| `terminal_export`        | Export SVG / HTML / CSV / Markdown                                          |

Every tool takes `path` (relative to the current session workspace, or `rootDir` for direct calls; a `.elecanvs.json` file) and optionally `write`, `expectedHash` / `expectedRevision` for optimistic concurrency. **Read-only tools never modify files; write operations should pass `write: true` together with a hash / revision guard.**

> Exact parameter lists live in `packages/dsh-plugin/src/index.ts` and `packages/terminal-plugin/src/dsh.ts`; the assistant's system prompt lists them too.

### 11.2 Typical AI workflow

1. **Inspect**: the AI reads the summary / explains the target device.
2. **Plan and preview**: it calls `elecanvs_apply_patch` (or a tool with `write=false`) and shows you the changes.
3. **Confirm**: you review and confirm.
4. **Write**: a single atomic commit; on failure nothing changes and `issues[]` explains why.
5. **Check**: `elecanvs_erc` (and `terminal_check` for strips).

Example prompt:

> Summarize `examples/cabinet-wiring.elecanvs.json`, add a 2-pole circuit breaker QF9 feeding a 3 kW motor M3 on sheet 2, then run ERC and show me the findings.

### 11.3 The AI patch panel

- The **AI patch** tab tells the assistant to call `elecanvs_apply_patch`. Paste a `PatchOperation[]` JSON (or let the AI produce one) and click **Preview diff**.
- The diff highlights added/removed/changed entities. Click **Apply** to commit or **Discard** to cancel. The document is unchanged until you apply.
- The patch is validated first; an invalid patch is rejected as a whole (`issues[]`).

### 11.4 Client tab bridge

The `dsh-plugin` also exposes `src/client.ts`, which registers the editor as a right-hand tab inside the dsh Web UI. When the plugin is loaded via `cordis.patch.yml`, the **elecanvs** tab appears next to the chat.

---

## 12. Import, export and data safety

### 12.1 Formats

| Format                         | Direction    | Notes                                                       |
| ------------------------------ | ------------ | ----------------------------------------------------------- |
| IR JSON (`*.elecanvs.json`)    | read / write | Canonical format; validated on import                       |
| WireViz YAML                   | read / write | Connector and cable list; import maps to IR                 |
| QElectroTech `.qet` XML        | read         | Best-effort import of elements and wires                    |
| AutoCAD DXF R12                | write        | Wire geometry export                                        |
| BOM CSV                        | write        | Device bill of materials                                    |
| Wire list CSV                  | write        | From / to / signal / gauge                                  |
| Terminal CSV                   | write        | Terminal-strip table                                        |
| Terminal SVG / HTML / Markdown | write        | Terminal-strip rendering                                    |
| PDF                            | write        | Vector canvas export with embedded Simplified Chinese font  |
| XLSX                           | write        | Four sheets: document info, BOM, wire list, terminal strips |

### 12.2 Importing

In **Import / Export**, choose a file with **Import JSON / YAML / QET** (`.kicad_sch` too; select the root and all sub-sheet files together for a hierarchy). The document is validated with `validateDocument` before it replaces the current one. Importing replaces the current document and clears the undo history, so save your work first.

### 12.3 Saving and recovery

- **Local draft auto-save**: the drawing is saved to IndexedDB in this browser and can be restored after a reload. UI language, favourites and custom symbols are kept in `localStorage`; version history keeps up to 30 snapshots.
- Press `Ctrl/⌘+S` to download the IR JSON.
- Press `Ctrl/⌘+Shift+S` to save an `.elecanvs` project package with custom symbols.
- **Local folder staging**: use **Import / Export → Local folder staging → Open local folder** to select a project directory. Later clicks on **Save to local folder** or the top-bar **Save** button overwrite `project.elecanvs` / `document.json` in that directory in place (no new timestamped copies). Reopening the folder loads the newest version. This uses the browser File System Access API (Chrome / Edge recommended, served from `localhost` or HTTPS); unsupported browsers can still use `.elecanvs` package import/export.
- **Desktop Documents drawing library**: the desktop app (standalone server) keeps one folder per drawing under `~/Documents/Elecanvs/<name>/` (macOS) or `%USERPROFILE%\Documents\Elecanvs\<name>\` (Windows), overridable with `ELECANVS_PROJECTS_DIR`. Open **Import / Export → Documents drawing library**, pick a drawing and press **Save** — it writes back into the same folder. The first save of a new drawing creates its folder.
- **Undo / redo**: `Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z` (history is in memory only and is cleared by import / new document).
- **New** opens a template dialog (blank, control cabinet, PLC IO or device block); choose **Create drawing** to replace the document. Switching samples replaces it immediately — export important work first.

### 12.4 Data safety

- Every `dsh` file path is confined to the session workspace (or the `rootDir` fallback for direct calls); path traversal is rejected.
- AI patches are atomic; a failed patch leaves the file unchanged.
- Import validates the whole document first.
- To keep versions, commit the IR JSON to git or copy it before large AI edits.

---

## 13. Keyboard shortcuts

| Shortcut                  | Action                                             |
| ------------------------- | -------------------------------------------------- |
| `Ctrl/⌘+Z`                | Undo                                               |
| `Ctrl/⌘+Shift+Z`          | Redo                                               |
| `Delete` / `Backspace`    | Delete selection                                   |
| `Ctrl/⌘+S`                | Download IR JSON                                   |
| `Ctrl/⌘+Shift+S`          | Save an `.elecanvs` project package                |
| `Ctrl/⌘+K`                | Open / close the command palette                   |
| `Ctrl/⌘+\`                | Toggle focus mode                                  |
| `Esc`                     | Cancel selection / close dialogs                   |
| Arrow keys                | Move selection 10 px (hold `Shift` to keep moving) |
| `Ctrl/⌘+` `+` / `-` / `0` | Zoom in / out / reset                              |
| `Ctrl/⌘+F`                | Focus the symbol search                            |
| `G`                       | Toggle grid snap                                   |
| `?`                       | Open the shortcuts panel                           |
| `Space` + drag            | Pan the canvas                                     |
| Middle button + drag      | Pan the canvas from anywhere (CAD style)           |
| `Shift` / `⌘` + click     | Add to selection                                   |
| Drag on empty canvas      | Rubber-band select                                 |
| `Alt+A`                   | Align left                                         |
| Mouse wheel + `Ctrl/⌘`    | Zoom (0.35–2.5)                                    |

---

## 14. FAQ and known limitations

**Q: Where is my drawing saved?**
A: The editor auto-saves a local draft to IndexedDB and offers **Restore draft** after a reload. This is browser-local, not cloud sync; clear site data and the draft is gone. Use `Ctrl/⌘+S` for IR JSON or save an `.elecanvs` project package for durable storage.

**Q: I deleted a device — what happens to its wires?**
A: Deleting a device, bus, group box or reference also deletes the wires attached to it. `Ctrl/⌘+Z` restores the device and its wires together.

**Q: Why is a port always reported unconnected?**
A: If a pin is allowed to be unconnected, set **optional** to `true` in the port configuration. Fixed two-terminal components such as lamps, buzzers and relay contacts do not show this editor. Bus pins also take part in the check.

**Q: ERC says duplicate wire label but I see only one.**
A: The check is per label across distinct nets: the same wire label used in two different nets (for example on two sheets) triggers `WARN_DUPLICATE_WIRE_LABEL`. Rename one wire.

**Q: How do I short terminals 1 and 2, or terminals 3, 4, 5?**
A: In the terminal strip panel's **Shorting** section, click **+ Add group**, type `1 2` or `3 4 5` (or `3-5`) and click **Apply shorting** — this links internal 1 to internal 2 (or internal 3, 4, 5) with a shorting bar on the cabinet side, exactly like a wire. Repeat **+ Add group** for more groups (e.g. 3-4-5 and 20-21-22). Use the `dsh` `terminal_shorting` tool for labelled groups.

**Q: Applying shorting reports "terminal already in another group on the same side".**
A: A terminal can be in only one internal shorting group. Remove the old group (click `×` or change the input) and apply again.

**Q: The tag/name label overlaps the body after rotating.**
A: Labels do not rotate with the device; they keep `Device.meta.*LabelDx/Dy` relative to the center. Drag the label to a better spot, or clear the meta offset to return to the default position.

**Q: I clicked a new sample and lost my edits.**
A: **New** asks you to choose a template and confirm **Create drawing**. Switching samples replaces the document immediately. Export important work first; undo history is cleared after replacement.

**Q: The editor UI language is English but the AI answers in Chinese.**
A: The UI language only affects the editor chrome. The AI answers in the conversation's language.

### Known limitations

- The built-in router is a lightweight orthogonal router; no full auto-routing.
- The panel's shorting input edits **internal shorting bars (cabinet side)** only; field-side shorting, `jumper` kind and labels are advanced `terminal_shorting` features and are not offered in the panel (existing bridges of those kinds are preserved when editing).
- No KiCad import/export yet.
- No document auto-save.
- AI features need a DSH profile configured with the plugin and a model endpoint.

---

_Last updated: 2026-12. See [README](../README.md) for the project overview and quick start._

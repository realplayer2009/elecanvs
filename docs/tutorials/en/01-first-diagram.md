# 01 · Draw your first wiring diagram

## Goal

Create a small DC24V indicator circuit in elecanvs: start the editor, create a sheet, place symbols, edit properties, connect ports, route wires, run ERC, and save/export the result.

## Prerequisites

- Node.js ≥ 22.13 and pnpm.
- `pnpm install` has been run at the repository root.
- This tutorial starts from a blank drawing. For a quick look at a finished example, choose the **Control panel loop** template in the new-drawing dialog.

## Numbered steps

### 1. Start the editor

Run at the repository root:

```bash
pnpm run dev
```

Open `http://127.0.0.1:5178`. Use `EN/中文` in the top-right corner to change the interface language; your choice persists.

### 2. Create and name a sheet

1. Click **New** in the top bar.
2. Choose **Blank drawing** in the new-sheet dialog.
3. Enter a title such as “My first DC24V wiring diagram.”
4. Click **Create sheet**.

### 3. Place symbols

Search or filter the left symbol library by category, standard, and domain. Place:

| Tag | Search term    | Purpose          |
| --- | -------------- | ---------------- |
| PS1 | power supply   | DC24V source     |
| H1  | indicator lamp | Load indication  |
| X1  | terminal strip | Supply terminals |

Click a symbol card to add it to the current sheet, or drag it to a target position. Hover over a card and click its info button to read bilingual descriptions and port information.

### 4. Edit device properties

1. Select PS1 and open the **Properties** panel on the right.
2. Set the tag to `PS1` and the name to “24V switching power supply.”
3. Enter the real model in **Model / specification**; the value feeds the BOM. For H1, use `LED DC24V` rather than the default DC220V specification.
4. Use the rotation handle or the **Rotation** field to orient the device.
5. Repeat for H1 and X1 so every tag is unique and meaningful.

This exercise models only the DC24V load side. To avoid irrelevant dangling-port warnings, you may remove the unused `L`, `N`, and `PE` ports from PS1 in **Pin / port configuration**. A real project should retain and connect its external supply and protective earth.

**Pin / port configuration** shows each port's ID, label, side, electrical type, and voltage. Removing an in-use port displays a cascade warning; do not delete a pin that is still wired.

### 5. Connect ports

1. Drag from PS1's `V+` port to X1's `1L` port.
2. Connect X1's `1R` to H1's `X1`.
3. Connect H1's `X2` back to PS1's `V-`.
4. Select each wire and enter its label, color, gauge, and voltage.

Connections must land on real ports. If dragging does not connect, zoom in and check that you grabbed the port circle rather than the device body.

### 6. Route wires and arrange the layout

- Drag a wire to move a segment in parallel; double-click to add a bend, drag a bend to reroute, and double-click a bend to remove it.
- Drag wire labels independently. Device tag and name labels can also be moved separately.
- Wire labels are hidden by default. Select a wire and enable **Show wire number / circuit label** in the properties panel to show them; disabling it hides them again without losing the label data.
- Select two or more devices to use alignment; distribution requires three or more.
- **Auto layout** runs ELK on the current sheet. Undo it if you need to preserve manual routing.
- The top-bar grid button toggles 10px snapping; **Fit canvas** or `Ctrl+0` restores the overview.

### 7. Run ERC

1. Open **ERC** on the right.
2. Review error, warning, and info counts.
3. Click an issue to locate the affected device or wire.
4. Fix dangling ports, duplicate labels, or electrical-type mismatches and run the check again.

ERC is heuristic. It does not replace design review, simulation, or manufacturing checks.

### 8. Save and export

1. Press `Ctrl+S` (“Save current sheet” in shortcut help) to download an IR JSON file. Reopen it through **Import & Export**.
2. Click `SVG`, `PNG`, or `PDF` in the top bar to export the current sheet. Empty canvases cannot be exported as images.
3. For BOM, connection, or terminal-strip CSV data, open **Import & Export**, choose a format, and click **Download current file**.

## Expected result

You have a re-importable IR JSON sheet with three devices and three wires, clear tags/labels, no unresolved ERC errors, and at least one SVG or PNG export.

## Troubleshooting

- **Wrong symbol position:** drag the selection, or undo and place it again. Devices support 25%–400% uniform scaling.
- **Cannot connect:** verify that both endpoints are valid, distinct ports.
- **A label is hidden by a wire:** drag the label independently; its position is persisted in IR.
- **Where is my project file?** The stable save action downloads IR JSON. The `.elecanvs` package and autosave are planned Sprint 7 work.
- **Mixed interface language:** use the top-right language switch; some technical labels may still retain their source language.

## Related documentation

- [English User Guide](../../USER_GUIDE.en.md) · [中文使用说明书](../../USER_GUIDE.md)
- [02 Multi-sheet drawings and nested hierarchies](02-multi-sheet.md)
- [05 Import, export, and fidelity](05-import-export.md)
- [Symbol catalog](../../symbol-catalog.md)

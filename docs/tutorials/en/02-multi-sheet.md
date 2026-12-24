# 02 · Multi-sheet drawings and nested hierarchies

## Goal

Organize an overview into a multi-level sheet hierarchy. Learn tabs, the sheet tree, copy/order, cascade deletion, cross-sheet references, drill-down, and booklet PDF export.

## Prerequisites

- Complete Tutorial 01 or know how to create and save a sheet.
- Back up your work first. Editor undo can restore hierarchy edits and deletions, but it cannot roll back exported files.

## Numbered steps

### 1. Open the multi-sheet example

Choose “3 层嵌套控制柜” from the top-bar example menu, or import `examples/nested-control-cabinet.elecanvs.json` through **Import & Export**.

The example shows an overview → child sheet → detail hierarchy. Do not overwrite the original file; save your work as a new IR JSON.

### 2. Switch and create sheets

1. Click a tab above the canvas to switch sheets.
2. Click **New sheet** in the tab strip to add a top-level sheet.
3. Double-click a tab to rename it.
4. Drag tabs to reorder them, or use their left/right move buttons.

### 3. Open the sheet tree

1. Click the sheet-tree button to the left of the hierarchy breadcrumb (**Expand sheet tree**).
2. Browse sheet type, element counts, and ERC counts in the **Sheet tree**.
3. Click a node to switch sheets; double-click to rename.

### 4. Build a three-level hierarchy

1. Hover over the overview in the tree and click **New child sheet**.
2. Add another child sheet below the first to create a third level.
3. Use **Change parent / Move to top level** on each node to correct its parent or move it to the root.

A parent cannot be the current sheet or one of its descendants, which prevents cycles. Set sheet type in the page properties panel.

### 5. Copy a sheet

1. Click the tab's **Duplicate sheet** action.
2. The copy contains elements and wires; inspect cross-sheet references because their targets may still point to the original.
3. Rename the duplicate, for example “Control circuit - option B.”

Copying is a fast start, not a semantic clone. Review duplicate tags, reference targets, and connections.

### 6. Drill down through the hierarchy

On a parent sheet, select a device frame associated with a child sheet. In **Nested subdiagram**, choose **Open subdiagram**. Return through the breadcrumb or its parent-device menu.

If a device has no child sheet, create an internal child from its property panel, then adjust the hierarchy in the sheet tree.

### 7. Inspect cross-sheet references

1. Open `examples/cabinet-wiring.elecanvs.json` to see `ref1` from `S1` to `S2`, with signal `X1:5`.
2. Select the reference block and inspect **Signal / label** and **Target sheet** in properties.
3. Click **Go to target sheet**, verify the target, then return.

If the target is missing, select a real sheet ID. Before deleting a target sheet, the confirmation reports how many sheets reference it.

### 8. Delete a subtree or promote children

1. Click a parent node's delete button in the sheet tree.
2. If it has children, choose **Delete entire subtree** or **Delete this sheet and promote children**.
3. Tab deletion reports element and incoming-reference counts; review them before confirming.
4. Undo immediately if you delete the wrong sheet.

The document must retain at least one sheet. Deletion does not remove backups you have already downloaded.

### 9. Export a booklet PDF

Open **Import & Export** on the right and click **Booklet PDF**. The hierarchy produces a vector PDF with a contents page. The top-bar `PDF` action exports only the current canvas.

## Expected result

You have a sheet hierarchy with at least three levels, sensible tab order, working cross-sheet jumps, and a booklet PDF with a contents page.

## Troubleshooting

- **Cannot find the tree button:** it is left of the hierarchy breadcrumb above the sheet tabs.
- **A child appears at the wrong level:** use **Change parent / Move to top level** instead of creating another duplicate.
- **Copied references still target the old sheet:** this is expected copy behavior; edit the reference target.
- **Delete is unavailable:** the last remaining sheet cannot be deleted; parents with children require an explicit subtree/promote choice.
- **Booklet and single-sheet PDF differ:** booklet PDF includes hierarchy order and contents; top-bar PDF targets the current canvas.

## Related documentation

- [English User Guide](../../USER_GUIDE.en.md) · [中文使用说明书](../../USER_GUIDE.md)
- [01 First wiring diagram](01-first-diagram.md)
- [05 Import, export, and fidelity](05-import-export.md)
- [Nested example](../../../examples/nested-control-cabinet.elecanvs.json) · [Terminal wiring example](../../../examples/cabinet-wiring.elecanvs.json)

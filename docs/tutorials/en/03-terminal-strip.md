# 03 · Terminal strips, holes, and shorting groups

## Goal

Create a parametric DIN-rail terminal strip, configure cabinet/field holes, use bidirectional highlighting, set internal comb shorting groups such as `1-2` and `3-4-5`, run dedicated checks, and export SVG, HTML, and CSV.

## Prerequisites

- Complete Tutorial 01, including device placement and right-panel navigation.
- Know the difference between cabinet-side and field-side terminals. The shorting in this tutorial is cabinet-side `shorting_bar`.

## Numbered steps

### 1. Create a terminal strip

1. Search for “terminal strip” in the symbol library and place it.
2. Select it and open **Terminal strip** on the right.
3. If the current sheet has no strip, click **New terminal strip** to create a four-position DIN strip.
4. Select the strip to edit, for example `X1`, in **Current strip**.

### 2. Configure parameters and holes

Expand **Terminal strip parameters**:

| Parameter    | Suggested value | Meaning                                                            |
| ------------ | --------------- | ------------------------------------------------------------------ |
| Count        | 6               | Number of positions                                                |
| Unit pitch   | 70              | Center-to-center distance between adjacent positions; enter 20–500 |
| Inputs       | 1               | Cabinet-side holes per position                                    |
| Outputs      | 1               | Field-side holes per position                                      |
| Orientation  | Vertical        | Horizontal is also available                                       |
| Type         | Feed-through    | Test and ground are alternatives                                   |
| Prefix       | Empty           | Use `U` or another prefix if required                              |
| Start number | 1               | First position number                                              |
| Step         | 1               | Number increment                                                   |

Click **Apply parameters**. If reducing positions or holes would affect wired ports, the panel reports blocking details such as `blockedPorts`; resolve those connections before applying.

### 3. Connect cabinet and field wiring

Connect cabinet devices to internal left-side holes, then field devices to external right-side holes. Select each wire and enter label, gauge, and color. Save and reopen the IR JSON to verify that holes and wires persist.

### 4. Try bidirectional highlighting

1. Hover over a canvas hole or an SVG hole/tag in the terminal-strip panel.
2. Watch both views highlight the same position.
3. Click to keep the selection highlighted and inspect related wiring.

Highlighting helps correlate panel position N with the corresponding canvas hole; it does not change electrical connectivity.

### 5. Set `1-2` and `3-4-5` shorting groups

1. Expand **Shorting groups**, set the type to **Internal shorting bar**, and keep the side **Internal side**.
2. Click **+ Add group** and enter `1 2` or `1-2` on the first row.
3. Add another row and enter `3 4 5` or `3-5`.
4. Keep one group per row.
5. Click **Apply shorting groups**.

**Current shorting groups** should show two internal comb groups. `3-5` means consecutive positions 3, 4, and 5—not only positions 3 and 5.

Each group needs at least two existing positions. A position cannot appear twice in groups on the same side. Cancel one group from its current-group action, or use **Cancel all shorting** to clear them.

### 6. Observe the bold centerline on the canvas

After applying shorting, bold black lines run along the strip center through the number plates of each group, such as `1 2` or `3 4 5`. The line stays below the numbers. Non-overlapping groups stay centered; only groups whose plate ranges overlap use separate lanes.

This overlay is not a new wire object and does not represent a field jumper. Cabinet-external/jumper bridges written by dsh tools are preserved, but are not edited as internal comb groups.

### 7. Run dedicated checks and ERC

1. Review issue counts and suggestions in **Terminal-strip checks**.
2. Check one-sided dangling wires, overfilled holes, test terminals, mixed networks, and invalid bridges.
3. Switch to **ERC** for whole-document checks.
4. Shorting participates in network merging and ERC. If an equipotential connection is unexpected, check group numbers and side first.

### 8. Export manufacturing information

In the terminal-strip panel, use:

- **SVG diagram** for parametric holes and shorting.
- **Print card HTML** for a printable strip card.
- **CSV table** for strip connection data.

BOM, connection, and strip CSVs for the whole document are also available in **Import & Export**. For AI-driven work, use tools such as `terminal_inspect`, `terminal_configure`, and `terminal_shorting`, always previewing before writing.

## Expected result

You have a strip with at least six positions, matched internal/external holes and wires, two cabinet-side shorting groups (`1-2` and `3-4-5`), bold centerlines over their number plates, resolved dedicated issues, and an SVG or CSV export.

## Troubleshooting

- **Shorting rejected:** check one group per row, at least two positions, valid numbers, and no same-side duplicates.
- **Reducing positions failed:** existing wires occupy holes that would be removed. Move or remove them first.
- **No bold line:** confirm you applied internal comb shorting; cabinet-external jumpers use different semantics.
- **Dedicated checks and ERC differ:** their scopes differ; the strip panel covers one strip, ERC covers the document.
- **CSV has no drawing:** CSV is tabular data. Choose SVG or HTML for graphics.

## Related documentation

- [English User Guide](../../USER_GUIDE.en.md) · [中文使用说明书](../../USER_GUIDE.md)
- [04 AI workflow](04-ai-workflow.md)
- [05 Import, export, and fidelity](05-import-export.md)
- [Terminal wiring example](../../../examples/cabinet-wiring.elecanvs.json) · [10kV strip CSV](../../../examples/10kv-terminal-strip.csv)

# 04 · Collaborate with dsh through 22 tools

## Goal

Mount the elecanvs plugin in dsh, verify real-model tool use, practice read → preview patch → user confirmation → atomic apply → ERC review → undo, and troubleshoot terminal-strip write tools and error codes.

## Prerequisites

- Node.js ≥ 22.13, pnpm, and a buildable elecanvs checkout.
- `deepseek-harness` (dsh) installed with working model-provider credentials.
- Understand IR JSON and the difference between device IDs, port IDs, and wire labels.

## Numbered steps

### 1. Build and inspect the mount configuration

At the elecanvs repository root:

```bash
pnpm run build
```

Plugin entries in `cordis.patch.yml` are relative to that file (`./packages/dsh-plugin/dist/index.js`, `./packages/terminal-plugin/dist/dsh.js`); DSH anchors them beside the patch, so moving the repository needs no edits. `rootDir` is only the fallback for calls without a DSH session (defaults to the dsh launch directory; set `ELECANVS_ROOT=/abs/path`, e.g. the `examples` folder). Inside a DSH session the workspace always comes from the session. If your DSH version does not support relative entries, run `pnpm run dsh:patch` to generate `cordis.patch.generated.yml` with absolute paths.

From the dsh source repository, validate the composition, replacing the path with your checkout:

```bash
pnpm dsh --profile headless --patch /path/to/elecanvs/cordis.patch.yml --dump-config
```

### 2. Mount all 22 tools

```bash
pnpm dsh --profile web --patch /path/to/elecanvs/cordis.patch.yml
```

The tools form two groups:

- 12 `elecanvs_*` tools: summary, device explanation, tracing, ERC, patches, BOM/connection/WireViz/DXF export, strip views, and WireViz/QET import.
- 10 `terminal_*` tools: list, inspect, dedicated checks, create, configure, append, bridge, shorting groups, renumber, and export.

The file is a Cordis overlay patch; it does not rewrite the default `~/.dsh` configuration. If the tab or tools do not appear, inspect load failures with `--dump-config`.

### 3. Verify real-model E2E

Preview the read-only run without invoking a model:

```bash
node scripts/verify-model-e2e.mjs --dry-run
```

Then run the real-model check:

```bash
node scripts/verify-model-e2e.mjs
```

The script creates a disposable valid drawing under `rootDir`, requires the model to call `elecanvs_summary`, and expects three devices, two wires, and one net. It cleans up the temporary directory. The recorded read-only E2E in this repository is PASS; see `docs/MODEL_E2E.md`.

This is not a write-path acceptance test. Validate model-driven `elecanvs_apply_patch` and `terminal_*` writes separately after reviewing previews; successful summarization does not prove safe editing.

### 4. Give the model a controlled task

Suggested prompt:

> Call elecanvs_summary to read examples/cabinet-wiring.elecanvs.json and confirm device, wire, and sheet IDs. Change the title to “风机控制柜 - AI 复核”, change wire w1's label to L101-AI, and add a ground device. Produce a patch only; do not write files. Show affected IDs and ERC results, then wait for my confirmation.

For a terminal-strip task, add:

> Use terminal_inspect to review X1's holes and shorting groups. Plan internal comb groups for positions 1–2 and 3–5. Preview with terminal_shorting write=false and do not write until I confirm.

Prompts and few-shots are exported as `ELECANVS_SYSTEM_PROMPT`, `ELECANVS_SYSTEM_PROMPT_EN`, and `ELECANVS_FEW_SHOTS`; `planWorkflow` and `listToolNames` support orchestration.

### 5. Preview an executable patch

This patch targets the built-in `SAMPLE_CABINET_WIRING`. In a live tool call, point at the same example through `examples/cabinet-wiring.elecanvs.json`.

```json elecanvs-patch
[
  {
    "op": "update_document",
    "changes": {
      "title": "风机控制柜 - AI 复核",
      "metadata": { "changeSummary": "Tutorial patch: update title, wire label, and device specification; add ground" }
    }
  },
  {
    "op": "rename_wire_label",
    "id": "w1",
    "label": "L101-AI"
  },
  {
    "op": "update_device",
    "id": "km1",
    "changes": { "spec": "AC220V (tutorial example)" }
  },
  {
    "op": "add_device",
    "device": {
      "id": "tutorial_pe1",
      "tag": "PE1",
      "symbolId": "ground_symbol",
      "name": "Cabinet protective earth",
      "category": "端子与接地",
      "width": 64,
      "height": 54,
      "x": 160,
      "y": 360,
      "sheetId": "S1",
      "ports": [
        {
          "id": "PE",
          "label": "PE",
          "side": "top",
          "offset": 0.5,
          "electricalType": "ground"
        }
      ]
    }
  }
]
```

Call `elecanvs_apply_patch` with `write=false`. Expect `written:false`, `errors`, `issues`, `diff`, and `ercCount`. Green represents additions and amber modifications. Any error prevents writing.

### 6. Apply atomically after confirmation

Review the title, `w1`, `km1`, and new `tutorial_pe1`, then call the tool with the **identical patch** and `write=true`. Pass the previously read `expectedHash` or `expectedRevision` to avoid overwriting concurrent edits.

Success returns `written:true`, a new `hash` and `revision`, the diff, and `ercCount`. If any operation fails, the entire patch rolls back; no partial edit remains.

### 7. Review and undo

1. Call `elecanvs_summary` again and compare counts.
2. Call `elecanvs_erc` and resolve errors or warnings.
3. To undo this tutorial change, prepare the reverse patch: remove `tutorial_pe1`, restore `km1`'s specification, change `w1` back to `L101`, and restore the original title and `changeSummary`.
4. Preview the reversal before confirming it; do not hand-edit JSON.

The editor also has an **AI patch** panel. Click a preset or paste a `PatchOperation[]` JSON array, then choose **Preview diff**, **Apply**, or **Discard**. This is not a version-history system; snapshots and rollback UI are planned Sprint 7 work.

### 8. Use terminal-strip write tools

- `terminal_create`, `terminal_configure`, `terminal_append`: create, configure, and append positions.
- `terminal_shorting`: `set` / `add` / `remove` / `clear`, with `groups` or `text`, such as `3 4 5; 20 21 22`.
- `terminal_configure` can apply parameters and shorting groups atomically.
- `terminal_bridge` handles a single pair; prefer `terminal_shorting` for multi-position groups.
- Preview every write with `write=false`; use `write=true` only after explicit confirmation.

## Expected result

dsh loads 22 tools and the real model completes the read-only E2E. You have reviewed title, wire-label, specification, and new-device changes in a diff, applied them atomically after confirmation, checked ERC, and learned how to undo with a reverse patch.

## Troubleshooting and error codes

| Symptom / code | Meaning | Action |
| --- | --- | --- |
| `PATCH_FAILED` | Atomic patch failure | Read `issues[]` for opIndex, path, and suggestion; fix and preview again |
| `NOT_FOUND` | Device, wire, or sheet ID is absent | Read summary first; never guess a device ID from its tag |
| `ID_CONFLICT` | A new object ID already exists | Choose a globally unique ID or use update |
| `MISSING_FIELD` | Required field absent or wrong type | Check `op`, device fields, and endpoint format |
| `HASH_CONFLICT` | The file changed concurrently | Read the current document and rebuild the patch |
| `REVISION_CONFLICT` | Revision differs from the expected value | Re-read the revision and check for another writer |
| `blockedPorts` | Strip configuration would break wiring | Remove or migrate wires from affected ports |
| Model claims success but `written:false` | The tool returned failure | Trust the tool result, not the model's narrative |

Errors use `[CODE] message | path | expected | actual | suggestion`. Import with `outPath` and file export also write files and require prior confirmation of source and destination.

## Related documentation

- [English User Guide](../../USER_GUIDE.en.md) · [中文使用说明书](../../USER_GUIDE.md)
- [Real-model E2E record](../../MODEL_E2E.md)
- [Assistant prompt](../../../packages/dsh-plugin/prompts/elecanvs-assistant.md)
- [Mount configuration](../../../cordis.patch.yml)
- [03 Terminal strips and shorting groups](03-terminal-strip.md)

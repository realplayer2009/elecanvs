# MCP Threat Model

This document describes the security boundaries and residual risks of the local MCP server in `packages/mcp-server` as of Elecanvs `0.8.0`. It is a point-in-time engineering review, not a certification. The server is designed for a trusted local user and one configured workspace; it is not a multi-tenant service or an operating-system sandbox.

Related documents: [MCP usage and transport](MCP.md), [security policy](../SECURITY.md), [dependency policy](DEPENDENCIES.md), and [release process](RELEASE.md).

## Assets and security goals

| Asset                                              | Security goal                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Files under the configured MCP `root`              | Prevent reads or writes outside the intended workspace; prevent unauthorized modification or deletion  |
| Electrical diagrams, labels, metadata, and exports | Preserve confidentiality and integrity, including customer/project data                                |
| MCP Bearer token and process environment           | Do not disclose credentials or allow another local/network client to impersonate the user              |
| Host process and user privileges                   | Contain malformed requests and untrusted input; avoid arbitrary code execution and resource exhaustion |
| Change history and accountability                  | Be able to determine which tool changed which file and whether the operation succeeded                 |

The intended guarantees are best-effort path containment, explicit write opt-in, validation before persistence, and atomic replacement. Confidentiality against a compromised host, malicious model provider, or process already running as the same user is **not** provided.

## Actors and entry points

- **Malicious or accidental model caller**: supplies tool arguments, may misunderstand a diagram, and may be influenced by prompt injection in tool results.
- **Untrusted project author**: supplies IR JSON, WireViz YAML, QET XML, KiCad schematics, symbol packs, labels, and metadata.
- **Malicious website or local process**: can reach `127.0.0.1` services and, when applicable, attempt browser-origin or DNS-rebinding attacks.
- **Network attacker**: relevant if an operator overrides the default loopback host or exposes the port through a proxy/tunnel.
- **Compromised dependency or build pipeline**: can execute during install/build or alter runtime behavior.

Entry points are model-facing MCP tools over `stdio` or Streamable HTTP, the JSON CLI, imported files, and generated HTML/SVG/CSV/PDF/Excel output. The CLI is an operator interface, not a model tool interface.

## Trust boundaries and data flow

```text
model / MCP client
    │  tool arguments + tool results (untrusted content)
    ▼
MCP server ── stdio ─── trusted local parent process
    │
    └── HTTP POST /mcp ── optional Bearer token ── localhost/network client
    │
    ▼
tool validation + operation logic
    │
    ▼
Workspace(root, readOnly) ── lexical check + realpath check ── filesystem
    ▲
    └── imported files / generated exports / tool results returned to model
```

1. **Model-to-tool boundary**: tool arguments are validated, but tool results can contain attacker-controlled labels and descriptions. Those results must be treated as data, not instructions.
2. **Transport boundary**: `stdio` inherits the parent's user privileges. HTTP adds a network/browser boundary and an optional Bearer-token check.
3. **Filesystem boundary**: `Workspace` resolves paths against a real `root` and rejects traversal and symlink escapes. It is a userspace check, not an OS-enforced capability.
4. **Parser/output boundary**: external formats are parsed and converted to IR; generated documents may later be opened in a browser or office application.

## Existing controls (verified in source)

| Control                       | Implementation and limitation                                                                                                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root sandbox                  | `Workspace` stores `realpathSync(root)` and rejects lexical `..` escapes; it resolves the nearest existing ancestor with `realpath` and checks the reconstructed path again. See `packages/mcp-server/src/workspace.ts`.                            |
| Read-only mode                | `Workspace.assertWritable()` throws `READ_ONLY`; write paths call it before persistence. Read-only mode does not prevent reads or resource consumption.                                                                                             |
| Schema validation             | MCP tool inputs use Zod schemas in `packages/mcp-server/src/server.ts`; generated documents are checked with the IR validator before supported write paths.                                                                                         |
| Preview and write opt-in      | Patch and terminal mutation tools return a preview unless `write: true` is supplied. Exports write only when an output path is supplied and the relevant write flag is enabled. Preview is not human approval.                                      |
| ERC gate                      | Supported write paths run ERC and reject error-level findings by default. ERC checks electrical consistency, not authorization or prompt-injection safety.                                                                                          |
| Optimistic concurrency        | `expectedHash` / `expectedRevision` are supported by patch and selected terminal writes. They are optional; text/export writes and some mutation paths do not provide equivalent CAS protection.                                                    |
| Atomic, non-clobbering writes | Workspace writes use a same-directory temporary file, `fsync`, and `rename`; default writes refuse to overwrite an existing target. A same-user racing process can still change files between checks and rename.                                    |
| HTTP body limit               | HTTP request bodies are limited to **5 MiB** (`MAX_BODY_BYTES`) and malformed/oversized JSON receives a 4xx response. This does not limit `stdio`, CLI input, imported file size, or tool-result size.                                              |
| Optional HTTP authentication  | If `ELECANVS_MCP_TOKEN` or `--token` is set, `/mcp` requires an exact `Authorization: Bearer …` match. Authentication is disabled when no token is configured. `/healthz` is intentionally unauthenticated and reveals version and read-only state. |
| Default loopback listener     | HTTP defaults to `127.0.0.1:7331`. `--host` / `ELECANVS_MCP_HOST` can override this; no firewall or bind-address restriction is enforced by the application.                                                                                        |
| Output escaping               | Terminal HTML/SVG rendering escapes `&`, `<`, `>`, and `"` in labels through `esc()` in `packages/terminal-plugin/src/render.ts`. This review does not establish equivalent protection for every exporter or downstream viewer.                     |

## Threats, mitigations, and residual risk

### T1 · Path traversal and symlink escape — High

**Scenario:** A caller uses `../`, an absolute path, or a symlink inside `root` to read or overwrite a file outside the workspace.

**Existing mitigation:** `Workspace.resolvePath()` rejects lexical escapes and verifies the real path of the nearest existing ancestor. Writes also call `assertWritable()` and use same-directory temporary files.

**Residual risk:** There is a check-to-use race between `realpath`/existence checks and `readFile`/`rename`. A same-user process can swap a checked directory or symlink. Import reads may intentionally use a source outside `root`, and the CLI's `--ops` file is resolved relative to the process working directory rather than the MCP root sandbox.

**Recommendation:** For hostile multi-user deployments, move writes into an OS sandbox or use descriptor-relative/no-symlink file operations. Keep imported sources and output roots separate, document that CLI operation files are trusted local input, and add regression tests for symlinked parent directories and concurrent replacement.

### T2 · Token disclosure or missing authentication — High

**Scenario:** A token is exposed through shell history, process arguments, logs, environment dumps, or a client configuration; alternatively, HTTP is started without a token.

**Existing mitigation:** Token configuration supports an environment variable and Bearer-header comparison. The token is not included in generated URLs.

**Residual risk:** A token passed with `--token` may be visible in process listings. Header comparison is not constant-time. No token means no HTTP authentication. `/healthz` reveals service metadata, and detailed HTTP errors may expose filesystem paths or internal messages.

**Recommendation:** Prefer `ELECANVS_MCP_TOKEN` or a secret manager over command-line arguments; never log authorization headers. Require a token for non-loopback bindings, use constant-time comparison where practical, and return redacted errors to remote clients.

### T3 · DNS rebinding, hostile browser origins, and localhost exposure — High

**Scenario:** A malicious web page calls the local MCP endpoint directly or rebinds a hostname to `127.0.0.1`, causing tool calls to reach the local server.

**Existing mitigation:** The listener defaults to loopback and an optional Bearer token protects `/mcp`.

**Residual risk:** When no token is configured, any process that can reach the port can invoke tools. The HTTP layer sends `Access-Control-Allow-Origin: *` and answers unauthenticated OPTIONS preflight requests. The MCP SDK transport is constructed without `allowedHosts`, `allowedOrigins`, or `enableDnsRebindingProtection`; SDK 1.32.3 defaults DNS-rebinding protection to `false`. CORS is not authentication. Overriding the host or forwarding the port expands exposure.

**Recommendation:** Enable SDK Host/Origin allow-lists and DNS-rebinding protection, reject unexpected browser origins, require Bearer authentication even on loopback, and avoid tunnels/proxies unless they provide equivalent access control.

### T4 · Read-only mode bypass or over-trust — High

**Scenario:** A caller finds a write path that does not honor `--read-only`, or an operator treats read-only mode as a complete confidentiality/security boundary.

**Existing mitigation:** All workspace persistence methods call `assertWritable()`; mutation tools also require explicit write opt-in. Tool metadata marks read-only tools with `readOnlyHint`.

**Residual risk:** Read-only mode is a server option, not an OS sandbox. It does not restrict which files can be read within `root`, prevent parser/resource exhaustion, or protect against a compromised process. A bug or future tool that bypasses `Workspace` would bypass the guard.

**Recommendation:** Keep every write routed through `Workspace`, add a test that runs every mutation tool in read-only mode, and combine read-only mode with a least-privilege host account when confidentiality matters.

### T5 · Large payload and resource-exhaustion denial of service — Medium

**Scenario:** A caller submits a huge/deep JSON body, a deeply nested KiCad/YAML/XML file, a large diagram, or many repeated requests.

**Existing mitigation:** HTTP bodies are capped at 5 MiB; malformed JSON and oversized bodies return 4xx. Directory listing skips `node_modules`, `.git`, and `dist`, does not follow directory symlinks, and caps results at 500 entries.

**Residual risk:** There is no request rate limit, concurrency limit, per-request deadline, imported-file size cap, or parser depth/node budget. `stdio` and CLI input have no 5 MiB limit. A single document below the body cap can still produce expensive validation, ERC, rendering, or large tool results. The 500-entry listing cap does not cap bytes read from each file.

**Recommendation:** Add bounded streaming parsers, file-size and result-size limits, request timeouts, and a small concurrency/rate limit. Run untrusted imports in a resource-limited worker.

### T6 · Malicious input files and parser/output abuse — High

**Scenario:** An attacker supplies a crafted project or diagram containing excessive nesting, hostile labels, external references, or content intended to abuse a downstream viewer.

**Existing mitigation:** Imports are converted into the IR and supported MCP write paths validate the resulting document. The KiCad importer has recursion/cycle protections for hierarchical sheets, and terminal HTML/SVG text is escaped.

**Residual risk:** Parsing occurs before IR validation, so malformed input can consume resources first. Symbol/SVG and project-resource handling may carry active content or external references depending on format. CSV spreadsheet-formula injection and the safety of every PDF/Excel/SVG exporter were not established by this review.

**Recommendation:** Treat imports as untrusted: cap sizes/depth, reject active/external content where unnecessary, sanitize symbol resources, and add exporter-specific tests for script execution, external references, and spreadsheet formulas.

### T7 · Missing durable audit trail — Medium

**Scenario:** A file is modified unexpectedly and the operator cannot determine which tool call caused it or what changed.

**Existing mitigation:** Tool results report success/failure and write previews; atomic writes reduce partial-file corruption.

**Residual risk:** The MCP server does not persist an append-only audit log containing actor, timestamp, tool, target path, before/after hash, and outcome. HTTP errors are transient, and optional expected hashes do not identify the caller.

**Recommendation:** Add an append-only log outside the model-writable root with structured fields and log rotation. Redact tokens and avoid recording full diagram contents. Coordinate with the separate audit-log roadmap item rather than claiming it is already implemented.

### T8 · Model prompt injection and mistaken writes — High

**Scenario:** A diagram label, imported description, or tool result tells the model to ignore instructions, read sensitive files inside `root`, or call a write tool with `write: true`.

**Existing mitigation:** Zod validates argument shape; mutation tools default to preview; ERC and optional expected hashes reduce some invalid or stale writes.

**Residual risk:** Tool results are model input and can carry attacker-controlled text. There is no human approval/elicitation gate, and a model can supply `write: true` and omit concurrency checks. ERC is not a security authorization mechanism. A valid-looking but semantically wrong edit can be persisted inside `root`.

**Recommendation:** Clearly delimit tool output as untrusted data, avoid executing instructions found in documents, require user approval for writes, default long-running servers to read-only, and verify hashes/diffs after model-driven changes. Keep secrets outside `root`.

### T9 · Dependency and supply-chain compromise — High

**Scenario:** A malicious or vulnerable direct/transitive dependency executes during install/build or alters MCP behavior at runtime.

**Existing mitigation:** The repository uses a pnpm lockfile, Dependabot updates, an architecture check for browser/Node leakage, a CI grep prohibiting selected non-free SDKs, and the new direct-dependency OSI license audit.

**Residual risk:** `scripts/audit-deps.mjs` checks installed **direct** dependency licenses, not the complete transitive license graph. `pnpm audit` is best-effort and may be unavailable offline; an unavailable audit is a warning, not proof of safety. Install scripts and compromised build tooling still run with developer/CI privileges.

**Recommendation:** Run the audit in CI with network access, review lockfile changes, pin trusted toolchain versions, and add transitive-license/SBOM and artifact-provenance checks for releases.

### T10 · Loss of availability or recoverability — Medium

**Scenario:** Repeated expensive calls make the server unresponsive, or an accepted write overwrites the only good copy of a diagram.

**Existing mitigation:** Writes are atomic and default export paths refuse clobbering; users can keep projects in version control.

**Residual risk:** Atomic replacement prevents partial files but does not create backups or rollback records. There is no quota, rate limit, or mandatory version-control check.

**Recommendation:** Document backup/version-control expectations, consider opt-in pre-write snapshots, and enforce resource budgets for service deployments.

## Deployment guidance

- Prefer `stdio` for a single trusted local client. It avoids opening a network port but still runs with the user's filesystem privileges.
- For HTTP, keep the default `127.0.0.1` binding, set a strong `ELECANVS_MCP_TOKEN`, and add Host/Origin validation before exposing the endpoint beyond the current host.
- Use `--read-only` for inspection-only sessions. Do not place secrets, SSH keys, or unrelated customer projects under `root`.
- Treat imported files and all tool results as untrusted data. Review previews and verify the resulting diff before accepting writes.
- Run the dependency checks from the repository root:

  ```bash
  node scripts/audit-deps.mjs
  node --test scripts/audit-deps.test.mjs
  ```

  The audit checks direct dependency licenses against a conservative OSI allow-list and attempts `pnpm audit --json`. Registry/network or tooling failures are reported as warnings; an unavailable vulnerability audit must not be interpreted as a clean bill of health.

## Review triggers

Revisit this document when adding a transport, authentication mechanism, write tool, importer, exporter, sandbox implementation, or audit log; when changing the MCP SDK; or after a security incident. Update the source references and residual-risk statements together with the implementation.

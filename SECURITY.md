# Security Policy

## Supported Versions

| Version                        | Supported                                                       |
| ------------------------------ | --------------------------------------------------------------- |
| `0.8.x` (latest released line) | Yes                                                             |
| `main`                         | Security fixes land here first and are backported when feasible |
| Older releases                 | No; upgrade to `0.8.x` or later                                 |

Security fixes are delivered as new releases. We do not promise patches for end-of-life versions.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead:

1. Use **GitHub Private Vulnerability Reporting** (Security → Report a vulnerability) on this repository if enabled.
2. If private reporting is unavailable, open a minimal issue asking for a private maintainer contact channel **without** disclosing exploit details.

Please use a private channel; do not paste tokens, diagrams, customer data, or working exploits into a public issue. If a report involves credentials or proprietary project files, share only a redacted reproduction until a private channel has been agreed.

Include, where possible:

- Affected package(s) (`@elecanvs/dsh-plugin`, `@elecanvs/terminal-plugin`, `@elecanvs/importers`, `@elecanvs/editor`, etc.)
- Steps to reproduce or minimal proof of concept
- Potential impact (e.g. path traversal, XSS/SVG injection, malformed XML/YAML DoS)
- Affected version/commit and transport (`stdio`, HTTP, CLI, or editor)
- Any prerequisites, such as a configured `rootDir`, read-only mode, or an unset MCP token

### Response commitments

- Acknowledge a report within **3 business days**.
- Provide an initial severity assessment and remediation plan within **7 business days**.
- Send a status update at least every **14 days** while the issue remains open.
- Aim to release fixes within **14 days** for critical, **30 days** for high, and **60 days** for moderate severity issues after triage. Low-severity fixes are handled in the normal release cycle.

These are best-effort targets, not a guarantee or a bug-bounty promise. We follow coordinated disclosure and aim to publish an advisory after a fix is available, normally within **90 days** of the report. Reporters may request a different disclosure window.

## Security Boundaries of Note

- **`rootDir` containment**: `@elecanvs/dsh-plugin` and `@elecanvs/terminal-plugin/dsh` restrict file reads and writes to the configured `rootDir` and must reject path-traversal attempts.
- **Untrusted diagram imports**: WireViz YAML, QElectroTech `.qet` XML, KiCad schematics, symbol packs, and IR JSON files imported from external sources should be validated before rendering or exporting.
- **Generated HTML/SVG**: Escaping must be maintained when rendering terminal strip HTML cards or SVG previews from IR labels and metadata.
- **Local MCP access**: The MCP `root` sandbox, read-only mode, optional Bearer token, HTTP body limit, and preview-before-write behavior are security boundaries. They are not a substitute for host isolation or human approval.
- **Dependency supply chain**: Direct dependencies must use approved OSI licenses; dependency vulnerability reports are reviewed before release.

See [MCP threat model](docs/MCP_THREAT_MODEL.md), [MCP deployment and controls](docs/MCP.md), [dependency policy](docs/DEPENDENCIES.md), and [release checks](docs/RELEASE.md) for the current design and known residual risks. In particular, do not expose the MCP HTTP listener to an untrusted network without adding authentication, origin/host validation, and transport protection.

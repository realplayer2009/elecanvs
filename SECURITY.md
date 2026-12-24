# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.2.x` (unreleased / `main`) | Yes |
| `0.1.x` | Security fixes via upgrade to `main` |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead:

1. Use **GitHub Private Vulnerability Reporting** (Security → Report a vulnerability) on this repository if enabled.
2. If private reporting is unavailable, open a minimal issue asking for a private maintainer contact channel **without** disclosing exploit details.

Include, where possible:

- Affected package(s) (`@elecanvs/dsh-plugin`, `@elecanvs/terminal-plugin`, `@elecanvs/importers`, `@elecanvs/editor`, etc.)
- Steps to reproduce or minimal proof of concept
- Potential impact (e.g. path traversal, XSS/SVG injection, malformed XML/YAML DoS)

## Security Boundaries of Note

- **`rootDir` containment**: `@elecanvs/dsh-plugin` and `@elecanvs/terminal-plugin/dsh` restrict file reads and writes to the configured `rootDir` and must reject path-traversal attempts.
- **Untrusted diagram imports**: WireViz YAML, QElectroTech `.qet` XML, and IR JSON files imported from external sources should be validated before rendering or exporting.
- **Generated HTML/SVG**: Escaping must be maintained when rendering terminal strip HTML cards or SVG previews from IR labels and metadata.

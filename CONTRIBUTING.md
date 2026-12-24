# Contributing to elecanvs

Thank you for contributing to **elecanvs**! All contributions are licensed under the [MIT License](LICENSE).

## Core Principles

1. **Strictly OSI open-source**: Only add dependencies with OSI-approved, permissive/compatible licenses without watermarks or commercial license locks (e.g. MIT, ISC, Apache-2.0, 0BSD, EPL-2.0). Never introduce `tldraw`, closed SDKs, or copied GPL code.
2. **IR as single source of truth**: All canvas features and AI tools must read/write `@elecanvs/ir` (`ElecanvsDocument` JSON). Do not manipulate raw SVG strings or pixel coordinates as the primary data model.
3. **Browser / Node separation**: Any package imported by `@elecanvs/editor` (Vite) must not export `node:*` built-ins from its root entry. Node-only `dsh` integrations live in dedicated subpath entries (such as `@elecanvs/terminal-plugin/dsh`).
4. **Keep `dsh` contracts intact**: Every `dsh` tool must define `parameters` (arrays must include `items`), `output: { schema, render }`, lossless JSON return values, and strict Standard Schema v1 `Config` validation (including `rootDir` path-traversal guards).

## Development Setup

Requirements:

- Node.js `>=20` (`^20.19.0` or `^22.13.0` recommended for ESLint 10)
- `pnpm` 11+

```bash
pnpm install
pnpm run dev        # Start @elecanvs/editor at http://127.0.0.1:5178
```

## Verification Commands

Before opening a pull request, run:

```bash
pnpm run verify     # Runs lint, typecheck, test, and build
```

Individual commands:

```bash
pnpm run lint          # ESLint check across packages/*/src
pnpm run format        # Format packages/*/src with Prettier
pnpm run format:check  # Check formatting without writing
pnpm run typecheck     # TypeScript check across all workspace packages
pnpm run test          # Run unit and integration tests (Vitest)
pnpm run build         # Build all 6 packages (including Vite editor bundle)
```

## Pull Request Guidelines

- Keep PRs focused and scoped to a single feature, fix, or docs update.
- Avoid unrelated formatting rewrites across untouched source files.
- When adding or modifying symbols, preserve IEC 60617 / GB/T 4728 port anchor accuracy and document any third-party attribution (e.g. CC-BY 3.0).
- Update `docs/DEPENDENCIES.md` whenever runtime or notable build dependencies change.
- Fill out the PR checklist in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).

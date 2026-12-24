# Dependencies & License Inventory

**elecanvs** is distributed under the **MIT License**. Only OSI-approved, permissive/weak-copyleft dependencies without commercial watermarks or license locks are permitted.

## Key Runtime & Tooling Dependencies

| Package | Version | License | Category | Used By / Purpose |
| --- | --- | --- | --- | --- |
| `AntV X6` (`@antv/x6`) | `^3.1.8` (resolved `3.1.8`) | MIT | Runtime | `@elecanvs/editor` — interactive diagram canvas, ports, edges, MiniMap |
| `elkjs` | `^0.12.2` (resolved `0.12.2`) | EPL-2.0 (dual: `EPL-2.0 OR GPL-3.0-or-later`; used under **EPL-2.0**) | Runtime | `@elecanvs/editor` — automatic orthogonal layout |
| `yaml` | `^2.7.0` (resolved `2.9.1`) | ISC | Runtime | `@elecanvs/importers` — WireViz YAML parsing |
| `React` (`react`, `react-dom`) | `^19.1.0` (resolved `19.3.1`) | MIT | Runtime | `@elecanvs/editor` — UI rendering |
| `lucide-react` | `^0.511.0` (resolved `0.511.0`) | ISC | Runtime | `@elecanvs/editor` — UI icons |
| `tslib` | `^2.9.1` (resolved `2.9.1`) | 0BSD | Runtime | `@elecanvs/editor` — explicit runtime helper for `@antv/x6` under strict pnpm |
| `typescript` | `^5.8.0` (resolved `5.9.3`) | Apache-2.0 | Build / Dev | All packages — typechecking & compilation |
| `vite` | `^6.3.5` (resolved `6.4.6`) | MIT | Build / Dev | `@elecanvs/editor` — dev server & bundler |
| `@vitejs/plugin-react` | `^4.4.1` (resolved `4.7.0`) | MIT | Build / Dev | `@elecanvs/editor` — React fast refresh & JSX transform |
| `vitest` | `^3.1.0` (resolved `3.2.7`) | MIT | Test / Dev | `ir`, `importers`, `terminal-plugin`, `dsh-plugin` — unit & E2E tests |
| `eslint` | `^10.17.0` (resolved `10.17.0`) | MIT | Lint / Dev | Workspace root — static analysis (`eslint.config.js`) |
| `@eslint/js` | `^10.0.1` (resolved `10.0.1`) | MIT | Lint / Dev | Workspace root — ESLint core recommended rules |
| `typescript-eslint` | `^8.77.0` (resolved `8.77.0`) | MIT | Lint / Dev | Workspace root — TypeScript ESLint parser & rules |
| `eslint-plugin-react-hooks` | `^7.1.1` (resolved `7.1.1`) | MIT | Lint / Dev | Workspace root — React Hooks rules for `@elecanvs/editor` |
| `prettier` | `^3.10.3` (resolved `3.10.3`) | MIT | Format / Dev | Workspace root — code formatting (`.prettierrc.json`) |

## Excluded Dependencies

By policy (see [open-source-analysis.md](open-source-analysis.md)), the following are **prohibited**:

- `tldraw` / `@tldraw/*` (watermark / commercial license terms)
- `JointJS+`, `GoJS`, `yFiles` (commercial / closed SDKs)
- Direct copying of GPL-licensed source code (e.g. QElectroTech or KiCad C++ implementations)

CI enforces a basic policy check in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) to block forbidden dependencies and prevent `node:*` built-in imports from leaking into browser-facing source files.

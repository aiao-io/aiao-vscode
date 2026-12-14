# Aiao Code (aiao-vscode)

In-browser local development workbench (Angular) with CodeMirror / Monaco, OPFS Git and isolated preview.

This repository is an [Nx](https://nx.dev) monorepo managed with pnpm, split out of
[aiao-io/rxdb](https://github.com/aiao-io/rxdb) at `2d0224ad2` (main plus the open PRs
#273 #275 #285 #286 #287 #288). Directory layout is unchanged from the original monorepo so that
relative paths keep working:

- `apps/aiao-vscode`
- `apps/aiao-vscode-e2e`

## Getting started

```bash
nvm use            # Node 26 (.nvmrc)
pnpm install
pnpm nx graph      # project graph
pnpm nx run-many -t lint test build
```

## Status after the split

- `@aiao/*` packages that stayed in aiao-io/rxdb are consumed from npm at `0.0.29`:
  `@aiao/rxdb`, `@aiao/rxdb-angular`, `@aiao/rxdb-devtools`, `@aiao/rxdb-adapter-sqlite-wasm`, `@aiao/rxdb-plugin-storage`, `@aiao/rxdb-plugin-working-tree`, `@aiao/code-editor`, `@aiao/code-editor-angular`, `@aiao/orbit`.
- The sqlite-wasm binaries copied by `aiao-vscode:build` come from the root `@subframe7536/sqlite-wasm` dependency (`node_modules/@subframe7536/sqlite-wasm/dist`).
- CI (`.github/workflows/ci.yml`) runs format, lint, typecheck, test, build, the offline deploy checks (`deploy-test`, `verify-functions`, `verify-pages-routing`), `test-browser` and `aiao-vscode-e2e`.
  Not run in CI: the `verify-*` evidence scripts (they rewrite the checked-in JSON under `apps/aiao-vscode/benchmarks/`; `verify-github-oauth` needs a real GitHub OAuth app and account) and `deploy` (publishes to Cloudflare Pages, needs `CLOUDFLARE_API_TOKEN`).

### Known issues

- There is no requirements gate in this repository (rxdb's `requirements-consistency` check used to cover `apps/aiao-vscode/requirements`). Links from the requirement docs to files that stayed in aiao-io/rxdb or moved to aiao-io/aiao-desktop point at the pinned split source `aiao-io/rxdb@3e75ddd35`.
- `apps/aiao-vscode/requirements/vivari-comparison-research.md` links to `src/workbench/terminal/webcontainer-runtime.ts`, which had already been removed before the split.
- `scripts/e2e-static-server.mjs` was copied from rxdb and is used by `apps/aiao-vscode-e2e/workbench.config.ts`.

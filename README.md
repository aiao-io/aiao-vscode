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

The code was moved as-is; fixing the build in the new home is a follow-up.

- `@aiao/*` packages that stayed in aiao-io/rxdb are consumed from npm at `0.0.28`:
  `@aiao/rxdb`, `@aiao/rxdb-angular`, `@aiao/rxdb-devtools`, `@aiao/rxdb-adapter-sqlite-wasm`, `@aiao/rxdb-plugin-storage`, `@aiao/rxdb-plugin-working-tree`, `@aiao/code-editor`, `@aiao/code-editor-angular`.
  The moved code was written against rxdb main, so APIs newer than 0.0.28 will not resolve yet.
- Not published to npm yet (imports currently unresolved): `@aiao/orbit`.
- Root scripts copied from rxdb: scripts/ci/test-prereq-tasks.mjs, scripts/e2e-static-server.mjs
- apps/aiao-vscode/project.json: dropped implicitDependencies rxdb, rxdb-adapter-sqlite-wasm, rxdb-angular, rxdb-devtools, code-editor, code-editor-angular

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
- CI (`.github/workflows/ci.yml`) runs format, lint, typecheck, coverage (the unit tests with coverage), build, the offline deploy checks (`deploy-test`, `verify-functions`, `verify-pages-routing`), `scripts-test`, `test-browser`, `aiao-vscode-e2e` and the `verify-*` evidence scripts.
  The evidence scripts run against `nx serve aiao-vscode` as designed and write their reports to `AIAO_VSCODE_REPORT_DIR` (uploaded as the `verify-reports` artifact); locally they still default to `apps/aiao-vscode/benchmarks/` (see `apps/aiao-vscode/scripts/verify-options.mjs`).
  `test-browser` only asserts functional correctness and records timings (`browser-benchmarks` artifact): timing on shared runners drifts with load, so budgets such as the US-413 local echo P95 ≤ 300 ms are enforced only on a reference machine with `pnpm nx run aiao-vscode:test-browser-budgets` (`AIAO_ENFORCE_TIMING_BUDGETS=1`); without the switch the run logs that the budget was not judged.
  Only targets that need credentials stay out of CI: `verify-github-auth` (`GITHUB_PAT`), `verify-github-oauth` (a real GitHub OAuth app and account) and `deploy` (`CLOUDFLARE_API_TOKEN`).
- aiao-io/aiao-desktop builds `apps/aiao-vscode/dist/browser` from this repository for its `aiao-code-files` e2e group and `verify-aiao-code` (`AIAO_VSCODE_DIST` / `--vscode-dist`, see `apps/aiao-vscode/deploy/README.md`).

### Known issues

- There is no requirements gate in this repository (rxdb's `requirements-consistency` check used to cover `apps/aiao-vscode/requirements`, and it was not split out). References from the requirement docs to files that stayed in aiao-io/rxdb or moved to aiao-io/aiao-desktop are pinned GitHub links to the split source `aiao-io/rxdb@3e75ddd35`; nothing checks them automatically.
- `apps/aiao-vscode/requirements/vivari-comparison-research.md` links to `src/workbench/terminal/webcontainer-runtime.ts`, which had already been removed before the split.
- `verify-markdown-extension` is reliable against `nx serve aiao-vscode` (what CI uses) but not against the production build served with its Service Worker: two local runs on the production build failed at different steps (after disable → reload → enable, and right after the first preview). Not investigated yet.

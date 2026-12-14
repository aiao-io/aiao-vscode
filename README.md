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
- CI (`.github/workflows/ci.yml`) runs format, lint, typecheck, coverage (unit tests with 80 % thresholds on lines, branches, functions and statements), build, `scripts-test`, the offline deploy checks (`deploy-test`, `verify-functions`, `verify-pages-routing`), `test-browser`, `aiao-vscode-e2e` (Playwright's bundled chromium) and the `verify-*` evidence scripts.
  The evidence scripts run twice: against `nx serve aiao-vscode` (including the vivari / Nodepod hosted runtimes, `verify-offline` and `verify-export`) and against the production build with its Service Worker on `localhost:4330` (what Pages and aiao-desktop ship). Reports go to `AIAO_VSCODE_REPORT_DIR` (uploaded as `verify-reports-*`); with `CI=true` the scripts refuse to run without it, locally they default to `apps/aiao-vscode/benchmarks/` (see `apps/aiao-vscode/scripts/verify-options.mjs`).
  `test-browser` enforces the US-413 local echo budget (P95 ≤ 300 ms) everywhere: after 5 warm-up rounds it takes 100 samples and the nearest-rank P95, because the P95 of 30 samples is the second-largest value and a single scheduling spike decided it (CI measured both 155 ms and 306.71 ms on the same suite).
  Only targets that need credentials stay out of CI: `verify-github-auth` (`GITHUB_PAT`), `verify-github-oauth` (a real GitHub OAuth app and account) and `deploy` (`CLOUDFLARE_API_TOKEN`).
- The vivari package-manager packs used by `runtime-hosts` are committed under `apps/aiao-vscode/vendor/vivari/<version>/`: vivari.run only serves them from unversioned URLs, so the build no longer downloads them (upgrade steps in `apps/aiao-vscode/README.md`, section 运行时宿主).
- The VS Code webview page (`pre/index.html`) is patched at build time (`apps/aiao-vscode/scripts/webview-pre-patch.mjs`): under the production Service Worker it could report ready before its own Service Worker took control, so Markdown preview resources were posted to ngsw and timed out.
- aiao-io/aiao-desktop builds `apps/aiao-vscode/dist/browser` from this repository for its `aiao-code-files` e2e group and `verify-aiao-code` (`AIAO_VSCODE_DIST` / `--vscode-dist`, see `apps/aiao-vscode/deploy/README.md`).

### Known issues

- There is no requirements gate in this repository (rxdb's `requirements-consistency` check used to cover `apps/aiao-vscode/requirements`, and it was not split out). References from the requirement docs to files that stayed in aiao-io/rxdb or moved to aiao-io/aiao-desktop are pinned GitHub links to the split source `aiao-io/rxdb@3e75ddd35`; nothing checks them automatically.
- vivari cannot install the Angular template: its bundled pnpm fails with `ERR_PNPM_IGNORED_BUILDS` on the build scripts of esbuild, lmdb, msgpackr-extract and @parcel/watcher (the checked-in `apps/aiao-vscode/benchmarks/browser-workbench-runtimes-vivari.json` also shows angular 0/3). CI runs the vivari terminal and runtime checks on the other three templates until this is fixed. Nodepod cannot run Angular for a different reason (its Node v22.12.0 is below what Angular CLI 22 requires).
- `apps/aiao-vscode/requirements/vivari-comparison-research.md` links to `src/workbench/terminal/webcontainer-runtime.ts`, which had already been removed before the split.

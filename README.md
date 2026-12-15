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
  `@aiao/rxdb`, `@aiao/rxdb-angular`, `@aiao/rxdb-devtools`, `@aiao/rxdb-adapter-sqlite-wasm`, `@aiao/code-editor`, `@aiao/code-editor-angular`, `@aiao/orbit`, plus `@aiao/rxdb-plugin-graph` and `@aiao/utils` (non-optional peers of `@aiao/rxdb-angular`, declared explicitly).
- The sqlite-wasm binaries copied by `aiao-vscode:build` come from the root `@subframe7536/sqlite-wasm` dependency (`node_modules/@subframe7536/sqlite-wasm/dist`).
- CI (`.github/workflows/ci.yml`) runs format, lint, typecheck, coverage (unit tests with 80 % thresholds on lines, branches, functions and statements), build, `scripts-test`, the offline deploy checks (`deploy-test`, `verify-functions`, `verify-pages-routing`), `test-browser`, `aiao-vscode-e2e` (Playwright's bundled chromium) and the `verify-*` evidence scripts.
  The evidence scripts run twice: against `nx serve aiao-vscode` (including the vivari / Nodepod hosted runtimes, `verify-offline` and `verify-export`) and against the production build with its Service Worker on `localhost:4330` (what Pages and aiao-desktop ship), where `AIAO_VSCODE_EXPECT_NGSW=1` makes the Markdown and terminal checks first assert that ngsw controls the workbench. Reports go to `AIAO_VSCODE_REPORT_DIR` (uploaded as `verify-reports-*`); with `CI=true` the scripts refuse to run without it, locally they default to `apps/aiao-vscode/benchmarks/` (see `apps/aiao-vscode/scripts/verify-options.mjs`).
  `test-browser` enforces the US-413 local echo budget (P95 ≤ 300 ms) everywhere: after 5 warm-up rounds it takes 100 samples and the nearest-rank P95, because the P95 of 30 samples is the second-largest value and a single scheduling spike decided it (CI measured both 155 ms and 306.71 ms on the same suite).
  Only targets that need credentials stay out of CI: `verify-github-auth` (`GITHUB_PAT`), `verify-github-oauth` (a real GitHub OAuth app and account) and `deploy` (`CLOUDFLARE_API_TOKEN`).
- The vivari package-manager packs used by `runtime-hosts` are committed under `apps/aiao-vscode/vendor/vivari/<version>/`: vivari.run only serves them from unversioned URLs, so the build no longer downloads them (upgrade steps in `apps/aiao-vscode/README.md`, section 运行时宿主).
- vivari 1.4.0 bundles pnpm 11.28.9 (WebContainer ships pnpm 8.15.6). pnpm 11 only reads `pnpm_config_*` environment variables and fails installs on unlisted dependency build scripts (`strictDepBuilds`), which had broken the Angular template on vivari: the vivari host now also sets `pnpm_config_lockfile=false`, and the Angular template ships a `pnpm-workspace.yaml` with `allowBuilds` set to `false` for esbuild, lmdb, msgpackr-extract and @parcel/watcher. CI runs all four templates on vivari; Nodepod skips Angular because its Node v22.12.0 is below what Angular CLI 22 requires.
- The VS Code webview page (`pre/index.html`) is patched at build time (`apps/aiao-vscode/scripts/webview-pre-patch.mjs`): under the production Service Worker it could report ready before its own Service Worker took control, so Markdown preview resources were posted to ngsw and timed out. `src/benchmark/webview-service-worker.browser.spec.ts` reproduces this with the upstream page (a root-scoped worker controls the webview page, the webview worker claims late, `did-load-resource` lands on the root worker) and checks that the patched page waits; the build fails if the page to patch is not found exactly once.
- aiao-io/aiao-desktop builds `apps/aiao-vscode/dist/browser` from this repository for its `aiao-code-files` e2e group and `verify-aiao-code` (`AIAO_VSCODE_DIST` / `--vscode-dist`, see `apps/aiao-vscode/deploy/README.md`).

### Known issues

- There is no requirements gate in this repository (rxdb's `requirements-consistency` check used to cover `apps/aiao-vscode/requirements`, and it was not split out). References from the requirement docs to files that stayed in aiao-io/rxdb or moved to aiao-io/aiao-desktop are pinned GitHub links to the split source `aiao-io/rxdb@3e75ddd35`; nothing checks them automatically.
- `apps/aiao-vscode/requirements/vivari-comparison-research.md` links to `src/workbench/terminal/webcontainer-runtime.ts`, which had already been removed before the split.

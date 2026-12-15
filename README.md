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

## Gates inherited from aiao-io/rxdb

Ported from aiao-io/rxdb `main` (bc30421ef) and trimmed to this repository:

| Gate                                       | Where                                                                                                                                                           | Notes                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PR title follows Conventional Commits      | `scripts/commit-lint.mjs`, CI job `pr-title` (pull requests only)                                                                                               | The title becomes the squash-merge commit on `main`. It reaches the script through `env: PR_TITLE`, never interpolated into the shell. Types match rxdb; scopes (`scripts/commitizen.mjs`) are this repository's Nx projects plus `aiao`, `requirements`, `ci`, `deps`. rxdb's local husky mode is not ported (no husky here). |
| Third-party actions pinned to a commit SHA | `scripts/audit/workflow-action-pins.mjs`, main job                                                                                                              | Scans every workflow and composite action under `.github`.                                                                                                                                                                                                                                                                     |
| Nx project graph loads                     | `pnpm exec nx show projects`, main job                                                                                                                          |                                                                                                                                                                                                                                                                                                                                |
| Summary job `gate`                         | `.github/workflows/ci.yml`                                                                                                                                      | `needs` every other job with `if: always()`; any result other than success / skipped fails it. Make `gate` the only required check when branch protection is turned on. `scripts/ci/workflow-gate.spec.mjs` fails when a job is missing from `needs`.                                                                          |
| Dependency review, CodeQL                  | `.github/workflows/dependency-review.yml`, `.github/workflows/codeql.yml`                                                                                       | Same setup as rxdb (actions pinned, `fail-on-severity: high`, CodeQL `actions` + `javascript-typescript` with `security-extended`). None of rxdb's `allow-ghsas` exceptions apply here. Not part of `gate`.                                                                                                                    |
| Requirement templates                      | `apps/aiao-vscode/requirements/` (`CONVENTIONS.md`, `stories/`, `epics/`, `plans/`, `reviews/`, `code-scanning/`) and `requirements/reviews/review.template.md` | Instantiated from rxdb's `requirements/app-template/` with the prefix `VSCODE`.                                                                                                                                                                                                                                                |
| Requirement links                          | `apps/aiao-vscode/scripts/check-requirements.mjs`, `aiao-vscode:requirements-check`, main job                                                                   | Minimal gate: local link targets must exist and links to aiao-io/rxdb files must be pinned to a 40-character commit SHA.                                                                                                                                                                                                       |
| PR and issue templates                     | `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/`                                                                                                   | Rewritten for Aiao Code.                                                                                                                                                                                                                                                                                                       |

Not ported: rxdb's `audit:workspace-patches`. It guards against `patchedDependencies` covering a runtime dependency of a package published to npm, because the patch does not ship with the package. This repository publishes nothing to npm: both projects are private apps, and the deployed `dist/browser` and runtime hosts are built here with the patches applied (`@vivari/core` is bundled into the vivari host, `typescript` is a build tool), so the patched code is exactly what ships.

### Known issues

- The requirement gate only checks links. The stories still use the IDs they had in aiao-io/rxdb (US-404 to US-413, `epic: epic-003-ui-developer-tools`) instead of the `VSCODE-US-XXX` frontmatter structure, so the full story gate of the sibling repositories (YAML, AC numbering, dependencies, derived views) does not apply yet; see `apps/aiao-vscode/requirements/CONVENTIONS.md`.

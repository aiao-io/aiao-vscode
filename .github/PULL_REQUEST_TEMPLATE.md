<!-- Thanks for contributing to Aiao Code (aiao-vscode). Fill in the sections below so reviewers can understand the change quickly. -->
<!-- The PR title and every commit subject must follow Conventional Commits: `type(scope): subject` with exactly one ASCII space after the colon (checked by .github/workflows/pr-title.yml; types and scopes in scripts/commitizen.mjs). -->

## Summary

<!-- What changed and which problem does it solve? -->

## Related stories or issues

<!-- Link related GitHub issues and stories under apps/aiao-vscode/requirements/stories/ (Refs: VSCODE-US-XXX, or the legacy US-4XX ids). -->

## Change type

- [ ] 🐛 Bug fix
- [ ] ✨ New feature
- [ ] 💥 Breaking change
- [ ] 📖 Documentation
- [ ] 🧹 Refactor / build / CI

## Checklist

- [ ] I followed TDD and added a failing test before the implementation.
- [ ] `pnpm nx run-many -t lint typecheck` passes with zero ESLint warnings.
- [ ] `pnpm nx run aiao-vscode:coverage` passes (80 % thresholds) and `pnpm nx run-many -t scripts-test` passes.
- [ ] `pnpm nx run aiao-vscode:build` passes; UI changes ran `aiao-vscode:test-browser` and `aiao-vscode-e2e:e2e`.
- [ ] Workbench, terminal or runtime changes ran the relevant `aiao-vscode:verify-*` scripts (CI runs them against the dev server and the production build).
- [ ] Requirement changes ran `pnpm nx run aiao-vscode:requirements-check` and updated status-overview.md / roadmap.md.
- [ ] Changes that aiao-io/aiao-desktop consumes (`dist/browser`, Orbit messages) are noted below.

## Breaking change details

<!-- If this is a breaking change, describe the impact, including on aiao-desktop's embedding of Aiao Code. -->

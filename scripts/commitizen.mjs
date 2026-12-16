/**
 * scripts/commitizen.mjs
 *
 * 提交 / PR 标题的 type 与 scope 清单，被 `commit-lint.mjs` 用来校验。
 * type 与 aiao-io/rxdb 一致；scope 按本仓库裁剪：rxdb 的清单大多是它自己的包名，本仓库只有两个 Nx 项目，
 * 另加几个横切面。新增 Nx 项目时必须把项目名加进来（commit-lint.spec.mjs 校验）。
 */

// prettier-ignore
const scopes = [
  { value: 'aiao',            name: 'aiao:            仓库级变更（不确定时用它）' },
  { value: 'aiao-vscode',     name: 'aiao-vscode:     浏览器工作台应用' },
  { value: 'aiao-vscode-e2e', name: 'aiao-vscode-e2e: 工作台 e2e' },
  { value: 'requirements',    name: 'requirements:    需求文档' },
  { value: 'ci',              name: 'ci:              CI 与 GitHub 配置' },
  { value: 'deps',            name: 'deps:            依赖升级' }
];

export default {
  scopes,
  types: [
    { value: 'feat', name: 'feat:     ✨ 新功能' },
    { value: 'fix', name: 'fix:      🐛 修复错误' },
    { value: 'docs', name: 'docs:     📖 修改文档' },
    { value: 'cleanup', name: 'cleanup:  🧹 代码清理（不是 feat，不是 fix，且是 src 内的源代码更改）' },
    { value: 'chore', name: 'chore:    🔨 杂活（其他非 src 更改）' }
  ]
};

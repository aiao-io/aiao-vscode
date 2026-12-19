import { describe, expect, it } from 'vitest';
import { frontendTemplates } from './templates.js';
import { projectRunPlan } from './terminal/project-command.js';

describe('前端模板', () => {
  it('运行使用的 vite 启动脚本关闭清屏，项目终端保留安装过程', () => {
    for (const template of Object.values(frontendTemplates)) {
      const { script } = projectRunPlan(template.files);
      const manifest = JSON.parse(template.files['package.json'] ?? '') as { scripts: Record<string, string> };
      expect(manifest.scripts[script], template.title).toBe('vite --clearScreen false');
    }
  });
});

describe('Angular 模板', () => {
  it('WebContainer 的 pnpm 8 忽略 v9 锁时也使用已验证的 hosted-git-info 依赖', async () => {
    const { angularTemplate } = await import('./templates-angular.js');
    const manifest = JSON.parse(angularTemplate.files['package.json']);
    const version = manifest.pnpm?.overrides?.['hosted-git-info>lru-cache'];
    expect(version).toBe('11.5.3');
    expect(angularTemplate.files['pnpm-lock.yaml']).toContain('lru-cache: ' + version);
  });
  it('为 pnpm 11 显式声明不跑依赖构建脚本，否则 strictDepBuilds 让安装报 ERR_PNPM_IGNORED_BUILDS', async () => {
    const { angularTemplate } = await import('./templates-angular.js');
    const workspace = angularTemplate.files['pnpm-workspace.yaml'];
    expect(workspace).toBeDefined();
    for (const name of ["'@parcel/watcher'", 'esbuild', 'lmdb', 'msgpackr-extract'])
      expect(workspace).toMatch(new RegExp(`^  ${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}: false$`, 'm'));
    expect(workspace).toMatch(/^allowBuilds:$/m);
    // WebContainer 的 pnpm 8 要求 pnpm-workspace.yaml 有 packages，否则 ERR_PNPM_INVALID_WORKSPACE_CONFIGURATION
    expect(workspace).toMatch(/^packages:\n {2}- '\.'$/m);
  });
});

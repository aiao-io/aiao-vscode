import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  testDir: './src',
  outputDir: './test-output/playwright/output',
  // CI 上传 {projectRoot}/test-output/playwright/：trace / 截图在 output/，html 报告在 report/
  reporter: [['list'], ['html', { outputFolder: './test-output/playwright/report', open: 'never' }]],
  testMatch: ['workbench.spec.ts', 'github.spec.ts'],
  timeout: 60000,
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    // 默认用锁文件里 Playwright 自带的 chromium（版本随 @playwright/test 钉死）；要用系统浏览器时设 AIAO_PLAYWRIGHT_CHANNEL
    ...(process.env['AIAO_PLAYWRIGHT_CHANNEL'] ? { channel: process.env['AIAO_PLAYWRIGHT_CHANNEL'] } : {}),
    baseURL: 'http://127.0.0.1:4321',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    // e2e target 已经 dependsOn aiao-vscode:build，产物在 playwright 启动前就存在；
    // 这里只起静态服务，绝不能带 buildTarget 再嵌套一个 nx 进程。
    // --coop-coep：工作台的 OPFS Git、JSPI WASM 与 credentialless 预览需要跨源隔离。
    command: 'node scripts/e2e-static-server.mjs --root apps/aiao-vscode/dist/browser --port 4321 --coop-coep',
    url: 'http://127.0.0.1:4321',
    cwd: workspaceRoot,
    reuseExistingServer: false,
    timeout: 180000
  }
});

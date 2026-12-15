// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { failedCells, packageRoot, verifyOptions } from './verify-options.mjs';

test('默认连本地开发服务，报告写进已签入的 benchmarks/', () => {
  assert.deepEqual(verifyOptions({ argv: [], env: {} }), {
    url: 'http://localhost:4320/',
    reportDirectory: join(packageRoot, 'benchmarks'),
    expectNgsw: false
  });
});

test('CI 上没给报告目录时直接报错，不静默写回已签入的 benchmarks/', () => {
  assert.throws(() => verifyOptions({ argv: [], env: { CI: 'true' } }), /AIAO_VSCODE_REPORT_DIR/);
  assert.equal(
    verifyOptions({ argv: [], env: { CI: 'true', AIAO_VSCODE_REPORT_DIR: '/tmp/verify' } }).reportDirectory,
    '/tmp/verify'
  );
});

test('failedCells 只挑出带错误的格', () => {
  const ok = { runtime: 'vivari', template: 'vue', round: 1, errors: [] };
  const bad = { runtime: 'nodepod', template: 'react', round: 2, errors: ['超时'] };
  assert.deepEqual(failedCells([ok, bad]), [bad]);
  assert.deepEqual(failedCells([ok]), []);
});

test('环境变量改地址与报告目录，CI 借此不碰已签入的证据', () => {
  const options = verifyOptions({
    argv: [],
    env: { AIAO_VSCODE_VERIFY_URL: 'http://127.0.0.1:4321/', AIAO_VSCODE_REPORT_DIR: '/tmp/verify' }
  });
  assert.deepEqual(options, { url: 'http://127.0.0.1:4321/', reportDirectory: '/tmp/verify', expectNgsw: false });
});

test('命令行参数优先于环境变量，相对目录按应用根解析', () => {
  const options = verifyOptions({
    argv: ['node', 'verify.mjs', '--url=http://localhost:9000/', '--out-dir=tmp/reports'],
    env: { AIAO_VSCODE_VERIFY_URL: 'http://127.0.0.1:4321/', AIAO_VSCODE_REPORT_DIR: '/tmp/verify' }
  });
  assert.deepEqual(options, {
    url: 'http://localhost:9000/',
    reportDirectory: resolve(packageRoot, 'tmp/reports'),
    expectNgsw: false
  });
});

// CI 的 verify job 只设环境变量；任何一个脚本还自己拼 benchmarks/ 路径，就会在 CI 上改写已签入的证据
const scripts = [
  'verify-commands',
  'verify-docking',
  'verify-export',
  'verify-markdown-extension',
  'verify-offline',
  'verify-runtimes',
  'verify-save-preview',
  'verify-scm',
  'verify-terminal'
];
for (const name of scripts) {
  test(`${name} 的报告路径来自 verifyOptions`, async () => {
    const source = await readFile(join(import.meta.dirname, `${name}.mjs`), 'utf8');
    assert.match(source, /from '\.\/verify-options\.mjs'/);
    assert.doesNotMatch(source, /['/]benchmarks['/]|'benchmarks'/, '不能再写死 benchmarks/ 目录');
    assert.doesNotMatch(source, /['`]\/tmp\//, '截图等产物不能写死 /tmp，CI 的 artifact 收不到');
  });
}

test('verify-runtimes 有格失败时让进程以非零码退出', async () => {
  const source = await readFile(join(import.meta.dirname, 'verify-runtimes.mjs'), 'utf8');
  assert.match(source, /failedCells\(report\.cells\)/);
  assert.match(source, /process\.exitCode = 1/);
});

test('目标是生产构建时可要求页面由 ngsw 控制；开关只接受 1', () => {
  assert.equal(verifyOptions({ argv: ['node', 'v.mjs', '--expect-ngsw'], env: {} }).expectNgsw, true);
  assert.equal(verifyOptions({ argv: [], env: { AIAO_VSCODE_EXPECT_NGSW: '1' } }).expectNgsw, true);
  assert.throws(() => verifyOptions({ argv: [], env: { AIAO_VSCODE_EXPECT_NGSW: 'true' } }), /AIAO_VSCODE_EXPECT_NGSW/);
});

for (const name of ['verify-markdown-extension', 'verify-terminal']) {
  test(`${name} 在 expectNgsw 时断言工作台页面由 ngsw 控制`, async () => {
    const source = await readFile(join(import.meta.dirname, `${name}.mjs`), 'utf8');
    assert.match(source, /expectNgsw/);
    assert.match(source, /assertNgswControls\(page, url\)/);
  });
}

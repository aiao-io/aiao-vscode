import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { auditGithubDir, findUnpinnedUses } from './workflow-action-pins.mjs';

const PINNED = 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6';
const DIGEST = `sha256:${'a'.repeat(64)}`;

/** 把若干 step 包进一个最小 workflow；第一个 step 在第 5 行。 */
const steps = (...lines) => ['on: push', 'jobs:', '  a:', '    steps:', ...lines].join('\n');

test('可变 tag 被抓出来，报文件与行号', () => {
  assert.deepEqual(findUnpinnedUses('ci.yml', steps('      - uses: codecov/codecov-action@v7')), [
    'ci.yml:5 -> codecov/codecov-action@v7'
  ]);
});

test('分支名、语义化版本、`stable`、没有 ref、短 SHA 都是可变引用', () => {
  const offenders = findUnpinnedUses(
    'ci.yml',
    steps(
      '      - uses: foo/bar@main',
      '      - uses: foo/bar@v1.2.3',
      '      - uses: dtolnay/rust-toolchain@stable',
      '      - uses: foo/bar',
      // 短 SHA 不算钉住：它可以被后续碰撞的新对象抢走
      '      - uses: actions/checkout@d23441a'
    )
  );
  assert.equal(offenders.length, 5);
});

test('40 位十六进制 SHA 通过，行尾注释不影响', () => {
  assert.deepEqual(findUnpinnedUses('ci.yml', steps(`      - uses: ${PINNED}`)), []);
});

// 本仓库自己的 action 与 reusable workflow 不是第三方代码，跟着同一个 commit 走。
test('本仓库的 ./… 引用豁免', () => {
  assert.deepEqual(findUnpinnedUses('ci.yml', steps('      - uses: ./.github/actions/setup-workspace')), []);
});

// 镜像 tag 和 git tag 一样能被重新指向：docker:// 引用必须钉 @sha256 digest。
test('docker:// 引用必须带 @sha256:<64 位十六进制>', () => {
  assert.deepEqual(findUnpinnedUses('ci.yml', steps(`      - uses: docker://alpine:3.20@${DIGEST}`)), []);
  assert.deepEqual(
    findUnpinnedUses(
      'ci.yml',
      steps(
        '      - uses: docker://alpine:3.20',
        '      - uses: docker://alpine:latest',
        `      - uses: docker://alpine@sha256:${'a'.repeat(63)}`
      )
    ),
    [
      'ci.yml:5 -> docker://alpine:3.20',
      'ci.yml:6 -> docker://alpine:latest',
      `ci.yml:7 -> docker://alpine@sha256:${'a'.repeat(63)}`
    ]
  );
});

test('注释掉的 uses 不算', () => {
  assert.deepEqual(findUnpinnedUses('ci.yml', steps('      # - uses: foo/bar@v1', '      - run: true')), []);
});

// 逐行正则会放过这几种合法写法：flow style、带引号的键、job 级 reusable workflow。
test('flow style、带引号的键、reusable workflow 里的可变引用都抓出来', () => {
  const yaml = [
    'on: push',
    'jobs:',
    '  flow:',
    '    steps: [{ uses: foo/flow@v1 }]',
    '  quoted:',
    '    steps:',
    "      - 'uses': foo/single@v1",
    '      - "uses": foo/double@v1',
    '  reusable:',
    '    uses: org/repo/.github/workflows/ci.yml@main',
    '  inline: { runs-on: x, steps: [ { uses: foo/inline@v2 } ] }'
  ].join('\n');
  assert.deepEqual(findUnpinnedUses('ci.yml', yaml), [
    'ci.yml:4 -> foo/flow@v1',
    'ci.yml:7 -> foo/single@v1',
    'ci.yml:8 -> foo/double@v1',
    'ci.yml:10 -> org/repo/.github/workflows/ci.yml@main',
    'ci.yml:11 -> foo/inline@v2'
  ]);
});

test('composite action 的 runs.steps 与 docker action 的 runs.image 一并检查', () => {
  const composite = ['runs:', '  using: composite', '  steps:', '    - uses: foo/bar@v1', `    - uses: ${PINNED}`].join(
    '\n'
  );
  assert.deepEqual(findUnpinnedUses('actions/x/action.yml', composite), ['actions/x/action.yml:4 -> foo/bar@v1']);
  const docker = image => `runs:\n  using: docker\n  image: ${image}\n`;
  assert.deepEqual(findUnpinnedUses('action.yml', docker('docker://alpine:3.20')), [
    'action.yml:3 -> docker://alpine:3.20'
  ]);
  assert.deepEqual(findUnpinnedUses('action.yml', docker(`docker://alpine@${DIGEST}`)), []);
  assert.deepEqual(findUnpinnedUses('action.yml', docker('Dockerfile')), []);
  assert.deepEqual(findUnpinnedUses('action.yml', 'runs:\n  using: node24\n  main: index.js\n'), []);
});

// 审计不展开别名：锚点若定义在不检查的位置（比如 strategy.matrix），`steps: *x`、`- *x` 就能把可变引用带进来。
// workflow 与 action 里一律禁止锚点和别名，遇到直接报错。
test('YAML 别名直接报错，不静默跳过', () => {
  const matrix = ['    strategy:', '      matrix:', '        s: &x', '          - uses: foo/bar@v1'];
  assert.throws(
    () => findUnpinnedUses('ci.yml', ['on: push', 'jobs:', '  a:', ...matrix, '    steps: *x'].join('\n')),
    /ci\.yml:8 .*别名/
  );
  assert.throws(
    () =>
      findUnpinnedUses(
        'ci.yml',
        [
          'on: push',
          'jobs:',
          '  a:',
          '    strategy:',
          '      matrix:',
          '        s: &y { uses: foo/bar@v1 }',
          '    steps:',
          '      - *y'
        ].join('\n')
      ),
    /ci\.yml:8 .*别名/
  );
});

// job 的容器与服务镜像以 job 的 secrets 和 token 运行，风险和 docker:// 一样：必须钉 @sha256 digest。
test('jobs.*.container（字符串或 image）与 jobs.*.services.*.image 必须钉 @sha256', () => {
  const yaml = [
    'on: push',
    'jobs:',
    '  a:',
    '    container: node:24',
    '    services:',
    '      db:',
    '        image: postgres:18',
    '      cache:',
    `        image: redis@${DIGEST}`,
    '  b:',
    '    container:',
    '      image: ghcr.io/org/img:latest',
    '  c:',
    `    container: { image: "node@${DIGEST}" }`,
    `    services: { s: { image: 'ghcr.io/org/s@sha256:${'b'.repeat(64)}' } }`
  ].join('\n');
  assert.deepEqual(findUnpinnedUses('ci.yml', yaml), [
    'ci.yml:4 -> node:24',
    'ci.yml:7 -> postgres:18',
    'ci.yml:12 -> ghcr.io/org/img:latest'
  ]);
});

// 表达式在审计时求不出值，看不出最终是不是钉住的镜像：不放行，直接报出来。
test('容器镜像写成表达式也报出来', () => {
  assert.deepEqual(findUnpinnedUses('ci.yml', 'on: push\njobs:\n  a:\n    container: ${{ matrix.image }}\n'), [
    'ci.yml:4 -> ${{ matrix.image }}'
  ]);
});

test('解析失败或结构不对直接抛错，不报通过（fail closed）', () => {
  assert.throws(() => findUnpinnedUses('ci.yml', 'jobs: [\n'), /YAML/);
  assert.throws(() => findUnpinnedUses('ci.yml', 'name: x\n'), /既不是 workflow 也不是 action/);
  assert.throws(() => findUnpinnedUses('ci.yml', 'jobs:\n  a:\n    steps: oops\n'), /steps/);
  assert.throws(() => findUnpinnedUses('ci.yml', 'jobs:\n  a:\n    steps:\n      - uses: [a]\n'), /uses/);
  assert.throws(() => findUnpinnedUses('action.yml', 'runs:\n  using: composite\n'), /steps/);
});

// workflow 只能放在 .github/workflows/ 顶层，action 的文件名固定是 action.yml / action.yaml；
// dependabot.yml、issue 表单这类 YAML 不是 workflow，不扫。
test('只扫 workflows/*.yml 与 action.yml，别的 YAML 不扫', async () => {
  const github = await mkdtemp(path.join(tmpdir(), 'action-pins-'));
  const files = {
    'workflows/ci.yml': steps('      - uses: foo/bar@v1'),
    'workflows/nested/x.yml': steps('      - uses: foo/nested@v1'),
    'actions/x/action.yaml': 'runs:\n  using: composite\n  steps:\n    - uses: foo/action@v1\n',
    'dependabot.yml': 'version: 2\nupdates: []\n',
    'ISSUE_TEMPLATE/bug.yml': 'name: Bug\nbody: []\n'
  };
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.join(github, path.dirname(file)), { recursive: true });
    await writeFile(path.join(github, file), content);
  }
  assert.deepEqual(await auditGithubDir(github), [
    'actions/x/action.yaml:4 -> foo/action@v1',
    'workflows/ci.yml:5 -> foo/bar@v1'
  ]);
});

// 复合 action（.github/actions/*/action.yml）里也 `uses:` 第三方 action，
// 只扫 workflows/ 会漏掉半个供应链面，所以审计入口取整个 .github。
test('仓库现状：.github 下全部 workflow 与复合 action 通过（回归护栏）', async () => {
  const githubDir = path.resolve(import.meta.dirname, '../../.github');

  assert.deepEqual(await auditGithubDir(githubDir), []);
});

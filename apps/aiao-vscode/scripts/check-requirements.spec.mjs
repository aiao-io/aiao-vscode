// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkRequirementLinks, REQUIREMENT_ROOTS } from './check-requirements.mjs';

const SHA = '3e75ddd35af44a056dc4794555642fde17c15e35';

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), 'vscode-requirements-'));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

test('相对链接指向不存在的文件即报错，存在的文件与目录通过', async () => {
  const root = await fixture({
    'docs/a.md': '[有](b.md) [目录](sub/) [锚点](b.md#标题) [缺](missing.md) [本页](#x)',
    'docs/b.md': '# 标题',
    'docs/sub/c.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), ['docs/a.md: 链接目标不存在 → missing.md']);
});

test('aiao-io/rxdb 的文件链接必须钉 40 位提交 SHA；仓库首页、issue 与 PR 不受限', async () => {
  const root = await fixture({
    'docs/a.md': [
      `[钉住](https://github.com/aiao-io/rxdb/blob/${SHA}/requirements/README.md)`,
      `[目录](https://github.com/aiao-io/rxdb/tree/${SHA}/requirements)`,
      '[分支](https://github.com/aiao-io/rxdb/blob/main/requirements/README.md)',
      '[短 SHA](https://github.com/aiao-io/rxdb/tree/3e75ddd35/requirements)',
      '[首页](https://github.com/aiao-io/rxdb) [issue](https://github.com/aiao-io/rxdb/issues/1)'
    ].join('\n')
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/a.md: aiao-io/rxdb 链接没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/blob/main/requirements/README.md',
    'docs/a.md: aiao-io/rxdb 链接没有钉 40 位提交 SHA → https://github.com/aiao-io/rxdb/tree/3e75ddd35/requirements'
  ]);
});

test('模板里的占位链接（<…>、XXX、*、...）不当真；模板里的其它链接照常检查', async () => {
  const root = await fixture({
    'docs/epics/epic.template.md':
      '[故事](../stories/<domain>/VSCODE-US-XXX-*.md) [文档](...) [约定](../CONVENTIONS.md) [缺](../gone.md)',
    'docs/CONVENTIONS.md': ''
  });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), [
    'docs/epics/epic.template.md: 链接目标不存在 → ../gone.md'
  ]);
});

test('代码块里的链接不检查', async () => {
  const root = await fixture({ 'docs/a.md': '```md\n[缺](missing.md)\n```\n`[行内](missing.md)`' });
  assert.deepEqual(await checkRequirementLinks(root, ['docs']), []);
});

test('仓库现状：两处需求根目录全部通过（回归护栏）', async () => {
  const root = join(import.meta.dirname, '../../..');
  assert.deepEqual(REQUIREMENT_ROOTS, ['apps/aiao-vscode/requirements', 'requirements']);
  assert.deepEqual(await checkRequirementLinks(root, REQUIREMENT_ROOTS), []);
});

// 通过 pnpm nx run aiao-vscode:scripts-test 运行。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { patchWebviewPre } from './webview-pre-patch.mjs';

// view-common 是 views-service-override 的依赖，pnpm 把它放在同一个 node_modules/@codingame 下
const views = await realpath(
  join(import.meta.dirname, '../node_modules/@codingame/monaco-vscode-views-service-override')
);
const upstream = await readFile(
  join(
    views,
    '../monaco-vscode-view-common-service-override/service-override/viewCommon/vs/workbench/contrib/webview/browser/pre/index.html'
  ),
  'utf8'
);

test('webview 就绪前一直等到本页由它自己的 Service Worker 控制', () => {
  const patched = patchWebviewPre(upstream);
  assert.notEqual(patched, upstream);
  // 工作台的 ngsw（作用域 /）先控制本页时，原逻辑把它当成「上次的 webview SW」，不等 controllerchange 就判定就绪
  assert.match(patched, /while \(!ownController\(\)\)/);
  assert.match(patched, /new URL\(swPath, location\.href\)\.pathname/);
  assert.match(patched, /registration\.installing \|\| registration\.waiting/);
});

test('CSP 里内联脚本的哈希换成补丁后脚本的哈希', () => {
  const patched = patchWebviewPre(upstream);
  const script = /<script[^>]*>([\s\S]*?)<\/script>/.exec(patched)[1];
  const digest = createHash('sha256').update(script).digest('base64');
  assert.match(patched, new RegExp(`script-src 'sha256-${digest.replace(/[+/=]/g, '\\$&')}'`));
  assert.doesNotMatch(patched, /MqcFDXQaSQulsIrNF\+osVNwYvOyu\/V7bi\+J2nAfOR6Q=/);
});

test('上游这段逻辑变了就直接报错，不静默跳过补丁', () => {
  assert.throws(() => patchWebviewPre('<html></html>'), /webview pre\/index\.html/);
});

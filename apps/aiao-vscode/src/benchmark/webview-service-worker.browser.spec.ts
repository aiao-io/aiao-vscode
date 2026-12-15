import { readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Frame } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patchWebviewPre } from '../../scripts/webview-pre-patch.mjs';

/*
 * 生产构建里工作台的 ngsw（作用域 /）会先控制第一次加载的 webview 页（pre/index.html）。webview 宣布就绪后，
 * 宿主回给资源请求的 did-load-resource 由 pre 页发给 navigator.serviceWorker.controller；那时 controller 若还是 ngsw，
 * 消息就丢了，webview SW 等满 30 秒回 408，预览里的图片、样式加载失败（见 scripts/webview-pre-patch.mjs）。
 *
 * 这里用最小宿主复现：根作用域的假 ngsw 先控制页面，webview SW 的 clients.claim() 推迟 3 秒（模拟负载下的慢激活），
 * 宿主发 content 等 pre 页建出 pending-frame（即 workerReady 已就绪），再发 did-load-resource，看消息落到哪个 SW。
 */

const PRE = 'service-override/viewCommon/vs/workbench/contrib/webview/browser/pre';
const CLAIM = 'event.waitUntil(sw.clients.claim()); // Become available to all pages';
const SLOW_CLAIM =
  'event.waitUntil(new Promise(done => setTimeout(done, 3000)).then(() => sw.clients.claim())); // 测试：推迟接管';

const ROOT_SW = `self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
const received = [];
self.addEventListener('message', event => {
  if (event.data?.channel === 'query') event.ports[0].postMessage(received);
  else received.push(event.data?.channel);
});`;

const HOST = `<!doctype html><html><body><script type="module">
const variant = new URLSearchParams(location.search).get('variant');
await navigator.serviceWorker.register('/ngsw-worker.js');
if (!navigator.serviceWorker.controller)
  await new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
const params = new URLSearchParams({
  id: 'webview-1', origin: crypto.randomUUID(), swVersion: '6', extensionId: 'test.markdown', platform: 'browser',
  'vscode-resource-base-authority': 'vscode-resource.vscode-cdn.net', parentOrigin: location.origin,
  serviceWorkerUri: location.origin + '/' + variant + '/service-worker.js', fakeHtmlUri: location.origin + '/' + variant + '/fake.html'
});
window.addEventListener('message', event => {
  if (event.data?.channel === 'webview-ready') window.webviewPort = event.ports[0];
});
const frame = document.createElement('iframe');
frame.src = '/' + variant + '/index.html?' + params;
document.body.append(frame);
window.rootReceived = () => new Promise(done => {
  const channel = new MessageChannel();
  channel.port1.onmessage = event => done(event.data);
  navigator.serviceWorker.controller.postMessage({ channel: 'query' }, [channel.port2]);
});
</script></body></html>`;

let browser: Browser;
let origin = '';
const close: (() => Promise<void>)[] = [];

beforeAll(async () => {
  const views = await realpath(
    resolve(import.meta.dirname, '../../node_modules/@codingame/monaco-vscode-views-service-override')
  );
  const pre = join(views, '../monaco-vscode-view-common-service-override', PRE);
  const upstream = await readFile(join(pre, 'index.html'), 'utf8');
  const worker = await readFile(join(pre, 'service-worker.js'), 'utf8');
  if (worker.split(CLAIM).length !== 2) throw new Error('webview service-worker.js 的接管逻辑与测试假设不符');
  const files: Record<string, [string, string]> = {
    '/host.html': ['text/html', HOST],
    '/ngsw-worker.js': ['text/javascript', ROOT_SW],
    '/upstream/index.html': ['text/html', upstream],
    '/patched/index.html': ['text/html', patchWebviewPre(upstream)],
    '/upstream/service-worker.js': ['text/javascript', worker.replace(CLAIM, SLOW_CLAIM)],
    '/patched/service-worker.js': ['text/javascript', worker.replace(CLAIM, SLOW_CLAIM)],
    '/upstream/fake.html': ['text/html', await readFile(join(pre, 'fake.html'), 'utf8')],
    '/patched/fake.html': ['text/html', await readFile(join(pre, 'fake.html'), 'utf8')]
  };
  const server = createServer((request, response) => {
    const file = files[new URL(request.url ?? '/', 'http://localhost').pathname];
    if (!file) return void response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': file[0], 'Cache-Control': 'no-store' }).end(file[1]);
  });
  await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('未分配测试服务器端口');
  origin = `http://127.0.0.1:${address.port}`;
  close.push(() => new Promise<void>(done => server.close(() => done())));
  browser = await chromium.launch();
  close.push(() => browser.close());
});

afterAll(async () => {
  for (const dispose of close.reverse()) await dispose();
});

/** 走完「ngsw 控制 → webview 就绪 → 宿主回 did-load-resource」，返回就绪时 pre 页的 controller 与假 ngsw 收到的消息。 */
async function deliverResource(variant: 'upstream' | 'patched') {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/host.html?variant=${variant}`);
    await page.waitForFunction(() => 'webviewPort' in window, null, { timeout: 15_000 });
    const pre = page.frames().find(frame => frame.url().includes(`/${variant}/index.html`)) as Frame;
    expect(await pre.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(`${origin}/ngsw-worker.js`);
    await page.evaluate(() => {
      const port = (window as unknown as { webviewPort: MessagePort }).webviewPort;
      port.postMessage({
        channel: 'content',
        args: { contents: '<p>webview</p>', title: 'webview', options: { allowScripts: false }, state: undefined }
      });
    });
    // 内容 iframe 是 content 处理在 await workerReady 之后建的（先叫 pending-frame，加载完改名 active-frame）：
    // 它出现即 webview 已宣布就绪
    await pre.waitForSelector('#pending-frame, #active-frame', { state: 'attached', timeout: 15_000 });
    const controller = await pre.evaluate(() => {
      const script = navigator.serviceWorker.controller?.scriptURL;
      return script ? new URL(script).pathname : undefined;
    });
    await page.evaluate(() => {
      const port = (window as unknown as { webviewPort: MessagePort }).webviewPort;
      port.postMessage({ channel: 'did-load-resource', args: { id: 1, status: 404, path: '/missing', origin: '' } });
    });
    // 假 ngsw 收消息与查询来自不同客户端，顺序不保证：给 pre 页的消息留一点投递时间再查
    await page.waitForTimeout(500);
    const rootReceived = await page.evaluate(() =>
      (window as unknown as { rootReceived: () => Promise<string[]> }).rootReceived()
    );
    return { controller, rootReceived };
  } finally {
    await context.close();
  }
}

describe('ngsw 先控制 webview 页时', () => {
  it('上游 pre/index.html 在 webview SW 接管前就宣布就绪，did-load-resource 落到 ngsw（复现缺陷）', async () => {
    const result = await deliverResource('upstream');
    expect(result.controller).toBe('/ngsw-worker.js');
    expect(result.rootReceived).toContain('did-load-resource');
  });

  it('打过补丁的 pre/index.html 等 webview 自己的 SW 接管后才就绪，资源消息不会落到 ngsw', async () => {
    const result = await deliverResource('patched');
    expect(result.controller).toBe('/patched/service-worker.js');
    expect(result.rootReceived).not.toContain('did-load-resource');
  });
});

import { createHash } from 'node:crypto';

// VS Code webview 的 pre/index.html 假设本页的 controller 只可能是 webview 自己的 Service Worker（上次加载留下的）。
// 生产构建里工作台的 ngsw 作用域是 /：webview 页第一次加载时还没有自己的 SW，于是由 ngsw 控制；原逻辑看到「已有 controller」
// 就只 update() 不等 controllerchange，webview SW 还没 clients.claim() 时 did-load-resource 等消息就发给了 ngsw，
// 资源请求 30 秒后 408，预览里的图片、样式加载失败。补丁让就绪判定一直等到 controller 是 webview 自己的 SW。

const UPSTREAM = `					// If a new worker was found, wait for it to take control via skipWaiting() + clients.claim() in the SW.
					if (
						// New worker
						registration.installing || registration.waiting
						// First ever load
						|| !navigator.serviceWorker.controller
					) {
						await new Promise(r => {
							navigator.serviceWorker.addEventListener('controllerchange', r, { once: true });
						});
					}`;

const PATCHED = `					// aiao-vscode：工作台的 ngsw（作用域 /）可能先控制本页，只有 controller 是本页自己的 SW 时才算就绪
					const ownController = () =>
						!!navigator.serviceWorker.controller
						&& new URL(navigator.serviceWorker.controller.scriptURL).pathname === new URL(swPath, location.href).pathname;
					const controllerChange = () => new Promise(r => {
						navigator.serviceWorker.addEventListener('controllerchange', r, { once: true });
					});
					// If a new worker was found, wait for it to take control via skipWaiting() + clients.claim() in the SW.
					if (registration.installing || registration.waiting) {
						await controllerChange();
					}
					while (!ownController()) {
						await controllerChange();
					}`;

/**
 * 给 webview 的 pre/index.html 打补丁；上游这段逻辑变了就报错，由人重新核对，不静默跳过。
 * @param {string} html 上游 index.html
 * @returns {string}
 */
export function patchWebviewPre(html) {
  if (html.split(UPSTREAM).length !== 2)
    throw new Error('webview pre/index.html 的 Service Worker 就绪逻辑与预期不符，需要重新核对 webview-pre-patch.mjs');
  // 页面 CSP 用内联脚本的 sha256 放行脚本：改了脚本就必须换成新脚本的哈希，否则整页脚本被拦
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
  if (scripts.length !== 1) throw new Error(`webview pre/index.html 应只有一个内联脚本，实际 ${scripts.length} 个`);
  const source = scripts[0][1];
  const before = `'sha256-${hash(source)}'`;
  if (html.split(before).length !== 2)
    throw new Error('webview pre/index.html 的 CSP 与内联脚本的哈希对不上，需要重新核对');
  const patched = source.replace(UPSTREAM, PATCHED);
  return html.replace(source, patched).replace(before, `'sha256-${hash(patched)}'`);
}

const hash = text => createHash('sha256').update(text).digest('base64');

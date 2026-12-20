import { createContainer, getServerBridge, ViteDevServer } from 'almostnode';

export async function probe() {
  const { npm, vfs } = createContainer();
  await npm.install('is-number@7.0.0');
  if (!vfs.existsSync('/node_modules/is-number/index.js')) throw new Error('npm 未写入 is-number');
  vfs.writeFileSync('/index.html', '<h1>almostnode-vite</h1>');
  const server = new ViteDevServer(vfs, { port: 5173 });
  const bridge = getServerBridge();
  await bridge.initServiceWorker();
  server.start();
  bridge.registerServer(server, 5173);
  try {
    const response = await fetch('/__virtual__/5173/');
    if (!response.ok || !(await response.text()).includes('<h1>almostnode-vite</h1>'))
      throw new Error('Vite 预览内容不匹配，HTTP ' + response.status);
  } finally {
    server.stop();
    bridge.unregisterServer(5173);
  }
}

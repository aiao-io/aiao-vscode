import { use } from 'burrow/src/contract/registry.ts';
import { initToolchain, run } from 'burrow/src/toolchain/index.ts';
import { initVfs, vfsReady } from 'burrow/src/vfs/index.ts';

export async function probe() {
  initVfs();
  await vfsReady();
  await initToolchain();
  const entry = '/home/user/probe.ts';
  await use('vfs').writeFile(
    entry,
    'const port: number = 3000; Bun.serve({port, fetch: () => new Response("burrow-serve")});'
  );
  const session = await run(entry);
  try {
    const deadline = performance.now() + 15000;
    while (!session.hasServer()) {
      if (performance.now() > deadline) throw new Error('Bun.serve 未启动');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const response = await fetch('/preview/3000/');
    if (!response.ok || (await response.text()) !== 'burrow-serve')
      throw new Error('Bun.serve 预览内容不匹配，HTTP ' + response.status);
  } finally {
    session.stop();
  }
}

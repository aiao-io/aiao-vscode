// US-409 D. Probe upstream browser builds in fresh cross-origin frames. No user files or deployment changes.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import sources from './runtime-smoke/sources.json' with { type: 'json' };
import { verifyOptions } from './verify-options.mjs';

const { url, reportDirectory } = verifyOptions();
const { origin, hostname } = new URL(url);
assert.ok(['localhost', '127.0.0.1'].includes(hostname), '冒烟只连接本地工作台');
const execute = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), 'aiao-runtime-'));
const source = name => join(root, name);
async function unpack([name, [url, digest]]) {
  const archive = source(name.replaceAll('/', '_') + '.tgz');
  await execute('curl', [
    '--proto',
    '=https',
    '--fail',
    '--silent',
    '--show-error',
    '--retry',
    '2',
    '--max-time',
    '90',
    '-o',
    archive,
    url
  ]);
  assert.equal(
    createHash('sha512')
      .update(await readFile(archive))
      .digest('base64'),
    digest,
    name + ' 校验失败'
  );
  await mkdir(source(name), { recursive: true });
  await execute('tar', ['-xzf', archive, '--strip-components=1', '-C', source(name)]);
}

async function host(runtime) {
  const burrow = runtime === 'burrow';
  const bundle = await build({
    entryPoints: [join(import.meta.dirname, 'runtime-smoke', runtime + '.mjs')],
    format: 'esm',
    bundle: true,
    platform: 'browser',
    write: false,
    alias: {
      almostnode: source('almostnode/dist/index.mjs'),
      burrow: source('burrow'),
      'just-bash/browser': source('bash-burrow/dist/bundle/browser.js'),
      'just-bash': source('bash-almostnode/dist/bundle/browser.js'),
      'node:zlib': source('burrow/src/ui/zlib-shim.ts'),
      pako: source('pako/dist/pako.esm.mjs'),
      'resolve.exports': source('resolve.exports/dist/index.mjs')
    },
    nodePaths: [resolve(import.meta.dirname, '../../../node_modules')]
  });
  const assets = new Map([
    [
      '/',
      [
        'text/html',
        '<!doctype html><script type="module">import {probe} from "/probe.js"; window.probe=probe;</script>'
      ]
    ],
    ['/probe.js', ['text/javascript', bundle.outputFiles[0].contents]]
  ]);
  if (burrow) {
    assets.set('/bun.wasm', ['application/wasm', await readFile(source('burrow/bun.wasm'))]);
    assets.set('/sw.js', ['text/javascript', await readFile(source('burrow/public/sw.js'))]);
  } else assets.set('/__sw__.js', ['text/javascript', await readFile(source('almostnode/dist/__sw__.js'))]);
  const server = createServer((req, res) => {
    const asset = assets.get(new URL(req.url, 'http://localhost').pathname);
    if (!asset) return res.writeHead(404).end();
    res
      .writeHead(200, {
        'Content-Type': asset[0],
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
        'Content-Security-Policy': 'frame-ancestors ' + origin
      })
      .end(asset[1]);
  });
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  return server;
}

async function measure(browser, runtime, server, round) {
  const page = await browser.newPage();
  const result = { runtime, round, loadavg: loadavg()[0], errors: [] };
  page.on('console', msg => {
    if (msg.type() === 'error') console.warn(runtime, msg.text().slice(0, 220));
  });
  page.on('requestfailed', request => console.warn(runtime, request.url().slice(0, 160), request.failure()?.errorText));
  page.on('pageerror', error => result.errors.push(error.message));
  try {
    await page.goto(url);
    await page.getByRole('region', { name: '浏览器开发工作台' }).waitFor();
    const src = 'http://' + hostname + ':' + server.address().port + '/';
    const start = performance.now();
    const loaded = page.waitForEvent('framenavigated', { predicate: frame => frame.url() === src, timeout: 15000 });
    await page.evaluate(src => {
      const frame = document.createElement('iframe');
      frame.allow = 'cross-origin-isolated';
      frame.style.cssText = 'position:fixed;inset:0;z-index:9999';
      frame.src = src;
      document.body.append(frame);
    }, src);
    const frame = await loaded;
    await frame.waitForFunction(() => typeof window.probe === 'function', null, { polling: 100, timeout: 15000 });
    await frame.evaluate(() => {
      try {
        void parent.localStorage;
      } catch (error) {
        if (error.name === 'SecurityError') {
          window.probe().then(
            () => {
              window.done = true;
            },
            error => {
              window.failure = String(error);
            }
          );
          return;
        }
      }
      throw new Error('运行时能读取工作台存储');
    });
    await frame.waitForFunction(() => window.done || window.failure, null, { polling: 100, timeout: 60000 });
    const failure = await frame.evaluate(() => window.failure);
    if (failure) throw new Error(failure);
    result.elapsedMs = Math.round(performance.now() - start);
    result.worker = await frame.evaluate(() => new URL(navigator.serviceWorker.controller.scriptURL).pathname);
    assert.equal(result.worker, runtime === 'burrow' ? '/sw.js' : '/__sw__.js');
  } catch (error) {
    result.errors.push(error.message);
  } finally {
    await page.close();
  }
  return result;
}

const report = { sources, startedAt: new Date().toISOString(), cells: [] };
const servers = new Map();
let browser;
try {
  const sourcesReady = await Promise.allSettled(Object.entries(sources).map(unpack));
  for (const result of sourcesReady) if (result.status === 'rejected') throw result.reason;
  for (const name of ['almostnode', 'burrow']) servers.set(name, await host(name));
  browser = await chromium.launch();
  report.browser = browser.version();
  for (let round = 1; round <= 3; round++)
    for (const [name, server] of servers) {
      const cell = await measure(browser, name, server, round);
      console.log(JSON.stringify(cell));
      report.cells.push(cell);
    }
  await mkdir(reportDirectory, { recursive: true });
  await writeFile(
    join(reportDirectory, 'browser-workbench-runtime-smoke.json'),
    JSON.stringify(report, null, 2) + '\n'
  );
  if (report.cells.some(cell => cell.errors.length)) process.exitCode = 1;
} finally {
  await browser?.close();
  for (const server of servers.values()) server.close();
  await rm(root, { recursive: true, force: true });
}

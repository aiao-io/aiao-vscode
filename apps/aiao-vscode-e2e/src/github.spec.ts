import { expect, test, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const fixtureToken = 'workbench-fixture-only';
const label = 'docs/note.md';
const revision = 'a'.repeat(40);
const pushed = 'b'.repeat(40);

async function github(page: Page) {
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const reads: string[] = [];
  const unexpected: string[] = [];
  let head = revision;
  let expired = false;
  let isPrivate = true;
  let name = 'sample';
  let leaked = false;
  page.on('request', request => {
    if (
      request.url().includes(fixtureToken) ||
      (request.headers()['authorization']?.includes(fixtureToken) &&
        new URL(request.url()).origin !== 'https://api.github.com')
    )
      leaked = true;
  });
  page.on('console', message => {
    if (message.text().includes(fixtureToken)) leaked = true;
  });
  await page.route('https://api.github.com/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = decodeURIComponent(url.pathname).replace(/^\/repos\/octo\/[\w.-]+/, '');
    const answer = (json: unknown) => route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } });
    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET,POST,PATCH',
          'access-control-allow-headers': 'authorization,x-github-api-version,content-type'
        }
      });
    if (req.method() !== 'GET') {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (path === '/git/trees' && name === 'sample' && !expired) {
        expired = true;
        return route.fulfill({
          status: 401,
          json: { message: 'Expired' },
          headers: { 'access-control-allow-origin': '*' }
        });
      }
      writes.push({ path, body });
      if (req.headers()['authorization'] !== 'Bearer ' + fixtureToken) unexpected.push('未认证写入 ' + path);
      if (path === '/user/repos') {
        name = String(body['name']);
        isPrivate = body['private'] === true;
        return answer({ full_name: 'octo/' + name, private: isPrivate });
      }
      if (path === '/git/trees') return answer({ sha: 'uploaded' });
      if (path === '/git/commits') return answer({ sha: pushed });
      if (path === '/git/blobs') return answer({ sha: 'blob' });
      if (path === '/git/refs/heads/trunk') head = pushed;
      if (path.startsWith('/git/refs')) return answer({ ref: body['ref'] });
    } else {
      reads.push(path);
      if (path === '/user') return answer({ login: 'octo', avatar_url: null });
      if (!path) return answer({ owner: { login: 'octo' }, default_branch: 'trunk', private: isPrivate });
      if (path === '/branches')
        return answer([
          { name: 'other', commit: { sha: revision } },
          { name: 'trunk', commit: { sha: head } }
        ]);
      if (path.startsWith('/branches/')) return answer({ commit: { sha: path.endsWith('/trunk') ? head : revision } });
      if (path === '/commits')
        return answer([{ sha: head, commit: { message: head === revision ? 'seed' : 'change note' } }]);
      if (path.startsWith('/commits/'))
        return answer({ sha: revision, parents: [], commit: { tree: { sha: 'base' }, message: 'seed' } });
      if (path === '/git/trees/base') {
        const paths =
          name === 'sample' ?
            ['src/main.ts', label, ...Array.from({ length: 20 }, (_, i) => 'docs/extra-' + i + '.txt')]
          : ['README.md'];
        return answer({ tree: paths.map(path => ({ type: 'blob', mode: '100644', path, sha: 'blob-' + path })) });
      }
      if (path.startsWith('/contents/'))
        return answer({ encoding: 'base64', content: btoa(path.endsWith(label) ? 'before' : 'export const n=1;') });
    }
    unexpected.push(req.method() + ' ' + path);
    return route.fulfill({ status: 404, json: { message: 'unexpected request' } });
  });
  await page.goto('/');
  await page.locator('[data-welcome-action="github-login"]').click();
  const dialog = page.locator('dialog.wb-github-login');
  await authenticate(dialog);
  async function authenticate(dialog: ReturnType<Page['locator']>) {
    await dialog.locator('input[type=password]').fill(fixtureToken);
    await dialog.getByRole('button', { name: '登录', exact: true }).click();
    await expect(dialog.locator('.wb-github-account-name')).toHaveText('octo');
    await dialog.getByRole('button', { name: '关闭' }).click();
  }
  return {
    reauthenticate: () => authenticate(dialog),
    writes,
    reads,
    verify: () => {
      expect(unexpected).toEqual([]);
      expect(leaked).toBe(false);
    }
  };
}

async function storedSession(page: Page) {
  return page.evaluate(async () => {
    return new Promise<unknown>((resolve, reject) => {
      const req = indexedDB.open('aiao-vscode-github-auth');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const read = db.transaction('sessions').objectStore('sessions').get('session');
        read.onerror = () => reject(read.error);
        read.onsuccess = () => {
          db.close();
          resolve(read.result ?? null);
        };
      };
    });
  });
}

test.describe('GitHub 工作台', () => {
  test.use({ serviceWorkers: 'block' });
  test('OAuth 弹窗取消后可重试，回调同步主窗口账号，登出撤销会话', async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    let attempts = 0;
    let exchanges = 0;
    let revoked = false;
    // 只模拟外部授权页与 Pages Functions，回调页和跨窗口会话均使用生产代码。
    await context.route('https://github.com/login/oauth/authorize**', async route => {
      const auth = new URL(route.request().url());
      const state = auth.searchParams.get('state')!;
      const destination = new URL(state);
      expect(destination.origin).toBe(origin);
      expect(destination.pathname).toBe('/github-callback');
      expect(auth.searchParams.get('redirect_uri')).toBe(origin + '/redirect');
      expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
      expect(auth.searchParams.get('scope')).toBe('repo workflow user:email read:user');
      destination.searchParams.set('state', state);
      if (++attempts === 1) destination.searchParams.set('error', 'access_denied');
      else destination.searchParams.set('code', 'test-code');
      await route.fulfill({ status: 302, headers: { location: destination.href } });
    });
    await context.route(origin + '/api/github-token', async route => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({ json: { clientId: 'fixture-only' } });
      expect(request.postDataJSON()).toEqual({
        code: 'test-code',
        code_verifier: expect.stringMatching(/^[a-f0-9]{64}$/),
        redirect_uri: origin + '/redirect'
      });
      exchanges++;
      if (exchanges === 1) return route.fulfill({ status: 502, body: 'exchange failed' });
      return route.fulfill({ json: { access_token: fixtureToken } });
    });
    await context.route(origin + '/api/github-token/delete', async route => {
      revoked = route.request().method() === 'POST' && route.request().postDataJSON().token === fixtureToken;
      await route.fulfill({ status: 204 });
    });
    await context.route('https://api.github.com/user', async route => {
      const headers = {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET,OPTIONS',
        'access-control-allow-headers': 'authorization,x-github-api-version,content-type'
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      expect(route.request().headers()['authorization']).toBe('Bearer ' + fixtureToken);
      return route.fulfill({ json: { login: 'octo', avatar_url: null }, headers });
    });
    await page.goto('/');
    await page.locator('[data-welcome-action="github-login"]').click();
    const dialog = page.locator('dialog.wb-github-login');
    const oauth = dialog.getByRole('button', { name: '使用 GitHub 账号登录' });
    await oauth.click();
    await expect(dialog.getByRole('alert')).toContainText('已取消 GitHub 授权', { timeout: 15000 });
    await expect(dialog.locator('input[type=password]')).toBeVisible();
    expect(exchanges).toBe(0);
    await oauth.click();
    await expect(dialog.getByRole('alert')).toContainText('GitHub 授权失败', { timeout: 15000 });
    await expect(dialog.locator('input[type=password]')).toBeVisible();
    await oauth.click();
    await expect(dialog.locator('.wb-github-account-name')).toHaveText('octo', { timeout: 15000 });
    expect(exchanges).toBe(2);
    const account = page.locator('[data-action=github-account]');
    await expect(account).toHaveAttribute('title', '已登录 octo');
    await dialog.getByRole('button', { name: '登出', exact: true }).click();
    await expect(account).toHaveAttribute('title', '登录 GitHub');
    expect(revoked).toBe(true);
    expect(await storedSession(page)).toBeNull();
  });
  test('登录、按需打开、编辑、保存重载、暂存推送、从其他分支新建和登出', async ({ page }) => {
    const api = await github(page);
    await page.locator('[data-welcome-action=open-github]').click();
    const repo = page.locator('dialog.wb-github-dialog');
    await repo.locator('input').fill('octo/sample');
    await repo.locator('.wb-github-item').click();
    const dialog = page.locator('dialog.wb-github-action');
    await expect(dialog.locator('option').first()).toHaveText('trunk（默认）');
    await dialog.getByRole('button', { name: '打开分支' }).click();
    const branch = page.locator('[data-slot=branch-name]');
    await expect(branch).toHaveText('trunk');
    await page
      .locator('.wb-file')
      .and(page.getByTitle(label, { exact: true }))
      .click();
    const editor = page.locator('[data-editor-path="' + label + '"]').getByRole('textbox', { name: '项目源码' });
    await expect(editor).toContainText('before');
    expect(api.reads.filter(path => path.startsWith('/contents/'))).toEqual([
      '/contents/src/main.ts',
      '/contents/' + label
    ]);
    await editor.focus();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText('after');
    const dirty = page.locator('[data-editor-tab-path="' + label + '"] .wb-dirty-marker');
    await expect(dirty).toBeVisible();
    await page.keyboard.press('ControlOrMeta+s');
    await expect(dirty).toBeHidden();
    await page.reload();
    await expect(branch).toHaveText('trunk');
    await page
      .locator('.wb-file')
      .and(page.getByTitle(label, { exact: true }))
      .click();
    await expect(editor).toContainText('after');
    expect(api.writes).toEqual([]);
    await page.locator('[data-action=git]').click();
    const scm = page.locator('[data-slot=scm]');
    await scm.getByRole('button', { name: '暂存所有更改' }).click();
    await scm.getByRole('textbox', { name: '提交说明' }).fill('change note');
    await scm.getByRole('button', { name: '提交并推送', exact: true }).click();
    await api.reauthenticate();
    await expect(scm.locator('.wb-scm-empty')).toBeVisible();
    expect(api.writes).toEqual([
      {
        path: '/git/trees',
        body: { base_tree: 'base', tree: [{ path: label, content: 'after', mode: '100644', type: 'blob' }] }
      },
      { path: '/git/commits', body: { message: 'change note', parents: [revision], tree: 'uploaded' } },
      { path: '/git/refs/heads/trunk', body: { sha: pushed } }
    ]);
    await page.locator('[data-action=workspace]').click();
    await page.getByRole('menuitem', { name: /切换或新建 GitHub 分支/ }).click();
    await dialog.locator('select').selectOption('other');
    await dialog.locator('input').fill('topic/new');
    await dialog.getByRole('button', { name: '打开分支' }).click();
    await expect(branch).toHaveText('topic/new');
    expect(api.writes.at(-1)).toEqual({ path: '/git/refs', body: { ref: 'refs/heads/topic/new', sha: revision } });
    const account = page.locator('[data-action=github-account]');
    await account.click();
    await page.getByRole('menuitem', { name: /登出 GitHub/ }).click();
    await expect(account).toHaveAttribute('title', '登录 GitHub');
    expect(await storedSession(page)).toBeNull();
    api.verify();
  });

  for (const isPrivate of [true, false])
    test('发布本地快照到' + (isPrivate ? '私有' : '公开') + '仓库', async ({ page, browser }) => {
      const start = Date.now();
      const api = await github(page);
      await page.getByRole('button', { name: '初始化 Demo 项目', exact: true }).click();
      const create = page.getByRole('dialog', { name: '新建项目' });
      await create.getByRole('textbox', { name: '项目名称' }).fill('notes');
      await create.locator('input[value=vanilla]').check();
      await create.getByRole('button', { name: '创建项目' }).click();
      const workspace = page.locator('[data-slot=workspace-label]');
      await expect(workspace).toHaveText('notes');
      const session = await storedSession(page);
      expect(session).toEqual(expect.any(String));
      expect(session).not.toContain(fixtureToken);
      const preview = page.frameLocator('iframe[title="项目隔离预览"]');
      const heading = preview.getByRole('heading', { name: '本地 TypeScript 模板' });
      await expect(heading).toBeVisible({ timeout: 20000 });
      expect(
        await heading.evaluate(() => {
          try {
            void window.parent.localStorage;
            return false;
          } catch (error) {
            return error instanceof DOMException && error.name === 'SecurityError';
          }
        })
      ).toBe(true);
      await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
        'content',
        "connect-src 'self' https://api.github.com"
      );
      await page.locator('[data-action=workspace]').click();
      await page.getByRole('menuitem', { name: /发布到 GitHub/ }).click();
      const dialog = page.locator('dialog.wb-github-action');
      const checkbox = dialog.getByRole('checkbox');
      await expect(checkbox).not.toBeChecked();
      if (!isPrivate) await checkbox.check();
      await dialog.getByRole('button', { name: '创建并上传' }).click();
      await expect.poll(() => api.writes.at(-1)?.path).toBe('/git/refs/heads/trunk');
      expect(api.writes[0]).toEqual({
        path: '/user/repos',
        body: { name: 'notes', private: isPrivate, auto_init: true }
      });
      const tree = api.writes.find(w => w.path === '/git/trees')?.body;
      expect(tree).not.toHaveProperty('base_tree');
      expect(tree?.['tree']).toContainEqual(expect.objectContaining({ path: 'src/main.ts', type: 'blob' }));
      expect(JSON.stringify(api.writes)).not.toContain(fixtureToken);
      expect(api.writes.at(-1)?.body).toEqual({ sha: pushed });
      await expect(workspace).toHaveText('notes');
      api.verify();
      const output = process.env['AIAO_VSCODE_REPORT_DIR'];
      if (output) {
        const playwright = createRequire(import.meta.url)('@playwright/test/package.json').version;
        await mkdir(output, { recursive: true });
        await writeFile(
          join(output, 'github-publish-' + (isPrivate ? 'private' : 'public') + '.json'),
          JSON.stringify(
            {
              browser: browser.version(),
              playwright,
              api: 'stub',
              isPrivate,
              elapsedMs: Date.now() - start,
              requests: api.writes.map(w => w.path)
            },
            null,
            2
          ) + '\n'
        );
      }
    });
});

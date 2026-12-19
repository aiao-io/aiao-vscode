// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { publishProject, requestBranch, requestPublish } from './github-actions.js';
import { GitHubApiError, type GitHubApi } from './github-api.js';

function service() {
  return {
    createRepository: vi.fn(async () => ({ fullName: 'user/notes' })),
    getRepository: vi.fn(async () => ({ owner: 'user', repo: 'notes', defaultBranch: 'trunk', isPrivate: true })),
    listBranches: vi.fn(async () => [
      { name: 'topic/sync', sha: 'feature' },
      { name: 'trunk', sha: 'head' }
    ]),
    getBranchSha: vi.fn(async () => 'head'),
    getCommit: vi.fn(async () => ({ sha: 'head', parents: [] as string[], treeSha: 'seed' })),
    getTreeFiles: vi.fn(async () => [{ path: 'README.md' }]),
    createBlob: vi.fn(async () => 'blob'),
    createTree: vi.fn(async () => 'tree'),
    createCommit: vi.fn(async () => 'commit'),
    updateRef: vi.fn(),
    createBranch: vi.fn()
  };
}
const asApi = (mock: ReturnType<typeof service>) => mock as unknown as GitHubApi;

describe('GitHub 分支与发布', () => {
  it('默认分支置顶，从选定分支头创建分支', async () => {
    const mock = service();
    const result = requestBranch(document.body, asApi(mock), await mock.getRepository(), true);
    const select = await vi.waitFor(() => document.querySelector('select') ?? Promise.reject(new Error('加载分支')));
    expect(Array.from(select.options, x => x.value)).toEqual(['trunk', 'topic/sync']);
    select.value = 'topic/sync';
    const input = document.querySelector('input')!;
    input.value = 'fix/readme';
    document.querySelector<HTMLButtonElement>('.wb-primary')!.click();
    expect(await result).toBe('fix/readme');
    expect(mock.createBranch).toHaveBeenCalledWith('user', 'notes', 'fix/readme', 'feature');
  });
  it('访客只能选择分支，取消不产生写操作', async () => {
    const mock = service();
    const result = requestBranch(document.body, asApi(mock), await mock.getRepository(), false);
    await vi.waitFor(() => expect(document.querySelector('select')).toBeTruthy());
    expect(document.querySelector('input')).toBeNull();
    document.querySelector('dialog')!.close();
    expect(await result).toBeNull();
    expect(mock.createBranch).not.toHaveBeenCalled();
  });
  it('默认私有，明确选择公开后才返回公开选项', async () => {
    const result = requestPublish(document.body, 'notes', ['a.ts'], 'user');
    const checkbox = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(document.querySelector('dialog')!.textContent).toContain('user');
    expect(checkbox.checked).toBe(false);
    checkbox.checked = true;
    document.querySelector<HTMLButtonElement>('.wb-primary')!.click();
    expect(await result).toEqual({ owner: 'user', name: 'notes', isPrivate: false });
  });
  it('发布快照使用服务器默认分支，完整替换初始化树且不强推', async () => {
    const mock = service();
    const bytes = new Uint8Array([255, 1]);
    const files = { 'src/main.ts': 'one', 'logo.png': bytes };
    await expect(
      publishProject(asApi(mock), { owner: 'user', name: 'notes', isPrivate: true }, files)
    ).resolves.toEqual({
      owner: 'user',
      repo: 'notes',
      branch: 'trunk'
    });
    expect(mock.createRepository).toHaveBeenCalledWith('notes', true, true);
    expect(mock.createBlob).toHaveBeenCalledWith('user', 'notes', bytes);
    expect(mock.createTree).toHaveBeenCalledWith('user', 'notes', null, [
      { path: 'src/main.ts', content: 'one' },
      { path: 'logo.png', sha: 'blob' }
    ]);
    expect(mock.createCommit).toHaveBeenCalledWith('user', 'notes', expect.any(String), 'tree', ['head']);
    expect(mock.updateRef).toHaveBeenCalledWith('user', 'notes', 'heads/trunk', 'commit', false);
  });
  it('建库响应属于另一账号时，即使仓库名相同也不得上传文件', async () => {
    const mock = service();
    mock.createRepository.mockResolvedValueOnce({ fullName: 'other/notes' });
    await expect(
      publishProject(asApi(mock), { owner: 'user', name: 'notes', isPrivate: true }, { 'a.ts': '1' })
    ).rejects.toThrow(/账号/);
    expect(mock.getRepository).not.toHaveBeenCalled();
    expect(mock.createTree).not.toHaveBeenCalled();
  });
  it('仓库可见性不符时不上传任何项目数据', async () => {
    const mock = service();
    await expect(
      publishProject(asApi(mock), { owner: 'user', name: 'notes', isPrivate: false }, { 'a.ts': '1' })
    ).rejects.toThrow(/可见性/);
    expect(mock.createTree).not.toHaveBeenCalled();
    expect(mock.createBlob).not.toHaveBeenCalled();
  });
  it('拒绝覆盖已被推进的仓库并报告已建库', async () => {
    const mock = service();
    mock.getCommit.mockResolvedValueOnce({ sha: 'head', parents: ['seed'], treeSha: 'updated' });
    await expect(
      publishProject(asApi(mock), { owner: 'user', name: 'notes', isPrivate: true }, { 'a.ts': '1' })
    ).rejects.toThrow(/user\/notes.*已创建.*变更/);
    expect(mock.updateRef).not.toHaveBeenCalled();
  });
  it('空项目、路径无效或名称冲突时不会上传文件', async () => {
    const mock = service();
    const options = { owner: 'user', name: 'notes', isPrivate: true };
    await expect(publishProject(asApi(mock), options, {})).rejects.toThrow();
    await expect(publishProject(asApi(mock), options, { '../credentials': 'oops' })).rejects.toThrow();
    expect(mock.createRepository).not.toHaveBeenCalled();
    mock.createRepository.mockRejectedValueOnce(new GitHubApiError('conflict', '422', 422));
    await expect(publishProject(asApi(mock), options, { 'a.txt': 'hi' })).rejects.toThrow(/名称/);
    expect(mock.createTree).not.toHaveBeenCalled();
  });
});

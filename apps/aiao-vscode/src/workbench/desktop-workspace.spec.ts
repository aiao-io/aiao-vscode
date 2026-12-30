import { expect, it, vi } from 'vitest';
import { desktopWorkspaceBackend } from './desktop-workspace.js';

it('从宿主打开二进制文件并携带原版本保存，冲突原样返回', async () => {
  const call = vi
    .fn()
    .mockResolvedValueOnce({ projectId: 'repo', revision: 7, files: [{ path: 'pic.png', bytes: 'AP8=' }] })
    .mockRejectedValueOnce(new Error('Expected revision 7, current revision is 8'));
  const backend = desktopWorkspaceBackend({ call });
  const snapshot = await backend.open('repo');
  expect(snapshot.files['pic.png']).toEqual(Uint8Array.of(0, 255));
  await expect(backend.save('repo', { 'a.txt': '改' }, snapshot.revision, ['pic.png'])).rejects.toThrow('revision');
  expect(call.mock.calls[1]?.[0]).toEqual({
    projectId: 'repo',
    operation: 'save',
    files: [{ path: 'a.txt', base64: '5pS5' }],
    expectedRevision: 7,
    removedPaths: ['pic.png']
  });
});

it('远程项目里的文本都能编辑，没改过的文件发回去逐字节不变', async () => {
  const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  const utf8 = (text: string) => base64(new TextEncoder().encode(text));
  const remote = {
    'tool.py': utf8('print("你好")\n'),
    'bin/run': utf8('#!/bin/sh\n'),
    'setup.ini': utf8('\uFEFF[app]\r\nname=1\r\n'),
    'legacy.txt': base64(Uint8Array.of(0xc4, 0xe3))
  };
  const call = vi.fn().mockResolvedValue({
    projectId: 'repo',
    revision: 1,
    files: Object.entries(remote).map(([path, bytes]) => ({ path, bytes }))
  });
  const backend = desktopWorkspaceBackend({ call });
  const { files, revision } = await backend.open('repo');
  expect(files).toEqual({
    'tool.py': 'print("你好")\n',
    'bin/run': '#!/bin/sh\n',
    'setup.ini': '\uFEFF[app]\r\nname=1\r\n',
    'legacy.txt': Uint8Array.of(0xc4, 0xe3)
  });
  await backend.save('repo', { ...files, 'tool.py': 'print(1)\n' }, revision, []);
  expect(call.mock.calls[1]?.[0].files).toEqual(
    Object.entries({ ...remote, 'tool.py': utf8('print(1)\n') }).map(([path, value]) => ({ path, base64: value }))
  );
});

it('只接受与请求一一对应的已提交文件摘要，缺失行不能代表删除', async () => {
  const proof = { origin: 'https://github.com/a/b', branch: 'main', head: '1'.repeat(40), revision: 4 };
  const missing = { path: 'removed.txt', sha256: null };
  const binary = { path: 'image.png', sha256: 'a'.repeat(64) };
  const call = vi
    .fn()
    .mockResolvedValueOnce({ ...proof, blobs: [missing, binary] })
    .mockResolvedValueOnce({ ...proof, blobs: [binary] })
    .mockResolvedValueOnce({ ...proof, blobs: [binary, binary] });
  const backend = desktopWorkspaceBackend({ call });
  const paths = [missing.path, binary.path];
  await expect(backend.readHead?.('repo', paths)).resolves.toEqual({
    ...proof,
    revision: '4',
    blobs: { [missing.path]: null, [binary.path]: binary.sha256 }
  });
  expect(call).toHaveBeenCalledWith({ projectId: 'repo', operation: 'readHead', paths });
  await expect(backend.readHead?.('repo', paths)).rejects.toThrow('不完整');
  await expect(backend.readHead?.('repo', paths)).rejects.toThrow('无效');
});

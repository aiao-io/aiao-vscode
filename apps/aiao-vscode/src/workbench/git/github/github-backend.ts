import type {
  WorkbenchBackend,
  WorkbenchDiff,
  WorkbenchFileVersion,
  WorkbenchFiles,
  WorkbenchSnapshot,
  WorkbenchStatus
} from '../../session.js';
import { decodeFileBytes, encodeFileBytes } from '../file-encoding.js';
import { assertGitFileLimits, encodeGitArchive } from '../git-archive.js';
import { assertGitPath, assertNoPathCollisions } from '../git-paths.js';
import { GIT_WORKBENCH_LIMITS, GitWorkbenchError } from '../git-protocol.js';
import type { GitHubApi, GitHubTreeItem } from './github-api.js';
import { GitHubApiError } from './github-api.js';
import type { GitHubChangesStore } from './github-changes.js';
import type { GitHubTreeEntry } from './github-types.js';
import { GITHUB_SESSION_EXPIRED_MESSAGE } from './github-types.js';

const DEFAULT_FETCH_CONCURRENCY = 8;
/** 超过该大小的文本内容先上传 blob 再入树，避免单请求 payload 超限。 */
const INLINE_TREE_CONTENT_BYTES = 512 * 1024;

export interface GitHubBackendOptions {
  readonly api: GitHubApi;
  readonly store?: GitHubChangesStore;
  readonly account?: () => Promise<string>;
  /** 未指定时保留全量快照模式。 */
  readonly eagerLimit?: number;
  readonly fetchConcurrency?: number;
  readonly maxFileBytes?: number;
}

interface ProjectState {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly key: string;
  readonly account: string;
  version: number;
  deferred: Map<string, GitHubTreeEntry>;
  headSha: string;
  treeSha: string;
  modes: Map<string, string>;
  saved: Map<string, string | Uint8Array>;
  buffer: Map<string, string | Uint8Array>;
  /** 暂存集：内容快照；null 表示暂存删除。 */
  staged: Map<string, string | Uint8Array | null>;
  revision: string;
  counter: number;
  mutation: number;
}

type FileValue = string | Uint8Array;

interface RemoteSnapshot {
  readonly deferred: Map<string, GitHubTreeEntry>;
  readonly headSha: string;
  readonly treeSha: string;
  readonly modes: Map<string, string>;
  readonly saved: Map<string, FileValue>;
}

function equalBytes(left: FileValue | undefined, right: FileValue | undefined): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  if (typeof left === 'string' && typeof right === 'string') return false;
  const leftBytes = encodeFileBytes(left);
  const rightBytes = encodeFileBytes(right);
  return leftBytes.length === rightBytes.length && leftBytes.every((value, index) => value === rightBytes[index]);
}

function fileVersion(value: FileValue | null): WorkbenchFileVersion {
  if (value === null) return { exists: false, binary: false, text: null, byteLength: 0 };
  if (typeof value === 'string') {
    return { exists: true, binary: false, text: value, byteLength: encodeFileBytes(value).length };
  }
  return { exists: true, binary: true, text: null, byteLength: value.length };
}

function mapError(cause: unknown, context: string): GitWorkbenchError {
  if (!(cause instanceof GitHubApiError)) throw cause;
  switch (cause.code) {
    case 'auth_required':
      return new GitWorkbenchError('auth_required', GITHUB_SESSION_EXPIRED_MESSAGE, { cause });
    case 'not_found':
      return new GitWorkbenchError('remote_not_found', `仓库不存在或无权访问：${context}（私有仓库需要登录）`, {
        cause
      });
    case 'rate_limited':
      return new GitWorkbenchError('rate_limited', 'GitHub 请求超出限额，请稍后重试', { cause });
    case 'conflict':
      return new GitWorkbenchError('remote_conflict', '远端分支已更新，请先拉取远端更改后再提交；本地更改已保留', {
        cause
      });
    case 'network_failed':
      return new GitWorkbenchError('network_failed', '无法连接 GitHub API', { cause });
    case 'resource_limit':
      return new GitWorkbenchError('resource_limit', cause.message, { cause });
    default:
      return new GitWorkbenchError('git_failed', cause.message, { cause });
  }
}

/** 把 projectId 解析为仓库坐标；分支经 encodeURIComponent 编码，形如 github:owner/repo@branch。 */
function parseProjectId(projectId: string): { owner: string; repo: string; branch: string } {
  if (!projectId.startsWith('github:')) {
    throw new GitWorkbenchError('invalid_path', '不是 GitHub 项目标识');
  }
  const rest = projectId.slice('github:'.length);
  const at = rest.lastIndexOf('@');
  if (at < 1) throw new GitWorkbenchError('invalid_path', 'GitHub 项目标识缺少分支');
  const [owner, repo] = rest.slice(0, at).split('/');
  if (!owner || !repo || rest.slice(0, at).split('/').length !== 2) {
    throw new GitWorkbenchError('invalid_path', `无法解析 GitHub 项目标识：${projectId}`);
  }
  let branch: string;
  try {
    branch = decodeURIComponent(rest.slice(at + 1));
  } catch (cause) {
    throw new GitWorkbenchError('invalid_path', `分支名编码无效：${projectId}`, { cause });
  }
  return { owner, repo, branch };
}

function conflictsWithRemote(
  base: FileValue | undefined,
  local: FileValue | undefined,
  remote: FileValue | undefined
): boolean {
  return !equalBytes(base, remote) && !equalBytes(base, local) && !equalBytes(local, remote);
}

function mergeRemote(project: ProjectState, remote: RemoteSnapshot): Pick<ProjectState, 'buffer' | 'staged'> {
  const buffer = new Map(remote.saved);
  const staged = new Map(project.staged);
  const paths = new Set([
    ...project.saved.keys(),
    ...project.buffer.keys(),
    ...project.staged.keys(),
    ...remote.saved.keys()
  ]);
  const conflicts: string[] = [];
  for (const path of paths) {
    const base = project.saved.get(path);
    const working = project.buffer.get(path);
    const next = remote.saved.get(path);
    const index = project.staged.get(path) ?? undefined;
    const hasIndex = project.staged.has(path);
    if (conflictsWithRemote(base, working, next) || (hasIndex && conflictsWithRemote(base, index, next))) {
      conflicts.push(path);
    }
    const edited = !equalBytes(base, working) || (hasIndex && !equalBytes(index, working));
    if (edited && working === undefined) buffer.delete(path);
    if (edited && working !== undefined) buffer.set(path, working);
    if (hasIndex && (equalBytes(base, index) || equalBytes(next, index))) staged.delete(path);
  }
  if (conflicts.length) {
    throw new GitWorkbenchError(
      'remote_conflict',
      `拉取会覆盖本地更改：${conflicts.sort().join('、')}；请先处理这些文件`
    );
  }
  const indexPaths = new Set([...remote.saved.keys(), ...remote.deferred.keys()]);
  for (const [path, value] of staged) {
    if (value === null) indexPaths.delete(path);
    else indexPaths.add(path);
  }
  try {
    assertNoPathCollisions([...buffer.keys(), ...remote.deferred.keys()]);
    assertNoPathCollisions([...indexPaths]);
  } catch (cause) {
    throw new GitWorkbenchError(
      'remote_conflict',
      `远端文件与本地更改存在路径冲突：${cause instanceof Error ? cause.message : String(cause)}`,
      { cause }
    );
  }
  return { buffer, staged };
}

/** 以 GitHub API 为存储的虚拟仓库后端：打开即快照、提交即推送，无本地 .git。 */
export function createGitHubBackend(options: GitHubBackendOptions): WorkbenchBackend {
  const api = options.api;
  const fetchConcurrency = options.fetchConcurrency ?? DEFAULT_FETCH_CONCURRENCY;
  const maxFileBytes = options.maxFileBytes ?? GIT_WORKBENCH_LIMITS.fileBytes;
  const projects = new Map<string, ProjectState>();

  function state(projectId: string): ProjectState {
    const project = projects.get(projectId);
    if (!project) throw new GitWorkbenchError('project_missing', '项目未打开');
    return project;
  }

  function bump(project: ProjectState): string {
    return `${project.headSha}:${++project.counter}`;
  }

  function snapshot(projectId: string, project: ProjectState): WorkbenchSnapshot {
    return { projectId, revision: project.revision, files: Object.fromEntries(project.buffer) };
  }

  /** 按并发上限分批拉取文件内容；超限文件明确报错，不做静默跳过。 */
  async function fetchContents(
    owner: string,
    repo: string,
    entries: readonly GitHubTreeEntry[]
  ): Promise<Map<string, Uint8Array>> {
    if (entries.length > GIT_WORKBENCH_LIMITS.files) {
      throw new GitWorkbenchError('resource_limit', `项目文件数超过工作台上限（${GIT_WORKBENCH_LIMITS.files}）`);
    }
    const oversized = entries.find(entry => (entry.size ?? 0) > maxFileBytes);
    if (oversized) throw new GitWorkbenchError('resource_limit', '文件超过工作台上限：' + oversized.path);
    const files = new Map<string, Uint8Array>();
    const queue = [...entries];
    let totalBytes = 0;
    let aborted = false;
    const workers = Array.from({ length: Math.min(fetchConcurrency, queue.length || 1) }, async () => {
      while (queue.length && !aborted) {
        const entry = queue.shift()!;
        const bytes = await api.getBlobContents(owner, repo, entry.sha);
        if (aborted) return;
        if (bytes.byteLength > maxFileBytes) {
          aborted = true;
          throw new GitWorkbenchError('resource_limit', `文件超过工作台上限（${maxFileBytes} 字节）：${entry.path}`);
        }
        totalBytes += bytes.byteLength;
        if (totalBytes > GIT_WORKBENCH_LIMITS.totalBytes) {
          aborted = true;
          throw new GitWorkbenchError(
            'resource_limit',
            `项目内容超过工作台上限（${GIT_WORKBENCH_LIMITS.totalBytes} 字节）`
          );
        }
        files.set(entry.path, bytes);
      }
    });
    await Promise.all(workers);
    return files;
  }

  function validateBuffer(buffer: Map<string, FileValue>, deferred: Map<string, GitHubTreeEntry>): void {
    for (const path of buffer.keys()) {
      if (deferred.has(path)) throw new GitWorkbenchError('path_collision', '请先打开文件再修改：' + path);
    }
    assertNoPathCollisions([...buffer.keys(), ...deferred.keys()]);
    assertGitFileLimits(
      [...buffer].map(([path, content]) => ({ path, bytes: new Uint8Array(encodeFileBytes(content)) }))
    );
  }

  /** 符号链接的内容是目标路径，不当文本编辑，否则一次「全部替换」就会改掉它指向的位置。 */
  const decodeEntry = (mode: string | undefined, bytes: Uint8Array): FileValue =>
    mode === '120000' ? new Uint8Array(bytes) : decodeFileBytes(bytes);

  async function readFile(owner: string, repo: string, headSha: string, entry: GitHubTreeEntry): Promise<FileValue> {
    if ((entry.size ?? 0) > maxFileBytes)
      throw new GitWorkbenchError('resource_limit', '文件超过工作台上限：' + entry.path);
    let bytes: Uint8Array;
    try {
      // Contents 可能跟随符号链接，Git 树里实际存储的是链接本身。
      bytes =
        entry.mode === '120000' ?
          await api.getBlobContents(owner, repo, entry.sha)
        : await api.getFileContents(owner, repo, entry.path, headSha);
    } catch (cause) {
      if (entry.mode === '120000' || !(cause instanceof GitHubApiError) || cause.code !== 'invalid_response')
        throw cause;
      bytes = await api.getBlobContents(owner, repo, entry.sha);
    }
    if (bytes.length > maxFileBytes) throw new GitWorkbenchError('resource_limit', '文件超过工作台上限：' + entry.path);
    return decodeEntry(entry.mode, bytes);
  }

  async function readRemote(
    owner: string,
    repo: string,
    headSha: string,
    required = new Set<string>()
  ): Promise<RemoteSnapshot> {
    const head = await api.getCommit(owner, repo, headSha);
    const entries = await api.getTreeFiles(owner, repo, head.treeSha);
    const saved = new Map<string, FileValue>();
    const modes = new Map(entries.map(entry => [entry.path, entry.mode]));
    const deferred = new Map<string, GitHubTreeEntry>();
    if (
      options.eagerLimit !== undefined &&
      (entries.length > options.eagerLimit ||
        entries.some(item => (item.size ?? 0) > maxFileBytes) ||
        entries.reduce((total, item) => total + (item.size ?? 0), 0) > GIT_WORKBENCH_LIMITS.totalBytes)
    ) {
      const entry =
        entries.find(e => /^(src\/)?(main|App)\./.test(e.path)) ?? entries.find(e => /^readme\.md$/i.test(e.path));
      if (entry && (entry.size ?? 0) <= maxFileBytes) required.add(entry.path);
      for (const item of entries) {
        if (required.has(item.path)) saved.set(item.path, await readFile(owner, repo, headSha, item));
        else deferred.set(item.path, item);
      }
      validateBuffer(saved, deferred);
    } else {
      const contents = await fetchContents(owner, repo, entries);
      for (const entry of entries) saved.set(entry.path, decodeEntry(entry.mode, contents.get(entry.path)!));
    }
    return { headSha, treeSha: head.treeSha, modes, saved, deferred };
  }

  async function persist(
    project: ProjectState,
    buffer: Map<string, FileValue>,
    base: RemoteSnapshot = project
  ): Promise<void> {
    if (!options.store) return;
    const changes = new Map<string, FileValue | null>();
    for (const [path, value] of buffer) if (!equalBytes(base.saved.get(path), value)) changes.set(path, value);
    for (const path of base.saved.keys()) if (!buffer.has(path)) changes.set(path, null);
    await options.store.write(project.key, { version: project.version + 1, head: base.headSha, changes });
    project.version++;
  }

  async function replaceBuffer(project: ProjectState, next: Map<string, FileValue>): Promise<void> {
    validateBuffer(next, project.deferred);
    await persist(project, next);
    project.buffer = next;
    project.mutation++;
    project.revision = bump(project);
  }

  function assertUnchanged(projectId: string, project: ProjectState, mutation: number): void {
    if (projects.get(projectId) !== project || project.mutation !== mutation) {
      throw new GitWorkbenchError('revision_conflict', '拉取期间本地状态发生变化，请重试；本地更改已保留');
    }
  }

  return {
    async open(projectId: string): Promise<WorkbenchSnapshot> {
      const { owner, repo, branch } = parseProjectId(projectId);
      try {
        const account = (await options.account?.()) ?? '';
        const key = JSON.stringify([account, projectId]);
        const latest = await api.getBranchSha(owner, repo, branch);
        const local = await options.store?.read(key);
        const headSha = local?.changes.size ? local.head : latest;
        const required = new Set(local?.changes.keys());
        const remote = await readRemote(owner, repo, headSha, required);
        const buffer = new Map(remote.saved);
        for (const [path, value] of local?.changes ?? []) {
          if (value === null) buffer.delete(path);
          // 早先的版本按扩展名把 .py 等文本存成了字节，这里按内容重新判断。
          else buffer.set(path, typeof value === 'string' ? value : decodeEntry(remote.modes.get(path), value));
        }
        if (local?.changes.size) validateBuffer(buffer, remote.deferred);
        const project: ProjectState = {
          key,
          account,
          version: local?.version ?? 0,
          owner,
          repo,
          branch,
          ...remote,
          buffer,
          staged: new Map(),
          revision: headSha,
          counter: 0,
          mutation: 0
        };
        projects.set(projectId, project);
        return snapshot(projectId, project);
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    deferredPaths(projectId) {
      return [...(projects.get(projectId)?.deferred.keys() ?? [])];
    },

    async loadFile(projectId, path) {
      const project = state(projectId);
      const entry = project.deferred.get(path);
      if (!entry) return snapshot(projectId, project);
      const mutation = project.mutation;
      try {
        const content = await readFile(project.owner, project.repo, project.headSha, entry);
        assertUnchanged(projectId, project, mutation);
        const next = new Map(project.buffer).set(path, content);
        const remaining = new Map(project.deferred);
        remaining.delete(path);
        validateBuffer(next, remaining);
        project.deferred = remaining;
        project.buffer = next;
        project.saved.set(path, content);
        project.mutation++;
        return snapshot(projectId, project);
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    async pull(projectId: string): Promise<WorkbenchSnapshot> {
      const project = state(projectId);
      const mutation = project.mutation;
      try {
        const headSha = await api.getBranchSha(project.owner, project.repo, project.branch);
        assertUnchanged(projectId, project, mutation);
        if (headSha === project.headSha) return snapshot(projectId, project);
        const remote = await readRemote(
          project.owner,
          project.repo,
          headSha,
          new Set([...project.saved.keys(), ...project.buffer.keys(), ...project.staged.keys()])
        );
        assertUnchanged(projectId, project, mutation);
        const merged = mergeRemote(project, remote);
        validateBuffer(merged.buffer, remote.deferred);
        await persist(project, merged.buffer, remote);
        assertUnchanged(projectId, project, mutation);
        Object.assign(project, remote, merged);
        project.mutation++;
        project.revision = bump(project);
        return snapshot(projectId, project);
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    async create(): Promise<WorkbenchSnapshot> {
      throw new GitWorkbenchError('unsupported_operation', 'GitHub 后端不支持创建项目空间，请使用「发布到 GitHub」');
    },

    async save(
      projectId: string,
      files: WorkbenchFiles,
      expectedRevision: string,
      removedPaths?: readonly string[]
    ): Promise<WorkbenchSnapshot> {
      const project = state(projectId);
      if (expectedRevision !== project.revision) {
        throw new GitWorkbenchError('revision_conflict', '项目已被其他操作更新，请重新打开');
      }
      const next = new Map(removedPaths === undefined ? [] : project.buffer);
      const removed = new Set(removedPaths);
      for (const path of removed) {
        assertGitPath(path);
        if (Object.hasOwn(files, path)) throw new GitWorkbenchError('path_collision', '同一文件不能同时写入和删除');
        if (!next.has(path)) throw new GitWorkbenchError('invalid_path', `文件不存在：${path}`);
        next.delete(path);
      }
      for (const [path, content] of Object.entries(files)) next.set(path, content);
      for (const path of Object.keys(files)) if (!project.saved.has(path)) assertGitPath(path);
      await replaceBuffer(project, next);
      return snapshot(projectId, project);
    },

    async remove(projectId: string, path: string): Promise<WorkbenchSnapshot> {
      const project = state(projectId);
      if (!project.buffer.has(path) && !project.saved.has(path)) {
        throw new GitWorkbenchError('invalid_path', `文件不存在：${path}`);
      }
      const next = new Map(project.buffer);
      next.delete(path);
      await replaceBuffer(project, next);
      return snapshot(projectId, project);
    },

    async rename(projectId: string, from: string, to: string): Promise<WorkbenchSnapshot> {
      assertGitPath(from);
      assertGitPath(to);
      const project = state(projectId);
      if (!project.buffer.has(from)) {
        throw new GitWorkbenchError('invalid_path', `文件不存在：${from}`);
      }
      if (project.buffer.has(to)) throw new GitWorkbenchError('path_collision', `目标已存在：${to}`);
      const next = new Map(project.buffer);
      next.set(to, next.get(from)!);
      next.delete(from);
      assertNoPathCollisions([...next.keys()]);
      await replaceBuffer(project, next);
      return snapshot(projectId, project);
    },

    async move(projectId: string, from: string, to: string): Promise<WorkbenchSnapshot> {
      assertGitPath(from);
      assertGitPath(to);
      const project = state(projectId);
      const normalizedFrom = from.toLocaleLowerCase('en-US');
      const normalizedTo = to.toLocaleLowerCase('en-US');
      if (normalizedTo === normalizedFrom || normalizedTo.startsWith(`${normalizedFrom}/`)) {
        throw new GitWorkbenchError('path_collision', `目标位于源路径内部：${to}`);
      }
      if ([...project.deferred.keys()].some(path => path === from || path.startsWith(from + '/')))
        throw new GitWorkbenchError('unsupported_operation', '请先打开目录中的全部文件再移动');
      const moved = [...project.buffer.keys()].filter(path => path === from || path.startsWith(`${from}/`));
      if (!moved.length) {
        throw new GitWorkbenchError('invalid_path', `文件不存在：${from}`);
      }
      const movedSet = new Set(moved);
      const remaining = [...project.buffer.keys()].filter(path => !movedSet.has(path));
      const relocated = moved.map(path => `${to}${path.slice(from.length)}`);
      if (relocated.some(path => project.buffer.has(path) && !movedSet.has(path))) {
        throw new GitWorkbenchError('path_collision', `目标已存在：${to}`);
      }
      assertNoPathCollisions([...remaining, ...relocated]);
      const next = new Map<string, FileValue>();
      for (const path of remaining) next.set(path, project.buffer.get(path)!);
      for (const path of moved) {
        next.set(`${to}${path.slice(from.length)}`, project.buffer.get(path)!);
      }
      await replaceBuffer(project, next);
      return snapshot(projectId, project);
    },

    async status(projectId: string): Promise<WorkbenchStatus> {
      const project = state(projectId);
      const paths = new Set([...project.saved.keys(), ...project.buffer.keys(), ...project.staged.keys()]);
      const entries = [...paths]
        .sort()
        .map(path => {
          const staged = project.staged.has(path) ? project.staged.get(path) : undefined;
          const bufferValue = project.buffer.get(path);
          const savedValue = project.saved.get(path);
          const index =
            staged === undefined ?
              savedValue === undefined ?
                '?'
              : ' '
            : staged !== null && savedValue !== undefined && equalBytes(staged, savedValue) ? ' '
            : staged === null ? 'D'
            : savedValue !== undefined ? 'M'
            : 'A';
          let worktree: string;
          if (bufferValue === undefined) {
            worktree =
              staged === null ? ' '
              : staged !== undefined || savedValue !== undefined ? 'D'
              : ' ';
          } else if (savedValue === undefined) {
            worktree =
              staged === undefined ? '?'
              : staged !== null && equalBytes(bufferValue, staged) ? ' '
              : 'M';
          } else {
            // 暂存删除后重新创建的文件，即使与 HEAD 相同，也和暂存区不同。
            const base = staged === undefined ? savedValue : (staged ?? undefined);
            worktree = equalBytes(bufferValue, base) ? ' ' : 'M';
          }
          return { path, index, worktree };
        })
        .filter(entry => entry.index !== ' ' || entry.worktree !== ' ');
      return {
        head: project.headSha,
        branch: project.branch,
        remote: { name: 'origin', url: `https://github.com/${project.owner}/${project.repo}` },
        entries
      };
    },

    async stage(projectId: string, paths: readonly string[]): Promise<void> {
      const project = state(projectId);
      for (const path of paths) {
        if (!project.buffer.has(path) && !project.saved.has(path) && !project.staged.has(path))
          throw new GitWorkbenchError('invalid_path', `文件不存在：${path}`);
      }
      project.mutation++;
      for (const path of paths) {
        const value = project.buffer.get(path);
        // 先暂存新增再删除的路径只需移出暂存集，远端没有要删除的文件。
        if (value === undefined && !project.saved.has(path)) project.staged.delete(path);
        else project.staged.set(path, value ?? null);
      }
    },

    async unstage(projectId: string, paths: readonly string[]): Promise<void> {
      const project = state(projectId);
      project.mutation++;
      for (const path of paths) project.staged.delete(path);
    },

    async readDiff(projectId: string, path: string, kind: 'working' | 'staged'): Promise<WorkbenchDiff> {
      const project = state(projectId);
      const staged = project.staged.has(path) ? project.staged.get(path) : undefined;
      let base: FileValue | null;
      let modified: FileValue | null;
      if (kind === 'staged') {
        base = project.saved.get(path) ?? null;
        modified = staged ?? null;
      } else {
        base = staged === undefined ? (project.saved.get(path) ?? null) : staged;
        modified = project.buffer.has(path) ? project.buffer.get(path)! : null;
      }
      return { projectId, path, kind, base: fileVersion(base), modified: fileVersion(modified) };
    },

    async discardWorking(projectId: string, path: string): Promise<WorkbenchSnapshot> {
      const project = state(projectId);
      const staged = project.staged.has(path) ? project.staged.get(path) : undefined;
      const base = staged === undefined ? project.saved.get(path) : staged;
      const next = new Map(project.buffer);
      if (base === undefined || base === null) next.delete(path);
      else next.set(path, base);
      await replaceBuffer(project, next);
      return snapshot(projectId, project);
    },

    async commit(projectId: string, message: string): Promise<string> {
      const project = state(projectId);
      async function checkAccount(): Promise<void> {
        if (!project.account || !options.account) return;
        const login = await options.account();
        if (!login) throw new GitWorkbenchError('auth_required', GITHUB_SESSION_EXPIRED_MESSAGE);
        if (login !== project.account)
          throw new GitWorkbenchError('revision_conflict', 'GitHub 账号已切换，请用打开仓库时的账号提交');
      }
      const committed = new Map(project.staged);
      const baseline = new Map(project.saved);
      const modes = new Map(project.modes);
      const parent = project.headSha;
      const baseTree = project.treeSha;
      project.mutation++;
      try {
        const items: GitHubTreeItem[] = [];
        for (const [path, staged] of committed) {
          if (staged === null) {
            items.push({ path, sha: null });
            continue;
          }
          const saved = baseline.get(path);
          if (saved !== undefined && equalBytes(staged, saved)) continue;
          const mode = modes.get(path) ?? '100644';
          if (typeof staged === 'string' && encodeFileBytes(staged).byteLength <= INLINE_TREE_CONTENT_BYTES) {
            items.push({ path, mode, content: staged });
          } else {
            await checkAccount();
            items.push({ path, mode, sha: await api.createBlob(project.owner, project.repo, encodeFileBytes(staged)) });
          }
        }
        if (items.length === 0) {
          throw new GitWorkbenchError('nothing_staged', '没有可提交的暂存更改');
        }
        // 与 git index 一致，树条目按路径排序
        items.sort((left, right) => left.path.localeCompare(right.path));
        await checkAccount();
        const newTree = await api.createTree(project.owner, project.repo, baseTree, items);
        await checkAccount();
        const newSha = await api.createCommit(project.owner, project.repo, message, newTree, [parent]);
        await checkAccount();
        await api.updateRef(project.owner, project.repo, `heads/${project.branch}`, newSha, false);
        for (const [path, staged] of committed) {
          if (staged === null) project.saved.delete(path);
          else project.saved.set(path, staged);
          const current = project.staged.get(path);
          if (current === staged || (current != null && staged !== null && equalBytes(current, staged))) {
            project.staged.delete(path);
          }
        }
        project.headSha = newSha;
        project.treeSha = newTree;
        project.mutation++;
        try {
          await persist(project, project.buffer);
        } catch (cause) {
          throw new GitWorkbenchError('revision_conflict', '提交已推送，但本地工作区记录未更新，请重新打开并拉取', {
            cause
          });
        }
        return newSha;
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    async history(projectId: string, page?: number): Promise<readonly { oid: string; message: string }[]> {
      const project = state(projectId);
      try {
        if (page !== undefined)
          return await api.listCommits(project.owner, project.repo, project.headSha, 30, page, true);
        return await api.listCommits(project.owner, project.repo, project.headSha);
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    async restore(projectId: string, oid: string): Promise<WorkbenchSnapshot> {
      const project = state(projectId);
      try {
        if (project.deferred.size)
          throw new GitWorkbenchError('unsupported_operation', '按需加载的仓库不支持用历史快照替换工作区');
        const commitInfo = await api.getCommit(project.owner, project.repo, oid);
        const entries = await api.getTreeFiles(project.owner, project.repo, commitInfo.treeSha);
        const contents = await fetchContents(project.owner, project.repo, entries);
        const buffer = new Map<string, FileValue>();
        for (const entry of entries) {
          buffer.set(entry.path, decodeEntry(entry.mode, contents.get(entry.path)!));
        }
        await replaceBuffer(project, buffer);
        project.staged.clear();
        return snapshot(projectId, project);
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    async exportArchive(projectId: string): Promise<Uint8Array> {
      const project = state(projectId);
      try {
        const { owner, repo, headSha } = project;
        const mutation = project.mutation;
        let archive: Uint8Array;
        try {
          archive = await api.getZipball(owner, repo, headSha, GIT_WORKBENCH_LIMITS.archiveBytes);
        } catch (error) {
          // GitHub 常返回跨源重定向。保持连接白名单，使用同一提交的 blob，不让暂存区和工作区进入 ZIP。
          if (!(error instanceof GitHubApiError && error.code === 'archive_redirect')) throw error;
          assertUnchanged(projectId, project, mutation);
          const paths = [...project.saved.keys(), ...project.deferred.keys()];
          if (paths.length > GIT_WORKBENCH_LIMITS.files)
            throw new GitWorkbenchError('resource_limit', '仓库文件数超过本地归档上限，请从 GitHub 下载');
          paths.forEach(path => assertGitPath(path));
          assertNoPathCollisions(paths);
          const remaining = await fetchContents(owner, repo, [...project.deferred.values()]);
          assertUnchanged(projectId, project, mutation);
          const files = paths.map(path => ({
            path,
            bytes: new Uint8Array(remaining.get(path) ?? encodeFileBytes(project.saved.get(path)!))
          }));
          archive = encodeGitArchive({ files, directories: [] });
        }
        if (archive.byteLength > GIT_WORKBENCH_LIMITS.archiveBytes) {
          throw new GitWorkbenchError('resource_limit', '归档超过工作台大小上限');
        }
        return archive;
      } catch (cause) {
        throw mapError(cause, projectId);
      }
    },

    async importArchive(): Promise<void> {
      throw new GitWorkbenchError('unsupported_operation', 'GitHub 后端不支持导入归档，请直接打开远端仓库');
    },

    dispose(): void {
      projects.clear();
    }
  };
}

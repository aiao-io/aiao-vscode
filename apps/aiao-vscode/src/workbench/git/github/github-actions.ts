import type { WorkbenchFiles } from '../../session.js';
import { encodeFileBytes } from '../file-encoding.js';
import { assertGitFileLimits } from '../git-archive.js';
import { assertGitPath, assertNoPathCollisions } from '../git-paths.js';
import { GitHubApiError, type GitHubApi, type GitHubTreeItem } from './github-api.js';
import type { GitHubRemoteTarget } from './github-picker.js';
import type { GitHubRepo } from './github-types.js';

interface PublishOptions {
  readonly owner: string;
  readonly name: string;
  readonly isPrivate: boolean;
}

function request<T>(
  host: HTMLElement,
  title: string,
  submitLabel: string,
  fields: HTMLElement[],
  read: () => T
): Promise<T | null> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'wb-dialog wb-github-action';
    dialog.setAttribute('aria-label', title);
    const form = document.createElement('form');
    const heading = document.createElement('h3');
    heading.textContent = title;
    const actions = document.createElement('div');
    actions.className = 'wb-dialog-actions';
    const submit = document.createElement('button');
    submit.className = 'wb-primary';
    submit.type = 'submit';
    submit.textContent = submitLabel;
    const cancel = document.createElement('button');
    cancel.textContent = '取消';
    cancel.type = 'button';
    cancel.onclick = () => dialog.close();
    let result: T | null = null;
    form.onsubmit = event => {
      event.preventDefault();
      result = read();
      dialog.close();
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(result);
    };
    actions.append(cancel, submit);
    form.append(heading, ...fields, actions);
    dialog.append(form);
    host.append(dialog);
    dialog.showModal();
  });
}

function field(title: string, control: HTMLInputElement | HTMLSelectElement): HTMLLabelElement {
  const label = document.createElement('label');
  label.append(title, control);
  return label;
}

export async function requestBranch(
  host: HTMLElement,
  api: GitHubApi,
  repo: GitHubRepo,
  allowCreate: boolean,
  current?: string
): Promise<string | null> {
  const branches = await api.listBranches(repo.owner, repo.repo);
  if (!host.isConnected) return null;
  if (!branches.length) throw new Error('仓库没有可打开的分支');
  const select = document.createElement('select');
  const sorted = branches.toSorted(
    (a, b) => Number(b.name === repo.defaultBranch) - Number(a.name === repo.defaultBranch)
  );
  for (const item of sorted) {
    const option = document.createElement('option');
    option.value = item.name;
    option.textContent = item.name + (item.name === repo.defaultBranch ? '（默认）' : '');
    option.selected = item.name === (current ?? repo.defaultBranch);
    select.append(option);
  }
  const fields = [field('选择分支', select)];
  const name = document.createElement('input');
  if (allowCreate) {
    name.placeholder = '留空则打开所选分支';
    fields.push(field('从所选分支新建（可选）', name));
  }
  const selected = await request(host, `${repo.owner}/${repo.repo}`, '打开分支', fields, () => ({
    from: select.value,
    name: name.value.trim()
  }));
  if (!selected) return null;
  if (!selected.name) return selected.from;
  const base = branches.find(item => item.name === selected.from);
  if (!base?.sha || !allowCreate) throw new Error('找不到有效的分支头');
  if (branches.some(item => item.name === selected.name)) throw new Error('该分支已存在');
  try {
    await api.createBranch(repo.owner, repo.repo, selected.name, base.sha);
  } catch (cause) {
    if (cause instanceof GitHubApiError && cause.code === 'conflict')
      throw new Error('分支名称无效或已存在', { cause });
    throw cause;
  }
  return selected.name;
}

export function requestPublish(
  host: HTMLElement,
  initial: string,
  paths: string[],
  owner: string
): Promise<PublishOptions | null> {
  const name = document.createElement('input');
  name.value = initial;
  name.required = true;
  name.pattern = '[A-Za-z0-9_.\\-]{1,100}';
  name.title = '使用英文字母、数字、点、连字符或下划线，最多 100 个字符';
  const visibility = document.createElement('input');
  visibility.type = 'checkbox';
  const visibilityLabel = document.createElement('label');
  visibilityLabel.append(visibility, '公开仓库（任何人都能读取）');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `将上传全部 ${paths.length} 个已保存文件，请检查敏感内容`;
  const list = document.createElement('pre');
  list.textContent = paths.join('\n');
  details.append(summary, list);
  const account = document.createElement('p');
  account.textContent = '目标账号：' + owner;
  return request(
    host,
    '发布到 GitHub',
    '创建并上传',
    [account, field('新仓库名称', name), details, visibilityLabel],
    () => ({
      owner,
      name: name.value.trim(),
      isPrivate: !visibility.checked
    })
  );
}

/** 新仓库必须先有分支才能写 Git refs。保留 GitHub 自动生成的根提交，仅用项目快照构造下一棵完整树。 */
export async function publishProject(
  api: GitHubApi,
  options: PublishOptions,
  files: WorkbenchFiles
): Promise<GitHubRemoteTarget> {
  const entries = Object.entries(files);
  if (!entries.length) throw new Error('不能发布空项目');
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(options.name) || /^\.{1,2}$/.test(options.name)) throw new Error('仓库名称无效');
  for (const [path] of entries) assertGitPath(path);
  assertNoPathCollisions(Object.keys(files));
  assertGitFileLimits(entries.map(([path, content]) => ({ path, bytes: new Uint8Array(encodeFileBytes(content)) })));

  let fullName: string;
  try {
    fullName = (await api.createRepository(options.name, options.isPrivate, true)).fullName;
  } catch (cause) {
    if (cause instanceof GitHubApiError && cause.code === 'conflict')
      throw new Error('仓库名称无效或已被占用', { cause });
    throw cause;
  }
  try {
    const [owner, repo] = fullName.split('/');
    if (!owner || !repo || repo !== options.name) throw new Error('创建的仓库名称与预期不符');
    if (owner !== options.owner) throw new Error('创建仓库的账号与确认时不符，已停止上传');
    const { defaultBranch: branch, isPrivate, owner: actualOwner } = await api.getRepository(owner, repo);
    if (actualOwner !== owner) throw new Error('仓库所属账号已变化，已停止上传');
    if (isPrivate !== options.isPrivate) throw new Error('仓库可见性与预期不符，已停止上传');
    const head = await api.getBranchSha(owner, repo, branch);
    const commit = await api.getCommit(owner, repo, head);
    if (commit.sha !== head || commit.parents.length) throw new Error('初始化后已有变更，请检查远端');
    const seed = await api.getTreeFiles(owner, repo, commit.treeSha);
    if (seed.some(file => file.path !== 'README.md')) throw new Error('初始化文件已变更，请检查远端');
    const tree: GitHubTreeItem[] = [];
    let inlineBudget = 512 * 1024;
    for (const [path, content] of entries) {
      const bytes = encodeFileBytes(content);
      if (typeof content === 'string' && bytes.length <= inlineBudget) {
        tree.push({ path, content });
        inlineBudget -= bytes.length;
      } else tree.push({ path, sha: await api.createBlob(owner, repo, bytes) });
    }
    const treeSha = await api.createTree(owner, repo, null, tree);
    const sha = await api.createCommit(owner, repo, 'Publish project from Aiao Code', treeSha, [head]);
    await api.updateRef(owner, repo, `heads/${branch}`, sha, false);
    return { owner, repo, branch };
  } catch (cause) {
    throw new Error(
      `仓库 ${fullName} 已创建，请检查上传结果。${cause instanceof Error ? cause.message : String(cause)}`,
      { cause }
    );
  }
}

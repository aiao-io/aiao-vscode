import { GitWorkbenchError } from '../git-protocol.js';

/** 仅记录相对某个不可变提交的工作区增量；不持久化 token、暂存集或整棵远端树。 */
export interface GitHubChanges {
  readonly head: string;
  readonly changes: Map<string, string | Uint8Array | null>;
  readonly version: number;
}

export interface GitHubChangesStore {
  read(key: string): Promise<GitHubChanges | undefined>;
  write(key: string, next: GitHubChanges): Promise<void>;
}

function stale(): GitWorkbenchError {
  return new GitWorkbenchError('revision_conflict', '其他标签页已更新 GitHub 工作区，请重新打开后再保存');
}

export function createGitHubChangesStore(): GitHubChangesStore {
  if (typeof indexedDB === 'undefined') {
    const rows = new Map<string, GitHubChanges>();
    return {
      read: async key => structuredClone(rows.get(key)),
      write: async (key, next) => {
        if ((rows.get(key)?.version ?? 0) !== next.version - 1) throw stale();
        rows.set(key, structuredClone(next));
      }
    };
  }
  // 在同一个读写事务内检查版本。工作区归零后保留版本号，避免旧标签页重新写入旧修改。
  const table = 'changes';
  let db: Promise<IDBDatabase> | undefined;
  function connect(): Promise<IDBDatabase> {
    return (db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('aiao-code-github-workspaces', 1);
      req.onupgradeneeded = () => req.result.createObjectStore(table);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }
  async function access(key: string, next?: GitHubChanges): Promise<GitHubChanges | undefined> {
    const database = await connect();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(table, next ? 'readwrite' : 'readonly');
      const store = tx.objectStore(table);
      const get = store.get(key);
      let current: GitHubChanges | undefined;
      tx.onabort = () => reject(tx.error ?? stale());
      tx.oncomplete = () => resolve(current);
      get.onsuccess = () => {
        current = get.result as GitHubChanges | undefined;
        if (!next) return;
        if ((current?.version ?? 0) !== next.version - 1) tx.abort();
        else store.put(next, key);
      };
    });
  }
  return {
    read: key => access(key),
    write: async (key, next) => {
      await access(key, next);
    }
  };
}

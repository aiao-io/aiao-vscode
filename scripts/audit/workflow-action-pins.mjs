/**
 * scripts/audit/workflow-action-pins.mjs
 *
 * 第三方 action 钉 commit SHA 审计：扫描 `.github` 下所有 workflow 与 action，
 * 拒绝任何指向可变引用（tag / 分支 / 短 SHA）的 `uses:`。
 *
 * 为什么是硬门禁而不是约定：tag 可以被强推。上游账号一旦失陷，把 `v7` 指到新
 * commit 就能拿到本仓库 CI 的 secrets 与 id-token —— 我们这边不会有任何改动，
 * code review 也看不出来。只有 40 位 commit SHA 是不可变的。
 * （`# vX` 尾注保留，Dependabot 靠它识别版本并提 bump PR。）
 *
 * 触发路径（从 aiao-io/rxdb 的 scripts/audit/workflow-action-pins.mjs 迁来，改成用 YAML 解析）：
 *   - `pnpm nx run @aiao-vscode/source:audit-action-pins`（手动）
 *   - `.github/workflows/ci.yml` main job 的 Action pins 步骤（阻塞门禁）
 *
 * 用 YAML 解析器取引用，不逐行正则：flow style（`steps: [{ uses: x@v1 }]`）、带引号的键（`'uses': x@v1`）
 * 都是合法写法，逐行正则会放过。检查的位置：
 *   - workflow（`.github/workflows/*.yml|yaml`）：`jobs.*.steps[*].uses` 与 job 级 reusable workflow `jobs.*.uses`；
 *   - action（任意目录下的 `action.yml|yaml`）：composite 的 `runs.steps[*].uses`，docker 型的 `runs.image`。
 *   - workflow 的 job 容器 `jobs.*.container`（字符串或 `.image`）与服务 `jobs.*.services.*.image`：以 job 的
 *     secrets 和 token 运行，必须钉 `@sha256:<64 位十六进制>`；写成 `${{ … }}` 表达式的审计时求不出值，照样报出来。
 * 解析失败或结构不是预期的形状一律抛错（fail closed）。锚点与别名（`&x` / `*x`）一律报错：审计不展开别名，
 * 锚点定义在不检查的位置（比如 strategy.matrix）时，`steps: *x` 就能把可变引用带进来。
 *
 * 豁免一类：`./…` 本仓库内的 reusable workflow / 复合 action —— 它们跟着同一个 commit 走，
 * 钉 SHA 只会让每次改动都要同步改调用方。docker 型 action 的 `runs.image` 是本地 Dockerfile 时同理。
 * `docker://…` 镜像引用没有 commit SHA，但镜像 tag 一样能被重新指向，必须钉 `@sha256:<64 位十六进制>` digest。
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, visit } from 'yaml';

/** 不可变引用的唯一形态：`owner/repo@` + 40 位十六进制 commit SHA。 */
const PINNED_REF = /@[0-9a-f]{40}$/;

/** 镜像引用的不可变形态：`docker://<镜像>@sha256:` + 64 位十六进制 digest。 */
const PINNED_IMAGE = /^docker:\/\/[^@\s]+@sha256:[0-9a-f]{64}$/;

/** job 容器与服务镜像的不可变形态：`<镜像>@sha256:` + 64 位十六进制 digest。 */
const PINNED_CONTAINER = /^[^@\s]+@sha256:[0-9a-f]{64}$/;

const pinned = ref =>
  ref.startsWith('./') || (ref.startsWith('docker://') ? PINNED_IMAGE.test(ref) : PINNED_REF.test(ref));

/**
 * @param {string} file 报错里用的文件名
 * @param {string} text workflow 或 action 的 YAML
 * @returns {string[]} 未钉住的引用，形如 `<文件>:<行> -> <引用>`
 * @throws YAML 解析失败，或结构不是 workflow / action 的预期形状
 */
export function findUnpinnedUses(file, text) {
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter });
  if (document.errors.length) throw new Error(`${file} 不是合法的 YAML：${document.errors[0].message}`);
  visit(document, {
    Alias(_, node) {
      const line = lineCounter.linePos(node.range[0]).line;
      throw new Error(
        `${file}:${line} 用了 YAML 别名 *${node.source}：审计不展开别名，workflow 与 action 里不要用锚点和别名`
      );
    }
  });
  const root = document.contents;
  if (!isMap(root)) throw new Error(`${file} 既不是 workflow 也不是 action（顶层不是映射）`);
  const offenders = [];
  const check = (node, where, kind = 'uses') => {
    if (!isScalar(node) || typeof node.value !== 'string') throw new Error(`${file}: ${where} 必须是字符串`);
    const ref = node.value;
    // docker 型 action 的 runs.image 只有两种写法：本地 Dockerfile 路径（跟着同一个 commit 走）或 docker:// 镜像
    if (kind === 'action-image' && !ref.startsWith('docker://')) return;
    if (kind === 'container' ? PINNED_CONTAINER.test(ref) : pinned(ref)) return;
    offenders.push(`${file}:${lineCounter.linePos(node.range[0]).line} -> ${ref}`);
  };
  const checkContainer = (container, where) => {
    if (isMap(container)) {
      if (container.has('image')) check(container.get('image', true), `${where}.image`, 'container');
    } else check(container, where, 'container');
  };
  const checkSteps = (steps, where) => {
    if (!isSeq(steps)) throw new Error(`${file}: ${where} 必须是列表`);
    steps.items.forEach((step, index) => {
      if (!isMap(step)) throw new Error(`${file}: ${where}[${index}] 必须是映射`);
      if (step.has('uses')) check(step.get('uses', true), `${where}[${index}].uses`);
    });
  };
  const jobs = root.get('jobs', true);
  const runs = root.get('runs', true);
  if (jobs !== undefined) {
    if (!isMap(jobs)) throw new Error(`${file}: jobs 必须是映射`);
    for (const { key, value: job } of jobs.items) {
      const name = isScalar(key) ? String(key.value) : '?';
      if (!isMap(job)) throw new Error(`${file}: jobs.${name} 必须是映射`);
      if (job.has('uses')) check(job.get('uses', true), `jobs.${name}.uses`);
      if (job.has('steps')) checkSteps(job.get('steps', true), `jobs.${name}.steps`);
      if (job.has('container')) checkContainer(job.get('container', true), `jobs.${name}.container`);
      if (job.has('services')) {
        const services = job.get('services', true);
        if (!isMap(services)) throw new Error(`${file}: jobs.${name}.services 必须是映射`);
        for (const { key: service, value } of services.items) {
          const where = `jobs.${name}.services.${isScalar(service) ? String(service.value) : '?'}`;
          if (!isMap(value)) throw new Error(`${file}: ${where} 必须是映射`);
          check(value.get('image', true), `${where}.image`, 'container');
        }
      }
    }
  } else if (runs !== undefined) {
    if (!isMap(runs)) throw new Error(`${file}: runs 必须是映射`);
    const using = runs.get('using');
    if (using === 'composite') checkSteps(runs.get('steps', true), 'runs.steps');
    if (using === 'docker') check(runs.get('image', true), 'runs.image', 'action-image');
  } else throw new Error(`${file} 既不是 workflow 也不是 action（没有 jobs 或 runs）`);
  return offenders;
}

/** workflow 只认 `.github/workflows/` 顶层的 YAML（GitHub 不跑子目录）；action 的文件名固定是 action.yml|yaml。 */
async function collectAuditedFiles(githubDir, dir = githubDir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectAuditedFiles(githubDir, full)));
    else if (/^action\.ya?ml$/.test(entry.name)) files.push(full);
    else if (/\.ya?ml$/.test(entry.name) && path.relative(githubDir, dir) === 'workflows') files.push(full);
  }
  return files;
}

export async function auditGithubDir(githubDir) {
  const offenders = [];
  for (const file of (await collectAuditedFiles(githubDir)).sort()) {
    const content = await readFile(file, 'utf8');
    offenders.push(...findUnpinnedUses(path.relative(githubDir, file), content));
  }
  return offenders;
}

const main = async () => {
  const offenders = await auditGithubDir(path.resolve(import.meta.dirname, '../../.github'));

  if (offenders.length > 0) {
    // 不用 assert：CI 里一屏 AssertionError 堆栈掩盖真正的信息（哪个文件哪一行）。
    console.error('❌ 第三方 action 未钉 commit SHA：');
    for (const offender of offenders) console.error(`   ${offender}`);
    console.error(
      '\n改成 `owner/repo@<40 位 commit SHA> # vX`（镜像用 `docker://<镜像>@sha256:<digest>`），尾注供 Dependabot 识别版本。'
    );
    process.exit(1);
  }

  process.stdout.write('✅ Workflow action pins passed.\n');
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

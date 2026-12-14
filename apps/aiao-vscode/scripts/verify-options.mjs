// verify-* 采证脚本的公共参数：被测工作台地址与报告目录。
//
// 本地默认连 `pnpm nx serve aiao-vscode`（4320），报告写进已签入的 benchmarks/；
// CI 用环境变量把报告改写到临时目录作为 artifact 上传，不改动已签入的证据；CI=true 时必须显式给报告目录。
//   --url=<地址>       或 AIAO_VSCODE_VERIFY_URL
//   --out-dir=<目录>   或 AIAO_VSCODE_REPORT_DIR（相对路径按应用根 apps/aiao-vscode 解析）
import { resolve } from 'node:path';

export const packageRoot = resolve(import.meta.dirname, '..');

/**
 * 解析 verify-* 脚本的地址与报告目录；命令行参数优先于环境变量。
 * @param {{ argv?: readonly string[], env?: Readonly<Record<string, string | undefined>> }} [input]
 * @returns {{ url: string, reportDirectory: string }}
 */
export function verifyOptions({ argv = process.argv, env = process.env } = {}) {
  const flag = name => argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
  const directory = flag('out-dir') ?? env['AIAO_VSCODE_REPORT_DIR'];
  // CI 上报告目录没传到（改名、拼错）时，报告会悄悄写进已签入的 benchmarks/，artifact 却是空的：直接报错
  if (directory === undefined && env['CI'] === 'true')
    throw new Error('CI=true 时必须用 AIAO_VSCODE_REPORT_DIR 或 --out-dir 指定报告目录');
  return {
    url: flag('url') ?? env['AIAO_VSCODE_VERIFY_URL'] ?? 'http://localhost:4320/',
    reportDirectory: resolve(packageRoot, directory ?? 'benchmarks')
  };
}

/**
 * 挑出带错误的测量格（verify-runtimes 逐格记错误、不中断）；非空时脚本必须以非零码退出。
 * @template {{ errors: readonly unknown[] }} T
 * @param {readonly T[]} cells
 * @returns {T[]}
 */
export function failedCells(cells) {
  return cells.filter(cell => cell.errors.length > 0);
}

# 工作台验收记录

[PR #17](https://github.com/aiao-io/aiao-vscode/pull/17) · 2026-12-20 · macOS arm64

## 本轮代码检查

工作台代码 [eb72b7e](https://github.com/aiao-io/aiao-vscode/commit/eb72b7e36d407d45cdc517e1eedfcf8d2d910384) 使用 Node 26.12.0、pnpm 12.16.1 与 Playwright 1.66.0。以下为本机复核。对比矩阵与功能回归分别使用独立的输出目录。

| 检查                                              | 结果                                                                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm nx run-many -t lint typecheck scripts-test` | 七个目标通过，仓库与应用脚本各 46 项通过。                                                                  |
| `pnpm nx run aiao-vscode:coverage`                | 91 个文件，1415 项通过。语句 88.88%，分支 80.88%，函数 88.56%，行 92.13%。                                  |
| `pnpm nx run aiao-vscode:build` 与 Playwright     | 独立输出目录 dist/validation/browser 的生产包通过 18 项，含移动端、四模板、编辑器、布局与四项 GitHub 测试。 |
| `pnpm nx run aiao-vscode:test-browser`            | Chromium 实测 10 个文件、53 项通过，包括 OPFS Git、隔离、回显和工作区恢复。                                 |
| 部署检查                                          | deploy-test 8 项，verify-functions 14 项，verify-pages-routing 19 项。仅运行本地检查。                      |

## 工作台与格式化

- US-404 / US-408 的四个内置项目都跑过创建、编辑、运行、保存重开和 Git 提交。重跑入口为 `pnpm nx run aiao-vscode-e2e:e2e`。独立构建见 [verify-export](../../scripts/verify-export.mjs)，终端交互见 [verify-terminal](../../scripts/verify-terminal.mjs)。WebContainer 自带的 pnpm 8 不采用 v9 锁文件，Angular 模板对 hosted-git-info 引入的 lru-cache 指定与锁文件一致的 11.5.3。11.6.3 触发 CLI 启动时的私有字段异常，复现及修复记录见[运行时报告](runtime-verification.md)。
- US-405 的 [formatter 单测](../../src/workbench/formatter.spec.ts) 与[命令验证](../../benchmarks/browser-workbench-commands-vscode.json)覆盖语言、命令、错误处理和快捷键。正式构建的 [Chromium 断网重开](../../benchmarks/browser-workbench-offline.json)记录首次格式化加载 8 个资源块，已预热的浏览器在断网重开后用 Shift+Alt+F 修改编辑缓冲，未保存标记可见，撤销恢复原文。离线预览通过全部四个模板。复跑 `pnpm nx run aiao-vscode:verify-offline`。

## GitHub

US-406 分开记录真实匿名访问、测试接口和真实授权。不要把令牌写进命令参数、报告或截图。

PR 自审补测了[虚拟仓库后端](../../src/workbench/git/github/github-backend.spec.ts)。11 个文件合计超过 20 MiB 时，修复前打开仓库会报错，修复后只预取入口，点选后再读取二进制。暂存删除后恢复原文，工作区现在显示相对暂存区的差异。先暂存新增再删除，重新暂存会撤销新增。批量暂存中有无效路径时，暂存集保持原状。修复后后端 50 项全过，全量 91 个文件、1419 项通过，语句 88.90%，分支 80.92%，函数 88.60%，行 92.15%。

| 验证环境                      | 操作与结论                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 真实公开仓库                  | 对本地正式构建运行 `node scripts/verify-github-auth.mjs --public-only --url=http://127.0.0.1:4349`。在欢迎页输入 octocat/Hello-World，选中置顶的默认分支，核对文件树、状态栏和项目 ID。下载并解压提交源码，核验 README 及无 .git 元数据。[七步记录](../../benchmarks/browser-workbench-github-public-vscode.json)中的静态服务未提供 Pages Functions。                                                                                                                                 |
| 生产包 + Chromium + 打桩 REST | `pnpm nx run aiao-vscode:verify-github-publish` 运行[四个用例](../../../aiao-vscode-e2e/src/github.spec.ts)。用测试令牌登录后打开 22 文件仓库，首开与点选共取两个文件。编辑、保存、刷新后确认内容未丢，暂存并推送。首次写入返回 401，重登后自动重试，校验提交树、父提交与非强制更新，再以另一分支头新建分支、切换并登出。                                                                                                                                                             |
| OAuth 弹窗 + 打桩服务         | 在 Chromium 中实际打开弹窗，用测试服务模拟 GitHub 授权与 Pages Functions。取消、换码 HTTP 502 后都回到可选 PAT 的登录页。再次登录成功后，主窗口账号立即更新，登出请求撤销并清除会话。修复前弹窗成功时主窗口仍显示未登录，换码失败后也没有通知主窗口。                                                                                                                                                                                                                                 |
| 本地项目发布（打桩）          | 从 vanilla 工程分别创建[私有](../../benchmarks/github-publish-private.json)和[公开](../../benchmarks/github-publish-public.json)仓库。确认默认私有、完整替换 GitHub 初始化树、保留父提交、留在本地项目。网络记录只保留测试接口路径。                                                                                                                                                                                                                                                  |
| 隔离与并发                    | 浏览器检查同源与 GitHub API 连接策略、预览无法读取父窗口存储、测试会话加密落盘、登出删除会话。单测覆盖分支隔离、跨标签页过期保存、冲突拉取、暂存快照和大文件。重登账号不同则拒绝提交，建库返回账号不符则停止上传。超大入口不会阻止打开仓库，读取符号链接时保留链接自身。改名、移动和删除使用后端返回的快照，不重新打开远端或丢失暂存集。GitHub 返回跨域归档地址时，以同一提交的 blob 在浏览器构造 ZIP，最多 2,000 文件、单文件 2 MiB、合计 20 MiB。只读远端基线，排除暂存和本地编辑。 |
| 仍需实测                      | [线上 OAuth 探针](../../benchmarks/browser-workbench-github-oauth-vscode.json)在已部署站点验证配置、回调、授权范围、PKCE、nonce 和分页。浏览器拦截授权导航，不产生真实会话。真实 PAT、OAuth 授权与撤销、可写远端的分支与大文件字节核验、真实私有或公开建库仍需专用测试账号和明确的测试仓库。                                                                                                                                                                                          |

### 授权环境的验收步骤

1. 使用专用测试账号和允许创建分支的测试仓库。只在本机为 `verify-github-auth` 设置 `GITHUB_PAT`，令牌不作为命令参数。设置 `AIAO_VSCODE_REPORT_DIR` 指向临时目录。构建并启动本机工作台，运行 `pnpm nx run aiao-vscode:verify-github-auth --url=http://localhost:4320 --repo=OWNER/REPO`。检查登录名、头像、重载、登出后再重载和切回测试账号。没有令牌时记录 skipped。
2. 对带有同源 Pages Functions 的候选部署实际走一次 OAuth。分别取消和批准，检查工作台登录状态、重载、登出和服务端撤销结果。仅保留浏览器版本、时间、步骤和返回状态。不要保存弹窗地址、回调参数或请求头。
3. 在测试仓库从指定分支新建一次性分支。一起暂存文本和超过 512 KiB、低于 2 MiB 的测试文件并提交。独立核对 github.com 分支头、父提交与树，只比较原文件和按提交 SHA 读取的 blob 的字节数与摘要。再用另一端推进同一分支，核对冲突提示与本地缓冲。
4. 仅在允许创建仓库的测试账号下，分别验证默认私有和显式公开的无敏感内容模板。核对账号、可见性、默认分支、首个项目快照及冲突和无权提示。只记录获准公开的仓库标识，避免把私有源码写入报告。

## 系统目录选择器

US-407 在 Google Chrome for Testing 159.0.8154.6、macOS 原生目录选择器及本地正式构建上验收。使用三个独立的本机来源与临时夹具。以下各次选择都从欢迎页「导入文件夹（副本）」进入。

| 操作             | 实际结果                                                                                                                                                                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 打开选择器后取消 | 仍为「尚未打开项目」，欢迎入口保留。单测另断言没有创建调用、没有错误日志。                                                                                                                                                                                                  |
| 导入 configured  | 原配置为 React、入口 src/start.tsx。工作台内配置原样保留，预览显示该入口设置的「副本验证」。文件树包含入口、配置与 image.png，未列出 .git/HEAD 和 node_modules/exclude。二进制只读视图显示 4 bytes，逐字节保真见[目录导入测试](../../src/workbench/folder-import.spec.ts)。 |
| 导入 inferred    | 原目录仅有 src/main.ts，工作台生成的 workbench.project.json 指定 vanilla 和 src/main.ts，预览显示「入口推断」。原目录中没有新增配置。                                                                                                                                       |
| 导入 large       | 25 MiB 文件触发「文件夹内容超过 24 MiB 上限」，仍未打开项目。首次检查需手动打开问题面板查看错误，现已补充失败时主动打开面板的回归测试。                                                                                                                                     |

## 桌面与远程回显

US-410、US-411、US-412 与 US-413 使用 [aiao-desktop 固定版本](https://github.com/aiao-io/aiao-desktop/tree/3dc6bc9d669c595095197b5b58dda748dae0481b) 的隔离副本和本次工作台生产包。[三组检查摘要](../../benchmarks/browser-workbench-desktop.json)记录两个提交、应用入口 SHA-256、浏览器与逐项结果。AIAO_VSCODE_DIST 指向本机正式构建。未部署、未改桌面仓库或 Orbit 协议。

- `aiao-desktop-e2e:verify-aiao-code` 通过工作台就绪、隔离、终端、自绘标题栏、拖动、缩放、恢复、重开项目和桌面无错误共九项。
- `aiao-desktop-e2e:e2e-aiao-code-files` 通过文件夹副本、文件字节和草稿、取消与重名、归档往返、超限、独立访问、关闭取消、两种终端往返、嵌入登录边界和权限拒绝等 12 项检查。
- `aiao-desktop:gateway-overlay-host-test` 通过 10 项，覆盖 [ADESK-US-214 AC9](https://github.com/aiao-io/aiao-desktop/blob/3dc6bc9d669c595095197b5b58dda748dae0481b/requirements/stories/application/ADESK-US-214-working-tree-overlay-sync.md) 工作区注入、增量回显、冲突及清理。配合[文件夹订阅排除](../../src/workbench/mount.spec.ts)及[桌面保存协议](../../src/workbench/desktop-workspace.spec.ts)核对落点。

| 测量                                                                     | 结果                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Chromium 本机](../../benchmarks/browser-workbench-remote-worktree.json) | MessagePort 到 OPFS Git 再到 CodeMirror 正文。预热 5 次，后续 100 次按最近秩取 P95 为 253.38 ms，前 30 次同口径为 258.38 ms。[首测](../../benchmarks/browser-workbench-remote-worktree-first.json)两种口径均为 170.23 ms。已验证干净编辑器刷新、草稿保留、保存基线变化，GitHub 虚拟项目不订阅。 |
| [单机 TLS 回环](../../benchmarks/browser-workbench-remote-loopback.json) | 网关推送到编辑器匹配正文，每轮 30 个样本。高负载第一轮 P95 为 4512.96 ms，复测为 471.50 ms，复测校时上界 2 ms。两轮均保留，续票没有重连，超限拒收并说明原因。                                                                                                                                   |
| 双机局域网                                                               | 尚缺两台独立设备的机型、版本、时钟偏移和 30 次关联样本。按[桌面 LAN 套件](https://github.com/aiao-io/aiao-desktop/blob/3dc6bc9d669c595095197b5b58dda748dae0481b/requirements/plans/lan-acceptance-kit.md)验收，P95 须不超过 500 ms，并与 ADESK-US-214 阶段 C 联合关闭。                         |

回环复跑使用桌面 `gateway/browser/lan-instrument.mjs` 与 `gateway/browser/overlay-host/lan-echo.mjs --measure-editor --verify-ticket-renewal`，网关和浏览器位于同一台机器。为适配该版本的设置界面，仅在临时副本把设置页选择从 network 改成 remote-targets，并在填写地址、配对码之前分别点击 Add target、Pair…。未改变计时、样本筛选或阈值。

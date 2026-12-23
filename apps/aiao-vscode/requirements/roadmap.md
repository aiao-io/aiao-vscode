# 路线图

2026-12-20 · [需求状态](status-overview.md) · [验收记录](plans/README.md) · [PR #17](https://github.com/aiao-io/aiao-vscode/pull/17)

## 当前任务顺序

两条工作线可并行验收。每条工作线通过后，在同一个实现 PR 内更新对应 story 和状态概览。

| 工作线                                                        | 前置                                                                    | 下一步和关闭条件                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [US-406 GitHub](stories/US-406-github-remote-repositories.md) | 有权写测试分支、创建测试仓库的专用账号，以及已配置同源 OAuth 的候选部署 | 按[授权验收步骤](plans/workbench-verification.md#授权环境的验收步骤)先核对真实登录、重载、授权撤销，再核对远端分支头和大文件内容，最后验证两种可见性及错误处理。补齐 AC 1、2、9、13、16。                                                                                       |
| [US-413 远程代码回显](stories/US-413-remote-code-echo.md)     | A、B 两台独立设备同处一个局域网。使用工作台与桌面正式构建。             | 按[桌面端 LAN 验收套件](https://github.com/aiao-io/aiao-desktop/blob/3dc6bc9d669c595095197b5b58dda748dae0481b/requirements/plans/lan-acceptance-kit.md)记录两台设备、时钟偏移上界和连续 30 次关联样本。网关发出到编辑器命中内容 P95 ≤ 500 ms，随 ADESK-US-214 阶段 C 联合关闭。 |

## 合入与发布复核

- 合入前检查最新提交的格式、类型、测试、构建、开发服务与正式构建验收，以及 PR 评审意见。需求检查用 `pnpm nx run aiao-vscode:requirements-check`，它也核对故事 YAML、状态概览与本路线图是否一致。
- 生产发布另行安排。发布后在真实域名复核 COOP / COEP、Service Worker、离线与 OAuth 回调，再运行桌面端 `aiao-desktop-e2e:verify-aiao-code` 和 `aiao-desktop-e2e:e2e-aiao-code-files`。

## 边界备忘

- [US-408](stories/US-408-browser-terminal.md) 承接浏览器 WebContainer 终端，US-404 保留受控编译边界。原生扩展和任意 Nx 仓库兼容未纳入范围。
- [US-406](stories/US-406-github-remote-repositories.md) 使用 GitHub REST API。原生 Git 推送代理、PR 创建、多人协作与 AI agent 作为后续候选。
- Angular 应用外壳内要能运行 vanilla TS、React TSX、Vue SFC、Angular standalone 四种模板。新增模板、模板市场和保存时自动格式化等另行立项。
- [US-409 运行时对比](plans/runtime-verification.md)保留兼容性负例。默认运行时不变，Nodepod 仅作内部评估。

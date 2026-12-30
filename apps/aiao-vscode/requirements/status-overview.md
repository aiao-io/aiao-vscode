# 状态概览

2026-12-30 · [PR #17](https://github.com/aiao-io/aiao-vscode/pull/17) · [下一步与关闭条件](roadmap.md)

共 11 条正式故事，9 条 Done，2 条 In Review。以 `stories/` 中各故事的 YAML 状态为准，研究、模板和计划不参与统计。按[应用约定](CONVENTIONS.md#工作流)，已验收故事的 Done 随实现 PR 合并生效。此处未记录本轮合并或发布。

| 故事                                                                                                               | 状态      | 验收结果与缺项                                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | --------- | -------------------------------------------------------------------------------------------------------- |
| [VSCODE-US-001 任意文本文件都能编辑](stories/workbench/VSCODE-US-001-edit-any-text-file.md)                        | Done      | Python、Go、Shell 与无扩展名文件可编辑，BOM、换行和缩进保持不变，其余字节不动。                          |
| [US-404 浏览器本地开发工作台](stories/US-404-browser-development-workbench.md)                                     | Done      | 四模板、Git、离线、隔离与仓外构建通过。                                                                  |
| [US-405 编辑器源码格式化](stories/US-405-code-formatting.md)                                                       | Done      | 命令、快捷键、首次加载与断网重开后撤销已验证。                                                           |
| [US-406 GitHub 连接与远程仓库提交推送](stories/US-406-github-remote-repositories.md)                               | In Review | 12/17 项通过。待验证真实 PAT 与 OAuth、github.com 分支提交、大文件字节及真实建库（AC 1、2、9、13、16）。 |
| [US-407 首次进入欢迎视图：导入文件夹副本、最近项目与 Demo 初始化](stories/US-407-first-run-welcome-open-folder.md) | Done      | macOS 原生目录选择完成取消、配置、推断、二进制与超限验收。                                               |
| [US-408 浏览器 Node 交互终端与项目运行信息](stories/US-408-browser-terminal.md)                                    | Done      | 项目终端、文件往返、交互与停止已验，WebContainer 的 Angular 依赖问题已修复。                             |
| [US-409 浏览器运行时切换与对比](stories/US-409-browser-runtime-comparison.md)                                      | Done      | 四种运行方式各跑四模板三轮，另两种各跑三次最小冒烟。兼容性失败保留在报告中。                             |
| [US-410 作为集成应用嵌入 Aiao Desktop](stories/US-410-desktop-embedding.md)                                        | Done      | 桌面嵌入握手、就绪、隔离和终端通过。                                                                     |
| [US-411 在 Aiao Desktop 的透明窗口里自绘标题栏](stories/US-411-desktop-transparent-window.md)                      | Done      | 自绘标题栏、窗口拖动、缩放还原与重开通过。                                                               |
| [US-412 桌面文件复制与嵌入能力边界](stories/US-412-desktop-file-copy.md)                                           | Done      | 桌面文件副本、取消、重名、归档、权限和嵌入边界通过。                                                     |
| [US-413 远程代码变更回显](stories/US-413-remote-code-echo.md)                                                      | In Review | 9/10 项通过。尚缺两台独立设备的局域网实测，要求 30 次 P95 ≤ 500 ms，随 ADESK-US-214 阶段 C 联合关闭。    |

## 证据入口

- [工作台验收记录](plans/workbench-verification.md)区分真实公开仓库、打桩写入、原生选择器、桌面端回归、本机浏览器与 TLS 回环。
- [浏览器运行时对比](plans/runtime-verification.md)包含选型建议、测试口径、兼容性负例及复跑命令。

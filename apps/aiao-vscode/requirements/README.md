# Aiao VSCode 需求管理

这里维护 aiao-vscode（浏览器开发工作台应用）的用户故事、研究报告与状态。当前状态、未完成 AC 与关闭条件见[状态概览](status-overview.md)，接下来做什么见[路线图](roadmap.md)。

本应用承接 aiao-io/rxdb 仓库根 [requirements](https://github.com/aiao-io/rxdb/blob/3e75ddd35af44a056dc4794555642fde17c15e35/requirements/README.md) 里登记的 US-404 手工开发工作台切片；需求原文迁移到本目录的 `stories/`，rxdb 的 `requirements/` 不再重复维护这条故事，两边通过链接关联。底层编辑器（[US-402](https://github.com/aiao-io/rxdb/blob/3e75ddd35af44a056dc4794555642fde17c15e35/requirements/stories/ui/US-402-code-editor.md)）、Git + OPFS 研究与 RxDB 能力仍归 rxdb 的 [requirements](https://github.com/aiao-io/rxdb/blob/3e75ddd35af44a056dc4794555642fde17c15e35/requirements/README.md) 管理，本应用只负责组合与验收。

## 目录结构

| 文件                                                                                     | 回答的问题                                                                                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [status-overview.md](status-overview.md)                                                 | 每条故事**现在是什么状态**、哪些在做、哪些卡住                                                         |
| [roadmap.md](roadmap.md)                                                                 | **接下来做什么**、什么必须排在什么前面                                                                 |
| [vivari-comparison-research.md](vivari-comparison-research.md)                           | Vivari 与本工作台的功能、实现差异、可借鉴设计和验证边界                                                |
| [vscode-extension-compatibility-research.md](vscode-extension-compatibility-research.md) | VS Code 插件兼容路线、保留 CodeMirror 的适配成本与验证范围                                             |
| [dockview-view-container-research.md](dockview-view-container-research.md)               | 侧栏区块折叠、调高、排序及与底部面板双向拖放的实现路线                                                 |
| [stories/](stories/)                                                                     | 用户故事与可行性研究（**状态真相源**，模板见 [story.template.md](stories/story.template.md)）          |
| [epics/](epics/)                                                                         | 本应用自己的史诗（目前只有 [epic.template.md](epics/epic.template.md)；存量故事挂在 rxdb 的 epic-003） |
| [CONVENTIONS.md](CONVENTIONS.md)                                                         | 应用级增量约定：`VSCODE` 编号前缀与编号段、工作流、提交关联、需求门禁                                  |
| [plans/](plans/README.md)                                                                | 实施计划、验收记录与历史归档（不是 story，不参与状态统计）                                             |
| [reviews/](reviews/README.md)                                                            | 应用旧 review 记录入口；新问题写仓库根 `requirements/reviews/`                                         |
| [code-scanning/](code-scanning/README.md)                                                | GitHub CodeQL 告警工作集（open 才留文件，关闭即归档删除）                                              |
| [../benchmarks/](../benchmarks/)                                                         | 验收证据：导出 / Git / 离线 / 保存 / SCM / 键盘的验证报告快照                                          |

## 状态定义

见本目录的 [CONVENTIONS.md](CONVENTIONS.md#状态定义)：沿用 aiao-io/rxdb 根 [CONVENTIONS.md](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/CONVENTIONS.md) 的状态集合（story 五态：`Backlog` / `In Progress` / `In Review` / `Done` / `Blocked`），真相源为故事 YAML 的 `status` 字段，本目录的派生视图不独立维护。

2026-11-17：[US-412 桌面文件复制与嵌入边界](stories/US-412-desktop-file-copy.md) 已完成本地自动验收，与 ADESK-US-208 共用逐 AC 证据；按根规范保持 In Review 待评审合并，本轮未发布。

## 怎么管

目录结构与规则由 aiao-io/rxdb 的[应用级需求模板](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/app-template/README.md)实例化，应用级增量（编号前缀 `VSCODE`、领域编号段、存量故事的处理、提交关联）写在 [CONVENTIONS.md](CONVENTIONS.md)，其余沿用 rxdb 根约定。

## 需求门禁

`pnpm nx run aiao-vscode:requirements-check` 核对本目录与仓库根 `requirements/` 下 Markdown 的本地链接目标存在（模板按复制到的目录解析）；需求文档（含模板、frontmatter、代码块）里出现的每一处 `github.com/aiao-io/rxdb` 或 `raw.githubusercontent.com/aiao-io/rxdb` 都会被检查，不论写法、也不论 GitHub 是否把它渲染成链接：文件引用要钉登记过的 40 位提交 SHA，放行页面之外的写法一律报错（规则见 [CONVENTIONS.md](./CONVENTIONS.md)；CI 的 main job 也跑）。故事结构（YAML、AC 编号、依赖、派生视图数字）还没有自动校验，原因与人工核对方式见 [CONVENTIONS.md](CONVENTIONS.md#需求门禁)。

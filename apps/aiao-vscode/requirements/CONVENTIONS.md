# 应用级约定（Conventions）

本文件是 aiao-vscode 需求目录（`apps/aiao-vscode/requirements/`）的**增量约定**，只写与 aiao-io/rxdb 根 `requirements/` 不同的规则；命名、状态、写作规范与根完全一致，见 rxdb 的 [requirements/CONVENTIONS.md](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/CONVENTIONS.md) 与 [requirements/README.md](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/README.md)，不重复定义。本文件由 rxdb 的 [app-template/CONVENTIONS.md](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/app-template/CONVENTIONS.md) 实例化，应用短前缀 `VSCODE` 取 `VSCODE`。

## 文档类型与编号段

应用内四类带编号的文档沿用根的四类结构，id 前缀加上应用短前缀 `VSCODE`：

| 类型           | id 前缀           | 编号段 / 规则                                                                              | 目录                                        |
| -------------- | ----------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------- |
| 用户故事 story | `VSCODE-US-XXX`   | 按领域分段（见下）                                                                         | `stories/<domain>/`                         |
| 史诗 epic      | `VSCODE-EPIC-XXX` | 递增，与 `epics/*.md` 文件名一致                                                           | `epics/`                                    |
| review 记录    | `RV-<uuid>`       | 沿用根规范：应用的新问题也写在仓库根；应用目录里的旧 ID 保留                               | 仓库根 `requirements/reviews/<projectKey>/` |
| code-scanning  | `CS-XXX`          | 与 GitHub code scanning 告警 `number` 一一对应；工作集条目，关闭后归档进 README 并删除文件 | `code-scanning/`                            |

`stories/` 子目录按应用自己的领域划分，每个领域分配一段 100 个编号，新增故事按目录就近取未占用编号，不强制重排：`workbench/` VSCODE-US-001~099（编辑器、布局、导出、离线）、`runtime/` VSCODE-US-101~199（终端与运行时宿主）、`integration/` VSCODE-US-201~299（GitHub、Aiao Desktop 嵌入与远程回显）。

**存量故事**：`stories/` 根下的 US-404～US-413 是从 aiao-io/rxdb 迁来时的平台编号，保留原 ID、原文件位置与 `epic: epic-003-ui-developer-tools`（rxdb 的史诗），不重新编号——aiao-desktop 等仓库的需求按这些 ID 引用它们。新故事一律用 `VSCODE-US-XXX`。

## 命名规范

- 用户故事：`VSCODE-US-XXX-description.md`
- 史诗：`VSCODE-EPIC-XXX.md`
- review：新问题统一写本仓库根 `requirements/reviews/<projectKey>/RV-<uuid>.md`，命名、状态与转移表见 rxdb 的 [requirements/CONVENTIONS.md](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/CONVENTIONS.md)；应用目录里的旧记录按原 ID 就地处理，关闭后保留处置。
- code-scanning：`CS-XXX-*.md`（编号与 GitHub 告警 number 对应）

其余与根一致：不用字母后缀文件（大故事文件内分「交付阶段」）；辅助文件与所属 story 同目录、无 frontmatter、不进状态统计；计划与验收记录放 `plans/`，不参与状态统计。

## 状态定义

五态（`Backlog` / `In Progress` / `In Review` / `Done` / `Blocked`）与真相源规则与根一致：story 的 YAML `status` 是唯一真相源，`status-overview.md`、`roadmap.md`、`capability-matrix.md`、`verification-report.md` 与各 epic 文件都是派生视图（本应用目前有 `status-overview.md` 与 `roadmap.md`）。见 rxdb 的 [requirements/CONVENTIONS.md「状态定义」](https://github.com/aiao-io/rxdb/blob/bc30421ef23bed54ea596377141a8b91e7f42eb6/requirements/CONVENTIONS.md#状态定义)。

## 工作流

1. 从 [story.template.md](stories/story.template.md) 复制出新 story，选正确领域目录、未占用编号。
2. 完整填写 frontmatter（id / title / status / priority / epic / created / updated / tags）、目标、AC 表、范围边界、实现文件。
3. 推进过程中持续更新 `status`、`priority`、`updated`、`References`。
4. 当前承诺的 AC 全部 ✅ 时，在实现 PR 内把 YAML `status` 改成 `Done` 并补 PR 链接，合并即生效；`In Review` 只留给仍有未 ✅ 的 AC、或硬依赖尚未 `Done` 的故事（见上文「状态定义」）。

## 提交与 PR 关联方式

story ID 是仓库内的需求编号，不是 GitHub issue 编号。**不要**写成 `Closes #VSCODE-US-001`。

```text
feat(aiao-vscode): implement ...

Refs: VSCODE-US-XXX
```

存量故事照写原 ID（`Refs: US-413`）。PR 标题和 PR 内每个提交的首行都必须符合 Conventional Commits，冒号后恰好一个 ASCII 空格（`.github/workflows/pr-title.yml`，type / scope 清单见仓库根 `scripts/commitizen.mjs`）。PR 描述加 `## Related Stories` 小节列出关联 story。

## 需求门禁

更新需求后运行 `pnpm nx run aiao-vscode:requirements-check`（`apps/aiao-vscode/scripts/check-requirements.mjs`，CI 的 main job 也跑）。它核对两类内容。

**故事与派生视图**（`scripts/check-stories.mjs`）：frontmatter 字段齐全、取值与日期有效；`id` 与文件名一致且唯一，存量 US-404～US-413 之外必须是 `VSCODE-US-XXX`，史诗要在 `epics/` 里；AC 状态只用 ✅ / ⚠️ / ⬜，`Done` 不能有未通过的 AC，`In Review` 必须还有；`status-overview.md` 的故事清单、标题、状态、合计、「N/M 项通过」与待验 AC 编号，以及 `roadmap.md`「当前任务顺序」列出的未完成故事，都要和 YAML 与 AC 表一致。验收标准写在别的仓库的存量故事登记在脚本的 `EXTERNAL_ACCEPTANCE`（目前只有 US-412）。

**链接**：核对本目录与仓库根 `requirements/` 下 Markdown 的本地链接目标存在（模板按复制到的目录解析，如 `stories/<domain>/`），以及需求文档（含模板、frontmatter、代码块）里出现的每一处 `github.com/aiao-io/rxdb` 或 `raw.githubusercontent.com/aiao-io/rxdb`（0.0.30 起平台迁去的 `aiao-io/aiao` 同样）都会被检查，不论写法、也不论 GitHub 是否把它渲染成链接：在原文上逐行解码 HTML 实体、把 `\` 换成 `/`、解码 `%XX` 中的 ASCII 字母数字与 `-._~` 之后，按位置找出每一处主机加仓库名（主机、owner、repo 之间可以有多个斜杠），读路径段判定（连续的 `/` 折叠，每段读到空白、`?`、`#`、引号、括号等边界字符为止，段里可以有中文，判定前做百分号解码）——文件引用（`blob`、`tree`、`raw`、`blame` 与 `raw.githubusercontent.com`）必须钉 40 位提交 SHA，且这个 SHA 在脚本里该仓库的登记名单（`PINNED_RXDB_COMMITS` / `PINNED_AIAO_COMMITS`，互不通用）里登记过（模板里允许 `<…>` / `XXX` 占位），只校验 SHA、不核实路径；`pull/<N>`（子页只允许 `files`、`commits`、`checks`）、`issues/<N>`、`commit/<40 位 SHA>`、`actions/runs/<N>` 与仓库根放行；任何一段是 `.` / `..` 都报错；其余一律报「无法识别」（fail closed）。注意 `…/pull/275，已合并` 这种写法会被判为无法识别：GitHub 也会把后面的中文并进链接，渲染出的是坏链接，在 URL 后面加空格即可。报错带文件、行号、原文片段与修正提示。`*.template.md` 里带占位符的相对链接跳过可达性检查。故事之间的硬依赖与 `capability-matrix.md` 没有自动校验，改动时按下面的「变更步骤」人工核对。通过结构门禁不等于通过真实能力验收。

## 变更步骤

1. 修改对应 story 的范围、AC、YAML `updated` 与 `status`。
2. 更新所属 Epic 的目标勾选、`status-overview.md`、`roadmap.md` 与 `capability-matrix.md`（若产品能力变更）。
3. 检查本地链接并运行应用门禁；文档不能用上游故事的 ✅ 代替本应用实测。

## 模板位置

| 类型          | 模板                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| story         | [stories/story.template.md](stories/story.template.md)                                                               |
| epic          | [epics/epic.template.md](epics/epic.template.md)                                                                     |
| review        | 仓库根 [requirements/reviews/review.template.md](../../../requirements/reviews/review.template.md)（应用不另放副本） |
| code-scanning | [code-scanning/code-scanning.template.md](code-scanning/code-scanning.template.md)                                   |

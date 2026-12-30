---
id: VSCODE-US-001
title: 任意文本文件都能编辑
status: Done
priority: High
epic: VSCODE-EPIC-001
created: 2026-12-30
updated: 2026-12-30
tags: [workbench, editor, encoding, desktop]
---

# 用户故事：任意文本文件都能编辑

## 作为/我想要/以便

**作为** 在 Aiao Code 里打开自己项目的开发者
**我想要** 直接编辑 Python、Go、Shell、没有扩展名的脚本等任意文本文件
**以便** 不用为了改这几个文件换到别的编辑器

此前工作台按扩展名判断：不在名单里的文件一律显示「二进制文件」，只能看大小。名单只有网页项目常见的十几种。

## 范围边界

### In Scope

- 按内容判断：严格的 UTF-8 且不含 NUL 就是文本，与源代码管理的差异视图同一标准。
- 保存后 BOM 与换行方式不变，两种编辑器一致。
- 缩进跟着文件走：已用制表符缩进的文件继续用制表符，Go 与 Makefile 的新文件默认用制表符。
- 常见语言的语法高亮和状态栏语言名称，文件图标与编辑器共用一张扩展名表。

### Out of Scope

- GBK、UTF-16 等其他编码的编辑。它们仍显示为二进制文件，字节原样保留。
- 编辑 GitHub 仓库里的符号链接。它们按字节保留，搜索替换不会改掉链接目标。
- 按首行（shebang）识别没有扩展名的脚本语言，这类文件按纯文本编辑。
- 新语言的语言服务、格式化与运行。

## 验收标准

| #   | 前置条件                                                 | 操作                     | 预期结果                                                 | 状态 |
| --- | -------------------------------------------------------- | ------------------------ | -------------------------------------------------------- | ---- |
| 1   | 项目里有 Python、Go、Shell、空文件和没有扩展名的文本文件 | 打开、编辑、保存并重开   | 都能编辑，保存后的内容与编辑内容一致                     | ✅   |
| 2   | 项目里有图片、GBK 编码的文本和含 NUL 的文件              | 打开这些文件，再保存项目 | 显示为二进制文件，字节不变                               | ✅   |
| 3   | 文件带 BOM、以 CRLF 换行                                 | 在两种编辑器里各改一行   | 只有改动的那一行变化，BOM 与换行方式不变，光标不跳       | ✅   |
| 4   | 同 AC 1                                                  | 在两种编辑器里打开       | Python、Go、Shell 有语法高亮，状态栏显示语言名称，不报错 | ✅   |
| 5   | 在 Aiao Desktop 里用 Aiao Code 打开远程文件夹            | 编辑并保存同类文件       | 远程文件的字节与编辑内容一致，没改的文件不写             | ✅   |
| 6   | Makefile 与两个空格缩进的文件同时打开着                  | 在两种编辑器里按 Tab     | 各自按自己的缩进输入，状态栏显示一致                     | ✅   |

状态符号：⬜ 未开始 / ⚠️ 进行中或有保留 / ✅ 通过

验收证据：

- AC 1～4、6：正式构建上的 `apps/aiao-vscode-e2e/src/workbench-suite.mjs` 的 `runTextFilesCase`，复验命令 `pnpm nx run aiao-vscode-e2e:e2e`；字节往返、换行与缩进的规则另有 `file-encoding.spec.ts`、`editor-text.spec.ts`、`editor-switcher.spec.ts`。
- AC 5：`desktop-workspace.spec.ts` 覆盖本仓库这一侧。整条链路用本故事的正式构建、真实桌面与真实网关在本机跑通，见 [ADESK-US-224 的验收记录](https://github.com/aiao-io/aiao-desktop/blob/next-mica/requirements/plans/ADESK-US-224-evidence.md)。

## 技术笔记

- 判断只在 `decodeFileBytes` 一处，浏览器 Git、GitHub、桌面工作区、导入文件夹和终端回写都经过它。
- 编辑器只收到不带 BOM 的 LF 文本，写回时由 `editor-text.ts` 换算。CodeMirror 会把换行都改成 LF，Monaco 会去掉 BOM，不能把原文直接交给它们。
- 混用换行的文件，编辑后统一成较多的那一种。没有编辑或撤销回原样就不改写。
- Monaco 的缩进要设在模型上。写进 `monaco.editor.create` 的选项会成为全局配置，改掉其他已打开的文件。
- 数据文件现在也参与搜索，命中只显示前 1000 处，长行只显示命中附近；全部替换不受这个上限影响。
- TOML 在 Monaco 里没有自带语法，按 INI 高亮。

## 实现文件

- `apps/aiao-vscode/src/workbench/git/file-encoding.ts` — 按内容区分文本与二进制
- `apps/aiao-vscode/src/workbench/editor-text.ts`、`editor-switcher.ts` — BOM 与换行换算
- `apps/aiao-vscode/src/workbench/workbench-language.ts` — 扩展名到语言的映射
- `apps/aiao-vscode/src/workbench/monaco-editor.ts` — Monaco 的语言名换算、每个文件自己的缩进，固定使用 LF
- `apps/aiao-vscode/src/workbench/workbench-search.ts` — 限制显示的命中数

## References

- [ADESK-US-224 用 Aiao Code 打开远程文件夹开发](https://github.com/aiao-io/aiao-desktop/blob/next-mica/requirements/stories/application/ADESK-US-224-remote-folder-in-aiao-code.md)，它的 AC 16 依赖本故事

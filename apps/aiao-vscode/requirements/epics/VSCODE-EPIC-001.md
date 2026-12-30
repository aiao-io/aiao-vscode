---
id: VSCODE-EPIC-001
status: In Progress
startDate: 2026-12-30
targetDate: TBD
owner: jimmy
---

# 编辑任何项目的源码

## 愿景

打开的项目来自本机文件夹、GitHub、Aiao Desktop 的本地仓库或远程文件夹，不限于工作台自带的四种网页模板。里面的源码、脚本和配置都能直接编辑并原样保存。

## 目标

- [x] 任意文本文件都能编辑，其余文件的字节不被改动（[VSCODE-US-001](../stories/workbench/VSCODE-US-001-edit-any-text-file.md)）
- [ ] 大项目按需载入，打开后随外部改动更新（**尚无故事认领**，需求来自桌面端的远程文件夹）

## 故事

> 本清单只列范围，**不带状态**。状态见 `status-overview.md`（真相源是各 story 的 YAML `status`）。

- [VSCODE-US-001 任意文本文件都能编辑](../stories/workbench/VSCODE-US-001-edit-any-text-file.md) (High)

## 非目标

- 运行 Python、Go 等语言，以及它们的语言服务、格式化与调试。

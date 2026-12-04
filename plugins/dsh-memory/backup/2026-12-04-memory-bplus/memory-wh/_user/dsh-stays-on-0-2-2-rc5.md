---
name: dsh-stays-on-0-2-2-rc5
title: DSH 版本策略：留在 0.2.2-rc.5，不升级
description: 用户决定本机 DSH 保持在 0.2.2-rc.5，不跟进升级，除非其明确要求
type: user
status: candidate
created: 1795909662345
updated: 1795909662345
---

2026-11-29 决定：本机 DSH 保持在 `0.2.2-rc.5`，不升级到 `0.2.3-alpha.3`，也不跟进后续版本更新，除非用户明确要求。

背景事实（2026-11-29 核对）：
- registry `latest` 与 `next` 均为 `0.2.2-rc.5`，与已装版本一致；正式通道无新版本。
- 仅存在预发布 `0.2.3-alpha.3`（2026-11-28 发布）。
- 不升级的关键因素：alpha.2 起要求 Node.js `26.13.1+`（本机 `v26.12.1` 不满足）；alpha 系列引入 React 19、插槽 DOM 层级变化、工具扩展接口改为 Native/PTC 注册表、`apply_patch` 默认化，会导致本机本地插件（quality-bar / gpt-review / ai-tips / quota-sidebar / config-autobackup、auto-memory-wh）与 Computer Use 补丁需要返工。
- 用户未给出未来升级的时间点或条件。

执行约束：
- 不得自行升级 DSH，不得为跟进新版本改动安装目录或 profile。
- 用户询问新版本时只报告事实与影响，等待其明确指示再动手。
- 详细分析见 `D:\ds_research\task-logs\2026-11-29-dsh-alpha-changes.md`。

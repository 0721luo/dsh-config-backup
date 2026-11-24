# DSH 定制与 Computer Use 优化：最终交付说明

> 日期：2026-11-25。本机 DSH **0.2.2-rc.5**（当日从 rc.3 升级，自检通过），Web profile，工作区 `D:\ds_work`。
> 仓库：https://github.com/0721luo/dsh-config-backup（Private）。所有改动前均已备份，回滚点见文末。

## 一、完成矩阵

| # | 目标 | 结果 | 验证证据 |
|---|---|---|---|
| ① | 增强默认提示词，让模糊需求也能产出好结果 | ✅ `@local/dsh-quality-bar` 注入“默认质量契约”7 条（含全中文） | 子代理 system prompt 中确认存在第 1、7 条 |
| ② | 右栏可折叠/可缩放 AI 技巧贴士框 | ✅ `@local/dsh-ai-tips`（右栏 tab，可整体/分组折叠、紧凑切换、分隔条调宽） | UIA 命中 `TabItem "AI 技巧"` 与面板标题文本 |
| ③ | 模糊需求补全/SOP 框架 | ✅ 技能 `vague-requirement-sop`（8 阶段、3 个人工检查点、loop、默认假设表） | 技能目录中出现，触发词可用 |
| ④ | Computer Use token 优化 | ✅ 工具 26→13；observe -40%；batch 收尾 -70%；compact 树 -38%；右键菜单自动观察；OCR 升格 elementId；OCR 编译修复 | 见 `patches/CU-OPTIMIZATION.md` 的实测表 |
| ⑤ | 配置备份到 GitHub + 创造模式自动备份 | ✅ 私有仓库已推送；`@local/dsh-config-autobackup` 已触发 3 次快照 | 远程 `main=2d2bb82`；快照 `creator-session:cordis` |
| ⑥ | 评估并更新 DSH | ✅ 已升级到 0.2.2-rc.5；`post-upgrade-check.mjs` 自检 `ok:true`；`dsh-find-plugin` 被跳过（预期） | 自检 JSON：版本 rc.5、18 bundles、8 本地插件、CU 补丁在、memory 在、dump-config 通过 |
| + | 跨会话长期记忆 | ✅ `@local/dsh-memory` + `~/.dsh/memory/long-term.md`，改文件下一轮生效 | 子代理确认其系统提示含记忆段 |

## 二、新增组件

| 组件 | 位置 | 作用 |
|---|---|---|
| `@local/dsh-quality-bar` | `plugins/dsh-quality-bar` | 系统提示 order 100 注入默认质量契约与中文约束 |
| `@local/dsh-ai-tips` | `plugins/dsh-ai-tips` | 右栏“AI 技巧”面板 |
| `@local/dsh-config-autobackup` | `plugins/dsh-config-autobackup` | 创造模式（cordis）会话触发配置快照 |
| `@local/dsh-memory` | `plugins/dsh-memory` | 跨会话长期记忆注入 |
| `vague-requirement-sop` | `skills/vague-requirement-sop` | 模糊需求 SOP |
| 备份工具集 | `D:\ds_work\dsh-config-kit` | backup / build-repo / publish / verify / apply-cu-patch / export-prompt |
| CU 补丁 | `patches/` | 重装插件后可用 `apply-cu-patch.ps1` 重放 |

## 三、日常使用与维护

1. **改提示词**：编辑 `D:\ds_work\dsh-quality-bar\index.js` 的 `TEXT`，重启 DSH 生效；改中文约束也可改 persona 覆盖。
2. **右栏面板**：页面刷新后出现“AI 技巧”；改内容在 `D:\ds_work\dsh-ai-tips\client.js` 的 `SECTIONS`，刷新即生效。
3. **更新长期记忆**：直接编辑 `~/.dsh/memory/long-term.md`（不要放凭据），下一轮生效。
4. **手动备份**：`node D:\ds_work\dsh-config-kit\backup.mjs --reason manual`。
5. **更新仓库**：`node D:\ds_work\dsh-config-kit\build-repo.mjs` → `cd repo && git push`。
6. **重装 CU 插件后**：`powershell -ExecutionPolicy Bypass -File D:\ds_work\dsh-config-kit\apply-cu-patch.ps1`，再重载 MCP。
7. **恢复新机**：按仓库 `RESTORE.md`。

## 四、已知限制与未执行项

- **DSH 已升级到 0.2.2-rc.5**：`post-upgrade-check.mjs` 自检 `ok:true`；`dsh-find-plugin` 因 `dsh-tools` 版本范围不匹配被跳过（预期，可在设置中停用）；CU 插件提示 `hostBridgeUnverified: 0.2.2-rc.5`，工具实测可用。
- 安全整改仅报告、未改行为（用户要求保留 NapCat / jet-hub）：明文 OneBot token、`.credentials.yaml` 备份、ACL、自动领券。
- CU 右键菜单依赖菜单在 600ms 内出现；自绘菜单可能仍读不到，可退回 OCR。
- compact 树省略空字段与默认布尔，依赖固定字段时用 `detailLevel:"full"`。
- 右栏面板与 quality-bar 的视觉/语言效果属模型行为，无法 100% 保证（提示词只能强约束）。

## 五、回滚点

| 项 | 回滚 |
|---|---|
| CU 源码 | `server.mjs.bak-cu-token-20261125`、`windows-uia.ps1.bak-cu-compact-20261125`；或 `git apply -R patches/*.patch` |
| CU 工具集 | profile 补丁里 `toolPreset` 改回 `full` |
| 新增插件 | `设置 → 插件` 停用，或从 `package.json` 移除后重装 |
| 配置 | `D:\ds_work\dsh-backup\pre-2026-11-25` 与仓库 `config/` |
| DSH 版本 | `npm install -g @deepseek-ai/dsh@0.2.2-rc.3` |

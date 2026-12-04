# DSH 跨会话长期记忆

> 由 `@local/dsh-memory` 注入；手写维护，不写凭据。运维、插件与版本细节见 `D:\ds_work\dsh-config-kit\OPS.md`。
> 最后更新：2026-12-04（方案 B+：常驻只留本文件 + 项目 `docs/STATUS.md`）

## 用户

- GitHub `0721luo`；备份仓库 https://github.com/0721luo/dsh-config-backup（Private）。
- 偏好：全中文；自然、少 AI 味；报告要书面总结；提问选项 ≤6、方案 ≤4；安全取舍由用户拍板；需要人动手的步骤提前提醒；练习式学习先批改已答题目再进下一讲。
- 安全：不写凭据、不外传数据；NapCat 与 jet-hub 保留。

## 环境

- DSH 0.2.2-rc.5，安装 `C:\Users\luoyi\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh`；Profile `C:\Users\luoyi\.dsh\profiles\web`；GUI http://127.0.0.1:3080；工作区 `D:\ds_work`；Node v26.12.1。
- 版本策略：留在 0.2.2-rc.5，不跟进预发布；升级阻塞与依据见 OPS。

## 规则指针

- 系统提示词：第 1–10 条质量契约（`@local/dsh-quality-bar`）+ 第 11 条 GPT 协作审查（`@local/dsh-gpt-review`）。
- 技能：`vague-requirement-sop`（含 S6.8 交付后整理与状态回写）、`gpt-collab-review`（审查简报/通道/降级链）。
- 任务日志：项目内 `task-logs/`；模板 `D:\ds_work\task-logs\template.md`。
- 项目状态：各项目 `docs/STATUS.md`（六行，模板在 `dsh-config-kit\templates\STATUS.md`）。

## 记忆方案

- 2026-12-04 起 B+：常驻只加载本文件；项目细节写回 `docs/STATUS.md`；`dsh-auto-memory-wh` 已从 bundle 移除，目录与安装包留档。
- 2026-12-18 复核：若两周内出现“两件独立任务需要跨项目查历史”，再以纯检索形态恢复 WH（不注入、不自动写）。台账与快照见 `D:\ds_work\dsh-memory\task-logs\`、`D:\ds_work\dsh-memory\backup\2026-12-04-memory-bplus\`。

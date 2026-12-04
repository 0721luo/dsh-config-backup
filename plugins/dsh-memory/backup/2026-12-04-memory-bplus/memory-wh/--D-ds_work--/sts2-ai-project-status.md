---
name: sts2-ai-project-status
title: STS2 铁甲 A10 离线 AI 项目阶段状态：P0-1 关、P0-3 部分关、训练达标
description: STS2 铁甲 A10 离线 AI 项目阶段状态：P0-1 关、P0-3 部分关、训练达标
type: project
status: candidate
created: 1795845325739
updated: 1795845325739
---

项目：D:\ds_work\sts2-ai（STS2 铁甲 A10 no-SL AI，离线训练+模拟器+真机轨迹回放）。

## 状态（2026-11-29）
- P0-1（完整轨迹/宏观界面/legal[]）：**关闭**。GPT-6.2-SOL v0.18 判定；217 轨迹、11,464+ 战斗行全带 legal、11,442 玩家动作全命中、零重载、四类宏观选择可追溯、审计严格。
- P0-3（离线-真机双侧契约）：**部分关闭**。全量 191 场严格回放：可判定 58、一致 43（74%）；分层 1-3 层 94%、4-6 层 47%、7+ 层 40%。
- 训练：**达标**。`train/train_combat.py` 支持 seed/resume/stop-after；同种子续训与连续训练一致（loss 0.8901 / val 1.1337）。

## 关键工程事实
- 模拟器 `sim/engine.py`（铁甲 88/90 卡、20 敌人、12 遭遇）；环境 `sim/env.py`。
- 真机采集：mod `mods/Sts2AiBridge` + `tools/run_episodes.py`；轨迹 `data/traj/*.jsonl`。
- 回放工具：`sim/replay.py`（单点）、`sim/replay_det.py`（连续）、`sim/replay_strict.py`（整场逐字段，含 `--manifest` 固定回归集）。
- 记录器关键字段：`snap`（执行后快照，消除队列时差）、`autoplay`（效果自动打出的牌）、`relics`、`hand_up/draw_up/discard_up`、`shuffle`。
- 校验工具：`tools/validate_traj.py`、`tools/audit_episode.py`、`tools/contract_check.py`、`tools/contract_dataset.py`、`tools/p0_evidence.py`、`tools/diff_analysis.py`。
- 分项日志：`STS2_SIM_TRACE=1` → `Combat.trace`（伤害 base/str/weak/shrink/vuln；格挡 base/dex/fasten/frail）。

## 已定位但未修完的差异（15 例，登记在 docs/decisions/p0-3-diff-registry.md 与 p0-3-analysis.md）
- 多层能力叠加（黑暗拥抱/疼痛之感/坚定之躯/束紧）+ 升级牌抽牌数；
- 47 个"未实现/近似卡"是覆盖面上限主因；
- 遗物只实现 VAJRA/BRONZE_SCALES，高频遗物（KALEIDOSCOPE/FRESNEL_LENS/HEFTY_TABLET）未建模；
- 3 个敌人（PhantasmalGardener/PhrogParasite/Byrdonis）为简化循环，已标 approx。

## 教训
- 改 `cards_manual.json` 或 `Recorder.cs` 不要用 PowerShell 多行替换（会留残引号/插错位置），一律用 edit 工具。
- `fight_state` 的 `relics`、`snap`、`autoplay` 三类字段缺一不可，否则回放会出现无法解释的 1-2 点差。

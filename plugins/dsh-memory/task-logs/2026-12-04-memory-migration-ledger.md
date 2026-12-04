# 记忆迁移台账（2026-12-04，B+）

源目录：`C:\Users\luoyi\.dsh\memory-wh`
去向说明：全局=`~/.dsh/memory/long-term.md`；项目=各项目 `docs/STATUS.md`；运维=`D:\ds_work\dsh-config-kit\OPS.md`；归档=目录保留、不再注入；删除=观察期后处理。

## 用户级（`_user/`，15 条）

| 源文件 | 内容 | 去向 |
|---|---|---|
| gpt-collaboration-review-default.md | 默认让 GPT 负责审查 | 归档（第 11 条 + 技能已覆盖） |
| prefers-low-ai-tone-chinese-writing.md | 中文自然、少 AI 味 | 全局（偏好） |
| prefers-simple-written-report-summaries.md | 报告要书面总结 | 全局（偏好） |
| dsh-stays-on-0-2-2-rc5.md | DSH 留在 rc.5 不升级 | 全局一句 + 运维（完整依据） |
| project-summary-39429eb1….md | Hitbox 改买成品 | ds_byside STATUS |
| remind-before-manual-assembly-steps.md | 动手步骤提前提醒 | 全局（偏好） |
| mechanical-review-must-include-kinematics.md | 机械审查要做运动学验证 | ds_byside STATUS + 归档原文 |
| project-summary-713a21b3….md | 交易成本拖累 | tuling_work STATUS |
| project-summary-ae96aed5….md | 官方评分指标 vs 收益率 | tuling_work STATUS |
| user-decides-security-tradeoffs.md | 安全取舍由用户拍板 | 全局（偏好） |
| project-summary-c47af630….md | STL 切片定位 | ds_byside STATUS + 归档原文 |
| project-summary-c48bb96a….md | 审查交子代理/行为约束 | 归档（技能已覆盖） |
| project-summary-a8a1c729….md | QQ 群列表卡死 | 观察期后删除 |
| project-summary-b51dcbd7….md | 计算物理课程作业流 | 课程 STATUS |
| project-summary-d4c9aad0….md | 练习先批改再下一讲 | 全局（偏好）+ tuling_work STATUS |

## 项目级（9 条）

| 源文件 | 内容 | 去向 |
|---|---|---|
| `--D-ds_work--/sts2-ai-project-status.md` | STS2 阶段状态 | `D:\ds_work\sts2-ai\docs\STATUS.md` |
| `--D-ds_work--/dsh-codex-review-channel-policy.md` | 审查通道策略 | 归档（技能已覆盖） |
| `--D-ds_byside--/hitbox-diy-project-decisions.md` | Hitbox 采购与验收 | `D:\ds_byside\docs\STATUS.md` |
| `--D-ds_byside--/stl-orientation-verify-by-slicing.md` | STL 定向 | `D:\ds_byside\docs\STATUS.md` |
| `--D-tuling_work--/dev-score-weighting-definition.md` | 开发分口径 | `D:\tuling_work\docs\STATUS.md` |
| `--D-tuling_work--/roundtrip-cost-drag-38pct.md` | 往返成本 38% | `D:\tuling_work\docs\STATUS.md` |
| `--D-tuling_work--/grade-answers-before-next-lesson.md` | 先批改再下一讲 | `D:\tuling_work\docs\STATUS.md` |
| `--E-…计算物理--/computational-physics-course-qq-homework-flow.md` | 课程作业流 | `E:\大学\平时学习资料\计算物理\docs\STATUS.md` |
| `--E-…计算物理--/qq-group-list-render-freeze-restart.md` | QQ 卡死（重复） | 观察期后删除 |

## 归档（1 条，保持）

| 源文件 | 内容 | 去向 |
|---|---|---|
| `_archive/project-summary-4ad559b0….md` | 旧项目摘要 | 保持归档 |

## 结果

- 常驻注入：仅 `long-term.md`（压缩后约 1.3 KB）。
- 项目细节：4 份 `docs/STATUS.md` 可查。
- 运维细节：`D:\ds_work\dsh-config-kit\OPS.md`。
- WH：从 profile bundle 移除，目录与安装包留档；观察至 2026-12-18。
- 删除：2 条 QQ 卡死记录观察期结束后再处理（删前已有全量快照）。

## 快照

`D:\ds_work\dsh-memory\backup\2026-12-04-memory-bplus\`（profile package.json、cordis.patch.yml、long-term.md、SOP、memory-wh 全量）

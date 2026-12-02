# 2026-12-02 方案 A 自动记忆效果审查（dsh-auto-memory-wh 1.0.2）

## 一、数据概况

- 目录：`C:\Users\luoyi\.dsh\memory-wh`
- 文件：34 个（25 个记忆 .md + 索引/审计/格式标记），约 1.07 MB
- 分区：
  - `_user/`：15 条（用户偏好、项目摘要）
  - `--D-ds_work--/`：3 条（当前工作区）
  - `--D-ds_byside--/`：3 条
  - `--D-tuling_work--/`：4 条
- 生成时间：2026-11-26 至 11-29；12-02 只有 `audit.jsonl` 渲染记录，无新记忆。
- `audit.jsonl`：266 条 `render_attempt`，全部 `injected=true`、`truncated=true`；平均 3801 字节，最大 4051，预算 4096。

## 二、注入是否生效

- 子代理检查系统提示：存在 `<memory_context>` 内的「Persistent memory index」扁平列表（WH 注入），前三条为“GPT 协作审查偏好 / 报告材料简洁书面总结 / 少 AI 味中文写作”。
- **同时**存在「本机跨会话长期记忆」（`@local/dsh-memory` 注入 `long-term.md`）。
- 结论：注入生效；但**双份记忆同时注入**，且 GPT 审查偏好在两处重复。

## 三、记忆质量抽查（7 条）

| 条目 | 判定 |
|---|---|
| GPT 协作审查纳入默认提示词 | ✅ 正确，含 sessionId + 原话 evidence |
| DSH 版本策略：留在 rc.5 | ✅ 正确，含原因与执行约束 |
| STS2 项目阶段状态 | ✅ 正确、详细（P0-1/P0-3/训练） |
| Hitbox 改为购买成品 | ✅ 正确，含筛选与验收要点 |
| 机械审查需运动学验证 | ✅ 正确，含 evidence |
| 审查通道 DSH 优先转 Codex | ✅ 正确，含 evidence |
| project-summary-4ad559 | ⚠️ 低信息：正文只有标题重复，无细节 |

- 事实错误：0/7；低信息：1/7（14%）。
- 未发现凭据、token、隐私数据。

## 四、成本估算

- 注入：266 次 × 3.8KB ≈ **1.0 MB/周**（中文约 30–50 万 token）。按每周 266 轮、每轮主请求 20k–60k token 估，占 **3%–10%**。
- 摘要调用：25 条记忆/周，`autoSummarizeMaxTokens=2048`、`minTurns=2`、`minChars=600`、`idle=60min`；估算 25 次 × 3–5k token ≈ 7.5–12.5 万 token/周，占比更小。
- 未发现明显变慢；但每次都在 4096 字节处截断，说明索引接近预算上限。

## 五、重复与配置

- 重复：`_user/gpt-collaboration-review-default` vs `long-term.md` 第 11 条；两份内容还分别覆盖“偏好/工作方式”，语义重叠。
- 配置：`maxBytes=4096`、`autoSummarize=true`、`autoSummarizeDedupe=true`、`autoSummarizeIdleMinutes=60`；无“每会话只注入一次”的去重项（266 次渲染即每轮注入）。
- 低价值条目：`project-summary-<hash>` 这类正文=标题的摘要，建议合并或删除。

## 六、结论与建议

**继续用方案 A（WH），但做三项调整：**

1. **去重**（优先）：停用或精简 `@local/dsh-memory`，避免每轮双份注入；把 `long-term.md` 中 WH 没有的“工作方式/质量契约”手工合并进 WH 的 user 记忆，再停用旧插件。预计省 30–40% 注入 token。
2. **清理低价值记忆**：合并/删除 `project-summary-<hash>`（正文重复标题），保留有 evidence 的条目；WH 数据先备份再动。
3. **预算**：保持 4096（保留信息）或降到 3072（省约 25%）；若改为“会话开始注入一次”不可配，则接受每轮注入。

**不建议**换回自研方案 C：A 的记忆质量（有 evidence、按项目分区）明显好于手写静态文件，且维护成本低。

**风险**：样本仅 7 条，污染率结论置信度低；建议两周后再抽查一次，并观察是否出现“过时记忆被当作事实”。

## 七、待办

- [ ] 用户确认去重方式（停用 @local/dsh-memory / 或关闭 WH 的 user scope）
- [ ] 备份 `memory-wh` 后清理低价值条目
- [ ] 两周后二次抽查（建议 2026-12-16）

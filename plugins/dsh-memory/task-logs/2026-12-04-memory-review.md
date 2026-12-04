# 任务日志：双记忆系统审查（@local/dsh-memory + dsh-auto-memory-wh）

## 任务

- 名称：memory-review
- 时间：2026-12-04
- 目标：判断两套记忆并存是否值得，给出保留/改造/停用方案。
- 触发：2026-11-25 安装 WH 时约定"2026-12-02 审查效果"，已逾期；用户要求结合 GPT 审查与讨论。

## 实测（2026-11-25 至 12-03）

- WH 写入 25 条：项目级 9（4 个桶）、用户级 15、归档 1。
- 注入审计 250 次，9 个会话，0 错误；每次 15 条、平均 3898 B（预算 4096），全部 `truncated`。
- 频率：单会话 174 次 / 83 分钟，中位间隔 12 秒 → 每个模型步都注入。
- 成本：两套合计每请求约 2.5–3k tokens；WH 自动总结未进审计，成本不可见。
- 隐私启发式扫描 25 个文件，未命中凭据模式。

## GPT 审查（Codex gpt-6.2-sol，只读，high）

- 第一轮（39.2k tokens）：确认用户级串扰与预算饱和；**新发现：WH 的 project 桶按 cwd 建，本机多数任务从 `D:\ds_work` 启动，STS2 等状态其实在 `--D-ds_work--` 桶里，等于工作区共享而非项目级**；建议"B 的分层版"：全局只常驻短文件，项目状态回项目文档，任务结束显式更新、提升全局需用户确认。
- 第二轮（7.8k tokens）：采纳 B+；补充 S6 更新条件（阶段/入口/阻塞影响接手就覆盖更新，不限于"可复用经验"）；给 6 行 STATUS 模板与 5 步执行清单；两周观察指标（3 次以上确需跨项目检索再考虑 WH）。

## 讨论结论（B+）

1. `@local/dsh-memory` 是唯一常驻注入；`long-term.md` 压到 600–900 tokens，只留跨项目稳定规则与本机环境事实。
2. 项目状态回项目 `docs/STATUS.md`（6 行模板），任务日志继续留在 `task-logs/`。
3. 只有用户确认的长期规则才进 `long-term.md`；主代理提议、用户点头。
4. WH 先停用（bundle 移除，目录留档）；两周内若出现 ≥3 次"确需跨项目语义检索"，再以 `enableUserScope=false`、`autoSummarize=false`、`maxBytes=0` 的纯工具形态启用。
5. 冷会话验收：STS2 与无关项目各一个，确认全局规则生效、STS2 30 秒内接上、无关项目看不到 STS2/QQ 条目。

## 预期收益

- 每请求少约 1.9–2.8k tokens；WH 自动总结的模型调用归零；跨项目噪音消失。
- 代价：失去自动记忆与检索，靠项目文档 + 任务日志；初次迁移 55–70 分钟。

## 待用户决定

- 执行 B+ / 先做保守 A / 暂不动。

## 第三轮定稿（GPT，2026-12-04 01:28，8.9k tokens）

- 定稿 B+：常驻只加载 `long-term.md`；项目状态写回项目；WH 退出 bundle；2026-12-18 按任务日志复核。
- 分诊修正：NapCat/jet-hub 的保留决定移出常驻记忆到配置套件文档；QQ 卡死两条观察期后再删，删前留快照；迁移条目验收后退出加载。
- 裁决：WH 从 bundle 移除（目录/安装包/配置留档）；三条规则只进 SOP S6.8；模板放 `D:\ds_work\dsh-config-kit\templates\STATUS.md`；复核与检索日志放 `task-logs`，恢复阈值为"两件独立任务需要跨项目查历史"。
- 执行清单：快照登记 15 分钟 → 写回 STATUS/模板/SOP 30 分钟 → 压缩全局并卸载 15 分钟 → 观察至 12-18 并结案。
- 完成判据：24 条去向可追溯、项目状态可查、QQ 重复记录已清理、两周日志与复核结论落档。
- 最大风险：历史决定被静默漏用；每周新会话抽查一个项目决定 + 一条跨项目历史，失败当天追查，抽查不计入恢复阈值。

## 回滚

- 恢复 profile `package.json` 的两处 bundle 项与 `long-term.md` 快照、`memory-wh` 目录（均先备份），重启即可。

## 执行（2026-12-04 01:46–02:05）

- 快照：`D:\ds_work\dsh-memory\backup\2026-12-04-memory-bplus\`（profile package.json、cordis.patch.yml、long-term.md、SOP、memory-wh 全量 41 个文件）。
- 台账：`D:\ds_work\dsh-memory\task-logs\2026-12-04-memory-migration-ledger.md`（25 条去向）。
- 新建/更新：
  - `D:\ds_work\sts2-ai\docs\STATUS.md`（1498 B）
  - `D:\ds_byside\docs\STATUS.md`（1039 B）
  - `D:\tuling_work\docs\STATUS.md`（1068 B）
  - `E:\大学\平时学习资料\计算物理\docs\STATUS.md`（756 B）
  - `D:\ds_work\dsh-config-kit\templates\STATUS.md`（六行模板）
  - `D:\ds_work\dsh-config-kit\OPS.md`（4245 B，承接插件清单、CU 现状、版本依据、安全待办）
  - SOP S6.8 增“项目状态与全局记忆”三条
  - `long-term.md` 压缩：5051 B → **1915 B**（约 600–700 tokens）
  - profile `package.json`：移除 `dsh-auto-memory-wh` 依赖与 bundle 项，JSON 校验通过（bundles 19 项）
- 验证：子代理复述确认新记忆已生效（含 OPS.md 指针与 2026-12-18，已无 CU 细节）；`package.json` 解析通过，WH 不在 deps/bundles。
- 未做：未删除任何记忆文件；两条 QQ 卡死记录留到观察期后；WH 目录与安装包保留。

## 待用户/待重启

1. 用户重启 dsh web，WH 停止加载（bundle 已移除）。
2. 重启后验收：两个冷会话（STS2、一个无关项目），确认只加载约 0.6–0.7k tokens 记忆、STS2 能在 30 秒内从 `docs/STATUS.md` 接上、无关项目看不到 STS2/QQ 条目；`memory-wh/audit.jsonl` 不再新增。
3. 2026-12-18 复核：按台账与检索日志决定是否恢复 WH 纯检索形态。

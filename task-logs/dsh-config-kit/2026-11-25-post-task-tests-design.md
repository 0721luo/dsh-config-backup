# 2026-11-25 任务后自动测试方案（B+C）设计与独立评审

## 任务
- 名称：post-task-tests 方案设计与评审
- 发起时间：2026-11-25 22:07（Asia/Shanghai）
- 目标：为 DSH 增加“任务后自动测试”，覆盖代码、成果物、理论 vs 实现；失败进入修复 loop，非专门测试任务最多 3 次。
- 成功标准：方案经独立评审、安全/可靠性问题有修订、结构可实施。
- 授权方式：用户明确要求与 GPT 6.2 讨论；本机无该模型，改用独立子代理评审（已告知）。

## 现状与假设
- 现有 DSH 0.2.2-rc.5，可用事件：`agent/turn-stopping`（serial，可 `agent.steer`）、`tools/post-execute`（waterfall）、`agent/pre-step`（waterfall）。
- `agent.steer(input: UserMessage)` 已在 `@deepseek-ai/dsh-agent-loop` 类型中确认。
- 假设：插件侧运行时 `agent` 可能不暴露 steer，需 `typeof === 'function'` 判断并 fail-open。

## 方案与取舍
- 采用 B+C：轻量自动测试 + 提交/CI 兜底；A（dsh-swarm-console）作为可选硬门禁，不默认。
- 关键设计：配置工作区外 + 哈希锁；无 shell + 命令/环境白名单；turn-stopping 只入队；后台 job；下一轮 user 消息注入；loop 指纹与 3 次上限；CI 为信任锚。

## 独立质疑（S3.5）
- 子代理：`test-plan-review`（无上下文，输入方案摘要与约束）
- 反馈要点（10 条）：
  1. turn-stopping 跑长命令会卡轮次（P0）→ 入队 + 后台 job + 下一轮注入；
  2. 测试输出进 systemPrompt 有注入风险（P0）→ user 消息 + 数据边界 + 截断脱敏；
  3. shell/环境变量导致任意命令与密钥泄露（P0）→ 禁 shell、白名单、env 白名单；
  4. 配置可被模型篡改导致假绿（P0）→ 工作区外 + 哈希锁 + 变更作废；
  5. 3 次 loop 指纹失真/静默放弃（P1）→ 归一化指纹 + 标记失败 + 总时长上限；
  6. 相关测试选择漏跑（P1）→ 原生 related + 猜不准全量 + spec/assert 每轮；
  7. 并发状态串味/误杀进程（P1）→ 复合键 + 独立临时目录 + 只杀自己进程；
  8. DSH API 不匹配/递归触发（P1）→ 已核实契约 + fail-open + 重入哨兵 + 去重；
  9. Windows 进程树/编码/锁（P1）→ Job Object + 编码检测 + 锁清理 + 超时分级；
  10. pre-commit 可绕过/CI 泄密（P1）→ CI 为信任锚 + pull_request + 最小权限 + 无 secrets。
- 处理结果：全部接受并写入 `docs/POST-TASK-TESTS.md` v2。
- 方案是否调整：是（架构从“同步跑测试”改为“入队 + 后台 + 下一轮注入”；注入层从 systemPrompt 改为 user 消息）。

## 执行记录
| 时间 | 动作 | 改动文件 | 验证/证据 |
|---|---|---|---|
| 22:07 | 检查 subagent 模型 | — | 仅 `opencode-go/deepseek-v4.1-flash`，无 GPT 6.2 |
| 22:10 | 核实事件契约 | — | `agent/turn-stopping` 支持 steer；`tools/post-execute` 支持 additionalContexts |
| 22:20 | 核实 steer 类型 | — | `dsh-agent-loop/lib/types/agent.d.ts:52` |
| 22:30 | 写设计 v2 | `docs/POST-TASK-TESTS.md` | 六章：威胁模型/架构/schema/契约/风险/切片 |

## 验收
- 评审：✅ 独立子代理 10 条，全部处理。
- 安全：✅ P0 全部有修订（后台执行、user 注入、无 shell、配置哈希）。
- 可实施性：✅ 已核实 3 个事件契约与 steer 类型。
- 未验证：插件实现前无法验证实际运行；Windows Job Object/编码需 M2 实测。

## 回滚
- 设计文档可删；未改动运行时代码，无运行时回滚需求。

## 遗留与复盘
- 待用户确认是否按 M1–M6 实施；第一个试点项目待定。
- 待实现时验证：steer 在插件运行时的可用性、Job Object 回收、编码探测。

# 2026-11-25 方案 A 自动记忆试用（dsh-auto-memory-wh 1.0.2）

## 任务
- 名称：方案 A 自动记忆试用
- 发起时间：2026-11-25 03:18（Asia/Shanghai）
- 目标：用第三方插件 dsh-auto-memory-wh（1.0.2）实现跨会话自动记忆，先试运行一周，一周后审查效果。
- 成功标准：
  1. 插件安装并注册到 profile，重启 DSH 后无启动错误；
  2. `$DSH_HOME/memory-wh` 生成 Markdown 记忆，且注入生效；
  3. 一周后（2026-12-02 10:00）提醒触发并完成审查；
  4. 可随时回滚到原状态。
- 边界：不动 NapCat / jet-hub；不删除现有 `@local/dsh-memory` 与 `long-term.md`（对照用）；不改凭据。
- 授权方式：用户明确选择方案 A 并试用一周。

## 现状与假设
- 现状：DSH 0.2.2-rc.5；已有 `@local/dsh-memory`（只读注入 `~/.dsh/memory/long-term.md`）。
- 假设：
  - 1.0.2 的 peer 明确接受 `0.2.2-rc.5`（已核对 npm metadata）；
  - 安装后需完全重启 DSH 才能加载 host 插件；
  - WH 与 `@local/dsh-memory` 同时注入不会冲突，但会有重复内容，一周后评估。

## 方案与取舍
| 方案 | 结论 |
|---|---|
| A dsh-auto-memory-wh 1.0.2 | 采用（用户选择） |
| B dsh-topics-memory | 备选（peer 宽松，结构化 topic） |
| C 自研轻量 | 备选（可控、低依赖） |
| D 外部 MCP | 不采用 |

## 独立质疑（S3.5）
- 子代理：未单独跑（用户已明确选择 A；本任务为配置安装，跨文件但可回滚；按新规则记录理由）。
- 风险自查：
  - 第三方代码（MIT）与记忆数据留在本地；插件会调用 DSH 模型做摘要，产生 token；
  - 与现有 `@local/dsh-memory` 重复注入；
  - 1.0.2 是刚发布版本，README 的“1.0.2 RC”描述与 npm 实际版本略有出入；
  - 自动摘要可能产生错误/过时记忆（污染）。

## 执行记录
| 时间 | 动作 | 改动文件 | 验证/证据 |
|---|---|---|---|
| 03:18 | 备份 profile 配置 | `package.json.bak-auto-memory-20261125-031836` | 文件存在 |
| 03:18 | 安装插件 | profile `package.json`、`node_modules/dsh-auto-memory-wh` | `application: applied`；bundles 含 `dsh-auto-memory-wh`；dependencies 为 1.0.2 |
| 03:19 | 创建一周后提醒 | 调度任务 `schedule-ca335a3b` | `scheduledAtLocal: 2026-12-02T10:00:00+08:00`，active |

## 验收
- 安装：✅（待重启验证启动与注入）
- 数据生成：待重启后观察 `C:\Users\luoyi\.dsh\memory-wh`
- 提醒：✅ 已创建（2026-12-02 10:00）

## 回滚
1. `plugin_manager set_plugin include:dsh-auto-memory-wh enabled=false`（或 `dsh plugin remove`）；
2. 恢复 `profile/package.json.bak-auto-memory-20261125-031836`；
3. 重启 DSH；WH 数据目录保留（如需删除先导出）。

## 遗留与复盘
- 重启后验证：`memory-wh` 是否生成文件、系统提示是否出现 WH 索引、工具 `memory_*` 是否可用。
- 一周后审查：记忆质量、污染率、token 占比、与 `@local/dsh-memory` 的重复。

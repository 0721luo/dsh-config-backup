# DSH 跨会话长期记忆

> 本文件由 `@local/dsh-memory` 插件在每个会话开始时注入系统提示。更新方式：直接用 `write` 工具编辑本文件，下一轮生效；不要写凭据、token、密码。
> 最后更新：2026-11-25

## 用户与环境

- 用户 GitHub：`0721luo`；备份仓库：https://github.com/0721luo/dsh-config-backup（Private）。
- DSH 安装：`C:\Users\luoyi\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh`（**0.2.2-rc.5**，2026-11-25 升级）；Web GUI：http://127.0.0.1:3080。
- Profile：`C:\Users\luoyi\.dsh\profiles\web`；工作区：`D:\ds_work`。
- 用户偏好：所有面向用户内容用简体中文；NapCat 与 jet-hub 保留；改动以系统安全与 DSH 稳定为前提；模糊需求先走 SOP。
- 工作方式（2026-11-25 用户要求）：提问选项最多 6 个、方案最多 4 个；用户明确授权时自行判断；方案定稿后用无上下文子代理做独立质疑（优缺点/风险/代价/安全/性价比/极端条件）并并入方案；任务日志存到**任务所属项目文件夹的 `task-logs/`**（模板在 `D:\ds_work\task-logs\template.md`），不统一堆到 ds_work；用户选错时先质疑并再次确认风险与效果；**所有项目默认**在交付前跑自动测试（无配置先探测），失败按“测试→修复→重测”loop 修复，非专门测试任务最多 3 次，测试结果写入任务日志，未通过不得标完成。

## 本机已落地的定制

- `@local/dsh-quality-bar`：系统提示注入“默认质量契约”（目标对齐、最小完整版、可扩展、可读、可验收、全中文）。
- `@local/dsh-gpt-review`（2026-11-26）：默认系统提示词第 11 条「GPT 协作审查」——G1 目标/计划/技术栈、G2 代码、G3 交付前验收；只读、版本绑定、降级链、主代理签认与日志。细则在技能 `gpt-collab-review`；子代理模型已授权 `opencode-go/gpt-6-luna`、`gpt-5.6-luna`（**只对新会话生效**）。**首测：`gpt-6-luna` 子代理调用 5 秒即报 `PI_AI_ERROR`（0 token，上游 OpenAI 错误），直连 Go 接口却全部 200；`gpt-5.6-luna` 报地区不支持。** 暂按不稳定处理：DSH 首次失败即转本机 Codex CLI（gpt-6.2-sol，`-s read-only --ephemeral`）。用户 2026-11-26 决定**不强制只读沙箱**（只读作为行为约束，靠材料白名单兜底）；条款 v3 待重启生效。回滚：删 `cordis.patch.yml` 里 `gpt-review-contract` 的 insert 块。
- `@local/dsh-ai-tips`：右栏“AI 技巧”可折叠面板（提示词写法、模糊需求五要素、验收清单）。
- `@local/dsh-config-autobackup`：创造模式（cordis preset）会话触发配置快照到 `D:\ds_work\dsh-config-backup\snapshots`，保留最近 10 份。
- 技能 `vague-requirement-sop`：模糊需求补全 SOP（8 阶段 + 3 个人工检查点 + loop）。2026-11-29 增加 **S6.8 交付后整理**：只整理本次任务新建/改动的文件（清点→归位→命名与引用→去重），删除需清单、证据与备份；质量契约第 5 条同步扩写“克制范围与收尾”。
- 备份工具：`D:\ds_work\dsh-config-kit\`（backup / build-repo / publish.ps1 / verify-backup / apply-cu-patch）。
- `dsh-auto-memory-wh@1.0.2`（第三方 MIT）：2026-11-25 安装，方案 A 试用中；数据目录 `~/.dsh/memory-wh`；与 `@local/dsh-memory` 并存（对照），**需重启 DSH 后生效**；2026-12-02 10:00 审查效果。
- CU 优化补丁：`patches/`；重装插件后运行 `apply-cu-patch.ps1` 重放。
- `@local/dsh-quota-sidebar`（2026-11-25）：右栏「额度」标签页，显示 DeepSeek 余额、OpenCode Go 三档窗口、Codex 两档窗口与各自重置/到期时间；Host 半取数走 `/dsh-quota/snapshot`，密钥不出本机；源码 `D:\ds_work\dsh-quota-sidebar`。Host 代码改动需关→开该插件（或重启 dsh web）才生效。

## Computer Use 现状

- 工具精简为 13 个（custom），snapshot 默认 150 节点，batch 收尾 120 节点，compact 树去空字段。
- 右键后自动返回菜单树与 elementId；OCR 命中可升格为 elementId。
- 补丁文件：`patches/cu-token-20261125.patch`、`cu-tree-ocr-20261125.patch`。

## 待办

- DSH 已于 2026-11-25 升级到 0.2.2-rc.5，`post-upgrade-check.mjs` 自检 `ok:true`；`dsh-find-plugin` 因 peer 版本不兼容（要求 `dsh-tools ^0.1.x`，运行时是 0.2.2-rc.5）已于 2026-11-29 从 profile 的 dependencies 与 bundles 移除。
- 升级后 CU 工具正常，但插件提示 `hostBridgeUnverified: 0.2.2-rc.5`；若桌面操作异常，重装 `dsh-computer-use-win` 并运行 `apply-cu-patch.ps1`。
- 安全整改中“只报告未执行”的项：明文 NapCat token、credentials 备份、ACL、自动领券（用户要求保留 NapCat/jet-hub，未改行为）。
- DSH GPT 首调失败已复现（`PI_AI_ERROR`，0 token，上游 OpenAI）；重启后若仍稳定失败，把技能降级链改成 Codex 优先（只改技能，不动提示词）。

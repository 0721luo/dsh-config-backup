# 贴士内容（右侧“AI 技巧”面板）

面板源码：`plugins/dsh-ai-tips/client.js`，内容常量是 `SECTIONS`。修改后刷新页面即可看到（client 插件不需要重启 DSH）。

## 一、先把目标说清楚

- 一句话目标：先写“我要什么结果”，而不是“我要你做什么”。
- 给上下文：贴文件路径、报错原文、约束条件；模型看不到你屏幕里的信息。
- 定受众与形式：给谁看、多长、什么格式。
- 给出正反例：一个合格样例 + 一个不合格样例，比十句形容词更能对齐期望。

## 二、模糊需求的五要素补全

- 目标与边界：解决什么问题、做到什么程度算完成、明确不做什么。
- 输入与输出：从哪来、到哪去、格式与命名规则。
- 约束：技术栈、依赖、时间、预算、兼容性、不能动的东西。
- 验收标准：可观察、可复现（命令返回 0、页面出现 3 个卡片……）。
- 优先级：必须做 / 最好有 / 以后再说；模糊时先做“必须有”的最小完整版。

## 三、让 AI 先计划再动手

- 先方案后实现：“给我 2 个方案和取舍，我选完再做”。
- 小步交付：每步结束都能跑、能看、能回滚。
- 暴露假设：要求列出“我假设了…”“不确定的是…”。
- 一次只改一件事：同时改结构、样式和逻辑，出问题无法定位。

## 四、验收与迭代

- 可验收才算完成：要验证步骤与证据，而不是“已完成”。
- 贴回完整报错与复现命令。
- 要求按验收项逐条自查，并标注未验证项。
- 改配置/升级/动数据前先备份，明确回滚命令。

## 五、要“好结果”的默认要求

- 功能完善：可运行的最小完整版（主流程、错误处理、空状态、边界）。
- 可扩展：配置外置、目录分层、命名自解释、预留扩展点。
- 可读：README/注释说明怎么用、为什么这样设计。
- 克制范围：只改与目标相关部分，不顺手重构。

## 参考来源（GitHub / 官方文档）

- GitHub Copilot 提示工程文档：<https://docs.github.com/en/copilot/concepts/prompting/prompt-engineering>
- promptslab/awesome-prompt-engineering：<https://github.com/promptslab/awesome-prompt-engineering>
- aixisstudio/prompt-engineering-guide：<https://github.com/aixisstudio/prompt-engineering-guide>
- link-assistant/hive-mind 的 BEST-PRACTICES：<https://github.com/link-assistant/hive-mind/blob/main/docs/BEST-PRACTICES.md>
- azuread/android-complete 的 Prompt Refiner 技能：<https://github.com/azuread/android-complete/blob/main/.github/skills/prompt-refiner/SKILL.md>
- 可审查的 AI 编程请求（MEFMobile）：<https://mefmobile.org/ai-coding-requests-how-to-make-agent-work-easy-to-check/>

> 以上链接是内容整理来源，不是运行时依赖；面板不联网。

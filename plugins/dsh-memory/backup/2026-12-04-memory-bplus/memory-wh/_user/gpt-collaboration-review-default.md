---
name: gpt-collaboration-review-default
title: GPT 协作审查纳入默认提示词的偏好
description: 用户要求所有任务默认让 GPT 负责目标、计划、技术栈审查、代码审查与最终验收
type: feedback
topic: 未归类
importance: 9
status: candidate
evidence:
  sessionId: session-c9771f9e-70af-4822-8c12-5f0588f79dd2
  quote: 对于任何任务，把和GPT协作写入默认系统提示词中，一般而言，让GPT负责任务的目标、计划与技术栈审查，任务最终效果验收以及任务过程中的代码审查
created: 1795691218596
updated: 1795691218596
---

用户要求：对任何任务，都把与 GPT 的协作写进默认系统提示词。分工上，GPT 负责任务目标、计划与技术栈审查、过程中的代码审查，以及最终效果验收。具体协作方式（含模型选择、系统权限、安全风险）必须先由助手与 GPT 协商出通用方案和表述方式，再交给用户确认后才落地；协商结论要结合现有默认提示词与 SOP，不另起一套并行流程。

**Why:** 用户希望审查与验收有独立于执行者的第三方把关，同时不想每次临时决定协作细节。
**How to apply:** 新任务开始时先按此分工向 GPT 提审查请求；提出的协作方案先给用户确认，避免直接写入配置。

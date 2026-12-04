---
name: user-decides-security-tradeoffs
title: 安全取舍由用户拍板
description: 遇到只读强制、密钥轮换等安全取舍时，用户倾向被告知风险后自行决定
type: feedback
topic: 未归类
importance: 7
status: candidate
evidence:
  sessionId: session-c9771f9e-70af-4822-8c12-5f0588f79dd2
  quote: 没事，可以不用强制只读；key先不轮换；把前两个处理完后我自己重启dsh
created: 1795691218767
updated: 1795691218767
---

在安全相关取舍上，用户倾向先拿到清晰的事实与风险说明，再由自己拍板，而不是让助手代为选择。例如本次明确决定不强制只读、暂不轮换密钥，并要求风险记录在案。

**Why:** 用户对风险有自己可接受的阈值，过度保守会牺牲效率。
**How to apply:** 呈现取舍时给出结论、成本与最坏影响，明确默认建议后请用户确认；用户决定后按决定执行并把风险写入记录。

---
name: mechanical-review-must-include-kinematics
title: 机械结构审查必须做运动学干涉验证，不能只查静态几何
description: 用户要求外壳/机构类设计不仅静态几何正确，还要用动画验证全行程运动是否符合物理规律。
type: feedback
topic: 未归类
importance: 7
status: candidate
evidence:
  sessionId: session-702b1ae3-09b2-4a40-949c-40e2ec6d0af0
  quote: 对外壳动画再进行审查，还是和GPT一起审查，保证整个外壳活动是符合物理规律、而且测试版本是有效的
created: 1795700371645
updated: 1795700371645
---

审查机械外壳/佩戴式机构时，用户会要求把「动起来会不会卡住」作为硬指标：需要做运动学碰撞检测（多姿态采样 + 动画），覆盖伸直、轻度、中度、握拳到极限的整个屈曲行程，而不只是检查静态装配几何。

**Why:** 刚性壳套在会弯曲的部件上，静态几何无干涉不代表运动过程中无干涉，静态审查会漏掉真正的失效点。

**How to apply:** 先做运动学碰撞检测并生成动画确认，再下结论；给出「首次干涉出现在哪个角度」这类可量化指标；同时按用户既有习惯与 GPT 交叉审查结论。

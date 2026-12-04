---
name: dev-score-weighting-definition
title: 开发分的评分口径
description: 开发分＝官方评分器在公开20个交易日上，三个目标Pearson相关按0.2/0.3/0.5加权
type: project
topic: 未归类
importance: 7
status: candidate
evidence:
  sessionId: session-7fde26a1-23ff-40ed-a708-e55df75a4ca5
  quote: 它是**官方评分器在公开 20 个交易日上算出来的一个相关系数加权分**。
created: 1795706493234
updated: 1795706493234
---

开发分不是收益率，也不是准确率，而是官方评分器在公开 20 个交易日上算出的相关系数加权分：

1. 三个目标的预测值与真实标签分别沿所有评价行拼接，各算一个 Pearson 相关；
2. 按 `0.2 / 0.3 / 0.5` 加权；
3. 得到最终开发分。

讨论分数、做模型选择或调参时应以此口径为准，不要与收益/准确率混为一谈。

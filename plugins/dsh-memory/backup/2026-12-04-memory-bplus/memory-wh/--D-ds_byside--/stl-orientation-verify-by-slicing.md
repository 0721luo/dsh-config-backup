---
name: stl-orientation-verify-by-slicing
title: STL 无坐标系约定，对齐前必须切片量出杯底/杯口
description: 对齐 STL 前先切片测量哪一端是封闭端，避免轴向装反导致假碰撞。
type: feedback
topic: 未归类
importance: 6
status: candidate
evidence:
  sessionId: session-702b1ae3-09b2-4a40-949c-40e2ec6d0af0
  quote: 教训：STL 没有坐标系约定，必须切片量出哪端是杯底。
created: 1795700371710
updated: 1795700371710
---

在本项目的壳体装配/碰撞检测中，多个错误源于默认 STL 的 z 方向含义。STL 本身没有坐标系约定：某零件的 z=0 是杯底（封闭端，有凸台伸到轴心），z=21.95 才是杯口，杯底应朝指尖。

**Why:** 轴向装反会让杯底盖在关节上，凭空产生「伸直就干涉」的假碰撞，把可用设计误判为不可打印。

**How to apply:** 任何 STL 对齐前先切片/测量确认哪端是封闭端和开口端，再用正确基准（如壳口 x_min/x_max）定位；另外避免用包围盒居中做定位，以及注意 `lay()` 之类排版函数做 XY 居中会抹掉零件的左右/正背区分信息。

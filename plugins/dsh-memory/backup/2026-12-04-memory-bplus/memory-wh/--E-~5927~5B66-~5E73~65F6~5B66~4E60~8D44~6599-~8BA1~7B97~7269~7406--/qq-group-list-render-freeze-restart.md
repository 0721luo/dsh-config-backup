---
name: qq-group-list-render-freeze-restart
title: QQ 群列表渲染卡死时重启客户端可恢复
description: QQ 客户端群列表渲染卡死后，重启 QQ 即可恢复群列表并继续读取群文件
type: project
topic: 未归类
importance: 5
status: candidate
evidence:
  sessionId: session-fe17c0cd-98d6-44d2-9cff-147850e668a4
  quote: QQ 重启后群列表恢复正常（之前是客户端渲染卡死）
created: 1796190281498
updated: 1796190281498
---

读取 QQ 群文件/群消息时，曾遇到群列表不显示的情况，判断为客户端渲染卡死；重启 QQ 后群列表恢复正常，可正常读取群文件与历史消息。遇到读不到群列表时先重启客户端再排查，重启前需征得用户同意。

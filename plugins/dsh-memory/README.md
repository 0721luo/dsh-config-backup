# @local/dsh-memory

跨会话长期记忆的最小实现（2026-12-22 迁移到动态运行时上下文）。

## 用法

- 记忆文件：`C:\Users\luoyi\.dsh\memory\long-term.md`（可用环境变量 `DSH_MEMORY_FILE` 覆盖）。
- 通过 `ctx.systemPrompt.context()` 注册为 `memory:long-term`（`order: 1000`、`required: true`、`interpolate: false`）。DSH 会把它作为带来源的 user 角色运行时上下文快照放在保留的模型历史之后，不再写进系统提示词段。
- 每次组装与准入刷新时读取文件；文件内容不变时快照保持稳定，内容变化后在下一轮刷新，因此用 `write`/`edit` 改文件无需重启。
- 文件为空或不存在时不注入任何内容；超过 8000 字符会截断并提示。
- 只放“长期有效”的事实：环境、偏好、已落地配置、待办；**不要放凭据、token、密码**。

## 为什么不用一次性摘要

DSH 会话本身是持久的，但不同会话之间不共享上下文。这个插件提供的是“跨会话的静态记忆”，更新成本低、可控；需要动态总结时可另加定时任务。

## 验证

- `node --test tests/`：验证 `context()` 注册参数、动态读取、空/缺失/超长处理和未使用旧的 `section()`。
- 运行时：新会话或刷新后，runtime context 中应出现 `memory:long-term` 的 user 角色快照（不是 system prompt 段）；查看日志中的 `source`/context 名称确认。实际上下文界面以当前 DSH 0.3.0-rc.2 的 `assemble()` 语义为准。

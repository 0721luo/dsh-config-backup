# DSH 0.2.3 升级适配清单

> 基线：本机 `@deepseek-ai/dsh@0.2.2-rc.5`，Node `v26.12.1`，profile `C:\Users\luoyi\.dsh\profiles\web`。
> 依据：官方 `dsh-v0.2.3-alpha.1/2/3` release notes（2026-11-22 / 11-22 / 11-28）+ 本机源码扫描（2026-11-29）。
> 本文只描述"如果要升到 0.2.3 需要做什么"，不代表现在要升。当前策略是留在 0.2.2-rc.5。

## 0. 判定口径

- **必须改**：不改会启动失败或功能不可用。
- **需验证**：大概率可用，但升级后必须实际打开/调用确认。
- **无需改**：未使用受影响的接口，仅随 DSH 自动生效。

## 1. 升级前置（P0，先做否则必失败）

| 项 | 现状 | 要求 | 动作 |
| --- | --- | --- | --- |
| Node.js | `v26.12.1` | 26.x 需 `≥26.13.1`；24.x 需 `≥24.22.3` | 先升 Node，再动 DSH |
| 备份 | 仓库已同步（见本次提交） | 升级前确认 repo 与远端一致 | `git ls-remote` 对比 HEAD |
| 回滚点 | — | 保留 profile 配置与 SNIPPET 快照 | 升级前复制 `config/profile-cordis.patch.yml` 与 `.dsh/profiles/web/package.json` |

## 2. 全局变更 → 对本机的影响

| 0.2.3 变更 | 影响面 | 本机结论 |
| --- | --- | --- |
| Node 门槛提升（alpha.2） | 运行时 | **阻塞**：见上表 |
| Web/桌面客户端升级 React 19（alpha.3） | 4 个 UI 插件 | **需验证**：插件用运行时 `ctx.slots`，未直接引用 React 组件 API |
| 插槽 DOM 层级变化、依赖旧层级的选择器需更新（alpha.3） | UI 插件 | **无需改**：4 个 UI 插件均未用 `querySelector`/样式注入，已扫描确认 |
| `ui-slots`/`ui-primitives`/`ui-dockkit` 改为插件包（alpha.3） | 插件依赖声明 | **无需改**：插件未直接 import 这些包 |
| 工具扩展接口改为 Native/PTC 注册表（alpha.3） | 自定义工具 | **需验证**：`dsh-post-task-tests` 若注册工具需迁移 |
| 文件编辑模式切换为 `apply_patch`（alpha.3） | 编辑行为 | **需验证**：`dsh-quality-bar`、`dsh-gpt-review` 的提示词里若描述"先读后写"需对齐 |
| 移除 `working_directory` 与委派 cwd 参数（alpha.1） | 配置/委派 | **无需改**：profile 配置未出现该键（已 grep 确认） |
| 移除 Python PTC（alpha.1） | `run_code` | **无需改**：本机未使用 Python PTC |
| Office 工具改名 `document_*`（alpha.3） | office 技能 | **无需改**：技能随 DSH 更新，无本地硬编码工具名 |
| 会话状态迁到 `dsh-client-ui-session-status`（alpha.1） | 插件 inject | **无需改**：本机插件未读取会话状态包 |
| Cordis 同步 4.0.0-rc.12 / 4.1.0（alpha.1/alpha.3） | 后端插件 | **需验证**：纯后端插件用到的 ctx API 若有改名需适配 |
| 系统提示按来源增量更新、压缩后重建（alpha.1） | 提示词注入 | **需验证**：`dsh-quality-bar`、`dsh-memory` 的注入时机 |
| 工具失败结果结构化错误码、部分改名（alpha.1） | 错误处理 | **需验证**：插件若按旧错误码字符串分支需改 |

## 3. 本地插件逐项清单

扫描方式：对 13 个本地插件目录搜 `ui-slots/ui-primitives/ui-dockkit`、`ctx.slots/registerSlot`、`tools.resolve/tools.executable`、`working_directory`、`run_code/PTC`、`projection`、`agent.model/ctx.model`、`apply_patch/document_`。

### 3.1 纯后端 / 提示词类（风险低）

| 插件 | 功能 | 命中接口 | 判定 | 动作 |
| --- | --- | --- | --- | --- |
| `dsh-quality-bar` | 注入默认质量契约 | 无上述接口 | 需验证 | 升级后确认契约仍注入成功（发一条消息看系统提示） |
| `dsh-gpt-review` | GPT 协作审查条款 | 无 | 需验证 | 确认 `cordis.patch.yml` 里 `gpt-review-contract` 的 insert 仍生效；确认 `subagent-model-selection-settings` 的插件 id 未变 |
| `dsh-memory` | 跨会话长期记忆注入 | 无 | 需验证 | 升级后确认记忆仍在新会话注入 |
| `dsh-config-autobackup` | 创造模式配置快照 | 无 | 需验证 | 触发一次创造模式会话，确认快照仍落到 `snapshots/` |
| `dsh-post-task-tests` | 交付前自动测试 | 未命中工具注册符号 | 需验证 | 若新版本工具接口变化，需迁到 Native/PTC 注册表 |

### 3.2 UI 插槽类（重点）

扫描结论：4 个插件均通过运行时 `ctx.slots` 注册，**未使用** DOM 选择器或样式注入。

| 插件 | 功能 | 命中接口 | 判定 | 动作 |
| --- | --- | --- | --- | --- |
| `dsh-ai-tips` | 右栏"AI 技巧"面板 | `ctx.slots.inject('sidebar.right.pane.tab', …)`、`sidebar.right.tab.guide.entry` | **需验证** | 升级后打开右栏，确认标签页出现且可折叠 |
| `dsh-model-sidebar` | 模型侧栏 | `ctx.slots.inject(…)`、`ctx.modelDirectories.directoryFor()` | **需验证（重点）** | `modelDirectories` 是较深接口，React 19 + 插槽重构后优先验证 |
| `dsh-archive-toggle` | 归档切换 | `ctx.slots.entries()`、`ctx.slots.subscribe()` | **需验证** | 确认插槽订阅签名未变 |
| `dsh-quota-sidebar` | 右栏"额度"页 | `ctx.slots.inject(…)` + Host 端 `/dsh-quota/snapshot` | **需验证（重点）** | 同时验证两端：面板渲染 + Host 路由仍被注册 |

### 3.3 模式 preset 与绝对路径入口

| 插件 | 形式 | 判定 | 动作 |
| --- | --- | --- | --- |
| `ashare-mode`（`@local/dsh-ashare-preset`） | `dsh.profile.bundles` 中的一个 preset | 需验证 | 确认 preset 结构与 0.2.3 的 bundle 解析兼容 |
| `mcu-mode`（`@local/dsh-mcu-preset`） | 同上，源在 `D:\ds_byside\mcu-mode` | 需验证 | 同上；注意该路径不在 `D:\ds_work` 下 |
| `qq-plugin-message` | `cordis.patch.yml` 绝对路径 insert → `lib/index.js` | 需验证 | 确认插件入口解析与 `lib/` 导出未被 Cordis 4 影响 |
| `qq-plugin-files` | 同上 | 需验证 | 同上 |

## 4. 第三方插件（npm 安装，非本地源码）

本机启用 8 个，升级 DSH 后建议先对齐上游最新版，再判断是否需要手工修补。

| 包 | 本地版本 | 上游 latest（2026-11-29） | 动作 |
| --- | --- | --- | --- |
| `dsh-computer-use-win` | 0.6.1 | **0.6.4** | **升级会覆盖本地补丁**，见第 5 节 |
| `dsh-whale-widget` | 0.3.15 | **0.4.2** | 可先升到 0.4.2 再随 DSH 升 |
| `dshmarket` | 1.66.47 | **1.85.0** | 同上 |
| `dsh-auto-memory-wh` | 1.0.2 | 1.0.2 | 已最新 |
| `dsh-echocat-skill-panel` | 5.1.3 | 5.1.3 | 已最新 |
| `dsh-find-plugin` | 0.4.0 | 0.4.0 | 已最新 |
| `@noob-stupid/dsh-plugin-console` | ^0.5.12 | 未核对 | 升 DSH 后按报错处理 |
| `@wxg-prc-cpg/browser-skill-dsh-plugin` | ^0.3.3 | 未核对 | 同上 |
| `dsh-providers-hub` | gitee 仓库源 | 未核对 | 同上 |

## 5. Computer Use 补丁（升级最大返工点）

| 补丁文件 | 目标文件 | 作用 |
| --- | --- | --- |
| `cu-token-20261125.patch` | `dsh-computer-use-win/mcp/server.mjs` | 精简工具 schema，降 token |
| `cu-tree-ocr-20261125.patch` | `dsh-computer-use-win/scripts/windows-uia.ps1` | 压缩树、OCR 升格 |
| `profile-cu-token-20261125.patch` | profile `cordis.patch.yml` | 配套配置（toolPreset） |

- **失效条件**：`dsh-computer-use-win` 升到 0.6.4，或 DSH 改动 MCP 接入（alpha.1 已把 CU 改为可经 `cua-mcp` 提供，alpha.3 又改了应用列表/权限语义）。
- **处置顺序**：备份现有 `server.mjs`、`windows-uia.ps1` → 升级插件 → 跑 `D:\ds_work\dsh-config-kit\apply-cu-patch.ps1` → 若 apply 冲突，按 `patches/CU-OPTIMIZATION.md` 手工重放 → 用一次快照/截图确认工具数与 token 占用恢复。
- **备选**：0.2.3 的 CU 已自带更细的按需读取与授权，若上游已覆盖补丁效果，可放弃本地补丁，只保留 `toolPreset` 配置。

## 6. 技能与提示词

- 技能随 `~/.dsh/skills` 独立于 DSH 版本，升级不需要改；但 `update-aegis`、`dsh-doc` 这类会引用 DSH 版本的技能，升级后跑一次确认路径仍有效。
- 提示词类（质量契约、GPT 审查条款、记忆）走插件注入，已在 3.1 覆盖。

## 7. 验收标准（逐项勾选）

- [ ] Node 版本满足 `26.13.1+` 或 `24.22.3+`
- [ ] `dsh` 启动成功，`dsh --version` 显示目标版本
- [ ] 右栏 4 个面板（AI 技巧 / 模型 / 额度 / 归档）全部可见可用
- [ ] 质量契约与记忆在新会话仍注入
- [ ] GPT 审查条款可用（或按降级链回退到 Codex）
- [ ] QQ 消息/文件插件加载成功
- [ ] Computer Use 工具数符合预期、无 `hostBridgeUnverified` 之外的新告警
- [ ] 创造模式会话仍生成快照
- [ ] `node D:\ds_work\dsh-config-kit\post-upgrade-check.mjs` 输出 `ok:true`

## 8. 回滚

1. 恢复 `config/profile-cordis.patch.yml` 与 `package.json` 到升级前副本。
2. `npm i -g @deepseek-ai/dsh@0.2.2-rc.5` 回退版本。
3. 若插件被牵连，按本仓库 `plugins/` 源码重新 link。
4. 备份仓库本身可用 `git checkout <升级前提交> -- config/` 取回配置。

---
维护：本文件由 `build-repo.mjs` 随仓库发布；更新时改 `D:\ds_work\dsh-config-kit\docs\UPGRADE-CHECKLIST-0.2.3.md`。

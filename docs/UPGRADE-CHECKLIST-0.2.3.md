# DSH 0.2.3 升级适配清单

> 基线：本机 `@deepseek-ai/dsh@0.2.2-rc.5`，Node `v26.12.1`，profile `C:\Users\luoyi\.dsh\profiles\web`。
> 依据：官方 `dsh-v0.2.3-alpha.1/2/3` release notes（2026-11-22 / 11-22 / 11-28）+ 本机源码扫描（2026-11-29）。
> **目标版本是预发布 alpha，不是正式版**；本文按 alpha.3 的变更写，正式版可能再变，升级当天需重新比对 release notes。
> 本文只描述"如果要升到 0.2.3 需要做什么"，不代表现在要升。当前策略是留在 0.2.2-rc.5。

## 0. 判定口径与证据强度

- **必须改**：不改会启动失败或功能不可用。
- **需验证**：大概率可用，但升级后必须实际打开/调用确认。
- **无需改**：未使用受影响的接口，仅随 DSH 自动生效。

每条的成立依据分三档，不可混用：**扫描实证**（读过源码/配置）、**官方说明**（release notes 原文）、**推断**（基于前两者，未实测）。标"推断"的项必须在升级当天复核。

## 1. 升级前置（P0，先做否则必失败）

| 项 | 现状 | 要求 | 动作 |
| --- | --- | --- | --- |
| Node.js | `v26.12.1` | 26.x 需 `≥26.13.1`；24.x 需 `≥24.22.3`（官方说明） | 先升 Node，再动 DSH |
| 全局 npm 前缀 | `%APPDATA%\npm` | 换 Node 大版本后该前缀可能错位 | 升完 Node 先 `npm root -g` 确认，再装 DSH |
| 独立 Node 运行时 | 第三方工具可能自带独立 node 目录 | — | 升 Node 时**不要**顺手删 Level/工具目录下的独立 node |
| 数据面 | `~/.dsh/sessions`、`storages`、`memory-wh` 等不在备份内 | 升级可能就地迁移 | **升级前**把这几个目录打包到仓库外（如 `D:\ds_work\pre-0.2.3-data\`） |
| 备份 | 仓库已同步 | 升级前确认 repo 与远端一致 | `git ls-remote` 对比 HEAD |

## 2. 全局变更 → 对本机的影响

| 0.2.3 变更 | 影响面 | 本机结论（依据） |
| --- | --- | --- |
| Node 门槛提升（alpha.2） | 运行时 | **必须改**：见上表（官方说明） |
| Web/桌面客户端升级 React 19（alpha.3） | 4 个 UI 插件 | **需验证**：插件 `client.js` 以 `require('react')` 取宿主注入的 React，需确认仍可加载（扫描实证 + 官方说明） |
| 插槽 DOM 层级变化、依赖旧层级的选择器需更新（alpha.3） | UI 插件 | **无需改**：4 个 UI 插件均未使用 `querySelector`/样式注入（扫描实证） |
| `ui-slots`/`ui-primitives`/`ui-dockkit` 改为插件包（alpha.3） | 插件依赖 | **需验证**：插件虽不 `import` 这些包，但 `package.json` 的 `dsh.client.inject` 直接写死了宿主包名，见 3.2（扫描实证） |
| 工具扩展接口改为 Native/PTC 注册表（alpha.3） | 自定义工具 | **需验证**：`dsh-post-task-tests` 若注册工具需迁移（推断） |
| 文件编辑模式切换为 `apply_patch`（alpha.3） | 编辑行为 | **需验证**：`dsh-quality-bar`、`dsh-gpt-review` 提示词里若描述"先读后写"需对齐（推断） |
| 移除 `working_directory` 与委派 cwd 参数（alpha.1） | 配置/委派 | **无需改**：profile 配置与 skills 均未出现该键（扫描实证） |
| 移除 Python PTC（alpha.1） | `run_code` | **无需改**：本机未使用（扫描实证） |
| Office 工具改名 `document_*`（alpha.3） | office 技能 | **无需改**：本地无硬编码 `office_*` 工具名（扫描实证） |
| 会话状态迁到 `dsh-client-ui-session-status`（alpha.1） | 插件 inject | **无需改**：本机插件未读取该包（扫描实证） |
| Cordis 同步 4.0.0-rc.12 / 4.1.0（alpha.1/alpha.3） | 后端插件 | **需验证**：后端插件用到的 ctx API 若有改名需适配（推断） |
| 系统提示按来源增量更新、压缩后重建（alpha.1） | 提示词注入 | **需验证**：`dsh-quality-bar`、`dsh-memory` 注入时机（推断） |
| 工具失败结果结构化错误码、部分改名（alpha.1） | 错误处理 | **无需改**：本机插件未按错误码字符串分支（扫描实证） |
| 插件补丁按 `- id:` 覆盖条目的机制（现状） | 全部 patch 覆盖 | **需验证（重点）**：见 3.4，id 改名会让覆盖静默失效 |

## 3. 本地插件逐项清单

扫描方式：对 13 个本地插件目录搜 `ui-slots/ui-primitives/ui-dockkit`、`ctx.slots/registerSlot`、`tools.resolve/tools.executable`、`working_directory`、`run_code/PTC`、`projection`、`agent.model/ctx.model`、`apply_patch/document_`，并读取各 `package.json` 的 `dsh.client.inject`。

### 3.1 纯后端 / 提示词类（风险低）

| 插件 | 功能 | 命中接口 | 判定 | 动作 |
| --- | --- | --- | --- | --- |
| `dsh-quality-bar` | 注入默认质量契约 | 无 | 需验证 | 升级后发一条消息，确认契约仍注入 |
| `dsh-gpt-review` | GPT 协作审查条款 | 无 | 需验证 | 确认 `cordis.patch.yml` 里 `gpt-review-contract` 的 insert 仍生效 |
| `dsh-memory` | 跨会话长期记忆注入 | 无 | 需验证 | 新会话确认记忆仍注入 |
| `dsh-config-autobackup` | 创造模式配置快照 | 无 | 需验证 | 触发一次创造模式会话，确认快照仍落盘 |
| `dsh-post-task-tests` | 交付前自动测试 | 未命中工具注册符号 | 需验证 | 若工具接口变化，迁到 Native/PTC 注册表 |

### 3.2 UI 插槽类（重点：不只看 `ctx.slots`，还要看 `dsh.client.inject`）

4 个插件均通过运行时 `ctx.slots` 注册，**未使用** DOM 选择器或样式注入；但每个都在 `package.json` 里声明了宿主 UI 包名依赖，宿主包被重组/改名时面板会直接不出现。

| 插件 | 功能 | `client.inject` 声明的宿主包 | 判定 | 动作 |
| --- | --- | --- | --- | --- |
| `dsh-ai-tips` | 右栏「AI 技巧」面板 | `dsh-client-ui-sidebar-right` | 需验证 | 打开右栏确认标签页出现 |
| `dsh-model-sidebar` | 模型侧栏 | `dsh-client-ui-sidebar-right`、`dsh-client-ui-model-selection` | **需验证（重点）** | 另用 `ctx.modelDirectories.directoryFor()`，模型目录接口变更会直接报错 |
| `dsh-archive-toggle` | 归档切换 | `dsh-client-ui-sidebar`、`dsh-client-ui-workspace` | 需验证 | 确认插槽订阅 `entries/subscribe` 签名未变 |
| `dsh-quota-sidebar` | 右栏「额度」页 | `dsh-client-ui-sidebar-right` | **需验证（重点）** | 同时验证面板渲染与 Host 端 `/dsh-quota/snapshot` 路由 |

### 3.3 模式 preset 与绝对路径入口

| 插件 | 形式 | 判定 | 动作 |
| --- | --- | --- | --- |
| `ashare-mode`（`@local/dsh-ashare-preset`） | `dsh.profile.bundles` 中的 preset | 需验证 | 确认 preset 结构与 0.2.3 的 bundle 解析兼容 |
| `mcu-mode`（`@local/dsh-mcu-preset`） | 同上，源在 `D:\ds_byside\mcu-mode` | 需验证 | 注意该路径不在 `D:\ds_work` 下，备份与恢复都要单独处理 |
| `qq-plugin-message` | `cordis.patch.yml` 绝对路径 insert → `lib/index.js` | 需验证 | 确认插件入口解析未被 Cordis 4 影响 |
| `qq-plugin-files` | 同上 | 需验证 | 同上 |

### 3.4 补丁条目生效性（容易被忽略）

`cordis.patch.yml` 是按 `- id:` 覆盖 bundle 内条目的。0.2.3 若改了这些 id，覆盖会**静默失效**，表现为"配置还在、但没生效"。

需要逐个确认生效（不是确认文件还在）：

| patch 条目 id | 覆盖内容 | 失效后果 |
| --- | --- | --- |
| `agent-default-model` | 默认模型与 `reasoningEffort: max` | 推理档位悄悄回落到默认 |
| `subagent-model-selection-settings` | 子代理模型白名单（`gpt-6-luna`、`gpt-5.6-luna`） | 审查子代理无法选模型 |
| `mcp-dsh-computer-use-win` | CU 的 `toolPreset` 精简 | 工具数变多、token 上升 |
| `llm-pi-ai` | 模型目录与路由 | 模型列表丢失 |
| `gpt-review-contract`（insert） | GPT 审查条款插件 | 条款不注入 |

验证方式：升级后打开一次会话，检查实际生效值（推理档位、可用模型、工具数量），而不是只看 yml 文本。

## 4. 第三方插件与兼容性登记

| 包 | 本地版本 | 上游 latest（2026-11-29） | 动作 |
| --- | --- | --- | --- |
| `dsh-computer-use-win` | 0.6.1 | **0.6.4** | 升级会覆盖本地补丁，见第 5 节 |
| `dsh-whale-widget` | 0.3.15 | **0.4.2** | 可先升 |
| `dshmarket` | 1.66.47 | **1.85.0** | 可先升 |
| `dsh-auto-memory-wh` | 1.0.2 | 1.0.2 | 已最新 |
| `dsh-echocat-skill-panel` | 5.1.3 | 5.1.3 | 已最新 |
| `dsh-find-plugin` | 0.4.0 | 0.4.0 | 已最新，但见下方兼容登记 |
| `@noob-stupid/dsh-plugin-console` | ^0.5.12 | 未核对 | 升级后按报错处理 |
| `@wxg-prc-cpg/browser-skill-dsh-plugin` | ^0.3.3 | 未核对 | 同上 |
| `dsh-providers-hub` | gitee git 依赖（锁 commit） | 未核对 | 重装时需能访问 gitee，否则改用锁文件 |

**兼容性登记（必须改候选）**：`~/.dsh/profiles/web/compatibility.json` 当前是

```json
{ "dsh-find-plugin@0.4.0": ["0.2.1-rc.2"] }
```

只登记了 `0.2.1-rc.2`。升到 0.2.3 后该插件可能被判为不兼容而拒绝加载。处置：先升级插件版本，或按 DSH 文档补齐该映射（格式含义未实测，属推断项）。

**锁文件**：升级用 frozen lockfile（`pnpm install --frozen-lockfile`），避免 `^` 范围被重新解析出未预期版本。

## 5. Computer Use 补丁（升级最大返工点）

| 补丁文件 | 目标文件 | 作用 |
| --- | --- | --- |
| `cu-token-20261125.patch` | `dsh-computer-use-win/mcp/server.mjs` | 精简工具 schema，降 token |
| `cu-tree-ocr-20261125.patch` | `dsh-computer-use-win/scripts/windows-uia.ps1` | 压缩树、OCR 升格 |
| `profile-cu-token-20261125.patch` | profile `cordis.patch.yml` | 配套 `toolPreset` 配置 |

- **失效条件**：`dsh-computer-use-win` 升到 0.6.4，或 DSH 改动 MCP 接入（alpha.1 把 CU 改为可经 `cua-mcp` 提供；alpha.3 又改了应用列表/权限语义）。
- **处置顺序**：备份现有 `server.mjs`、`windows-uia.ps1` → 升级插件 → 跑 `apply-cu-patch.ps1` → 若冲突，按 `patches/CU-OPTIMIZATION.md` 手工重放 → 用一次快照确认工具数与 token 恢复。
- **备选**：0.2.3 的 CU 已自带按需读取与更细授权，若上游覆盖了补丁效果，可放弃本地补丁只保留 `toolPreset`。

## 6. 技能与提示词

- 技能随 `~/.dsh/skills` 独立于 DSH 版本，升级不需改；但 `dsh-doc`、`update-aegis` 引用了 DSH 版本/路径，升级后跑一次确认。
- 提示词类（质量契约、GPT 审查条款、记忆）走插件注入，已在 3.1 覆盖。

## 7. 启动与进程层

升级后按顺序起，任一失败先看该进程而非 DSH：

1. NapCat（OneBot，`:3000`）——QQ 两个插件依赖它，未就绪时插件应容错不崩。
2. `dsh web`（`:3080`）。
3. jet-hub、rea MCP（stdio）等 MCP 连接。

## 8. 验收标准（逐项勾选）

- [ ] Node 满足 `26.13.1+` 或 `24.22.3+`
- [ ] `dsh --version` 显示目标版本
- [ ] 右栏 4 个面板（AI 技巧 / 模型 / 额度 / 归档）可见可用
- [ ] 质量契约与记忆在新会话仍注入
- [ ] 3.4 的 5 个 patch 条目逐一生效（不是文件存在）
- [ ] GPT 审查条款可用，或按降级链回退到 Codex
- [ ] QQ 消息/文件插件加载成功且 NapCat 未就绪时不崩
- [ ] Computer Use 工具数符合预期
- [ ] 创造模式会话仍生成快照
- [ ] `node D:\ds_work\dsh-config-kit\post-upgrade-check.mjs --expect <新版本>` 输出 `ok:true`
      （脚本默认 `--expect 0.2.2-rc.5`，不带参数升级后必然 `ok:false`）

## 9. 回滚

1. 恢复 `config/profile-cordis.patch.yml` 与 `package.json` 到升级前副本。
2. `npm i -g @deepseek-ai/dsh@0.2.2-rc.5` 回退版本。
3. **数据兼容性未知**：若 0.2.3 已迁移 `sessions/storages`，降级后可能读不回。升级前务必按第 1 节做数据面快照；不行就要接受"降级＝丢新会话"。
4. 插件被牵连时按 `plugins/` 源码重新 link。
5. 备份仓库本身：`git checkout <升级前提交> -- config/` 取回配置。

---
维护：本文件源在 `D:\ds_work\dsh-config-kit\docs\UPGRADE-CHECKLIST-0.2.3.md`，由 `build-repo.mjs` 拷入仓库；**不要直接改仓库里的副本**。

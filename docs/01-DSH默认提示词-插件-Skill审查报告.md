# DSH 默认提示词 / 插件 / Skill 审查报告

> 审查对象：本机 DeepSeek Harness（0.2.2-rc.3）Web profile —— 默认提示词与 agent preset、14 个已装 bundle、1 个外部 MCP（rea）、35 个用户技能 + 随包技能。
> 审查方式：**全程只读**（源码、配置、日志、`plugin_manager`、`cordis_inspect_query` 的工具清单实测）；本轮**未修改任何文件、未启停插件、未截图桌面、未读取任何凭据值、未联网外发**。
> 日期：2026-11-25。相关：Computer Use 专项见同目录 `02-ComputerUse-全流程与Token优化方案.md`。

---

## 0. 摘要（先看这 6 条）

1. **Token 的第一大户不是 Computer Use，而是 rea**：当前会话共有 **336 个工具**，其中 `mcp__rea__*` **255 个**，占工具 schema 体积 **82%**；`mcp__wincu__*` 26 个只占 7.5%。按同口径折算，工具 schema 每请求固定开销约 **9–10 万 token 量级**（估算方法见 §2.4）。**要降 token，第一优先级是它按需启用，而不是先改 CU。**
2. **确实存在功能重复与入口冲突**：三套插件安装入口（内置市场 / dshmarket / plugin-console）、三套浏览器能力（bsk_* / wincu browserTab / rea 浏览器工具）、两套 QQ 插件（授权模型不一致，其中文件类授权已于 2026-11-18 过期）。
3. **默认提示词没有任何中文约束**：系统提示实测 31 段、12,791 字符，**汉字数为 0**；persona、工具说明、技能目录全英文。对话语言完全靠模型“跟随用户中文”，推理过程与文件产物没有保障。
4. **存在“指令与本地策略互斥”**：本会话审批策略为 never（需审批的操作自动拒绝），但 pwsh 段仍教“escalate once”，CU 的“带参启动/上传/连接用户浏览器”类操作在此策略下会被 fail-closed 拒绝；Windows 上还有段落写着 “Bash”。
5. **过度防御集中在 3 个地方**：anti-entropy 的重复确认链（12KB、30 处 confirm）、brainstorming 的 HARD GATE、verification 的收尾证据矩阵；另外 plugin-console 有“预检+回滚+自动禁用”三重门。这些建议放宽，但“删除前核对路径 / 不要起替代服务器 / 未读不得声称读过 / dsh-doc 只读纪律”属于真实风险，保留。
6. **安全项里最该先处理的是明文凭据**：profile 补丁里明文存放 NapCat token；`.credentials.yaml` 旁有 17KB 备份；这些文件的 ACL 含 `CodexSandboxUsers`；此外 jet-hub 在**自动多账号领券**（已开启，09:00/21:00）。

---

## 1. 审查范围与方法

| 层 | 读取位置 |
|---|---|
| 核心提示词 | `@deepseek-ai/dsh-system-prompt`（src/index.ts）、`@deepseek-ai/dsh-persona`、`@deepseek-ai/dsh-agent-instructions`、`dsh-harness-dev-context`、`dsh-tool-pwsh`、`dsh-tool-subagent`、`dsh-user-approval`、`dsh-time-context` |
| Agent preset | `@deepseek-ai/dsh-web-app/presets/{cordis,standard,ptc,minimal}.patch.yml`（当前生效：**cordis**） |
| Profile 配置 | `C:\Users\luoyi\.dsh\profiles\web\{package.json,cordis.patch.yml,compatibility.json}`、`C:\Users\luoyi\.dsh\cordis.patch.yml` |
| 插件 | `plugin_manager list_bundles/list_plugins`（219 条 loader 行、36 个 bundle 定义）、各 bundle 的 package.json / cordis.patch.yml / README |
| 工具面 | `cordis_inspect_query`（host / Tool / listTools）实测：**336 工具**，清单落盘 641,553 字节 |
| 技能 | `C:\Users\luoyi\.dsh\skills`（35 个目录，均有 SKILL.md）+ 随包 `dsh-doc`、`office`×4、`browser-skill`、`diagnose-windows-sandbox-acl`；共 41 个 SKILL.md、367,684 字节 |
| 安全面 | `.credentials.yaml`（仅看大小/权限，不看内容）、`qq-scope.json`、`jet-hub/*`、`openai-gateway/*`、日志目录 |

**本轮未做**：未执行任何修改/安装/升级；未调用 wincu 的截图/点击；未读取凭据明文；未把任何本地内容发到外部服务。

**关于“与 GPT / Codex 讨论”**：本机 `opencode-go` 路由当前**只授权了 `deepseek-v4.1-flash`** 一个模型（`list_subagent_models` 实测），配置目录里虽然有 gpt-6/gpt-5.6 等条目，但没有可用授权；`dsh-subagent-codex` 也未安装。因此**本轮没有实际外部会诊**。如果后续补上 key/授权，可以把 02 号文档的优化清单发出去做一轮对抗性评审。

---

## 2. 目标一：不出现插件冲突、逻辑颠倒、重复多余调用

### 2.1 已装组件全景

| 组件 | 版本 | 提供什么 | 状态/备注 |
|---|---|---|---|
| dsh-base / dsh-web-app | 0.2.2-rc.3 | 核心 + Web 宿主 | 正常 |
| dsh-computer-use-win | 0.6.1 | 26 个 `mcp__wincu__*`（UIA + 截图 + OCR + CDP 浏览器通道） | 正常，`mode: full` |
| rea（外部 MCP） | 本地源码 | **255 个** `mcp__rea__*`（逆向工程） | 正常但常驻成本极高；`toolCallTimeoutMs=900000` |
| qqchat 只读（本地直插） | D:\ds_work\dsh-qq | 8 个 `qq_*`（本地库检索） | 无 scope 校验（见 2.2） |
| qq 群文件（本地直插） | D:\ds_work\dsh-qq | 4 个 `qq_files_*`（NapCat HTTP） | 授权已于 2026-11-18 过期 |
| dshmarket | 1.66.47 | 可视化插件市场 | 与 plugin-console 重复 |
| @noob-stupid/dsh-plugin-console | 0.5.12 | 升级审核 + 自动回滚 + 多源市场 | 与 dshmarket 重复 |
| @wxg-prc-cpg/browser-skill-dsh-plugin | 0.3.3 | `browser-skill` 技能；`bsk_*` 工具**默认懒注册** | 见 2.2 冲突 |
| dsh-echocat-skill-panel | 5.1.3 | 每轮技能审计、技能管理器、缺失翻译 | 额外模型调用 |
| dsh-whale-widget | 0.3.15 | 余额/今日消耗挂件 | 60 秒轮询 |
| dsh-providers-hub | 0.2.1-rc.3 | 账号池/静默刷新/自动签到/本地网关 :8326 | 自动签到已开 |
| @local/* 四个 | 1.0.0 | ashare/mcu 两个 preset、右栏模型选择、归档开关 | 前两者是 preset；后两者 host 为空壳、纯前端 |
| dsh-find-plugin | 0.4.0 | 插件发现 | **不兼容，未加载** |

### 2.2 真实冲突与重复（按影响排序）

| # | 问题 | 证据 | 影响 | 建议 |
|---|---|---|---|---|
| 1 | **rea 255 个工具常驻** | 工具清单实测：`mcp__rea__*` = 255；格式化清单中 rea 段 526KB，占全部 641KB 的 82% | 每请求固定 schema 税数万 token；模型工具选择被 255 个不常用工具淹没 | 默认不挂 rea，需要逆向任务时再启用（或改用 lazy/按需 MCP） |
| 2 | **三套插件安装入口** | 内置 `ui-plugin-manager` + `dshmarket`（市场路由/安装）+ `plugin-console`（审核/回滚/自动禁用） | 两个写者同时改 profile/package.json，升级时互相覆盖；用户看到三套“安装/升级”按钮 | 只留 plugin-console（有审核与回滚），dshmarket 降级为“只浏览” |
| 3 | **三套浏览器能力 + 一条排他指令** | bsk 技能正文：“All browser work must use the injected tools directly… Do not control the browser through another process”；wincu 有 `browserTab` CDP 通道；rea 有 `list_browser_targets/inspect_web_page` 等 | 模型选择不定；多通道可能抢同一浏览器；bsk 被调用后会一次注入约 26 个工具并激活排他指令 | 明确分工：登录态交互→bsk（或 wincu），静态取证→rea；删除“不得用其它进程”的排他措辞 |
| 4 | **bsk_* 的懒注册是“隐形开关”** | `lib/index.mjs:6052` `lazyTools` 默认 true；`:6109` 门控；调用 `skill({name:"browser-skill"})` 后才 `:5259` 注册工具 | 本会话工具清单里 **0 个 bsk_**，但技能描述声称“用注入的 bsk_* 工具” → 技能与工具面对不上 | 要么把 browser-skill 从技能目录撤下，要么把 lazyTools 改成 false 并承担 +26 工具 |
| 5 | **dsh-find-plugin 版本不兼容** | `list_bundles` 报 `incompatible-version`，要求 `@deepseek-ai/dsh-tools ^0.1.x`；`compatibility.json` 只放行 0.2.1-rc.2，运行时 0.2.2-rc.3；`rows: []` | 插件实际未加载，但 package.json 里仍是无用依赖；用户以为“装好了” | 移除该依赖，或升级到兼容版本 |
| 6 | **两套 QQ 插件授权模型不一致** | `plugin-message` 无 scope/过期/审计校验；`plugin-files` 读 `qq-scope.json`，其 `expiresAt` 已过期（2026-11-18） | 8 个本地工具可读全库（越权面大）；4 个文件工具现在**必然全部拒绝**，模型会反复试 | 给本地工具补 scope；重新 grant 文件授权；过期时在工具描述/结果里直接说明 |
| 7 | **echocat 每轮审计 + 额外模型调用** | `translateMissing` 默认 true，按技能流式翻译（maxTokens 2000/技能）；面板与内置技能页双份展示 | 每轮多一次通知；缺译文时产生后台 LLM 调用 | 关闭 translateMissing/allowInstall，只保留展示 |
| 8 | **whale 轮询与内置计费口径并存** | `REFRESH_MS=60000`；宿主 `BALANCE_TTL_MS=25000` | 约 1,440 次/天的余额请求；与 token-meter 数字口径不同 | 轮询降到 5 分钟，或关掉“今日消耗” |
| 9 | 三处“确认”叠加 | 内置市场确认 + dshmarket 白名单/回滚 + plugin-console 预检/自动禁用 | 升级一个插件要过多重门 | 收敛到 plugin-console 一处 |
| 10 | model-sidebar / archive-toggle | host `apply(){}` 空壳，inject 复用内置 slot | **非冲突**，只是第二入口 | 保留 |

### 2.3 逻辑颠倒与契约不一致

| 项 | 冲突内容 | 证据 | 处理 |
|---|---|---|---|
| 中文输出 | 系统提示 0 汉字，却要求“所有给用户看的内容全中文” | 实测 31 段 12,791 字符无汉字 | 见 §3 |
| Windows 上提 Bash | subagent 段写 “Bash, formatters, code generators…” | `dsh-tool-subagent/src/index.ts:376`；本 preset 在 win32 禁用 `tool-bash` | 改为 “shell / pwsh” |
| 审批策略互斥 | pwsh 段教 “do not retry another way — escalate once”；本会话 never ⇒ 不能升级，只能失败 | `dsh-tool-pwsh/src/index.ts:149-151` vs 会话运行态 | 改为“按报错判断能否换法子重试”；never 时不出现 escalate 指引 |
| CU 审批类操作 | README 说“完全权限下不询问、直接执行”；本会话是 **never（自动拒绝）** | `README.md:226`、`mcp/dsh-plugin.mjs:194-195`（审批不可用则 fail closed） | 模型应知道：带参启动/上传本机文件/连接用户浏览器在本策略下不可用，不要反复重试 |
| 技能声称有工具 | browser-skill 技能说“用注入的 bsk_*”，实际 0 个 bsk_* | 见 2.2 #4 | 二选一修掉 |
| 过期能力仍暴露 | `qq_files_*` 授权过期但工具仍在清单 | `qq-scope.json` | 工具描述里带“授权已过期”状态，或下线 |
| plan-mode 顺序 | 曾怀疑“禁止改动”被后文覆盖，实际 plan 段 order=500 早于工具段 1000+，且自述覆盖后文 | `presets/cordis.patch.yml:56-70` | **非缺陷，保持** |

### 2.4 常驻 token 结构（用于判断先改谁）

| 常驻项 | 实测/估算 | 说明 |
|---|---|---|
| 系统提示 | 12,791 字符（≈3.5k token） | 31 段，英文 |
| 工具 schema | 清单 641,553 字节；`wincu` 真实 `tools/list` 27,350 字节，同口径清单段 48,167 ⇒ 清单约放大 1.76 倍 | 折算真实约 36 万字节；**rea 约 30 万字节（≈82%）**，折算 **9–10 万 token/请求**量级（按 3.6–4 字节/token 的保守估计；建议用 token-meter 复核） |
| 技能目录 | 41 条描述 7,933 字符（≈2.0–2.4k token） | 中文仅 426 字 |
| MCP instructions | wincu initialize.instructions 2,653 字节（≈0.7k） | 每会话一次 |

**结论**：想真正把 token 降下来，顺序是 ①rea 按需启用 → ②CU 观察格式（见 02）→ ③技能描述压缩 → ④echocat/whale 后台调用。

---

## 3. 目标二：所有面向用户内容全中文

### 3.1 现状（实测）

- 系统提示 **31 段、12,791 字符、汉字 0**；persona prefix 为英文（`presets/cordis.patch.yml:12-17`：“You are a coding agent powered by …”）。
- 运行态快照（cwd、文件策略、审批策略、checkout 路径、GUI URL）也是英文。
- 工具说明、MCP 说明、技能目录全英文；41 条技能描述里只有 11 条含中文（合计 426 字）。
- `AGENTS.md` 不存在 ⇒ 没有项目级语言约束注入。
- 没有任何一层要求“用中文回复/用中文推理”；全仓仅两处提到“用户的语言”，且都是局部（定时任务标题、推荐卡片文案）。
- **推理过程**没有任何约束；能翻译推理显示的实验件 `@deepseek-ai/dsh-experimental-cot-translation-bundle` **未启用**。
- 技能正文 28/35 为英文，但**没有任何技能要求用英文对话**；英文只出现在“产物语言”（如 `latex-paper-en` 的 .tex 正文、cover-letter）。
- 技能面板的中文（`skill-report/translations.json`，70 条）**只影响 GUI 面板**，进模型目录的仍是英文 `description`。

### 3.2 影响

- 普通中文提问通常能得到中文回复（模型跟随用户语言），但：推理/思考常为英文；报告小标题、术语、表格结构容易英文；生成的文件正文与说明可能英文；切换英文提问时整段输出会变英文。
- “全中文”不是当前配置保证的行为，只是概率行为。

### 3.3 建议（最小侵入，分三层）

1. **P0：在 profile 补丁里给 persona 加一句中文约束**（不动技能、不动核心包）。
   - 位置：`C:\Users\luoyi\.dsh\profiles\web\cordis.patch.yml`，按 id 覆盖 `preset-cordis` 的 `config.plugins` 中 `id: persona` 的 `prefix`。
   - 文案建议：
     > 你的一切面向用户的输出——包括对话、计划、推理过程说明、报告与文件内容说明——一律使用简体中文；代码、命令、标识符、专有名词与用户明确要求英文的产物除外。
   - 为什么放 persona：order 0，最早生效，后文没有相反要求，不会与 plan-mode/工具段冲突。
2. **P1：不要逐个改技能 frontmatter**。技能描述进入每轮常驻目录，逐条加中文会固定增加上下文成本；需要中文展示就用面板翻译（已有 translations.json）。
3. **可选：推理过程中文**只能靠 ①提示词请求模型用中文思考（不保证 100%）；②启用 cot-translation 实验件（机器翻译 reasoning，额外成本、实验性）。建议先做 ①，观察 3–5 轮再决定 ②。
4. **验收**：连续 3 个任务（含一次英文资料阅读、一次文件生成），检查：推理段语言、正文、文件内说明、计划文档是否均为中文。

---

## 4. 目标三：正确理解用户要求，不过度防御

### 4.1 建议放宽的过度防御

| 位置 | 问题 | 建议 |
|---|---|---|
| `dsh-tool-pwsh/src/index.ts:149-151` | “do not retry another way — escalate once”：审批 disabled 时等于“遇错即停” | 改为“按报错判断：参数/路径类可换法子重试，权限类才停” |
| `dsh-tool-pwsh/src/index.ts:142-151` | ConstrainedLanguage 整段在 danger-full-access 下仍注入（门槛是“存在 confiner”而非只读模式） | 加 `mode==='read-only'` 门槛，其它模式不注入 |
| `anti-entropy-governance`（12.1KB，30 处 confirm） | “generic agreement 不算确认、须重新确认”反复出现 | 只在“不可逆删除/持久态变更”保留硬确认，其余降为提示 |
| `brainstorming/SKILL.md:24,49` | 批准前禁止任何代码/脚手架（HARD GATE） | 放宽为“禁止改共享状态/契约，允许只读探查与草稿” |
| `verification-before-completion`（169 行） | 收尾证据矩阵过重 | 压缩为 1 表 1 屏 |
| `writing-plans` / `recording-architecture-decisions` | 强制落盘计划/ADR | 加“≤3 步或用户未要求时不写文件” |
| plugin-console | 预检 + 自动回滚 + 自动禁用三重门 | 收敛为“预检 + 一次确认” |
| `update-aegis/SKILL.md:78` | 远程 `/plugins install https://…` | 加“须用户明确同意” |

### 4.2 必须保留（真实风险，不属于过度防御）

- 删除/移动前核对绝对路径（会让系统或数据受损）；
- 不要启动替代服务器、不要改当前 GUI 的启动方式（会打坏 DSH）；
- “未读过的文件不得声称读过”（保证回答可信）；
- `dsh-doc` 的“未经要求不得改文件/profile”；
- CU 的 Esc 即停、动作失败即停、禁止操作 DSH 自身窗口；
- 审批类操作 fail-closed（宁可拒绝，不可静默执行）。

**判断标准**：只有当操作“不可逆、且可能损坏系统/DSH/数据”时才需要硬门禁；可逆的、局部的、用户已明确要求的操作，应直接做，不反复确认。

---

## 5. 目标四：系统与 DSH 本身的安全、信息不外泄

### 5.1 风险清单

| 等级 | 项 | 证据 | 建议 |
|---|---|---|---|
| **高** | profile 补丁明文 NapCat token + baseUrl | `profiles/web/cordis.patch.yml:19-22`（token 值 `<已脱敏>`） | 改为环境变量/凭据引用；token 轮换一次 |
| **中高** | `.credentials.yaml`（17.4KB）旁有 `.bak-20261123-151526`（17.3KB）；ACL 含 `CodexSandboxUsers ReadAndExecute` | 文件清单 + `Get-Acl` | 删除备份；ACL 收紧到仅当前用户 |
| **中高** | jet-hub 自动多账号领券 | `jet-hub/auto-checkin.json`：`enabled:true`、09:00/21:00、buddy/codearts/trae/opencode/workbuddy、`lastResult:"4 个渠道：6 个今天已领…"` | 关自动签到改手动；评估各平台 ToS 与封号风险 |
| **中** | rea MCP 超时 900s、启动 180s + 255 工具 | `C:\Users\luoyi\.dsh\cordis.patch.yml:9-14` | 超时降到 120–300s；按需启用 |
| **中** | 市场存在“本地 link 插件 → registry 安装”迁移路径 | plugin-console routes | 禁用该迁移，避免本地开发插件被覆盖 |
| **中** | `qq-scope-audit.jsonl` 明文记录查询参数；启动日志头自警“可能含凭据” | 文件 3,798B / 日志头 | 定期清理；日志脱敏 |
| **中** | echocat 自动翻译/安装能力 | 插件源码 | 关闭 translateMissing/allowInstall |
| **低** | 遥测未启用 | `desktop-product-telemetry`、`product-analytics` 均 `enabled:false` | 保持 |
| **低** | providers-hub 本地网关仅回环 :8326 | `config.js` | 保持仅 127.0.0.1，勿开局域网 |
| **低/良好** | CU 禁止操作 DSH 自身窗口；browser-skill 明令不提取凭据 | wincu policy / bsk 技能 | 保持 |

### 5.2 本会话策略（用户刚改的两项）的实际影响

- **审批 never**：所有“需要审批”的动作**自动拒绝**，不会弹窗。直接影响 CU 的 5 类操作（带参启动、快捷方式启动、网页打开本机文件、上传本机文件、连接用户浏览器）→ 插件 fail-closed。模型在该策略下**不应反复尝试**这些能力；需要时由用户改策略或预授权。
- **文件策略 danger-full-access**：文件系统不设沙箱限制。安全责任从“沙箱”转移到“提示词纪律 + 用户确认”，因此 §4.2 的保留项更重要。

### 5.3 本次审查自身的安全性

- 只读工具与源码；未读取凭据内容；未截图、未点击桌面；未把任何本地内容发送到外部模型/网站；报告中出现的敏感值全部以 `<已脱敏>` 代替。

---

## 6. 修改优先级总表（**本轮未执行**，待确认）

| 优先级 | 动作 | 收益 | 风险 |
|---|---|---|---|
| P0 | rea 改为按需启用（默认不挂）；CU 工具装载改懒启动/精简；snapshot 关截图、降 maxNodes | token 立降一个量级 | 极低（设置层） |
| P0 | 明文 NapCat token 移出补丁；删 `.credentials.yaml.bak`；收紧 ACL | 消除高危泄密面 | 低（需重启 DSH） |
| P1 | persona 加中文约束；关 auto-checkin；关 echocat translateMissing/allowInstall；whale 降频 | 中文保障 + 后台成本/合规 | 低 |
| P1 | 三套安装入口留一；浏览器能力分工并删排他措辞；qq 补 scope/重新授权；修 bsk 技能与工具面对不上 | 消除冲突/死技能 | 低-中（要改配置/插件） |
| P2 | CU 右键菜单观察、动作后差异摘要、batch 末尾按需（详见 02） | 交互体验 + 大额 token | 中（改代码） |
| P3 | 过度防御条目放宽；压缩 6 条超长技能描述；dsh-find-plugin 清理；技能合并（ashare×4、using-aegis） | 长期可维护性 | 低 |

---

## 7. 与任务二的衔接

任务二（CU 大改）是“观察协议 + 工具面”的工程，独立于本报告；但在动手前建议先做本报告 P0 的 **rea 按需 + CU 懒启动**：否则 CU 优化省下的 token，会被 255 个常驻工具抵掉。两者顺序应为：

1. 先降固定税（rea、CU 装载方案）；
2. 再改 CU 观察格式（02 的第 6.C 节）；
3. 最后再考虑右键/菜单等交互能力（02 的第 6.B 节），因为它们的收益最大但需要改输出契约与测试。

---

## 8. 未验证项

1. 工具 schema 折算的 9–10 万 token/请求是**估算**（清单体积 × 真实/清单比例 ÷ 每 token 字节数），建议用 DSH token-meter 对 1–2 轮实际请求做对照。
2. bsk 工具在调用技能后注入约 26 个工具，是按源码 `registerBrowserTools` 内 40 处 `defineTool` + 懒注册逻辑推断的**上限估计**，未实测（避免在本轮触发工具注入）。
3. `.credentials.yaml` 的具体内容未读取，ACL 结论来自 `Get-Acl`。
4. 自动领券的具体行为来自配置文件与插件说明，未触发其网络请求。

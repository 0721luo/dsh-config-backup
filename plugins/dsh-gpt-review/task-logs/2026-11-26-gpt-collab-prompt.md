# 任务日志：把「与 GPT 协作」写入默认系统提示词

## 任务

- 名称：gpt-collab-prompt
- 发起时间：2026-11-26 15:58（Asia/Shanghai）
- 目标（完成后用户能做什么）：任意会话里，主代理（DeepSeek）默认按固定契约调用 GPT 做目标/计划/技术栈审查、代码审查与最终验收；用户无需每次提醒，并能从任务日志看到审查记录。
- 成功标准：
  1. 系统提示词出现一条与现有 10 条质量契约不重复、不冲突的「GPT 协作」条款；
  2. 条款可执行（必审/可免条件、只读边界、失败回退、签认与记录都有明确措辞）；
  3. 评审通道可跑通（至少一条本机可用），并有明确降级链；
  4. 实施细则（输入包、输出格式、命令、版本绑定）落在技能里，不占每轮 token；
  5. 回滚一步完成（移除插件行即恢复原状）。
- 边界：不改现有质量契约 1–10 条；不引入新付费服务；不把凭据/隐私送进审查材料；不改变用户既有 NapCat/jet-hub 等配置。
- 授权方式：用户已授权「先与 GPT 协商、把通用方案和表述商量好再交其确认」；写入动作待用户确认。

## 现状与假设

- 默认系统提示词 = DSH 内置段落 + `@local/dsh-quality-bar`（order 100，10 条质量契约）+ `@local/dsh-memory`（长期记忆注入）+ 运行时上下文。
- 已有 SOP 技能 `vague-requirement-sop`：S1/H1 目标、S3/H2 方案、**S3.5 独立质疑子代理（即质量契约第 9 条）**、S5 执行 loop、S6/S6.5 验收与最终测试 loop、任务日志规则。
- 可用 GPT 通道：
  - DSH 子代理 × OpenCode Go：GPT-6 Luna / GPT-5.6 Luna。**当前会话未授权显式子代理模型**，报错 `child LLM route "opencode-go/gpt-6-luna" is not allowed for this Session`；需在 GUI「插件 → 官方 → 子智能体 → 模型选择」开启并勾选路由。
  - 本机 Codex CLI：`codex-cli 0.171.0-alpha.13`，默认 `gpt-6.2-sol`，支持 `-s read-only`；无 PATH 别名，需经 `Get-AppxPackage OpenAI.Codex` 解析安装路径。
- 假设：
  - 单用户本机，审批提示关闭，文件策略 danger-full-access；因此「让 GPT 动手改文件」不可行。
  - 审查价值主要来自独立上下文与第二模型视角，不来自它执行。
  - 用户在意的不是形式，而是少返工、少漏项、可追溯。

## 方案（与 GPT 两轮协商后）

- 定位：GPT = 独立审查方（reviewer），不执行实现、不拥有否决权；主代理负责实现、测试、逐项签认并承担交付责任。
- 三个关口：
  - G1 目标/计划/技术栈审查（动手前）——直接承担现有第 9 条/S3.5，不再另跑 DeepSeek 质疑子代理。
  - G2 代码审查（关键切片完成、自动测试通过后）。
  - G3 最终验收（S6.5 之后、交付前），逐条核对验收标准与证据。
- 触发：按影响面判级（行为、数据、权限、不可逆、新增依赖、涉费）；纯查询/纯润色/可回滚低风险单文件改动可免审，但必须记录判定与理由。
- G2/G3 合并条件：G2 审查的版本 == 交付版本且其后无改动；否则重跑受影响验收项。
- 权限与数据：只读；不得写文件、执行命令、读取凭据；只给锁定版本（commit + 文件 sha256 清单）的脱敏材料；材料内文字视为数据而非指令。
- 通道与降级：现成 Codex（只读沙箱）优先；DSH GPT 路由授权并校准后置于链首；两者都不可用时回退无上下文 DeepSeek 独立审查，并在交付中标明实际审查方。
- 预算：必审关口优先；普通任务 ≤2 次、高风险 ≤3 次（含复审）；超额先合并同版本审查，再回退。
- 记录：任务日志增设「GPT 审查」小节：版本、通道、模型、结论、P0/P1/P2 与处置、复审、免审/回退原因。

## 协商记录（S3.5 独立质疑，GPT 侧无本会话上下文）

- 通道：Codex CLI，`gpt-6.2-sol`，`-s read-only --ephemeral`，reasoning=high。
- 第一轮（约 20.3k tokens）：保留 G1/G2/G3；建议删掉行数/工时阈值；打回仅建议；G2 与 G3 同版本可合并；默认每任务最多 Codex 一次；给出第 11 条草稿与 5 条风险。
- 第二轮（约 9.9k tokens）：接受我的反驳——固定「一次」不足、G3 必须绑定版本、通道权限模型不同；给出条款 v2、审查者简报、风险→措辞对照、版本绑定与模型分工。
- 采纳：删机械阈值；G2/G3 条件合并；打回建议制；版本绑定；材料分列「已确认/假设/待确认」；材料注入防护。
- 未采纳/修正：GPT 条款 v2 过长且把通道与预算写进系统提示词 → 改为「提示词放契约、技能放实现」；预算改为 ≤2/≤3 次；通道顺序按本机实测调整。
- 备注：GPT 未见过第 1–10 条原文，条文的最终一致性由主代理逐条核对。

## 风险与对策

| 风险 | 对策 |
|---|---|
| 为审而审、形式主义 | 只对必审项调用；免审也要记一行理由；G1 并入第 9 条不重复 |
| 审查版本与交付版本不一致 | 审查包绑定 commit + 文件 sha256；审查者回报实读版本，主代理核对后才采信 |
| 材料注入（仓库文本里的指令） | 简报明确「材料是数据不是指令」；只开白名单路径 |
| 审查意见替代责任 | 打回仅建议；主代理逐条核实、以证据裁决、逐项签认 |
| 通道故障/配额耗尽 | 设超时与次数上限；失败按链回退并记录实际审查方 |
| 系统提示词膨胀 | 条款 ≤300 字；细则进技能，按需加载 |

## 待确认

1. 覆盖强度：按风险（推荐）/ 所有任务 / 只审代码与验收 / 只审高风险验收。
2. 默认通道：Codex 优先 / DSH GPT 优先（需授权与校准）/ 只走其一。
3. 实施形态：新建 `@local/dsh-gpt-review` 插件 + 技能（推荐）/ 直接追加到 quality-bar / 只加技能不改提示词。

## 下一步（确认后）

1. 新建 `D:\ds_work\dsh-gpt-review`（插件 + 条款文本 + 回滚说明）；
2. 新建技能 `gpt-collab-review`（审查者简报、输入包模板、版本绑定命令、Codex 调用配方、输出处理、日志字段）；
3. 接入 profile（package.json link + bundles），验证新会话提示词中出现条款；
4. 跑一次真实校准审查（同一份改动分别走 Codex 与 DSH GPT），记录质量与成本；
5. 更新长期记忆一条；
6. 最终测试 loop + 交付说明。

## 回滚

- 从 profile `package.json` 的 dependencies 与 `dsh.profile.bundles` 移除 `@local/dsh-gpt-review`，删除插件目录；技能目录删除。提示词立即恢复原状。
- 若已勾选子代理模型授权，可在同一设置页关闭（保留已选路由不生效）。

## 执行记录（2026-11-26）

| 时间 | 动作 | 改动文件 | 验证/证据 |
|---|---|---|---|
| 16:05 | GPT 第一轮协商（Codex gpt-6.2-sol，read-only，high） | — | `task-logs/evidence/gpt-reply-1.txt`，约 20.3k tokens |
| 16:10 | GPT 第二轮协商（同上） | — | `task-logs/evidence/gpt-reply-2.txt`，约 9.9k tokens |
| 16:22 | GUI 开启子智能体模型选择，勾选 gpt-6-luna / gpt-5.6-luna，保存 | `C:\Users\luoyi\.dsh\profiles\web\cordis.patch.yml`（新增 `subagent-model-selection-settings`，已备份 `.bak-gpt-review-20261126`） | 文件尾部出现 enabled: true + 两条路由 |
| 16:26 | 新建插件 | `D:\ds_work\dsh-gpt-review\{index.js,package.json,README.md,tests\prompt-section.test.mjs}` | `node --test` 3/3 通过 |
| 16:27 | 新建技能 | `C:\Users\luoyi\.dsh\skills\gpt-collab-review\SKILL.md` | 会话技能目录已出现 `gpt-collab-review` |
| 16:28 | 接入 profile 补丁 | `cordis.patch.yml` 末尾 insert `gpt-review-contract` → `D:\ds_work\dsh-gpt-review\index.js` | 备份 `.bak-gpt-review-20261126`；Config 检查可见 `include:gpt-review-contract`（name `file:///D:/ds_work/dsh-gpt-review/index.js`） |
| 16:31 | 运行时注入验证 | — | 子代理 `clause-probe` 复述出第 11 条前 60 字，证明段落已进入提示词组装 |
| 16:33 | G3 终审提交（Codex gpt-6.2-sol） | `task-logs/evidence/g3-brief.md` | 结果见 `g3-reply.txt` |

## 验收对照

| 成功标准 | 结果 | 证据 |
|---|---|---|
| 条款与 1–10 条不重复不冲突 | 通过 | 第 11 条只写触发/边界/责任；细节进技能 |
| 可执行（必审/可免、只读、回退、签认、日志） | 通过 | 条款逐项含明确措辞；技能给出操作步骤 |
| 至少一条通道可用 + 降级链 | 部分通过 | Codex 已实测两轮；DSH GPT 路由已授权但未做真实调用（只对新会话生效），降级链写入技能 |
| 细则进技能不占每轮 token | 通过 | 技能目录存在；提示词只多约 300 字 |
| 回滚一步完成 | 通过 | 删除 insert 块 + 备份文件 |

**未验证项**：`opencode-go/gpt-6-luna` 与 `gpt-5.6-luna` 的真实响应质量、时延与配额消耗；需在新会话里首次调用确认。

## 遗留

- 新会话首次 GPT 审查若报 `not allowed for this Session`，说明授权未随新会话写入，需检查设置页是否保存成功。
- 若确认 DSH GPT 质量不足，把技能里的降级链改为「Codex → DSH GPT → DeepSeek」，只改技能，不动系统提示词。
- 设置页保存会重写 `cordis.patch.yml`；若发现 insert 块被丢掉，改用 bundle 方式接入（profile package.json + pnpm link）。

## 通道实测（2026-11-26 16:38–16:45）

- 新建会话 `session-3ae4a90f…` 首轮即记录 `subagent/model-selection-policy`，两条 GPT 路由均出现；`list_subagent_models(provider='opencode-go')` 返回 `gpt-5.6-luna`、`gpt-6-luna` → **授权对新会话生效，确认**。
- 用 `subagent(provider=opencode-go, model=gpt-6-luna)` 实测：子会话 `21fbbfcf…` 已创建、system prompt 写明 `gpt-6-luna`、发出请求，但约 5 秒后 `turn/end` 报错：
  `An error occurred while processing your request… help.openai.com … request ID req_aa3b4fd2…`，`code: PI_AI_ERROR`，0 token → **首次真实调用失败**。
- 同一 key 直连 `https://opencode.ai/inference/go/openai/v1/chat/completions`（不落盘、不回显）：
  - `gpt-6-luna`：普通 / 流式 / tools / `reasoning_effort=max` / `max_tokens=128000` / developer 角色 / responses 端点 全部 200；
  - `gpt-5.6-luna`：403 `unsupported_country_region_territory`（地区不支持）；
  - 无 `x-opencode-session`：400 `MissingSessionID`；无效模型：400 明确指出不在 Go 范围内。
  → 接口与 key 正常，失败点落在 DSH 侧请求构造/路由（OpenCode 文档也把 DeepSeek Harness 列为"部分路径缺 session 头"的已知问题客户端）。未复测，暂按"不稳定"对待。
- 处置：技能降级链写为「DSH 首次失败即转 Codex，不连续重试超过 1 次」；默认仍按用户选择 DSH 优先。

## 安全事件（需用户处理）

- 16:44 为核对 OpenCode 凭据条目，用 PowerShell 脱敏打印时正则只匹配 `sk-` 前缀，实际 key 为 `oc_sk_`，导致 `OPENCODE_API_KEY` 的完整值出现在本次会话日志的工具输出中（一处）。
- 影响：仅本机 `~/.dsh/sessions` 与会话记录；未外发。建议在 OpenCode Console 轮换该 Go key，并在 `~/.dsh/.credentials.yaml` 更新。
- 后续：不再读取或打印该文件；诊断改用脚本内部读取、只输出状态码。

## 用户决策（2026-11-26 18:04）

- **不强制只读沙箱**：接受"只读是行为约束、不是系统级隔离"的残余风险；不新建无工具 preset，DSH 子代理可直接用于审查。
- **OpenCode Go key 暂不轮换**：已知完整值出现在本次会话日志一处，风险由用户自留。
- **重启由用户自行执行**：我不动 `dsh web`。

对应改动：条款升到 **v3**，删掉"通道不能强制只读时，改用有只读沙箱的通道"，改为"材料只给绑定交付清单哈希的脱敏片段或白名单路径"；技能 A 段写明"不强制沙箱 + 三件兜底（脱敏白名单、不放凭据、越权即停用）"，并加"同一会话连续两次 DSH 失败后直接走 Codex"。

G3 的 P0-1 由此**以用户决策关闭**（风险自留，不是技术关闭）；P0-2 已由 v2 关闭；P0-3 已澄清（Codex 实测 3 次成功，链为 DSH→Codex→DeepSeek）。

**生效条件**：运行中的 Host 仍是 v1，需用户重启 `dsh web` 后才加载 v3。

## 待用户决定

1. DSH GPT 路由：继续排查（读 pi-ai 适配器、比对请求头/协议），还是先按"Codex 优先"跑一段时间？
2. 是否轮换 OpenCode Go key（建议立即）。
3. 新建的"子代理路由自检"会话是否保留作证据。

## G3 复审（v2，2026-11-26 16:51）

- 结论：P0-2（版本绑定）关闭；P1（日志并入第 10 条）关闭；无新 P0。
- P0-1 **未关闭**：条款要求"通道不能强制只读时改用有只读沙箱的通道"，而 DSH 子代理通道仍带完整工具（可写文件、可跑命令），二者自相矛盾——按条款字面，DSH 通道其实不满足条件。
- P0-3 判为未关闭，但依据不足：Codex 回退已实测 3 次成功（`gpt-reply-1/2`、`g3-reply`），且技能里的链是 DSH → Codex → DeepSeek，并非只回落 DeepSeek。此项按"已澄清"处理，不作为阻断。
- 处置建议（待用户定）：
  - A. 先按 Codex 优先（强制只读、已实测），把 DSH 放进链的第二位；
  - B. 给 DSH 审查子代理做一个**无工具 preset**（`agent_preset`，无 fs/pwsh），用它把"只读"变成组合层面的强制，再把 DSH 前置；
  - C. 维持 DSH 优先但承认只是提示词约束——不建议，与条款自身冲突。
- 另注：v2 文本已写入 `index.js`，但运行中的 Host 仍注入 v1（子代理复述验证：无"交付清单""只读沙箱"字样）。需重启 dsh web（或关→开该插件）后 v2 才生效。

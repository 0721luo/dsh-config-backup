# Computer Use（dsh-computer-use-win 0.6.1）全流程测绘与 Token 优化方案

> 审查对象：`C:\Users\luoyi\.dsh\profiles\web\node_modules\dsh-computer-use-win`（0.6.1，Windows）
> 方式：只读静态测绘（源码 + README + CHANGELOG）+ 一次无害的 `tools/list` 字节测量；本轮**未截图、未点击、未修改任何文件**。
> 缩写：**S**=`mcp/server.mjs`（1604 行）、**U**=`scripts/windows-uia.ps1`（4376 行）、**C**=`mcp/catalog.mjs`、**D**=`mcp/dsh-plugin.mjs`、**SS**=`mcp/settings-schema.mjs`、**B**=`mcp/browser.mjs`。
> 结论只代表本机 0.6.1 版本；上游新版本可能已变。

---

## 0. 一句话结论

它是一个“**MCP 工具面 + 常驻 PowerShell UIA 后端 + CDP 浏览器通道**”的三层结构：桌面观察靠 UI Automation 树（默认 250 节点、JSON 每节点约 246 字节），动作走“后台控件优先、必要时借前台真实输入”，截图在 DSH 里只回 PNG 路径。因此**每次观察的 token 成本几乎完全由 UIA 树的 JSON 体积决定**，右键菜单读不到不是点击能力缺失，而是**观察作用域只覆盖目标窗口、菜单是另一个顶层窗口**；最大的单次浪费是 `batch` 末尾无条件拉一棵 500 节点的全树（约 120KB / 3 万 token 量级），其次是 26 个工具约 27KB 的常驻 schema。

---

## 1. 它是什么、怎么接进 DSH

| 组件 | 位置 | 职责 |
|---|---|---|
| DSH 插件适配器 | `mcp/dsh-plugin.mjs` | 把 DSH 设置变成环境变量交给 MCP 服务；跟踪对话轮次；把思考/步骤喂给浮窗；以 `WCU_IMAGE_MODE=file` 让截图走文件而不是图片块（D:137、S:733-764） |
| MCP 服务 | `mcp/server.mjs` | 提供 26 个工具（当前“全部”方案）；参数校验、策略检查、把桌面请求分发给 PowerShell 后端、把浏览器请求交给 CDP 通道 |
| 常驻 PowerShell 后端 | `scripts/windows-uia.ps1` | 一个长期驻留的 `powershell -STA -Persistent` 进程，逐行 JSON 协议；做 UIA 读树、鼠标键盘、窗口、截图、OCR |
| 接管助手 / 浮窗 | `scripts/windows-takeover.ps1` | 独立进程：屏幕光晕、提示条、思考浮窗、直接监听 Esc 停止 |
| 设置页 / 操作记录 | `mcp/client.js` | “设置 → 电脑操控”页面；把工具调用渲染成人类可读的步骤 |
| 浏览器通道 | `mcp/browser.mjs` 等 | 带 `browserTab` 或网页元素 id 的调用走 CDP：后台读页面、按元素操作，**不动鼠标、不截图、不抢前台** |

- 工具全名 `windows_computer_use_<短名>`，在 DSH 里显示为 `mcp__wincu__<短名>`；共 **26 个**（25 个操作工具 + 1 个 `tools` 管理入口，C:2-29）。
- 装载方案：**全部 26 / 精简 12 / 懒启动 1 + 管理入口 / 自定义**（SS:32、README:200）。本机 profile 配置是 `mode: full`（`C:\Users\luoyi\.dsh\profiles\web\cordis.patch.yml` 的 `mcp-dsh-computer-use-win`），即**当前 26 个工具全部常驻**。

---

## 2. 一次调用的完整时序

```
模型 tool_call
  │ stdio JSON-RPC（逐行分帧，protocol.mjs）
  ▼
MCP 服务 handleRequest → tools/call → callTool(S:1086)
  ├─ 1. 参数校验 validateArguments(S:703-735)：类型/范围/长度/枚举
  ├─ 2. 策略检查 policy.mjs：工具是否被设置禁用、审批授权、DSH 自身窗口禁入
  ├─ 3. 观察类 → observeBackend(S:1182)；动作类 → backendText(S:1374)
  ▼
runBackend(S:1009) → 取“接管租约”（真正的鼠标键盘操作才显示屏幕提示）
  ▼
ensureBackend(S:984)：首次 spawn `powershell -STA -File windows-uia.ps1 -Persistent`
  握手 ready 后，后续请求逐行 JSON 往返（热路径约 8–50ms；冷启动约 550ms）
  ▼
PowerShell 后端 Invoke-Action(U:3373)
  ├─ 观察：Get-TreeResult(U:3156)
  │    ├─ Get-ScopeRoot(U:2091)：
  │    │    显式窗口目标 → FromHandle(HWND)；否则 → “本系列最后输入过的窗口”；
  │    │    scope=desktop → AutomationElement.RootElement
  │    ├─ Convert-Tree(U:2149)：ControlView、跳过离屏、CacheRequest 逐节点取缓存，
  │    │    默认 maxDepth 5/6、maxNodes 250/500、treeTimeoutMs 5000 逐节点检查
  │    └─ 每节点 Convert-ElementInfo(U:790-849)：id(uia:rt:RuntimeId)、depth、name、
  │         automationId、className、controlType、boundingBox、isEnabled、isOffscreen、
  │         hasKeyboardFocus（compact 模式；full 再加 localizedControlType/processId/
  │         runtimeId/value/patterns）
  ├─ 截图（仅 snapshot / ocr / screenshot）Capture-Screenshot(U:2769)：
  │    无遮挡前台窗口 → CopyFromScreen 屏幕裁切；否则 PrintWindow(PW_RENDERFULLCONTENT=2)；
  │    再退屏幕裁切并标 occludedPossible；System.Drawing 缩放到 maxWidth（默认 1600）；
  │    PNG 写 %TEMP%，30 分钟后清理
  ├─ OCR（仅 ocr / wait_for 文本 / find 稀疏兜底）：Windows.Media.Ocr（编译缓存的 C# helper），
  │    小字先放大再识别；带 query 时只返回命中行
  └─ 动作（click/type/keypress/…）：
       元素点击优先后台（BM_CLICK / UIA Invoke/Toggle）；右键、坐标点击、粘贴、组合键走
       真实 SendInput：目标临时到前台 → 落点校验 → 发送 → 指针/前台归还
       （若动作打开了菜单/下拉/对话框，前台保留不还——U:1166）
  ▼
结果序列化：
  - 观察类：一个 text 块 = JSON.stringify(元数据 + 树)；DSH 下截图变成 {path, bytes,
    delivery:"file", readHint}，不产生图片块（S:1174-1180、S:740-769）
  - 动作类：只回动作元数据（坐标/按钮/foreground/verification…），**不带任何新观察**
  - 若 UIA 稀疏（≤20 节点）或截断，附加 1 条 hint 引导改用 OCR/截图
  ▼
模型收到结果 → 需要看效果时必须**再发一次** snapshot/find/ocr
```

要点：

1. **动作与观察是分离的两步**。`backendText` 只回动作元数据（S:1374-1387）；要看结果必须第二次调用。这正是“逐步截图/反复观察”体感的来源。
2. **观察作用域默认是“窗口”不是“桌面”**。`Get-ScopeRoot` 默认解析到被操作窗口的 UIA 元素；菜单、下拉、独立对话框都是**另一个顶层窗口**，默认不在子树里。
3. **元素 id 只对“被观察过的对象”有效**：id 用 `uia:rt:<RuntimeId>`，登记在内存注册表；`observationToken` 只用于窗口位移补偿，约 5 分钟过期（U:1366-1402、U:2229-2251）。没观察过菜单，就没有菜单项 id。
4. **截图在 DSH 里不进对话**：只回 PNG 路径（约 200 字节元数据）。只有模型主动用看图工具读那个路径，才产生约 1–2k token/张的图片成本。插件的 `readHint`（S:764）反而在**诱导**模型去读图。
5. **浏览器通道是另一条路**：网页任务走 CDP，返回的是 `[id] role "name" value states` 的紧凑大纲 + 动作后的页面变化，不需要截图和 UIA 树；桌面 UIA 只是兜底。

---

## 3. 工具面与关键默认值

| 类别 | 工具 | 关键默认值 |
|---|---|---|
| 自检/窗口 | `health`、`list_windows` | `maxWindows: 50`（`includeInvisible:false`，最小化窗口也会列出并标 `minimized`） |
| 读界面 | `snapshot`、`accessibility_tree`、`find`、`element_info` | snapshot：`scope=active_window`、`viewMode=control`、`detailLevel=compact`、`maxDepth=5`、`maxNodes=250`、`includeScreenshot=true`、`maxWidth=1600`；accessibility_tree：`maxDepth=6`、`maxNodes=500`；find：`maxDepth=8`、`maxNodes=1200`、`maxResults=25`、`ocrFallback=true` |
| 截图/OCR | `screenshot`、`ocr` | ocr：`maxWidth=0`（原尺寸）、`resolveControl=false`、`includeScreenshot=false`，带 `query` 只回命中行 |
| 鼠标 | `click`、`double_click`、`move`、`drag`、`scroll` | click：`button=left`、`dispatch=auto`；**只有“元素 + 左键 + auto”才走后台**，右键/坐标必走真实输入 |
| 输入/控件 | `type_text`、`keypress`、`focus`、`invoke`、`set_value` | keypress：`dispatch=foreground`；background 只支持单个可打印字符；`invoke/set_value` 后台优先 |
| 窗口/启动 | `activate_window`、`move_window`、`close_window`、`launch_app` | launch_app 只能启动，命令解释器拒绝带参 |
| 等待/批量 | `wait`、`wait_for`、`batch` | batch：1–20 步、同一目标、结束**强制再观察一次**（用 accessibility_tree 默认 500 节点） |
| 管理 | `tools` | list/describe/enable/disable/reset，可运行时卸载/重载工具 |

---

## 4. Token 账目

### 4.1 固定开销（每次请求都付）

| 项 | 实测/构造 | 估算 token |
|---|---|---|
| wincu 工具 schema（`tools/list` 响应） | **27,350 字节**（snapshot 单工具最大 1,743 字节） | **≈ 6.8–7.6k** |
| MCP `initialize.instructions` | 2,653 字节 | ≈ 0.7k |
| 技能目录（41 条描述） | 7,933 字符 | ≈ 2.0–2.4k |
| 系统提示（31 段） | 12,791 字符 | ≈ 3.5k |

> 说明：MCP 工具 schema 会随**每一次**模型请求重发，与用不用无关。所以“26 个工具全开”本身就是一个每轮固定税。

### 4.2 单次调用的观察成本（按字段构造 + 代码默认值）

| 调用 | 典型体积 | 估算 token | 依据 |
|---|---|---|---|
| `snapshot` 默认 | 250 节点 × ≈246 字节 ≈ **61KB** + 元数据 | **≈ 15–17k** | U:806-849 每节点 10 个字段；S:182 |
| `accessibility_tree` 默认 | 500 节点 ≈ **123KB** | ≈ 30–33k | S:200 |
| **`batch` 末尾观察** | 强制调用 accessibility_tree 默认参数 → 同上 ≈ **123KB** | **≈ 30–33k** | S:1356-1362（无条件，除非目标关闭或预算不足） |
| `find` | 命中 ≤25 条，但内部强制 `detailLevel=full`（≈393 字节/节点） | ≈ 2.5–3k | U:3478、S:233-235 |
| `ocr` 无 query | 整屏文字 + 每个词的框，CHANGELOG 记 ≈52,000 字符 | 约 1.5–3 万量级 | CHANGELOG:43、U:4240-4271 |
| `ocr` 带 query | 只回命中行 | ≈ 0.6–1.5k | U:4258-4273 |
| `screenshot`（DSH file 模式） | 只回 PNG 路径 + 元数据 | ≈ 0.2k（不读图） | S:746-764 |
| 模型主动 `read_image` 截图 | 1600×900 PNG | ≈ 1–2k/张 | 按图片计费规则 |
| 动作（click/type/…） | 动作元数据 | ≈ 0.1–0.4k | S:1374-1387 |
| hint / warning | 每条 100–400 字符 | ≈ 0.1k | S:1203-1250 |

### 4.3 一个 10 步桌面任务的量级（估算）

| 方案 | 构成 | 量级 |
|---|---|---|
| 当前默认（全工具 + 每步 snapshot） | schema 7k×10 + snapshot 17k×10 + 截图/读图若干 | **≈ 25–30 万 token** |
| 仅把观察换成“紧凑 DSL + 增量 + 关截图” | schema 7k×10 + 观察 3–5k×10 | ≈ 10–12 万 |
| 再把工具面收敛到 lazy（1 个管理工具） | schema ≈1k×10 | ≈ 4–6 万 |
| 网页任务走 browserTab（CDP 大纲 + 变化） | 无 UIA 树、无截图 | 通常再降一个数量级 |

> 以上是量级估算，用于判断优化优先级，不是计费承诺。

---

## 5. 三个痛点的根因

### 5.1 右键：能点、看不见、没有专用观察

结论：**点击层没问题，缺口在“观察层 + 工具契约层”。**

1. **支持右键，但没有自动观察**：`click` 有 `button: right`（S:267）。`auto` 下只有“元素 + 左键”才走后台（U:3552）；右键一律走前台真实输入（U:3584-3599）。动作结果只回 `{ok, action, x, y, button, elementId, foreground:"kept in front: a menu… is showing"}`（U:1166）——**信号有，内容没有**。
2. **观察作用域是窗口，菜单是另一个顶层窗口**：`scope=active_window` 时根是被操作窗口的 UIA 元素（U:2091-2111）。经典 Win32 菜单（class `#32768`）、WPF/WinUI 的 Popup、右键上下文菜单都是独立顶层窗口（WS_POPUP），**不是应用窗口的子节点**，所以默认树里根本没有菜单项。
3. **`find` 也不会兜底**：OCR 兜底只在 `nodeCount ≤ 20` 或树被截断时触发（S:1203、S:1231）。正常应用窗口节点很多，于是 `find` 返回空结果且不提示——模型会误判“菜单不存在”。
4. **没有菜单 id 可用**：元素 id 只对观察过的对象登记（U:2229-2251）。菜单项从未被观察 → 没有 id、没有可用 `observationToken`。
5. **现有能力已经具备，只是没接上观察**：后端已有 `InMenuMode(hwnd)`（U:531-538，查 GUI_INMENUMODE/SYSTEMMENU/POPUPMENU）与 `VisiblePopups(processId)`（U:553-563，枚举同进程可见 WS_POPUP 窗口），但只在“动作后前台要不要归还”里用（U:1166、U:1221），**从未用于观察输出**。
6. **点击菜单其实是被放行的**：`Test-InputWindow`（U:982-997）对“目标进程的可见 popup”返回 true，`Assert-PointOnTarget`（U:1131-1141）因此不会对同进程菜单报 `POINT_COVERED`。也就是说：**只要模型知道菜单项的位置/id，就能点**；卡点是“看不到”。

可验证的临时绕过（不改代码）：
- 右键后用 `list_windows` 看是否多出一个无标题、class `#32768` 的窗口 → 用它的 `nativeWindowHandle` 作为 `snapshot` 的窗口目标读菜单；
- 或者 `snapshot{scope:"desktop"}`，但 250 节点预算会被其它窗口吃掉，不保证能读到菜单，且更贵；
- 或者 `ocr{query:"..."}` 读菜单文字（只有屏幕坐标，没有 id，且菜单文字必须能猜中）。

### 5.2 Token 过大：四个来源

1. **固定 schema 税**：26 个工具约 27KB，每请求 ≈7k token（懒启动方案只付 1 个工具 ≈510 字符）。
2. **UIA 树是“逐字段 JSON”**：compact 模式每节点仍约 246 字节，10 个字段里有 4–5 个（automationId、className、isEnabled、isOffscreen、hasKeyboardFocus）对大多数节点是空值或恒定值。默认 250 节点 ≈ 61KB ≈ 17k。
3. **`batch` 末尾全树**：`batch` 省掉多次往返，但结尾无条件用 `accessibility_tree`（默认 500 节点）拉全树 ≈123KB ≈ 33k，**可能比直接用 snapshot 更贵**。
4. **动作与观察分离**：每个动作后一次重观察；`snapshot` 默认还带截图（虽然 file 模式不产生图片 token，但要多一次采集、多一条 `readHint` 诱导读图）。

次要：hint/warning 文本、`windowObservation`、`find` 强制 full 细节、OCR 全量词框。

### 5.3 逐步截图繁琐

- 插件本身**没有强制每步截图**，但默认 `snapshot.includeScreenshot=true`，且动作结果不带任何观察，于是形成“动作 → 再 snapshot（带截图）→ 再看图”的固定三步。
- `readHint`（S:764）写的是 “Inspect path with an image-viewing tool”，会诱导模型读取 PNG，从而产生图片 token。
- 没有“动作 + 差异观察”合并的契约；`batch` 只适合已经规划好的连续动作，遇到弹窗/导航就停。
- 界面上的“步骤和截图”记录（client.js 渲染）是给人看的，不进模型上下文；模型侧的繁琐来自上面三条。

---

## 6. 优化思路（按收益/成本分层）

### A. 配置层（零代码，今天就能做）

1. **工具装载方案从“全部”改“懒启动”或“精简”**：`设置 → 电脑操控 → 工具加载`。懒启动只暴露 1 个 `tools` 管理工具（约 510 字符 schema），需要时再 `tools enable`；精简 12 个（约 9,030 字符级）。预期省 **5–6k token/请求**。
2. **`snapshot` 显式 `includeScreenshot:false`**，只在需要视觉时单独 `screenshot`；**`maxNodes` 80–120、`maxDepth:4`** 起步，不够再加。
3. **桌面任务“先 find、后 snapshot”**：`find` 只回 ≤25 条命中，远小于整树；`find` 的 `ocrFallback` 保留。
4. **OCR 一律带 `query`**，不要无参 `ocr` 拉全屏词框。
5. **少用 `batch` 做长序列**：在“末尾观察”被修好之前，`batch` 的收尾全树会抵消省下的往返；短批次（≤3 步）更划算。
6. **网页任务优先 `browserTab`（CDP）**，不要用桌面 UIA 读浏览器。
7. 浮窗内容保持默认“原文”，不要切“AI 总结”（会额外调用模型，README:109/130）。

### B. 低风险小改（1–2 天，改插件）

1. **动作后附带差异摘要**：click/type/keypress 等在结果里加 `changed`：焦点控件、窗口标题、是否打开菜单/弹窗、可见节点数变化（后端已有 `VisiblePopups`/`InMenuMode`）。
2. **右键后自动追加菜单观察**：检测到 `InMenuMode` 或新 popup 时，只枚举 `VisiblePopups(pid)` 并输出其子树（菜单通常 10–40 项），作为动作结果的一部分返回。**这一条直接消除本痛点的往返。**
3. **`find` 在菜单打开时把 popup 纳入搜索范围**；OCR 兜底门槛从“稀疏/截断”扩到“菜单打开且未命中”。
4. **`batch` 末尾观察按需**：`stopReason != completed` 时跳过；或改用 `snapshot{maxNodes:80, includeScreenshot:false}`；或只在“下一步需要看”时由模型显式请求。
5. **`readHint` 收窄**：改成“仅在需要视觉确认时读取该路径”，并提示一次读图约 1–2k token。
6. **`snapshot` 默认 `includeScreenshot:false`**（行为变更，但收益明确；需要视觉的场景由 UI 提示或工具描述引导单独截图）。

### C. 观察协议改造（收益最大，2–4 天）

1. **紧凑 DSL 替代逐字段 JSON**：每节点一行，例如
   `uia:rt:42-1234 Button "确定" @x,y,w,h`（省掉空 automationId/className、省略 false 布尔、合并 boundingBox 为四元组）。预期省 **60–70%** 树体积。
2. **增量观察（diff）**：以上一次观察为基线，只回新增/消失/名称或状态变化的节点；无变化时回 `unchanged` 一行。配合 `observationToken` 做基线版本号。
3. **专用 `scope:"popup"` / `menus` 观察**：只读目标进程的可见 popup 子树，深度 3–4、节点上限 60；菜单项带可点击 id。
4. **`find` 的 OCR 命中升格为可点击对象**：OCR 已能用 `FromPoint` 回查控件（U:4213-4236），命中且在控件内时返回 `uia:rt:` id，而不是裸坐标。
5. **稳定缓存**：同一窗口、同一版本号重复观察直接回 `unchanged`（模型重试时不重复付费）。

### D. 工具面收敛（中改，收益确定）

- 把 26 个工具合并为 2–3 个多路工具（`observe(action=snapshot|find|ocr|…)`、`act(action=click|type|…)`、`manage`），schema 从 ≈7k 降到 ≈1.5k/请求；或默认走懒启动、按任务阶段 `tools enable`。
- `snapshot` 与 `accessibility_tree` 功能重叠（后者等于前者 `includeScreenshot:false`），自定义方案里可只留一个。

### E. 与 DSH 协同

- 保持 `WCU_IMAGE_MODE=file`（已做，正确）；不要用 `read_image` 逐张读截图。
- 利用 DSH 的 tool-result-pruner/knowledge：大结果已在 8KB 处截头尾；但更好的是源头不产生大结果。
- 把 `rea`（约 250 个工具）按需启用——它的常驻 schema 量级远大于 wincu，是整体 token 的第一大户（见审查报告 01）。

---

## 7. 分阶段路线建议

| 阶段 | 内容 | 风险 | 预期收益 |
|---|---|---|---|
| 阶段 0（今天） | 工具装载改懒启动/精简；snapshot 关截图、降 maxNodes；OCR 带 query；网页走 browserTab | 无（只改设置/用法） | 每请求省 5–6k；单次观察省 50–80% |
| 阶段 1（1–2 天） | 右键后自动菜单观察；动作结果带差异摘要；batch 末尾观察按需；readHint 收窄 | 低（只加输出，不改输入路径） | 右键任务往返 -1~2 次；batch 单次省 20–30k |
| 阶段 2（2–4 天） | 紧凑 DSL；增量观察；`scope:"popup"`；OCR 命中升格 id | 中（要改输出契约与测试） | 树体积 -60~70%；重复观察趋零 |
| 阶段 3（1 周+） | 工具合并/懒加载默认；稳定缓存；上游提 PR | 中高（兼容性） | 固定 schema -70%+；长期任务成本再降 |

---

## 8. 未验证项与风险

1. **后台右键是否弹菜单**：`Post-BackgroundClick` 只 PostMessage `WM_RBUTTONDOWN/UP`（U:1501-1539），未发 `WM_CONTEXTMENU`、未 TrackPopupMenu；不同应用行为不同，**未实测**。默认 `auto` 的右键走前台，不受此影响。
2. **UIA 对各类菜单窗口的暴露程度**：经典 Win32 菜单通常以 `Menu`/`MenuItem` 暴露；WPF/WinUI Popup、Chrome 右键菜单、自绘菜单（如 Office/游戏）可能只有部分节点或不可见。需要在真实目标上验证。
3. **读图频率**：模型实际多常 `read_image` 截图路径，需要日志统计才能定量；当前判断来自 `readHint` 文案。
4. **`batch` 末尾观察的真实节点数**：取决于目标窗口，123KB 是 500 节点上限的构造值，实际可能 30–50KB；但方向不变（它用的默认参数比 snapshot 更大）。
5. 版本差异：以上行号与默认值只对 0.6.1 成立；升级后需复核 CHANGELOG。

---

## 9. 证据索引（关键行号）

| 事实 | 位置 |
|---|---|
| 26 工具目录 | `mcp/catalog.mjs:2-29` |
| 工具 schema 定义 | `mcp/server.mjs:139-542` |
| snapshot 默认值（maxDepth 5 / maxNodes 250 / includeScreenshot true / maxWidth 1600） | `mcp/server.mjs:157-184` |
| accessibility_tree 默认 6/500 | `mcp/server.mjs:187-202` |
| find 默认 8/1200/25 + ocrFallback | `mcp/server.mjs:217-236` |
| click 默认 left/auto；右键不后台 | `mcp/server.mjs:255-269`、`scripts/windows-uia.ps1:3552` |
| 动作只回元数据（无观察） | `mcp/server.mjs:1135-1137`、`1374-1387` |
| 观察作用域解析 | `scripts/windows-uia.ps1:2091-2111` |
| 每节点字段 | `scripts/windows-uia.ps1:790-849` |
| 树遍历与预算 | `scripts/windows-uia.ps1:2140-2190`、`3156-3221` |
| InMenuMode / VisiblePopups | `scripts/windows-uia.ps1:531-563` |
| 动作后前台保留（菜单信号） | `scripts/windows-uia.ps1:1166`、`1218-1223` |
| 同进程 popup 放行点击 | `scripts/windows-uia.ps1:982-997`、`1131-1141` |
| OCR 命中 | `scripts/windows-uia.ps1:4197-4273` |
| 截图来源与缩放 | `scripts/windows-uia.ps1:2769-2877` |
| 图片 file 模式 | `mcp/server.mjs:733-769`、`mcp/dsh-plugin.mjs:137` |
| batch 末尾全树观察 | `mcp/server.mjs:1300-1370`（尤其 1356-1362） |
| 懒启动/精简 schema 大小 | `mcp/server.mjs:609-620`、`CHANGELOG.md:188` |
| 工具烹饪/设置项 | `mcp/settings-schema.mjs:14-47`、`README.md:200` |

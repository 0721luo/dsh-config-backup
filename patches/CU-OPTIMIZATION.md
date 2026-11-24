# Computer Use Token 优化（2026-11-25 实施）

> 对象：`C:\Users\luoyi\.dsh\profiles\web\node_modules\dsh-computer-use-win@0.6.1`
> 范围：只动 Computer Use；其它 token 消耗未处理。
> 备份：`server.mjs.bak-cu-token-20261125`、`cordis.patch.yml.bak-cu-token-20261125`。

## 一、改了什么

### 1. 工具装载方案：26 → 13（profile 配置）

`~/.dsh/profiles/web/cordis.patch.yml` 末尾新增对 `mcp-dsh-computer-use-win` 的 config 覆盖：

```yaml
toolPreset: custom
enabledTools: [list_windows, find, snapshot, click, type_text, keypress, scroll, ocr, screenshot, wait_for, batch, tools, launch_app]
```

保留 `tools` 管理入口：需要 `invoke/set_value/element_info/activate_window/close_window/focus` 时，模型可先 `tools enable <名字>` 临时加载，不占用常驻 schema。

**收益**：wincu 工具 schema 从 26 个约 27,350 字节降到 13 个约 15KB，每请求固定开销约省 **3–4k token**。

### 2. 默认观察节点数下调（`mcp/server.mjs`）

| 工具 | 原默认 | 新默认 |
|---|---|---|
| `snapshot.maxNodes` | 250 | **150** |
| `accessibility_tree.maxNodes` | 500 | **250** |

默认截图仍为 `includeScreenshot: true`（DSH 下 file 模式只回 PNG 路径，不产生图片 token；读图才计费）。

**收益**：默认 snapshot 树体积约降 **40%**（250→150 节点）。

### 3. batch 末尾观察裁剪（`mcp/server.mjs`）

原逻辑：batch 结束无条件调用 `accessibility_tree`（默认 500 节点、深度 6），单次可达约 120KB。
新逻辑：

- 观察器优先级改为 `snapshot` → `accessibility_tree` → `screenshot`；
- 传 `includeScreenshot:false`、`maxNodes:120`、`maxDepth:4`（仅对树工具，screenshot 不传）。

**收益**：batch 收尾观察从约 500 节点降到 120 节点，单次省 **70%+**（约 2 万 token 量级）。

### 4. 右键/弹窗自动观察（`mcp/server.mjs`）

右键点击（或任何检测到“打开了菜单”的点击）后，自动枚举同进程的弹出窗口并读取浅层树，附加到点击结果：

- 用 `list_windows` 找同进程、非目标的 popup 窗口（`#32768`、class 含 Menu/Popup、或无标题小窗口）；
- 对每个候选调用 `snapshot{nativeWindowHandle, includeScreenshot:false, maxDepth:3, maxNodes:60}`；
- 最多 2 个候选、每个 60 节点；三次 200ms 轮询等待菜单出现；
- 结果新增 `popups[]`，菜单项带 `uia:rt:*` elementId，可直接 `click {elementId}`。

**收益**：右键后一次调用即可拿到菜单项与可点击 id，省掉“再 snapshot/find”的往返，并解决“菜单读不到”的根因（菜单是独立顶层窗口，窗口作用域树里没有）。

**实测（Win11 记事本）**：

- 右键返回 `foreground: "kept in front: a menu… is showing"` 与 `popups:[{nodeCount:9, tree:…}]`；
- 树中包含“撤消 / 插入表 / 使用必应搜索 / 拼写 / 显示和 Unicode”等 `MenuItem`，均带 elementId；
- `click {elementId: uia:rt:42-43650098-4-6}` 成功（`method: background:ExpandCollapse`），证明菜单项可点。

### 5. 观察字段裁剪（`scripts/windows-uia.ps1`）

compact 树的节点不再输出空字符串与默认布尔值：`name/automationId/className` 为空时省略，`isEnabled:true`、`isOffscreen:false`、`hasKeyboardFocus:false` 省略；非默认值（disabled、离屏、获得焦点）仍保留。`detailLevel:"full"` 不受影响。

实测同一窗口 38 个节点约 5.8KB（约 153 字节/节点，原约 246），**默认树体积再省约 35–38%**。

### 7. OCR 命中升格为 elementId（`scripts/windows-uia.ps1`、`mcp/server.mjs`）

- OCR 命中文字时用 `FromPoint` 找背后的控件，**校验它属于目标窗口**（`ownerMatches`）后注册 `uia:rt:*` 并随 `matched[].control.elementId` 返回；
- `find` 的 OCR 兜底改为 `resolveControl:true`，结果带 `elementId` 的命中可直接 `click/set_value`，不必按坐标试；
- 修复 OCR helper 编译失败：`.ps1` 中 C# 源码的 `‥…` 非 ASCII 字符改为 `\u2025\u2026` 转义，并把脚本保存为 UTF-8 with BOM（PS 5.1 按 ANSI 读 UTF-8 会导致 `error CS1010: 常量中有换行符`）。

实测：记事本输入 `ocr-check` → `ocr{query:"ocr-check",resolveControl:true}` 返回
`control:{elementId:"uia:rt:42-29888480", ownerMatches:true, controlType:"Document", className:"RichEditD2DPT"}`；
`click{elementId}` 成功。

### 6. 动作后摘要与截图提示（`mcp/server.mjs`）

- 输入类动作（click/type_text/keypress 等）结果新增 `after.activeWindow`（标题、pid、class），模型不必再调 `list_windows` 就能确认输入落点与标题变化；有 popup 时跳过（右键已有更强观察）。
- `snapshot` 描述改为“优先看树，树稀疏或需要视觉判断再读 PNG”；`readHint` 改为“仅在需要视觉时读取（约 1–2k token/张）”，减少盲目读图。

## 二、验证记录

| 检查 | 结果 |
|---|---|
| `node --check mcp/server.mjs` | 通过（无输出） |
| `dsh --profile web --dump-config` | exit 0；CU 段显示 `toolPreset: custom` 与 13 个 `enabledTools` |
| MCP 重载（`plugin_manager set_plugin include:mcp-dsh-computer-use-win` false→true） | 两次 `application: applied` |
| `windows_computer_use_tools operation=list` | `mode: custom`；12 个操作工具 `enabled:true` + `tools` 管理入口 |
| 右键点击记事本 | 返回 `foreground:"kept in front: a menu…"` 与 `popups[0].nodeCount=9`，含 5 个菜单项 |
| 点击菜单项“拼写” | `ok:true, method:"background:ExpandCollapse"` |
| 左键点击 + `type_text` | 返回 `after.activeWindow.title`；输入后标题变为 `*cu-test - Notepad`，`verified:true` |
| compact 树字段裁剪 | 38 节点约 5.8KB（约 153B/节点），空 name/automationId/className 与默认布尔已省略 |
| OCR 命中升格 | `control.elementId=uia:rt:42-29888480`、`ownerMatches:true`；`click{elementId}` 成功 |
| OCR helper 编译 | 非 ASCII 转义 + UTF-8 BOM 后编译通过（原 `CS1010` 不再出现） |
| 进程清理 | 测试启动的记事本已关闭 |

未实测：batch 收尾树的真实大小（需要完整桌面任务）。

## 三、回滚

```powershell
# 1) 源码
Copy-Item "C:\Users\luoyi\.dsh\profiles\web\node_modules\dsh-computer-use-win\mcp\server.mjs.bak-cu-token-20261125" `
          "C:\Users\luoyi\.dsh\profiles\web\node_modules\dsh-computer-use-win\mcp\server.mjs" -Force
# 2) 配置：删掉 profile cordis.patch.yml 末尾的 mcp-dsh-computer-use-win 覆盖段
# 3) 重载 MCP：禁用再启用 include:mcp-dsh-computer-use-win，或重启 DSH
```

也可用 `patches/cu-token-20261125.patch` 反向应用（`git apply -R`）。

## 四、已知限制与风险

1. **精简方案缺树外工具**：`invoke/set_value/element_info/activate_window/close_window/focus/double_click/move/drag/health/wait` 默认不加载。模型需要时用 `tools enable`；不会自动化恢复。
2. **batch 收尾只给 120 节点**：超大窗口可能截断（返回 `truncated:true`），需要时模型再 `snapshot` 显式提高 `maxNodes`。
3. **升级会覆盖**：重新安装 `dsh-computer-use-win` 会把 `server.mjs` 恢复为原版；升级后需重放本补丁（`patches/` 有 diff）。
4. **右键菜单已可读**：Win32 经典菜单（`#32768`）与 WinUI/Chromium Popup（class 含 Popup）均可；自绘菜单、某些游戏/Office 自定义菜单可能仍读不到，需要 OCR 兜底。菜单若在轮询 600ms 后才出现，本次不附加，下一次点击或手动 snapshot 仍可读。
5. **右键点击仍走前台**：`dispatch:'auto'` 下右键需要真实 SendInput，会短暂借用前台；无法后台右键（PostMessage 不触发 `WM_CONTEXTMENU`）。
6. **compact 树字段可变**：空 `name/automationId/className` 与默认布尔被省略，依赖固定字段的调用方应显式 `detailLevel:"full"`。
7. **OCR 升级有前提**：只有控件属于目标窗口（`ownerMatches:true`）才返回 elementId；目标被遮挡时只回屏幕坐标。OCR helper 首次调用会编译（可能几秒），之后走缓存。

## 五、下一轮计划（进一步省 token）

1. 动作结果附“变化摘要”（焦点、标题、是否弹窗），减少一次往返。
2. 观察输出紧凑 DSL（每节点一行），目标再省 60%。
3. 截图严格按需（`snapshot` 默认 `includeScreenshot:false`），并收窄 `readHint`。
4. OCR 命中升格为可点击 elementId。

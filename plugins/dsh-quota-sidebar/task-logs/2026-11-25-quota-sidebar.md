# 任务日志：右栏「额度」标签页（@local/dsh-quota-sidebar）

- 日期：2026-11-25
- 项目目录：`D:\ds_work\dsh-quota-sidebar`
- 目标：在 DSH Web 右侧边栏新增「额度」标签页，显示 DeepSeek API 余额、OpenCode Go 三档窗口、Codex 两档窗口，并显示各自的重置/到期时间。

## 目标与假设

- 用户选定：右栏独立标签页；打开时拉取 + 手动刷新 + 显示期间每 60 秒自动刷新；到期时间按各家语义。
- 假设：三家凭据已存在（`DEEPSEEK_API_KEY`、`OPENCODE_API_KEY` 在 DSH 凭据里，Codex 已登录）；民机通过本机代理访问 chatgpt.com。
- 不在范围：不改 DSH 核心、不新增 npm 依赖、不后台轮询、不写会话事件、不自动领券。

## 事实核查（动手前实测）

| 来源 | 端点 | 实测 |
| --- | --- | --- |
| DeepSeek | `GET https://api.deepseek.com/user/balance` | 200，`balance_infos[0].total_balance=72.16 CNY` |
| OpenCode Go | `GET https://opencode.ai/zen/go/v1/usage` | 200，`usage.rolling/weekly/monthly.percent + resetsAt` |
| Codex | `GET https://chatgpt.com/backend-api/wham/usage` | 200，`plan_type=plus`，primary/secondary window `used_percent`、`reset_at` |

- 凭据位置：`~/.dsh/.credentials.yaml`（refs）、`~/.codex/auth.json`。
- 关键发现：Node 的 fetch 不读 Windows 系统代理，chatgpt.com 直连必然失败（curl 走 `127.0.0.1:7897` 需 ~9 秒），因此 Host 半必须有「直连→代理隧道」回退。

## 方案与取舍

1. **分两半**：Host 取数（密钥不出本机），Client 只渲染。理由：三家接口无 CORS、Codex 拒绝非应用客户端、密钥不得进页面。
2. **传输**：`ctx.webServer.register({kind:'exact', path:'/dsh-quota/snapshot'})` + 同源 `fetch`。备选 Remote（`ctx.remote`）被否决：生产包里 Client 只接受生成的严格 codec，手写插件无法生成。
3. **代理**：直连 6 秒超时 → 探测代理（环境变量 → Windows 用户级 `ProxyEnable/ProxyServer`）→ CONNECT 隧道 + TLS，20 秒超时；成功路径记入 `proxyPreferred`，后续直接走隧道。
4. **缓存**：成功 120s / 失败 10s / 429 300s，in-flight 去重，`?force=1` 绕过。
5. **安全**：路由限本机（Host/Origin/Sec-Fetch-Site 三重校验）、`no-store`、只回固定字段（丢弃 Codex `user_id`/`email`）、密钥不回显不落盘。
6. **UI**：`sidebarRightTabs.register` 注册 `kind:'quota'`，`sidebar.right.pane.tab` 挂面板，`sidebar.right.tab.guide.entry` 挂入口卡；`keepMounted` 默认 false，轮询另加 `document.visibilityState` + `IntersectionObserver` 门控。
7. **进度条**：先做两层（轨道+填充），像素采样发现只有边框被绘制；再试内联渐变（同样只有边框）；最终改为 24 段小格、用 `border-top` 作填充——边框在这套 UI 里被证明能绘制。

## 独立质疑（无上下文子代理）

结论并入方案：成功/失败分别缓存、429 退避、失败不掩盖其它来源、路由鉴权与字段裁剪、`keepMounted` 与轮询门控自相矛盾、401/403/429 分开提示、时间戳统一为 epoch ms 由前端本地化、首次安装需重启或重新启用插件。

## 执行与验证证据

1. `node --check index.js / client.js` 通过；JSON 用 Node 解析通过（PowerShell 那次 BAD 是 ANSI 读取假象）。
2. `node test/transport-smoke.mjs`：6/6 通过（代理发现、chunked 解析、content-length 解析、codex 200 经隧道 6.7s、deepseek 200、opencode 200）。
3. 安装：`plugin_manager install_bundle link:D:/ds_work/dsh-quota-sidebar` → applied。
4. 路由：`GET /dsh-quota/snapshot?force=1` → 200，三家 `ok:true`（DeepSeek ¥72.16；OpenCode 3%/26%/13%；Codex plus 0%/44%）。
5. Host 代码热更：改写后仍在跑旧模块，改用 `set_plugin include:quota-sidebar` 关→开重新 apply，之后新逻辑生效（Codex 由超时变为 200）。
6. UI：刷新页面后右栏「打开右侧边栏」→ 指南页出现「额度」卡（`dqs-guide-entry`）→ 点击打开标签页；UIA 读到 5 个 progressbar（宽 1348、高 12 物理像素，`aria-valuenow` 3/26/13/0/44）。
7. 自动刷新：头部时间戳由 18:36:19 → 18:37:17（60 秒节拍生效）。
8. 截图取证：`PrintWindow` 抓不到合成层（进度条“消失”），改用桌面截图后像素采样确认分段条被绘制（填充亮、未填充暗）。
9. 预览图：`docs/preview.png`。

## 验收对照

| 验收项 | 结果 |
| --- | --- |
| 右栏出现「额度」标签页 | 通过（截图 + UIA） |
| 三家额度都在一屏 | 通过 |
| 含到期/重置时间 | 通过（各自语义） |
| 打开即拉取、手动刷新、60 秒自动 | 通过（时间戳变化） |
| 密钥不出本机 | 通过（Host 侧取数，路由只回固定字段） |
| 单源失败不影响其它 | 通过（独立降级 + 独立缓存） |

## 回滚

```powershell
cd C:\Users\luoyi\.dsh\profiles\web
# 从 package.json 的 dsh.profile.bundles 里去掉 "@local/dsh-quota-sidebar"，然后
pnpm remove "@local/dsh-quota-sidebar"
```
源码保留在 `D:\ds_work\dsh-quota-sidebar`，可随时重装。

## 遗留

- 首次安装后若标签页未出现，需刷新页面；Host 半改动需重新启用插件（或重启 `dsh web`）。
- Codex 的 `wham/usage` 是客户端内部接口，非官方文档契约，未来可能变化。
- 代理探测仅在 Windows 读注册表；其它平台依赖环境变量。

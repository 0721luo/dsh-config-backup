# 额度侧栏（@local/dsh-quota-sidebar）

在 DSH Web 的**右侧边栏**新增一个「额度」标签页，把三家的额度与到期时间放在一屏里：

| 卡片 | 数据源 | 显示内容 | 到期时间口径 |
| --- | --- | --- | --- |
| DeepSeek API | `GET https://api.deepseek.com/user/balance` | 可用余额、赠送余额、充值余额 | 预付费按量扣费，**没有到期日**（明确显示「无到期日」） |
| OpenCode Go | `GET https://opencode.ai/zen/go/v1/usage` | 5 小时 / 每周 / 本月 三个窗口的已用百分比 | 本月窗口的 `resetsAt` 视作**本周期结束**；每个窗口另有自己的重置时间 |
| Codex | `GET https://chatgpt.com/backend-api/wham/usage` | 5 小时窗口、每周窗口的已用百分比、计划类型、额外额度 | 每周窗口的 `reset_at` 视作**每周重置**；5 小时窗口另有重置时间 |

## 怎么打开

右侧边栏 → 起始页（「开始」标签）里的 **额度** 卡片 → 打开「额度」标签页。
标签页可以像其它页一样关闭、拖到另一栏或浮窗；标签页在，数据就在。

![额度侧栏](docs/preview.png)

## 为什么分两半

浏览器不能直接调这三个接口：它们没有 CORS 响应头、Codex 只接受应用自己的客户端，而且密钥绝不能进页面。
所以 **Host 半**（`index.js`）负责取数，把结果压成固定字段的 JSON，挂在同源精确路由上：

```
GET /dsh-quota/snapshot            # 命中缓存（成功 120 秒 / 失败 10 秒 / 429 退避 5 分钟）
GET /dsh-quota/snapshot?force=1    # 跳缓存，手动刷新用
```

**Client 半**（`client.js`）只做展示与刷新节拍，通过 `fetch('/dsh-quota/snapshot')` 读这份 JSON。

## 安装

与其它 `@local` 插件一样按 link 方式装进 profile，然后登记到 `dsh.profile.bundles`：

```powershell
cd C:\Users\luoyi\.dsh\profiles\web
pnpm add "link:D:/ds_work/dsh-quota-sidebar"
```

再在 `package.json` 的 `dsh.profile.bundles` 里追加 `"@local/dsh-quota-sidebar"`，随后重启 `dsh web`
（新 bundle 往往能通过 HMR 生效；若标签页没出现或路由 404，重启一次即可）。

自检：

```powershell
curl.exe -s http://127.0.0.1:3080/dsh-quota/snapshot
```

应返回 `{"generatedAt":...,"providers":[{...deepseek...},{...opencode...},{...codex...}]}`。

## 密钥与权限

- DeepSeek / OpenCode 的 Key 从 **DSH 凭据**读取（`DEEPSEEK_API_KEY`、`OPENCODE_API_KEY`）；缺省时回落到同名环境变量。Key 每次请求现取，不缓存、不落盘、不写日志、不回传页面。
- Codex 读取本机 `%USERPROFILE%\.codex\auth.json`（`CODEX_HOME` 可覆盖）里的 OAuth access token；**过期只提示去 Codex 刷新登录，不自行做 refresh**，避免和 Codex 应用抢 token。
- 路由只接受本机来源（`Host`、`Origin`、`Sec-Fetch-Site` 三重校验），响应带 `Cache-Control: no-store`；对 Codex 只投影固定字段，账户身份（`user_id`/`email`）不进页面。

## 刷新节拍

- 页面挂载时立即取一次；之后每 **60 秒**一次，但只在「文档可见 + 该标签页真的画出来了」时触发（`document.visibilityState` + `IntersectionObserver`）。
- 手动刷新走 `?force=1`，绕过 Host 缓存；两次加载间隔小于 5 秒会被合并。
- Host 侧另有缓存与并发去重：多个窗口同时打开也只会打一次上游。

## 失败与边界

- 三家**独立降级**：一家失败只影响它自己的卡片，另外两张照常显示。
- 401/403/429 分别给不同提示与退避：429 退避 5 分钟，401 提示重新登录（Codex）或检查 Key（DeepSeek/OpenCode）。
- `auth.json` 可能被 Codex 写到一半：读失败会等待 150ms 重读一次。
- 断网、超时（8 秒）、上游返回非 JSON、OpenCode 没有 Go 订阅，都各有一条明确的空/错状态。

## 不做的事

- 不改 DSH 核心、不新增 npm 依赖（只用 Node 内置模块）。
- 不在面板关闭后后台轮询、不写会话事件、不自动领券或签到。
- 不做 Codex token 刷新，不与 Codex 应用争用登录态。

## 改动后怎么生效

| 改了什么 | 生效方式 |
| --- | --- |
| `client.js` / 样式 | 刷新页面（F5） |
| `index.js`（Host 半） | 在插件管理里把 `quota-sidebar` 关掉再打开；不行就重启 `dsh web` |
| 新装插件 | 刷新页面；标签页没出现则重启一次 `dsh web` |

Host 半改动不会热更：DSH 会继续用已经加载的旧模块（这次调试时就遇到过——路由还在回旧逻辑，关→开插件后才换成新代码）。

## 进度条为什么是「分段小格」

试过「轨道 + 填充」两层 div 与内联渐变，浏览器里只有边框被真正绘制（像素采样确认整条是背景色）。
现在每格用 `border-top` 当填充、24 格按百分比点亮，边框绘制可靠，也不再依赖具体颜色变量。

## 自检记录（2026-11-25）

- `node test/transport-smoke.mjs` → 6/6 通过（代理发现、两种响应解析、三家端点各一次真实请求）。
- `GET /dsh-quota/snapshot?force=1` → 200，三家 `ok: true`。
- 右栏标签页渲染、五个进度条（`aria-valuenow` 3/26/13/0/44）、60 秒自动刷新（时间戳 18:36:19 → 18:37:17）均实测通过。

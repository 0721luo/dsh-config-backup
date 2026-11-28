# 额度侧栏

## 它做什么

在 DSH Web 的右侧边栏加一个「额度」标签页，一屏看三家额度：

| 卡片 | 显示 | 到期时间口径 |
| --- | --- | --- |
| DeepSeek API | 可用余额 / 赠送余额 / 充值余额 | 预付费按量扣费，**没有到期日** |
| OpenCode Go | 5 小时 / 每周 / 本月 已用百分比，各自的窗口重置时间 | 本月窗口的结束时间视作**本周期到期** |
| Codex | 5 小时 / 每周 已用百分比，计划类型，额外额度 | 每周窗口的重置时间视作**每周重置** |

窗口进度用 24 段小格表示；更新时刻显示在标题下，右上角 ↻ 手动刷新。

## 数据怎么来

- DeepSeek：`https://api.deepseek.com/user/balance`
- OpenCode Go：`https://opencode.ai/zen/go/v1/usage`
- Codex：`https://chatgpt.com/backend-api/wham/usage`

三个接口都由 **Host 半**请求，结果压成固定字段后挂在同源路由 `GET /dsh-quota/snapshot`
（`?force=1` 跳过缓存），浏览器只读这份 JSON，密钥不进入页面。

## 凭据

- DeepSeek / OpenCode 用 DSH 凭据里的 `DEEPSEEK_API_KEY`、`OPENCODE_API_KEY`；缺失时回落到同名环境变量。
- Codex 读 `%USERPROFILE%\.codex\auth.json`（`CODEX_HOME` 可覆盖）里的 OAuth token。
- Token 过期只提示去 Codex 刷新登录，不自行 refresh。

## 刷新

- 面板挂载时取一次；之后每 60 秒一次，但只在「页面可见 + 标签页确实显示」时触发。
- Host 侧缓存：成功 120 秒、普通失败 10 秒、限流 300 秒；并发请求合并。
- 网络：先直连，失败后自动改走本机代理隧道（环境变量优先，其次 Windows 用户级代理），并记住该来源的选择。

## 已知边界

- 需要 `DEEPSEEK_API_KEY` / `OPENCODE_API_KEY` 已存在于 DSH 凭据，或 Codex 已登录；缺一项只影响对应卡片。
- Codex 的 `wham/usage` 是客户端内部接口，频率参考 Codex 自身 60 秒轮询；本插件缓存 120 秒，不会更频繁。
- 侧栏只在有会话时可用；子代理会话里标签页照常显示。

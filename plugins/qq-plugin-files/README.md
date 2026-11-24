# dsh-plugin-qq-files

**只读**的 QQ 群文件工具：经 NapCat / OneBot 11 列群文件、下载群文件。
代码里**没有任何发送动作**，能调用的 API 被写死在白名单里。

## 为什么单独做一个插件

`dsh-plugin-qqchat`（本地库直读）保证「零网络」，所以它只能看到**已经下载到本机**的文件。
群文件库里的东西在服务器上，本地只有一个名字和大小 —— 要真下载，就必须走 QQ 协议。

所以拆成两个插件，各守各的边界：

| 插件 | 数据来源 | 能做什么 | 能不能下载 |
|---|---|---|---|
| `qq-readonly`（qqchat fork） | 本地解密库 | 搜索消息、上下文、定位本地媒体 | ❌ 只能读已下载的 |
| `qq-files`（本插件） | NapCat 的 OneBot HTTP | 列群文件、下载 | ✅ 需要 NapCat 登录 |

## 安全边界（代码里写死）

```js
const READ_ACTIONS = new Set([
  "get_login_info", "get_status", "get_version_info",
  "get_group_list", "get_group_info",
  "get_group_root_files", "get_group_files_by_folder", "get_group_file_url"
]);
```

- 其它动作一律抛错，包括所有 `send_*`、`set_*`、`delete_*`；
- 只连配置里的 `baseUrl`（默认 `127.0.0.1:3000`）；
- 下载只写到 `destDir` 下，单文件超过 512 MB 拒收；
- 下载完校验字节数与服务器声明一致，不一致就算失败、不落盘；
- 静态守卫 `node test/guard.test.mjs` 会对源码断言：没有发送动作、白名单全为 `get_*`。

## 任务级授权（默认拒绝）

没有授权时**所有查询都会被拒绝**，包括列群。授权不在模型手里：

```powershell
node D:\ds_work\dsh-qq\scope\grant.mjs grant --groups 930599350 --minutes 30 --task "整理讲义"
```

- `qq_files_groups` 只返回授权内的群，看不到其它群；
- `qq_files_list` / `qq_files_download` 对授权外的群直接拒绝（在发请求之前就拦）；
- 每次访问都往 `~/.dsh/qq-scope-audit.jsonl` 追加一条记录。

细节见 [`../qq-scope/README.md`](../qq-scope/README.md)。

## 工具

| 工具 | 作用 |
|---|---|
| `qq_files_status` | 检查 NapCat 在线状态、当前登录号、下载目录 |
| `qq_files_groups` | 列群、按名字过滤，拿到群号 |
| `qq_files_list` | 列群文件库（根目录或 `folder_id` 子目录） |
| `qq_files_download` | 按 `names` 子串筛选或 `all=true` 下载；同名同大小跳过，同名不同内容自动加 ` (2)` |

## 依赖：NapCat

本目录 `D:\ds_work\dsh-qq\napcat` 是 NapCat v4.18.42 的 Shell 包（含 Node 运行时）。

启动：

```powershell
# 1. 关掉正在运行的 QQ（NapCat 会顶号）
Get-Process QQ,QQEX -ErrorAction SilentlyContinue | Stop-Process -Force

# 2. 注入启动（NapCat 的 hook 要求 loader 在 QQ 的 app 目录里）
Copy-Item D:\ds_work\dsh-qq\napcat\napcat\loadNapCat.js `
  "D:\SOFTWARE\QQ\versions\9.9.31-49738\resources\app\loadNapCat.js" -Force

$root = "D:\ds_work\dsh-qq\napcat\napcat"
$env:NAPCAT_PATCH_PACKAGE = "$root\qqnt.json"
$env:NAPCAT_LOAD_PATH     = "$root\loadNapCat.js"
$env:NAPCAT_INJECT_PATH   = "$root\NapCatWinBootHook.dll"
$env:NAPCAT_LAUNCHER_PATH = "$root\NapCatWinBootMain.exe"
$env:NAPCAT_MAIN_PATH     = "$root\napcat.mjs"
& "$root\NapCatWinBootMain.exe" "D:\SOFTWARE\QQ\QQ.exe" "$root\NapCatWinBootHook.dll"
```

3. 取登录二维码（脚本已备好）：

```powershell
node D:\ds_work\dsh-qq\napcat\make-qr.mjs      # 生成 D:\ds_work\dsh-qq\napcat\qq-login-qr.png
node D:\ds_work\dsh-qq\napcat\check-status.mjs # 只查状态，不刷新二维码
```

> ⚠️ 别在轮询里反复调 `make-qr.mjs` —— 要一次新码会让旧码作废。

4. 登录成功后 OneBot HTTP 在 `127.0.0.1:3000` 起来（配置见 `napcat/config/onebot11_<QQ号>.json`）。

## 收工

```powershell
Get-Process QQ,QQEX,NapCatWinBootMain -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item "D:\SOFTWARE\QQ\versions\9.9.31-49738\resources\app\loadNapCat.js" -Force
```

QQ 的 `package.json` 不会被改，删掉那个 loader 就完全恢复原样。

## 实测记录（2026-11-05）

- 群 `2026年-量子力学`（930599350）：25 条文件记录 → 24 个唯一 PDF、54.6 MB，全部 `%PDF-` 头校验通过
- 单文件最大 45.1 MB（`【量子力学教程】第二版·周世勋.pdf`），下载正常
- 重复文件名（`第二章-波函数和薛定谔方程.pdf` 两个版本）已分别保留

## 已知限制

1. **必须登录 QQ**：会顶掉桌面客户端；用完按上面「收工」恢复。
2. **登录有风控风险**：非官方协议客户端，账号可能被要求二次验证。
3. **QQ 升级后 NapCat 可能要跟着升级**，`loadNapCat.js` 那条路径也要按版本号改。
4. 只实现群文件库；私聊文件、群相册等没做。

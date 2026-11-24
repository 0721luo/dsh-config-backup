# dsh-plugin-qqchat · 只读查询层（本地 fork）

本目录是 [`jcy0chenyuan0/dsh-plugin-qqchat`](https://github.com/jcy0chenyuan0/dsh-plugin-qqchat)（MIT）的本地 fork。
**改动只有一个方向：把「引擎里已经能读消息」变成「agent 可以按需查」**，没有新增任何发送能力。

## 为什么 fork

原版已经能：识别容器头 → 从 QQ 进程内存只读取密钥 → 解密 `nt_msg.db` → 解析 `40800` 消息体 → 定位媒体文件。
但 README 里的 P4（会话 / 消息 / 导出）标着未完成，CLI 与工具只暴露了 `doctor / find-key / decrypt / media`——
也就是说**模型只能定位媒体，不能搜文字**。

而实际用法是「我让 DSH 去 QQ 里找某件事」，需要的是查询工具。所以补了 4 个。

## 新增的东西

| 文件 | 改动 |
|---|---|
| `engine/qqchat/indexdb.py` | **新增**：把解密库摘成可查询索引（`<workdir>/index/<QQ号>.sqlite`），并实现会话列表 / 关键词搜索 / 上下文 |
| `engine/qqchat/cli.py` | 新增 `sync` / `conversations` / `search` / `context` 四个子命令；`sync --refresh` 可先重解密再同步 |
| `lib/index.js` | 注册 `qq_sync` / `qq_conversations` / `qq_search` / `qq_context` 四个工具 + 对应渲染 |

原版的 `qq_doctor` / `qq_find_key` / `qq_decrypt` / `qq_media` 原样保留。

## 工具

| 工具 | 作用 |
|---|---|
| `qq_sync` | 解密库 → 索引。默认增量（重叠 1 小时）；`full=true` 全量重建；`refresh=true` 先重解密再同步（约 30–40 秒） |
| `qq_conversations` | 列会话：名字、id（群号 / 私聊 uid）、条数、最后活跃时间 |
| `qq_search` | 按正文关键词子串搜索，多词 AND；可限会话、时间范围、群/私聊 |
| `qq_context` | 给 `conversation` + `msgId`，取前后各 N 条，锚点标 ▶ |

### 两个容易踩的坑（已在代码里处理）

1. **`msgId` 是 64 位整数**，超过 JS `Number` 的 2^53 精度。所以引擎**一律输出字符串**，
   工具参数也收字符串；转成数字再传会变成另一个 id，锚点就找不到。
2. **私聊没有发言人昵称**（`40090` 为空）。用 `40020 != 40021` 判断是不是自己发的，
   是则显示「我」，否则显示对方名字。

## 数据边界

- **只读**：源库 `mode=ro` 打开，先拷贝再解，原文件零写入；
- **不联网**：引擎里没有 `fetch` / `http` / socket，也没有任何 `send_*`；
- **不发消息**：这个 fork 里不存在发送代码路径，不是「靠开关关掉」；
- **密钥**：`OpenProcess(PROCESS_VM_READ)` + `ReadProcessMemory` 只读扫描，不注入、不 hook；
  密钥只落在 `~/.qqchat/keymap.json`，不回显明文。

## 任务级授权（默认拒绝）

查询类工具（`qq_search` / `qq_context` / `qq_conversations` / `qq_media`）现在受
`~/.dsh/qq-scope.json` 约束：**没有授权就一条都查不到**，授权外的会话直接拒绝。
授权由 `D:\ds_work\dsh-qq\scope\grant.mjs` 写入（模型工具无权创建），到点自动失效，
每次访问写 `~/.dsh/qq-scope-audit.jsonl` 审计。

```powershell
node D:\ds_work\dsh-qq\scope\grant.mjs grant --groups 930599350 --minutes 30 --task "整理讲义"
```

细节见 [`../qq-scope/README.md`](../qq-scope/README.md)。

## 已知限制

1. **只覆盖本机已同步的历史**。云端漫游、其他设备上的消息，本地库里没有。
2. **快照会过期**。QQ 收到新消息后，`nt_msg.db` 变了，但解密快照还是旧的。
   `qq_sync` 会显示 `staleSeconds`，超过 5 分钟会在结果里提示；要用最新数据就 `refresh=true`
   （或先 `qq_decrypt` 再 `qq_sync`）。
3. **依赖 QQ 正在运行**：密钥只在进程内存里，QQ 退出后 keymap 里已有的还能用，但新库拿不到。
4. **QQ 升级可能失效**：容器头/密钥形态若变，需要重新核对（原版 README 记录了解析细节）。
5. **可能触发杀软**：读进程内存 + 解密本地库的行为，部分安全软件会告警。
6. **索引很大**：25 万条消息的索引约 45 MB，放 `<workdir>/index/` 下，删掉可重建。

## 首次与日常

```text
qq_doctor          # 环境体检（可选）
qq_find_key        # 取密钥（只需要一次，QQ 版本不变就一直在）
qq_decrypt         # 解密 nt_msg.db（约 40 秒 / 256 MB）
qq_sync            # 建索引（约 13 秒 / 25 万条）
qq_search ...      # 之后随便查，百毫秒级
```

日常更新：`qq_sync refresh=true`（一步完成重解密 + 增量同步）。

## 安装方式（本机现状）

当前是通过 profile 补丁层挂载的，**不是**通过包管理器安装：

```yaml
# C:\Users\luoyi\.dsh\profiles\web\cordis.patch.yml
- insert:
    - id: plugin-qqchat-readonly-1
      name: 'D:\ds_work\dsh-qq\plugin-message\lib\index.js'
      config:
        workdir: 'C:\Users\luoyi\.qqchat\data'
        pythonPath: 'D:\tuling_work\tools\Python311\python.exe'
```

- 该 profile 的 `dsh.profile.patchReload` 是 `live`，改补丁层会热加载，不用重启。
- **改了 `lib/index.js` 不会自动生效**（ESM 按 URL 缓存）：需要重启 DSH，
  或把补丁里的 `id` / 入口文件名换掉以强制重新导入。
- 回滚：删除补丁里那段 `- insert:`，或恢复同目录的 `cordis.patch.yml.bak-*`。

## 回滚 / 卸载

1. 从 `cordis.patch.yml` 删掉 `plugin-qqchat-readonly-1` 那段；
2. 想清干净再删 `C:\Users\luoyi\.qqchat\`（keymap、解密快照、索引都在这里）；
3. 本目录可以直接删，没有任何东西注册到系统里。

## 许可

继承原仓库 MIT。

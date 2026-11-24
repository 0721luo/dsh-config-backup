# DSH 0.2.2-rc.3 → 0.2.2-rc.5 升级预检

> 结论：**可以升级**。预计会出现 2 个 pnpm peer 警告（不阻塞），1 个插件已知不兼容但当前已被跳过。升级后必须运行 `post-upgrade-check.mjs`。

## 一、环境与依赖

- 目标版本：`0.2.2-rc.5`，要求 Node `>=24.9.0`；本机 Node v26.12.1，满足。
- rc.5 内部包全部为 `0.2.2-rc.5`，profile 插件不直接依赖这些内部包（MCP 插件是独立 stdio 进程）。

## 二、兼容性矩阵（本地实测 peer 声明）

| 插件 | 版本 | 对 rc.5 的风险 | 说明 |
|---|---|---|---|
| `dsh-computer-use-win` | 0.6.1 | 低（peer 警告） | peer 上限写的是 `dsh-mcp-client@0.2.2-rc.1`，rc.5 不在列表 → pnpm 警告；但它是独立 MCP 服务，协议兼容，补丁与工具不受影响 |
| `dsh-providers-hub` | 0.2.1-rc.3 | 低（peer 警告） | 同上，peer 只列到 `0.2.2-rc.1`；插件实际调用公开服务 |
| `dsh-find-plugin` | 0.4.0 | 已不兼容 | peer 要求 `dsh-tools@^0.1.x`；rc.3 起 `--dump-config` 已报“incompatible … skipped”，rc.5 同样跳过。可保留（自动跳过）或从 bundles 删除 |
| `dsh-echocat-skill-panel` | 5.1.3 | 低 | peer 为 `dsh-llm@*` |
| `@local/*`（6 个） | 1.x | 无 | 只依赖 Cordis 公开 API（systemPrompt / slots / events），rc.5 未声明破坏性变更 |

## 三、升级步骤

```powershell
# 1) 升级前快照
node D:\ds_work\dsh-config-kit\backup.mjs --reason before-upgrade

# 2) 升级（会替换全局包；当前运行的 DSH 进程需随后完全退出）
npm install -g @deepseek-ai/dsh@0.2.2-rc.5

# 3) 完全退出 DSH（关窗口后右键托盘 → 退出），再重新打开
# 4) 自检
node D:\ds_work\dsh-config-kit\post-upgrade-check.mjs
```

自检通过标准：`"ok": true`（版本、插件、CU 补丁、记忆、快照、`--dump-config` 均正常）。

## 四、升级后可能出现的问题与处理

1. **pnpm peer 警告**：`安装依赖时出现 peer dependencies 警告`，不影响使用；若 DSH 启动失败，查看 `%APPDATA%\..\.dsh\profiles\web\.plugin-manager\logs`。
2. **CU 工具消失/补丁被覆盖**：运行 `apply-cu-patch.ps1` 并重载 MCP。
3. **右栏面板空白**：刷新页面（F5）；仍空白则检查 profile `node_modules/@local/dsh-ai-tips` 链接。
4. **`dsh-find-plugin` 警告**：属预期，可在 `设置 → 插件` 停用。

## 五、回滚

```powershell
npm install -g @deepseek-ai/dsh@0.2.2-rc.5   # 若需回退：
npm install -g @deepseek-ai/dsh@0.2.2-rc.3
```

完全退出 DSH 后重开；配置与插件不受版本回退影响（profile 独立）。快照在 `D:\ds_work\dsh-config-backup\snapshots`。

# @local/dsh-post-task-tests

任务后自动测试（B+C 方案的 M1/M2）：**先探测项目测试命令，再以无 shell 白名单方式执行**。

## 当前范围（M1/M2）

- `bin/detect.mjs`：探测 `package.json` scripts / pytest / cargo / go / dotnet / maven，兜底 `node --check`，把配置写到工作区外。
- `lib/config.js`：加载、校验（exe 白名单、禁 shell 元字符、超时范围、`allowShell:false`）。
- `lib/runner.js`：`spawn` 数组、环境变量白名单、超时整组终止（Windows `taskkill /T /F`）、输出截断、脱敏、原子写 `last-run`。
- `index.js`：M3 已接事件——`tools/post-execute` 记录写入、`agent/turn-stopping` 入队后台执行、`test_run` 工具；失败注入与 3 次 loop 在 M4。
- 安装后需完全重启 DSH 才加载新 host 代码。

## 用法

```powershell
# 1) 探测并生成配置（写到 ~/.dsh/post-task-tests/<project-hash>.json）
node D:\ds_work\dsh-post-task-tests\bin\detect.mjs --project D:\ds_work\dsh-config-kit

# 2) 看探测结果但不写
node D:\ds_work\dsh-post-task-tests\bin\detect.mjs --project D:\ds_work\dsh-config-kit --print

# 3) 执行默认检查（或 --check <id>）
node D:\ds_work\dsh-post-task-tests\bin\run.mjs --project D:\ds_work\dsh-config-kit --check syntax
```

## 安全边界（已实现）

- 配置默认在**工作区外**，模型默认改不到；项目内 `.dsh/tests.json` 只作草稿。
- 只允许白名单可执行文件（node/npm/pnpm/pytest/cargo/go/dotnet/mvn/gradle/make 等）。
- 参数里出现 `&&`、`||`、`;`、`>`、反引号等直接拒绝。
- 子进程只继承白名单环境变量，token/key 不进子进程。
- 输出截断 200KB、脱敏后落盘；`last-run` 原子写。

## 配置示例

```json
{
  "version": 2,
  "checks": {
    "unit": { "kind": "command", "exe": "npm", "args": ["run", "test"], "timeoutMs": 300000, "trigger": ["on-write:code", "on-demand"] }
  },
  "loop": { "maxAttempts": 3, "maxWallClockMs": 600000 },
  "security": { "allowShell": false }
}
```

## 下一步（M3+）

- `tools/post-execute` 记录写入 → `agent/turn-stopping` 入队 → 后台执行 → 下一轮 `agent/pre-step` 注入（user 消息，带数据边界）。
- `test_run` 工具、3 次 loop、`assert`/`spec` 检查、CI 配置。
- **UI / Computer Use 检查（M5，可选）**：`kind: "computer-use"`，仅 `on-demand` 触发；模型按 `steps` 操作、按 `assertions`（UIA 文本/窗口标题/OCR）断言，插件记录结果；不在每轮自动跑，避免抢前台。

## 当前状态（2026-11-26）

- M1 探测、M2 安全执行：✅
- M3 自动触发（写入 → 轮末 → 后台检查 → last-run）：✅（events.log 14:59:38 验证）
- M4 失败 loop（指纹 + 3 次 + `agent.steer` 注入）：✅（真实会话第 1 次 + CLI 模拟 1–3 次与 loop-stop）
- M5 assert 检查：✅（`assert-selfcheck` 通过）；Python 项目优先使用 `.venv` 的 python
- M5.5 多检查调度：✅（syntax + assert-selfcheck 同轮；每轮最多 3 个、60s 冷却）
- M6 CI 模板：✅ `templates/github-workflow.yml`、`templates/lefthook.yml`（需复制到项目）
- 试点：`dsh-config-kit`（syntax + assert-selfcheck）、`ashare`（pytest，213 passed）
- CLI 模拟：`node bin/simulate.mjs --project <dir> [--attempts N] [--fail]`

> 事件接线切换（scheduler）需要一次 DSH 重启才在会话中生效；CLI 路径已独立验证。

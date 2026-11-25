# 2026-11-25 任务后自动测试 M1/M2 实施

## 任务
- 名称：post-task-tests M1（探测）与 M2（安全执行器）
- 时间：2026-11-25 22:15（Asia/Shanghai）
- 目标：能在任意项目上探测测试命令、以无 shell 白名单方式执行、输出结构化结果与脱敏日志。
- 成功标准：
  1. `detect.mjs` 能生成工作区外配置；
  2. `run.mjs` 能执行检查并写 last-run；
  3. 非法 exe / shell 元字符被拒绝；
  4. 失败路径返回非零并保留错误输出。
- 授权方式：用户“开始进行”。

## 方案与取舍
- 配置放 `~/.dsh/post-task-tests/<project-hash>.json`（工作区外），项目内 `.dsh/tests.json` 仅作草稿。
- 执行器：`spawn` 数组、`shell:false`、env 白名单、超时 `taskkill /T /F`、输出截断 200KB、脱敏。
- 只实现 `command` 检查；`assert`/`spec` 留到 M5。

## 执行记录
| 时间 | 动作 | 改动文件 | 验证/证据 |
|---|---|---|---|
| 22:10 | 创建插件骨架 | `D:\ds_work\dsh-post-task-tests\{package.json,cordis.patch.yml,index.js,README.md}` | node --check 通过 |
| 22:12 | 实现配置/探测/执行 | `lib/config.js`、`lib/detect.js`、`lib/runner.js`、`bin/detect.mjs`、`bin/run.mjs` | 6 个文件 node --check exit 0 |
| 22:14 | 探测 dsh-config-kit | 生成 `9b4de34f3b7ca410.json` | checks=[syntax]，notes 提示补测试 |
| 22:15 | 执行 syntax 检查 | `last-run-9b4de34f3b7ca410.json` | exit 0，80ms，命令 `node --check backup.mjs` |
| 22:16 | 安全拒绝测试 | — | 非法 exe `powershell` 与 `&&` 均报错 |
| 22:16 | 失败路径测试 | — | 不存在的文件返回 exit 1，stderr 可见 |

## 验收
- 配置生成：✅
- 执行与记录：✅
- 安全边界：✅（白名单、禁 shell 元字符）
- 失败可见：✅
- 未验证：事件接入（M3）、后台 job、loop、assert/spec（M5）、Windows 进程树实测（M2 仅代码路径）。

## UI / Computer Use 检查（用户补充）

- 允许测试调用 Computer Use：设计为 `kind: "computer-use"`，声明 `steps`（type_text/keypress/click）与 `assertions`（UIA 文本、窗口标题、OCR），由模型按需执行，插件记录结果。
- 约束：**只在 on-demand 触发**，不进每轮自动检查（避免抢前台/动键鼠）；危险操作（删除/提交/支付）不得放进自动 CU 检查；截图与树作为数据注入（非指令）。
- 已写入 `docs/POST-TASK-TESTS.md` 第四节、SOP S5 与插件 README。

## M3 安装记录

| 时间 | 动作 | 改动文件 | 验证/证据 |
|---|---|---|---|
| 22:25 | 实现事件接入与 test_run 工具 | `index.js`（post-execute 记录、turn-stopping 入队后台执行、test_run 工具） | node --check exit 0 |
| 22:26 | 安装插件 | profile package.json / bundles | `application: applied`；dump-config 能找到 |
| 待办 | 重启 DSH 后验证 | — | test_run 工具出现、改文件后 last-run 更新 |

## M4/M5/M6（2026-11-26 01:30）

| 时间 | 动作 | 改动 | 验证 |
|---|---|---|---|
| 01:20 | M4：失败指纹 + 3 次 loop + `agent.steer` 注入 | `index.js`（fingerprint/feedbackText/ATTEMPTS） | node --check 通过；steer 待重启验证 |
| 01:22 | M4 失败路径 CLI | 临时改配置指向不存在文件 | `run` exit 1、FAIL、stderr 截断，配置已恢复 |
| 01:25 | M5：assert/spec 支持 | `lib/config.js`、`lib/runner.js`、`bin/run.mjs`、`index.js` | assert 执行 `node selfcheck.mjs` → PASS |
| 01:26 | dsh-config-kit 自检脚本 | `selfcheck.mjs` + 配置 `assert-selfcheck` | PASS，failures=[] |
| 01:28 | M6 模板 | `templates/github-workflow.yml`、`templates/lefthook.yml` | 文件就绪，需复制到项目 |

## M4 steer 测试（2026-11-26 02:00）
- 临时把 `syntax` 检查改为 `node --check tmp-steer-missing.mjs`（必然失败）。
- 结果（events.log）：
  - `18:00:02 write edit ...m1m2.md`
  - `18:00:08 turn-stopping dirty=1`
  - `18:00:08 ran syntax FAIL D:\ds_work\dsh-config-kit`
  - `18:00:08 steered syntax attempt=1`
- 会话收到 `[post-task-tests] 自动测试 syntax 失败（第 1/3 次）…` 的 user 消息，说明 `agent.steer` 生效。
- 已恢复配置（`9b4de34f3b7ca410.json`），`test_run` 返回 `PASS syntax exit=0 237ms`；本轮写入将触发一次 PASS，清零计数。
- 结论：M4 的“失败 → 注入 → 修复 → 重测”loop 闭环成功；第 2/3 次与 `loop-stop` 未实际跑到（为安全未强制造 3 次失败）。

## 多检查自动触发验证（2026-11-26 04:22）
- 本轮写入触发 turn-stopping，预期同一轮跑 `syntax` 与 `assert-selfcheck`，`last-run` 出现 `runs[]` 两条。
- 下一步：临时把两项都改成失败，连续 3 轮验证 `steered attempt=2/3` 与 `loop-stop`，然后恢复。
- `index.js`：turn-stopping 现在按 `trigger` 选检查（`on-write:code`/`on-write:any`/`on-turn-end`），每轮最多 3 个、每检查 60s 冷却；失败聚合为一条 steer（第 N/3 次），成功清零。
- `last-run` 增加 `runs[]`，保留顶层 `checkId/ok` 兼容旧脚本。
- `detect.js`：Python 优先使用项目 `.venv/Scripts/python.exe`，再退回 `python`/`py`；`python -m pytest -q`。
- `config.js`：允许项目 venv 的 python 可执行文件（仍禁 shell 元字符）。
- **ashare 试点**：`detect --project D:\ds_work\ashare` 生成 `pytest` 检查；`python -m pytest -q` 运行 **213 passed，46.3s，exit 0**。
- 待重启验证：dsh-config-kit 的 `syntax` + `assert-selfcheck` 是否在同一轮自动跑。

## 多检查与 loop 上限验证（2026-11-26 04:30）
- 新增 `lib/scheduler.js`（调度/指纹/steer/上限抽离）与 `bin/simulate.mjs`（CLI 模拟，不需要重启 DSH）。
- **正常一轮**：`syntax:PASS, assert-selfcheck:PASS`，无 steer。
- **连续失败 4 轮**：第 1/2/3 次 `steered=true`（消息“第 1/3、2/3、3/3 次”），第 4 次 `steered=false, loopStopped=true`。
- **恢复**：正常一轮 `PASS`，计数清零。
- **ashare**：`pytest` 复跑 `exit 0`（213 passed，28.96s；首次 46.3s）。
- 事件接线切换到 scheduler：**下次重启 DSH 后生效**（当前进程仍跑旧单检查逻辑）。

## 风险与遗留
- 兜底只检查一个入口文件，不等于真正测试；正式项目需补 `test`/`lint` 脚本。
- `index.js` 目前是空实现，安装不会改变行为；M3 接入事件后才生效。
- M3 需要安装插件并重启 DSH。

## 回滚
- 删除 `D:\ds_work\dsh-post-task-tests` 与 `~/.dsh/post-task-tests` 即可；未改动现有插件。

## M3 重启验证（2026-11-25 22:38）
- `test_run projectRoot=D:\ds_work\dsh-config-kit` → `PASS syntax exit=0 77ms`。
- 自动触发：本轮写入本文件后，等轮末验证 last-run 时间戳与 checkId。
- 2026-11-25 23:00 复测：events.log 已出现 `apply-start`、`write edit`、`turn-stopping dirty=1`；修复 DIRTY 提前删除 bug 后再次重启，本轮写入触发最终验证。
- **2026-11-25 23:00 自动触发闭环**：`14:59:25 write edit` → `14:59:38 turn-stopping dirty=1` → `14:59:38 ran syntax PASS D:\ds_work\dsh-config-kit`；`last-run` ts 更新为 `14:59:38.759Z`，ok=true，87ms。

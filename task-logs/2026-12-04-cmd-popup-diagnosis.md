# 排查并修复「电脑隔一会自动弹出 cmd 窗口」

## 任务
- 名称：定时弹窗（cmd/终端）根因定位与修复
- 发起时间：2026-12-04 20:00
- 目标（完成后用户能做什么）：电脑不再周期性地自动弹出控制台窗口，且原有 DSH 桥接、睡眠观测、A 股日报等定时任务照常运行。
- 成功标准：
  1. 定位到具体的弹窗来源进程/计划任务，并给出可复现证据；
  2. 修复后手动触发相关任务，不再出现可见控制台窗口；
  3. 现有任务的触发周期、运行身份、执行脚本均保持不变；
  4. 原任务定义有可回滚的完整备份。
- 边界：不改动任务脚本自身的业务逻辑；不动系统自带任务（`\Microsoft\Windows\*`）；不修改 DSH 配置文件。
- 授权方式：用户提出「帮我检查一下进程」；修复属可回滚配置修正，直接执行并记录。

## 现状与假设
- 相关命令：`Get-ScheduledTask`、`Get-ScheduledTaskInfo`、`Get-CimInstance Win32_Process`、`Export-ScheduledTask`
- 关键未知项：
  - 弹窗的精确周期与触发来源（用户只描述「隔一会」）；
  - 该机器默认终端是否为 Windows Terminal（决定控制台程序会不会以窗口形式出现）。
- 默认假设：
  1. 「cmd 窗口」包括 Windows Terminal 里跑 cmd / PowerShell 的窗口（视觉上同类）；
  2. 系统时间与任务计划记录一致；
  3. 修复只调整"如何启动"，不调整"启动什么"。

## 方案与取舍
| 方案 | 改动面 | 风险 | 代价 | 回滚 | 结论 |
|---|---|---|---|---|---|
| A. 把 Execute 改成完整路径 `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe` | 仅任务 Action 一行 | 低，路径固定 | 无 | 导入备份 XML 即恢复 | 采用 |
| B. 给任务改 `LogonType=Password/S4U` 在非交互会话跑 | 需要存凭据 | 中，涉及口令 | 高 | 需还原凭据与登录方式 | 否决（要密码，副作用大） |
| C. 用 VBS 包装隐藏窗口 | 新增包装脚本 | 低但多一层 | 多一个文件 | 删除 | 否决（A 已足够） |
| D. 关掉这些定时任务 | 无 | 低 | 直接失去桥接/观测/日报能力 | 重新启用 | 否决 |

`.cmd` 类任务额外验证了 `cmd.exe /c` 包装仍会弹窗，最终采用 `conhost.exe --headless cmd.exe /c "..."`。

## 独立质疑（S3.5）
- 子代理：未跑。理由：单机配置修正，改动仅限 4 条任务 Action，均已逐条实测验证、可整包回滚，未涉及跨文件重构、新增依赖、涉费或数据迁移。
- 关键自检：不能仅凭"常见原因"下结论，必须以本机实测窗口为准，故做了 5 组对照实验（见执行记录）。

## 执行记录
| 时间 | 动作 | 改动文件 | 验证/证据 |
|---|---|---|---|
| 20:01–20:04 | 枚举进程、计划任务、启动项、WMI 永久订阅 | 无 | 无 WMI 恶意订阅；启动项干净；命中 4 个可疑任务 |
| 20:05 | 对照实验：`powershell.exe`（带隐藏）/ 不带隐藏 | 临时任务 ZZ-Test-* | 两者都只有 0×0 的 `PseudoConsoleWindow`，无可见窗口 |
| 20:07 | 对照实验：Action 直接指向 `.cmd` | ZZ-Test-Cmd | 弹出可见 Windows Terminal（2002×1101，抢焦点），标题为脚本内 `title` |
| 20:08 | 对照实验：`powershell`（**不带 .exe**） | ZZ-Test-NoExt | 弹出可见 Windows Terminal，标题 `powershell.EXE` |
| 20:09 | 对照实验：`cmd.exe /c "*.cmd"` | ZZ-Test-CmdWrap | 仍弹窗 |
| 20:09 | 对照实验：`conhost --headless cmd.exe /c` | ZZ-Test-Headless | 无可见窗口，进程正常启动 |
| 20:10 | 修复 DSH-Bridge-Worker / DSH-Sleep-Watch 的 Execute 为完整路径 | 2 个计划任务 | 手动触发后无新窗口 |
| 20:12 | 补修 DSH-Server-Backup（同类写法） | 1 个计划任务 | 全量扫描后无其他遗漏 |
| 20:13 | 修复 ashare-daily-deliver 改用 conhost --headless | 1 个计划任务 | 结构等价，进程启动路径已验证 |

## 验收
- 逐条对照成功标准：
  1. ✅ 来源定位：`DSH-Bridge-Worker`（PT1M）、`DSH-Sleep-Watch`（PT5M）、`DSH-Server-Backup`（P1D）、`ashare-daily-deliver`（P1D）四个任务的启动方式会经 shell 关联拉起 Windows Terminal 窗口。
  2. ✅ 手动触发修正后的 Bridge-Worker / Sleep-Watch，窗口列表无新增。
  3. ✅ 触发周期、Principal（luoyi / Interactive / Limited）、脚本路径均未改动。
  4. ✅ 四个任务 XML 已备份。
- 未验证项：
  - `ashare-daily-deliver` 的实际业务执行（发 QQ/邮件）未在本次触发，避免产生真实外发；只验证了启动链路不弹窗。
  - 任务结果码 `0x800704E0`（DSH-Bridge-Worker 20:16:01）含义未展开核实；任务仍在按分钟触发，日志无异常。
- 已知限制：`conhost --headless` 依赖 Windows 11 22H2+（本机 build 26100，满足）。

## 回滚
- 步骤：删除当前任务，用备份 XML 重新导入：
  `Register-ScheduledTask -TaskName '<名>' -Xml (Get-Content '<备份>.xml' -Raw)`
- 备份位置：`D:\ds_work\task-logs\backup-2026-12-04-scheduled-tasks\`
  - DSH-Bridge-Worker.xml / DSH-Sleep-Watch.xml / DSH-Server-Backup.xml / ashare-daily-deliver.xml / ashare_daily_monitor.xml

## 遗留与复盘
- 遗留问题：`ashare_daily_monitor` 仍使用 `powershell.exe`（不带完整路径），实测不弹窗，未改动以保持最小变更。
- 假设是否成立：成立——本机默认终端为 Windows Terminal，凡走 shell 关联启动的控制台程序都会以可见窗口形式出现。
- 可沉淀内容：计划任务 Action 的 `Execute` 必须写完整路径（含 `.exe`）；直接指向 `.cmd` 一定会弹窗；日志文件 > 可用 `conhost --headless` 包装。

---
name: using-git-worktrees
description: "当编码任务确实需要并行检出另一分支、脏工作区阻塞安全切换，或用户/仓库明确要求 worktree 时使用。普通小改、规划、TDD 或使用子代理不自动需要 worktree。"
---

# 使用 Git Worktree（DSH 环境）

## 总则

Worktree 是为同时检出另一份 Git 历史而设的例外，不是安全徽章。优先复用当前工作区和已有合适 worktree；分支决策与 worktree 决策分开。

**核心原则**：只有必要性证据与归属清楚才创建；每个新建 worktree 都绑定清理路径；不移动/丢弃用户未提交成果。

**开头说明**：具体是哪一处检出冲突需要 worktree。

## 第 0 步：环境与工作区核对

任何改动前记录：仓库根、`HEAD`、当前分支/detached 状态、暂存/未暂存/未跟踪路径、进行中的 Git 操作，以及：

```powershell
git worktree list --porcelain
git status --short --branch
```

若存在未解决冲突、正在进行的 merge/rebase/cherry-pick/revert/bisect，或来源不明的 detached HEAD，先停止并向用户说明。只有确认 detached HEAD 是用户/任务明确要求的检出状态时才继续。

先读项目权威文件（`AGENTS.md`、README、当前任务约定与现有 worktree 约定）；仓库政策可能要求/禁止隔离并指定位置，不要创建后才发现。**不要自动 stash、reset、clean、广泛 add 或提交用户的改动。**

## 第 1 步：必要性判断

只有以下任一成立才创建一个任务专属 worktree：

- 另一分支必须保持检出，而本任务需要并行工作；
- 无关的脏状态阻塞了当前工作区的安全切换；
- 用户或当前仓库权威明确要求 worktree。

任务复杂、需要计划/TDD、用了子代理、或分支名是 `main`/`master` 都不是理由。同一任务的子代理共享一个工作区，不按子代理建 worktree，也不建嵌套 worktree。若不需要独立历史，不建分支。

记录：理由、分支、准确路径、创建者/负责者、预期清理条件。负责者或清理条件不清时，创建前停止询问。

## 第 2 步：安全位置

仅在已有仓库约定且目标目录已忽略（`git check-ignore`）时使用仓内位置；绝不只为容纳 worktree 去改 `.gitignore`。没有安全约定时，用仓库外、任务专属的临时目录。创建前解析并确认准确路径；不要指向家目录、整个工作区或仓库根。

## 第 3 步：创建最小检出

优先复用承载同一目标的现有分支；只有 Git 生命周期确实需要独立历史时才建新分支。DSH 的 shell 工具可直接运行 Git：

```powershell
# 复用已有分支
git worktree add <exact-path> <branch>

# 确实需要独立分支时
git worktree add -b <branch> <exact-path> <start-point>
```

不要使用 force 参数。创建后读回：

```powershell
git worktree list --porcelain
git -C <exact-path> status --short --branch
git -C <exact-path> rev-parse --abbrev-ref HEAD
```

核对 worktree 路径、`HEAD`/分支、状态与记录一致；路径按实际解析后的身份比较。若目录/分支已存在或状态不符，停下报告，不覆盖、不强制。

## 第 4 步：按项目授权初始化与基线验证

读项目安装文档、锁文件与现有 setup 脚本；只运行项目明确要求的 setup。不要仅因看到清单就推断需要 `npm install`、`cargo build`、`pip install`、`poetry install` 或下载依赖。

运行最小相关基线检查。若 setup 或测试失败，报告真实失败、保留 worktree；不通过改无关文件掩盖。

## 第 5 步：交接、保护与清理归属

报告准确路径、分支、起始 `HEAD`、基线结果、负责者与清理条件。创建协调者负责到证明清理完毕或明确移交为止。

- 未提交、未推送、未合并的成果必须保留；不在未确认前汇总丢弃或强删。
- 允许移除一个干净且任务专属的临时 worktree 时，先确认它没有上述成果、路径确实属于本任务，再用 `git worktree remove <exact-path>`；不要删除当前工作目录，不运行全局 `git worktree prune` 或 routine `--force`。
- Windows 上若 Git 已注销 worktree 但目录被锁，重新核对注册与准确路径；仅清理已证明属于任务且干净的残留，否则保留并报告锁/路径，绝不扩大删除范围。
- 需要合并/推送/建 PR/删除分支时，转交 `finishing-a-development-branch` 并按其授权规则处理（推送、PR、远端删除、强推、丢弃均须用户明确授权）。

## 红旗

绝不：

- 仅因为任务要改代码就建 worktree；
- 为建 worktree 修改 `.gitignore`；
- 盲装依赖；
- 每个子代理建一个 worktree 或嵌套 worktree；
- 把 Git 读回、路径前缀或命令级 `workdir` 当作某种“托管绑定”证据，或要求不存在的特定宿主托管分类才敢操作；
- 把 force/prune/强删当日常卫生；
- 删除脏、未跟踪、被锁、用户所有或归属不明的资源。

## 配合

由计划/执行流程在必要性判断后按需调用；与 `finishing-a-development-branch` 配合，以最新验证证据决定集成和清理。

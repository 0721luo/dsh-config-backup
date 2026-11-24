# 首次上传到 GitHub（本机没有 gh CLI 的情况）

> 本机已确认：`git` 可用、可访问 `github.com`（HTTPS）、没有 GitHub 账号凭据、没有 `gh` CLI。
> 下面两种方式二选一，**推荐方式 A**。

## 方式 A+：一键脚本（推荐，省去手敲命令）

先按上面第 1、2 步建好私有仓库并生成 PAT，然后运行：

```powershell
powershell -ExecutionPolicy Bypass -File D:\ds_work\dsh-config-kit\publish.ps1
```

脚本会交互式询问：GitHub 用户名 → 仓库（`owner/repo`）→ PAT（输入不回显）。它只用临时 `GIT_ASKPASS` 把 PAT 传给 git，推送后立即删除；remote URL 只保存用户名，不保存 token。

## 方式 A：网页建仓库 + PAT（手动命令）

### 1. 建一个私有仓库

1. 浏览器打开 <https://github.com/new>，登录你的账号。
2. Repository name 填 `dsh-config-backup`。
3. 选择 **Private**（私有）。
4. **不要**勾选 “Add a README file”“Add .gitignore”“Choose a license”——本地已经有内容。
5. 点 **Create repository**，记下页面上的仓库地址，例如：
   `https://github.com/<你的用户名>/dsh-config-backup.git`

### 2. 生成一个有推送权限的 PAT

1. 打开 <https://github.com/settings/tokens>。
2. 选 **Fine-grained tokens** → **Generate new token**：
   - Token name：`dsh-backup`
   - Expiration：90 天（到期再换）
   - Repository access：**Only select repositories** → 选刚建的 `dsh-config-backup`
   - Permissions → Repository permissions → **Contents: Read and write**
3. 生成后**立刻复制** `github_pat_...`，关掉页面就看不到了。不要发到聊天里、不要写进文件。

### 3. 在本机推送

打开 PowerShell，执行（把两个占位符换成你的）：

```powershell
cd D:\ds_work\dsh-config-backup\repo
git remote remove origin 2>$null
git remote add origin https://github.com/<你的用户名>/dsh-config-backup.git
git push -u origin main
```

推送时：
- Username：你的 GitHub 用户名
- Password：**粘贴 PAT**（不是账号密码）

看到 `branch 'main' set up to track 'origin/main'` 即成功。刷新仓库网页应能看到文件。

### 4. 之后每次更新

```powershell
node D:\ds_work\dsh-config-kit\build-repo.mjs
cd D:\ds_work\dsh-config-backup\repo
git push
```

Windows 会记住这次凭据；如果失效，用 `git credential-manager` 清理后重新输入，或重复第 2 步换新 PAT。

## 方式 B：SSH（已有 GitHub SSH key 时）

1. 生成并添加公钥：
   ```powershell
   ssh-keygen -t ed25519 -C "dsh-backup" -f $HOME\.ssh\github_dsh
   Get-Content $HOME\.ssh\github_dsh.pub
   ```
   把公钥内容粘贴到 <https://github.com/settings/keys> → New SSH key。
2. 在 `~/.ssh/config` 增加：
   ```
   Host github.com
     HostName github.com
     User git
     IdentityFile C:/Users/<你>/.ssh/github_dsh
     IdentitiesOnly yes
   ```
3. 推送：
   ```powershell
   cd D:\ds_work\dsh-config-backup\repo
   git remote add origin git@github.com:<你的用户名>/dsh-config-backup.git
   git push -u origin main
   ```

## 安全提醒

- 只推**私有**仓库；本仓库已脱敏，但仍包含你的本机路径、插件清单与技能内容。
- PAT 只给 `Contents: Read and write`，不要给 `repo` 全权限之外的任何 scope；不要提交到仓库里。
- 如果 PAT 泄露：立即到 <https://github.com/settings/tokens> 删除该 token，重新生成。

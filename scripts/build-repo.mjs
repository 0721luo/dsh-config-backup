#!/usr/bin/env node
/**
 * build-repo.mjs — 把本机 DSH 配置整理成一个可上传 GitHub 的本地仓库。
 *
 * 目标目录：D:\ds_work\dsh-config-backup\repo（默认）
 *   README.md / RESTORE.md / PUBLISH.md   使用与恢复说明（来自 dsh-config-kit\docs）
 *   config/                                 profile 配置（凭据已脱敏）
 *   skills/                                 用户技能
 *   plugins/                                自建插件源码（含本次新增三件）
 *   prompts/                               提示词增强与贴士内容
 *   docs/                                  审查报告与交付说明
 *   scripts/                               backup.mjs / build-repo.mjs
 *   VERSION.json                           版本与环境快照
 *
 * 默认会 git init + add + commit（不 push）。加 --no-git 只生成文件。
 */
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const HOME = os.homedir()
const DSH_HOME = path.join(HOME, '.dsh')
const PROFILE = path.join(DSH_HOME, 'profiles', 'web')
const KIT = path.join('D:', 'ds_work', 'dsh-config-kit')
const DSH_PKG = path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'package.json')

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf('--' + name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}
const REPO = arg('repo', path.join('D:', 'ds_work', 'dsh-config-backup', 'repo'))
const withGit = !args.includes('--no-git')

/** 脱敏：OneBot token 与常见密钥字段（只处理明显的长值）。 */
function redact(text) {
  return String(text)
    .replace(/(\btoken:\s*')([^']{8,})(')/g, '$1<请在此填写你的 OneBot token>$3')
    .replace(/(\btoken:\s*")([^"]{8,})(")/g, '$1<请在此填写你的 OneBot token>$3')
    .replace(/(\b(?:apiKey|api_key|password|secret)\s*:\s*')([^']{8,})(')/g, '$1<已脱敏>$3')
}

/** 对已复制的文本文件做一次脱敏（插件源码里可能有测试用硬编码）。 */
async function sanitizeTree(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) { await sanitizeTree(p); continue }
    if (!/\.(mjs|js|json|md|ps1|py|yml|yaml|txt)$/i.test(entry.name)) continue
    if ((await stat(p)).size > 2 * 1024 * 1024) continue
    const text = await readFile(p, 'utf8')
    const clean = redact(text)
    if (clean !== text) await writeFile(p, clean, 'utf8')
  }
}

async function copyRedacted(src, dst) {
  const text = redact(await readFile(src, 'utf8'))
  await mkdir(path.dirname(dst), { recursive: true })
  await writeFile(dst, text, 'utf8')
}

/** Files that must never enter the backup: credentials, tokens, env files, caches. */
function isSensitive(name) {
  const lower = name.toLowerCase()
  return lower === 'token.txt'
    || lower === '.bootstrap-state.json'
    || lower === '.credentials.yaml'
    || lower.startsWith('.credentials.yaml.')
    || lower.startsWith('.env')
    || /\.(key|pem|pfx|p12)$/.test(lower)
    || /(^|[._-])(secret|credential|password)([._-]|$)/.test(lower)
}

async function copyTree(src, dst, skip = new Set(['node_modules', '.git', '__pycache__', '.pytest_cache'])) {
  if (!existsSync(src)) return 0
  let count = 0
  await mkdir(dst, { recursive: true })
  for (const entry of await readdir(src, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    if (isSensitive(entry.name)) continue
    const from = path.join(src, entry.name)
    const to = path.join(dst, entry.name)
    if (entry.isDirectory()) count += await copyTree(from, to, skip)
    else if (entry.isFile()) {
      if ((await stat(from)).size > 4 * 1024 * 1024) continue
      await cp(from, to, { force: true })
      count += 1
    }
  }
  return count
}

async function main() {
  // 重建仓库内容，保留 .git
  if (existsSync(path.join(REPO, '.git'))) {
    for (const entry of await readdir(REPO, { withFileTypes: true })) {
      if (entry.name === '.git') continue
      await rm(path.join(REPO, entry.name), { recursive: true, force: true })
    }
  } else {
    await mkdir(REPO, { recursive: true })
  }

  // 说明文档
  for (const name of ['README.md', 'RESTORE.md', 'PUBLISH.md']) {
    const src = path.join(KIT, 'docs', name)
    if (existsSync(src)) await cp(src, path.join(REPO, name), { force: true })
  }

  // 配置（脱敏）
  const configDir = path.join(REPO, 'config')
  await mkdir(configDir, { recursive: true })
  for (const [name, src] of [
    ['profile-package.json', path.join(PROFILE, 'package.json')],
    ['profile-cordis.patch.yml', path.join(PROFILE, 'cordis.patch.yml')],
    ['profile-compatibility.json', path.join(PROFILE, 'compatibility.json')],
    ['profile-cordis.yml', path.join(PROFILE, 'cordis.yml')],
    ['profile-pnpm-lock.yaml', path.join(PROFILE, 'pnpm-lock.yaml')],
    ['profile-pnpm-workspace.yaml', path.join(PROFILE, 'pnpm-workspace.yaml')],
    ['home-cordis.patch.yml', path.join(DSH_HOME, 'cordis.patch.yml')],
  ]) {
    if (existsSync(src)) await copyRedacted(src, path.join(configDir, name))
  }

  await copyTree(path.join(DSH_HOME, 'skills'), path.join(REPO, 'skills'))

  const plugins = [
    ['dsh-ai-tips', path.join('D:', 'ds_work', 'dsh-ai-tips')],
    ['dsh-quality-bar', path.join('D:', 'ds_work', 'dsh-quality-bar')],
    ['dsh-config-autobackup', path.join('D:', 'ds_work', 'dsh-config-autobackup')],
    ['dsh-memory', path.join('D:', 'ds_work', 'dsh-memory')],
    ['dsh-post-task-tests', path.join('D:', 'ds_work', 'dsh-post-task-tests')],
    ['dsh-model-sidebar', path.join('D:', 'ds_work', 'dsh-model-sidebar')],
    ['dsh-archive-toggle', path.join('D:', 'ds_work', 'dsh-archive-toggle')],
    ['ashare-mode', path.join('D:', 'ds_work', 'ashare-mode')],
    ['mcu-mode', path.join('D:', 'ds_byside', 'mcu-mode')],
    ['qq-plugin-message', path.join('D:', 'ds_work', 'dsh-qq', 'plugin-message')],
    ['qq-plugin-files', path.join('D:', 'ds_work', 'dsh-qq', 'plugin-files')],
    // 2026-11-29 补：profile 启用了但原清单漏掉的本地插件
    ['dsh-quota-sidebar', path.join('D:', 'ds_work', 'dsh-quota-sidebar')],
    ['dsh-gpt-review', path.join('D:', 'ds_work', 'dsh-gpt-review')],
  ]
  for (const [name, src] of plugins) {
    const copied = await copyTree(src, path.join(REPO, 'plugins', name))
    if (copied === 0) throw new Error('插件源缺失或为空：' + src)
  }
  // Test helpers may carry a hard-coded token; redact every copied text file.
  await sanitizeTree(path.join(REPO, 'plugins'))

  // 提示词与贴士
  const promptsDir = path.join(REPO, 'prompts')
  await mkdir(promptsDir, { recursive: true })
  for (const name of ['PROMPTS.md', 'TIPS.md', 'SOP.md', 'DSH-DEFAULT-SYSTEM-PROMPT.md']) {
    const src = path.join(KIT, 'docs', name)
    if (existsSync(src)) await cp(src, path.join(promptsDir, name), { force: true })
  }
  // 跨会话长期记忆文件（无凭据，含环境与待办）
  const memorySrc = path.join(DSH_HOME, 'memory', 'long-term.md')
  if (existsSync(memorySrc)) await cp(memorySrc, path.join(promptsDir, 'MEMORY.md'), { force: true })
  // 任务日志模板与历史（可溯源；日志不含凭据）
  const taskLogsDir = path.join('D:', 'ds_work', 'task-logs')
  const taskTemplate = path.join(taskLogsDir, 'template.md')
  if (existsSync(taskTemplate)) await cp(taskTemplate, path.join(REPO, 'docs', 'TASK-LOG-TEMPLATE.md'), { force: true })
  if (existsSync(taskLogsDir)) await copyTree(taskLogsDir, path.join(REPO, 'task-logs'))
  // 项目内任务日志（按项目归位）
  const kitTaskLogs = path.join(KIT, 'task-logs')
  if (existsSync(kitTaskLogs)) await copyTree(kitTaskLogs, path.join(REPO, 'task-logs', 'dsh-config-kit'))


  // 审查报告
  const docsDir = path.join(REPO, 'docs')
  await mkdir(docsDir, { recursive: true })
  for (const name of ['01-DSH默认提示词-插件-Skill审查报告.md', '02-ComputerUse-全流程与Token优化方案.md', 'FINAL-REPORT.md', 'UPGRADE-PREFLIGHT.md', 'POST-TASK-TESTS.md']) {
    const src = name === 'FINAL-REPORT.md' || name === 'UPGRADE-PREFLIGHT.md' || name === 'POST-TASK-TESTS.md' ? path.join(KIT, 'docs', name) : path.join('D:', 'ds_work', 'dsh-audit-2026-11-25', name)
    if (existsSync(src)) await cp(src, path.join(docsDir, name), { force: true })
  }

  // 升级适配清单（随仓库发布）
  const upgradeChecklist = path.join(KIT, 'docs', 'UPGRADE-CHECKLIST-0.2.3.md')
  if (existsSync(upgradeChecklist)) await cp(upgradeChecklist, path.join(docsDir, 'UPGRADE-CHECKLIST-0.2.3.md'), { force: true })

  // 脚本
  const scriptsDir = path.join(REPO, 'scripts')
  await mkdir(scriptsDir, { recursive: true })
  for (const name of ['backup.mjs', 'build-repo.mjs', 'export-prompt.mjs', 'publish.ps1', 'verify-backup.mjs', 'post-upgrade-check.mjs', 'make-patches.mjs', 'apply-cu-patch.ps1']) {
    const src = path.join(KIT, name)
    if (existsSync(src)) await cp(src, path.join(scriptsDir, name), { force: true })
  }

  // 第三方插件的本地补丁（Computer Use token 优化）
  const patchesDir = path.join(REPO, 'patches')
  await mkdir(patchesDir, { recursive: true })
  for (const name of ['cu-token-20261125.patch', 'profile-cu-token-20261125.patch', 'cu-tree-ocr-20261125.patch', 'CU-OPTIMIZATION.md']) {
    const src = path.join(KIT, 'patches', name)
    if (existsSync(src)) await cp(src, path.join(patchesDir, name), { force: true })
  }

  // 版本信息
  let dshVersion = 'unknown'
  try { dshVersion = JSON.parse(await readFile(DSH_PKG, 'utf8')).version } catch { /* unknown */ }
  const version = {
    exportedAt: new Date().toISOString(),
    dshVersion,
    node: process.version,
    platform: process.platform,
    repo: 'local export, not pushed',
    note: '凭据已脱敏；sessions/logs/storages 不在备份内。',
  }
  await writeFile(path.join(REPO, 'VERSION.json'), JSON.stringify(version, null, 2), 'utf8')

  await writeFile(path.join(REPO, '.gitignore'), [
    'node_modules/',
    '*.log',
    '.DS_Store',
    'Thumbs.db',
  ].join('\n') + '\n', 'utf8')

  // 完整性断言：重建后必须存在的关键产物
  for (const required of ['VERSION.json', 'config/profile-cordis.patch.yml', 'config/profile-package.json', '.gitignore']) {
    if (!existsSync(path.join(REPO, required))) throw new Error('重建后缺少必要文件：' + required)
  }

  // git 提交
  if (withGit) {
    const run = (cmdArgs) => execFileSync('git', cmdArgs, { cwd: REPO, stdio: 'pipe' }).toString().trim()
    try {
      if (!existsSync(path.join(REPO, '.git'))) {
        run(['init', '-b', 'main'])
        run(['config', 'user.name', 'dsh-config-backup'])
        run(['config', 'user.email', 'dsh-config-backup@localhost'])
      }
      run(['add', '-A'])
      const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19)
      run(['commit', '-m', 'chore: DSH 配置快照 ' + stamp, '--allow-empty'])
      process.stdout.write(JSON.stringify({ ok: true, repo: REPO, committed: true }) + '\n')
      return
    } catch (error) {
      process.stderr.write('git commit failed: ' + (error && error.message ? error.message : String(error)) + '\n')
      process.exitCode = 1
      return
    }
  }
  process.stdout.write(JSON.stringify({ ok: true, repo: REPO, committed: false }) + '\n')
}

main().catch(error => {
  process.stderr.write('build-repo failed: ' + (error && error.stack ? error.stack : String(error)) + '\n')
  process.exitCode = 1
})

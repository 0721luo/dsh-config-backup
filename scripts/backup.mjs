#!/usr/bin/env node
/**
 * backup.mjs — 生成一份本机 DSH 配置快照（不含任何凭据/会话/日志）。
 *
 * 用法：
 *   node backup.mjs [--reason creator-preset:cordis] [--session <id>] [--dest <dir>] [--keep 10]
 *
 * 默认目标：D:\ds_work\dsh-config-backup\snapshots
 * 快照内容（白名单）：
 *   - profile 配置：package.json / cordis.patch.yml / compatibility.json / cordis.yml / pnpm-lock.yaml / pnpm-workspace.yaml
 *   - DSH_HOME 级补丁：cordis.patch.yml
 *   - 用户技能目录（.dsh/skills，排除 node_modules）
 *   - 自建插件源码（D:\ds_work 下 与 preset 工程，排除 node_modules/.git）
 *   - meta.json：时间、DSH 版本、Node 版本、触发原因、文件数、体积
 *
 * 明文凭据只做“脱敏副本”：cordis.patch.yml 中的 OneBot/NapCat token 会被替换为占位符。
 */
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const HOME = os.homedir()
const DSH_HOME = path.join(HOME, '.dsh')
const PROFILE = path.join(DSH_HOME, 'profiles', 'web')
const DSH_PKG = path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'package.json')

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf('--' + name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}

const reason = arg('reason', 'manual')
const session = arg('session', '')
const keep = Number(arg('keep', '10'))
const destRoot = arg('dest', path.join('D:', 'ds_work', 'dsh-config-backup', 'snapshots'))

/** 明文凭据脱敏：只处理明显的长值，未匹配到原样保留。 */
function redact(text) {
  return String(text)
    .replace(/(\btoken:\s*')([^']{8,})(')/g, '$1<请在此填写你的 OneBot token>$3')
    .replace(/(\btoken:\s*")([^"]{8,})(")/g, '$1<请在此填写你的 OneBot token>$3')
    .replace(/(\b(?:apiKey|api_key|password|secret)\s*:\s*')([^']{8,})(')/g, '$1<已脱敏>$3')
}

/** 对已复制的文本文件做一次脱敏。 */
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

/** 读取小文本文件并脱敏；不存在返回 null。 */
async function readRedacted(file) {
  try {
    return redact(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

/** Files that must never enter a snapshot: credentials, tokens, env files, caches. */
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

/** 递归复制并跳过 node_modules / .git / 凭据类文件。 */
async function copyTree(src, dst, filter = () => true) {
  if (!existsSync(src)) return 0
  let count = 0
  await mkdir(dst, { recursive: true })
  const entries = await readdir(src, { withFileTypes: true })
  for (const entry of entries) {
    const from = path.join(src, entry.name)
    const to = path.join(dst, entry.name)
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '__pycache__' || entry.name === '.pytest_cache') continue
    if (isSensitive(entry.name)) continue
    if (!filter(from, entry)) continue
    if (entry.isDirectory()) {
      count += await copyTree(from, to, filter)
    } else if (entry.isFile()) {
      await cp(from, to, { force: true })
      count += 1
    }
  }
  return count
}

/** 复制一组单文件，返回是否成功。 */
async function copyFiles(files, dstDir) {
  await mkdir(dstDir, { recursive: true })
  let count = 0
  for (const [name, src] of files) {
    if (!existsSync(src)) continue
    const text = await readRedacted(src)
    if (text === null) continue
    await writeFile(path.join(dstDir, name), text, 'utf8')
    count += 1
  }
  return count
}

async function du(dir) {
  let total = 0
  const walk = async d => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name)
      if (entry.isDirectory()) await walk(p)
      else total += (await stat(p)).size
    }
  }
  await walk(dir)
  return total
}

/** 主流程。 */
async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const safeReason = String(reason).replace(/[^0-9A-Za-z_-]+/g, '-').slice(0, 40)
  const snapDir = path.join(destRoot, `${stamp}-${safeReason}`)
  await mkdir(snapDir, { recursive: true })

  let files = 0
  files += await copyFiles([
    ['profile-package.json', path.join(PROFILE, 'package.json')],
    ['profile-cordis.patch.yml', path.join(PROFILE, 'cordis.patch.yml')],
    ['profile-compatibility.json', path.join(PROFILE, 'compatibility.json')],
    ['profile-cordis.yml', path.join(PROFILE, 'cordis.yml')],
    ['profile-pnpm-lock.yaml', path.join(PROFILE, 'pnpm-lock.yaml')],
    ['profile-pnpm-workspace.yaml', path.join(PROFILE, 'pnpm-workspace.yaml')],
    ['home-cordis.patch.yml', path.join(DSH_HOME, 'cordis.patch.yml')],
  ], snapDir)

  files += await copyTree(path.join(DSH_HOME, 'skills'), path.join(snapDir, 'skills'))

  // 自建插件源码：显式白名单，避免把下载文件或大目录带进快照。
  const pluginSrcs = [
    ['dsh-ai-tips', path.join('D:', 'ds_work', 'dsh-ai-tips')],
    ['dsh-quality-bar', path.join('D:', 'ds_work', 'dsh-quality-bar')],
    ['dsh-config-autobackup', path.join('D:', 'ds_work', 'dsh-config-autobackup')],
    ['dsh-model-sidebar', path.join('D:', 'ds_work', 'dsh-model-sidebar')],
    ['dsh-archive-toggle', path.join('D:', 'ds_work', 'dsh-archive-toggle')],
    ['ashare-mode', path.join('D:', 'ds_work', 'ashare-mode')],
    ['mcu-mode', path.join('D:', 'ds_byside', 'mcu-mode')],
    ['qq-plugin-message', path.join('D:', 'ds_work', 'dsh-qq', 'plugin-message')],
    ['qq-plugin-files', path.join('D:', 'ds_work', 'dsh-qq', 'plugin-files')],
    ['dsh-memory', path.join('D:', 'ds_work', 'dsh-memory')],
    ['dsh-post-task-tests', path.join('D:', 'ds_work', 'dsh-post-task-tests')],
  ]
  await mkdir(path.join(snapDir, 'plugin-src'), { recursive: true })
  for (const [name, src] of pluginSrcs) {
    files += await copyTree(src, path.join(snapDir, 'plugin-src', name))
  }
  await sanitizeTree(path.join(snapDir, 'plugin-src'))

  let dshVersion = 'unknown'
  try {
    dshVersion = JSON.parse(await readFile(DSH_PKG, 'utf8')).version
  } catch { /* keep unknown */ }

  const meta = {
    createdAt: new Date().toISOString(),
    reason,
    session: session || null,
    dshVersion,
    node: process.version,
    platform: process.platform,
    files,
    bytes: await du(snapDir),
    note: '凭据已脱敏；sessions/logs/storages 不在快照内。',
  }
  await writeFile(path.join(snapDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
  await writeFile(path.join(destRoot, 'latest.txt'), snapDir + '\n', 'utf8')

  // 只保留最近 keep 份
  const dirs = (await readdir(destRoot, { withFileTypes: true }))
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(destRoot, entry.name))
    .sort()
  while (dirs.length > keep) {
    await rm(dirs.shift(), { recursive: true, force: true })
  }

  process.stdout.write(JSON.stringify({ ok: true, snapshot: snapDir, files, bytes: meta.bytes }) + '\n')
}

main().catch(error => {
  process.stderr.write('backup failed: ' + (error && error.stack ? error.stack : String(error)) + '\n')
  process.exitCode = 1
})

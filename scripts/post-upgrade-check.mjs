#!/usr/bin/env node
/**
 * post-upgrade-check.mjs — DSH 升级后的本机自检。
 *
 * 检查：版本、profile 插件、CU 补丁是否仍应用、长期记忆、自动备份、配置可解析。
 * 用法：node post-upgrade-check.mjs [--expect 0.2.2-rc.5]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const HOME = os.homedir()
const PROFILE = path.join(HOME, '.dsh', 'profiles', 'web')
const DSH_PKG = path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
const PKG_DIR = path.join(PROFILE, 'node_modules', 'dsh-computer-use-win')
const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}
const expect = arg('--expect', '0.2.2-rc.5')

const problems = []
const info = {}

try {
  info.version = JSON.parse(readFileSync(DSH_PKG, 'utf8')).version
} catch {
  info.version = 'unknown'
  problems.push('无法读取 DSH 版本')
}
if (info.version !== expect) problems.push(`版本 ${info.version} != 期望 ${expect}`)

// profile 插件清单
try {
  const profile = JSON.parse(readFileSync(path.join(PROFILE, 'package.json'), 'utf8'))
  info.bundles = profile.dsh?.profile?.bundles?.length ?? 0
  info.localPlugins = Object.keys(profile.dependencies ?? {}).filter(name => name.startsWith('@local/'))
  for (const name of ['@local/dsh-quality-bar', '@local/dsh-ai-tips', '@local/dsh-config-autobackup', '@local/dsh-memory', 'dsh-computer-use-win']) {
    if (!info.localPlugins.includes(name) && !Object.hasOwn(profile.dependencies ?? {}, name)) problems.push('缺少依赖：' + name)
    if (!existsSync(path.join(PROFILE, 'node_modules', name))) problems.push('缺少链接：' + name)
  }
} catch (error) {
  problems.push('profile package.json 读取失败：' + error.message)
}

// CU 补丁标志
const serverFile = path.join(PKG_DIR, 'mcp', 'server.mjs')
const uiaFile = path.join(PKG_DIR, 'scripts', 'windows-uia.ps1')
info.cuPatch = { server: false, uia: false }
if (existsSync(serverFile) && readFileSync(serverFile, 'utf8').includes('observePopups')) info.cuPatch.server = true
else problems.push('CU server.mjs 未包含右键菜单优化')
if (existsSync(uiaFile) && readFileSync(uiaFile, 'utf8').includes('ownerMatches')) info.cuPatch.uia = true
else problems.push('CU windows-uia.ps1 未包含 OCR 升格优化')

// 长期记忆
info.memory = existsSync(path.join(HOME, '.dsh', 'memory', 'long-term.md'))

// 自动备份快照
const snapshots = path.join('D:', 'ds_work', 'dsh-config-backup', 'snapshots')
try {
  info.snapshots = readdirSync(snapshots, { withFileTypes: true }).filter(entry => entry.isDirectory()).length
} catch {
  info.snapshots = 0
  problems.push('快照目录不可读')
}

// 配置可解析（dsh --dump-config）
try {
  // Windows 上 dsh 是 .cmd，execFile 不会自动解析，需要经过 cmd.exe。
  if (process.platform === 'win32') {
    execFileSync(process.env.ComSpec ?? 'cmd.exe', ['/c', 'dsh', '--profile', 'web', '--dump-config'], { stdio: 'pipe', timeout: 120000 })
  } else {
    execFileSync('dsh', ['--profile', 'web', '--dump-config'], { stdio: 'pipe', timeout: 120000 })
  }
  info.dumpConfig = true
} catch (error) {
  info.dumpConfig = false
  const text = String(error.stderr ?? error.message ?? '')
  problems.push('dsh --dump-config 失败：' + text.split('\n')[0].slice(0, 160))
}

console.log(JSON.stringify({ ok: problems.length === 0, expect, info, problems }, null, 2))
if (problems.length) process.exitCode = 1

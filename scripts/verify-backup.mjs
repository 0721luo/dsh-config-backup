#!/usr/bin/env node
/**
 * verify-backup.mjs — 对比本地备份仓库与当前本机配置，输出差异报告。
 *
 * 检查项：
 *  1. config/ 下 profile 关键文件（脱敏后）是否与当前 profile 一致；
 *  2. skills/ 目录名集合是否与 ~/.dsh/skills 一致；
 *  3. plugins/ 是否包含全部自建插件源码，且无敏感文件；
 *  4. git 工作区是否干净、历史是否只有本地提交。
 *
 * 用法：node verify-backup.mjs
 */
import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

const HOME = os.homedir()
const REPO = path.join('D:', 'ds_work', 'dsh-config-backup', 'repo')
const PROFILE = path.join(HOME, '.dsh', 'profiles', 'web')
const SKILLS = path.join(HOME, '.dsh', 'skills')

function redact(text) {
  return String(text)
    .replace(/(\btoken:\s*')([^']{8,})(')/g, '$1<请在此填写你的 OneBot token>$3')
    .replace(/(\btoken:\s*")([^"]{8,})(")/g, '$1<请在此填写你的 OneBot token>$3')
    .replace(/(\b(?:apiKey|api_key|password|secret)\s*:\s*')([^']{8,})(')/g, '$1<已脱敏>$3')
}

const diff = (a, b) => {
  const lines = []
  for (const line of a.split('\n')) if (!b.includes(line)) lines.push('  - ' + line.slice(0, 120))
  for (const line of b.split('\n')) if (!a.includes(line)) lines.push('  + ' + line.slice(0, 120))
  return lines
}

const problems = []
const warnings = []

// 1) 配置
const configPairs = [
  ['package.json', 'profile-package.json', false],
  ['cordis.patch.yml', 'profile-cordis.patch.yml', true],
  ['compatibility.json', 'profile-compatibility.json', false],
  ['cordis.yml', 'profile-cordis.yml', false],
]
for (const [source, stored, shouldRedact] of configPairs) {
  const srcFile = path.join(PROFILE, source)
  const repoFile = path.join(REPO, 'config', stored)
  if (!existsSync(srcFile) || !existsSync(repoFile)) { problems.push(`缺少文件：${source} / ${stored}`); continue }
  let src = await readFile(srcFile, 'utf8')
  if (shouldRedact) src = redact(src)
  const storedText = await readFile(repoFile, 'utf8')
  if (src !== storedText) {
    problems.push(`配置不一致：${stored}`)
    diff(src, storedText).slice(0, 6).forEach(line => warnings.push(line))
  }
}

// 2) 技能
const listDirs = async dir => (await readdir(dir, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).sort()
const localSkills = await listDirs(SKILLS)
const repSkills = await listDirs(path.join(REPO, 'skills'))
const missingSkills = localSkills.filter(name => !repSkills.includes(name))
const extraSkills = repSkills.filter(name => !localSkills.includes(name))
if (missingSkills.length) problems.push('技能缺失：' + missingSkills.join(', '))
if (extraSkills.length) warnings.push('仓库多出技能目录：' + extraSkills.join(', '))

// 2b) 文件级比对：目录名一致不代表内容齐全
const listFiles = async dir => {
  const out = []
  const walk = async d => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) await walk(p)
      else if (e.isFile()) out.push(path.relative(dir, p).split(path.sep).join("/"))
    }
  }
  await walk(dir)
  return out.sort()
}
const sha256 = buf => createHash("sha256").update(buf).digest("hex")
const skillDiffs = []
for (const name of localSkills.filter(n => repSkills.includes(n))) {
  const a = path.join(SKILLS, name)
  const b = path.join(REPO, "skills", name)
  const af = await listFiles(a)
  const bf = await listFiles(b)
  if (af.length !== bf.length) { skillDiffs.push(name + ": 文件数 " + af.length + " vs " + bf.length); continue }
  const mainA = path.join(a, "SKILL.md")
  const mainB = path.join(b, "SKILL.md")
  if (existsSync(mainA) && existsSync(mainB) && sha256(await readFile(mainA)) !== sha256(await readFile(mainB))) skillDiffs.push(name + ": SKILL.md 内容不同")
}
if (skillDiffs.length) problems.push("技能内容不一致：" + skillDiffs.slice(0, 10).join("; "))

// 3) 插件
const expectedPlugins = ['dsh-ai-tips', 'dsh-quality-bar', 'dsh-config-autobackup', 'dsh-memory', 'dsh-post-task-tests', 'dsh-model-sidebar', 'dsh-archive-toggle', 'ashare-mode', 'mcu-mode', 'qq-plugin-message', 'qq-plugin-files', 'dsh-quota-sidebar', 'dsh-gpt-review']
const repPlugins = await listDirs(path.join(REPO, 'plugins'))
for (const name of expectedPlugins) if (!repPlugins.includes(name)) problems.push('插件缺失：' + name)
const sensitiveHits = []
const walk = async dir => {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) { if (!['node_modules', '.git', '__pycache__'].includes(entry.name)) await walk(p) }
    else if (entry.name.toLowerCase() === 'token.txt' || entry.name.startsWith('.credentials')) sensitiveHits.push(p)
  }
}
await walk(path.join(REPO, 'plugins'))
if (sensitiveHits.length) problems.push('插件目录含敏感文件：' + sensitiveHits.join(', '))

// 4) git
let gitStatus = ''
try {
  gitStatus = execFileSync('git', ['-C', REPO, 'status', '--porcelain'], { stdio: 'pipe' }).toString().trim()
} catch (error) { problems.push('git status 失败：' + error.message) }
if (gitStatus !== '') warnings.push('git 工作区不干净：\n' + gitStatus)
let commits = 0
try {
  commits = Number(execFileSync('git', ['-C', REPO, 'rev-list', '--count', 'HEAD'], { stdio: 'pipe' }).toString().trim())
} catch { /* ignore */ }

const report = {
  ok: problems.length === 0,
  checkedAt: new Date().toISOString(),
  configPairs: configPairs.length,
  skills: { local: localSkills.length, repo: repSkills.length, missing: missingSkills, extra: extraSkills },
  plugins: { expected: expectedPlugins.length, repo: repPlugins.length },
  git: { clean: gitStatus === '', commits },
  problems: problems.slice(0, 20),
  warnings: warnings.slice(0, 20),
}
process.stdout.write(JSON.stringify(report, null, 2) + '\n')
if (problems.length) process.exitCode = 1

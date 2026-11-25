/**
 * Post-task tests — config loading and validation.
 *
 * Config lives OUTSIDE the workspace by default:
 *   ~/.dsh/post-task-tests/<project-hash>.json
 * so a model or a poisoned repository cannot silently weaken the checks.
 * A project-local .dsh/tests.json is accepted only as a draft and is reported
 * with its hash; a change invalidates a previously accepted baseline.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const CONFIG_DIR = join(homedir(), '.dsh', 'post-task-tests')
export const EXE_ALLOWLIST = new Set([
  'node', 'npm', 'pnpm', 'npx', 'yarn',
  'python', 'python3', 'pytest', 'py',
  'cargo', 'go', 'dotnet', 'mvn', 'gradle', 'make',
])

const FORBIDDEN_ARG = /(^|\s)(\|\||&&|;|>|>>|<|\$\(|`)/

/** Allowlist, or a project-local venv python launcher. */
function isAllowedExe(exe) {
  if (typeof exe !== 'string' || exe === '') return false
  if (EXE_ALLOWLIST.has(exe)) return true
  return /[\\/](?:\.?venv|venv)[\\/].*python(?:\.exe)?$/i.test(exe)
}

/** Stable hash for a project root (case-insensitive on Windows). */
export function projectHash(projectRoot) {
  const normalized = resolve(projectRoot).replace(/\\/g, '/').toLowerCase()
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16)
}

export function configPath(projectRoot) {
  return join(CONFIG_DIR, projectHash(projectRoot) + '.json')
}

export function readConfigFile(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** Validate a config; returns { errors, warnings }. */
export function validateConfig(config) {
  const errors = []
  const warnings = []
  if (!config || typeof config !== 'object') return { errors: ['配置不是对象'], warnings }
  if (config.version !== 2) errors.push('version 必须为 2')
  if (config.security?.allowShell !== false) errors.push('security.allowShell 必须为 false')
  if (!config.checks || typeof config.checks !== 'object') errors.push('缺少 checks')

  for (const [id, check] of Object.entries(config.checks ?? {})) {
    const where = `checks.${id}`
    if (!check || typeof check !== 'object') { errors.push(`${where} 不是对象`); continue }
    if (!['command', 'assert', 'spec'].includes(check.kind)) errors.push(`${where}.kind 非法`)
    if (check.kind === 'command') {
      if (typeof check.exe !== 'string' || !isAllowedExe(check.exe)) {
        errors.push(`${where}.exe 不在白名单：${String(check.exe)}`)
      }
      if (!Array.isArray(check.args)) errors.push(`${where}.args 必须是数组`)
      for (const arg of check.args ?? []) {
        if (typeof arg !== 'string') errors.push(`${where}.args 含非字符串`)
        else if (FORBIDDEN_ARG.test(arg)) errors.push(`${where}.args 含 shell 元字符：${arg}`)
      }
    } else {
      if (typeof check.script !== 'string' || check.script.trim() === '') {
        errors.push(`${where}.script 必须是脚本路径`)
      } else if (check.script.includes('..')) {
        errors.push(`${where}.script 不允许包含 ..`)
      }
    }
    if (typeof check.timeoutMs !== 'number' || check.timeoutMs < 1000 || check.timeoutMs > 3600000) {
      errors.push(`${where}.timeoutMs 必须在 1s–1h`)
    }
    if (check.trigger && !Array.isArray(check.trigger)) errors.push(`${where}.trigger 必须是数组`)
  }

  const loop = config.loop ?? {}
  if (loop.maxAttempts !== undefined && (loop.maxAttempts < 1 || loop.maxAttempts > 10)) {
    errors.push('loop.maxAttempts 必须在 1–10')
  }
  if (loop.maxWallClockMs !== undefined && (loop.maxWallClockMs < 10000 || loop.maxWallClockMs > 3600000)) {
    errors.push('loop.maxWallClockMs 必须在 10s–1h')
  }
  return { errors, warnings }
}

/**
 * Load the effective config:
 *   1. workspace-external file (authoritative);
 *   2. project-local draft only when the external one is missing.
 * Returns { config, path, source, hash, errors, warnings }.
 */
export function loadConfig(projectRoot) {
  const external = configPath(projectRoot)
  const local = join(projectRoot, '.dsh', 'tests.json')
  const source = existsSync(external) ? external : existsSync(local) ? local : null
  if (!source) {
    return { config: null, path: local, source: null, hash: null, errors: ['未找到测试配置，请先运行 detect'], warnings: [] }
  }
  const raw = readFileSync(source, 'utf8')
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 16)
  let config
  try {
    config = JSON.parse(raw)
  } catch (error) {
    return { config: null, path: source, source, hash, errors: ['配置 JSON 解析失败：' + error.message], warnings: [] }
  }
  const { errors, warnings } = validateConfig(config)
  if (source === local) warnings.push('使用的是项目内配置（工作区可写）；确认后建议复制到 ' + external)
  return { config, path: source, source, hash, errors, warnings }
}

/** Persist a detected config outside the workspace. */
export function saveConfig(projectRoot, config) {
  mkdirSync(CONFIG_DIR, { recursive: true })
  const file = configPath(projectRoot)
  writeFileSync(file, JSON.stringify(config, null, 2) + '\n', 'utf8')
  return file
}

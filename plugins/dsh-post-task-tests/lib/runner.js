/**
 * Safe command runner: no shell, allowlisted env, timeout with process-tree
 * kill, bounded output, redaction, and an atomic last-run record.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CONFIG_DIR, projectHash } from './config.js'

const OUTPUT_LIMIT = 200 * 1024
const envAllow = ['PATH', 'SystemRoot', 'SystemDrive', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'PATHEXT', 'COMSPEC']

function allowlistedEnv(extra = []) {
  const keys = new Set([...envAllow, ...extra])
  const env = {}
  for (const key of keys) if (process.env[key] !== undefined) env[key] = process.env[key]
  return env
}

function appendTail(current, chunk) {
  const next = current + chunk.toString('utf8')
  return next.length > OUTPUT_LIMIT ? next.slice(-OUTPUT_LIMIT) : next
}

/** Replace obvious secrets before anything is persisted or shown to a model. */
export function redact(text) {
  return String(text)
    .replace(/\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,})\b/g, '<redacted-token>')
    .replace(/(\b(?:token|password|passwd|secret|api[_-]?key)\b\s*[:=]\s*['"]?)([^\s'"]{8,})/gi, '$1<redacted>$2'.replace('$2', ''))
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '<redacted-private-key>')
}

function killTree(pid) {
  if (!pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
    return
  }
  try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ } }
}

/**
 * Run one command check.
 * @returns {Promise<{ok:boolean,exitCode:number|null,timedOut:boolean,durationMs:number,stdout:string,stderr:string,command:string}>}
 */
export function runCheck({ projectRoot, check }) {
  return new Promise((resolvePromise) => {
    const started = Date.now()
    const cwd = check.cwd ? resolve(projectRoot, check.cwd) : projectRoot
    const isScript = check.kind === 'assert' || check.kind === 'spec'
    const exe = isScript ? 'node' : check.exe
    const args = isScript ? [resolve(projectRoot, check.script)] : (check.args ?? [])
    const command = [exe, ...args].join(' ')
    let child
    try {
      child = spawn(exe, args, {
        cwd,
        env: allowlistedEnv(check.envAllowlist ?? []),
        shell: false,
        windowsHide: true,
        detached: process.platform === 'win32',
      })
    } catch (error) {
      resolvePromise({ ok: false, exitCode: null, timedOut: false, durationMs: 0, stdout: '', stderr: 'spawn 失败：' + error.message, command })
      return
    }

    let stdout = ''
    let stderr = ''
    let timedOut = false
    child.stdout.on('data', chunk => { stdout = appendTail(stdout, chunk) })
    child.stderr.on('data', chunk => { stderr = appendTail(stderr, chunk) })

    const timer = setTimeout(() => {
      timedOut = true
      killTree(child.pid)
    }, check.timeoutMs)

    child.on('error', error => {
      clearTimeout(timer)
      resolvePromise({ ok: false, exitCode: null, timedOut, durationMs: Date.now() - started, stdout: redact(stdout), stderr: redact(stderr + '\n' + error.message), command })
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolvePromise({ ok: code === 0 && !timedOut, exitCode: code, timedOut, durationMs: Date.now() - started, stdout: redact(stdout), stderr: redact(stderr), command })
    })
  })
}

/** Atomic last-run record outside the workspace. */
export function writeLastRun(projectRoot, result) {
  mkdirSync(CONFIG_DIR, { recursive: true })
  const file = resolve(CONFIG_DIR, `last-run-${projectHash(projectRoot)}.json`)
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify(result, null, 2) + '\n', 'utf8')
  renameSync(tmp, file)
  return file
}

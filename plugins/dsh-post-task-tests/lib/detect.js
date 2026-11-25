/**
 * Detect test commands for a project.
 *
 * Order: package.json scripts -> language markers -> syntax fallback.
 * Never guesses silently: every generated check records why it exists in
 * its `description`, and detection is printed for the user to confirm.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { spawnSync } from 'node:child_process'

const SCRIPT_CHECKS = [
  { id: 'unit', script: 'test', kind: 'command', timeoutMs: 300000, trigger: ['on-write:code', 'on-demand'] },
  { id: 'lint', script: 'lint', kind: 'command', timeoutMs: 120000, trigger: ['on-write:code'] },
  { id: 'typecheck', script: 'typecheck', kind: 'command', timeoutMs: 180000, trigger: ['on-write:code'] },
  { id: 'build', script: 'build', kind: 'command', timeoutMs: 300000, trigger: ['on-demand'] },
  { id: 'e2e', script: 'test:e2e', kind: 'command', timeoutMs: 600000, trigger: ['on-demand'] },
]

function readPackage(projectRoot) {
  const file = join(projectRoot, 'package.json')
  if (!existsSync(file)) return null
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

function has(projectRoot, name) {
  return existsSync(join(projectRoot, name))
}

/** First .mjs/.js file under common source dirs, for the syntax fallback. */
function firstSourceFile(projectRoot) {
  const roots = ['bin', 'scripts', 'src', 'lib', '.']
  for (const root of roots) {
    const dir = join(projectRoot, root)
    if (!existsSync(dir)) continue
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (!entry.isFile()) continue
      if (!/\.(mjs|js)$/.test(entry.name)) continue
      if (entry.name === 'package.json') continue
      return relative(projectRoot, join(dir, entry.name))
    }
  }
  return null
}

export function detect(projectRoot) {
  const checks = {}
  const notes = []
  const pkg = readPackage(projectRoot)

  if (pkg?.scripts) {
    for (const spec of SCRIPT_CHECKS) {
      if (!pkg.scripts[spec.script]) continue
      checks[spec.id] = {
        kind: 'command',
        exe: 'npm',
        args: ['run', spec.script],
        cwd: '.',
        timeoutMs: spec.timeoutMs,
        trigger: spec.trigger,
        description: `package.json scripts.${spec.script}`,
      }
    }
  }

  if (Object.keys(checks).length === 0) {
    if (has(projectRoot, 'pyproject.toml') || has(projectRoot, 'pytest.ini') || has(projectRoot, 'tests')) {
      const python = pythonExe(projectRoot)
      if (python) {
        checks.pytest = { kind: 'command', exe: python, args: ['-m', 'pytest', '-q'], cwd: '.', timeoutMs: 300000, trigger: ['on-write:code'], description: 'pytest 探测（' + python + ' -m pytest）' }
        if (!hasPytest(python)) notes.push(python + ' 存在但未安装 pytest 模块；先安装或调整配置。')
      } else {
        notes.push('未找到 python/py，无法生成 pytest 检查。')
      }
    } else if (has(projectRoot, 'Cargo.toml')) {
      checks.cargo = { kind: 'command', exe: 'cargo', args: ['test', '--quiet'], cwd: '.', timeoutMs: 600000, trigger: ['on-write:code'], description: 'Cargo.toml 探测' }
    } else if (has(projectRoot, 'go.mod')) {
      checks.go = { kind: 'command', exe: 'go', args: ['test', './...'], cwd: '.', timeoutMs: 600000, trigger: ['on-write:code'], description: 'go.mod 探测' }
    } else if (has(projectRoot, '*.sln') || readdirSafe(projectRoot).some(name => name.endsWith('.sln') || name.endsWith('.csproj'))) {
      checks.dotnet = { kind: 'command', exe: 'dotnet', args: ['test', '--nologo'], cwd: '.', timeoutMs: 600000, trigger: ['on-write:code'], description: '.NET 探测' }
    } else if (has(projectRoot, 'pom.xml') || has(projectRoot, 'build.gradle')) {
      checks.maven = { kind: 'command', exe: has(projectRoot, 'pom.xml') ? 'mvn' : 'gradle', args: has(projectRoot, 'pom.xml') ? ['test', '-q'] : ['test'], cwd: '.', timeoutMs: 600000, trigger: ['on-write:code'], description: 'Java 构建探测' }
    } else {
      const source = firstSourceFile(projectRoot)
      if (source) {
        checks.syntax = { kind: 'command', exe: 'node', args: ['--check', source], cwd: '.', timeoutMs: 30000, trigger: ['on-write:code'], description: '兜底语法检查：' + source }
        notes.push('未发现测试脚本，使用 node --check 兜底；请补充真正的测试命令。')
      } else {
        notes.push('未发现可执行的测试命令；请在配置里手工添加。')
      }
    }
  }

  if (pkg?.scripts && !pkg.scripts.test) notes.push('package.json 没有 test 脚本；仅生成存在的检查。')

  return {
    config: {
      version: 2,
      projectRoot,
      checks,
      loop: { maxAttempts: 3, maxWallClockMs: 600000 },
      security: { allowShell: false, envAllowlist: ['PATH', 'SystemRoot', 'SystemDrive', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'PATHEXT'] },
    },
    notes,
  }
}

function readdirSafe(dir) {
  try { return readdirSync(dir) } catch { return [] }
}

/** Prefer a project venv, then PATH python launchers. */
function pythonExe(projectRoot) {
  const candidates = [
    join(projectRoot, '.venv', 'Scripts', 'python.exe'),
    join(projectRoot, '.venv', 'bin', 'python'),
    join(projectRoot, 'venv', 'Scripts', 'python.exe'),
    join(projectRoot, 'venv', 'bin', 'python'),
  ]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const result = spawnSync(candidate, ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 })
    if (!result.error && result.status === 0) return candidate
  }
  for (const exe of ['python', 'py']) {
    const result = spawnSync(exe, ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 })
    if (!result.error && result.status === 0) return exe
  }
  return null
}

function hasPytest(exe) {
  const result = spawnSync(exe, ['-c', 'import pytest'], { windowsHide: true, encoding: 'utf8', timeout: 10000 })
  return !result.error && result.status === 0
}

#!/usr/bin/env node
/**
 * run.mjs — 执行一个检查并写 last-run 记录。
 *
 * 用法：
 *   node bin/run.mjs --project <目录> [--check <id>]
 */
import { resolve } from 'node:path'
import { loadConfig } from '../lib/config.js'
import { runCheck, writeLastRun } from '../lib/runner.js'

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback
}
const project = resolve(arg('--project', process.cwd()))
const requested = arg('--check', null)

const loaded = loadConfig(project)
if (loaded.errors.length > 0) {
  console.log(JSON.stringify({ ok: false, errors: loaded.errors, config: loaded.path }, null, 2))
  process.exit(1)
}

const config = loaded.config
const ids = Object.keys(config.checks ?? {})
const checkId = requested ?? ids[0]
const check = config.checks?.[checkId]
if (!check) {
  console.log(JSON.stringify({ ok: false, error: '未知检查：' + String(checkId), available: ids }, null, 2))
  process.exit(1)
}
if (check.kind !== 'command') {
  console.log(JSON.stringify({ ok: false, error: `M2 暂只执行 command 检查（${checkId} 是 ${check.kind}）` }, null, 2))
  process.exit(1)
}

const result = await runCheck({ projectRoot: project, check })
const record = {
  ts: new Date().toISOString(),
  project,
  checkId,
  configHash: loaded.hash,
  configSource: loaded.source,
  ...result,
}
const file = writeLastRun(project, record)
console.log(JSON.stringify({
  ok: result.ok,
  checkId,
  exitCode: result.exitCode,
  timedOut: result.timedOut,
  durationMs: result.durationMs,
  command: result.command,
  stdoutTail: result.stdout.slice(-1500),
  stderrTail: result.stderr.slice(-1500),
  record: file,
}, null, 2))
process.exit(result.ok ? 0 : 1)

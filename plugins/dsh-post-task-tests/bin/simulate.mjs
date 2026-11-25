#!/usr/bin/env node
/**
 * simulate.mjs — 在 CLI 里模拟一轮/多轮自动测试，验证多检查调度与 3 次 loop。
 *
 * 用法：
 *   node bin/simulate.mjs --project <目录> [--attempts 4] [--fail]
 *
 * --fail  把第一个 command 检查临时改成“指向缺失文件”（只在内存里改，不写配置）
 * --attempts N  连续调用 N 次（默认 1），用 minIntervalMs=0 跳过冷却
 */
import { resolve } from 'node:path'
import { loadConfig } from '../lib/config.js'
import { resetState, runChecks } from '../lib/scheduler.js'

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback
}
const projectRoot = resolve(arg('--project', process.cwd()))
const attempts = Math.max(1, Number(arg('--attempts', '1')))
const fail = argv.includes('--fail')

const loaded = loadConfig(projectRoot)
if (!loaded.config || loaded.errors.length > 0) {
  console.log(JSON.stringify({ ok: false, errors: loaded.errors }, null, 2))
  process.exit(1)
}

const config = structuredClone(loaded.config)
if (fail) {
  const first = Object.entries(config.checks).find(([, check]) => check.kind === 'command')
  if (first) first[1].args = ['--check', 'tmp-simulate-missing.mjs']
}

const steers = []
const fakeAgent = { steer: message => steers.push(message) }

resetState()
const rounds = []
for (let i = 0; i < attempts; i += 1) {
  const result = await runChecks({
    projectRoot,
    sessionId: 'simulate',
    agent: fakeAgent,
    config,
    configHash: loaded.hash,
    minIntervalMs: 0,
  })
  rounds.push({
    attempt: result.attempt,
    runs: result.runs.map(run => run.checkId + ':' + (run.ok ? 'PASS' : 'FAIL')),
    failures: result.failures.map(run => run.checkId),
    steered: result.steered,
    loopStopped: result.loopStopped,
  })
}

console.log(JSON.stringify({
  ok: true,
  project: projectRoot,
  failMode: fail,
  rounds,
  steerMessages: steers.map(message => String(message.content?.[0]?.text ?? '').split('\n')[0]),
}, null, 2))

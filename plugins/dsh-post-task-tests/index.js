/**
 * Post-task tests — DSH wiring (M4/M5).
 *
 * - `tools/post-execute`: remember file paths written this turn (observe only).
 * - `agent/turn-stopping`: enqueue a background multi-check run, return immediately.
 * - `session/event` turn/end: fallback trigger using the session cwd.
 * - `test_run`: explicit synchronous verification for the model.
 *
 * The scheduling/loop/steering logic lives in lib/scheduler.js so it can be
 * simulated from the CLI. Everything here is fail-open.
 */
import { loadConfig } from './lib/config.js'
import { runChecks } from './lib/scheduler.js'
import { runCheck, writeLastRun } from './lib/runner.js'

export const inject = ['tools']

/** sessionId -> Set(file paths) written this turn. */
const DIRTY = new Map()
/** sessionId -> true while a background run is active. */
const RUNNING = new Map()

function sessionIdOf(agent) {
  try { return String(agent?.id ?? '') } catch { return '' }
}

function isWriteTool(name) {
  return /write|edit|patch|apply/i.test(String(name ?? ''))
}

/** Walk up from a written file until a configured project root is found. */
function findConfiguredRoot(filePath) {
  try {
    let current = String(filePath)
    for (let depth = 0; depth < 10; depth += 1) {
      const cut = Math.max(current.lastIndexOf('\\'), current.lastIndexOf('/'))
      if (cut <= 0) break
      current = current.slice(0, cut)
      const loaded = loadConfig(current)
      if (loaded.config && loaded.errors.length === 0) return { root: current, loaded }
    }
  } catch {
    /* fail-open */
  }
  return null
}

/** Bounded debug trail for the wiring (never throws). */
function debug(line) {
  try {
    const { appendFileSync } = process.getBuiltinModule('node:fs')
    const { join } = process.getBuiltinModule('node:path')
    const { homedir } = process.getBuiltinModule('node:os')
    const file = join(homedir(), '.dsh', 'post-task-tests', 'events.log')
    appendFileSync(file, new Date().toISOString() + ' ' + line + '\n', 'utf8')
  } catch {
    /* ignore */
  }
}

function rememberWrite(agent, args) {
  const id = sessionIdOf(agent)
  if (!id) return
  const path = args?.path ?? args?.file_path ?? args?.file ?? ''
  if (!path) return
  if (!DIRTY.has(id)) DIRTY.set(id, new Set())
  DIRTY.get(id).add(String(path))
}

async function runForRoot(root, sessionId, agent) {
  try {
    const loaded = loadConfig(root)
    if (!loaded.config || loaded.errors.length > 0) { debug('no-config ' + root); return }
    const result = await runChecks({
      projectRoot: root,
      sessionId,
      agent,
      config: loaded.config,
      configHash: loaded.hash,
    })
    if (result.runs.length > 0) {
      debug('multi ' + result.runs.map(run => run.checkId + ':' + (run.ok ? 'PASS' : 'FAIL')).join(',')
        + (result.steered ? ' steered=' + result.attempt : '')
        + (result.loopStopped ? ' loop-stop' : ''))
    }
  } catch (error) {
    debug('run-error ' + (error?.message ?? String(error)))
  }
}

async function runForSession(sessionId, agent) {
  try {
    const files = [...(DIRTY.get(sessionId) ?? [])]
    if (files.length === 0) return
    const found = findConfiguredRoot(files[0])
    if (!found) { debug('no-config ' + files[0]); return }
    await runForRoot(found.root, sessionId, agent)
  } catch (error) {
    debug('run-error ' + (error?.message ?? String(error)))
  }
}

export function apply(ctx) {
  debug('apply-start pid=' + process.pid)

  ctx.on('session/event', (session, event) => {
    try {
      if (event?.type !== 'turn/end') return
      const cwd = session?.header?.cwd
      const id = String(session?.id ?? '')
      debug('turn-end ' + id + ' cwd=' + String(cwd))
      if (!cwd || !id || RUNNING.get(id)) return
      RUNNING.set(id, true)
      void runForRoot(cwd, id, undefined).finally(() => RUNNING.delete(id))
    } catch {
      /* never block */
    }
  })

  ctx.on('tools/post-execute', (exec, _result, next) => {
    try {
      if (isWriteTool(exec?.name)) {
        rememberWrite(exec?.agent, exec?.arguments)
        debug('write ' + String(exec?.name) + ' ' + String(exec?.arguments?.path ?? exec?.arguments?.file_path ?? ''))
      }
    } catch {
      /* observe only */
    }
    return next()
  })

  ctx.on('agent/turn-stopping', ({ agent }) => {
    try {
      const id = sessionIdOf(agent)
      debug('turn-stopping ' + id + ' dirty=' + (DIRTY.get(id)?.size ?? 0))
      if (!id || !DIRTY.has(id) || RUNNING.get(id)) return
      RUNNING.set(id, true)
      void runForSession(id, agent).finally(() => {
        DIRTY.delete(id)
        RUNNING.delete(id)
      })
    } catch {
      /* never block the turn */
    }
  })

  if (ctx.tools) {
    ctx.tools.register({
      name: 'test_run',
      description: 'Run configured post-task checks for a project (command/assert/spec) and return the result. Checks live in ~/.dsh/post-task-tests/<project-hash>.json.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          projectRoot: { type: 'string', description: 'Absolute project directory.' },
          check: { type: 'string', description: 'Check id; defaults to the first configured check.' },
        },
        required: ['projectRoot'],
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            checkId: { type: 'string' },
            exitCode: { type: 'number' },
            timedOut: { type: 'boolean' },
            summary: { type: 'string' },
            logPath: { type: 'string' },
          },
          required: ['ok', 'checkId', 'summary'],
        },
        render: (_args, value) => [{ type: 'text', text: String(value?.summary ?? '') }],
      },
      async execute(args) {
        const projectRoot = String(args?.projectRoot ?? '')
        const loaded = loadConfig(projectRoot)
        if (loaded.errors.length > 0 || !loaded.config) {
          return { ok: false, checkId: '', exitCode: -1, timedOut: false, summary: '配置错误：' + loaded.errors.join('; '), logPath: '' }
        }
        const ids = Object.keys(loaded.config.checks ?? {})
        const checkId = args?.check ? String(args.check) : ids[0]
        const check = loaded.config.checks?.[checkId]
        if (!check) {
          return { ok: false, checkId: String(checkId ?? ''), exitCode: -1, timedOut: false, summary: '未知检查：' + String(checkId) + '（可用：' + ids.join(', ') + '）', logPath: '' }
        }
        const result = await runCheck({ projectRoot, check })
        const logPath = writeLastRun(projectRoot, {
          ts: new Date().toISOString(),
          project: projectRoot,
          checkId,
          configHash: loaded.hash,
          ...result,
        })
        const summary = `${result.ok ? 'PASS' : 'FAIL'} ${checkId} exit=${result.exitCode} ${result.durationMs}ms${result.timedOut ? ' TIMEOUT' : ''}`
        return { ok: result.ok, checkId, exitCode: result.exitCode ?? -1, timedOut: result.timedOut, summary, logPath }
      },
    })
  }
}

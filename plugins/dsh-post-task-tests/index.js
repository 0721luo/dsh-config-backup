/**
 * Post-task tests — M3 wiring.
 *
 * - `tools/post-execute`: remember file paths written this turn (observe only,
 *   never changes the tool result).
 * - `agent/turn-stopping`: enqueue a background check; return immediately so a
 *   long test can never block the turn.
 * - `test_run` tool: explicit, synchronous verification for the model.
 *
 * Failure injection (pre-step / steer) and the 3-attempt loop are M4; this file
 * deliberately stays fail-open: any error is swallowed and never breaks a turn.
 */
import { loadConfig } from './lib/config.js'
import { runCheck, writeLastRun } from './lib/runner.js'

export const inject = ['tools']

/** sessionId -> Set(file paths) written this turn. */
const DIRTY = new Map()
/** sessionId -> true while a background check runs. */
const RUNNING = new Map()

function sessionIdOf(agent) {
  try { return String(agent?.id ?? '') } catch { return '' }
}

function isWriteTool(name) {
  return /write|edit|patch|apply/i.test(String(name ?? ''))
}

/** Find a configured project root by walking up from a written file path. */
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

/** Debug trail for the event wiring (bounded; never throws). */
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

/** Background run for one session; never throws. */
async function runForSession(sessionId) {
  try {
    const files = [...(DIRTY.get(sessionId) ?? [])]
    if (files.length === 0) return
    const found = findConfiguredRoot(files[0])
    if (!found) { debug('no-config ' + files[0]); return }
    const { root: candidate, loaded } = found
    const ids = Object.keys(loaded.config.checks ?? {})
    if (ids.length === 0) return
    const checkId = ids[0]
    const check = loaded.config.checks[checkId]
    if (check?.kind !== 'command') return
    const result = await runCheck({ projectRoot: candidate, check })
    writeLastRun(candidate, {
      ts: new Date().toISOString(),
      sessionId,
      project: candidate,
      checkId,
      configHash: loaded.hash,
      ...result,
    })
    debug('ran ' + checkId + ' ' + (result.ok ? 'PASS' : 'FAIL') + ' ' + candidate)
  } catch (error) {
    debug('run-error ' + (error?.message ?? String(error)))
  }
}

/** Run the first configured check for an explicit project root. */
async function runForRoot(root) {
  try {
    const loaded = loadConfig(root)
    if (!loaded.config || loaded.errors.length > 0) { debug('no-config ' + root); return }
    const ids = Object.keys(loaded.config.checks ?? {})
    if (ids.length === 0) return
    const checkId = ids[0]
    const check = loaded.config.checks[checkId]
    if (check?.kind !== 'command') return
    const result = await runCheck({ projectRoot: root, check })
    writeLastRun(root, {
      ts: new Date().toISOString(),
      project: root,
      checkId,
      configHash: loaded.hash,
      ...result,
    })
    debug('ran ' + checkId + ' ' + (result.ok ? 'PASS' : 'FAIL') + ' ' + root)
  } catch (error) {
    debug('run-root-error ' + (error?.message ?? String(error)))
  }
}

export function apply(ctx) {
  debug('apply-start pid=' + process.pid)

  // Fallback trigger: turn/end is committed for every turn, unlike
  // turn-stopping which only fires on some close paths.
  ctx.on('session/event', (session, event) => {
    try {
      if (event?.type !== 'turn/end') return
      const cwd = session?.header?.cwd
      const id = String(session?.id ?? '')
      debug('turn-end ' + id + ' cwd=' + String(cwd))
      if (!cwd || !id || RUNNING.get(id)) return
      RUNNING.set(id, true)
      void runForRoot(cwd).finally(() => RUNNING.delete(id))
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
      // Keep DIRTY until the background run has read it; deleting here made
      // runForSession see an empty set and silently do nothing.
      void runForSession(id).finally(() => {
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
      description: 'Run a configured post-task check for a project and return the result. Checks are defined in ~/.dsh/post-task-tests/<project-hash>.json (or .dsh/tests.json).',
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
        if (check.kind !== 'command') {
          return { ok: false, checkId, exitCode: -1, timedOut: false, summary: `M3 暂只执行 command 检查（${checkId} 是 ${check.kind}）`, logPath: '' }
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

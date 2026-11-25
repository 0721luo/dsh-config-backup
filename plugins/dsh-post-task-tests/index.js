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

/** Find the project root: nearest ancestor with package.json or .dsh/tests.json. */
function projectRootOf(filePath) {
  try {
    let current = String(filePath)
    for (let depth = 0; depth < 8; depth += 1) {
      const cut = Math.max(current.lastIndexOf('\\'), current.lastIndexOf('/'))
      if (cut <= 0) break
      current = current.slice(0, cut)
      const { existsSync } = process.getBuiltinModule('node:fs')
      if (existsSync(current + '\\.dsh\\tests.json') || existsSync(current + '/.dsh/tests.json')) return current
      if (existsSync(current + '\\package.json') || existsSync(current + '/package.json')) return current
    }
    return filePath ? String(filePath).replace(/[\\/][^\\/]+$/, '') : process.cwd()
  } catch {
    return process.cwd()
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
    const candidate = files[0] ? projectRootOf(files[0]) : process.cwd()
    const loaded = loadConfig(candidate)
    if (!loaded.config || loaded.errors.length > 0) return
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
  } catch {
    /* best effort */
  }
}

export function apply(ctx) {
  ctx.on('tools/post-execute', (exec, _result, next) => {
    try {
      if (isWriteTool(exec?.name)) rememberWrite(exec?.agent, exec?.arguments)
    } catch {
      /* observe only */
    }
    return next()
  })

  ctx.on('agent/turn-stopping', ({ agent }) => {
    try {
      const id = sessionIdOf(agent)
      if (!id || !DIRTY.has(id) || RUNNING.get(id)) return
      DIRTY.delete(id)
      RUNNING.set(id, true)
      void runForSession(id).finally(() => RUNNING.delete(id))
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

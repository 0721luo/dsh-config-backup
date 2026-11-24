/**
 * Snapshot the local DSH configuration when the Creator preset is used.
 *
 * DSH's Web UI calls the Creator preset 「创造模式」; its preset id is `cordis`.
 * Two triggers cover the cases the preset event alone misses:
 *
 * 1. `agent-preset/selected` — a session committed a preset, e.g. switching to
 *    Creator mid-session.
 * 2. `session/created` — a new session appeared. The preset is read from the
 *    session object when it is exposed; when it cannot be read, one snapshot is
 *    still taken (subject to the same cooldown) so the backup never silently
 *    disappears.
 *
 * The snapshot runs in a detached child process with stdio ignored, so a missing
 * script, a busy disk or a failing copy can never fail a session or block the
 * first turn. A 10-minute debounce keeps a burst of sessions from writing the
 * same snapshot repeatedly.
 */
import { spawn } from 'node:child_process'

/** Preset id of the Creator preset (「创造模式」) in this DSH installation. */
const CREATOR_PRESET = 'cordis'

/** Default snapshot script shipped beside the local DSH workspace. */
const SCRIPT = 'D:\\ds_work\\dsh-config-kit\\backup.mjs'

/** Debounce window: at most one automatic snapshot per window. */
const DEBOUNCE_MS = 10 * 60 * 1000

let lastRunAt = 0

/** Fire one detached snapshot run. Never throws. */
function snapshot(reason, sessionId) {
  try {
    const child = spawn(process.execPath, [SCRIPT, '--reason', reason, '--session', String(sessionId ?? '')], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.on('error', () => {})
    child.unref()
  } catch {
    /* a snapshot is best effort; never disturb the session */
  }
}

/** Debounced snapshot; returns whether it actually ran. */
function maybeSnapshot(reason, sessionId) {
  const now = Date.now()
  if (now - lastRunAt < DEBOUNCE_MS) return false
  lastRunAt = now
  snapshot(reason, sessionId)
  return true
}

/** Read the preset id from a Session object across the shapes DSH may expose. */
function readPreset(session) {
  try {
    return String(
      session?.agentPreset
      ?? session?.preset
      ?? session?.header?.agentPreset
      ?? session?.meta?.agentPreset
      ?? session?.config?.agentPreset
      ?? '',
    )
  } catch {
    return ''
  }
}

export function apply(ctx) {
  ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
    if (String(agentPreset ?? '') !== CREATOR_PRESET) return
    maybeSnapshot('creator-preset:' + CREATOR_PRESET, sessionId)
  })

  ctx.on('session/created', (session) => {
    // The preset is committed after creation; give the session a moment, then
    // read it. An unreadable preset still falls back to one debounced snapshot.
    const timer = setTimeout(() => {
      const preset = readPreset(session)
      if (preset !== '' && preset !== CREATOR_PRESET) return
      maybeSnapshot('creator-session:' + (preset || 'unknown'), session?.id ?? session?.sessionId ?? '')
    }, 4000)
    if (typeof timer.unref === 'function') timer.unref()
  })
}

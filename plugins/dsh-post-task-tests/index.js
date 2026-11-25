/**
 * DSH plugin entry — M1/M2 skeleton.
 *
 * M3 will register:
 *   - tools/post-execute: remember files written this turn
 *   - agent/turn-stopping: enqueue a background check (never block the turn)
 *   - agent/pre-step: inject the last result as an untrusted user message
 *   - test_run tool: explicit, synchronous verification
 *
 * Until then this entry deliberately does nothing so installing the bundle
 * cannot break a profile.
 */
export const name = 'post-task-tests'

export function apply(_ctx) {
  // M3: wire events/tools here.
}

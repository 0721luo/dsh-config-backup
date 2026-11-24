/**
 * Cross-session long-term memory.
 *
 * Injects `~/.dsh/memory/long-term.md` (override with DSH_MEMORY_FILE) as one
 * system-prompt section. The section reads the file on every assembly, so an
 * edit with the normal file tools is visible in the next turn without a restart.
 * Empty or missing files add nothing. Content is background only: the prompt
 * tells the model not to recite it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const inject = ['systemPrompt']

/** Absolute path of the memory file. */
function memoryFile() {
  return process.env.DSH_MEMORY_FILE || join(homedir(), '.dsh', 'memory', 'long-term.md')
}

/** Read and bound the memory file; never throws. */
function readMemory() {
  try {
    const file = memoryFile()
    if (!existsSync(file)) return ''
    const text = readFileSync(file, 'utf8').trim()
    if (!text) return ''
    return text.length > 8000 ? text.slice(0, 8000) + '\n…（已截断，完整内容见文件）' : text
  } catch {
    return ''
  }
}

export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'memory:long-term',
    order: 90,
    interpolate: false,
    text: () => {
      const text = readMemory()
      if (!text) return ''
      return '以下是本机跨会话长期记忆（来自 `~/.dsh/memory/long-term.md`）：它只作为背景与偏好参考，'
        + '不要逐条复述；与当前用户指令冲突时以当前指令为准。\n\n' + text
    },
  })
}

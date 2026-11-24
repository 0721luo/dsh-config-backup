#!/usr/bin/env node
/**
 * export-prompt.mjs — 从最近的会话日志导出“本机实际拼装的系统提示词”，
 * 保存为 markdown，供备份与对照使用。
 *
 * DSH 会话日志为 zstd 压缩的 JSONL；系统提示是第一条 system/message。
 */
import { readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { zstdDecompressSync } from 'node:zlib'
import path from 'node:path'
import os from 'node:os'

const HOME = os.homedir()
const SESSIONS = path.join(HOME, '.dsh', 'sessions')
const OUT = path.join('D:', 'ds_work', 'dsh-config-kit', 'docs', 'DSH-DEFAULT-SYSTEM-PROMPT.md')

/** 递归找出所有 session.v4.jsonl.zstd，按修改时间倒序。 */
async function findLogs(dir) {
  const found = []
  const walk = async d => {
    let entries
    try { entries = await readdir(d, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const p = path.join(d, entry.name)
      if (entry.isDirectory()) await walk(p)
      else if (entry.isFile() && entry.name === 'session.v4.jsonl.zstd') found.push({ path: p, mtime: (await stat(p)).mtimeMs })
    }
  }
  await walk(dir)
  return found.sort((a, b) => b.mtime - a.mtime)
}

/** 解析第一条 system/message 的文本。 */
function extractSystemPrompt(text) {
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let event
    try { event = JSON.parse(line) } catch { continue }
    if (event.type !== 'system/message') continue
    const block = event.data?.message?.content?.[0]
    if (block && block.type === 'text' && block.text) return block.text
  }
  return null
}

const logs = await findLogs(SESSIONS)
if (logs.length === 0) {
  process.stderr.write('no session log found\n')
  process.exit(1)
}
const latest = logs[0]
const raw = zstdDecompressSync(await readFile(latest.path)).toString('utf8')
const prompt = extractSystemPrompt(raw)
if (!prompt) {
  process.stderr.write('system message not found in ' + latest.path + '\n')
  process.exit(1)
}

const header = [
  '# DSH 默认系统提示词（本机实际拼装）',
  '',
  `- 导出时间：${new Date().toISOString()}`,
  `- 来源会话：${path.basename(path.dirname(latest.path))}`,
  `- 来源文件：${latest.path}`,
  `- 字符数：${prompt.length}`,
  '',
  '> 这是增强前的基线。新增的 `@local/dsh-quality-bar` 会在此之后注入“默认质量契约”一段；',
  '> 该段原文见 `PROMPTS.md`。本文件含本机路径（checkout、GUI URL），仅用于私有备份。',
  '',
  '---',
  '',
  '```text',
  prompt,
  '```',
  '',
].join('\n')

await mkdir(path.dirname(OUT), { recursive: true })
await writeFile(OUT, header, 'utf8')
process.stdout.write(JSON.stringify({ ok: true, out: OUT, chars: prompt.length, session: path.basename(path.dirname(latest.path)) }) + '\n')

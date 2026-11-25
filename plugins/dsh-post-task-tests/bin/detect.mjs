#!/usr/bin/env node
/**
 * detect.mjs — 探测项目测试命令并生成配置。
 *
 * 用法：
 *   node bin/detect.mjs --project <目录>           # 写入 ~/.dsh/post-task-tests/<hash>.json
 *   node bin/detect.mjs --project <目录> --print   # 只打印，不写
 *   node bin/detect.mjs --project <目录> --force   # 覆盖已有配置
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { configPath, saveConfig } from '../lib/config.js'
import { detect } from '../lib/detect.js'

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback
}
const project = resolve(arg('--project', process.cwd()))
const printOnly = argv.includes('--print')
const force = argv.includes('--force')

const { config, notes } = detect(project)
const checks = Object.keys(config.checks)

if (printOnly) {
  console.log(JSON.stringify({ project, config, notes }, null, 2))
  process.exit(0)
}

if (existsSync(configPath(project)) && !force) {
  console.log(JSON.stringify({ ok: false, reason: '配置已存在；加 --force 覆盖', path: configPath(project) }, null, 2))
  process.exit(1)
}

const file = saveConfig(project, config)
console.log(JSON.stringify({ ok: true, project, path: file, checks, notes }, null, 2))

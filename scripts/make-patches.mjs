// 生成相对路径、原样字节的补丁（避免 PowerShell 重定向把 LF 改成 CRLF）。
// 方向：原始文件 (old) -> 优化文件 (new)。未来重装插件后，从原始文件正向应用。
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'

const pkg = path.join(process.env.USERPROFILE || '', '.dsh', 'profiles', 'web', 'node_modules', 'dsh-computer-use-win')
const kit = 'D:\\ds_work\\dsh-config-kit\\patches'

const jobs = [
  { dir: path.join(pkg, 'mcp'), old: 'server.mjs.bak-cu-token-20261125', neu: 'server.mjs', out: 'cu-server-relative.patch' },
  { dir: path.join(pkg, 'scripts'), old: 'windows-uia.ps1.bak-cu-compact-20261125', neu: 'windows-uia.ps1', out: 'cu-uia-relative.patch' },
]

for (const job of jobs) {
  const result = spawnSync('git', ['diff', '--no-index', '--no-prefix', '--', job.old, job.neu], {
    cwd: job.dir,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && result.status !== 1) throw new Error('git diff failed: ' + result.status)
  writeFileSync(path.join(kit, job.out), result.stdout)
  console.log(JSON.stringify({ out: job.out, bytes: result.stdout.length, status: result.status }))
}

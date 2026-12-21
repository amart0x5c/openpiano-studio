import { spawn } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { installed, safePath, updatesDir } from './files'
import { UpdateError } from './manifest'

export async function startHelper(
  base: string,
  workspace: string,
  current: string,
  target = '',
  hash = '',
  runtime = true,
) {
  const dir = updatesDir(base, workspace)
  const helper = safePath(dir, 'helper')
  rmSync(helper, { recursive: true, force: true })
  mkdirSync(helper, { recursive: true })
  cpSync(dirname(fileURLToPath(import.meta.url)), join(helper, 'main'), { recursive: true })
  let exe = process.execPath
  // Windows locks the running executable. A runtime update must run from a copy.
  if (runtime) {
    for (const f of installed(base, target ? current : undefined)) {
      if (!f.path.includes('/') && f.path !== 'components.json')
        copyFileSync(safePath(base, f.path), join(helper, f.path))
    }
    exe = join(helper, 'OpenPianoStudio.exe')
  }
  const ready = safePath(dir, 'started')
  rmSync(ready, { force: true })
  const child = spawn(
    exe,
    [
      join(helper, 'main', 'updater.js'),
      base,
      workspace,
      String(process.pid),
      current,
      target,
      hash,
    ],
    {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      cwd: helper,
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
    },
  )
  let failed = false
  child.on('error', () => {
    failed = true
  })
  child.unref()
  for (let i = 0; i < 120 && !failed && child.exitCode === null; i++) {
    await delay(100)
    if (existsSync(ready) && readFileSync(ready, 'utf8') === String(child.pid)) return
  }
  if (child.pid) child.kill()
  throw new UpdateError('files')
}

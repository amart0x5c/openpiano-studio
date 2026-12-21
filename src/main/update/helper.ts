// Runs from a private copy in Electron's Node mode. No additional runtime is installed.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { apply, recover, cleanup } from './transaction'
import { safePath, updatesDir } from './files'
import { requireValid, versionNumber } from './manifest'

const [base, workspace, parent, current, target, hash] = process.argv.slice(2)
const dir = updatesDir(base, workspace)
const pending = join(dir, 'pending.json')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

function launch(trial = false) {
  const child = spawn(join(base, 'OpenPianoStudio.exe'), trial ? ['--update-trial'] : [], {
    cwd: base,
    env,
    stdio: 'ignore',
    detached: true,
  })
  child.on('error', () => {})
  return child
}
function running(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function run() {
  const pid = Number(parent)
  requireValid(Number.isSafeInteger(pid) && pid > 0)
  if (target) requireValid(versionNumber(target) > versionNumber(current))
  writeFileSync(safePath(dir, 'started'), String(process.pid))
  for (let i = 0; running(pid); i++) {
    if (i >= 600) return
    await delay(100)
  }
  try {
    if (target) {
      await apply(base, workspace, current, target, process.pid, hash)
      const child = launch(true)
      for (let i = 0; i < 600; i++) {
        if (!existsSync(pending)) {
          child.unref()
          await cleanup(base, workspace).catch(() => {})
          return
        }
        if (!child.pid || child.exitCode !== null || child.signalCode) break
        await delay(100)
      }
      if (child.pid && child.exitCode === null) child.kill()
      await delay(500)
    }
  } catch {
    // A locked file or failed launch must leave the previous version usable.
  }
  if (existsSync(pending)) {
    const data = JSON.parse(readFileSync(pending, 'utf8'))
    if (data.owner !== process.pid && running(data.owner)) return
    await recover(base, workspace)
  }
  writeFileSync(safePath(dir, 'failed'), '1')
  launch().unref()
}
run().catch(() => {
  process.exitCode = 1
})

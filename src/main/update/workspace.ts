import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { safePath, save } from './files'
import { requireValid } from './manifest'

// The original unversioned workspace is schema 1. Index 0 upgrades 1 to 2, etc.
// Add a step only when the stored data format changes. Each step validates its own output.
type Step = (copy: string) => void
const changes: Step[] = []
const marker = 'openpiano-schema.json'
const owned = ['Library', 'Progress', marker]
const journal = '.openpiano-migration.json'

function clone(src: string, dest: string) {
  const stat = lstatSync(src)
  requireValid(!stat.isSymbolicLink())
  if (stat.isDirectory()) {
    mkdirSync(dest)
    for (const name of readdirSync(src)) clone(join(src, name), join(dest, name))
  } else {
    requireValid(stat.isFile())
    copyFileSync(src, dest)
    const digest = (name: string) => createHash('sha256').update(readFileSync(name)).digest('hex')
    requireValid(digest(src) === digest(dest))
  }
}

function active(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// A failed launch can revert the application and the data as a pair. Only managed
// folders are ever exchanged, even if a user chose a non-empty external workspace.
export function finishWorkspace(dir: string, success: boolean) {
  const file = safePath(dir, journal)
  if (!existsSync(file)) return
  const { id, pid, originals } = JSON.parse(readFileSync(file, 'utf8'))
  requireValid(typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) && Array.isArray(originals))
  if (pid !== process.pid && active(pid)) throw Error('Workspace busy')
  const backup = safePath(dir, 'Backups/' + id)
  if (!success) {
    for (const name of owned) {
      const old = safePath(backup, name)
      if (!existsSync(old) && originals.includes(name)) continue
      const current = safePath(dir, name)
      if (existsSync(current)) renameSync(current, join(backup, 'failed-' + name))
      if (existsSync(old)) renameSync(old, current)
    }
  }
  rmSync(file)
}

export function prepareWorkspace(dir: string, trial = false, steps = changes) {
  if (!existsSync(dir)) return
  finishWorkspace(dir, false)
  const path = safePath(dir, marker)
  const schema = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).version : 1
  if (!Number.isSafeInteger(schema) || schema < 1 || schema > steps.length + 1)
    throw Error('Unsupported workspace version')
  if (schema === steps.length + 1) return
  const id = randomUUID()
  const backup = safePath(dir, 'Backups/' + id)
  const copy = join(backup, 'working')
  const originals = owned.filter((name) => existsSync(safePath(dir, name)))
  writeFileSync(join(dir, journal), JSON.stringify({ pid: process.pid, id, originals }), {
    flag: 'wx',
    flush: true,
  })
  try {
    mkdirSync(copy, { recursive: true })
    for (const name of originals) clone(join(dir, name), join(copy, name))
    for (const change of steps.slice(schema - 1)) change(copy)
    save(join(copy, marker), { version: steps.length + 1 })
    for (const name of owned) {
      if (originals.includes(name)) renameSync(join(dir, name), join(backup, name))
      if (existsSync(join(copy, name))) renameSync(join(copy, name), join(dir, name))
    }
    rmSync(copy, { recursive: true, force: true })
    if (!trial) finishWorkspace(dir, true)
  } catch (error) {
    finishWorkspace(dir, false)
    throw error
  }
}

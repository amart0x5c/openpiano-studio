import { createHash } from 'node:crypto'
import { mkdirSync, existsSync, copyFileSync, renameSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { installPath, installed, safePath, save, updatesDir, matches, checkSpace } from './files'
import { parseManifest, plan, requireValid, type FileInfo } from './manifest'
import { finishWorkspace } from './workspace'

function replace(source: string, path: string, temp: string) {
  mkdirSync(dirname(path), { recursive: true })
  copyFileSync(source, temp)
  renameSync(temp, path)
}

export async function apply(
  base: string,
  workspace: string,
  current: string,
  target: string,
  owner: number,
  indexHash: string,
) {
  const dir = updatesDir(base, workspace)
  const pending = safePath(dir, 'pending.json')
  requireValid(!existsSync(pending))
  const raw = readFileSync(safePath(dir, 'index.json'), 'utf8')
  requireValid(createHash('sha256').update(raw).digest('hex') === indexHash)
  const manifest = parseManifest(raw, target)
  const local = installed(base, current)
  const update = plan(manifest, local)
  const previous = new Map(local.map((f) => [f.path, f]))
  const files = update.changed
    .slice()
    .sort((a, b) => Number(a.path === 'components.json') - Number(b.path === 'components.json'))
  const old: FileInfo[] = []
  const added: string[] = []
  const backup = safePath(dir, 'previous')
  checkSpace(
    dir,
    files.reduce((sum, f) => sum + (previous.get(f.path)?.bytes ?? 0), 0) +
      Math.max(...files.map((f) => f.bytes)) +
      1048576,
  )
  mkdirSync(backup, { recursive: true })
  for (const f of files) {
    const source = safePath(dir, 'files/' + f.sha256)
    requireValid(await matches(source, f))
    const path = installPath(base, f.path, workspace)
    const existing = previous.get(f.path)
    if (!existing) {
      requireValid(!existsSync(path))
      added.push(f.path)
    } else {
      const dest = safePath(backup, existing.sha256)
      copyFileSync(path, dest)
      requireValid(await matches(dest, existing))
      old.push(existing)
    }
  }
  // Keep old hashed chunks until the new UI is healthy. A single atomic rename
  // publishes each file. Save the rollback list before the first replacement.
  save(pending, { owner, target, old, added, obsolete: update.obsolete })
  const temp = safePath(dir, 'replace.tmp')
  for (const f of files) {
    replace(safePath(dir, 'files/' + f.sha256), installPath(base, f.path, workspace), temp)
  }
}

export async function recover(base: string, workspace: string) {
  const dir = updatesDir(base, workspace)
  const pending = safePath(dir, 'pending.json')
  if (!existsSync(pending)) return
  const { old, added }: { old: FileInfo[]; added: string[] } = JSON.parse(
    readFileSync(pending, 'utf8'),
  )
  for (const f of old) {
    const backup = safePath(dir, 'previous/' + f.sha256)
    requireValid(await matches(backup, f))
    const path = installPath(base, f.path, workspace)
    if (!(await matches(path, f))) replace(backup, path, safePath(dir, 'replace.tmp'))
  }
  for (const path of added) rmSync(installPath(base, path, workspace), { force: true })
  finishWorkspace(workspace, false)
  rmSync(pending)
}

export function accept(base: string, workspace: string) {
  const dir = updatesDir(base, workspace)
  const pending = safePath(dir, 'pending.json')
  // Renaming the journal is the commit point. Cleanup may be retried afterwards.
  renameSync(pending, safePath(dir, 'accepted.json'))
  finishWorkspace(workspace, true)
}

export async function cleanup(base: string, workspace: string) {
  const dir = updatesDir(base, workspace)
  const accepted = safePath(dir, 'accepted.json')
  if (!existsSync(accepted)) return
  const { obsolete } = JSON.parse(readFileSync(accepted, 'utf8'))
  for (const f of obsolete) {
    const path = installPath(base, f.path, workspace)
    if (await matches(path, f)) rmSync(path)
  }
  for (const name of ['previous', 'files'])
    rmSync(safePath(dir, name), { recursive: true, force: true })
  rmSync(accepted)
}

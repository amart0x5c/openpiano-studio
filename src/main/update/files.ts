import { createHash } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statfsSync,
  writeFileSync,
} from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInflateRaw } from 'node:zlib'
import { rm } from 'node:fs/promises'
import { inventory, managed, requireValid, UpdateError, type FileInfo, type Plan } from './manifest'

export function save(path: string, value: unknown) {
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(value), { flush: true })
  renameSync(tmp, path)
}

export function inside(root: string, path: string) {
  const sub = relative(root, path)
  return (
    !sub ||
    (!sub.startsWith('..' + sep) &&
      sub !== '..' &&
      resolve(root, sub) === resolve(path) &&
      !/^(?:[A-Z]:|\\)/i.test(sub))
  )
}

export function safePath(base: string, path: string) {
  let current = base
  for (const part of path.split('/')) {
    requireValid(part && part !== '.' && part !== '..' && !/[\\:]/.test(part))
    current = join(current, part)
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (stat)
      requireValid(
        !stat.isSymbolicLink() && (stat.isDirectory() || (stat.isFile() && stat.nlink === 1)),
      )
  }
  return current
}

export function installPath(base: string, path: string, workspace: string) {
  managed(path)
  const dest = safePath(base, path)
  // An external workspace can be anywhere, including a subfolder of a portable install.
  if (inside(workspace, dest) || inside(dest, workspace)) throw new UpdateError('files')
  return dest
}

export function updatesDir(base: string, workspace: string) {
  const dir = safePath(base, 'Updates')
  if (inside(workspace, dir) || inside(dir, workspace)) throw new UpdateError('files')
  return dir
}

export function installed(base: string, version?: string): FileInfo[] {
  const raw = readFileSync(safePath(base, 'components.json'))
  const data = JSON.parse(raw.toString())
  requireValid(
    data.platform === 'win32-x64' &&
      (!version || data.version === version) &&
      Array.isArray(data.files),
  )
  const files = [
    ...data.files,
    {
      path: 'components.json',
      bytes: raw.length,
      sha256: createHash('sha256').update(raw).digest('hex'),
    },
  ]
  inventory(files)
  return files
}

export async function matches(path: string, f: FileInfo) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size !== f.bytes) return false
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex') === f.sha256
}

export function checkSpace(dir: string, bytes: number) {
  const { bavail, bsize } = statfsSync(dir)
  if (bavail * bsize < bytes) throw new UpdateError('space')
}

function bounded(bytes: number, onProgress?: (size: number) => void) {
  return new Transform({
    transform(chunk, _enc, cb) {
      bytes -= chunk.length
      if (bytes < 0) return cb(new UpdateError('invalid'))
      onProgress?.(chunk.length)
      cb(null, chunk)
    },
    flush(cb) {
      cb(bytes === 0 ? null : new UpdateError('invalid'))
    },
  })
}

export async function stage(
  dir: string,
  plan: Plan,
  archiveBytes: number,
  request: (start: number, end: number) => Promise<Response>,
  signal: AbortSignal,
  report: (n: number) => void,
) {
  mkdirSync(dir, { recursive: true })
  const temp = safePath(dir, 'range.tmp')
  let completed = 0
  for (const range of plan.ranges) {
    signal.throwIfAborted()
    const size = range.end - range.start
    // Reuse complete, verified ranges after cancellation, a restart or a failed connection.
    let reuse = true
    for (const f of range.files)
      if (!(await matches(safePath(dir, f.sha256), f))) {
        reuse = false
        break
      }
    if (!reuse) {
      const res = await request(range.start, range.end)
      if (
        res.status !== 206 ||
        !res.body ||
        res.headers.get('content-range') !==
          'bytes ' + range.start + '-' + (range.end - 1) + '/' + archiveBytes
      ) {
        await res.body?.cancel()
        throw new UpdateError(res.ok ? 'invalid' : 'network')
      }
      let received = 0
      try {
        await pipeline(
          Readable.from(res.body as unknown as AsyncIterable<Uint8Array>),
          bounded(size, (n) => report(completed + (received += n))),
          createWriteStream(temp),
          { signal },
        )
        for (const f of range.files) {
          const offset = f.offset - range.start
          const file = safePath(dir, f.sha256)
          if (await matches(file, f)) continue
          const part = safePath(dir, 'entry.tmp')
          await pipeline(
            createReadStream(temp, { start: offset, end: offset + f.compressed - 1 }),
            createInflateRaw(),
            bounded(f.bytes),
            createWriteStream(part),
            { signal },
          )
          requireValid(await matches(part, f))
          renameSync(part, file)
        }
      } finally {
        await rm(temp, { force: true })
        await rm(safePath(dir, 'entry.tmp'), { force: true })
      }
    }
    report((completed += size))
  }
}

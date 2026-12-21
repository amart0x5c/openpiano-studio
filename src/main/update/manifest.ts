import type { UpdateProblem } from '../../shared/update'

export class UpdateError extends Error {
  problem: UpdateProblem
  constructor(problem: UpdateProblem) {
    super(problem)
    this.problem = problem
  }
}
export function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new UpdateError('invalid')
}

export function versionNumber(v: string) {
  requireValid(typeof v === 'string' && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(v))
  return v.split('.').reduce((n, p) => n * 100000 + Number(p), 0)
}
export type FileInfo = { path: string; sha256: string; bytes: number }
export type Entry = FileInfo & { offset: number; compressed: number }
export type Manifest = {
  format: 1
  platform: 'win32-x64'
  version: string
  notes: string
  archiveBytes: number
  files: Entry[]
}
const electronFiles = new Set([
  'OpenPianoStudio.exe',
  'icudtl.dat',
  'resources.pak',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'vk_swiftshader_icd.json',
  'LICENSE',
  'LICENSES.chromium.html',
  'version',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'ffmpeg.dll',
  'electron_wer.dll',
  'd3dcompiler_47.dll',
  'dxcompiler.dll',
  'dxil.dll',
  'libEGL.dll',
  'libGLESv2.dll',
  'vk_swiftshader.dll',
  'vulkan-1.dll',
  'components.json',
])

// Use the same restrictions for the local inventory and recovery journal as for the downloaded index.
export function managed(path: string) {
  requireValid(typeof path === 'string' && path.length <= 400 && /^[a-zA-Z0-9._@+ /-]+$/.test(path))
  for (const part of path.split('/'))
    requireValid(
      part && !/[ .]$/.test(part) && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part),
    )
  requireValid(
    electronFiles.has(path) ||
      /^(?:resources\/app\/|Components\/(?:Recognize|Assistant|Fingering)\/|Licenses\/|locales\/[\w-]+\.pak$)/.test(
        path,
      ),
  )
}

function count(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 4_294_967_295
}
export function inventory(files: FileInfo[]) {
  requireValid(Array.isArray(files) && files.length > 0 && files.length < 10000)
  const paths = new Set<string>()
  for (const file of files) {
    managed(file.path)
    const key = file.path.toLowerCase()
    requireValid(
      !paths.has(key) &&
        count(file.bytes) &&
        typeof file.sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(file.sha256),
    )
    paths.add(key)
  }
  return new Map(files.map((f) => [f.path, f]))
}

export function parseManifest(raw: string, expected: string): Manifest {
  try {
    const m: Manifest = JSON.parse(raw)
    requireValid(
      m.format === 1 &&
        m.version === expected &&
        m.platform === 'win32-x64' &&
        count(m.archiveBytes),
    )
    versionNumber(m.version)
    requireValid(typeof m.notes === 'string' && m.notes.length < 32000)
    const files = inventory(m.files)
    for (const name of [
      'components.json',
      'OpenPianoStudio.exe',
      'resources/app/package.json',
      'resources/app/out/main/index.js',
      'resources/app/out/renderer/index.html',
    ])
      requireValid(files.has(name))
    let end = 0
    for (const f of m.files) {
      requireValid(count(f.offset) && f.offset >= end && count(f.compressed) && f.compressed > 0)
      end = f.offset + f.compressed
      requireValid(end <= m.archiveBytes)
    }
    return m
  } catch {
    throw new UpdateError('invalid')
  }
}

export type Plan = ReturnType<typeof plan>
export function plan(m: Manifest, local: FileInfo[]) {
  const previous = inventory(local)
  const wanted = inventory(m.files)
  const changed = m.files.filter((f) => previous.get(f.path)?.sha256 !== f.sha256)
  const obsolete = local.filter((f) => !wanted.has(f.path))
  const ranges: { start: number; end: number; files: Entry[] }[] = []
  // Coalesce consecutive changed entries, skipping only the ZIP headers between them.
  let last: (typeof ranges)[number] | undefined
  for (const f of m.files) {
    if (previous.get(f.path)?.sha256 === f.sha256) {
      last = undefined
      continue
    }
    const end = f.offset + f.compressed
    if (!last || end - last.start > 32 * 1024 ** 2 || f.offset - last.end > 1024) {
      last = { start: f.offset, end, files: [] }
      ranges.push(last)
    }
    last.files.push(f)
    last.end = end
  }
  const bytes = ranges.reduce((sum, r) => sum + r.end - r.start, 0)
  const size = (files: FileInfo[]) => files.reduce((sum, f) => sum + f.bytes, 0)
  const backup = size(local.filter((f) => wanted.get(f.path)?.sha256 !== f.sha256))
  const runtime = changed.some((f) => !f.path.includes('/') && f.path !== 'components.json')
  const free =
    size(changed) +
    backup +
    Math.max(0, ...ranges.map((r) => r.end - r.start)) +
    Math.max(0, ...changed.map((f) => f.bytes)) +
    (runtime ? size(local.filter((f) => !f.path.includes('/'))) : 0) +
    32 * 1024 ** 2
  return { changed, obsolete, ranges, bytes, free, runtime }
}

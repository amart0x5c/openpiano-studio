import { test, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { canNotify } from '../src/shared/update'
import { Updater } from '../src/main/update/service'
import { managed, parseManifest, plan, versionNumber } from '../src/main/update/manifest'
import { checkSpace, installPath, stage, updatesDir } from '../src/main/update/files'
import { apply, recover } from '../src/main/update/transaction'
import { prepareWorkspace, finishWorkspace } from '../src/main/update/workspace'

const roots: string[] = []
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const bytes = (path: string, value: string) => ({ path, bytes: value.length, sha256: hash(value) })
const pkg = 'resources/app/package.json'
const stable = [
  'OpenPianoStudio.exe',
  'resources/app/out/main/index.js',
  'resources/app/out/renderer/index.html',
].map((p) => bytes(p, 'unchanged'))
function setup() {
  mkdirSync('.studio', { recursive: true })
  const dir = mkdtempSync(resolve('.studio/update-'))
  roots.push(dir)
  for (const p of [
    'Runtime',
    'Data',
    'resources/app/out/main',
    'resources/app/out/renderer',
    'Updates/files',
  ])
    mkdirSync(join(dir, p), { recursive: true })
  for (const f of stable) writeFileSync(join(dir, f.path), 'unchanged')
  writeFileSync(join(dir, pkg), '1.1.0')
  writeFileSync(join(dir, 'components.json'), json('1.1.0'))
  return dir
}
afterEach(() => {
  vi.unstubAllGlobals()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function json(v: string) {
  return JSON.stringify({ version: v, platform: 'win32-x64', files: [...stable, bytes(pkg, v)] })
}
function release(v: string) {
  const data: { [name: string]: string } = { 'components.json': json(v), [pkg]: v }
  const files = [...stable, ...Object.entries(data).map(([path, value]) => bytes(path, value))].map(
    (f, i) => ({
      ...f,
      offset: i * 256,
      compressed: deflateRawSync(data[f.path] ?? 'unchanged').length,
    }),
  )
  const raw = JSON.stringify({
    format: 1,
    platform: 'win32-x64',
    version: v,
    archiveBytes: 3000,
    notes: 'Notes',
    files,
  })
  return { raw, data, files }
}
function mock(v: string, valid = true) {
  const { raw } = release(v)
  return vi.fn(async (url: string) =>
    url.includes('/releases/latest')
      ? Response.json({
          tag_name: 'v' + v,
          draft: false,
          prerelease: false,
          assets: [
            {
              name: 'OpenPianoStudio-update.json',
              size: raw.length,
              digest: 'sha256:' + hash(valid ? raw : 'bad'),
            },
            { name: 'OpenPianoStudio-' + v + '-win-x64.zip', size: 3000 },
          ],
        })
      : new Response(raw),
  )
}
test('dismissal survives startup and manual checks, then a later version can notify', async () => {
  const dir = setup()
  const open = () =>
    new Updater(
      dir,
      '1.1.0',
      () => join(dir, 'Data'),
      () => {},
      () => {},
    )
  const get = mock('1.1.1')
  vi.stubGlobal('fetch', get)
  const original = open()
  expect(canNotify(await original.action('check'))).toBe(true)
  await original.action('dismiss')
  await original.action('disable')
  const next = open()
  expect(next.state.automatic).toBe(false)
  expect(canNotify(await next.action('check'))).toBe(false)
  expect(next.state.version).toBe('1.1.1')
  expect(get.mock.calls.every(([url]) => !url.includes('.zip'))).toBe(true)
  vi.stubGlobal('fetch', mock('1.10.3'))
  expect(canNotify(await next.action('check'))).toBe(true)
  expect(next.state.version).toBe('1.10.3')
  expect(versionNumber('1.10.3')).toBeGreaterThan(versionNumber('1.9.9'))
})
test('an offline check returns immediately to the caller and can be retried', async () => {
  const up = new Updater(
    setup(),
    '1.1.0',
    () => '',
    () => {},
    () => {},
  )
  let fail!: (e: Error) => void
  vi.stubGlobal(
    'fetch',
    () =>
      new Promise((_, reject) => {
        fail = reject
      }),
  )
  const waiting = up.action('check')
  expect((await up.action('status')).phase).toBe('checking')
  fail(new TypeError('offline'))
  expect((await waiting).problem).toBe('network')
  vi.stubGlobal('fetch', mock('1.1.0'))
  expect((await up.action('check')).phase).toBe('current')
  vi.stubGlobal('fetch', mock('1.3.0', false))
  expect((await up.action('check')).problem).toBe('invalid')
})
test('rejects path escapes, workspace collisions and insufficient space', () => {
  const dir = setup()
  for (const path of [
    'Models/x',
    'Data/x',
    'resources/app/../foo',
    'Components/Assistant/CON',
    'resources/app/file:alt',
    'Runtime/keys',
    'workspace.json',
    'locales/../../x',
    'resources/app/a\\b',
  ])
    expect(() => managed(path)).toThrow()
  expect(() => installPath(dir, pkg, join(dir, 'resources', 'app'))).toThrow()
  expect(() => updatesDir(dir, join(dir, 'Updates', 'user'))).toThrow()
  expect(() => checkSpace(dir, Number.MAX_SAFE_INTEGER)).toThrow('space')
})
test('a corrupt range is rejected, complete files are reused and rollback restores the old build', async () => {
  const root = setup(),
    dir = join(root, 'Updates'),
    workspace = join(root, 'Data')
  const { raw, data, files } = release('1.8.2')
  const m = parseManifest(raw, '1.8.2')
  const delta = plan(m, stable)
  expect(delta.changed.map((f) => f.path)).toEqual(['components.json', pkg])
  const parts = join(dir, 'files')
  const request = vi.fn(async (start: number, end: number) => {
    const buffer = Buffer.alloc(end - start)
    for (const f of files.slice(3)) deflateRawSync(data[f.path]).copy(buffer, f.offset - start)
    return new Response(buffer, {
      status: 206,
      headers: { 'content-range': 'bytes ' + start + '-' + (end - 1) + '/3000' },
    })
  })
  const download = () => stage(parts, delta, 3000, request, new AbortController().signal, () => {})
  data[pkg] = '1.8.3'
  await expect(download()).rejects.toThrow()
  data[pkg] = '1.8.2'
  await download()
  await download()
  expect(request).toHaveBeenCalledTimes(2)
  writeFileSync(join(dir, 'index.json'), raw)
  await apply(root, workspace, '1.1.0', '1.8.2', process.pid, hash(raw))
  expect(readFileSync(join(root, pkg), 'utf8')).toBe('1.8.2')
  await recover(root, workspace)
  expect(readFileSync(join(root, pkg), 'utf8')).toBe('1.1.0')
  expect(readFileSync(join(root, 'components.json'), 'utf8')).toBe(json('1.1.0'))
})
test('schema steps run in order only when required and original data survives failure', () => {
  const dir = join(setup(), 'Data')
  mkdirSync(join(dir, 'Library'))
  const path = (d: string) => join(d, 'Library', 'piece')
  writeFileSync(path(dir), '1')
  prepareWorkspace(dir)
  expect(existsSync(join(dir, 'Backups'))).toBe(false)
  const step = (d: string) => writeFileSync(path(d), readFileSync(path(d), 'utf8') + 'x')
  expect(() =>
    prepareWorkspace(dir, false, [
      step,
      () => {
        throw Error('failed')
      },
    ]),
  ).toThrow('failed')
  expect(readFileSync(path(dir), 'utf8')).toBe('1')
  prepareWorkspace(dir, true, [step, step])
  expect(readFileSync(path(dir), 'utf8')).toBe('1xx')
  finishWorkspace(dir, false)
  expect(readFileSync(path(dir), 'utf8')).toBe('1')
  prepareWorkspace(dir, false, [step, step])
  expect(() => prepareWorkspace(dir)).toThrow('Unsupported')
  prepareWorkspace(dir, false, [step, step])
  expect(readFileSync(path(dir), 'utf8')).toBe('1xx')
})

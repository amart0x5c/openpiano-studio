import { test, expect } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Library } from '../src/main/storage'

test('switching workspace preserves both libraries and survives a restart', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/library-test-'))
  try {
    const book = new Library(root)
    const piece = { title: 'Exercise', pages: [{ xml: '<score-partwise/>' }] }
    const entry = await book.save(piece)
    expect(await book.list()).toEqual([entry])
    const other = join(root, 'test workspace')
    await book.use(other)
    const reopened = new Library(root)
    expect(reopened.directory).toBe(other)
    expect(await reopened.list()).toEqual([])
    await reopened.use(join(root, 'Data'))
    expect(await reopened.load(entry.id)).toEqual(piece)
    await expect(reopened.load('../../workspace.json')).rejects.toThrow()
    await writeFile(join(root, 'Data/Library', entry.id, 'entry.json'), '{')
    expect(await reopened.list()).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

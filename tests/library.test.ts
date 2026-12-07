import { test, expect } from 'vitest'
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { PrintedDigit } from '../src/shared/studio'
import { Library } from '../src/main/storage'

test('deleting a managed copy clears its review and progress, not another copy with the same name', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/remove-test-'))
  try {
    const book = new Library(root)
    const piece = { title: 'Study', pages: [{ xml: '<score-partwise/>' }] }
    const a = await book.save(piece)
    const b = await book.save(piece)
    const practice = { pieceId: a.id, first: 1, last: 2, tempo: 80, staff: 1 as const }
    await book.reviewLog(a.id, '{}')
    await book.exercise(practice, false)
    await book.record(b.id, 9, 1)
    await Promise.all([book.record(a.id, 3, 1), book.remove(a.id), book.record(a.id, 2, 2)])
    const reopened = new Library(root)
    expect(await reopened.list()).toEqual([b])
    expect(await reopened.reviewLog(a.id)).toBe('')
    await expect(reopened.load(a.id)).rejects.toThrow()
    const progress = await reopened.journal()
    expect(progress.exercises).toEqual([])
    expect(Object.keys(progress.playback)).toEqual([b.id])
    expect(progress.playback[b.id].seconds).toBe(9)
    await expect(book.remove('demo')).rejects.toThrow()
    await expect(book.remove('../' + b.id)).rejects.toThrow()
    await writeFile(join(root, 'Data/Library', b.id, 'notes.txt'), 'keep')
    await expect(book.remove(b.id)).rejects.toThrow()
    expect(await book.load(b.id)).toEqual(piece)
    expect(await book.journal()).toEqual(progress)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('favorites follow stable IDs across renames, workspace changes, restarts and removal', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/favorites-test-'))
  try {
    const book = new Library(root)
    const piece = { title: 'Same title', pages: [{ xml: '<score-partwise/>' }] }
    const a = await book.save(piece)
    const b = await book.save(piece)
    await Promise.all([
      book.favorite(a.id, true),
      book.favorite('demo', true),
      book.record(b.id, 3, 1),
    ])
    await book.favorite(a.id, true)
    await book.renamePiece(a.id, 'New name')
    expect((await new Library(root).journal()).favorites).toEqual([a.id, 'demo'])
    await book.use(join(root, 'other'))
    expect((await book.journal()).favorites).toBeUndefined()
    await book.use(join(root, 'Data'))
    await book.favorite('demo', false)
    expect((await book.journal()).favorites).toEqual([a.id])
    await book.remove(a.id)
    const after = await new Library(root).journal()
    expect(after.favorites).toEqual([])
    expect(after.playback[b.id].seconds).toBe(3)
    expect(() => book.favorite('../bad', true)).toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a printed fingering choice survives restart per piece without rewriting or rescanning originals', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/printed-test-'))
  try {
    const library = new Library(root)
    const piece = { title: 'Etude', pages: [{ xml: '<score-partwise/>', image: 'page' }] }
    const { id } = await library.save(piece)
    const second = await library.save(piece)
    let count = 0
    const scan = async () => {
      count++
      return [[[84, 60, 5, 66, 8] as PrintedDigit]]
    }
    expect((await library.printedFingering(id, scan)).enabled).toBe(false)
    await library.printedFingering(id, scan, { enabled: true })
    const reopened = new Library(root)
    expect((await reopened.printedFingering(id, scan)).enabled).toBe(true)
    expect(count).toBe(1)
    expect(await reopened.load(id)).toEqual(piece)
    await expect(
      reopened.printedFingering(second.id, async () => {
        throw Error('offline failure')
      }),
    ).rejects.toThrow()
    expect(await reopened.printedFingering(second.id, async () => [[]])).toEqual({
      enabled: false,
      visible: true,
      pages: [[]],
    })
    await reopened.printedFingering(second.id, scan)
    expect(count).toBe(1)
    await reopened.remove(id)
    expect(await reopened.list()).toEqual([second])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('skipping, scanning later and hiding original numbers are independent per piece', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/printed-test-'))
  try {
    const library = new Library(root)
    const piece = { title: 'Etude', pages: [{ xml: '<score-partwise/>', image: 'page' }] }
    const { id } = await library.save(piece, false)
    const saved = await library.save(piece)
    let calls = 0
    const pages: PrintedDigit[][] = [[[84, 60, 5, 66, 8]]]
    const scan = async () => {
      calls++
      return pages
    }
    const reopened = new Library(root)
    expect((await reopened.printedFingering(id, scan)).pages).toBeNull()
    expect(calls).toBe(0)
    await expect(
      reopened.printedFingering(
        id,
        async () => {
          throw Error('failed')
        },
        'scan',
      ),
    ).rejects.toThrow()
    expect((await reopened.printedFingering(id, scan)).pages).toBeNull()
    expect(await reopened.printedFingering(id, scan, 'scan')).toEqual({
      pages,
      enabled: false,
      visible: true,
    })
    await reopened.printedFingering(id, scan, { enabled: true })
    await reopened.printedFingering(id, scan, { visible: false })
    expect(await library.printedFingering(id, scan, 'scan')).toEqual({
      pages,
      enabled: true,
      visible: false,
    })
    // An older cache has no visibility preference.
    await writeFile(
      join(root, 'Data/Library', saved.id, 'fingering.json'),
      JSON.stringify({ pages, enabled: true }),
    )
    expect(await library.printedFingering(saved.id, scan)).toEqual({
      pages,
      enabled: true,
      visible: true,
    })
    await expect(library.printedFingering(id, scan, { visible: 'no' } as never)).rejects.toThrow()
    expect(await library.load(id)).toEqual(piece)
    const xml = await library.save({ title: 'Written', pages: [{ xml: '<score-partwise/>' }] })
    expect((await library.printedFingering(xml.id, scan)).visible).toBe(true)
    await library.printedFingering(xml.id, scan, { visible: false })
    expect((await reopened.printedFingering(xml.id, scan)).visible).toBe(false)
    expect(calls).toBe(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('switching workspace preserves both libraries and survives a restart', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/library-test-'))
  try {
    const book = new Library(root)
    const piece = { title: 'Exercise', pages: [{ xml: '<score-partwise/>' }] }
    const entry = await book.save(piece)
    expect(await book.list()).toEqual([entry])
    const practice = { pieceId: entry.id, first: 1, last: 4, tempo: 75, staff: 2 as const }
    await Promise.all([
      book.record(entry.id, 5, 2),
      book.exercise(practice, false),
      book.record(entry.id, 7, 3),
    ])
    await book.exercise(practice, false)
    expect((await book.journal()).exercises).toEqual([practice])
    const other = join(root, 'test workspace')
    await book.use(other)
    const reopened = new Library(root)
    expect(reopened.directory).toBe(other)
    expect(await reopened.list()).toEqual([])
    expect(await reopened.journal()).toEqual({ exercises: [], playback: {} })
    await reopened.use(join(root, 'Data'))
    expect(await reopened.load(entry.id)).toEqual(piece)
    expect((await reopened.journal()).playback[entry.id]).toMatchObject({ bar: 3, seconds: 12 })
    expect((await reopened.exercise(practice, true)).exercises).toEqual([])
    await expect(reopened.load('../../workspace.json')).rejects.toThrow()
    await writeFile(join(root, 'Data/Library', entry.id, 'entry.json'), '{')
    expect(await reopened.list()).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('exercise bookmarks distinguish notes, speed and timing within one bar', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/library-test-'))
  try {
    const book = new Library(root)
    const bars = { pieceId: 'demo', first: 1, last: 1, tempo: 90, staff: 1 as const }
    const selection = { ...bars, ids: ['op-0-1', 'op-rest-0-2'] }
    const timed = { ...selection, timed: true, speed: 0.5 }
    await book.exercise(bars, false)
    await book.exercise(selection, false)
    await book.exercise(timed, false)
    await book.exercise({ ...timed, ids: [...timed.ids].reverse() }, false)
    expect((await new Library(root).journal()).exercises).toEqual([timed, selection, bars])
    expect((await book.exercise(selection, true)).exercises).toEqual([timed, bars])
    for (const invalid of [
      { speed: 0 },
      { ids: [] },
      { ids: ['op-rest-0-1'] },
      { ids: ['invalid'] },
    ])
      expect(() => book.exercise({ ...bars, ...invalid }, false)).toThrow('Invalid exercise')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('renaming preserves the source, review, activity and stable library ID', async () => {
  await mkdir('.studio', { recursive: true })
  const root = await mkdtemp(resolve('.studio/rename-test-'))
  try {
    const book = new Library(root)
    const piece = { title: 'Duet', pages: [{ xml: '<score-partwise/>' }] }
    const entry = await book.save(piece)
    const { id } = entry
    await book.reviewLog(id, '[]')
    await book.record(id, 3, 1)
    for (const bad of ['', '   ', 'x'.repeat(201), 'a\nb'])
      await expect(book.renamePiece(id, bad)).rejects.toThrow()
    await expect(book.renamePiece('demo', 'New title')).rejects.toThrow()
    await expect(book.renamePiece('../' + id, 'New title')).rejects.toThrow()
    const updated = await book.renamePiece(id, '  Duet / Second part  ')
    expect(updated).toEqual({ ...entry, title: 'Duet / Second part' })
    const reopened = new Library(root)
    expect(await reopened.list()).toEqual([updated])
    expect(await reopened.load(id)).toEqual({ ...piece, title: updated.title })
    expect(
      JSON.parse(await readFile(join(root, 'Data/Library', id, 'score.json'), 'utf8')),
    ).toEqual(piece)
    expect(await reopened.reviewLog(id)).toBe('[]')
    expect((await reopened.journal()).playback[id].seconds).toBe(3)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
